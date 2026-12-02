"""Store commission report («فروشگاه ← پورسانت»): hourly branch sales by selected website categories.

Reads raw POS item lines directly (because product_daily_sales is daily-only) using the shared helpers of
apps.sales.semantics (qualifying sold lines minus in-store returns on visible store branches, Tehran local wall-clock
time). Adjacent shifts use half-open [hour_from, hour_to) intervals so invoices on a boundary minute count once."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db.models import Exists, OuterRef, Sum
from django.db.models.functions import Coalesce, TruncTime
from django.utils import timezone

from apps.customers.operators import exclude_operator_sales
from apps.products.categories import tree
from apps.products.models import Product, ProductCategory
from apps.sales.models import SalesLine
from apps.sales.semantics import (
    exclude_hidden_lines,
    pos_refund_items,
    sales_line_label,
    visible_pos_items,
    visible_sales_lines,
)

from .codes import display_title, latin_digits, short_code

TEHRAN = ZoneInfo("Asia/Tehran")
MINUTES_PER_DAY = 24 * 60


def store_lines():
    """Visible store branches only (never ONLINE or HIDDEN_SALES_LINES)."""
    return [line for line in visible_sales_lines() if line != SalesLine.ONLINE]


def parse_branch(raw):
    """Return (branch_key, [lines]) or (None, None) when an unknown/hidden line is explicitly requested."""
    lines = store_lines()
    value = str(raw or "").strip().upper()
    if not value:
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


def parse_category_ids(raw):
    seen, out = set(), []
    for part in str(raw or "").split(","):
        part = latin_digits(part.strip())
        if part.isdigit():
            val = int(part)
            if val > 0 and val not in seen:
                seen.add(val)
                out.append(val)
    return out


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


def commission_report(params, today=None):
    """Return hourly branch unit counts per matched product and per selected category."""
    branch_key, lines = parse_branch(params.get("branch"))
    if branch_key is None:
        return None
    date_from, date_to = parse_dates(params, today=today)
    m_from, m_to, label_from, label_to = parse_hours(params)
    all_store_lines = store_lines()

    nodes = tree(include_inactive=True)
    node_map = {n["id"]: n for n in nodes}
    requested_cats = [cid for cid in parse_category_ids(params.get("category_ids")) if cid in node_map]

    desc_map = _subtree_map(nodes, requested_cats) if requested_cats else {}
    all_cat_scope = set().union(*desc_map.values()) if desc_map else None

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
    for pid in pids:
        sold = sold_map.get(pid, 0)
        returned = ret_map.get(pid, 0)
        units = sold - returned
        raw_title = titles.get(pid, "")
        direct = pid_direct_cats.get(pid, set())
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
            "categories": [{"id": cid, "label": node_map[cid]["label"]} for cid in row_cat_ids if cid in node_map],
        })

    results.sort(key=lambda row: (-row["units"], -row["sold"], row["id"]))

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
        "categories": category_totals,
        "results": results,
    }
