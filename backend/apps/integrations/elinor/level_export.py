"""Export customer tiers from Elinor IQ to Elinor's customer-import-levels API."""

from collections import Counter
from datetime import timedelta
import logging
import time

import requests
from django.conf import settings
from django.db.models import Count, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.customers.models import Customer, CustomerLevel
from apps.customers.operators import canonical_mobile, operator_customer_ids
from apps.customers.tier_rules import ONLINE_CODE_PREFIX, active_rule_set, default_rules, tier_lists
from apps.sales.models import Order, PosSale

from .client import ElinorApiError
from .models import SyncCursor, SyncRun

logger = logging.getLogger(__name__)

LEVELS_CURSOR_KEY = "customer_levels_export"
LEVELS_MAPPING_CURSOR_KEY = "customer_levels_mapping"
DEFAULT_LEVELS_EXPORT_INTERVAL_DAYS = 60

DEFAULT_ONLINE_TIER_TO_LEVEL_ID = {
    "VIP": 1,
    "DIAMOND": 2,
    "GOLD_1": 3,
    "GOLD_2": 4,
    "SILVER": 5,
    "BRONZE_1": 6,
    "BRONZE_2": 7,
    "BRONZE_3": 8,
}
DEFAULT_POS_TIER_TO_LEVEL_ID = {
    "VIP": 11,
    "DIAMOND": 12,
    "GOLD_1": 13,
    "GOLD_2": 15,
    "SILVER": 16,
    "BRONZE_1": 17,
    "BRONZE_2": 18,
    "BRONZE_3": 19,
}
DEFAULT_TIER_TO_LEVEL_ID = DEFAULT_ONLINE_TIER_TO_LEVEL_ID
DEFAULT_NO_PURCHASE_LEVEL_ID = 27
VALID_MOBILE_LENGTH = 11
_EXCLUDED_ONLINE_STATUSES = ("canceled", "failed", "wait_for_payment")


def default_levels_mapping():
    return {
        "online": dict(DEFAULT_ONLINE_TIER_TO_LEVEL_ID),
        "pos": dict(DEFAULT_POS_TIER_TO_LEVEL_ID),
        "no_purchase": DEFAULT_NO_PURCHASE_LEVEL_ID,
    }


def _clean_channel_map(raw, fallback):
    out = dict(fallback)
    if not isinstance(raw, dict):
        return out
    for k, v in raw.items():
        code = str(k or "").strip().upper()
        if not code:
            continue
        if v in (None, ""):
            out.pop(code, None)
            continue
        try:
            num = int(v)
        except (TypeError, ValueError):
            continue
        if num > 0:
            out[code] = num
    return out


def current_levels_mapping():
    """Return {online: {...}, pos: {...}, no_purchase: int|None} from SyncCursor with clean defaults."""
    base = default_levels_mapping()
    cursor = SyncCursor.objects.filter(key=LEVELS_MAPPING_CURSOR_KEY).first()
    val = (cursor.value or {}) if cursor else {}
    if not isinstance(val, dict):
        return base
    no_purchase = base["no_purchase"]
    if "no_purchase" in val:
        raw_np = val.get("no_purchase")
        if raw_np in (None, ""):
            no_purchase = None
        else:
            try:
                num = int(raw_np)
                if num > 0:
                    no_purchase = num
            except (TypeError, ValueError):
                pass
    return {
        "online": _clean_channel_map(val.get("online"), base["online"]),
        "pos": _clean_channel_map(val.get("pos"), base["pos"]),
        "no_purchase": no_purchase,
    }


def save_levels_mapping(payload):
    """Validate and persist level mapping to SyncCursor."""
    if not isinstance(payload, dict):
        raise ValueError("ساختار نگاشت سطوح نامعتبر است.")
    base = default_levels_mapping()
    cleaned = {
        "online": {},
        "pos": {},
        "no_purchase": None,
    }
    for channel in ("online", "pos"):
        raw_map = payload.get(channel)
        if raw_map is None:
            cleaned[channel] = dict(base[channel])
            continue
        if not isinstance(raw_map, dict):
            raise ValueError("ساختار نگاشت کانال نامعتبر است.")
        for k, v in raw_map.items():
            code = str(k or "").strip().upper()
            if not code or v in (None, ""):
                continue
            try:
                num = int(v)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"شناسه سطح سایت برای {code} باید عدد باشد.") from exc
            if num <= 0:
                raise ValueError(f"شناسه سطح سایت برای {code} باید بزرگ‌تر از صفر باشد.")
            cleaned[channel][code] = num

    raw_np = payload.get("no_purchase")
    if raw_np not in (None, ""):
        try:
            num = int(raw_np)
        except (TypeError, ValueError) as exc:
            raise ValueError("شناسه سطح بدون خرید باید عدد باشد.") from exc
        if num <= 0:
            raise ValueError("شناسه سطح بدون خرید باید بزرگ‌تر از صفر باشد.")
        cleaned["no_purchase"] = num

    cursor, _ = SyncCursor.objects.get_or_create(key=LEVELS_MAPPING_CURSOR_KEY, defaults={"value": cleaned})
    cursor.value = cleaned
    cursor.save(update_fields=["value", "updated_at"])
    return current_levels_mapping()


