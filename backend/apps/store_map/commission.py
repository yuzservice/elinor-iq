"""Store commission report («فروشگاه ← پورسانت»): hourly branch sales by staff, lines and website categories.

Reads raw POS item lines directly (because product_daily_sales is daily-only) using the shared helpers of
apps.sales.semantics (qualifying sold lines minus in-store returns on visible store branches, Tehran local wall-clock
time). Adjacent shifts use half-open [hour_from, hour_to) intervals so invoices on a boundary minute count once."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, OuterRef, Q, Sum
from django.db.models.functions import Coalesce, TruncTime
from django.utils import timezone

from apps.customers.operators import exclude_operator_sales
from apps.products.categories import tree
from apps.products.models import Product, ProductCategory
from apps.sales.invoices import ALL_BRANCHES as ALL_CASHIER_BRANCH, cashier_options
from apps.sales.models import PosSale, SalesLine
from apps.sales.semantics import (
    exclude_hidden_lines,
    pos_refund_items,
    sales_line_label,
    visible_pos_items,
    visible_sales_lines,
)

from .codes import display_title, latin_digits, short_code
from .errors import Invalid
from .models import StoreCommissionLine, StoreCommissionStaff

TEHRAN = ZoneInfo("Asia/Tehran")
MINUTES_PER_DAY = 24 * 60


def store_lines():
    """Visible store branches only (never ONLINE or HIDDEN_SALES_LINES)."""
    return [line for line in visible_sales_lines() if line != SalesLine.ONLINE]


def parse_branch(raw, default_branch=None):
    """Return (branch_key, [lines]) or (None, None) when an unknown/hidden line is explicitly requested."""
    lines = store_lines()
    value = str(raw or "").strip().upper()
    if not value:
        if default_branch in lines:
            return default_branch, [default_branch]
        if default_branch == "ALL" and lines:
            return "ALL", list(lines)
        default = SalesLine.SARI if SalesLine.SARI in lines else ("ALL" if lines else None)
        if default is None:
            return None, None
        return default, ([default] if default != "ALL" else list(lines))
    if value == "ALL":
        return "ALL", list(lines)
    if value in lines:
        return value, [value]
    return None, None


def _parse_date(raw, fallback):
    try:
        return date.fromisoformat(latin_digits(str(raw or "").strip()))
    except (TypeError, ValueError):
        return fallback


def parse_dates(params, today=None):
    today = today or timezone.localdate()
    start = _parse_date(params.get("from"), today)
    end = _parse_date(params.get("to"), start)
    return (start, end) if start <= end else (end, start)


def _parse_clock(raw, fallback_minutes):
    text = latin_digits(str(raw or "").strip())
    if ":" not in text:
        return fallback_minutes
    hh, _, mm = text.partition(":")
    if not (hh.isdigit() and mm.isdigit()):
        return fallback_minutes
    minutes = int(hh) * 60 + int(mm)
    if 0 <= minutes <= MINUTES_PER_DAY and int(mm) < 60:
        return minutes
    return fallback_minutes


def _fmt_minutes(minutes):
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def parse_hours(params):
    """Parse HH:MM boundaries in Tehran local time; returns (from_min, to_min, label_from, label_to)."""
    m_from = _parse_clock(params.get("hour_from"), 0)
    m_to = _parse_clock(params.get("hour_to"), MINUTES_PER_DAY)
    if m_from > m_to:
        m_from, m_to = m_to, m_from
    return m_from, m_to, _fmt_minutes(m_from), _fmt_minutes(m_to)


def parse_ids(raw):
    if isinstance(raw, (list, tuple)):
        parts = raw
    else:
        parts = str(raw or "").split(",")
    seen, out = set(), []
    for part in parts:
        token = latin_digits(str(part).strip())
        if token.isdigit():
            val = int(token)
            if val > 0 and val not in seen:
                seen.add(val)
                out.append(val)
    return out


def _category_node_map():
    return {n["id"]: n for n in tree(include_inactive=True)}


def _serialize_line(line, node_map):
    cids = [cid for cid in (line.category_ids or []) if cid in node_map]
    staff_count = getattr(line, "live_staff_count", None)
    if staff_count is None:
        staff_count = line.staff_members.filter(deleted_at__isnull=True).count()
    return {
        "id": line.id,
        "name": line.name,
        "category_ids": cids,
        "categories": [{"id": cid, "label": node_map[cid]["label"]} for cid in cids],
        "staff_count": staff_count,
    }


def _cashier_names(ids):
    """{cashier_source_id: display name} from the cached cashier list of the invoices page (one cached aggregate)."""
    wanted = {int(cid) for cid in ids}
    if not wanted:
        return {}
    names = {}
    for row in cashier_options(ALL_CASHIER_BRANCH):
        if row["id"] in wanted:
            names[row["id"]] = row["name"] or f"صندوق {row['id']}"
    return {cid: names.get(cid, f"صندوق {cid}") for cid in wanted}


def _serialize_staff(staff):
    live_lines = [line for line in staff.lines.all() if line.deleted_at is None]
    live_lines.sort(key=lambda l: (l.name, l.id))
    cashier_ids = [int(cid) for cid in (staff.cashier_ids or [])]
    names = _cashier_names(cashier_ids)
    return {
        "id": staff.id,
        "name": staff.name,
        "branch": staff.branch,
        "branch_label": sales_line_label(staff.branch) if staff.branch else "همه شعب",
        "default_hour_from": _fmt_minutes(staff.default_minute_from),
        "default_hour_to": _fmt_minutes(staff.default_minute_to),
        "line_ids": [line.id for line in live_lines],
        "lines": [{"id": line.id, "name": line.name} for line in live_lines],
        "cashier_ids": cashier_ids,
        "cashiers": [{"id": cid, "name": names.get(cid, f"صندوق {cid}")} for cid in cashier_ids],
        "cashier_rate": float(staff.cashier_rate or 0),
    }


def list_commission_lines():
    node_map = _category_node_map()
    qs = (
        StoreCommissionLine.objects.filter(deleted_at__isnull=True)
        .annotate(live_staff_count=Count("staff_members", filter=Q(staff_members__deleted_at__isnull=True), distinct=True))
        .order_by("name", "id")
    )
    return [_serialize_line(line, node_map) for line in qs]


def save_commission_line(line_id, data, user):
    name = str((data or {}).get("name") or "").strip()
    if not name or len(name) > 80:
        raise Invalid("نام لاین باید بین ۱ تا ۸۰ کاراکتر باشد.")
    node_map = _category_node_map()
    category_ids = [cid for cid in parse_ids((data or {}).get("category_ids")) if cid in node_map]

    dup_qs = StoreCommissionLine.objects.filter(deleted_at__isnull=True, name=name)
    if line_id is not None:
        dup_qs = dup_qs.exclude(pk=line_id)
    if dup_qs.exists():
        raise Invalid("لاینی با این نام قبلاً ثبت شده است.")

    try:
        with transaction.atomic():
            if line_id is None:
                line = StoreCommissionLine.objects.create(name=name, category_ids=category_ids, updated_by=user)
            else:
                line = StoreCommissionLine.objects.filter(pk=line_id, deleted_at__isnull=True).first()
                if line is None:
                    return None
                line.name = name
                line.category_ids = category_ids
                line.updated_by = user
                line.save(update_fields=["name", "category_ids", "updated_by", "updated_at"])
    except IntegrityError as exc:
        raise Invalid("لاینی با این نام قبلاً ثبت شده است.") from exc
    return _serialize_line(line, node_map)


def delete_commission_line(line_id, user):
    with transaction.atomic():
        line = StoreCommissionLine.objects.filter(pk=line_id, deleted_at__isnull=True).first()
        if line is None:
            return False
        line.deleted_at = timezone.now()
        line.updated_by = user
        line.save(update_fields=["deleted_at", "updated_by", "updated_at"])
        line.staff_members.clear()
    return True


def list_commission_staff():
    qs = StoreCommissionStaff.objects.filter(deleted_at__isnull=True).prefetch_related("lines").order_by("name", "id")
    return [_serialize_staff(staff) for staff in qs]


def save_commission_staff(staff_id, data, user):
    name = str((data or {}).get("name") or "").strip()
    if not name or len(name) > 80:
        raise Invalid("نام کارمند باید بین ۱ تا ۸۰ کاراکتر باشد.")
    raw_branch = str((data or {}).get("branch") or "").strip().upper()
    if raw_branch in ("", "ALL"):
        branch = ""
    elif raw_branch in store_lines():
        branch = raw_branch
    else:
        raise Invalid("شعبه انتخاب‌شده نامعتبر است.")

    line_ids = parse_ids((data or {}).get("line_ids"))
    live_lines = list(StoreCommissionLine.objects.filter(id__in=line_ids, deleted_at__isnull=True))
    if len(live_lines) != len(line_ids):
        raise Invalid("یکی از دسته‌بندی‌های رگال انتخاب‌شده معتبر نیست.")

    cashier_ids = parse_ids((data or {}).get("cashier_ids"))
    if cashier_ids:
        known = set(
            PosSale.objects.filter(cashier_source_id__in=cashier_ids)
            .values_list("cashier_source_id", flat=True)
            .distinct()
        )
        if any(cid not in known for cid in cashier_ids):
            raise Invalid("یکی از صندوقدارهای انتخاب‌شده در فاکتورها پیدا نشد.")
    if not live_lines and not cashier_ids:
        raise Invalid("برای کارمند حداقل یک دسته‌بندی رگال یا یک صندوقدار انتخاب کنید.")
    try:
        cashier_rate = Decimal(str((data or {}).get("cashier_rate", 0) or 0))
    except Exception as exc:
        raise Invalid("ضریب پورسانت صندوق نامعتبر است.") from exc
    if not cashier_rate.is_finite() or cashier_rate < 0:
        raise Invalid("ضریب پورسانت صندوق باید عددی نامنفی و معتبر باشد.")
    cashier_rate = cashier_rate.quantize(Decimal("0.01"))

    default_m_from = _parse_clock((data or {}).get("default_hour_from"), 570)
    default_m_to = _parse_clock((data or {}).get("default_hour_to"), 1350)
    if not (0 <= default_m_from < default_m_to <= MINUTES_PER_DAY):
        raise Invalid("ساعت ورود و خروج پیش‌فرض نامعتبر است.")

    dup_qs = StoreCommissionStaff.objects.filter(deleted_at__isnull=True, name=name)
    if staff_id is not None:
        dup_qs = dup_qs.exclude(pk=staff_id)
    if dup_qs.exists():
        raise Invalid("کارمندی با این نام قبلاً ثبت شده است.")

    try:
        with transaction.atomic():
            if staff_id is None:
                staff = StoreCommissionStaff.objects.create(
                    name=name,
                    branch=branch,
                    default_minute_from=default_m_from,
                    default_minute_to=default_m_to,
                    cashier_ids=cashier_ids,
                    cashier_rate=cashier_rate,
                    updated_by=user,
                )
            else:
                staff = StoreCommissionStaff.objects.filter(pk=staff_id, deleted_at__isnull=True).first()
                if staff is None:
                    return None
                staff.name = name
                staff.branch = branch
                staff.default_minute_from = default_m_from
                staff.default_minute_to = default_m_to
                staff.cashier_ids = cashier_ids
                staff.cashier_rate = cashier_rate
                staff.updated_by = user
                staff.save(
                    update_fields=[
                        "name",
                        "branch",
                        "default_minute_from",
                        "default_minute_to",
                        "cashier_ids",
                        "cashier_rate",
                        "updated_by",
                        "updated_at",
                    ]
                )
            staff.lines.set(live_lines)
    except IntegrityError as exc:
        raise Invalid("کارمندی با این نام قبلاً ثبت شده است.") from exc
    return _serialize_staff(staff)


def delete_commission_staff(staff_id, user):
    with transaction.atomic():
        staff = StoreCommissionStaff.objects.filter(pk=staff_id, deleted_at__isnull=True).first()
        if staff is None:
            return False
        staff.deleted_at = timezone.now()
        staff.updated_by = user
        staff.save(update_fields=["deleted_at", "updated_by", "updated_at"])
    return True


def _subtree_map(nodes, selected_ids):
    """Resolve {selected_id: {all_descendant_category_ids}} strictly from the loaded tree (0 extra DB queries)."""
    children = defaultdict(list)
    for node in nodes:
        children[node["parent_id"]].append(node["id"])
    out = {}
    for root_id in selected_ids:
        seen, stack = set(), [root_id]
        while stack:
            cur = stack.pop()
            if cur in seen:
                continue
            seen.add(cur)
            stack.extend(children[cur])
        out[root_id] = seen
    return out


def _sum_pos_items(base_qs, lines, start_dt, end_dt, m_from, m_to, category_ids):
    """Aggregate quantities per product_id for POS items within the Tehran date + [hour_from, hour_to) slice."""
    qs = base_qs.filter(
        product_id__isnull=False,
        pos_sale__sales_line__in=lines,
        pos_sale__created_at__gte=start_dt,
        pos_sale__created_at__lt=end_dt,
    )
    if category_ids is not None:
        qs = qs.filter(
            Exists(ProductCategory.objects.filter(product_id=OuterRef("product_id"), category_id__in=category_ids))
        )
    if settings.PRODUCTS_EXCLUDE_INTERNAL_SALES:
        qs = exclude_operator_sales(qs, "pos_sale__customer_id")
    if not (m_from == 0 and m_to == MINUTES_PER_DAY):
        qs = qs.annotate(_local_time=TruncTime("pos_sale__created_at", tzinfo=TEHRAN)).filter(
            _local_time__gte=time(m_from // 60, m_from % 60),
        )
        if m_to < MINUTES_PER_DAY:
            qs = qs.filter(_local_time__lt=time(m_to // 60, m_to % 60))
    return {
        row["product_id"]: int(row["qty"] or 0)
        for row in qs.values("product_id").annotate(qty=Coalesce(Sum("quantity"), 0))
    }


def _resolve_active_lines(params):
    """Collect active StoreCommissionLine objects from `staff_id` and explicit `line_ids`, plus optional staff object."""
    staff_obj = None
    raw_staff = latin_digits(str(params.get("staff_id") or "").strip())
    if raw_staff.isdigit():
        staff_obj = (
            StoreCommissionStaff.objects.filter(pk=int(raw_staff), deleted_at__isnull=True)
            .prefetch_related("lines")
            .first()
        )
    explicit_line_ids = parse_ids(params.get("line_ids"))
    by_id = {}
    if staff_obj is not None:
        for line in staff_obj.lines.filter(deleted_at__isnull=True).order_by("name", "id"):
            by_id[line.id] = line
    if explicit_line_ids:
        found = {
            line.id: line
            for line in StoreCommissionLine.objects.filter(id__in=explicit_line_ids, deleted_at__isnull=True)
        }
        for lid in explicit_line_ids:
            if lid in found:
                by_id[lid] = found[lid]
    return staff_obj, list(by_id.values())


def commission_report(params, today=None):
    """Return hourly branch unit counts per matched product, selected lines, and selected categories."""
    staff_obj, active_lines = _resolve_active_lines(params)
    staff_default_branch = (staff_obj.branch or "ALL") if staff_obj is not None else None
    branch_key, lines = parse_branch(params.get("branch"), default_branch=staff_default_branch)
    if branch_key is None:
        return None

    date_from, date_to = parse_dates(params, today=today)
    m_from, m_to, label_from, label_to = parse_hours(params)
    all_store_lines = store_lines()

    nodes = tree(include_inactive=True)
    node_map = {n["id"]: n for n in nodes}
    requested_cats = [cid for cid in parse_ids(params.get("category_ids")) if cid in node_map]

    line_cat_roots = {
        line.id: [cid for cid in (line.category_ids or []) if cid in node_map]
        for line in active_lines
    }
    all_root_ids = set(requested_cats)
    for cids in line_cat_roots.values():
        all_root_ids.update(cids)

    desc_map = _subtree_map(nodes, all_root_ids) if all_root_ids else {}
    line_scopes = {
        lid: set().union(*(desc_map[cid] for cid in cids)) if cids else set()
        for lid, cids in line_cat_roots.items()
    }
    has_scope_filters = bool(active_lines) or bool(requested_cats)
    all_cat_scope = set().union(*desc_map.values()) if has_scope_filters else None

    empty_hour_window = m_from >= m_to or m_from >= MINUTES_PER_DAY
    has_query = bool(lines) and not empty_hour_window and (all_cat_scope is None or bool(all_cat_scope))

    if has_query:
        start_dt = datetime.combine(date_from, time.min, tzinfo=TEHRAN)
        end_dt = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=TEHRAN)
        sold_map = _sum_pos_items(visible_pos_items(), lines, start_dt, end_dt, m_from, m_to, all_cat_scope)
        ret_map = _sum_pos_items(exclude_hidden_lines(pos_refund_items()), lines, start_dt, end_dt, m_from, m_to, all_cat_scope)
    else:
        sold_map, ret_map = {}, {}

    pids = {pid for pid in (set(sold_map) | set(ret_map)) if sold_map.get(pid, 0) != 0 or ret_map.get(pid, 0) != 0}
    titles = dict(Product.objects.filter(id__in=pids).values_list("id", "title")) if pids else {}

    pid_direct_cats = defaultdict(set)
    if pids:
        link_qs = ProductCategory.objects.filter(product_id__in=pids)
        if all_cat_scope is not None:
            link_qs = link_qs.filter(category_id__in=all_cat_scope)
        for pid, cat_id in link_qs.values_list("product_id", "category_id"):
            pid_direct_cats[pid].add(cat_id)

    results = []
    cat_matched_pids = {cid: [] for cid in requested_cats}
    line_matched_pids = {line.id: [] for line in active_lines}
    for pid in pids:
        sold = sold_map.get(pid, 0)
        returned = ret_map.get(pid, 0)
        units = sold - returned
        raw_title = titles.get(pid, "")
        direct = pid_direct_cats.get(pid, set())

        row_line_objs = []
        for line in active_lines:
            if direct & line_scopes[line.id]:
                line_matched_pids[line.id].append(pid)
                row_line_objs.append({"id": line.id, "name": line.name})

        if requested_cats:
            row_cat_ids = [cid for cid in requested_cats if direct & desc_map[cid]]
            for cid in row_cat_ids:
                cat_matched_pids[cid].append(pid)
        else:
            row_cat_ids = sorted(direct, key=lambda c: node_map.get(c, {}).get("label", ""))

        results.append({
            "id": pid,
            "short_code": short_code(pid, raw_title),
            "title": display_title(raw_title) or f"کالا #{pid}",
            "sold": sold,
            "returned": returned,
            "units": units,
            "lines": row_line_objs,
            "categories": [{"id": cid, "label": node_map[cid]["label"]} for cid in row_cat_ids if cid in node_map],
        })

    results.sort(key=lambda row: (-row["units"], -row["sold"], row["id"]))

    # Per-line totals: each selected line receives the full count of every product in its assigned categories.
    line_totals = []
    for line in active_lines:
        member_pids = line_matched_pids[line.id]
        l_sold = sum(sold_map.get(pid, 0) for pid in member_pids)
        l_ret = sum(ret_map.get(pid, 0) for pid in member_pids)
        line_totals.append({
            "id": line.id,
            "name": line.name,
            "sold": l_sold,
            "returned": l_ret,
            "units": l_sold - l_ret,
        })
    line_totals.sort(key=lambda row: (-row["units"], -row["sold"], row["id"]))

    # Per-category summary: every category receives the full count of products belonging to it.
    category_totals = []
    if requested_cats:
        for cid in requested_cats:
            member_pids = cat_matched_pids[cid]
            c_sold = sum(sold_map.get(pid, 0) for pid in member_pids)
            c_ret = sum(ret_map.get(pid, 0) for pid in member_pids)
            category_totals.append({
                "id": cid,
                "label": node_map[cid]["label"],
                "sold": c_sold,
                "returned": c_ret,
                "units": c_sold - c_ret,
            })
    elif pids:
        by_cat = {}
        for row in results:
            for cat in row["categories"]:
                cid = cat["id"]
                bucket = by_cat.setdefault(cid, {"id": cid, "label": cat["label"], "sold": 0, "returned": 0, "units": 0})
                bucket["sold"] += row["sold"]
                bucket["returned"] += row["returned"]
                bucket["units"] += row["units"]
        category_totals = list(by_cat.values())

    category_totals.sort(key=lambda row: (-row["units"], -row["sold"], row["id"]))

    return {
        "branch": branch_key,
        "branches": [{"key": line, "label": sales_line_label(line)} for line in all_store_lines],
        "staff": (
            {"id": staff_obj.id, "name": staff_obj.name, "branch": staff_obj.branch}
            if staff_obj is not None
            else None
        ),
        "range": {
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "hour_from": label_from,
            "hour_to": label_to,
        },
        "total": {
            "units": sum(row["units"] for row in results),
            "sold": sum(row["sold"] for row in results),
            "returned": sum(row["returned"] for row in results),
            "products": len(results),
        },
        "lines": line_totals,
        "categories": category_totals,
        "results": results,
    }
