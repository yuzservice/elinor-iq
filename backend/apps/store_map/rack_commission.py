"""Rack-based store commission engine, daily attendance/rack shifts, (staff x line) rates, and unracked item overrides."""

from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.db.models.functions import TruncTime
from django.utils import timezone

from apps.customers.operators import exclude_operator_sales
from apps.products.categories import tree
from apps.products.models import Product, ProductCategory
from apps.sales.models import PosSaleItem
from apps.sales.semantics import sales_line_label, visible_pos_items

from .codes import display_title, latin_digits, short_code
from .commission import (
    MINUTES_PER_DAY,
    TEHRAN,
    _cashier_names,
    _fmt_minutes,
    _parse_clock,
    _parse_date,
    _subtree_map,
    parse_branch,
    parse_dates,
    parse_hours,
    store_lines,
)
from .errors import Invalid
from .models import (
    PosItemCommissionOverride,
    Rack,
    RackSlot,
    SlotProductHistory,
    StoreCommissionLine,
    StoreCommissionRate,
    StoreCommissionStaff,
    StoreLayout,
    StoreStaffShift,
    StoreStaffShiftLine,
)


# ---------------------------------------------------------------- shifts (daily attendance + racks)


def _branch_racks(branch):
    layout = StoreLayout.objects.filter(branch=branch).first()
    if layout is None:
        return []
    return list(
        Rack.objects.filter(layout=layout, deleted_at__isnull=True)
        .select_related("commission_line")
        .order_by("code", "id")
    )


def _branch_staff(branch):
    return list(
        StoreCommissionStaff.objects.filter(deleted_at__isnull=True)
        .filter(Q(branch="") | Q(branch=branch))
        .prefetch_related("lines")
        .order_by("name", "id")
    )


def list_rack_lines(branch):
    racks = _branch_racks(branch)
    lines = list(StoreCommissionLine.objects.filter(deleted_at__isnull=True).order_by("name", "id"))
    return {
        "branch": branch,
        "branches": [{"key": line, "label": sales_line_label(line)} for line in store_lines()],
        "lines": [{"id": l.id, "name": l.name} for l in lines],
        "racks": [
            {
                "id": r.id,
                "code": r.code,
                "commission_line_id": r.commission_line_id if r.commission_line and r.commission_line.deleted_at is None else None,
                "commission_line_name": r.commission_line.name if r.commission_line and r.commission_line.deleted_at is None else None,
            }
            for r in racks
        ],
    }


def save_rack_lines(branch, assignments, user):
    if not isinstance(assignments, list):
        raise Invalid("لیست رگال‌ها نامعتبر است.")
    valid_racks = {r.id: r for r in _branch_racks(branch)}
    valid_lines = set(StoreCommissionLine.objects.filter(deleted_at__isnull=True).values_list("id", flat=True))
    updates = []
    for item in assignments:
        if not isinstance(item, dict):
            raise Invalid("ساختار تخصیص رگال نامعتبر است.")
        rid = item.get("rack_id")
        lid = item.get("commission_line_id")
        if isinstance(rid, bool) or not isinstance(rid, int) or rid not in valid_racks:
            raise Invalid("رگال نامعتبر است.")
        if lid is not None and (isinstance(lid, bool) or not isinstance(lid, int) or lid not in valid_lines):
            raise Invalid("لاین نامعتبر است.")
        updates.append((rid, lid))

    with transaction.atomic():
        for rid, lid in updates:
            Rack.objects.filter(id=rid).update(commission_line_id=lid)
    return list_rack_lines(branch)


def _shift_line_weights(shift):
    """Return {line_id: share_percent} configured on a shift (allocations, explicit lines, or staff default lines)."""
    allocs = [a for a in shift.line_allocations.all() if a.line and a.line.deleted_at is None]
    if allocs:
        return {a.line_id: float(a.share_percent) for a in allocs}
    weights = {l.id: 100.0 for l in shift.lines.all() if l.deleted_at is None}
    if not weights and shift.use_staff_lines:
        weights = {l.id: 100.0 for l in shift.staff.lines.all() if l.deleted_at is None}
    return weights


def _shift_rack_weights(shift, racks_by_line):
    """Return {rack_id: share_percent} for a shift from line_allocations, staff.lines (if use_staff_lines), and explicit racks."""
    weights = {}
    for lid, w in _shift_line_weights(shift).items():
        for r in racks_by_line.get(lid, ()):
            weights[r.id] = max(weights.get(r.id, 0.0), w)
    for r in shift.racks.all():
        if r.deleted_at is None:
            weights.setdefault(r.id, 100.0)
    return weights


def _serialize_shift(shift, racks_by_line, category_line_ids=()):
    rack_objs = sorted(shift.racks.all(), key=lambda r: (r.code, r.id))
    allocs = sorted(
        [a for a in shift.line_allocations.all() if a.line and a.line.deleted_at is None],
        key=lambda a: (a.line.name, a.line_id),
    )
    if allocs:
        line_allocations = [{"line_id": a.line_id, "share_percent": float(a.share_percent)} for a in allocs]
    else:
        line_objs = sorted([l for l in shift.lines.all() if l.deleted_at is None], key=lambda l: (l.name, l.id))
        if not line_objs and shift.use_staff_lines:
            line_objs = sorted([l for l in shift.staff.lines.all() if l.deleted_at is None], key=lambda l: (l.name, l.id))
        line_allocations = [{"line_id": l.id, "share_percent": 100.0} for l in line_objs]
    weights = _shift_rack_weights(shift, racks_by_line)
    return {
        "id": shift.id,
        "staff_id": shift.staff_id,
        "staff_name": shift.staff.name,
        "minute_from": shift.minute_from,
        "minute_to": shift.minute_to,
        "hour_from": _fmt_minutes(shift.minute_from),
        "hour_to": _fmt_minutes(shift.minute_to),
        "is_warehouse": shift.is_warehouse,
        "is_cashier": shift.is_cashier,
        "use_staff_lines": shift.use_staff_lines,
        "line_ids": [a["line_id"] for a in line_allocations],
        "line_allocations": line_allocations,
        "rack_ids": [r.id for r in rack_objs],
        "racks": [{"id": r.id, "code": r.code} for r in rack_objs],
        "effective_rack_count": len(weights),
        "effective_category_line_count": sum(1 for a in line_allocations if a["line_id"] in category_line_ids),
    }


