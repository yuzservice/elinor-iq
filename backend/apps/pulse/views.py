"""Elinor Pulse API. Read-only except the task tick. Explicit fields only: never source_payload or purchase_price."""

import os
from datetime import date, timedelta

from django.conf import settings
from django.db.models import Count, Min
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from . import analytics, insights as pulse_insights, rules
from .analytics import group_of, kind_of, local
from .models import IgAccount, IgDailyBrief, IgDailyTask, IgMediaAsset, IgPost, IgPostProduct, IgPostSnapshot, IgSyncRun
from .permissions import PulseAccess
from .shares import shares
from .sync import JOB_SYNC, last_success

PER_PAGE = 30
POST_SORTS = {
    "new": lambda p, s, sp=0, tot=0: -p.published_at.timestamp(),
    "score": lambda p, s, sp=0, tot=0: -(s or 0),
    "saves": lambda p, s, sp=0, tot=0: -(p.saves or 0),
    "shares": lambda p, s, sp=0, tot=0: -(p.shares or 0),
    "since_post": lambda p, s, sp=0, tot=0: -sp,
    "total_sales": lambda p, s, sp=0, tot=0: -tot,
}


def _media_url(asset_id, small=False):
    """Lists use the 600 px copy (`sm/`, falls back to the original server-side); the post sheet uses the original."""
    if not asset_id:
        return None
    return f"/api/pulse/media/{asset_id}/sm/" if small else f"/api/pulse/media/{asset_id}/"


def _post_card(data, post, thumb, codes=None, products=None, segment=None):
    score = data.score(post)
    moment = local(post.published_at)
    card = {
        "id": post.pk,
        "url": post.url,
        "caption": post.caption,
        "kind": kind_of(post),
        "group": group_of(post),
        "published_at": post.published_at,
        "local_date": moment.date().isoformat(),
        "hour": moment.hour,
        "minute": moment.minute,
        "weekday": analytics.weekday_index(moment.date()),
        "views": post.views,
        "reach": post.reach,
        "saves": post.saves,
        "shares": post.shares,
        "er": post.er,
        "skip_rate": post.skip_rate,
        "duration_s": post.duration_s,
        "score": score,
        "band": analytics.band(score),
        "fresh": data.fresh(post),
        "brand": post.is_brand_content,
        "codes": codes if codes is not None else [],
        "thumb": _media_url(thumb, small=True),
    }
    if products is not None:
        card["products"] = products
    if segment is not None:
        card["segment"] = segment
    return card


def _codes_by_post(posts):
    codes = {}
    for post_id, code in IgPostProduct.objects.filter(post__in=posts).order_by("position").values_list("post_id", "raw_code"):
        codes.setdefault(post_id, []).append(code)
    return codes


def _build_post_products(post, codes, info, sales_map):
    weights = shares(len(codes))
    per_code_sales = sales_map.get(post.pk, {})
    items = []
    for pos, code in enumerate(codes):
        det = info.get(code) or {}
        s = per_code_sales.get(code) or {}
        items.append({
            "position": pos,
            "code": code,
            "title": det.get("title"),
            "price": det.get("price"),
            "status": det.get("status"),
            "matched": code in info,
            "weighted_views": round((post.views or 0) * weights[pos]),
            "thumb": _media_url(det.get("thumb"), small=True),
            "since_post_units": s.get("since_post_units", 0),
            "since_post_revenue": s.get("since_post_revenue", 0),
            "since_post_online_units": s.get("since_post_online_units", 0),
            "since_post_online_revenue": s.get("since_post_online_revenue", 0),
            "total_units": s.get("total_units", 0),
            "total_revenue": s.get("total_revenue", 0),
            "total_online_units": s.get("total_online_units", 0),
            "total_online_revenue": s.get("total_online_revenue", 0),
            "total_branch_units": s.get("total_branch_units", 0),
            "total_branch_revenue": s.get("total_branch_revenue", 0),
        })
    return items


