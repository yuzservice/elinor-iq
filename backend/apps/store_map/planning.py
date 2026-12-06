from datetime import date, datetime, time, timedelta

from django.db.models import BigIntegerField, ExpressionWrapper, F, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.integrations.elinor.models import PosDaySync
from apps.sales.semantics import qualifying_pos_items

from .errors import Invalid
from .layout import TEHRAN
from .models import SlotProduct


def live_assignments(branch):
    return SlotProduct.objects.filter(
        slot__rack__layout__branch=branch,
        slot__rack__deleted_at__isnull=True,
        slot__deleted_at__isnull=True,
    )


def layout_sales(branch, raw_from=None, raw_to=None):
    now = timezone.now()
    today = now.astimezone(TEHRAN).date()
    if raw_from is not None or raw_to is not None:
        if not raw_from or not raw_to:
            raise Invalid("تاریخ شروع و پایان فروش را وارد کنید.")
        try:
            first = date.fromisoformat(raw_from)
            last = date.fromisoformat(raw_to)
        except ValueError as exc:
            raise Invalid("تاریخ فروش نامعتبر است.") from exc
        if first > last:
            raise Invalid("تاریخ شروع فروش نباید بعد از تاریخ پایان باشد.")
        if last > today:
            raise Invalid("تاریخ فروش نمی‌تواند در آینده باشد.")
        start = datetime.combine(first, time.min, tzinfo=TEHRAN)
        end = min(now, datetime.combine(last + timedelta(days=1), time.min, tzinfo=TEHRAN))
    else:
        start, end = now - timedelta(hours=24), now

    first_day = start.astimezone(TEHRAN).date()
    last_day = (end - timedelta(microseconds=1)).astimezone(TEHRAN).date()
    completed = dict(PosDaySync.objects.filter(
        branch=branch, day__range=(first_day, last_day), status=PosDaySync.STATUS_COMPLETE,
    ).values_list("day", "completed_at"))
    complete = True
    for offset in range((last_day - first_day).days + 1):
        day = first_day + timedelta(days=offset)
        cutoff = min(end, datetime.combine(day + timedelta(days=1), time.min, tzinfo=TEHRAN))
        if not completed.get(day) or completed[day] < cutoff:
            complete = False
            break

    assignments = live_assignments(branch).order_by().values("product_id")
    line_amount = ExpressionWrapper(
        Coalesce(F("amount"), Value(0)) * Coalesce(F("quantity"), Value(0)), output_field=BigIntegerField()
    )
    sold = qualifying_pos_items().filter(
        product_id__in=assignments,
        pos_sale__sales_line=branch,
        pos_sale__created_at__gte=start,
        pos_sale__created_at__lt=end,
    ).order_by().values("product_id").annotate(units=Sum("quantity"), revenue=Sum(line_amount))
    units, revenue = {}, {}
    for row in sold:
        units[row["product_id"]] = row["units"]
        revenue[row["product_id"]] = int(row["revenue"] or 0)
    return {"complete": complete, "units": units, "revenue": revenue}
