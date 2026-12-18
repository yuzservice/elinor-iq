"""Category A deep analytics for Elinor Pulse: stories, funnel, viral velocity, format lab, opportunities, audience."""

from datetime import datetime, time, timedelta

from django.core.cache import cache
from django.db.models import Count, F, Sum
from django.utils import timezone

from apps.products.models import CentralStock, Product, ProductMetrics
from apps.sales.semantics import qualifying_online_items, qualifying_online_orders

from . import analytics, rules
from .analytics import _median, group_of, local
from .models import IgAccount, IgAccountDaily, IgPostProduct, IgPostSnapshot, IgProductCode, IgStory, IgSyncRun

DURATION_BUCKETS = (
    ("short", "زیر ۱۵ ثانیه", 0, 15),
    ("medium", "۱۵ تا ۳۰ ثانیه", 15, 30),
    ("long", "۳۰ تا ۶۰ ثانیه", 30, 60),
    ("xlong", "بالای ۶۰ ثانیه", 60, 10**6),
)


def _pct_delta(curr, prev):
    if not prev:
        return None
    return round(((curr - prev) / prev) * 100, 1)


def _central_stock_by_product(product_ids):
    """Total central-warehouse `main_balance` per product_id (never branch stock)."""
    if not product_ids:
        return {}
    rows = (
        CentralStock.objects.filter(product_id__in=product_ids)
        .values("product_id")
        .annotate(total=Sum("balance"))
    )
    return {row["product_id"]: int(row["total"] or 0) for row in rows}


def _shared_product_context(codes):
    info = analytics.product_info(codes) if codes else {}
    product_ids = {pid for entry in info.values() for pid in entry["product_ids"]}
    stock_map = _central_stock_by_product(product_ids)
    return info, stock_map


def stories_summary(now=None, days=14, *, stories=None, info=None, stock_map=None):
    now = now or timezone.now()
    if stories is None:
        since = now - timedelta(days=days)
        stories = list(IgStory.objects.filter(published_at__gte=since).order_by("-published_at")[:40])
    if info is None or stock_map is None:
        all_codes = {code for s in stories for code in (s.codes or [])}
        info, stock_map = _shared_product_context(all_codes)

    items = []
    totals = {"views": 0, "reach": 0, "replies": 0, "link_clicks": 0, "shares": 0}
    for s in stories:
        totals["views"] += s.views or 0
        totals["reach"] += s.reach or 0
        totals["replies"] += s.replies or 0
        totals["link_clicks"] += s.link_clicks or 0
        totals["shares"] += s.shares or 0
        matched_products = []
        for code in s.codes or []:
            entry = info.get(code)
            pids = entry["product_ids"] if entry else []
            matched_products.append({
                "code": code,
                "title": entry["title"] if entry else None,
                "central_stock": sum(stock_map.get(pid, 0) for pid in pids) if any(pid in stock_map for pid in pids) else None,
            })
        items.append({
            "id": s.pk,
            "media_type": s.media_type,
            "caption": s.caption[:140],
            "published_at": s.published_at.isoformat(),
            "local_date": local(s.published_at).date().isoformat(),
            "views": s.views,
            "reach": s.reach,
            "replies": s.replies,
            "shares": s.shares,
            "link_clicks": s.link_clicks,
            "exits": s.exits,
            "products": matched_products,
        })
    return {"available": bool(stories), "days": days, "total_stories": len(stories), "totals": totals, "stories": items}


