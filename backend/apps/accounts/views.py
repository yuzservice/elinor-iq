from django.contrib.auth import authenticate, get_user_model, login, logout
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def csrf(request):
    return Response({"ok": True})


@api_view(["POST"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def login_view(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    if not username or not password:
        return Response(
            {"detail": "ورود نامعتبر است."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    User = get_user_model()
    canonical = (
        User.objects.filter(username=username).values_list("username", flat=True).first()
        or User.objects.filter(username__iexact=username).order_by("id").values_list("username", flat=True).first()
        or username
    )
    user = authenticate(request, username=canonical, password=password)
    if user is None or not user.is_active:
        return Response(
            {"detail": "نام کاربری یا رمز عبور نادرست است."},
            status=status.HTTP_401_UNAUTHORIZED,
        )
    login(request, user)
    return Response(_user_payload(user))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_view(request):
    logout(request)
    return Response({"ok": True})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me(request):
    return Response(_user_payload(request.user))


def _user_payload(user):
    from apps.calls.permissions import is_call_manager
    from apps.pulse.permissions import has_pulse_access
    from apps.sales.semantics import visible_sales_lines

    from .permissions import is_super_admin, store_commission_access, store_commission_manage_access, store_map_access

    return {
        "id": user.id,
        "username": user.username,
        "role": user.role,
        "can_manage_platform": is_super_admin(user),
        "can_manage_calls": is_call_manager(user),
        "features": {"pulse": has_pulse_access(user)},
        # Store map: "design" (super admin), "edit" (products on racks), "view" (read-only) or null (no menu).
        "store_map": store_map_access(user),
        "store_commission": store_commission_access(user),
        "store_commission_manage": store_commission_manage_access(user),
        # Sales lines shown in every report (settings.HIDDEN_SALES_LINES); the frontend builds branch lists from it.
        "visible_sales_lines": list(visible_sales_lines()),
    }
