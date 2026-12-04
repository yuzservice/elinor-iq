"""«فروش ← فاکتورها»: every invoice of the business, whichever channel it came from.

One list over two sources: branch POS receipts (``pos_sales``) and online orders (``orders``). Both sides are narrowed
by the same date range, shaped into the same column set and combined with a UNION, so the page reads one indexed slice
of 20 rows and one ``count()`` — it never loads or aggregates a channel's history on page open.

Money stays per channel: a POS row's amount is the sum of its tender columns, an online row's is the order value
(``Order.total_amount``). They are never added together, and the payload carries no combined money total.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db.models import BigIntegerField, CharField, Count, DateTimeField, F, Value
from django.db.models.fields import BooleanField
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.sales.models import Order, PosSale
from apps.sales.semantics import ONLINE_STATUS_LABELS, POS_TYPE_LABELS, SALES_LINE_LABELS, visible_sales_lines

TEHRAN = ZoneInfo("Asia/Tehran")
DEFAULT_DAYS = 7
DEFAULT_PER_PAGE = 20
MAX_PER_PAGE = 50
CASHIERS_CACHE_SECONDS = 600

ALL_BRANCHES = "all"
ONLINE_BRANCH = "ONLINE"
BRANCH_ALL_LABEL = "همه شعبات"
ONLINE_BRANCH_LABEL = "آنلاین"

POS_INVOICE_TYPES = ("sell", "refund", "both")
ONLINE_KIND_LABEL = "سفارش آنلاین"

STATE_OK = "ok"
STATE_WARN = "warn"
STATE_DANGER = "danger"
STATE_MUTED = "muted"

TENDERS = (
    "cash_amount",
    "card_by_card_amount",
    "from_wallet_amount",
    "digipay_cashier_amount",
    "snappay_cashier_amount",
)


def _text(value):
    return Value(value, output_field=CharField())


def branch_options():
    """The filter's choices: every visible branch plus the online channel."""
    return [
        {"key": ALL_BRANCHES, "label": BRANCH_ALL_LABEL},
        *({"key": line, "label": SALES_LINE_LABELS.get(line, line)} for line in visible_sales_lines()),
    ]


def valid_branch(raw):
    """`all`, a visible sales line, or None when the value names nothing we show."""
    value = str(raw or "").strip().upper()
    if not value or value == ALL_BRANCHES.upper():
        return ALL_BRANCHES
    return value if value in visible_sales_lines() else None


def parse_day(raw):
    """`YYYY-MM-DD` → date, `None` when empty. Raises ValueError for anything else."""
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw).strip())
    except ValueError as error:
        raise ValueError("تاریخ نامعتبر است.") from error


def cashier_options(branch):
    """Distinct POS cashiers (cached: the filter list must not scan on every page). Online rows buffer no cashier."""
    if branch == ONLINE_BRANCH:
        return []
    key = f"sales_invoices:cashiers:{branch}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    scope = PosSale.objects.filter(cashier_source_id__isnull=False)
    if branch != ALL_BRANCHES:
        scope = scope.filter(sales_line=branch)
    rows = (
        scope.values("cashier_source_id", "cashier_name")
        .annotate(invoices=Count("id"))
        .order_by("-invoices")
    )
    options = [
        {"id": row["cashier_source_id"], "name": row["cashier_name"], "invoices": row["invoices"]}
        for row in rows
    ]
    cache.set(key, options, CASHIERS_CACHE_SECONDS)
    return options


def _pos_scope(*, start, end, branch, cashier_id, invoice_type, search):
    qs = PosSale.objects.filter(created_at__gte=start, created_at__lt=end)
    if branch != ALL_BRANCHES:
        qs = qs.filter(sales_line=branch)
    if cashier_id is not None:
        qs = qs.filter(cashier_source_id=cashier_id)
    if invoice_type:
        qs = qs.filter(type=invoice_type)
    if search:
        qs = qs.filter(source_id=int(search)) if str(search).isdigit() else qs.filter(tracking_code__icontains=search)
    return qs


def _online_scope(*, start, end, branch, search):
    qs = Order.objects.filter(created_at__gte=start, created_at__lt=end)
    if branch not in (ALL_BRANCHES, ONLINE_BRANCH):
        return qs.none()
    if search:
        text = str(search).strip()
        qs = qs.filter(source_id=int(text)) if text.isdigit() else qs.filter(receiver__icontains=text)
    return qs


def _tender_sum():
    total = F(TENDERS[0])
    for field in TENDERS[1:]:
        total = total + F(field)
    return total


