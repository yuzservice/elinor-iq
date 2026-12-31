"""`/api/store-map/`: every endpoint checks the role here; `accounts/middleware.py` also limits store_staff to GET layout."""

from datetime import datetime, time, timedelta

from django.core.paginator import Paginator
from django.db import transaction
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.accounts.permissions import store_commission_access, store_commission_manage_access, store_map_access
from apps.products.models import Product, ProductMetrics, Variant
from apps.sales.models import SalesLine
from apps.sales.semantics import visible_sales_lines

from .cashier_commission import cashier_commission_report
from .codes import HIDDEN_STATUSES, latin_digits, search_filter
from .commission import (
    commission_report,
    delete_commission_line,
    delete_commission_staff,
    list_commission_lines,
    list_commission_staff,
    save_commission_line,
    save_commission_staff,
)
from .errors import Blocked, Conflict, Invalid
from .layout import (
    TEHRAN,
    layout_history,
    layout_payload,
    product_cards,
    rack_slots,
    save_historical_slots,
    save_layout,
    set_slot_products,
)
from .models import Rack, StoreCommissionLine, StoreLayout, StoreUpcomingProduct
from .planning import layout_sales, live_assignments
from .rack_commission import (
    list_rack_lines,
    list_rates,
    list_shifts,
    list_staff_shifts_range,
    preview_shifts,
    rack_commission_report,
    save_item_override,
    save_rack_lines,
    save_rates,
    save_shifts,
    save_staff_shifts_range,
)
from .templates import delete_template, live_parts, save_template, template_payload

DENIED = Response({"detail": "به این بخش دسترسی ندارید."}, status=status.HTTP_403_FORBIDDEN)
CONFLICT = "نقشه در این فاصله در جای دیگری ذخیره شده است. صفحه را دوباره بارگیری کنید تا آخرین نسخه را ببینید؛ تغییرهای ذخیره‌نشده شما اعمال نمی‌شود."
ACCESS_ORDER = {"view": 1, "edit": 2, "design": 3}


def _allowed(request, level):
    return ACCESS_ORDER.get(store_map_access(request.user), 0) >= ACCESS_ORDER[level]


def _branch(request):
    """Store branches only (never ONLINE or a hidden line); SARI by default."""
    branch = request.query_params.get("branch") or (request.data.get("branch") if request.method in ("PUT", "POST") else None) or SalesLine.SARI
    stores = [line for line in visible_sales_lines() if line != SalesLine.ONLINE]
    return branch if branch in stores else None


def _parse_at(raw, *, default_end_of_day=True):
    if not raw:
        return None
    text = str(raw).strip()
    dt = parse_datetime(text)
    if dt is not None:
        return dt.replace(tzinfo=TEHRAN) if dt.tzinfo is None else dt
    d = parse_date(text)
    if d is not None:
        t = time(23, 59, 59) if default_end_of_day else time(9, 0, 0)
        return datetime.combine(d, t, tzinfo=TEHRAN)
    return False