def _serialize_shifts_catalog(branch):
    racks = _branch_racks(branch)
    racks_by_line = defaultdict(list)
    for r in racks:
        if r.commission_line_id and r.commission_line and r.commission_line.deleted_at is None:
            racks_by_line[r.commission_line_id].append(r)

    lines = list(StoreCommissionLine.objects.filter(deleted_at__isnull=True).order_by("name", "id"))
    category_line_ids = {l.id for l in lines if l.category_ids}
    staff_list = _branch_staff(branch)
    all_cashier_ids = {int(cid) for s in staff_list for cid in (s.cashier_ids or [])}
    c_names = _cashier_names(all_cashier_ids) if all_cashier_ids else {}
    catalog = {
        "staff": [
            {
                "id": s.id,
                "name": s.name,
                "branch": s.branch,
                "default_hour_from": _fmt_minutes(s.default_minute_from),
                "default_hour_to": _fmt_minutes(s.default_minute_to),
                "line_ids": [l.id for l in s.lines.all() if l.deleted_at is None],
                "cashier_ids": [int(cid) for cid in (s.cashier_ids or [])],
                "cashiers": [{"id": int(cid), "name": c_names.get(int(cid), f"صندوق {cid}")} for cid in (s.cashier_ids or [])],
            }
            for s in staff_list
        ],
        "lines": [{"id": l.id, "name": l.name, "category_ids": list(l.category_ids or [])} for l in lines],
        "racks": [
            {
                "id": r.id,
                "code": r.code,
                "commission_line_id": r.commission_line_id if r.commission_line and r.commission_line.deleted_at is None else None,
            }
            for r in racks
        ],
    }
    return catalog, racks_by_line, category_line_ids


def list_shifts(branch, raw_date=None):
    target_date = _parse_date(raw_date, timezone.localdate())
    catalog, racks_by_line, category_line_ids = _serialize_shifts_catalog(branch)

    shifts = (
        StoreStaffShift.objects.filter(branch=branch, date=target_date, staff__deleted_at__isnull=True)
        .select_related("staff")
        .prefetch_related("racks", "lines", "staff__lines", "line_allocations__line")
        .order_by("minute_from", "staff__name", "id")
    )
    return {
        "branch": branch,
        "date": target_date.isoformat(),
        "shifts": [_serialize_shift(s, racks_by_line, category_line_ids) for s in shifts],
        **catalog,
    }


def _validate_shift_item(item, valid_staff, valid_racks, valid_lines, staff_objs, forced_staff_id=None):
    if not isinstance(item, dict):
        raise Invalid("ساختار شیفت نامعتبر است.")
    sid = forced_staff_id if forced_staff_id is not None else item.get("staff_id")
    if isinstance(sid, bool) or not isinstance(sid, int) or sid not in valid_staff:
        raise Invalid("کارمند انتخاب‌شده معتبر نیست.")

    if "minute_from" in item and isinstance(item["minute_from"], int):
        m_from = item["minute_from"]
    else:
        m_from = _parse_clock(item.get("hour_from"), -1)
    if "minute_to" in item and isinstance(item["minute_to"], int):
        m_to = item["minute_to"]
    else:
        m_to = _parse_clock(item.get("hour_to"), -1)

    if not (0 <= m_from < m_to <= MINUTES_PER_DAY):
        raise Invalid("بازه ساعت حضور باید معتبر و ساعت پایان بزرگ‌تر از شروع باشد.")

    raw_racks = item.get("rack_ids") or []
    if not isinstance(raw_racks, list) or any(isinstance(r, bool) or not isinstance(r, int) for r in raw_racks):
        raise Invalid("لیست رگال‌ها نامعتبر است.")
    rack_ids = list(dict.fromkeys(raw_racks))
    if any(rid not in valid_racks for rid in rack_ids):
        raise Invalid("یکی از رگال‌های انتخاب‌شده به این شعبه تعلق ندارد.")

    raw_allocs = item.get("line_allocations")
    allocs = []
    if isinstance(raw_allocs, list):
        seen_lids = set()
        for a in raw_allocs:
            if not isinstance(a, dict):
                raise Invalid("ساختار تخصیص دسته رگال نامعتبر است.")
            lid = a.get("line_id")
            if isinstance(lid, bool) or not isinstance(lid, int) or lid not in valid_lines:
                raise Invalid("یکی از دسته‌های رگال انتخاب‌شده معتبر نیست.")
            if lid in seen_lids:
                continue
            try:
                sp = Decimal(str(a.get("share_percent", 100)))
            except Exception as exc:
                raise Invalid("درصد سهم نامعتبر است.") from exc
            if sp < 0 or sp > 200:
                raise Invalid("درصد سهم باید بین ۰ تا ۲۰۰ باشد.")
            seen_lids.add(lid)
            allocs.append((lid, sp.quantize(Decimal("0.01"))))
        line_ids = [lid for lid, _ in allocs]
    else:
        raw_lines = item.get("line_ids") or []
        if not isinstance(raw_lines, list) or any(isinstance(l, bool) or not isinstance(l, int) for l in raw_lines):
            raise Invalid("لیست دسته‌های رگال نامعتبر است.")
        line_ids = list(dict.fromkeys(raw_lines))
        if any(lid not in valid_lines for lid in line_ids):
            raise Invalid("یکی از دسته‌های رگال انتخاب‌شده معتبر نیست.")
        allocs = [(lid, Decimal("100.00")) for lid in line_ids]

    is_wh = bool(item.get("is_warehouse"))
    is_cashier = bool(item["is_cashier"]) if "is_cashier" in item else bool(staff_objs[sid].cashier_ids)
    use_staff_lines = bool(item.get("use_staff_lines", not bool(rack_ids or line_ids or is_cashier)))
    if not use_staff_lines and not rack_ids and not line_ids and not is_wh and not is_cashier:
        raise Invalid("برای هر کارمند دسته رگال، رگال، صندوق یا نقش «مسئول انبار» را مشخص کنید.")

    return {
        "staff_id": sid,
        "minute_from": m_from,
        "minute_to": m_to,
        "use_staff_lines": use_staff_lines,
        "line_ids": line_ids,
        "allocs": allocs,
        "rack_ids": rack_ids,
        "is_warehouse": is_wh,
        "is_cashier": is_cashier,
    }


def _validate_shifts_payload(branch, raw_date, shifts_data):
    target_date = _parse_date(raw_date, None)
    if target_date is None:
        raise Invalid("تاریخ شیفت نامعتبر است.")
    if not isinstance(shifts_data, list):
        raise Invalid("لیست شیفت‌ها نامعتبر است.")

    staff_objs = {s.id: s for s in StoreCommissionStaff.objects.filter(deleted_at__isnull=True)}
    valid_staff = set(staff_objs)
    valid_racks = {r.id for r in _branch_racks(branch)}
    valid_lines = set(StoreCommissionLine.objects.filter(deleted_at__isnull=True).values_list("id", flat=True))

    cleaned = [
        _validate_shift_item(item, valid_staff, valid_racks, valid_lines, staff_objs)
        for item in shifts_data
    ]
    return target_date, cleaned