def funnel_summary(now=None, days=30):
    now = now or timezone.now()
    today = local(now).date()
    start_day = today - timedelta(days=days - 1)
    prev_start = start_day - timedelta(days=days)
    tz = timezone.get_current_timezone()

    def _window_stats(d_from, d_to):
        agg = IgAccountDaily.objects.filter(date__gte=d_from, date__lte=d_to).aggregate(
            reach=Sum("reach"),
            profile_views=Sum("profile_views"),
            link_taps=Sum("link_taps"),
            follows=Sum("follows"),
            unfollows=Sum("unfollows"),
        )
        dt_from = timezone.make_aware(datetime.combine(d_from, time.min), tz)
        dt_to = timezone.make_aware(datetime.combine(d_to + timedelta(days=1), time.min), tz)
        orders_count = qualifying_online_orders().filter(created_at__gte=dt_from, created_at__lt=dt_to).count()
        online_rev = (
            qualifying_online_items()
            .filter(order__created_at__gte=dt_from, order__created_at__lt=dt_to)
            .aggregate(rev=Sum(F("amount") * F("quantity")))["rev"]
            or 0
        )
        reach = int(agg["reach"] or 0)
        pviews = int(agg["profile_views"] or 0)
        ltaps = int(agg["link_taps"] or 0)
        follows = int(agg["follows"] or 0)
        unfollows = int(agg["unfollows"] or 0)
        return {
            "reach": reach,
            "profile_views": pviews,
            "link_taps": ltaps,
            "follows": follows,
            "unfollows": unfollows,
            "net_follows": follows - unfollows,
            "online_orders": int(orders_count),
            "online_revenue": int(online_rev),
            "profile_per_1k_reach": round(pviews / reach * 1000, 2) if reach else None,
            "link_per_profile_pct": round(ltaps / pviews * 100, 2) if pviews else None,
            "orders_per_link_pct": round(orders_count / ltaps * 100, 2) if ltaps else None,
        }

    current = _window_stats(start_day, today)
    previous = _window_stats(prev_start, start_day - timedelta(days=1))
    deltas = {
        "reach_pct": _pct_delta(current["reach"], previous["reach"]),
        "profile_views_pct": _pct_delta(current["profile_views"], previous["profile_views"]),
        "link_taps_pct": _pct_delta(current["link_taps"], previous["link_taps"]),
        "online_orders_pct": _pct_delta(current["online_orders"], previous["online_orders"]),
        "online_revenue_pct": _pct_delta(current["online_revenue"], previous["online_revenue"]),
    }
    series = [
        {
            "date": row.date.isoformat(),
            "reach": row.reach,
            "profile_views": row.profile_views,
            "link_taps": row.link_taps,
            "follows": row.follows,
            "unfollows": row.unfollows,
        }
        for row in IgAccountDaily.objects.filter(date__gte=start_day, date__lte=today).order_by("date")
    ]
    return {
        "days": days,
        "from": start_day.isoformat(),
        "to": today.isoformat(),
        "current": current,
        "previous": previous,
        "deltas": deltas,
        "series": series,
    }


def velocity_alerts(data, *, post_codes=None, info=None, stock_map=None):
    """Detect recent posts (<= 7 days old) accelerating >= 1.5x faster than page median at the same age."""
    today = local(data.now).date()
    recent = [p for p in data.posts if (today - local(p.published_at).date()).days <= 7 and (p.views or 0) > 0]
    if not recent:
        return []

    snap_cutoff = today - timedelta(days=90)
    snaps = (
        IgPostSnapshot.objects.filter(views__isnull=False, date__gte=snap_cutoff)
        .select_related("post")
        .values_list("post__published_at", "date", "views", "post__product_type", "post__media")
    )
    age_views = {}
    for pub_at, snap_day, views, ptype, media in snaps:
        age = (snap_day - local(pub_at).date()).days
        if 0 <= age <= 7:
            grp = "reel" if (ptype == "REELS" or media == "video") else "slide"
            age_views.setdefault((grp, age), []).append(views)

    baselines = {key: _median(vals) for key, vals in age_views.items() if len(vals) >= 3}

    if post_codes is None:
        post_codes = {}
        for pid, code in IgPostProduct.objects.filter(post_id__in=[p.pk for p in recent]).values_list("post_id", "raw_code"):
            post_codes.setdefault(pid, []).append(code)
    if info is None or stock_map is None:
        info, stock_map = _shared_product_context({c for p in recent for c in post_codes.get(p.pk, ())})

    alerts = []
    for post in recent:
        age = max(0, (today - local(post.published_at).date()).days)
        grp = group_of(post)
        baseline = baselines.get((grp, age)) or (data.medians.get(grp) if age >= 2 else None)
        if not baseline or baseline <= 0:
            continue
        ratio = round((post.views or 0) / baseline, 2)
        if ratio < rules.SCORE_GREAT:
            continue
        products = []
        low_stock = False
        for code in post_codes.get(post.pk, []):
            entry = info.get(code)
            pids = entry["product_ids"] if entry else []
            bal = sum(stock_map.get(pid, 0) for pid in pids) if any(pid in stock_map for pid in pids) else None
            if bal is not None and bal <= 5:
                low_stock = True
            products.append({"code": code, "title": entry["title"] if entry else None, "central_stock": bal})
        alerts.append({
            "post_id": post.pk,
            "url": post.url,
            "caption": post.caption[:100],
            "group": grp,
            "age_days": age,
            "views": post.views,
            "baseline_views": round(baseline),
            "velocity_ratio": ratio,
            "low_stock": low_stock,
            "products": products,
        })
    alerts.sort(key=lambda row: row["velocity_ratio"], reverse=True)
    return alerts[:10]


