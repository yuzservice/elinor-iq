"""`/api/store-map/`: every endpoint checks the role here; `accounts/middleware.py` also limits store_staff to GET layout."""

from django.core.paginator import Paginator
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.accounts.permissions import store_commission_access, store_commission_manage_access, store_map_access
from apps.products.models import Product, ProductMetrics
from apps.sales.models import SalesLine
from apps.sales.semantics import visible_sales_lines

from .codes import HIDDEN_STATUSES, search_filter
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
from .layout import layout_payload, product_cards, rack_slots, save_layout, set_slot_products
from .models import Rack, StoreLayout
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


@api_view(["GET", "PUT"])
def layout(request):
    if not _allowed(request, "design" if request.method == "PUT" else "view"):
        return DENIED
    branch = _branch(request)
    if branch is None:
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    if request.method == "GET":
        found = StoreLayout.objects.select_related("updated_by").filter(branch=branch).first()
        return Response({"branch": branch, "access": store_map_access(request.user), "layout": layout_payload(found)})
    try:
        saved, created = save_layout(branch, request.data, request.user)
    except (Conflict, Blocked, Invalid) as error:
        return _error(branch, error)
    return Response({"version": saved.version, "updated_at": saved.updated_at, "created": created})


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


@api_view(["PATCH"])
def slot_product(request, slot_id):
    if not _allowed(request, "edit"):
        return DENIED
    data = request.data
    action = data.get("action")
    kwargs = {}
    if "product_ids" in data:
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
        if not _is_int(product_id):
            return Response({"detail": "کالا نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if action == "add":
            if err := _missing_products([product_id]):
                return err
        kwargs.update(action=action, product_id=product_id)
    else:
        product_id = data.get("product_id")
        if product_id is not None:
            if not _is_int(product_id):
                return Response({"detail": "کالا نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            if err := _missing_products([product_id]):
                return err
        kwargs["product_id"] = product_id

    try:
        payload = set_slot_products(slot_id, request.user, **kwargs)
    except Invalid as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    if payload is None:
        return Response({"detail": "این جایگاه دیگر روی نقشه نیست؛ صفحه را دوباره بارگیری کنید."}, status=status.HTTP_404_NOT_FOUND)
    return Response(payload)


@api_view(["GET"])
def products(request):
    """Popup search: active local products by title or number (Persian or Latin digits), newest first; with no query,
    the 200 most recently sold products."""
    if not _allowed(request, "edit"):
        return DENIED
    rows = Product.objects.exclude(status__in=HIDDEN_STATUSES).filter(search_filter(request.query_params.get("q")))
    recent = ProductMetrics.objects.filter(last_sale_date__isnull=False).order_by("-last_sale_date").values_list("product_id", flat=True)
    ordered = rows.order_by("-id") if request.query_params.get("q") else rows.filter(id__in=recent[:200]).order_by("-id")
    page = Paginator(ordered.values_list("id", flat=True), 20).get_page(request.query_params.get("page") or 1)
    cards = product_cards(list(page.object_list))
    return Response({
        "results": [cards[pid] for pid in page.object_list if pid in cards],
        "page": page.number,
        "pages": page.paginator.num_pages,
        "count": page.paginator.count,
    })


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