@api_view(["GET", "PUT"])
def layout(request):
    if not _allowed(request, "design" if request.method == "PUT" else "view"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    if request.method == "GET":
        at_dt = _parse_at(request.query_params.get("at"), default_end_of_day=True)
        if at_dt is False:
            return Response({"detail": "تاریخ یا ساعت نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        found = StoreLayout.objects.select_related("updated_by").filter(branch=branch).first()
        return Response({"branch": branch, "access": store_map_access(request.user), "layout": layout_payload(found, at=at_dt)})
    try:
        saved, created, updated = save_layout(branch, request.data, request.user)
    except (Conflict, Blocked, Invalid) as error:
        return _error(branch, error)
    return Response({"version": saved.version, "updated_at": saved.updated_at, "created": created, "updated": updated})


def _error(branch, error):
    if isinstance(error, Conflict):
        current = StoreLayout.objects.filter(branch=branch).values_list("version", flat=True).first()
        return Response({"detail": CONFLICT, "code": "version_conflict", "version": current}, status=status.HTTP_409_CONFLICT)
    if isinstance(error, Blocked):
        return Response({"detail": str(error), "code": "blocked"}, status=status.HTTP_409_CONFLICT)
    return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)


def _template_result(layout, template, ids):
    """The saved template, the new layout version, and the slots of every rack built from it (they may have changed)."""
    pieces, arms = live_parts([template])
    racks = list(Rack.objects.filter(template=template, deleted_at__isnull=True).order_by("id"))
    slots = rack_slots(racks)
    return {
        "version": layout.version,
        "ids": ids,
        "template": template_payload(template, pieces.get(template.id, []), arms.get(template.id, []), len(racks)),
        "racks": [{"id": r.id, "slots": slots.get(r.id, [])} for r in racks],
    }


@api_view(["POST"])
def templates(request):
    """Create a rack template (super admin); body: version, kind (line/hub), name and its pieces or arms."""
    if not _allowed(request, "design"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        layout, template, ids = save_template(branch, None, request.data, request.user)
    except (Conflict, Blocked, Invalid) as error:
        return _error(branch, error)
    return Response(_template_result(layout, template, ids), status=status.HTTP_201_CREATED)


@api_view(["PUT", "DELETE"])
def template(request, template_id):
    """Save (PUT, syncs every rack of the template) or delete (DELETE ?version=, refused while racks use it)."""
    if not _allowed(request, "design"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        if request.method == "DELETE":
            raw = request.query_params.get("version")
            layout = delete_template(branch, template_id, int(raw) if raw and raw.isdigit() else None, request.user)
            return Response({"version": layout.version})
        layout, saved, ids = save_template(branch, template_id, request.data, request.user)
    except (Conflict, Blocked, Invalid) as error:
        return _error(branch, error)
    return Response(_template_result(layout, saved, ids))


def _is_int(value):
    return not isinstance(value, bool) and isinstance(value, int)


def _missing_products(pids):
    if not pids:
        return None
    if Product.objects.filter(id__in=pids).exclude(status__in=HIDDEN_STATUSES).count() != len(pids):
        detail = "این کالا پیدا نشد." if len(pids) == 1 else "یکی از کالاها پیدا نشد."
        return Response({"detail": detail}, status=status.HTTP_404_NOT_FOUND)
    return None


def _variant_items_match(items):
    requested_items = [item for item in items if item.get("variant_id") is not None]
    requested = {item["variant_id"]: item["product_id"] for item in requested_items}
    if not requested:
        return True
    found = dict(Variant.objects.filter(id__in=requested, deleted_at__isnull=True).values_list("id", "product_id"))
    return all(found.get(item["variant_id"]) == item["product_id"] for item in requested_items)


@api_view(["PATCH"])
def slot_product(request, slot_id):
    if not _allowed(request, "edit"):
        return DENIED
    data = request.data
    upcoming_id = data.get("confirmed_upcoming_id")
    if upcoming_id is not None and not _is_int(upcoming_id):
        return Response({"detail": "تأیید کالای به‌زودی نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    action = data.get("action")
    kwargs = {}
    if "items" in data:
        raw = data.get("items")
        if not isinstance(raw, list) or any(
            not isinstance(item, dict)
            or not _is_int(item.get("product_id"))
            or (item.get("variant_id") is not None and not _is_int(item.get("variant_id")))
            for item in raw
        ):
            return Response({"detail": "فهرست کالاها نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        items = [{"product_id": item["product_id"], "variant_id": item.get("variant_id")} for item in raw]
        pids = list({item["product_id"] for item in items})
        if err := _missing_products(pids):
            return err
        if not _variant_items_match(items):
            return Response({"detail": "تنوع انتخاب‌شده برای این کالا معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        kwargs["items"] = items
    elif "product_ids" in data:
        raw = data.get("product_ids")
        if not isinstance(raw, list) or not all(_is_int(pid) for pid in raw):
            return Response({"detail": "لیست کالا نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        pids = list(dict.fromkeys(raw))
        if err := _missing_products(pids):
            return err
        kwargs["product_ids"] = pids
    elif action is not None:
        if action not in ("add", "remove"):
            return Response({"detail": "عملیات نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        product_id = data.get("product_id")
        variant_id = data.get("variant_id")
        if not _is_int(product_id):
            return Response({"detail": "کالا نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if variant_id is not None and not _is_int(variant_id):
            return Response({"detail": "تنوع نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if action == "add":
            if err := _missing_products([product_id]):
                return err
        if variant_id is not None and not Variant.objects.filter(id=variant_id, product_id=product_id, deleted_at__isnull=True).exists():
            return Response({"detail": "تنوع انتخاب‌شده برای این کالا معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        kwargs.update(action=action, product_id=product_id, variant_id=variant_id)
    else:
        product_id = data.get("product_id")
        variant_id = data.get("variant_id")
        if product_id is not None:
            if not _is_int(product_id):
                return Response({"detail": "کالا نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            if err := _missing_products([product_id]):
                return err
            if variant_id is not None and (not _is_int(variant_id) or not _variant_items_match([{"product_id": product_id, "variant_id": variant_id}])):
                return Response({"detail": "تنوع انتخاب‌شده برای این کالا معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        elif variant_id is not None:
            return Response({"detail": "برای انتخاب تنوع، محصول مادر لازم است."}, status=status.HTTP_400_BAD_REQUEST)
        kwargs.update(product_id=product_id, variant_id=variant_id)

    try:
        payload = set_slot_products(slot_id, request.user, confirmed_upcoming_id=upcoming_id, **kwargs)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    if payload is None:
        return Response({"detail": "این جایگاه دیگر روی نقشه نیست؛ صفحه را دوباره بارگیری کنید."}, status=status.HTTP_404_NOT_FOUND)
    return Response(payload)


@api_view(["GET", "POST"])
def upcoming_products(request):
    if not _allowed(request, "edit"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return _error(branch, Invalid("شعبه نامعتبر است."))
    if request.method == "POST":
        pid = request.data.get("product_id")
        if not _is_int(pid):
            return _error(branch, Invalid("کالا نامعتبر است."))
        if err := _missing_products([pid]):
            return err
        with transaction.atomic():
            if not StoreLayout.objects.select_for_update().filter(branch=branch).first():
                return _error(branch, Invalid("نقشهٔ فروشگاه هنوز ساخته نشده است."))
            if live_assignments(branch).filter(product_id=pid).exists():
                return _error(branch, Invalid("این کالا در همین فروشگاه روی رگال است."))
            StoreUpcomingProduct.objects.get_or_create(branch=branch, product_id=pid)
    ids = list(StoreUpcomingProduct.objects.filter(branch=branch).order_by("-id").values_list("product_id", flat=True))
    cards = product_cards([(pid, None) for pid in ids])
    return Response({"results": [cards[(pid, None)] for pid in ids if (pid, None) in cards]})


@api_view(["GET"])
def layout_product_sales(request):
    if not _allowed(request, "edit"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return _error(branch, Invalid("شعبه نامعتبر است."))
    try:
        day = request.query_params.get("date")
        return Response(layout_sales(branch, request.query_params.get("from", day), request.query_params.get("to", day)))
    except Invalid as error:
        return _error(branch, error)


@api_view(["DELETE"])
def upcoming_product(request, product_id):
    if not _allowed(request, "edit"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return _error(branch, Invalid("شعبه نامعتبر است."))
    with transaction.atomic():
        StoreLayout.objects.select_for_update().filter(branch=branch).first()
        StoreUpcomingProduct.objects.filter(branch=branch, product_id=product_id).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["GET"])
def products(request):
    """Popup search: active local products by title or number (Persian or Latin digits), newest first; with no query,
    the 200 most recently sold products. Supports optional `stock_flag` (e.g. 'charge') and `status` filters."""
    if not _allowed(request, "edit"):
        return DENIED
    q = request.query_params.get("q")
    stock_flag = (request.query_params.get("stock_flag") or "").strip()
    status_filter = (request.query_params.get("status") or "").strip()
    rows = Product.objects.exclude(status__in=HIDDEN_STATUSES).filter(search_filter(q))
    if stock_flag:
        flagged = list(
            ProductMetrics.objects.filter(stock_flag=stock_flag)
            .order_by("-speed_28", "-product_id")
            .values_list("product_id", flat=True)[:200]
        )
        rows = rows.filter(id__in=flagged)
    if status_filter:
        by_status = ProductMetrics.objects.filter(status=status_filter).values_list("product_id", flat=True)
        rows = rows.filter(id__in=by_status)
    if q or stock_flag or status_filter:
        ordered = rows.order_by("-id")
    else:
        recent = ProductMetrics.objects.filter(last_sale_date__isnull=False).order_by("-last_sale_date").values_list("product_id", flat=True)
        ordered = rows.filter(id__in=recent[:200]).order_by("-id")
    page = Paginator(ordered.values_list("id", flat=True), 20).get_page(request.query_params.get("page") or 1)
    cards = product_cards([(pid, None) for pid in page.object_list])
    return Response({
        "results": [cards[(pid, None)] for pid in page.object_list if (pid, None) in cards],
        "page": page.number,
        "pages": page.paginator.num_pages,
        "count": page.paginator.count,
    })


@api_view(["GET"])
def product_variants(request, product_id):
    if not _allowed(request, "edit"):
        return DENIED
    product = Product.objects.exclude(status__in=HIDDEN_STATUSES).filter(id=product_id).first()
    if product is None:
        return Response({"detail": "این کالا پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
    query = str(request.query_params.get("q") or "").strip()
    rows = Variant.objects.filter(product_id=product_id, deleted_at__isnull=True).select_related("color").order_by("name", "size", "id")
    if query:
        from django.db.models import Q
        latin = latin_digits(query)
        rows = rows.filter(Q(name__icontains=query) | Q(title__icontains=query) | Q(size__icontains=query) | Q(size__icontains=latin) | Q(color_name__icontains=query) | Q(sku__icontains=query) | Q(sku__icontains=latin) | Q(barcode__icontains=query) | Q(barcode__icontains=latin))
    results = [
        {
            "id": row.id,
            "label": " · ".join(part for part in [row.title or row.name, row.color_name or (row.color.name if row.color_id else ""), row.size, row.sku] if part) or f"تنوع {row.source_id}",
            "size": row.size,
            "color": row.color_name or (row.color.name if row.color_id else ""),
        }
        for row in rows[:200]
    ]
    return Response({"results": results})


@api_view(["GET"])
def commission(request):
    """«فروشگاه ← پورسانت»: hourly branch sales per product, lines, staff and selected categories."""
    if not store_commission_access(request.user):
        return DENIED
    payload = commission_report(request.query_params)
    if payload is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    return Response(payload)


def _collection_endpoint(request, list_fn, save_fn):
    if request.method == "GET":
        if not store_commission_access(request.user):
            return DENIED
        return Response({"results": list_fn()})
    if not store_commission_manage_access(request.user):
        return DENIED
    try:
        saved = save_fn(None, request.data, request.user)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(saved, status=status.HTTP_201_CREATED)


def _detail_endpoint(request, pk, save_fn, delete_fn, not_found_message):
    if not store_commission_manage_access(request.user):
        return DENIED
    if request.method == "DELETE":
        if not delete_fn(pk, request.user):
            return Response({"detail": not_found_message}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)
    try:
        saved = save_fn(pk, request.data, request.user)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    if saved is None:
        return Response({"detail": not_found_message}, status=status.HTTP_404_NOT_FOUND)
    return Response(saved)


@api_view(["GET", "POST"])
def commission_lines(request):
    return _collection_endpoint(request, list_commission_lines, save_commission_line)


@api_view(["PUT", "DELETE"])
def commission_line_detail(request, line_id):
    return _detail_endpoint(request, line_id, save_commission_line, delete_commission_line, "این لاین پیدا نشد.")


@api_view(["GET", "POST"])
def commission_staff(request):
    return _collection_endpoint(request, list_commission_staff, save_commission_staff)


@api_view(["PUT", "DELETE"])
def commission_staff_detail(request, staff_id):
    return _detail_endpoint(request, staff_id, save_commission_staff, delete_commission_staff, "این کارمند پیدا نشد.")


@api_view(["GET"])
def history(request):
    if not _allowed(request, "view"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    date_from = date_to = None
    raw_date = request.query_params.get("date")
    if raw_date:
        parsed = parse_date(str(raw_date).strip())
        if parsed is None:
            return Response({"detail": "تاریخ نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        date_from = datetime.combine(parsed, time.min, tzinfo=TEHRAN)
        date_to = datetime.combine(parsed + timedelta(days=1), time.min, tzinfo=TEHRAN)
    return Response({"branch": branch, "results": layout_history(branch, date_from=date_from, date_to=date_to)})


@api_view(["PUT"])
def layout_historical(request):
    if not _allowed(request, "edit"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    at_dt = _parse_at(request.data.get("at"), default_end_of_day=False)
    if not at_dt:
        return Response({"detail": "تاریخ و ساعت معتبر وارد کنید."}, status=status.HTTP_400_BAD_REQUEST)
    slots = request.data.get("slots")
    if not isinstance(slots, list):
        return Response({"detail": "لیست جایگاه‌ها نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    all_pids, all_variant_items = [], []
    for item in slots:
        if not isinstance(item, dict) or (not isinstance(item.get("product_ids"), list) and not isinstance(item.get("items"), list)):
            return Response({"detail": "ساختار جایگاه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if isinstance(item.get("items"), list):
            if any(not isinstance(entry, dict) or not _is_int(entry.get("product_id")) or (entry.get("variant_id") is not None and not _is_int(entry.get("variant_id"))) for entry in item["items"]):
                return Response({"detail": "شناسه کالا یا تنوع نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            all_pids.extend(entry["product_id"] for entry in item["items"])
            all_variant_items.extend(entry for entry in item["items"] if entry.get("variant_id") is not None)
        else:
            if any(not _is_int(pid) for pid in item["product_ids"]):
                return Response({"detail": "شناسه کالا نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            all_pids.extend(item["product_ids"])
    if err := _missing_products(list(dict.fromkeys(all_pids))):
        return err
    if not _variant_items_match(all_variant_items):
        return Response({"detail": "تنوع انتخاب‌شده برای این کالا معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
    raw_inc = request.data.get("include_layout", True)
    include_layout = raw_inc if isinstance(raw_inc, bool) else str(raw_inc).strip().lower() not in {"0", "false", "no"}
    try:
        result = save_historical_slots(branch, at_dt, slots, request.user, include_layout=include_layout)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(result)


@api_view(["GET", "PUT"])
def commission_shifts(request):
    if request.method == "GET":
        if not store_commission_access(request.user):
            return DENIED
        branch = _branch(request)
        if branch is None:
            return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        return Response(list_shifts(branch, request.query_params.get("date")))
    if not store_commission_manage_access(request.user):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        saved = save_shifts(branch, request.data.get("date"), request.data.get("shifts"), request.user)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(saved)


@api_view(["POST"])
def commission_shifts_preview(request):
    if not store_commission_manage_access(request.user):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        preview = preview_shifts(
            branch,
            request.data.get("date"),
            request.data.get("shifts"),
            staff_id=request.data.get("staff_id"),
        )
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(preview)


@api_view(["GET", "PUT"])
def commission_shifts_range(request):
    if request.method == "GET":
        if not store_commission_access(request.user):
            return DENIED
        branch = _branch(request)
        if branch is None:
            return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            payload = list_staff_shifts_range(
                branch,
                request.query_params.get("staff_id"),
                request.query_params.get("from"),
                request.query_params.get("to"),
            )
        except Invalid as error:
            return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(payload)

    if not store_commission_manage_access(request.user):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        saved = save_staff_shifts_range(
            branch,
            request.data.get("staff_id"),
            request.data.get("from"),
            request.data.get("to"),
            request.data.get("days"),
            request.user,
        )
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(saved)


@api_view(["GET", "PUT"])
def commission_rates(request):
    if request.method == "GET":
        if not store_commission_access(request.user):
            return DENIED
        return Response(list_rates())
    if not store_commission_manage_access(request.user):
        return DENIED
    try:
        saved = save_rates(
            request.data.get("rates"),
            request.user,
            request.data.get("cashier_rates"),
            request.data.get("staff_targets"),
        )
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(saved)


@api_view(["GET"])
def commission_rack_report(request):
    if not store_commission_access(request.user):
        return DENIED
    report = rack_commission_report(request.query_params)
    if report is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    return Response(report)


@api_view(["GET"])
def commission_cashier_report(request):
    if not store_commission_access(request.user):
        return DENIED
    report = cashier_commission_report(request.query_params)
    if report is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    return Response(report)


@api_view(["GET"])
def commission_cashiers(request):
    """Elinor cashiers (with their invoice counts), optionally only those of one branch, to link to a staff member."""
    if not store_commission_access(request.user):
        return DENIED
    from apps.sales.invoices import ALL_BRANCHES, cashier_options

    from .commission import store_lines

    raw = str(request.query_params.get("branch") or "").strip().upper()
    branch = raw if raw in store_lines() else ALL_BRANCHES
    return Response({"branch": branch, "results": cashier_options(branch)})


@api_view(["PUT"])
def commission_override(request, pos_item_id):
    if not store_commission_manage_access(request.user):
        return DENIED
    try:
        saved = save_item_override(pos_item_id, request.data, request.user)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    if saved is None:
        return Response({"detail": "این ردیف فروش پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
    return Response(saved)


@api_view(["GET", "PUT"])
def commission_rack_lines(request):
    if request.method == "GET":
        if not store_commission_access(request.user):
            return DENIED
        branch = _branch(request)
        if branch is None:
            return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        return Response(list_rack_lines(branch))
    if not store_commission_manage_access(request.user):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        saved = save_rack_lines(branch, request.data.get("assignments"), request.user)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(saved)


@api_view(["PATCH"])
def rack_meta(request, rack_id):
    if not _allowed(request, "edit"):
        return DENIED
    rack = Rack.objects.filter(id=rack_id, deleted_at__isnull=True).first()
    if rack is None:
        return Response({"detail": "این رگال پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
    data = request.data or {}
    if "code" in data:
        code = str(data.get("code") or "").strip()[:32]
        if not code:
            return Response({"detail": "عنوان/کد رگال نمی‌تواند خالی باشد."}, status=status.HTTP_400_BAD_REQUEST)
        if Rack.objects.filter(layout=rack.layout, deleted_at__isnull=True, code=code).exclude(id=rack.id).exists():
            return Response({"detail": f"کد رگال «{code}» تکراری است."}, status=status.HTTP_400_BAD_REQUEST)
        rack.code = code
    if "commission_line_id" in data:
        lid = data.get("commission_line_id")
        if lid in (None, ""):
            rack.commission_line = None
        else:
            if not _is_int(lid):
                return Response({"detail": "دسته‌بندی رگال نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            line = StoreCommissionLine.objects.filter(id=lid, deleted_at__isnull=True).first()
            if line is None:
                return Response({"detail": "دسته‌بندی رگال پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
            rack.commission_line = line
    rack.save(update_fields=["code", "commission_line", "updated_at"])
    line = rack.commission_line if rack.commission_line_id and rack.commission_line and rack.commission_line.deleted_at is None else None
    return Response({
        "id": rack.id,
        "code": rack.code,
        "commission_line_id": line.id if line else None,
        "commission_line_name": line.name if line else None,
    })
