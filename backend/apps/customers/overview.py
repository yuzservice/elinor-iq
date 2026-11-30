"""Customers page overview: 4 metrics x 8 lenses, compare window, sparklines, tiers.

Definitions: docs/business-rules/customer-overview-metrics.md. Every purchase comes from
apps.sales.semantics; internal accounts are excluded everywhere.
"""

from datetime import date, datetime, time, timedelta

import jdatetime
from django.core.cache import cache
from django.db import connection, transaction
from django.db.models import BooleanField, Count, ExpressionWrapper, F, Q, Sum, Value
from django.utils import timezone

from apps.core.dates import format_jalali_date
from apps.customers.models import Customer, CustomerTierHistory, TierRuleSet
from apps.customers.operators import exclude_operator_sales, operator_customer_ids
from apps.customers.tier_rules import CHANNEL_LABELS, active_rule_set, default_rules, tier_lists
from apps.customers.tiers import _signed_line_sql
from apps.sales.models import PosSaleItem, SalesLine
from apps.sales.semantics import (
    pos_refund_sales,
    qualifying_online_gateway_payments,
    qualifying_online_orders,
    exclude_hidden_lines,
    hidden_sales_lines,
    qualifying_pos_sales,
)

PERIODS = ("30", "month", "90", "365", "custom")
COMPARES = ("prev", "yoy", "custom", "none")
LENSES = ("total", "site", "sari", "gorgan", "shopino", "snappay", "digipay")
LENS_LINE = {"sari": SalesLine.SARI, "gorgan": SalesLine.GORGAN}
ONLINE_DATA_START = date(2022, 1, 12)
POS_DATA_START = date(2025, 5, 31)
# A lens that mixes POS has no full history before POS data starts.
LENS_DATA_START = {
    lens: ONLINE_DATA_START if lens in ("site", "shopino") else POS_DATA_START for lens in LENSES
}
CACHE_SECONDS = 15 * 60
CUSTOM_SPARK_MAX_DAILY_WINDOW = 120

_LENS_SQL = {
    "total": "TRUE",
    "site": "line = 'ONLINE'",
    "sari": f"line = '{SalesLine.SARI}'",
    "gorgan": f"line = '{SalesLine.GORGAN}'",
    "shopino": "shopino",
    "snappay": "snappay",
    "digipay": "digipay",
}


def visible_lenses():
    """LENSES without the lens of a hidden sales line (settings.HIDDEN_SALES_LINES)."""
    hidden = hidden_sales_lines()
    return tuple(lens for lens in LENSES if LENS_LINE.get(lens) not in hidden)


def _parse_iso_range(raw_from, raw_to, today):
    if not raw_from or not raw_to:
        return None
    try:
        a, b = sorted([date.fromisoformat(str(raw_from).strip()), date.fromisoformat(str(raw_to).strip())])
    except ValueError:
        return None
    b = min(b, today)
    a = min(a, b)
    return a, b


def parse_overview_params(params, today=None):
    today = today or timezone.localdate()
    period = params.get("period") or "30"
    compare = params.get("compare") or "prev"
    if period not in PERIODS or compare not in COMPARES:
        return None
    custom_range = None
    if period == "custom":
        custom_range = _parse_iso_range(params.get("from"), params.get("to"), today)
        if custom_range is None:
            return None
    custom_compare = None
    if compare == "custom":
        custom_compare = _parse_iso_range(params.get("cfrom"), params.get("cto"), today)
        if custom_compare is None:
            return None
    return period, compare, custom_range, custom_compare


# --- Windows (local dates, end inclusive) ------------------------------------