def _create_shift_rows(branch, target_date, cleaned, user):
    for row in cleaned:
        shift = StoreStaffShift.objects.create(
            branch=branch,
            date=target_date,
            staff_id=row["staff_id"],
            minute_from=row["minute_from"],
            minute_to=row["minute_to"],
            use_staff_lines=row["use_staff_lines"],
            is_warehouse=row["is_warehouse"],
            is_cashier=row["is_cashier"],
            updated_by=user,
        )
        if row["line_ids"]:
            shift.lines.set(row["line_ids"])
        if row["allocs"]:
            StoreStaffShiftLine.objects.bulk_create(
                [StoreStaffShiftLine(shift=shift, line_id=lid, share_percent=sp) for lid, sp in row["allocs"]]
            )
        if row["rack_ids"]:
            shift.racks.set(row["rack_ids"])


def save_shifts(branch, raw_date, shifts_data, user):
    target_date, cleaned = _validate_shifts_payload(branch, raw_date, shifts_data)

    with transaction.atomic():
        StoreStaffShift.objects.filter(branch=branch, date=target_date).delete()
        _create_shift_rows(branch, target_date, cleaned, user)

    return list_shifts(branch, target_date.isoformat())


def _parse_staff_range_args(staff_id, raw_from, raw_to):
    try:
        sid = int(staff_id)
    except (TypeError, ValueError) as exc:
        raise Invalid("کارمند انتخاب‌شده معتبر نیست.") from exc
    if not StoreCommissionStaff.objects.filter(id=sid, deleted_at__isnull=True).exists():
        raise Invalid("کارمند انتخاب‌شده یافت نشد.")
    d_from = _parse_date(raw_from, None)
    d_to = _parse_date(raw_to, None)
    if d_from is None or d_to is None:
        raise Invalid("بازه تاریخ نامعتبر است.")
    if d_from > d_to:
        raise Invalid("تاریخ شروع باید کوچک‌تر یا مساوی تاریخ پایان باشد.")
    if (d_to - d_from).days > 62:
        raise Invalid("حداکثر بازه قابل نمایش برای مقایسه ۶۲ روز است.")
    return sid, d_from, d_to


def _shift_model_to_override_row(s):
    allocs_qs = [a for a in s.line_allocations.all() if a.line and a.line.deleted_at is None]
    if allocs_qs:
        allocs = [(a.line_id, a.share_percent) for a in allocs_qs]
        line_ids = [lid for lid, _ in allocs]
    else:
        line_ids = [l.id for l in s.lines.all() if l.deleted_at is None]
        if not line_ids and s.use_staff_lines:
            line_ids = [l.id for l in s.staff.lines.all() if l.deleted_at is None]
        allocs = [(lid, Decimal("100.00")) for lid in line_ids]
    return {
        "staff_id": s.staff_id,
        "minute_from": s.minute_from,
        "minute_to": s.minute_to,
        "use_staff_lines": s.use_staff_lines,
        "line_ids": line_ids,
        "allocs": allocs,
        "rack_ids": [r.id for r in s.racks.all() if r.deleted_at is None],
        "is_warehouse": s.is_warehouse,
        "is_cashier": s.is_cashier,
    }


def _day_staff_commission_summary(branch, sid, day_date, day_shifts):
    """Compute saved rack + cashier commission for one staff member on one day (and per-slot breakdown)."""
    from .cashier_commission import cashier_commission_report

    date_iso = day_date.isoformat()
    params = {"branch": branch, "from": date_iso, "to": date_iso, "staff_id": str(sid), "include_unracked": "0"}
    rack_rep = rack_commission_report(params)
    cashier_rep = cashier_commission_report({"branch": branch, "from": date_iso, "to": date_iso, "staff_id": str(sid)})

    has_sales = bool(
        (rack_rep and rack_rep["summary"].get("total_units", 0) > 0)
        or (cashier_rep and cashier_rep["summary"].get("invoices", 0) > 0)
    )
    sr = next((r for r in (rack_rep or {}).get("staff_rows", []) if r["staff_id"] == sid), None)
    cr = next((c for c in (cashier_rep or {}).get("staff_rows", []) if c["staff_id"] == sid), None)
    rack_comm = sr["commission"] if sr else 0
    cash_comm = int(cr.get("commission") or 0) if cr else 0
    day_total = {
        "staff_id": sid,
        "units": sr["units"] if sr else 0.0,
        "revenue_share": sr["revenue_share"] if sr else 0,
        "rack_commission": rack_comm,
        "invoices": int(cr.get("invoices") or 0) if cr else 0,
        "cashier_commission": cash_comm,
        "total_commission": rack_comm + cash_comm,
    }

    if len(day_shifts) <= 1:
        return {"has_sales": has_sales, "day_total": day_total, "by_shift": [dict(day_total)] if day_shifts else []}

    by_shift = []
    for s in day_shifts:
        row = _shift_model_to_override_row(s)
        s_rack = rack_commission_report(params, override_shifts=[row])
        s_cash = cashier_commission_report({"branch": branch, "from": date_iso, "to": date_iso}, override_shifts=[row])
        ssr = next((r for r in (s_rack or {}).get("staff_rows", []) if r["staff_id"] == sid), None)
        scr = next((c for c in (s_cash or {}).get("staff_rows", []) if c["staff_id"] == sid), None)
        s_rack_comm = ssr["commission"] if ssr else 0
        s_cash_comm = int(scr.get("commission") or 0) if scr else 0
        by_shift.append({
            "staff_id": sid,
            "units": ssr["units"] if ssr else 0.0,
            "revenue_share": ssr["revenue_share"] if ssr else 0,
            "rack_commission": s_rack_comm,
            "invoices": int(scr.get("invoices") or 0) if scr else 0,
            "cashier_commission": s_cash_comm,
            "total_commission": s_rack_comm + s_cash_comm,
        })

    return {"has_sales": has_sales, "day_total": day_total, "by_shift": by_shift}


def list_staff_shifts_range(branch, staff_id, raw_from, raw_to):
    sid, d_from, d_to = _parse_staff_range_args(staff_id, raw_from, raw_to)
    catalog, racks_by_line, category_line_ids = _serialize_shifts_catalog(branch)

    shifts = (
        StoreStaffShift.objects.filter(
            branch=branch,
            staff_id=sid,
            date__gte=d_from,
            date__lte=d_to,
            staff__deleted_at__isnull=True,
        )
        .select_related("staff")
        .prefetch_related("racks", "lines", "staff__lines", "line_allocations__line")
        .order_by("date", "minute_from", "id")
    )
    by_date = defaultdict(list)
    raw_by_date = defaultdict(list)
    for s in shifts:
        raw_by_date[s.date].append(s)
        by_date[s.date].append(_serialize_shift(s, racks_by_line, category_line_ids))

    days = []
    cur = d_from
    while cur <= d_to:
        day_models = raw_by_date.get(cur, [])
        days.append({
            "date": cur.isoformat(),
            "shifts": by_date.get(cur, []),
            "preview": _day_staff_commission_summary(branch, sid, cur, day_models) if day_models else None,
        })
        cur += timedelta(days=1)

    return {
        "branch": branch,
        "staff_id": sid,
        "from": d_from.isoformat(),
        "to": d_to.isoformat(),
        "days": days,
        **catalog,
    }