def _cards(data, posts, enrich=False):
    thumbs = analytics.thumbs_for(posts)
    codes_by_post = _codes_by_post(posts)
    if not enrich:
        return [_post_card(data, post, thumbs.get(post.pk), codes_by_post.get(post.pk, [])) for post in posts]
    all_codes = {c for codes in codes_by_post.values() for c in codes}
    info = analytics.product_info(all_codes) if all_codes else {}
    sales_map = analytics.post_product_sales_map(posts, codes_by_post, info)
    median_saves = analytics.page_medians(data)["saves"]
    post_sales_totals = [sum(s.get("since_post_units", 0) for s in sales_map.get(p.pk, {}).values()) for p in posts]
    sales_threshold = max(3, int(analytics._median(post_sales_totals) or 5))
    cards = []
    for post in posts:
        codes = codes_by_post.get(post.pk, [])
        prods = _build_post_products(post, codes, info, sales_map)
        sp_sum = sum(x["since_post_units"] for x in prods)
        seg = analytics.classify_segment(data.score(post), post.saves, median_saves, sp_sum, sales_threshold)
        cards.append(_post_card(data, post, thumbs.get(post.pk), codes, products=prods, segment=seg))
    return cards


def _cover_status():
    from .media import STATUS_EXPIRED, STATUS_SKIPPED, relay_configured

    counts = dict(IgMediaAsset.objects.filter(kind=IgMediaAsset.KIND_COVER).values_list("status").annotate(n=Count("pk")))
    last_failed = (
        IgMediaAsset.objects.filter(kind=IgMediaAsset.KIND_COVER, status=IgMediaAsset.STATUS_FAILED)
        .exclude(error="").order_by("-pk").values_list("error", flat=True).first()
    )
    return {
        "ok": counts.get(IgMediaAsset.STATUS_OK, 0),
        "pending": counts.get(IgMediaAsset.STATUS_PENDING, 0),
        "failed": counts.get(IgMediaAsset.STATUS_FAILED, 0),
        "expired": counts.get(STATUS_EXPIRED, 0),
        "skipped": counts.get(STATUS_SKIPPED, 0),
        "relay_configured": relay_configured(),
        "last_relay_error": last_failed or "",
    }


def _status():
    last = last_success(JOB_SYNC)
    latest = IgSyncRun.objects.filter(job=JOB_SYNC).order_by("-started_at").first()
    age_hours = (timezone.now() - last.finished_at).total_seconds() / 3600 if last and last.finished_at else None
    followers_count = IgAccount.objects.filter(is_active=True).values_list("followers_count", flat=True).first()
    return {
        "last_sync_at": last.finished_at if last else None,
        "hours_since_sync": round(age_hours, 1) if age_hours is not None else None,
        "stale": age_hours is None or age_hours > rules.STALE_HOURS,
        "last_error": latest.error if latest and latest.status == IgSyncRun.STATUS_FAILED else "",
        "covers": _cover_status(),
        "has_data": IgPost.objects.exists(),
        "ai_enabled": settings.PULSE_AI_ENABLED,
        "handle": settings.PULSE_HANDLE,
        "followers_count": followers_count,
        "total_posts": IgPost.objects.count(),
    }


@api_view(["GET"])
@permission_classes([PulseAccess])
def status(request):
    return Response(_status())


@api_view(["GET"])
@permission_classes([PulseAccess])
def home(request):
    data = analytics.load()
    today = local(data.now).date()
    yesterday = today - timedelta(days=1)
    posts = [p for p in data.posts if local(p.published_at).date() == yesterday]
    cards = sorted(_cards(data, posts), key=lambda card: -(card["score"] or 0))
    star = max(cards, key=lambda card: card["views"] or 0) if cards else None  # most viewed: yesterday's posts are fresh
    brief = IgDailyBrief.objects.filter(date=today).first()
    tasks = IgDailyTask.objects.filter(date=today).select_related("done_by")
    return Response({
        "date": today.isoformat(),
        "brief": {"text": brief.text, "created_at": brief.created_at, "source": brief.source} if brief else None,
        "weekly_insights": analytics.weekly_insights(data),
        "kpis": analytics.kpis(data),
        "tasks": [{"id": t.pk, "title": t.title, "reason": t.reason, "rule": t.rule, "done": t.done,
                   "done_by": t.done_by.username if t.done_by else None, "done_at": t.done_at} for t in tasks],
        "star": star,
        "yesterday": cards,
        "medians": data.medians,
        "status": _status(),
    })


