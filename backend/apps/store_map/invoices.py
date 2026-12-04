"""Branch POS invoices («فاکتورهای شعبه»).

A deliberately light read over `pos_sales`: one indexed page of rows, a `count()` for the pager, and a short cache for
the cashier filter options. Nothing here aggregates over the whole history on page load.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db.models import Count
from django.utils import timezone

from apps.sales.models import PosSale
from apps.sales.semantics import visible_sales_lines

TEHRAN = ZoneInfo("Asia/Tehran")
DEFAULT_DAYS = 7
DEFAULT_PER_PAGE = 20
MAX_PER_PAGE = 50
CASHIERS_CACHE_SECONDS = 600
INVOICE_TYPES = ("sell", "refund", "both")
TENDERS = (
    "cash_amount",
    "card_by_card_amount",
    "from_wallet_amount",
    "digipay_cashier_amount",
    "snappay_cashier_amount",
)


def branch_options():
    """Store branches only (never ONLINE or a hidden line)."""
    return [line for line in visible_sales_lines() if line != "ONLINE"]


def parse_day(raw):
    """`YYYY-MM-DD` → date, `None` when empty. Raises ValueError for anything else."""
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw).strip())
    except ValueError as error:
        raise ValueError("تاریخ نامعتبر است.") from error


def cashier_options(branch):
    """Distinct cashiers of a branch, most invoices first (cached: the filter list must not scan on every page)."""
    key = f"store_invoices:cashiers:{branch}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    rows = (
        PosSale.objects.filter(sales_line=branch, cashier_source_id__isnull=False)
        .values("cashier_source_id", "cashier_name")
        .annotate(invoices=Count("id"))
        .order_by("-invoices")
    )
    options = [
        {"id": row["cashier_source_id"], "name": row["cashier_name"], "invoices": row["invoices"]}
        for row in rows
    ]
    cache.set(key, options, CASHIERS_CACHE_SECONDS)
    return options


def _row(sale):
    tenders = {field: int(sale.get(field) or 0) for field in TENDERS}
    return {
        "id": sale["source_id"],
        "created_at": sale["created_at"].isoformat(),
        "cashier_source_id": sale["cashier_source_id"],
        "cashier_name": sale["cashier_name"],
        "type": sale["type"],
        "confirmed": sale["confirmed"],
        "is_cancelled": sale["is_cancelled"],
        "tracking_code": sale["tracking_code"],
        "items": sale["item_count"],
        # Tenders only: `pos_sales` has no total column, and POS revenue is never mixed with online order value.
        "paid": sum(tenders.values()),
        "tenders": tenders,
    }


def invoices_payload(
    branch,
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

    scope = PosSale.objects.filter(sales_line=branch, created_at__gte=start, created_at__lt=end)
    if cashier_id is not None:
        scope = scope.filter(cashier_source_id=cashier_id)
    if invoice_type:
        scope = scope.filter(type=invoice_type)
    if search:
        text = str(search).strip()
        scope = scope.filter(source_id=int(text)) if text.isdigit() else scope.filter(tracking_code__icontains=text)

    total = scope.count()
    per_page = max(1, min(MAX_PER_PAGE, per_page))
    page = max(1, page)
    offset = (page - 1) * per_page
    rows = list(
        scope.annotate(item_count=Count("items"))
        .order_by("-created_at", "-source_id")
        .values(
            "source_id",
            "created_at",
            "cashier_source_id",
            "cashier_name",
            "type",
            "confirmed",
            "is_cancelled",
            "tracking_code",
            "item_count",
            *TENDERS,
        )[offset : offset + per_page]
    )
    return {
        "branch": branch,
        "from": from_day.isoformat(),
        "to": to_day.isoformat(),
        "page": page,
        "per_page": per_page,
        "pages": max(1, -(-total // per_page)),
        "total": total,
        "results": [_row(row) for row in rows],
    }