def levels_mapping_metadata():
    """Return active IQ tiers + site CustomerLevel options for the Settings mapping UI."""
    rs = active_rule_set()
    rules = rs.rules if rs else default_rules()
    seen = {}
    for _ch, tiers in tier_lists(rules):
        for t in tiers:
            raw_code = str(t.get("code") or "").strip().upper()
            base_code = raw_code[len(ONLINE_CODE_PREFIX):] if raw_code.startswith(ONLINE_CODE_PREFIX) else raw_code
            if base_code and base_code not in seen:
                seen[base_code] = str(t.get("title") or base_code)
    iq_tiers = [{"code": code, "title": title} for code, title in seen.items()]
    site_levels = list(CustomerLevel.objects.order_by("sort_order", "source_id").values("source_id", "title"))
    return {
        "mapping": current_levels_mapping(),
        "iq_tiers": iq_tiers,
        "site_levels": site_levels,
    }


def resolve_level_id(
    tier_code,
    *,
    channel=None,
    mapping=None,
    no_purchase_level_id=DEFAULT_NO_PURCHASE_LEVEL_ID,
):
    """Map an IQ Customer.tier_code + channel ('online'|'pos') to Elinor's numeric level_id."""
    code = (tier_code or "").strip().upper()
    if not code:
        if mapping is not None and "no_purchase" in mapping:
            return mapping.get("no_purchase")
        return no_purchase_level_id

    effective_channel = "online" if code.startswith(ONLINE_CODE_PREFIX) else (channel if channel in ("online", "pos") else "online")
    base_code = code[len(ONLINE_CODE_PREFIX):] if code.startswith(ONLINE_CODE_PREFIX) else code

    if mapping is not None and ("online" in mapping or "pos" in mapping):
        table = mapping.get(effective_channel) or {}
    elif mapping is not None:
        table = mapping
    else:
        table = DEFAULT_POS_TIER_TO_LEVEL_ID if effective_channel == "pos" else DEFAULT_ONLINE_TIER_TO_LEVEL_ID

    if code in table:
        return table[code]
    if base_code in table:
        return table[base_code]
    return None


class ElinorLevelsClient:
    """Client for POST /v1/customer-import-levels-api (Bearer token auth)."""

    def __init__(self, url=None, api_key=None, *, session=None, rate_limit_per_minute=None, timeout=20, sleep=None):
        self.url = (url or getattr(settings, "ELINOR_LEVELS_API_URL", "") or "").strip()
        self.api_key = (api_key or getattr(settings, "ELINOR_LEVELS_API_KEY", "") or "").strip()
        per_minute = max(1, int(rate_limit_per_minute or getattr(settings, "ELINOR_RATE_LIMIT_PER_MINUTE", 45)))
        self.min_interval = 60.0 / per_minute
        self.timeout = timeout
        self._sleep = sleep or time.sleep
        self._last_request_at = 0.0
        self.requests_made = 0
        self.session = session or requests.Session()

    def push_batch(self, users):
        if not self.url:
            raise ElinorApiError("ELINOR_LEVELS_API_URL is not configured.")
        if not self.api_key:
            raise ElinorApiError("ELINOR_LEVELS_API_KEY is not configured.")
        if not users:
            return {"message": "", "updated_count": 0, "errors_count": 0, "errors": []}

        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
        }
        last_error = None
        for attempt in range(3):
            self._throttle()
            try:
                response = self.session.post(self.url, json={"users": users}, headers=headers, timeout=self.timeout)
                self.requests_made += 1
            except requests.RequestException as exc:
                last_error = ElinorApiError(f"Levels API network error: {exc}", retryable=True)
                self._sleep(min(2.0 * (attempt + 1), 5.0))
                continue

            try:
                payload = response.json()
            except ValueError:
                payload = {"raw": response.text[:500]}

            if response.status_code in (200, 207):
                return {
                    "message": payload.get("message", "") if isinstance(payload, dict) else "",
                    "updated_count": int(payload.get("updated_count", 0)) if isinstance(payload, dict) else 0,
                    "errors_count": int(payload.get("errors_count", 0)) if isinstance(payload, dict) else 0,
                    "errors": list(payload.get("errors") or []) if isinstance(payload, dict) else [],
                }

            retryable = response.status_code == 429 or response.status_code >= 500
            msg = payload.get("message") if isinstance(payload, dict) else None
            last_error = ElinorApiError(
                msg or f"Levels API returned HTTP {response.status_code}",
                status_code=response.status_code,
                payload=payload,
                retryable=retryable,
            )
            if retryable and attempt < 2:
                self._sleep(min(2.0 * (attempt + 1), 5.0))
                continue
            raise last_error

        raise last_error or ElinorApiError("Levels API request failed.")

    def _throttle(self):
        elapsed = time.monotonic() - self._last_request_at
        if elapsed < self.min_interval:
            self._sleep(self.min_interval - elapsed)
        self._last_request_at = time.monotonic()