@api_view(["POST"])
@permission_classes([PulseAccess])
def toggle_task(request, task_id):
    task = get_object_or_404(IgDailyTask, pk=task_id)
    task.done = not task.done
    task.done_by, task.done_at = (request.user, timezone.now()) if task.done else (None, None)
    task.save(update_fields=["done", "done_by", "done_at"])
    return Response({"id": task.pk, "done": task.done, "done_by": request.user.username if task.done else None, "done_at": task.done_at})


def _kind_match(post, kind):
    if kind == "reel":
        return group_of(post) == "reel"
    if kind == "slide":
        return group_of(post) == "slide"
    if kind == "brand":
        return post.is_brand_content
    return True


def _parse_date(value):
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def _content_match(post, content, code_count):
    if content == "reel":
        return group_of(post) == "reel"
    if content == "slide":
        return group_of(post) == "slide"
    if content == "multi":
        return code_count >= 2
    if content == "single":
        return code_count == 1
    return True


@api_view(["GET"])
@permission_classes([PulseAccess])
def posts(request):
    data = analytics.load()
    params = request.query_params
    kind = params.get("kind") or "all"
    if kind not in {"all", "reel", "slide", "brand"}:
        return Response({"detail": "نوع نامعتبر است."}, status=400)
    segment = params.get("segment") or "all"
    if segment not in {"all", "star", "viral_low", "hidden_gem", "fix"}:
        return Response({"detail": "سگمنت نامعتبر است."}, status=400)
    content = params.get("content") or "all"
    if content not in {"all", "reel", "slide", "multi", "single"}:
        return Response({"detail": "فرمت محتوا نامعتبر است."}, status=400)
    sort = params.get("sort") or "new"
    if sort not in POST_SORTS:
        return Response({"detail": "مرتب‌سازی نامعتبر است."}, status=400)
    date_from, date_to = _parse_date(params.get("from")), _parse_date(params.get("to"))
    hour = params.get("hour")
    code = (params.get("code") or "").strip()
    with_code = set(IgPostProduct.objects.filter(raw_code=code).values_list("post_id", flat=True)) if code else None
    counts = {name: sum(1 for p in data.posts if _kind_match(p, name)) for name in ("all", "reel", "slide", "brand")}
    selected = [
        p for p in data.posts
        if _kind_match(p, kind)
        and (date_from is None or local(p.published_at).date() >= date_from)
        and (date_to is None or local(p.published_at).date() <= date_to)
        and (not hour or (hour.isdigit() and local(p.published_at).hour == int(hour)))
        and (with_code is None or p.pk in with_code)
    ]
    codes_by_post = _codes_by_post(selected)
    all_codes = {c for codes in codes_by_post.values() for c in codes}
    info = analytics.product_info(all_codes) if all_codes else {}
    sales_map = analytics.post_product_sales_map(selected, codes_by_post, info)
    median_saves = analytics.page_medians(data)["saves"]
    sales_by_post = {p.pk: sum(s.get("since_post_units", 0) for s in sales_map.get(p.pk, {}).values()) for p in selected}
    total_sales_by_post = {p.pk: sum(s.get("total_units", 0) for s in sales_map.get(p.pk, {}).values()) for p in selected}
    sales_threshold = max(3, int(analytics._median(sales_by_post.values()) or 5))
    seg_by_post = {
        p.pk: analytics.classify_segment(data.score(p), p.saves, median_saves, sales_by_post[p.pk], sales_threshold)
        for p in selected
    }
    segment_counts = {"all": len(selected), "star": 0, "viral_low": 0, "hidden_gem": 0, "fix": 0}
    for s_key in seg_by_post.values():
        segment_counts[s_key] += 1
    selected = [
        p for p in selected
        if (segment == "all" or seg_by_post[p.pk] == segment)
        and _content_match(p, content, len(codes_by_post.get(p.pk, [])))
    ]
    selected.sort(key=lambda p: POST_SORTS[sort](p, data.score(p), sales_by_post[p.pk], total_sales_by_post[p.pk]))
    try:
        page = max(1, int(params.get("page") or 1))
    except ValueError:
        page = 1
    chunk = selected[(page - 1) * PER_PAGE : page * PER_PAGE]
    thumbs = analytics.thumbs_for(chunk)
    results = [
        _post_card(
            data, p, thumbs.get(p.pk), codes_by_post.get(p.pk, []),
            products=_build_post_products(p, codes_by_post.get(p.pk, []), info, sales_map),
            segment=seg_by_post[p.pk],
        )
        for p in chunk
    ]
    return Response({
        "results": results, "total": len(selected), "page": page, "per_page": PER_PAGE,
        "counts": counts, "segment_counts": segment_counts, "medians": data.medians,
    })