def save_staff_shifts_range(branch, staff_id, raw_from, raw_to, days_data, user):
    sid, d_from, d_to = _parse_staff_range_args(staff_id, raw_from, raw_to)
    if not isinstance(days_data, list):
        raise Invalid("لیست روزها نامعتبر است.")

    staff_objs = {s.id: s for s in StoreCommissionStaff.objects.filter(deleted_at__isnull=True)}
    valid_staff = set(staff_objs)
    valid_racks = {r.id for r in _branch_racks(branch)}
    valid_lines = set(StoreCommissionLine.objects.filter(deleted_at__isnull=True).values_list("id", flat=True))

    validated_days = []
    for entry in days_data:
        if not isinstance(entry, dict):
            raise Invalid("ساختار روز نامعتبر است.")
        day_date = _parse_date(entry.get("date"), None)
        if day_date is None or day_date < d_from or day_date > d_to:
            raise Invalid("تاریخ روز خارج از بازه انتخاب‌شده است.")
        day_shifts = entry.get("shifts") or []
        if not isinstance(day_shifts, list):
            raise Invalid("لیست شیفت‌های روز نامعتبر است.")
        cleaned = [
            _validate_shift_item(item, valid_staff, valid_racks, valid_lines, staff_objs, forced_staff_id=sid)
            for item in day_shifts
        ]
        validated_days.append((day_date, cleaned))

    with transaction.atomic():
        for day_date, cleaned in validated_days:
            StoreStaffShift.objects.filter(branch=branch, staff_id=sid, date=day_date).delete()
            _create_shift_rows(branch, day_date, cleaned, user)

    return list_staff_shifts_range(branch, sid, d_from.isoformat(), d_to.isoformat())


# ---------------------------------------------------------------- rates (staff x line)


def list_rates():
    staff = list(
        StoreCommissionStaff.objects.filter(deleted_at__isnull=True)
        .prefetch_related("lines")
        .order_by("name", "id")
    )
    lines = list(StoreCommissionLine.objects.filter(deleted_at__isnull=True).order_by("name", "id"))
    rates = list(
        StoreCommissionRate.objects.filter(
            staff__deleted_at__isnull=True,
            line__deleted_at__isnull=True,
        ).values("staff_id", "line_id", "rate_percent")
    )
    return {
        "staff": [
            {
                "id": s.id,
                "name": s.name,
                "branch": s.branch,
                "line_ids": [l.id for l in s.lines.all() if l.deleted_at is None],
                "cashier_ids": [int(cid) for cid in (s.cashier_ids or [])],
                "cashier_rate": float(s.cashier_rate or 0),
                "grade": s.grade or "",
                "monthly_target_commission": int(s.monthly_target_commission or 0),
            }
            for s in staff
        ],
        "lines": [{"id": l.id, "name": l.name, "category_ids": list(l.category_ids or [])} for l in lines],
        "rates": [
            {"staff_id": r["staff_id"], "line_id": r["line_id"], "rate_percent": float(r["rate_percent"])}
            for r in rates
        ],
    }


def save_rates(rates_data, user, cashier_rates_data=None, staff_targets_data=None):
    if not isinstance(rates_data, list):
        raise Invalid("لیست ضرایب نامعتبر است.")
    valid_staff = {s.id for s in StoreCommissionStaff.objects.filter(deleted_at__isnull=True)}
    valid_lines = {l.id for l in StoreCommissionLine.objects.filter(deleted_at__isnull=True)}

    cleaned = []
    for item in rates_data:
        if not isinstance(item, dict):
            raise Invalid("ساختار ضریب نامعتبر است.")
        sid, lid = item.get("staff_id"), item.get("line_id")
        if isinstance(sid, bool) or not isinstance(sid, int) or sid not in valid_staff:
            raise Invalid("کارمند نامعتبر است.")
        if isinstance(lid, bool) or not isinstance(lid, int) or lid not in valid_lines:
            raise Invalid("لاین نامعتبر است.")
        try:
            rate = Decimal(str(item.get("rate", item.get("rate_percent", 0))))
        except Exception as exc:
            raise Invalid("ضریب پورسانت نامعتبر است.") from exc
        if not rate.is_finite() or rate < 0:
            raise Invalid("ضریب پورسانت باید عددی نامنفی و معتبر باشد.")
        cleaned.append((sid, lid, rate.quantize(Decimal("0.01"))))

    cleaned_cashier = []
    if cashier_rates_data is not None:
        if not isinstance(cashier_rates_data, list):
            raise Invalid("لیست ضرایب صندوق نامعتبر است.")
        for item in cashier_rates_data:
            if not isinstance(item, dict):
                raise Invalid("ساختار ضریب صندوق نامعتبر است.")
            sid = item.get("staff_id")
            if isinstance(sid, bool) or not isinstance(sid, int) or sid not in valid_staff:
                raise Invalid("کارمند نامعتبر است.")
            try:
                rate = Decimal(str(item.get("rate", item.get("cashier_rate", 0))))
            except Exception as exc:
                raise Invalid("ضریب پورسانت صندوق نامعتبر است.") from exc
            if not rate.is_finite() or rate < 0:
                raise Invalid("ضریب پورسانت صندوق باید عددی نامنفی و معتبر باشد.")
            cleaned_cashier.append((sid, rate.quantize(Decimal("0.01"))))

    cleaned_targets = []
    if staff_targets_data is not None:
        if not isinstance(staff_targets_data, list):
            raise Invalid("لیست تارگت کارمندان نامعتبر است.")
        for item in staff_targets_data:
            if not isinstance(item, dict):
                raise Invalid("ساختار تارگت کارمند نامعتبر است.")
            sid = item.get("staff_id")
            if isinstance(sid, bool) or not isinstance(sid, int) or sid not in valid_staff:
                raise Invalid("کارمند نامعتبر است.")
            grade = str(item.get("grade") or "").strip().upper()
            if grade not in {"", "A", "B", "C", "D"}:
                raise Invalid("گرید کارمند باید یکی از مقادیر A، B، C، D یا خالی باشد.")
            try:
                target = int(round(float(item.get("monthly_target_commission") or 0)))
            except Exception as exc:
                raise Invalid("مبلغ تارگت نامعتبر است.") from exc
            if target < 0:
                raise Invalid("مبلغ تارگت باید عددی نامنفی باشد.")
            cleaned_targets.append((sid, grade, target))

    with transaction.atomic():
        for sid, lid, rate in cleaned:
            StoreCommissionRate.objects.update_or_create(
                staff_id=sid,
                line_id=lid,
                defaults={"rate_percent": rate, "updated_by": user},
            )
        for sid, rate in cleaned_cashier:
            StoreCommissionStaff.objects.filter(id=sid, deleted_at__isnull=True).update(
                cashier_rate=rate,
                updated_by=user,
            )
        for sid, grade, target in cleaned_targets:
            StoreCommissionStaff.objects.filter(id=sid, deleted_at__isnull=True).update(
                grade=grade,
                monthly_target_commission=target,
                updated_by=user,
            )
    return list_rates()


