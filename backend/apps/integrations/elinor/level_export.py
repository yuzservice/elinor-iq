"""Export customer tiers from Elinor IQ to Elinor's customer-import-levels API."""

from collections import Counter
from datetime import timedelta
import logging
import time

import requests
from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.customers.models import Customer
from apps.customers.operators import canonical_mobile, operator_customer_ids
from apps.customers.tier_rules import ONLINE_CODE_PREFIX

from .client import ElinorApiError
from .models import SyncCursor, SyncRun

logger = logging.getLogger(__name__)

LEVELS_CURSOR_KEY = "customer_levels_export"
DEFAULT_LEVELS_EXPORT_INTERVAL_DAYS = 60

DEFAULT_TIER_TO_LEVEL_ID = {
    "VIP": 1,
    "DIAMOND": 2,
    "GOLD_1": 3,
    "GOLD_2": 4,
    "SILVER": 5,
    "BRONZE_1": 6,
    "BRONZE_2": 7,
    "BRONZE_3": 8,
}
DEFAULT_NO_PURCHASE_LEVEL_ID = 27
VALID_MOBILE_LENGTH = 11


def resolve_level_id(tier_code, *, mapping=None, no_purchase_level_id=DEFAULT_NO_PURCHASE_LEVEL_ID):
    """Map an IQ Customer.tier_code to Elinor's numeric CustomerLevel.source_id."""
    code = (tier_code or "").strip().upper()
    if not code:
        return no_purchase_level_id
    table = mapping if mapping is not None else DEFAULT_TIER_TO_LEVEL_ID
    if code in table:
        return table[code]
    if code.startswith(ONLINE_CODE_PREFIX):
        base_code = code[len(ONLINE_CODE_PREFIX):]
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


def export_customer_levels(
    *,
    client=None,
    mobiles=None,
    limit=None,
    batch_size=50,
    dry_run=True,
    include_no_purchase=True,
    mapping=None,
):
    """Collect customer tier mappings and optionally push them in batches to Elinor."""
    no_purchase_id = DEFAULT_NO_PURCHASE_LEVEL_ID if include_no_purchase else None
    qs = Customer.objects.order_by("source_id").only("id", "source_id", "mobile", "tier_code")

    mobile_filter = {canonical_mobile(m) for m in (mobiles or []) if canonical_mobile(m)}
    if not mobile_filter:
        op_ids = operator_customer_ids()
        if op_ids:
            qs = qs.exclude(pk__in=op_ids)

    payload_rows = []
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
        level_id = resolve_level_id(customer.tier_code, mapping=mapping, no_purchase_level_id=no_purchase_id)
        if level_id is None:
            skipped_reasons[f"unmapped:{customer.tier_code or 'empty'}"] += 1
            continue
        seen_mobiles.add(mobile)
        payload_rows.append({"mobile": mobile, "level_id": level_id})
        if limit and len(payload_rows) >= limit:
            break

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
    for batch in _iter_batches(payload_rows, batch_size):
        res = active_client.push_batch(batch)
        result["batches"] += 1
        result["updated_count"] += res["updated_count"]
        result["errors_count"] += res["errors_count"]
        if res["errors"]:
            result["errors"].extend(res["errors"][:50 - len(result["errors"])])
    return result


def levels_export_interval_days():
    return max(1, int(getattr(settings, "ELINOR_LEVELS_EXPORT_INTERVAL_DAYS", DEFAULT_LEVELS_EXPORT_INTERVAL_DAYS) or DEFAULT_LEVELS_EXPORT_INTERVAL_DAYS))


def levels_export_configured():
    return bool(
        (getattr(settings, "ELINOR_LEVELS_API_URL", "") or "").strip()
        and (getattr(settings, "ELINOR_LEVELS_API_KEY", "") or "").strip()
    )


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

    stale_cutoff = timezone.now() - timedelta(minutes=30)
    SyncRun.objects.filter(
        kind=SyncRun.KIND_LEVELS,
        status=SyncRun.STATUS_RUNNING,
        started_at__lt=stale_cutoff,
    ).update(status=SyncRun.STATUS_FAILED, finished_at=timezone.now(), error_message="Cleared stale levels export run.")

    if SyncRun.objects.filter(kind=SyncRun.KIND_LEVELS, status=SyncRun.STATUS_RUNNING).exists():
        if if_due:
            return {"skipped": "already_running"}
        raise ElinorApiError("ارسال سطح مشتریان هم‌اکنون در حال اجرا است.")

    run = SyncRun.objects.create(kind=SyncRun.KIND_LEVELS, status=SyncRun.STATUS_RUNNING)
    try:
        summary = export_customer_levels(
            client=client,
            batch_size=batch_size,
            dry_run=False,
            include_no_purchase=True,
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