@api_view(["GET"])
@permission_classes([PulseAccess])
def post_detail(request, post_id):
    data = analytics.load()
    post = next((p for p in data.posts if p.pk == post_id), None)
    if post is None:
        raise Http404
    card = _cards(data, [post], enrich=True)[0]
    cover_id = analytics.thumbs_for([post]).get(post.pk)
    codes = list(IgPostProduct.objects.filter(post=post).order_by("position").values_list("position", "raw_code", "raw_line", "caption_price"))
    info = analytics.product_info({code for _, code, _, _ in codes})
    sales_map = analytics.post_product_sales_map([post], {post.pk: [c for _, c, _, _ in codes]}, info).get(post.pk, {})
    weights = shares(len(codes))
    page = analytics.page_medians(data)
    first = local(post.published_at).date()
    snaps = list(post.snapshots.order_by("date"))
    growth = [
        {"day": (snap.date - first).days, "date": snap.date.isoformat(), "views": snap.views}
        for snap in snaps
        if 0 <= (snap.date - first).days < rules.MEDIAN_DAYS
    ]
    # The chart needs the first days; otherwise the UI says from when growth is recorded.
    first_snapshot = snaps[0].date if snaps else IgPostSnapshot.objects.aggregate(first=Min("date"))["first"]
    return Response({
        **card,
        "reach": post.reach, "likes": post.likes, "comments": post.comments, "follows": post.follows,
        "profile_views": post.profile_views, "er": post.er, "avg_watch_ms": post.avg_watch_ms,
        "is_ad": post.is_ad, "metrics_updated_at": post.metrics_updated_at,
        "cover": _media_url(cover_id),
        "group_median": data.medians.get(group_of(post)),
        "page_medians": page,
        "skip_target": rules.SKIP_TARGET,
        "growth": growth,
        "growth_complete": bool(growth) and growth[0]["day"] <= 1,
        "tracking_since": first_snapshot.isoformat() if first_snapshot else None,
        "autopsy": analytics.autopsy(data, post, len(codes), page),
        "products": [
            {"position": position, "code": code, "line": line, "caption_price": price, "share": weights[position],
             "weighted_views": round((post.views or 0) * weights[position]),
             "matched": code in info, "title": (info.get(code) or {}).get("title"),
             "price": (info.get(code) or {}).get("price"), "dupes": (info.get(code) or {}).get("dupes"),
             "status": (info.get(code) or {}).get("status"),
             "units_28": (info.get(code) or {}).get("units_28"),
             "revenue_28": (info.get(code) or {}).get("revenue_28"),
             "since_post_units": (sales_map.get(code) or {}).get("since_post_units", 0),
             "since_post_revenue": (sales_map.get(code) or {}).get("since_post_revenue", 0),
             "since_post_online_units": (sales_map.get(code) or {}).get("since_post_online_units", 0),
             "since_post_online_revenue": (sales_map.get(code) or {}).get("since_post_online_revenue", 0),
             "total_units": (sales_map.get(code) or {}).get("total_units", 0),
             "total_revenue": (sales_map.get(code) or {}).get("total_revenue", 0),
             "total_online_units": (sales_map.get(code) or {}).get("total_online_units", 0),
             "total_online_revenue": (sales_map.get(code) or {}).get("total_online_revenue", 0),
             "thumb": _media_url((info.get(code) or {}).get("thumb"), small=True)}
            for position, code, line, price in codes
        ],
    })