# ---------------------------------------------------------------- manual overrides


def save_item_override(pos_item_id, data, user):
    if not PosSaleItem.objects.filter(id=pos_item_id, deleted_at__isnull=True).exists():
        return None
    staff_id = (data or {}).get("staff_id")
    note = str((data or {}).get("note") or "").strip()[:160]
    if staff_id is None or staff_id == "":
        PosItemCommissionOverride.objects.filter(pos_item_id=pos_item_id).delete()
        return {"pos_item_id": pos_item_id, "staff_id": None, "staff_name": None, "note": ""}
    if isinstance(staff_id, bool) or not isinstance(staff_id, int):
        raise Invalid("کارمند نامعتبر است.")
    staff = StoreCommissionStaff.objects.filter(pk=staff_id, deleted_at__isnull=True).first()
    if staff is None:
        raise Invalid("کارمند انتخاب‌شده پیدا نشد.")
    override, _ = PosItemCommissionOverride.objects.update_or_create(
        pos_item_id=pos_item_id,
        defaults={"staff": staff, "note": note, "updated_by": user},
    )
    return {
        "pos_item_id": pos_item_id,
        "staff_id": staff.id,
        "staff_name": staff.name,
        "note": override.note,
    }


# ---------------------------------------------------------------- rack commission engine


def _apply_history_event(slot_items, product_slots, slot_rack, reason, old_pid, old_vid, new_pid, new_vid, slot_id):
    items = slot_items[slot_id]
    old_key, new_key = (old_pid, old_vid), (new_pid, new_vid)
    if reason == "slot_removed":
        for key in items:
            product_slots[key].discard(slot_id)
        items.clear()
    elif reason == "clear":
        if old_key in items:
            items.remove(old_key)
            product_slots[old_key].discard(slot_id)
    elif reason == "assign":
        if old_pid is not None and old_key in items:
            items.remove(old_key)
            product_slots[old_key].discard(slot_id)
        if new_pid is not None and new_key not in items:
            items.append(new_key)
            product_slots[new_key].add(slot_id)


def _active_racks_for_product(pid, variant_id, product_slots, slot_rack):
    keys = {(pid, None)}
    if variant_id is not None:
        keys.add((pid, variant_id))
    return {slot_rack[sid] for key in keys for sid in product_slots.get(key, ()) if sid in slot_rack}