def format_lab(data, *, priced_post_ids=None):
    """Compare reel duration buckets and caption-price presence."""
    reels = [p for p in data.posts if group_of(p) == "reel" and not data.fresh(p) and p.duration_s is not None]
    duration_rows = []
    for key, label, lo, hi in DURATION_BUCKETS:
        bucket = [p for p in reels if lo <= p.duration_s < hi]
        save_rates = [p.saves / p.views * 100 for p in bucket if p.views and p.saves is not None]
        duration_rows.append({
            "key": key,
            "label": label,
            "count": len(bucket),
            "median_views": _median([p.views for p in bucket if p.views is not None]),
            "median_skip": _median([p.skip_rate for p in bucket if p.skip_rate is not None]),
            "median_save_rate": round(_median(save_rates), 2) if save_rates else None,
            "median_watch_s": round(_median([p.avg_watch_ms for p in bucket if p.avg_watch_ms is not None]) / 1000, 1)
            if any(p.avg_watch_ms is not None for p in bucket)
            else None,
            "median_score": round(_median([data.score(p) for p in bucket if data.score(p) is not None]), 2)
            if any(data.score(p) is not None for p in bucket)
            else None,
        })

    if priced_post_ids is None:
        priced_post_ids = set(IgPostProduct.objects.filter(caption_price__isnull=False).values_list("post_id", flat=True))
    product_posts = [p for p in data.posts if not p.is_brand_content and not data.fresh(p)]

    def _price_group(items, key, label):
        save_rates = [p.saves / p.views * 100 for p in items if p.views and p.saves is not None]
        return {
            "key": key,
            "label": label,
            "count": len(items),
            "median_views": _median([p.views for p in items if p.views is not None]),
            "median_saves": _median([p.saves for p in items if p.saves is not None]),
            "median_save_rate": round(_median(save_rates), 2) if save_rates else None,
            "median_er": _median([p.er for p in items if p.er is not None]),
            "median_score": round(_median([data.score(p) for p in items if data.score(p) is not None]), 2)
            if any(data.score(p) is not None for p in items)
            else None,
        }

    with_price = [p for p in product_posts if p.pk in priced_post_ids]
    without_price = [p for p in product_posts if p.pk not in priced_post_ids]
    return {
        "durations": duration_rows,
        "caption_price": [
            _price_group(with_price, "with_price", "با قیمت در کپشن"),
            _price_group(without_price, "without_price", "بدون قیمت در کپشن"),
        ],
    }


