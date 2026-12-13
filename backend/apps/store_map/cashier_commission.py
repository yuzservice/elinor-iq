"""«پورسانت صندوق»: POS invoice counts per staff member from the cashiers linked to that staff.

Each `StoreCommissionStaff` holds its Elinor cashier ids (`cashier_ids`) and nothing else: an invoice is credited to the
staff whose recorded shift on that branch covers the invoice minute and who owns that cashier; when more than one owner
is present the earlier shift start wins (then the lower staff id), so an invoice is never counted twice. The credited
invoice count IS the cashier commission — there is no coefficient to type, the system measures the invoices itself.

Invoice rules: qualifying POS invoices only (not cancelled, not deleted, `type` = sell or both — refund-only rows are
not invoices for commission), Tehran local time, half-open [minute_from, minute_to) and [hour_from, hour_to).
"""

from collections import defaultdict
from datetime import datetime, time, timedelta

from django.conf import settings

from apps.customers.operators import exclude_operator_sales
from apps.sales.models import PosSale
from apps.sales.semantics import POS_QUALIFYING_TYPES, sales_line_label

from .commission import TEHRAN, _cashier_names, parse_branch, parse_dates, parse_hours, store_lines
from .models import StoreCommissionStaff, StoreStaffShift


def cashier_commission_report(params, today=None, override_shifts=None):
    """Per-staff cashier invoice counts for one branch over [from, to] and [hour_from, hour_to]."""
    branch_key, _lines = parse_branch(params.get("branch"))
    if branch_key is None:
        return None
    if branch_key == "ALL":
        stores = store_lines()
        if not stores:
            return None
        branch_key = stores[0]

    date_from, date_to = parse_dates(params, today=today)
    m_from, m_to, label_from, label_to = parse_hours(params)
    raw_staff = str(params.get("staff_id") or "").strip()
    filter_staff_id = int(raw_staff) if raw_staff.isdigit() else None

    # Attribution always runs over every owner of a cashier, so a shared cashier is credited to one staff member even
    # when the report is later narrowed to someone else (the filtered row then honestly shows no invoices).
    staff_list = [
        s for s in StoreCommissionStaff.objects.filter(deleted_at__isnull=True).order_by("name", "id") if s.cashier_ids
    ]
    staff_by_id = {s.id: s for s in staff_list}
    wanted_cashiers = {int(cid) for s in staff_list for cid in (s.cashier_ids or [])}
    names = _cashier_names(wanted_cashiers)

    # Staff shift windows on this branch, per Tehran date (presence decides who is credited).
    shifts_by_date = defaultdict(list)
    if override_shifts is not None:
        for row in override_shifts:
            sid = row["staff_id"]
            if sid in staff_by_id and row.get("is_cashier", True):
                shifts_by_date[date_from].append(
                    {
                        "staff_id": sid,
                        "name": staff_by_id[sid].name,
                        "minute_from": row["minute_from"],
                        "minute_to": row["minute_to"],
                    }
                )
    elif staff_by_id:
        for shift in (
            StoreStaffShift.objects.filter(
                branch=branch_key,
                date__gte=date_from,
                date__lte=date_to,
                staff_id__in=staff_by_id.keys(),
                is_cashier=True,
            )
            .select_related("staff")
            .order_by("minute_from", "staff_id", "id")
        ):
            shifts_by_date[shift.date].append(
                {
                    "staff_id": shift.staff_id,
                    "name": shift.staff.name,
                    "minute_from": shift.minute_from,
                    "minute_to": shift.minute_to,
                }
            )

    invoices = []
    if shifts_by_date and wanted_cashiers and m_from < m_to:
        start_dt = datetime.combine(date_from, time.min, tzinfo=TEHRAN)
        end_dt = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=TEHRAN)
        qs = PosSale.objects.filter(
            sales_line=branch_key,
            created_at__gte=start_dt,
            created_at__lt=end_dt,
            cashier_source_id__in=wanted_cashiers,
            deleted_at__isnull=True,
            is_cancelled=False,
            type__in=POS_QUALIFYING_TYPES,
        )
        if settings.PRODUCTS_EXCLUDE_INTERNAL_SALES:
            qs = exclude_operator_sales(qs)
        invoices = list(qs.values("id", "cashier_source_id", "created_at"))

    credit = {}
    for row in invoices:
        local_dt = row["created_at"].astimezone(TEHRAN)
        minute = local_dt.hour * 60 + local_dt.minute
        if not (m_from <= minute < m_to):
            continue
        cashier_id = row["cashier_source_id"]
        candidates = []
        for shift in shifts_by_date.get(local_dt.date(), ()):
            if not (shift["minute_from"] <= minute < shift["minute_to"]):
                continue
            staff = staff_by_id[shift["staff_id"]]
            if cashier_id not in (staff.cashier_ids or []):
                continue
            candidates.append((shift["minute_from"], shift["staff_id"]))
        if not candidates:
            continue
        # The earliest shift wins; ties go to the lower staff id (never two credits per invoice).
        _start, staff_id = min(candidates)
        credit[row["id"]] = (staff_id, cashier_id)

    staff_acc = {}
    cashier_acc = {}
    for staff_id, cashier_id in credit.values():
        staff = staff_by_id[staff_id]
        rate = float(staff.cashier_rate or 0)
        bucket = staff_acc.setdefault(
            staff_id,
            {
                "staff_id": staff_id,
                "name": staff.name,
                "invoices": 0,
                "cashier_rate": rate,
                "commission": 0,
                "by_cashier": {},
            },
        )
        bucket["invoices"] += 1
        bucket["commission"] = round(bucket["invoices"] * rate)
        per_cashier = bucket["by_cashier"].setdefault(
            cashier_id,
            {"id": cashier_id, "name": names.get(cashier_id, f"صندوق {cashier_id}"), "invoices": 0},
        )
        per_cashier["invoices"] += 1
        cashier_acc[cashier_id] = cashier_acc.get(cashier_id, 0) + 1

    staff_rows = [
        {
            **bucket,
            "by_cashier": sorted(bucket["by_cashier"].values(), key=lambda row: (-row["invoices"], row["id"])),
        }
        for bucket in staff_acc.values()
    ]
    staff_rows.sort(key=lambda row: (-row["commission"], -row["invoices"], row["staff_id"]))

    visible_cashiers = set(wanted_cashiers)
    if filter_staff_id is not None:
        staff_rows = [row for row in staff_rows if row["staff_id"] == filter_staff_id]
        owner = staff_by_id.get(filter_staff_id)
        visible_cashiers = {int(cid) for cid in (owner.cashier_ids if owner else [])}

    return {
        "branch": branch_key,
        "branches": [{"key": line, "label": sales_line_label(line)} for line in store_lines()],
        "range": {
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "hour_from": label_from,
            "hour_to": label_to,
        },
        "cashiers": [
            {"id": cid, "name": names.get(cid, f"صندوق {cid}"), "invoices": cashier_acc.get(cid, 0)}
            for cid in sorted(visible_cashiers)
        ],
        "summary": {
            "invoices": sum(row["invoices"] for row in staff_rows),
            "commission": sum(row["commission"] for row in staff_rows),
            "staff_count": len(staff_rows),
            "cashiers": len([cid for cid in visible_cashiers if cashier_acc.get(cid)]),
        },
        "staff_rows": staff_rows,
    }