def _iter_batches(items, size):
    for idx in range(0, len(items), size):
        yield items[idx:idx + size]


def _customer_channel_counts(customer_ids=None):
    """Return (online_counts, pos_counts) dicts keyed by customer_id."""
    order_qs = Order.objects.filter(customer_id__isnull=False).exclude(status__in=_EXCLUDED_ONLINE_STATUSES)
    pos_qs = PosSale.objects.filter(customer_id__isnull=False, deleted_at__isnull=True, is_cancelled=False, type="sell")
    if customer_ids is not None and len(customer_ids) <= 5000:
        order_qs = order_qs.filter(customer_id__in=customer_ids)
        pos_qs = pos_qs.filter(customer_id__in=customer_ids)
    online_counts = dict(order_qs.values("customer_id").annotate(c=Count("id")).values_list("customer_id", "c"))
    pos_counts = dict(pos_qs.values("customer_id").annotate(c=Count("id")).values_list("customer_id", "c"))
    return online_counts, pos_counts


def export_customer_levels(
    *,
    client=None,
    mobiles=None,
    limit=None,
    batch_size=50,
    dry_run=True,
    include_no_purchase=True,
    mapping=None,
    on_progress=None,
):
    """Collect customer tier mappings and optionally push them in batches to Elinor."""
    active_mapping = mapping if mapping is not None else current_levels_mapping()
    no_purchase_id = DEFAULT_NO_PURCHASE_LEVEL_ID if include_no_purchase else None
    qs = Customer.objects.order_by("source_id").only("id", "source_id", "mobile", "tier_code", "tier_channel")

    mobile_filter = {canonical_mobile(m) for m in (mobiles or []) if canonical_mobile(m)}
    if not mobile_filter:
        op_ids = operator_customer_ids()
        if op_ids:
            qs = qs.exclude(pk__in=op_ids)

    customers = []
    seen_mobiles = set()
    skipped_reasons = Counter()
    total_scanned = 0

    for customer in qs.iterator(chunk_size=1000):
        mobile = canonical_mobile(customer.mobile)
        if mobile_filter and mobile not in mobile_filter:
            continue
        total_scanned += 1
        if len(mobile) != VALID_MOBILE_LENGTH or not mobile.startswith("09"):
            skipped_reasons["invalid_mobile"] += 1
            continue
        if mobile in seen_mobiles:
            skipped_reasons["duplicate_mobile"] += 1
            continue
        seen_mobiles.add(mobile)
        customers.append((customer, mobile))
        if limit and len(customers) >= limit:
            break

    need_channel_lookup = [c.id for c, _m in customers if c.tier_code and c.tier_channel not in ("online", "pos")]
    online_counts, pos_counts = _customer_channel_counts(need_channel_lookup) if need_channel_lookup else ({}, {})

    payload_rows = []
    for customer, mobile in customers:
        if customer.tier_channel in ("online", "pos"):
            ch = customer.tier_channel
        else:
            oc = online_counts.get(customer.id, 0)
            pc = pos_counts.get(customer.id, 0)
            ch = "pos" if pc >= oc and pc > 0 else "online"

        eff_no_purchase = no_purchase_id
        if isinstance(active_mapping, dict) and "no_purchase" in active_mapping and include_no_purchase:
            eff_no_purchase = active_mapping.get("no_purchase")

        level_id = resolve_level_id(
            customer.tier_code,
            channel=ch,
            mapping=active_mapping,
            no_purchase_level_id=eff_no_purchase,
        )
        if level_id is None:
            skipped_reasons[f"unmapped:{customer.tier_code or 'empty'}"] += 1
            continue
        payload_rows.append({"mobile": mobile, "level_id": level_id})

    result = {
        "dry_run": dry_run,
        "total_scanned": total_scanned,
        "mapped_count": len(payload_rows),
        "skipped": dict(skipped_reasons),
        "batches": 0,
        "updated_count": 0,
        "errors_count": 0,
        "errors": [],
        "sample_payload": payload_rows[:5],
    }
    if dry_run or not payload_rows:
        return result

    active_client = client or ElinorLevelsClient()
    batch_size = max(1, int(batch_size))
    batches = list(_iter_batches(payload_rows, batch_size))
    total_batches = len(batches)
    result["total_batches"] = total_batches
    logger.info("Levels export starting: mapped=%d total_batches=%d batch_size=%d", len(payload_rows), total_batches, batch_size)
    if on_progress:
        on_progress(result)
    for idx, batch in enumerate(batches, start=1):
        res = active_client.push_batch(batch)
        result["batches"] += 1
        result["updated_count"] += res["updated_count"]
        result["errors_count"] += res["errors_count"]
        if res["errors"]:
            result["errors"].extend(res["errors"][:50 - len(result["errors"])])
        if idx == 1 or idx % 10 == 0 or idx == total_batches:
            logger.info(
                "Levels export progress: batch=%d/%d updated=%d errors=%d",
                idx,
                total_batches,
                result["updated_count"],
                result["errors_count"],
            )
            if on_progress:
                on_progress(result)
    return result