def _product_row(row):
    return {
        "code": row["code"], "title": row.get("title"), "price": row.get("price"), "thumb": _media_url(row.get("thumb"), small=True),
        "dupes": row.get("dupes"), "status": row.get("status"), "units_28": row.get("units_28"), "revenue_28": row.get("revenue_28"),
        "total_units": row.get("total_units", 0), "total_revenue": row.get("total_revenue", 0),
        "total_online_units": row.get("total_online_units", 0), "total_online_revenue": row.get("total_online_revenue", 0),
        "posts": row["posts"], "primary_posts": row["primary_posts"],
        "weighted_views": row["views"], "weighted_saves": row["saves"], "best": row["best"], "line": row["line"],
    }


@api_view(["GET"])
@permission_classes([PulseAccess])
def products(request):
    data = analytics.load()
    matched, unmatched = analytics.products(data)
    return Response({
        "matched": [_product_row(row) for row in matched],
        "unmatched": [_product_row(row) for row in unmatched],
        "posts_with_codes": sum(1 for p in data.posts if not p.is_brand_content),
    })


@api_view(["GET"])
@permission_classes([PulseAccess])
def product_detail(request, code):
    data = analytics.load()
    matched, unmatched = analytics.products(data)
    row = next((r for r in matched + unmatched if r["code"] == code), None)
    if row is None:
        raise Http404
    positions = dict(IgPostProduct.objects.filter(raw_code=code).values_list("post_id", "position"))
    posts = [p for p in data.posts if p.pk in positions]
    cards = _cards(data, posts)
    for card in cards:
        card["primary"] = positions[card["id"]] == 0
    cards.sort(key=lambda card: -(card["score"] or 0))
    return Response({**_product_row(row), "matched": row in matched, "post_cards": cards})


@api_view(["GET"])
@permission_classes([PulseAccess])
def golden_hours(request):
    group = request.query_params.get("group") or "reel"
    if group not in {"reel", "all"}:
        return Response({"detail": "گروه نامعتبر است."}, status=400)
    return Response(analytics.hours(analytics.load(), None if group == "all" else "reel"))


@api_view(["GET"])
@permission_classes([PulseAccess])
def insights(request):
    return Response(pulse_insights.insights_payload(use_cache=True))


def _inside_root(relative):
    root = os.path.realpath(settings.PULSE_MEDIA_ROOT)
    path = os.path.realpath(os.path.join(root, relative or ""))
    return path if relative and path.startswith(root + os.sep) and os.path.isfile(path) else None


@api_view(["GET"])
@permission_classes([PulseAccess])
def media(request, asset_id, size=None):
    asset = get_object_or_404(IgMediaAsset, pk=asset_id, status=IgMediaAsset.STATUS_OK)
    # `sm/` serves the 600 px copy when it exists, otherwise the original: never nothing.
    path = (size == "sm" and _inside_root(asset.small_path)) or _inside_root(asset.path)
    if not path:
        raise Http404
    response = FileResponse(open(path, "rb"))
    response["Cache-Control"] = "private, max-age=86400"
    return response