def rack_commission_report(params, today=None, override_shifts=None):
    """Compute rack-attributed POS sales & commission over [from, to] and [hour_from, hour_to) in Tehran time."""
    branch_key, lines = parse_branch(params.get("branch"))
    if branch_key is None or branch_key == "ALL":
        # Rack layouts are per physical branch; default to first store branch (SARI) if ALL/empty.
        stores = store_lines()
        if not stores:
            return None
        branch_key = stores[0]
        lines = [branch_key]

    date_from, date_to = parse_dates(params, today=today)
    m_from, m_to, label_from, label_to = parse_hours(params)
    raw_staff = latin_digits(str(params.get("staff_id") or "").strip())
    filter_staff_id = int(raw_staff) if raw_staff.isdigit() else None
    include_unracked = str(params.get("include_unracked") or "1").strip().lower() not in {"0", "false", "no"}

    start_dt = datetime.combine(date_from, time.min, tzinfo=TEHRAN)
    end_dt = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=TEHRAN)

    empty_window = m_from >= m_to or m_from >= MINUTES_PER_DAY
    pos_items = []
    if not empty_window:
        qs = visible_pos_items().filter(
            product_id__isnull=False,
            pos_sale__sales_line=branch_key,
            pos_sale__created_at__gte=start_dt,
            pos_sale__created_at__lt=end_dt,
        )
        if settings.PRODUCTS_EXCLUDE_INTERNAL_SALES:
            qs = exclude_operator_sales(qs, "pos_sale__customer_id")
        if not (m_from == 0 and m_to == MINUTES_PER_DAY):
            qs = qs.annotate(_local_time=TruncTime("pos_sale__created_at", tzinfo=TEHRAN)).filter(
                _local_time__gte=time(m_from // 60, m_from % 60),
            )
            if m_to < MINUTES_PER_DAY:
                qs = qs.filter(_local_time__lt=time(m_to // 60, m_to % 60))
        pos_items = list(
            qs.order_by("pos_sale__created_at", "id").values(
                "id",
                "pos_sale_id",
                "pos_sale__created_at",
                "product_id",
                "variant_id",
                "quantity",
                "amount",
            )
        )

    # 1. Prepare rack slots & SlotProductHistory sweep-line up to end_dt
    layout = StoreLayout.objects.filter(branch=branch_key).first()
    racks_by_id = {}
    slot_rack = {}
    if layout is not None:
        for r in Rack.objects.filter(layout=layout).filter(Q(deleted_at__isnull=True) | Q(deleted_at__gt=start_dt)):
            racks_by_id[r.id] = r
        for s in RackSlot.objects.filter(rack_id__in=racks_by_id.keys()).filter(
            Q(deleted_at__isnull=True) | Q(deleted_at__gt=start_dt)
        ):
            slot_rack[s.id] = s.rack_id

    slot_items = defaultdict(list)
    product_slots = defaultdict(set)
    events = []
    if slot_rack:
        events = list(
            SlotProductHistory.objects.filter(slot_id__in=slot_rack.keys(), at__lt=end_dt)
            .order_by("at", "id")
            .values_list("at", "slot_id", "reason", "old_product_id", "old_variant_id", "new_product_id", "new_variant_id")
        )
    ev_idx = 0
    ev_len = len(events)
    while ev_idx < ev_len and events[ev_idx][0] < start_dt:
        _, sid, reason, old_pid, old_vid, new_pid, new_vid = events[ev_idx]
        _apply_history_event(slot_items, product_slots, slot_rack, reason, old_pid, old_vid, new_pid, new_vid, sid)
        ev_idx += 1

    # 2. Load shifts, rates, lines/categories, overrides, and product titles
    racks_by_line = defaultdict(list)
    for r in racks_by_id.values():
        if r.deleted_at is None and r.commission_line_id:
            racks_by_line[r.commission_line_id].append(r)

    shifts_by_date = defaultdict(list)
    if override_shifts is not None:
        draft_staff_ids = {row["staff_id"] for row in override_shifts}
        draft_staff_map = {
            s.id: s
            for s in StoreCommissionStaff.objects.filter(id__in=draft_staff_ids, deleted_at__isnull=True).prefetch_related("lines")
        }
        for row in override_shifts:
            st_obj = draft_staff_map.get(row["staff_id"])
            if st_obj is None:
                continue
            if row["allocs"]:
                lw = {lid: float(sp) for lid, sp in row["allocs"]}
            else:
                lw = {lid: 100.0 for lid in row["line_ids"]}
                if not lw and row["use_staff_lines"]:
                    lw = {l.id: 100.0 for l in st_obj.lines.all() if l.deleted_at is None}
            rw = {}
            for lid, w in lw.items():
                for r in racks_by_line.get(lid, ()):
                    rw[r.id] = max(rw.get(r.id, 0.0), w)
            for rid in row["rack_ids"]:
                if rid in racks_by_id and racks_by_id[rid].deleted_at is None:
                    rw.setdefault(rid, 100.0)
            shifts_by_date[date_from].append({
                "staff_id": st_obj.id,
                "staff_name": st_obj.name,
                "minute_from": row["minute_from"],
                "minute_to": row["minute_to"],
                "is_warehouse": row["is_warehouse"],
                "rack_ids": set(rw.keys()),
                "rack_weights": rw,
                "line_weights": lw,
            })
    else:
        for sh in (
            StoreStaffShift.objects.filter(
                branch=branch_key,
                date__gte=date_from,
                date__lte=date_to,
                staff__deleted_at__isnull=True,
            )
            .select_related("staff")
            .prefetch_related("racks", "lines", "staff__lines", "line_allocations__line")
        ):
            rw = _shift_rack_weights(sh, racks_by_line)
            shifts_by_date[sh.date].append({
                "staff_id": sh.staff_id,
                "staff_name": sh.staff.name,
                "minute_from": sh.minute_from,
                "minute_to": sh.minute_to,
                "is_warehouse": sh.is_warehouse,
                "rack_ids": set(rw.keys()),
                "rack_weights": rw,
                "line_weights": _shift_line_weights(sh),
            })

    staff_objs = {
        s.id: s
        for s in StoreCommissionStaff.objects.filter(deleted_at__isnull=True)
    }
    staff_map = {sid: s.name for sid, s in staff_objs.items()}
    rate_map = {
        (r.staff_id, r.line_id): float(r.rate_percent)
        for r in StoreCommissionRate.objects.filter(staff__deleted_at__isnull=True, line__deleted_at__isnull=True)
    }

    lines_list = list(StoreCommissionLine.objects.filter(deleted_at__isnull=True).order_by("name", "id"))
    nodes = tree(include_inactive=True)
    node_map = {n["id"]: n for n in nodes}
    all_roots = {cid for line in lines_list for cid in (line.category_ids or []) if cid in node_map}
    desc_map = _subtree_map(nodes, all_roots) if all_roots else {}
    line_scopes = {
        line.id: set().union(*(desc_map[cid] for cid in (line.category_ids or []) if cid in desc_map))
        for line in lines_list
    }
    line_names = {line.id: line.name for line in lines_list}

    pids = {row["product_id"] for row in pos_items}
    titles = dict(Product.objects.filter(id__in=pids).values_list("id", "title")) if (pids and include_unracked) else {}
    pid_cats = defaultdict(set)
    if pids:
        for pid, cid in ProductCategory.objects.filter(product_id__in=pids).values_list("product_id", "category_id"):
            pid_cats[pid].add(cid)

    pid_lines = {}
    for pid in pids:
        cats = pid_cats.get(pid, set())
        pid_lines[pid] = [line.id for line in lines_list if cats & line_scopes[line.id]]

    item_ids = [row["id"] for row in pos_items]
    overrides = {}
    if item_ids:
        for ov in PosItemCommissionOverride.objects.filter(
            pos_item_id__in=item_ids,
            staff__deleted_at__isnull=True,
        ).select_related("staff"):
            overrides[ov.pos_item_id] = ov

    # 3. Sweep POS items chronologically
    summary = {
        "total_revenue": 0.0,
        "total_commission": 0.0,
        "total_units": 0,
        "racked_revenue": 0.0,
        "category_revenue": 0.0,
        "warehouse_revenue": 0.0,
        "override_revenue": 0.0,
        "unassigned_revenue": 0.0,
    }
    staff_acc = {}
    unracked_items = []

    def _staff_bucket(sid):
        b = staff_acc.get(sid)
        if b is None:
            b = {
                "staff_id": sid,
                "name": staff_map.get(sid, f"کارمند #{sid}"),
                "revenue_share": 0.0,
                "commission": 0.0,
                "units": 0.0,
                "by_line": {},
                "by_rack": {},
            }
            staff_acc[sid] = b
        return b

    for row in pos_items:
        sold_at = row["pos_sale__created_at"]
        while ev_idx < ev_len and events[ev_idx][0] <= sold_at:
            _, sid, reason, old_pid, old_vid, new_pid, new_vid = events[ev_idx]
            _apply_history_event(slot_items, product_slots, slot_rack, reason, old_pid, old_vid, new_pid, new_vid, sid)
            ev_idx += 1

        pid = row["product_id"]
        qty = int(row["quantity"] or 0)
        revenue = float(int(row["amount"] or 0) * qty)
        if qty <= 0 or revenue == 0:
            continue

        summary["total_revenue"] += revenue
        summary["total_units"] += qty

        local_dt = sold_at.astimezone(TEHRAN)
        local_date = local_dt.date()
        minute_of_day = local_dt.hour * 60 + local_dt.minute
        day_shifts = [s for s in shifts_by_date.get(local_date, []) if s["minute_from"] <= minute_of_day < s["minute_to"]]

        active_racks = _active_racks_for_product(pid, row.get("variant_id"), product_slots, slot_rack)
        cat_matched_lines = pid_lines.get(pid, [])
        ov = overrides.get(row["id"])

        attributed_staff = []
        unracked_reason = None
        default_wh_names = []

        if ov is not None and ov.staff_id in staff_map:
            attributed_staff = [(ov.staff_id, ["دستی"], 1.0, [])]
            summary["override_revenue"] += revenue
            if not active_racks:
                unracked_reason = "no_rack"
        elif active_racks:
            matching_staff = defaultdict(list)
            matching_rack_lines = defaultdict(list)
            staff_weights = {}
            for sh in day_shifts:
                hit_racks = active_racks & sh["rack_ids"]
                if hit_racks:
                    w = max(sh["rack_weights"].get(rid, 100.0) for rid in hit_racks)
                    if w <= 0:
                        continue
                    sid = sh["staff_id"]
                    staff_weights[sid] = min(200.0, staff_weights.get(sid, 0.0) + w)
                    for rid in sorted(hit_racks):
                        rack_obj = racks_by_id[rid]
                        matching_staff[sid].append(rack_obj.code)
                        if rack_obj.commission_line_id and rack_obj.commission_line_id in line_names:
                            if rack_obj.commission_line_id not in matching_rack_lines[sid]:
                                matching_rack_lines[sid].append(rack_obj.commission_line_id)
            if matching_staff:
                # Each present staff member receives their own configured share_percent independently (100% = full units).
                attributed_staff = [
                    (sid, sorted(set(codes)), staff_weights[sid] / 100.0, matching_rack_lines[sid])
                    for sid, codes in matching_staff.items()
                ]
                summary["racked_revenue"] += revenue
            else:
                unracked_reason = "no_present_staff"
                summary["unassigned_revenue"] += revenue
        else:
            if cat_matched_lines:
                cat_staff_weights = {}
                cat_staff_lines = defaultdict(list)
                for sh in day_shifts:
                    hit_lines = [lid for lid in cat_matched_lines if sh["line_weights"].get(lid, 0.0) > 0]
                    if hit_lines:
                        w = max(sh["line_weights"][lid] for lid in hit_lines)
                        sid = sh["staff_id"]
                        cat_staff_weights[sid] = min(200.0, cat_staff_weights.get(sid, 0.0) + w)
                        for lid in hit_lines:
                            if lid not in cat_staff_lines[sid]:
                                cat_staff_lines[sid].append(lid)
                if cat_staff_weights:
                    attributed_staff = [
                        (
                            sid,
                            [f"دسته: {line_names[lid]}" for lid in cat_staff_lines[sid]],
                            cat_staff_weights[sid] / 100.0,
                            cat_staff_lines[sid],
                        )
                        for sid in sorted(cat_staff_weights)
                    ]
                    summary["category_revenue"] += revenue
            if not attributed_staff:
                wh_staff = sorted({sh["staff_id"] for sh in day_shifts if sh["is_warehouse"]})
                if wh_staff:
                    frac = 1.0 / len(wh_staff)
                    attributed_staff = [(sid, ["انبار"], frac, []) for sid in wh_staff]
                    default_wh_names = [staff_map.get(sid, "") for sid in wh_staff]
                    summary["warehouse_revenue"] += revenue
                    unracked_reason = "no_rack"
                else:
                    unracked_reason = "no_present_staff" if cat_matched_lines else "no_rack_no_warehouse"
                    summary["unassigned_revenue"] += revenue

        if include_unracked and unracked_reason is not None:
            raw_title = titles.get(pid, "")
            unracked_items.append({
                "pos_item_id": row["id"],
                "pos_sale_id": row["pos_sale_id"],
                "sold_at": local_dt.isoformat(),
                "tehran_date": local_date.isoformat(),
                "tehran_time": local_dt.strftime("%H:%M"),
                "product_id": pid,
                "short_code": short_code(pid, raw_title),
                "title": display_title(raw_title) or f"کالا #{pid}",
                "quantity": qty,
                "revenue": round(revenue),
                "reason": unracked_reason,
                "rack_codes": sorted(racks_by_id[rid].code for rid in active_racks if rid in racks_by_id),
                "default_staff": default_wh_names,
                "override_staff_id": ov.staff_id if ov else None,
                "override_staff_name": ov.staff.name if ov and ov.staff else None,
                "override_note": ov.note if ov else "",
            })

        if not attributed_staff:
            continue

        all_rack_line_ids = []
        if not cat_matched_lines and active_racks:
            for rid in sorted(active_racks):
                rack_obj = racks_by_id.get(rid)
                lid = rack_obj.commission_line_id if rack_obj else None
                if lid and lid in line_names and lid not in all_rack_line_ids:
                    all_rack_line_ids.append(lid)

        for sid, rack_codes, share_frac, staff_rack_lines in attributed_staff:
            if filter_staff_id is not None and sid != filter_staff_id:
                continue
            share_rev = revenue * share_frac
            share_qty = qty * share_frac
            bucket = _staff_bucket(sid)

            matched_lines = staff_rack_lines or cat_matched_lines or all_rack_line_ids

            # Pick matching line with configured rate (highest rate if product falls in multiple lines)
            chosen_lid = None
            chosen_rate = 0.0
            for lid in matched_lines:
                r = rate_map.get((sid, lid), 0.0)
                if chosen_lid is None or r > chosen_rate:
                    chosen_lid = lid
                    chosen_rate = r

            comm = share_qty * chosen_rate
            bucket["revenue_share"] += share_rev
            bucket["commission"] += comm
            bucket["units"] += share_qty
            summary["total_commission"] += comm

            line_key = chosen_lid if chosen_lid is not None else 0
            line_bucket = bucket["by_line"].setdefault(
                line_key,
                {
                    "line_id": chosen_lid,
                    "line_name": line_names.get(chosen_lid, "سایر / بدون لاین"),
                    "rate_percent": chosen_rate,
                    "revenue_share": 0.0,
                    "commission": 0.0,
                    "units": 0.0,
                },
            )
            line_bucket["revenue_share"] += share_rev
            line_bucket["commission"] += comm
            line_bucket["units"] += share_qty

            per_rack_rev = share_rev / len(rack_codes)
            per_rack_qty = share_qty / len(rack_codes)
            for code in rack_codes:
                rb = bucket["by_rack"].setdefault(code, {"rack_code": code, "revenue_share": 0.0, "units": 0.0})
                rb["revenue_share"] += per_rack_rev
                rb["units"] += per_rack_qty

    cashier_by_staff = {}
    cashier_summary_invoices = 0
    if override_shifts is None:
        from .cashier_commission import cashier_commission_report

        cashier_params = {
            "branch": branch_key,
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "hour_from": label_from,
            "hour_to": label_to,
        }
        if filter_staff_id is not None:
            cashier_params["staff_id"] = str(filter_staff_id)
        cashier_rep = cashier_commission_report(cashier_params, today=today)
        if cashier_rep:
            cashier_summary_invoices = int((cashier_rep.get("summary") or {}).get("invoices") or 0)
            for cr in cashier_rep.get("staff_rows", []):
                cashier_by_staff[cr["staff_id"]] = cr
                if cr["staff_id"] not in staff_acc and ((cr.get("commission") or 0) > 0 or (cr.get("invoices") or 0) > 0):
                    _staff_bucket(cr["staff_id"])

    staff_rows = []
    total_cashier_commission = 0
    for bucket in staff_acc.values():
        sid = bucket["staff_id"]
        st_obj = staff_objs.get(sid)
        grade = st_obj.grade if st_obj else ""
        target = int(st_obj.monthly_target_commission or 0) if st_obj else 0
        rack_comm = round(bucket["commission"])
        cr = cashier_by_staff.get(sid) or {}
        cashier_comm = int(cr.get("commission") or 0)
        cashier_invoices = int(cr.get("invoices") or 0)
        cashier_rate = float(cr.get("cashier_rate") or 0)
        by_cashier = cr.get("by_cashier") or []
        total_cashier_commission += cashier_comm
        total_comm = rack_comm + cashier_comm
        progress_pct = round((total_comm / target) * 100, 1) if target > 0 else None

        by_line = sorted(
            [
                {
                    **lb,
                    "revenue_share": round(lb["revenue_share"]),
                    "commission": round(lb["commission"]),
                    "units": round(lb["units"], 2),
                }
                for lb in bucket["by_line"].values()
            ],
            key=lambda x: (-x["commission"], -x["revenue_share"]),
        )
        by_rack = sorted(
            [
                {
                    **rb,
                    "revenue_share": round(rb["revenue_share"]),
                    "units": round(rb["units"], 2),
                }
                for rb in bucket["by_rack"].values()
            ],
            key=lambda x: (-x["revenue_share"], x["rack_code"]),
        )
        staff_rows.append({
            "staff_id": sid,
            "name": bucket["name"],
            "revenue_share": round(bucket["revenue_share"]),
            "commission": rack_comm,
            "cashier_commission": cashier_comm,
            "cashier_invoices": cashier_invoices,
            "cashier_rate": cashier_rate,
            "by_cashier": by_cashier,
            "total_commission": total_comm,
            "grade": grade,
            "monthly_target_commission": target,
            "target_progress_percent": progress_pct,
            "units": round(bucket["units"], 2),
            "by_line": by_line,
            "by_rack": by_rack,
        })
    staff_rows.sort(key=lambda x: (-x["total_commission"], -x["commission"], -x["revenue_share"], x["staff_id"]))

    summary_out = {k: round(v) if k != "total_units" else v for k, v in summary.items()}
    summary_out["cashier_commission"] = total_cashier_commission
    summary_out["grand_total_commission"] = summary_out["total_commission"] + total_cashier_commission
    summary_out["total_invoices"] = cashier_summary_invoices

    return {
        "branch": branch_key,
        "branches": [{"key": line, "label": sales_line_label(line)} for line in store_lines()],
        "range": {
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "hour_from": label_from,
            "hour_to": label_to,
        },
        "summary": summary_out,
        "staff_rows": staff_rows,
        "unracked_items": unracked_items,
    }


def preview_shifts(branch, raw_date, shifts_data, staff_id=None):
    """Dry-run rack + cashier commission preview for unsaved daily shifts without writing to DB."""
    from .cashier_commission import cashier_commission_report

    target_date, cleaned = _validate_shifts_payload(branch, raw_date, shifts_data)
    date_iso = target_date.isoformat()
    params = {"branch": branch, "from": date_iso, "to": date_iso, "include_unracked": "0"}

    override_for_day = cleaned
    if staff_id is not None:
        try:
            sid_filter = int(staff_id)
        except (TypeError, ValueError) as exc:
            raise Invalid("کارمند انتخاب‌شده معتبر نیست.") from exc
        other_shifts = (
            StoreStaffShift.objects.filter(branch=branch, date=target_date, staff__deleted_at__isnull=True)
            .exclude(staff_id=sid_filter)
            .select_related("staff")
            .prefetch_related("racks", "lines", "staff__lines", "line_allocations__line")
        )
        override_for_day = [_shift_model_to_override_row(s) for s in other_shifts] + cleaned

    rack_rep = rack_commission_report(params, override_shifts=override_for_day)
    cashier_rep = cashier_commission_report({"branch": branch, "from": date_iso, "to": date_iso}, override_shifts=override_for_day)

    has_sales = bool(
        (rack_rep and rack_rep["summary"].get("total_units", 0) > 0)
        or (cashier_rep and cashier_rep["summary"].get("invoices", 0) > 0)
    )

    by_staff = {}
    for row in cleaned:
        sid = row["staff_id"]
        by_staff.setdefault(
            str(sid),
            {
                "staff_id": sid,
                "units": 0.0,
                "revenue_share": 0,
                "rack_commission": 0,
                "invoices": 0,
                "cashier_commission": 0,
                "total_commission": 0,
            },
        )

    if rack_rep:
        for r in rack_rep.get("staff_rows", []):
            entry = by_staff.setdefault(
                str(r["staff_id"]),
                {
                    "staff_id": r["staff_id"],
                    "units": 0.0,
                    "revenue_share": 0,
                    "rack_commission": 0,
                    "invoices": 0,
                    "cashier_commission": 0,
                    "total_commission": 0,
                },
            )
            entry["units"] = r["units"]
            entry["revenue_share"] = r["revenue_share"]
            entry["rack_commission"] = r["commission"]

    if cashier_rep:
        for c in cashier_rep.get("staff_rows", []):
            entry = by_staff.setdefault(
                str(c["staff_id"]),
                {
                    "staff_id": c["staff_id"],
                    "units": 0.0,
                    "revenue_share": 0,
                    "rack_commission": 0,
                    "invoices": 0,
                    "cashier_commission": 0,
                    "total_commission": 0,
                },
            )
            entry["invoices"] = c["invoices"]
            entry["cashier_commission"] = c.get("commission", 0)

    for entry in by_staff.values():
        entry["total_commission"] = entry["rack_commission"] + entry["cashier_commission"]

    staff_shift_counts = {}
    for row in cleaned:
        staff_shift_counts[row["staff_id"]] = staff_shift_counts.get(row["staff_id"], 0) + 1

    by_shift = []
    for row in cleaned:
        sid = row["staff_id"]
        if staff_shift_counts.get(sid, 0) <= 1:
            by_shift.append(dict(by_staff[str(sid)]))
            continue
        s_rack = rack_commission_report(params, override_shifts=[row])
        s_cash = cashier_commission_report({"branch": branch, "from": date_iso, "to": date_iso}, override_shifts=[row])
        sr = next((r for r in (s_rack or {}).get("staff_rows", []) if r["staff_id"] == sid), None)
        sc = next((c for c in (s_cash or {}).get("staff_rows", []) if c["staff_id"] == sid), None)
        rack_comm = sr["commission"] if sr else 0
        cash_comm = sc.get("commission", 0) if sc else 0
        by_shift.append({
            "staff_id": sid,
            "units": sr["units"] if sr else 0.0,
            "revenue_share": sr["revenue_share"] if sr else 0,
            "rack_commission": rack_comm,
            "invoices": sc["invoices"] if sc else 0,
            "cashier_commission": cash_comm,
            "total_commission": rack_comm + cash_comm,
        })

    return {
        "branch": branch,
        "date": date_iso,
        "has_sales": has_sales,
        "by_staff": by_staff,
        "by_shift": by_shift,
    }