def levels_export_interval_days():
    return max(1, int(getattr(settings, "ELINOR_LEVELS_EXPORT_INTERVAL_DAYS", DEFAULT_LEVELS_EXPORT_INTERVAL_DAYS) or DEFAULT_LEVELS_EXPORT_INTERVAL_DAYS))


def levels_export_configured():
    return bool(
        (getattr(settings, "ELINOR_LEVELS_API_URL", "") or "").strip()
        and (getattr(settings, "ELINOR_LEVELS_API_KEY", "") or "").strip()
    )


def clear_stale_levels_runs(minutes=3):
    cutoff = timezone.now() - timedelta(minutes=minutes)
    for run in SyncRun.objects.filter(kind=SyncRun.KIND_LEVELS, status=SyncRun.STATUS_RUNNING):
        report = run.report or {}
        beat = parse_datetime(str(report.get("heartbeat") or "")) or run.started_at
        if beat < cutoff:
            run.status = SyncRun.STATUS_FAILED
            run.finished_at = timezone.now()
            run.error_message = "اجرای قبلی متوقف شده بود و بسته شد."
            run.save(update_fields=["status", "finished_at", "error_message"])


def run_customer_levels_export(*, client=None, batch_size=100, force=False, if_due=False):
    """Run a tracked customer levels export, enforcing the 60-day schedule when if_due=True."""
    if if_due and client is None and not levels_export_configured():
        return {"skipped": "not_configured"}

    interval_days = levels_export_interval_days()
    cursor, _ = SyncCursor.objects.get_or_create(key=LEVELS_CURSOR_KEY, defaults={"value": {}})
    if if_due and not force:
        last_dt = parse_datetime(str((cursor.value or {}).get("last_success_at") or ""))
        if last_dt is not None:
            next_due = last_dt + timedelta(days=interval_days)
            if timezone.now() < next_due:
                return {"skipped": "not_due", "next_due_at": next_due.isoformat()}

    clear_stale_levels_runs(minutes=3)

    if SyncRun.objects.filter(kind=SyncRun.KIND_LEVELS, status=SyncRun.STATUS_RUNNING).exists():
        if if_due:
            return {"skipped": "already_running"}
        raise ElinorApiError("ارسال سطح مشتریان هم‌اکنون در حال اجرا است.")

    run = SyncRun.objects.create(
        kind=SyncRun.KIND_LEVELS,
        status=SyncRun.STATUS_RUNNING,
        report={"heartbeat": timezone.now().isoformat()},
    )

    def _save_progress(progress):
        run.customers_upserted = progress["updated_count"]
        run.requests_made = progress["batches"]
        run.report = {
            **progress,
            "sample_payload": progress.get("sample_payload", [])[:5],
            "heartbeat": timezone.now().isoformat(),
        }
        run.save(update_fields=["customers_upserted", "requests_made", "report"])

    try:
        summary = export_customer_levels(
            client=client,
            batch_size=batch_size,
            dry_run=False,
            include_no_purchase=True,
            on_progress=_save_progress,
        )
    except Exception as exc:
        run.status = SyncRun.STATUS_FAILED
        run.finished_at = timezone.now()
        run.error_message = str(exc)
        run.save(update_fields=["status", "finished_at", "error_message"])
        raise

    finished_at = timezone.now()
    next_due_at = finished_at + timedelta(days=interval_days)
    run.status = SyncRun.STATUS_SUCCESS
    run.finished_at = finished_at
    run.customers_upserted = summary["updated_count"]
    run.requests_made = summary["batches"]
    run.report = summary
    run.save(update_fields=["status", "finished_at", "customers_upserted", "requests_made", "report"])

    cursor.value = {
        "last_success_at": finished_at.isoformat(),
        "next_due_at": next_due_at.isoformat(),
        "mapped_count": summary["mapped_count"],
        "updated_count": summary["updated_count"],
        "errors_count": summary["errors_count"],
    }
    cursor.save(update_fields=["value", "updated_at"])
    return {**summary, "next_due_at": next_due_at.isoformat()}