def _jalali_month_start(day, back=0):
    j = jdatetime.date.fromgregorian(date=day)
    index = j.year * 12 + (j.month - 1) - back
    return jdatetime.date(index // 12, index % 12 + 1, 1).togregorian()


def _year_back(day):
    j = jdatetime.date.fromgregorian(date=day)
    try:
        return jdatetime.date(j.year - 1, j.month, j.day).togregorian()
    except ValueError:  # Esfand 30 in a non-leap year
        return jdatetime.date(j.year - 1, j.month, j.day - 1).togregorian()


def period_window(period, today, custom_range=None):
    if period == "custom" and custom_range is not None:
        return custom_range
    if period == "month":
        return _jalali_month_start(today), today
    return today - timedelta(days=int(period) - 1), today


def compare_window(window, compare, custom_compare=None):
    if compare == "none":
        return None
    if compare == "custom" and custom_compare is not None:
        return custom_compare
    start, end = window
    if compare == "yoy":
        return _year_back(start), _year_back(end)
    length = (end - start).days + 1
    return start - timedelta(days=length), start - timedelta(days=1)


def spark_windows(period, today, window=None):
    """12 buckets, oldest first."""
    if period in ("30", "90"):
        days = int(period)
        return [
            (today - timedelta(days=days * (12 - i) - 1), today - timedelta(days=days * (11 - i)))
            for i in range(12)
        ]
    if period == "custom" and window is not None:
        start, end = window
        days = (end - start).days + 1
        if days <= CUSTOM_SPARK_MAX_DAILY_WINDOW:
            return [
                (end - timedelta(days=days * (12 - i) - 1), end - timedelta(days=days * (11 - i)))
                for i in range(12)
            ]
        ref = end
    else:
        ref = today
    buckets = []
    for back in range(11, -1, -1):
        start = _jalali_month_start(ref, back)
        end = min(ref, _jalali_month_start(ref, back - 1) - timedelta(days=1))
        buckets.append((start, end))
    return buckets


def _aware(day):
    return timezone.make_aware(datetime.combine(day, time.min), timezone.get_current_timezone())


# --- Events (one row per qualifying invoice, plus POS refund headers for net amount) ----


def _flag(q):
    return ExpressionWrapper(q, output_field=BooleanField())


def _gateway_cte_sql():
    # One scan over successful gateway payments instead of two correlated subqueries per online order.
    return (
        "online_gw AS ("
        "SELECT oi.order_id, "
        "BOOL_OR(op.gateway = 'snapppay') AS snappay, "
        "BOOL_OR(op.gateway = 'digipay') AS digipay "
        "FROM online_payments op "
        "JOIN online_invoices oi ON oi.id = op.invoice_id "
        "WHERE op.status = 'success' AND oi.status = 'success' "
        "AND op.gateway IN ('snapppay', 'digipay') AND oi.order_id IS NOT NULL "
        "GROUP BY oi.order_id)"
    )


def _events_sql(include_internal=False, visible_only=False):
    """`visible_only` drops hidden sales lines (overview report only). CustomerMetrics and call jobs keep every line."""
    scope = (lambda qs: qs) if include_internal else exclude_operator_sales

    def compiled(qs, *columns):
        return qs.order_by().values(*columns).query.sql_with_params()

    online = scope(qualifying_online_orders().filter(customer_id__isnull=False)).annotate(
        oid=F("pk"),
        cid=F("customer_id"),
        at=F("created_at"),
        amt=F("total_amount"),
        line=Value(SalesLine.ONLINE),
        shopino=F("is_shopino"),
    )

    def pos(qs, invoice):
        return scope(qs.filter(customer_id__isnull=False)).annotate(
            sid=F("pk"),
            cid=F("customer_id"),
            at=F("created_at"),
            inv=Value(invoice),
            line=F("sales_line"),
            shopino=Value(False),
            snappay=_flag(Q(snappay_cashier_amount__gt=0)) if invoice else Value(False),
            digipay=_flag(Q(digipay_cashier_amount__gt=0)) if invoice else Value(False),
        )

    # Net POS amount per sale, signed exactly like the tier facts (refund lines negative).
    amounts = PosSaleItem.objects.filter(deleted_at__isnull=True).values("pos_sale_id").annotate(total=Sum(_signed_line_sql()))
    amounts_sql, amounts_params = compiled(amounts, "pos_sale_id", "total")
    online_sql, params = compiled(online, "oid", "cid", "at", "amt", "line", "shopino")
    selects = [
        "SELECT part.cid, part.at, part.amt, TRUE AS inv, part.line, part.shopino, "
        "COALESCE(og.snappay, FALSE) AS snappay, COALESCE(og.digipay, FALSE) AS digipay "
        f"FROM ({online_sql}) part LEFT JOIN online_gw og ON og.order_id = part.oid"
    ]
    params = list(params)
    for qs, invoice in ((qualifying_pos_sales(), True), (pos_refund_sales().filter(is_cancelled=False), False)):
        qs = exclude_hidden_lines(qs) if visible_only else qs
        pos_sql, pos_params = compiled(pos(qs, invoice), "sid", "cid", "at", "inv", "line", "shopino", "snappay", "digipay")
        selects.append(
            "SELECT cid, at, COALESCE(pa.total, 0) AS amt, inv, line, shopino, snappay, digipay "
            f"FROM ({pos_sql}) part LEFT JOIN pos_amounts pa ON pa.pos_sale_id = part.sid"
        )
        params.extend(pos_params)
    return f"{_gateway_cte_sql()}, pos_amounts AS ({amounts_sql}), e AS ({' UNION ALL '.join(selects)})", list(amounts_params) + params


def _overview_ctes(win_ranges):
    """CTEs for `_aggregate`: split `e_inv` (no `pos_sale_items` join, no refund headers) from window-bounded `e_win`."""
    def compiled(qs, *columns):
        return qs.order_by().values(*columns).query.sql_with_params()

    def range_q(ranges, prefix=""):
        combined = None
        for ws, we in ranges:
            clause = Q(**{f"{prefix}created_at__gte": ws, f"{prefix}created_at__lt": we})
            combined = clause if combined is None else (combined | clause)
        return combined

    win_q = range_q(win_ranges)
    pos_item_q = range_q(win_ranges, prefix="pos_sale__")

    online_all = exclude_operator_sales(qualifying_online_orders().filter(customer_id__isnull=False)).annotate(
        oid=F("pk"), cid=F("customer_id"), at=F("created_at"), line=Value(SalesLine.ONLINE), shopino=F("is_shopino"),
    )
    online_all_sql, p_on_all = compiled(online_all, "oid", "cid", "at", "line", "shopino")

    pos_all = exclude_operator_sales(exclude_hidden_lines(qualifying_pos_sales()).filter(customer_id__isnull=False)).annotate(
        cid=F("customer_id"), at=F("created_at"), line=F("sales_line"),
        snappay=_flag(Q(snappay_cashier_amount__gt=0)), digipay=_flag(Q(digipay_cashier_amount__gt=0)),
    )
    pos_all_sql, p_pos_all = compiled(pos_all, "cid", "at", "line", "snappay", "digipay")

    inv_selects = [
        "SELECT part.cid, part.at, part.line, part.shopino, "
        "COALESCE(og.snappay, FALSE) AS snappay, COALESCE(og.digipay, FALSE) AS digipay "
        f"FROM ({online_all_sql}) part LEFT JOIN online_gw og ON og.order_id = part.oid",
        f"SELECT cid, at, line, FALSE AS shopino, snappay, digipay FROM ({pos_all_sql}) part",
    ]

    amounts = PosSaleItem.objects.filter(deleted_at__isnull=True).filter(pos_item_q).values("pos_sale_id").annotate(total=Sum(_signed_line_sql()))
    amounts_sql, p_amounts = compiled(amounts, "pos_sale_id", "total")

    online_win = online_all.filter(win_q).annotate(amt=F("total_amount"))
    online_win_sql, p_on_win = compiled(online_win, "oid", "cid", "at", "amt", "line", "shopino")
    win_selects = [
        "SELECT part.cid, part.at, part.amt, TRUE AS inv, part.line, part.shopino, "
        "COALESCE(og.snappay, FALSE) AS snappay, COALESCE(og.digipay, FALSE) AS digipay "
        f"FROM ({online_win_sql}) part LEFT JOIN online_gw og ON og.order_id = part.oid"
    ]
    win_params = [*p_on_all, *p_pos_all, *p_amounts, *p_on_win]
    for qs, invoice in (
        (exclude_hidden_lines(qualifying_pos_sales()), True),
        (exclude_hidden_lines(pos_refund_sales().filter(is_cancelled=False)), False),
    ):
        part_qs = exclude_operator_sales(qs.filter(win_q, customer_id__isnull=False)).annotate(
            sid=F("pk"), cid=F("customer_id"), at=F("created_at"), inv=Value(invoice), line=F("sales_line"),
            shopino=Value(False),
            snappay=_flag(Q(snappay_cashier_amount__gt=0)) if invoice else Value(False),
            digipay=_flag(Q(digipay_cashier_amount__gt=0)) if invoice else Value(False),
        )
        part_sql, part_params = compiled(part_qs, "sid", "cid", "at", "inv", "line", "shopino", "snappay", "digipay")
        win_selects.append(
            "SELECT cid, at, COALESCE(pa.total, 0) AS amt, inv, line, shopino, snappay, digipay "
            f"FROM ({part_sql}) part LEFT JOIN pos_amounts pa ON pa.pos_sale_id = part.sid"
        )
        win_params.extend(part_params)

    ctes = (
        f"{_gateway_cte_sql()}, "
        f"e_inv AS ({' UNION ALL '.join(inv_selects)}), "
        f"pos_amounts AS ({amounts_sql}), "
        f"e_win AS ({' UNION ALL '.join(win_selects)})"
    )
    return ctes, win_params


def _aggregate(window, cmp_window, buckets):
    """{window index: {lens: {...}}} for every lens, one query. Index 0 = current, 1 = compare (if any), 2.. = spark."""
    lenses = visible_lenses()
    tz = timezone.get_current_timezone_name()
    indexed_windows = [(0, window), *([(1, cmp_window)] if cmp_window is not None else []), *((i + 2, b) for i, b in enumerate(buckets))]
    values_sql = ", ".join("(%s, %s::timestamptz, %s::timestamptz)" for _ in indexed_windows)
    bounds = {idx: (_aware(start), _aware(end + timedelta(days=1))) for idx, (start, end) in indexed_windows}
    window_params = [value for idx, (ws, we) in bounds.items() for value in (idx, ws, we)]
    spark = [bounds[i + 2] for i in range(len(buckets))]
    edges = [ws for ws, _ in spark] + [spark[-1][1]]
    win_ranges = [bounds[0], *([bounds[1]] if 1 in bounds else []), (edges[0], edges[-1])]
    ctes, params = _overview_ctes(win_ranges)

    per_customer, activity, firsts, lens_firsts = [], [], [], []
    for lens in lenses:
        cond = _LENS_SQL[lens]
        # Per (window, customer) first, so the outer counts need no COUNT(DISTINCT).
        per_customer += [
            f"COUNT(*) FILTER (WHERE ew.inv AND {cond}) AS inv_{lens}",
            f"SUM(ew.amt) FILTER (WHERE {cond}) AS amt_{lens}",
        ]
        activity += [
            f"COUNT(*) FILTER (WHERE cw.inv_{lens} > 0) AS active_{lens}",
            f"SUM(cw.inv_{lens}) AS invoices_{lens}",
            f"SUM(cw.amt_{lens}) AS amount_{lens}",
            f"COUNT(*) FILTER (WHERE cw.inv_{lens} > 0 AND f.first_any < w.ws) AS repeat_{lens}",
        ]
        firsts.append(f"MIN(at) FILTER (WHERE {cond}) AS first_{lens}")
        lens_firsts.append(
            f"SELECT '{lens}' AS lens, (first_{lens} AT TIME ZONE %s)::date AS day, COUNT(*) AS n "
            f"FROM f WHERE first_{lens} IS NOT NULL GROUP BY 2"
        )
    ew_selects = ["SELECT 0 AS idx, e_win.* FROM e_win WHERE e_win.at >= %s AND e_win.at < %s"]
    ew_params = [*bounds[0]]
    if 1 in bounds:
        ew_selects.append("SELECT 1, e_win.* FROM e_win WHERE e_win.at >= %s AND e_win.at < %s")
        ew_params.extend(bounds[1])
    ew_selects.append("SELECT width_bucket(e_win.at, %s::timestamptz[]) + 1, e_win.* FROM e_win WHERE e_win.at >= %s AND e_win.at < %s")
    ew_params.extend([edges, edges[0], edges[-1]])
    sql = f"""
        WITH {ctes},
        w(idx, ws, we) AS (VALUES {values_sql}),
        f AS (SELECT cid, MIN(at) AS first_any, {", ".join(firsts)} FROM e_inv GROUP BY cid),
        -- Window 0 = current, 1 = compare, 2.. = contiguous sparkline buckets (width_bucket, no range join).
        ew AS (
            {' UNION ALL '.join(ew_selects)}
        ),
        cw AS (
            SELECT ew.idx, ew.cid, {", ".join(per_customer)}
            FROM ew
            GROUP BY ew.idx, ew.cid
        ),
        act AS (
            SELECT cw.idx, {", ".join(activity)}
            FROM cw JOIN w ON w.idx = cw.idx JOIN f ON f.cid = cw.cid
            GROUP BY cw.idx
        ),
        hist AS ({" UNION ALL ".join(lens_firsts)})
        SELECT (SELECT json_agg(act) FROM act), (SELECT json_agg(hist) FROM hist)
    """
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute("SET LOCAL jit = off")  # JIT compile time exceeds its gain on this one-off plan
        cursor.execute(sql, params + window_params + ew_params + [tz] * len(lenses))
        act_rows, hist_rows = cursor.fetchone()
    by_window = {row["idx"]: row for row in act_rows or []}
    first_days = {}
    for row in hist_rows or []:
        first_days.setdefault(row["lens"], []).append((date.fromisoformat(row["day"]), row["n"]))
    result = {}
    for idx, (start, end) in indexed_windows:
        row = by_window.get(idx, {})
        result[idx] = {}
        for lens in lenses:
            days = first_days.get(lens, [])
            result[idx][lens] = {
                "customers": sum(n for day, n in days if day <= end),
                "new": sum(n for day, n in days if start <= day <= end),
                **{key: int(row.get(f"{key}_{lens}") or 0) for key in ("active", "invoices", "amount", "repeat")},
            }
    return result


# --- Metrics -------------------------------------------------------------------


def _covered(lens, window):
    return window[0] >= LENS_DATA_START[lens]


def _metrics(raw, lens, window):
    if not _covered(lens, window):
        return {"customers": None, "new": None, "active": None, "basket": None, "repeat": None}
    row = raw[lens]
    active = row["active"]
    return {
        "customers": row["customers"],
        "new": row["new"],
        "active": active,
        "basket": int(round(row["amount"] / row["invoices"])) if row["invoices"] else None,
        "repeat": round(row["repeat"] / active * 100, 1) if active else None,
    }


def _pct_change(current, previous):
    if current is None or previous in (None, 0):
        return None
    return round((current - previous) / previous * 100, 1)


def _pp_change(current, previous):
    if current is None or previous is None:
        return None
    return round(current - previous, 1)


def _lens_payload(raw, compare_raw, lens, window, cmp_window):
    current = _metrics(raw, lens, window)
    if cmp_window is None or not compare_raw:
        previous = {"customers": None, "new": None, "active": None, "basket": None, "repeat": None}
    else:
        previous = _metrics(compare_raw, lens, cmp_window)
    return {
        "customers": {"value": current["customers"], "new": current["new"]},
        "active": {"value": current["active"], "delta": _pct_change(current["active"], previous["active"])},
        "basket": {"value": current["basket"], "delta": _pct_change(current["basket"], previous["basket"])},
        "repeat": {"value": current["repeat"], "delta": _pp_change(current["repeat"], previous["repeat"])},
    }


# --- Tiers --------------------------------------------------------------------


def _tier_payload(window):
    rule_set = active_rule_set()
    rules = rule_set.rules if rule_set else default_rules()
    excluded = operator_customer_ids()
    counts = dict(
        Customer.objects.filter(tier_code__isnull=False)
        .exclude(pk__in=excluded)
        .values_list("tier_code")
        .annotate(n=Count("id"))
    )
    start, end = _aware(window[0]), _aware(window[1] + timedelta(days=1))
    history = CustomerTierHistory.objects.filter(changed_at__gte=start, changed_at__lt=end).exclude(customer_id__in=excluded)
    entries = dict(history.filter(tier_code__isnull=False).values_list("tier_code").annotate(n=Count("id")))
    exits = dict(history.filter(previous_tier_code__isnull=False).values_list("previous_tier_code").annotate(n=Count("id")))
    panels = []
    for channel, tiers in tier_lists(rules):
        panels.append(
            {
                "channel": channel,
                "title": CHANNEL_LABELS.get(channel, "همه"),
                "tiers": [
                    {
                        "code": tier["code"],
                        "title": tier["title"],
                        "count": int(counts.get(tier["code"], 0)),
                        "net": int(entries.get(tier["code"], 0)) - int(exits.get(tier["code"], 0)),
                    }
                    for tier in tiers
                    if tier.get("enabled")
                ],
            }
        )
    rules_changed = TierRuleSet.objects.filter(activated_at__gte=start, activated_at__lt=end).exists()
    return {"panels": panels, "rules_changed": rules_changed}


def _insights(lenses, tiers):
    deltas = [(lens, lenses[lens]["active"]["delta"]) for lens in visible_lenses()[1:] if lenses[lens]["active"]["delta"] is not None]
    best = max(deltas, key=lambda item: item[1]) if deltas else None
    worst = min(deltas, key=lambda item: item[1]) if deltas else None
    rows = [tier for panel in tiers["panels"] for tier in panel["tiers"] if tier["net"] > 0]
    top_tier = max(rows, key=lambda tier: tier["net"]) if rows else None
    return {
        "best_active": {"lens": best[0], "delta": best[1]} if best else None,
        "worst_active": {"lens": worst[0], "delta": worst[1]} if worst else None,
        "top_tier": {"code": top_tier["code"], "title": top_tier["title"], "net": top_tier["net"]} if top_tier else None,
    }


# --- Payload ------------------------------------------------------------------


def _window_meta(window):
    if window is None:
        return None
    return {
        "start": window[0].isoformat(),
        "end": window[1].isoformat(),
        "start_jalali": format_jalali_date(window[0]),
        "end_jalali": format_jalali_date(window[1]),
    }


def overview_payload(period, compare, custom_range=None, custom_compare=None, today=None):
    today = today or timezone.localdate()
    custom_part = f":{custom_range[0].isoformat()},{custom_range[1].isoformat()}" if custom_range else ""
    cmp_part = f":{custom_compare[0].isoformat()},{custom_compare[1].isoformat()}" if custom_compare else ""
    key = f"customers-overview:{period}:{compare}:{today.isoformat()}{custom_part}{cmp_part}:{','.join(visible_lenses())}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    window = period_window(period, today, custom_range=custom_range)
    cmp_window = compare_window(window, compare, custom_compare=custom_compare)
    buckets = spark_windows(period, today, window=window)
    raw = _aggregate(window, cmp_window, buckets)
    compare_raw = raw.get(1)
    lenses = {lens: _lens_payload(raw[0], compare_raw, lens, window, cmp_window) for lens in visible_lenses()}
    for lens in visible_lenses():
        series = [_metrics(raw[i + 2], lens, bucket) for i, bucket in enumerate(buckets)]
        lenses[lens]["spark"] = {metric: [point[metric] for point in series] for metric in ("customers", "active", "basket", "repeat")}
    tiers = _tier_payload(window)
    payload = {
        "period": period,
        "compare": compare,
        "window": _window_meta(window),
        "compare_window": _window_meta(cmp_window),
        "lenses": lenses,
        "tiers": tiers,
        "insights": _insights(lenses, tiers),
    }
    cache.set(key, payload, CACHE_SECONDS)
    return payload
