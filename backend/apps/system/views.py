import logging
from datetime import timedelta
from threading import Thread

from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.contrib.auth import get_user_model
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.models import User
from apps.accounts.permissions import IsSuperAdmin, is_super_admin
from apps.system.models import BrandingConfig
from apps.core.coverage import coverage_payload
from apps.customers.models import Customer
from apps.customers.operators import exclude_operator_accounts
from apps.integrations.elinor.client import current_elinor_credentials
from apps.integrations.elinor.level_export import (
    LEVELS_CURSOR_KEY,
    clear_stale_levels_runs,
    get_levels_checkpoint,
    levels_export_configured,
    levels_export_interval_days,
    levels_mapping_metadata,
    run_customer_levels_export,
    save_levels_mapping,
)
from apps.integrations.elinor.models import ElinorApiConfig, SyncCursor, SyncRun
from apps.integrations.elinor.sync import POS_BRANCH_STORE_IDS, clear_stuck_sync_runs, pos_range_activity, pos_week_activity
from apps.products.models import Product, Variant
from apps.sales.models import Order, OrderItem, PosSale

logger = logging.getLogger(__name__)
POS_RANGE_MAX_DAYS = 60


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def status_view(request):
    sync_qs = SyncRun.objects.exclude(kind=SyncRun.KIND_LEVELS)
    latest = sync_qs.order_by("-started_at").first()
    success = sync_qs.filter(status=SyncRun.STATUS_SUCCESS).order_by("-finished_at").first()
    running = sync_qs.filter(status=SyncRun.STATUS_RUNNING).exists()
    counts = {
        "orders": Order.objects.count(),
        "customers": Customer.objects.count(),
        "purchasing_customers": exclude_operator_accounts(Customer.objects.purchasing()).count(),
        "items": OrderItem.objects.count(),
        "pos_sales": PosSale.objects.count(),
        "products": Product.objects.count(),
        "variants": Variant.objects.count(),
    }
    base_url, username, password = current_elinor_credentials()
    configured = bool(username and password)
    api_status = {"configured": configured}
    if is_super_admin(request.user):
        api_status.update(
            {
                "base_url": base_url,
                "username": username,
                "password_set": bool(password),
            }
        )
    return Response(
        {
            "api": api_status,
            "sync": {
                "running": running,
                "last_status": latest.status if latest else None,
                "last_started_at": latest.started_at if latest else None,
                "last_finished_at": latest.finished_at if latest else None,
                "last_success_at": success.finished_at if success else None,
                "window_start": (success or latest).window_start if (success or latest) else None,
                "window_end": (success or latest).window_end if (success or latest) else None,
                "error": _public_sync_error(latest.error_message if latest else ""),
                "job": _sync_job(latest),
                "week": pos_week_activity(),
            },
            "counts": counts,
            "data_coverage": coverage_payload(),
            "levels_export": _levels_export_status(),
            "backup": {
                "available": False,
                "note": "پشتیبان‌گیری PostgreSQL در این نسخه فقط به‌صورت زیرساخت آماده شده است.",
            },
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def sync_coverage(request):
    start = parse_date(str(request.GET.get("from") or "").strip())
    end = parse_date(str(request.GET.get("to") or "").strip())
    if not start or not end or start > end:
        return Response({"detail": "بازه تاریخ نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    if (end - start).days > POS_RANGE_MAX_DAYS:
        return Response({"detail": "بازه گزارش حداکثر ۶۰ روز است."}, status=status.HTTP_400_BAD_REQUEST)
    return Response(pos_range_activity(start, end))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def trigger_sync(request):
    clear_stuck_sync_runs(minutes=3)
    if SyncRun.objects.filter(status=SyncRun.STATUS_RUNNING).exists():
        return Response(
            {"detail": "یک همگام‌سازی هنوز در حال اجرا است. وضعیت همان کارت را ببینید."},
            status=status.HTTP_409_CONFLICT,
        )
    from_raw = str(request.data.get("from") or "").strip()
    to_raw = str(request.data.get("to") or "").strip()
    branches = request.data.get("branches") or []
    if not isinstance(branches, list):
        return Response({"detail": "شعبه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    allowed = set(POS_BRANCH_STORE_IDS) | {"online"}
    branches = [str(branch) for branch in branches if str(branch) in allowed]
    if bool(from_raw) ^ bool(to_raw):
        return Response({"detail": "هر دو تاریخ شروع و پایان لازم است."}, status=status.HTTP_400_BAD_REQUEST)
    if from_raw and to_raw:
        start = parse_date(from_raw)
        end = parse_date(to_raw)
        if not start or not end or start > end:
            return Response({"detail": "بازه تاریخ نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if (end - start).days > POS_RANGE_MAX_DAYS:
            return Response({"detail": "بازه حداکثر ۶۰ روز است."}, status=status.HTTP_400_BAD_REQUEST)
        force = bool(request.data.get("force"))
        thread = Thread(target=_run_pos_range, args=(start, end, branches, force), daemon=True)
        thread.start()
        if force:
            message = "دریافت دوباره این بازه آغاز شد."
        else:
            message = "همگام‌سازی این بازه آغاز شد. روزهای تأییدشدهٔ قبل از دیروز دوباره از API خوانده نمی‌شوند."
        return Response({"ok": True, "message": message})
    thread = Thread(target=_run_recent_sync, daemon=True)
    thread.start()
    return Response({"ok": True, "message": "همگام‌سازی آنلاین و فروشگاه آغاز شد."})


def _levels_export_status():
    latest = SyncRun.objects.filter(kind=SyncRun.KIND_LEVELS).order_by("-started_at").first()
    running = SyncRun.objects.filter(kind=SyncRun.KIND_LEVELS, status=SyncRun.STATUS_RUNNING).exists()
    cursor = SyncCursor.objects.filter(key=LEVELS_CURSOR_KEY).first()
    cval = (cursor.value or {}) if cursor else {}
    report = (latest.report or {}) if latest else {}
    interval_days = levels_export_interval_days()
    last_success_at = cval.get("last_success_at") or (
        latest.finished_at.isoformat() if latest and latest.status == SyncRun.STATUS_SUCCESS and latest.finished_at else None
    )
    next_due_at = cval.get("next_due_at")
    if not next_due_at and last_success_at:
        parsed = parse_datetime(str(last_success_at))
        if parsed is not None:
            next_due_at = (parsed + timedelta(days=interval_days)).isoformat()
    return {
        "configured": levels_export_configured(),
        "running": running,
        "interval_days": interval_days,
        "last_status": latest.status if latest else None,
        "last_started_at": latest.started_at if latest else None,
        "last_finished_at": latest.finished_at if latest else None,
        "last_success_at": last_success_at,
        "next_due_at": next_due_at,
        "mapped_count": report.get("mapped_count", cval.get("mapped_count", 0)),
        "updated_count": report.get("updated_count", cval.get("updated_count", 0)),
        "errors_count": report.get("errors_count", cval.get("errors_count", 0)),
        "batches": report.get("batches", 0),
        "total_batches": report.get("total_batches", 0),
        "has_checkpoint": bool(get_levels_checkpoint()),
        "error": latest.error_message if latest and latest.status == SyncRun.STATUS_FAILED else "",
        **levels_mapping_metadata(),
    }


def _run_levels_export_bg():
    close_old_connections()
    try:
        run_customer_levels_export(force=True)
    except Exception:
        logger.exception("Panel customer levels export failed")
    finally:
        close_old_connections()


@api_view(["POST"])
@permission_classes([IsSuperAdmin])
def trigger_levels_export(request):
    if not levels_export_configured():
        return Response(
            {"detail": "آدرس یا توکن API ارسال سطح مشتریان در تنظیمات سرور (.env) تعریف نشده است."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    clear_stale_levels_runs(minutes=3)
    if SyncRun.objects.filter(kind=SyncRun.KIND_LEVELS, status=SyncRun.STATUS_RUNNING).exists():
        return Response(
            {"detail": "ارسال سطح مشتریان هم‌اکنون در حال اجرا است."},
            status=status.HTTP_409_CONFLICT,
        )
    Thread(target=_run_levels_export_bg, daemon=True).start()
    return Response({"ok": True, "message": "ارسال سطح مشتریان به سایت الینور آغاز شد."})


@api_view(["PUT"])
@permission_classes([IsSuperAdmin])
def levels_export_mapping(request):
    try:
        mapping = save_levels_mapping(request.data)
    except ValueError as error:
        return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
    return Response({"ok": True, "mapping": mapping})


@api_view(["PUT"])
@permission_classes([IsSuperAdmin])
def api_config(request):
    base_url = (request.data.get("base_url") or "").strip().rstrip("/")
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    if base_url and not base_url.startswith("https://"):
        return Response({"detail": "آدرس API باید با https:// شروع شود."}, status=status.HTTP_400_BAD_REQUEST)
    if not username:
        return Response({"detail": "نام کاربری API لازم است."}, status=status.HTTP_400_BAD_REQUEST)

    config, _created = ElinorApiConfig.objects.get_or_create(pk=1)
    if not password and not config.password and not settings.ELINOR_API_PASSWORD:
        return Response({"detail": "رمز API لازم است."}, status=status.HTTP_400_BAD_REQUEST)

    config.base_url = base_url or settings.ELINOR_API_BASE_URL.rstrip("/")
    config.username = username
    if password:
        config.password = password
    elif not config.password:
        config.password = settings.ELINOR_API_PASSWORD
    config.save()
    return Response({"ok": True, "username": config.username, "base_url": config.base_url, "password_set": True})


MAX_LOGO_DATA_URL_LEN = 350_000
BRANDING_CURSOR_KEY = "ui_branding"


def _default_branding_dict():
    return BrandingConfig().as_dict()


def _read_branding_dict():
    try:
        config = BrandingConfig.objects.filter(pk=1).first()
        if config:
            return config.as_dict()
    except Exception:
        pass
    cursor = SyncCursor.objects.filter(key=BRANDING_CURSOR_KEY).first()
    if cursor and isinstance(cursor.value, dict) and cursor.value:
        return {**_default_branding_dict(), **cursor.value}
    return _default_branding_dict()


@api_view(["GET", "PUT"])
@permission_classes([AllowAny])
def branding_config(request):
    """Public GET for login/header branding; SuperAdmin PUT to update."""
    if request.method == "GET":
        return Response(_read_branding_dict())

    if not request.user.is_authenticated or not is_super_admin(request.user):
        return Response({"detail": "فقط سوپر ادمین می‌تواند تنظیمات برندینگ را تغییر دهد."}, status=status.HTTP_403_FORBIDDEN)

    logo_data_url = str(request.data.get("logo_data_url") or "").strip()
    if logo_data_url:
        if not logo_data_url.startswith("data:image/"):
            return Response({"detail": "فرمت تصویر لوگو نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if len(logo_data_url) > MAX_LOGO_DATA_URL_LEN:
            return Response({"detail": "حجم تصویر لوگو زیاد است (حداکثر ۲۵۰ کیلوبایت)."}, status=status.HTTP_400_BAD_REQUEST)

    payload = {
        "brand_eyebrow": str(request.data.get("brand_eyebrow") or "").strip()[:80] or BrandingConfig.DEFAULT_EYEBROW,
        "header_title": str(request.data.get("header_title") or "").strip()[:80] or BrandingConfig.DEFAULT_HEADER_TITLE,
        "login_title": str(request.data.get("login_title") or "").strip()[:120] or BrandingConfig.DEFAULT_LOGIN_TITLE,
        "login_subtitle": str(request.data.get("login_subtitle") or "").strip()[:255] or BrandingConfig.DEFAULT_LOGIN_SUBTITLE,
        "logo_text": str(request.data.get("logo_text") or "").strip()[:4] or BrandingConfig.DEFAULT_LOGO_TEXT,
        "logo_data_url": logo_data_url,
    }
    try:
        config, _created = BrandingConfig.objects.get_or_create(pk=1)
        for k, v in payload.items():
            setattr(config, k, v)
        config.save()
        return Response(config.as_dict())
    except Exception:
        SyncCursor.objects.update_or_create(key=BRANDING_CURSOR_KEY, defaults={"value": payload})
        return Response(payload)


ASSIGNABLE_ROLES = (
    User.ROLE_ADMIN,
    User.ROLE_MANAGER,
    User.ROLE_SALES_AGENT,
    User.ROLE_SALES_STAFF,
    User.ROLE_STORE_STAFF,
    User.ROLE_CONTENT,
)


@api_view(["GET", "POST"])
@permission_classes([IsSuperAdmin])
def admins(request):
    UserModel = get_user_model()
    if request.method == "GET":
        rows = UserModel.objects.order_by("username")
        return Response(
            {
                "results": [
                    {"id": user.id, "username": user.username, "role": user.role, "is_active": user.is_active}
                    for user in rows
                ]
            }
        )

    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    if len(username) < 3:
        return Response({"detail": "نام کاربری حداقل ۳ حرف باشد."}, status=status.HTTP_400_BAD_REQUEST)
    if len(password) < 8:
        return Response({"detail": "رمز عبور حداقل ۸ حرف باشد."}, status=status.HTTP_400_BAD_REQUEST)
    if UserModel.objects.filter(username=username).exists():
        return Response({"detail": "این نام کاربری قبلاً ساخته شده است."}, status=status.HTTP_409_CONFLICT)

    role = request.data.get("role") or User.ROLE_ADMIN
    if role not in ASSIGNABLE_ROLES:
        return Response({"detail": "نقش نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
    user = UserModel.objects.create_user(
        username=username,
        password=password,
        role=role,
        is_staff=False,
        is_superuser=False,
    )
    return Response(
        {"id": user.id, "username": user.username, "role": user.role, "is_active": user.is_active},
        status=status.HTTP_201_CREATED,
    )


@api_view(["PATCH"])
@permission_classes([IsSuperAdmin])
def admin_detail(request, user_id: int):
    """Update an existing panel user's role or password (super admin only)."""
    UserModel = get_user_model()
    target = UserModel.objects.filter(id=user_id).first()
    if target is None:
        return Response({"detail": "کاربر پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)

    update_fields: list[str] = []
    if "role" in request.data:
        role = request.data.get("role")
        allowed = ASSIGNABLE_ROLES + (User.ROLE_SUPER_ADMIN,)
        if role not in allowed:
            return Response({"detail": "نقش نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
        if target.id == request.user.id and role != User.ROLE_SUPER_ADMIN:
            return Response({"detail": "امکان تغییر نقش حساب فعلی وجود ندارد."}, status=status.HTTP_400_BAD_REQUEST)
        target.role = role
        update_fields.append("role")

    password = request.data.get("password")
    if password is not None and password != "":
        if len(password) < 8:
            return Response({"detail": "رمز عبور حداقل ۸ حرف باشد."}, status=status.HTTP_400_BAD_REQUEST)
        target.set_password(password)
        update_fields.append("password")

    if update_fields:
        target.save(update_fields=update_fields)
    return Response({"id": target.id, "username": target.username, "role": target.role, "is_active": target.is_active})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def stop_sync(request):
    now = timezone.now()
    stopped = 0
    for run in SyncRun.objects.filter(status=SyncRun.STATUS_RUNNING):
        report = dict(run.report or {})
        report["cancel"] = True
        run.report = report
        run.status = SyncRun.STATUS_FAILED
        run.finished_at = now
        run.error_message = "Stopped by user."
        run.save(update_fields=["report", "status", "finished_at", "error_message"])
        stopped += 1
    return Response({"ok": True, "stopped": stopped, "message": "همگام‌سازی متوقف شد."})


def _run_recent_sync():
    from apps.integrations.elinor.sync import SyncService
    from apps.integrations.elinor.models import SyncRun as Run

    close_old_connections()
    try:
        SyncService(Run.KIND_HOURLY).execute_hourly()
    except Exception:
        logger.exception("Panel hourly sync failed")
    finally:
        close_old_connections()


def _run_pos_range(start, end, branches, force=False):
    from apps.integrations.elinor.sync import SyncService
    from apps.integrations.elinor.models import SyncRun as Run

    close_old_connections()
    try:
        SyncService(Run.KIND_POS).execute_pos(start_date=start, end_date=end, branches=branches, force=force)
    except Exception:
        logger.exception("Panel POS range sync failed")
    finally:
        close_old_connections()


def _public_sync_error(error):
    if not error:
        return ""
    if "rate limits" in error:
        return "محدودیت درخواست API پر شد. همان بازه را دوباره بزنید تا از همان روز ادامه دهد."
    if error == "Cleared stuck sync run.":
        return "اجرای قبلی بدون پیشرفت مانده بود و بسته شد."
    if error == "Stopped by user.":
        return "همگام‌سازی را متوقف کردید. می‌توانید بازه را دوباره شروع کنید."
    return error


def _sync_job(run):
    if not run:
        return None
    report = run.report or {}
    heartbeat = parse_datetime(report.get("heartbeat") or "")
    beat = heartbeat or run.started_at
    stalled = run.status == SyncRun.STATUS_RUNNING and beat < timezone.now() - timedelta(minutes=3)
    labels = {
        SyncRun.STATUS_RUNNING: "در حال اجرا",
        SyncRun.STATUS_PAUSED: "متوقف شد",
        SyncRun.STATUS_FAILED: "ناموفق",
        SyncRun.STATUS_SUCCESS: "انجام شد",
    }
    return {
        "kind": run.kind,
        "kind_label": "فروشگاه" if run.kind == SyncRun.KIND_POS else "همگام‌سازی جاری",
        "status": run.status,
        "status_label": "بدون پیشرفت" if stalled else labels.get(run.status, run.status),
        "stalled": stalled,
        "error": _public_sync_error(run.error_message),
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "window_start": run.window_start,
        "window_end": run.window_end,
        "requests_made": run.requests_made,
        "current_day": report.get("current_day"),
        "pos_sales_upserted": report.get("pos_sales_upserted", 0),
        "failures": report.get("failures", 0),
        "branches": report.get("branches") or [],
        "days_skipped": report.get("days_skipped") if "days_skipped" in report else None,
        "days_fetched": report.get("days_fetched") if "days_fetched" in report else None,
    }