def _pos_columns(scope):
    return scope.values(
        channel=_text("pos"),
        line=F("sales_line"),
        doc_id=F("source_id"),
        at=F("created_at"),
        kind=F("type"),
        state_code=_text(""),
        units=F("item_count"),
        amount=_tender_sum(),
        reference=F("tracking_code"),
        party=_text(""),
        cashier_ref=F("cashier_source_id"),
        cashier_label=Coalesce("cashier_name", _text("")),
        confirm_state=Coalesce("confirmed", _text("")),
        is_void=F("is_cancelled"),
        removed_at=F("deleted_at"),
    )


def _online_columns(scope):
    return scope.values(
        channel=_text("online"),
        line=_text(ONLINE_BRANCH),
        doc_id=F("source_id"),
        at=F("created_at"),
        kind=_text("order"),
        state_code=Coalesce("status", _text("")),
        units=F("items_count"),
        amount=F("total_amount"),
        reference=_text(""),
        party=Coalesce("receiver", _text("")),
        cashier_ref=Value(None, output_field=BigIntegerField()),
        cashier_label=_text(""),
        confirm_state=_text(""),
        is_void=Value(False, output_field=BooleanField()),
        removed_at=Value(None, output_field=DateTimeField()),
    )


def _pos_row(row):
    if row["removed_at"] is not None:
        state, tone = "حذف‌شده", STATE_DANGER
    elif row["is_void"]:
        state, tone = "لغوشده", STATE_DANGER
    elif row["confirm_state"] == "rejected":
        state, tone = "ردشده", STATE_DANGER
    elif row["confirm_state"] == "confirmed":
        state, tone = "تأییدشده", STATE_MUTED
    else:
        state, tone = "بررسی‌نشده", STATE_MUTED
    return {
        "key": f"pos-{row['doc_id']}",
        "id": row["doc_id"],
        "channel": "pos",
        "line": row["line"],
        "created_at": row["at"].isoformat(),
        "kind": POS_TYPE_LABELS.get(row["kind"], row["kind"] or "فروش"),
        "state": state,
        "state_tone": tone,
        "cashier_name": row["cashier_label"] or "",
        "party": "",
        "items": int(row["units"] or 0),
        "amount": int(row["amount"] or 0),
        "amount_note": "پرداختی",
        "reference": row["reference"] or "",
    }


def _online_row(row):
    code = row["state_code"] or ""
    tone = STATE_OK if code in ("delivered", "new", "in_progress", "reserved") else STATE_MUTED
    if code in ("canceled", "canceled_by_user", "failed"):
        tone = STATE_DANGER
    if code == "wait_for_payment":
        tone = STATE_WARN
    return {
        "key": f"online-{row['doc_id']}",
        "id": row["doc_id"],
        "channel": "online",
        "line": ONLINE_BRANCH,
        "created_at": row["at"].isoformat(),
        "kind": ONLINE_KIND_LABEL,
        "state": ONLINE_STATUS_LABELS.get(code, code or "—"),
        "state_tone": tone,
        "cashier_name": "",
        "party": row["party"] or "",
        "items": int(row["units"] or 0),
        "amount": int(row["amount"] or 0),
        "amount_note": "مبلغ سفارش",
        "reference": "",
    }


def invoices_payload(
    branch=ALL_BRANCHES,
    *,
    from_day=None,
    to_day=None,
    cashier_id=None,
    invoice_type=None,
    search=None,
    page=1,
    per_page=DEFAULT_PER_PAGE,
):
    to_day = to_day or timezone.localdate()
    from_day = from_day or (to_day - timedelta(days=DEFAULT_DAYS - 1))
    if from_day > to_day:
        from_day, to_day = to_day, from_day
    start = datetime.combine(from_day, time.min, tzinfo=TEHRAN)
    end = datetime.combine(to_day + timedelta(days=1), time.min, tzinfo=TEHRAN)

    scope = {
        "start": start,
        "end": end,
        "branch": branch,
        "search": (str(search).strip() if search else ""),
    }
    pos = _pos_columns(
        _pos_scope(**scope, cashier_id=cashier_id, invoice_type=invoice_type).annotate(item_count=Count("items"))
    )
    # A cashier or a POS invoice type can only match the register, so online rows drop out of that view.
    online_scope = _online_scope(**scope)
    if cashier_id is not None or invoice_type:
        online_scope = online_scope.none()
    merged = pos.union(_online_columns(online_scope)).order_by("-at", "-doc_id")

    total = merged.count()
    per_page = max(1, min(MAX_PER_PAGE, per_page))
    page = max(1, page)
    offset = (page - 1) * per_page
    rows = list(merged[offset : offset + per_page])
    return {
        "branch": branch,
        "branches": branch_options(),
        "from": from_day.isoformat(),
        "to": to_day.isoformat(),
        "page": page,
        "per_page": per_page,
        "pages": max(1, -(-total // per_page)),
        "total": total,
        "results": [_online_row(row) if row["channel"] == "online" else _pos_row(row) for row in rows],
    }