def content_opportunities(data, *, post_codes=None):
    """High-selling / rising catalog products not posted on Instagram in the last 14 days."""
    if post_codes is None:
        post_codes = {}
        for pid, code in IgPostProduct.objects.filter(post_id__in=[p.pk for p in data.posts]).values_list("post_id", "raw_code"):
            post_codes.setdefault(pid, []).append(code)

    last_posted = {}
    for p in data.posts:
        for code in post_codes.get(p.pk, ()):
            if code not in last_posted or p.published_at > last_posted[code]:
                last_posted[code] = p.published_at

    top_metrics = list(
        ProductMetrics.objects.filter(units_28__gt=0)
        .order_by("-units_28")[:50]
    )
    if not top_metrics:
        return []

    pids = [m.product_id for m in top_metrics]
    titles = dict(Product.objects.filter(pk__in=pids).values_list("pk", "title"))
    code_by_pid = dict(IgProductCode.objects.filter(product_id__in=pids).values_list("product_id", "code"))
    stock_map = _central_stock_by_product(pids)
    has_stock_data = bool(stock_map)

    items = []
    for m in top_metrics:
        code = code_by_pid.get(m.product_id)
        if not code:
            continue
        stock = stock_map.get(m.product_id)
        if has_stock_data and stock is not None and stock <= 0:
            continue
        last_at = last_posted.get(code)
        days_quiet = (data.now - last_at).days if last_at else None
        if days_quiet is not None and days_quiet < rules.NEGLECT_DAYS:
            continue
        items.append({
            "code": code,
            "title": (titles.get(m.product_id) or "").strip(),
            "status": m.status,
            "units_28": int(m.units_28 or 0),
            "revenue_28": int(m.revenue_28 or 0),
            "central_stock": stock,
            "days_since_post": days_quiet,
        })
        if len(items) >= 8:
            break
    return items


def top_revenue_posts(data, *, post_codes=None, info=None):
    """Top 6 product posts from the last 30 days ranked by post-publish online revenue and RPM."""
    since = data.now - timedelta(days=30)
    recent_product_posts = [p for p in data.posts if p.published_at >= since and not p.is_brand_content]
    if not recent_product_posts:
        return []
    if post_codes is None:
        post_codes = {}
        for pid, code in IgPostProduct.objects.filter(post_id__in=[p.pk for p in recent_product_posts]).values_list("post_id", "raw_code"):
            post_codes.setdefault(pid, []).append(code)
    if info is None:
        info = analytics.product_info({c for p in recent_product_posts for c in post_codes.get(p.pk, ())})
    sales_map = analytics.post_product_sales_map(recent_product_posts, post_codes, info)

    rows = []
    for p in recent_product_posts:
        per_code = sales_map.get(p.pk, {})
        online_units = sum(v.get("since_post_online_units", 0) for v in per_code.values())
        online_rev = sum(v.get("since_post_online_revenue", 0) for v in per_code.values())
        if online_units <= 0 and online_rev <= 0:
            continue
        views = p.views or 0
        rpm = round(online_rev / views * 1000) if views > 0 else None
        rows.append({
            "post_id": p.pk,
            "caption": p.caption[:90],
            "group": group_of(p),
            "views": p.views,
            "online_units": online_units,
            "online_revenue": online_rev,
            "rpm": rpm,
            "codes": post_codes.get(p.pk, []),
        })
    rows.sort(key=lambda r: r["online_revenue"], reverse=True)
    return rows[:6]


def audience_vs_buyers(days=90):
    """Compare Instagram audience demographics (city/age) with real online buyers (aggregated counts only)."""
    owner = IgAccount.objects.filter(is_active=True).first()
    raw = (owner.audience_demographics if owner else None) or {}
    ig_cities = []
    for key in ("cities", "city", "topCities"):
        entries = raw.get(key) or (raw.get("demographics") or {}).get(key)
        if isinstance(entries, list) and entries:
            ig_cities = [
                {"name": str(e.get("name") or e.get("city") or e.get("label") or ""), "share": e.get("percentage") or e.get("value")}
                for e in entries[:8]
                if e.get("name") or e.get("city") or e.get("label")
            ]
            break

    since = timezone.now() - timedelta(days=days)
    recent_orders = qualifying_online_orders().filter(created_at__gte=since)
    buyer_rows = list(
        recent_orders.exclude(receiver_city="")
        .values("receiver_city")
        .annotate(orders=Count("id"))
        .order_by("-orders")[:8]
    )
    if buyer_rows:
        total_city_orders = sum(r["orders"] for r in buyer_rows) or 1
        buyer_cities = [
            {
                "name": r["receiver_city"],
                "orders": r["orders"],
                "share_pct": round(r["orders"] / total_city_orders * 100, 1),
            }
            for r in buyer_rows
        ]
    else:
        city_counts = {}
        for addrs in recent_orders.filter(customer__isnull=False).values_list("customer__addresses", flat=True).iterator():
            if isinstance(addrs, list) and addrs and isinstance(addrs[0], dict):
                city = str(addrs[0].get("city") or addrs[0].get("city_name") or "").strip()
                if city:
                    city_counts[city] = city_counts.get(city, 0) + 1
        top_cities = sorted(city_counts.items(), key=lambda x: x[1], reverse=True)[:8]
        total_city_orders = sum(cnt for _, cnt in top_cities) or 1
        buyer_cities = [
            {"name": city, "orders": cnt, "share_pct": round(cnt / total_city_orders * 100, 1)}
            for city, cnt in top_cities
        ]
    return {
        "available": bool(ig_cities),
        "updated_at": owner.audience_updated_at.isoformat() if owner and owner.audience_updated_at else None,
        "ig_cities": ig_cities,
        "buyer_cities": buyer_cities,
    }


def _synthesize_takeaways(format_data, funnel_data, opportunities):
    takeaways = []
    valid_durations = [d for d in format_data["durations"] if d["count"] >= 3 and d["median_score"] is not None]
    if valid_durations:
        best_d = max(valid_durations, key=lambda d: d["median_score"])
        takeaways.append(f"بهترین طول ریلز پیج: {best_d['label']} (میانه امتیاز {best_d['median_score']}×)")

    with_p, without_p = format_data["caption_price"]
    if with_p["count"] >= 3 and without_p["count"] >= 3 and with_p["median_saves"] and without_p["median_saves"]:
        diff_pct = round((with_p["median_saves"] - without_p["median_saves"]) / without_p["median_saves"] * 100)
        if abs(diff_pct) >= 10:
            direction = "بیشتر" if diff_pct > 0 else "کمتر"
            takeaways.append(f"پست‌های با قیمت در کپشن {abs(diff_pct)}٪ ذخیره {direction} دارند")

    net = funnel_data["current"]["net_follows"]
    if funnel_data["current"]["follows"] or funnel_data["current"]["unfollows"]:
        sign = "+" if net >= 0 else ""
        takeaways.append(f"خالص رشد فالوور ۳۰ روزه: {sign}{net:,} نفر")

    if opportunities:
        takeaways.append(f"{len(opportunities)} محصول پرفروش بیش از ۱۴ روز است که پست جدید نداشته‌اند")
    return takeaways


def insights_payload(now=None, *, use_cache=False):
    cache_key = None
    if use_cache and now is None:
        latest_sync_id = IgSyncRun.objects.order_by("-id").values_list("id", flat=True).first() or 0
        cache_key = f"pulse:insights:v2:{latest_sync_id}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    data = analytics.load(now=now)
    stories = list(IgStory.objects.filter(published_at__gte=data.now - timedelta(days=14)).order_by("-published_at")[:40])

    post_codes = {}
    priced_post_ids = set()
    for pid, code, cprice in IgPostProduct.objects.filter(post_id__in=[p.pk for p in data.posts]).values_list(
        "post_id", "raw_code", "caption_price"
    ):
        post_codes.setdefault(pid, []).append(code)
        if cprice is not None:
            priced_post_ids.add(pid)

    all_codes = {c for cs in post_codes.values() for c in cs} | {c for s in stories for c in (s.codes or [])}
    info, stock_map = _shared_product_context(all_codes)

    funnel_data = funnel_summary(now=data.now)
    format_data = format_lab(data, priced_post_ids=priced_post_ids)
    opps = content_opportunities(data, post_codes=post_codes)

    payload = {
        "takeaways": _synthesize_takeaways(format_data, funnel_data, opps),
        "stories": stories_summary(now=data.now, stories=stories, info=info, stock_map=stock_map),
        "funnel": funnel_data,
        "velocity": velocity_alerts(data, post_codes=post_codes, info=info, stock_map=stock_map),
        "format_lab": format_data,
        "opportunities": opps,
        "top_revenue_posts": top_revenue_posts(data, post_codes=post_codes, info=info),
        "audience": audience_vs_buyers(),
    }
    if cache_key:
        cache.set(cache_key, payload, 300)
    return payload
