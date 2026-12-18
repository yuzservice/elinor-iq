"""Read-side numbers for Elinor Pulse: groups, medians, scores, KPI windows, golden hours, products, autopsy.

Posts are few (under 1,000 a year), so one query loads them and the rest is computed in Python.
Stored times are UTC; every "day" and "hour" here is Asia/Tehran (settings.TIME_ZONE)."""

import re
from dataclasses import dataclass, field
from datetime import timedelta
from statistics import median

from django.db.models import Min, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.products.models import Product, ProductDailySales, ProductMetrics, Variant

from . import rules, texts
from .models import IgMediaAsset, IgPost, IgPostProduct, IgProductCode
from .shares import shares

_TRAILING_CODE = re.compile(r"\s*(?:\|\s*الینور\s*)?$")
_STATUS_PRIORITY = {"driver": 0, "growth": 1, "normal": 2, "slow": 3, "stale": 4}


def group_of(post):
    """reel = video published as REELS; carousels, images and anything else form the slide group."""
    return "reel" if post.media == "video" and post.product_type == "REELS" else "slide"


def kind_of(post):
    if group_of(post) == "reel":
        return "reel"
    return "carousel" if post.media == "carousel" else "image"


def band(score):
    if score is None:
        return None
    if score >= rules.SCORE_GREAT:
        return "great"
    if score >= rules.SCORE_GOOD:
        return "good"
    if score >= rules.SCORE_MID:
        return "mid"
    return "bad"


def _median(values):
    values = [value for value in values if value is not None]
    return median(values) if values else None


def local(dt):
    return timezone.localtime(dt)


def weekday_index(day):
    """Saturday = 0 ... Friday = 6."""
    return (day.weekday() + 2) % 7


@dataclass
class Snapshot:
    """All posts with their group, freshness, Tehran time and score at `now`."""

    now: object
    posts: list
    medians: dict = field(default_factory=dict)
    median_window: dict = field(default_factory=dict)

    def score(self, post):
        base = self.medians.get(group_of(post))
        if not base or post.views is None:
            return None
        return round(post.views / base, 2)

    def fresh(self, post):
        return self.now - post.published_at < timedelta(hours=rules.FRESH_HOURS)


def load(now=None):
    now = now or timezone.now()
    posts = list(IgPost.objects.filter(published_at__lte=now).order_by("-published_at"))
    data = Snapshot(now=now, posts=posts)
    for group in ("reel", "slide"):
        for days in (rules.MEDIAN_DAYS, rules.MEDIAN_FALLBACK_DAYS):
            start = now - timedelta(days=days)
            views = [p.views for p in posts if group_of(p) == group and p.published_at >= start and not data.fresh(p) and p.views is not None]
            if len(views) >= rules.MEDIAN_MIN_POSTS or days == rules.MEDIAN_FALLBACK_DAYS:
                data.medians[group] = _median(views)
                data.median_window[group] = days
                break
    return data


def recent_non_fresh(data, days=rules.MEDIAN_DAYS):
    start = data.now - timedelta(days=days)
    return [p for p in data.posts if p.published_at >= start and not data.fresh(p)]


def page_medians(data):
    posts = recent_non_fresh(data)
    reels = [p for p in posts if group_of(p) == "reel"]
    return {
        "comments": _median(p.comments for p in posts),
        "shares": _median(p.shares for p in posts),
        "saves": _median(p.saves for p in posts),
        "skip": _median(p.skip_rate for p in reels),
    }


def noon_night(data, group="reel", days=rules.MEDIAN_DAYS):
    """Median views of non-fresh posts published at noon and at night (Tehran hours)."""
    posts = [p for p in recent_non_fresh(data, days) if group is None or group_of(p) == group]
    noon = _median(p.views for p in posts if local(p.published_at).hour in rules.NOON_HOURS)
    night = _median(p.views for p in posts if local(p.published_at).hour in rules.NIGHT_HOURS)
    return noon, night


def slide_reel_ratio(data):
    reel, slide = data.medians.get("reel"), data.medians.get("slide")
    return round(slide / reel, 1) if reel and slide else None


# --- KPI cards --------------------------------------------------------------------------------------


def _day_posts(data, day):
    return [p for p in data.posts if local(p.published_at).date() == day]


def _window(posts):
    reels = [p for p in posts if group_of(p) == "reel"]
    return {
        "views": sum(p.views or 0 for p in posts),
        "reach": sum(p.reach or 0 for p in posts),
        "er": _median(p.er for p in posts),
        "skip": _median(p.skip_rate for p in reels),
        "posts": len(posts),
    }


def kpis(data):
    """Last 7 complete Tehran days (by publication day) vs the 7 before, plus 14 daily points per metric."""
    today = local(data.now).date()
    days = [today - timedelta(days=offset) for offset in range(rules.SPARK_DAYS, 0, -1)]  # oldest first
    by_day = {day: _day_posts(data, day) for day in days}
    current = _window([p for day in days[-rules.KPI_DAYS:] for p in by_day[day]])
    previous = _window([p for day in days[: rules.SPARK_DAYS - rules.KPI_DAYS] for p in by_day[day]])
    cards = []
    for key, lower_better in (("views", False), ("reach", False), ("er", False), ("skip", True)):
        cur, prev = current[key], previous[key]
        change = round((cur - prev) / prev * 100, 1) if cur is not None and prev else None
        good = None if change is None else (change < 0 if lower_better else change > 0)
        cards.append({
            "key": key, "value": cur, "previous": prev, "change_pct": change, "good": good, "lower_better": lower_better,
            "spark": [_window(by_day[day])[key] for day in days],
        })
    return {"cards": cards, "posts": current["posts"], "from": days[-rules.KPI_DAYS].isoformat(), "to": days[-1].isoformat()}


# --- Golden hours -----------------------------------------------------------------------------------


def hours(data, group="reel"):
    posts = [p for p in recent_non_fresh(data, rules.HEATMAP_DAYS) if group is None or group_of(p) == group]
    scored = [(p, data.score(p)) for p in posts]
    scored = [(p, s) for p, s in scored if s is not None]
    cells = {}
    for post, score in scored:
        moment = local(post.published_at)
        cells.setdefault((weekday_index(moment.date()), moment.hour), []).append(score)
    weekdays = []
    for index, name in enumerate(texts.WEEKDAYS):
        values = [s for (wd, _), scores in cells.items() if wd == index for s in scores]
        weekdays.append({"weekday": index, "label": name, "score": _median(values), "posts": len(values)})
    noon, night = noon_night(data, group, rules.HEATMAP_DAYS)
    night_count = sum(1 for p, _ in scored if local(p.published_at).hour in rules.NIGHT_HOURS)
    ranked = [day for day in weekdays if day["score"] is not None]
    best = max(ranked, key=lambda day: day["score"]) if ranked else None
    worst = min(ranked, key=lambda day: day["score"]) if ranked else None
    return {
        "group": group or "all",
        "cells": [
            {"weekday": wd, "hour": hour, "score": round(_median(scores), 2), "posts": len(scores),
             "band": band(_median(scores)), "faded": len(scores) < rules.HEATMAP_MIN_POSTS}
            for (wd, hour), scores in sorted(cells.items())
        ],
        "weekdays": weekdays,
        "headline": {
            "noon_median": noon, "night_median": night,
            "noon_vs_night_pct": round((noon / night - 1) * 100) if noon and night else None,
            "night_posts": night_count, "posts": len(scored),
            "best_weekday": best["label"] if best else None, "worst_weekday": worst["label"] if worst else None,
        },
    }


# --- Products ---------------------------------------------------------------------------------------


def clean_title(title):
    """«بلوز بافت ... 8504 | الینور» → «بلوز بافت ...»."""
    return re.sub(r"\s*\d{4}\s*$", "", _TRAILING_CODE.sub("", title or "")).strip()


def _code_rows(data, since=None):
    """[(code, position, share, post)] for every caption code of the posts in data."""
    posts = {p.pk: p for p in data.posts if since is None or p.published_at >= since}
    rows = list(IgPostProduct.objects.filter(post_id__in=posts).values_list("post_id", "position", "raw_code", "raw_line"))
    counts = {}
    for post_id, *_ in rows:
        counts[post_id] = counts.get(post_id, 0) + 1
    return [(code, position, shares(counts[post_id])[position], posts[post_id], line) for post_id, position, code, line in rows]


def product_info(codes):
    """code → {products, title, price, thumb, dupes, status, units_28, revenue_28}. Explicit fields only: never source_payload."""
    links = list(IgProductCode.objects.filter(code__in=codes).values_list("code", "product_id"))
    product_ids = {pid for _, pid in links}
    titles = dict(Product.objects.filter(pk__in=product_ids).values_list("pk", "title"))
    sources = dict(Product.objects.filter(pk__in=product_ids).values_list("pk", "source_id"))
    prices = dict(
        Variant.objects.filter(product_id__in=product_ids, deleted_at__isnull=True)
        .values("product_id")
        .annotate(price=Min(Coalesce("final_price", "price")))
        .values_list("product_id", "price")
    )
    metrics = {
        pid: (status, units_28, revenue_28)
        for pid, status, units_28, revenue_28 in ProductMetrics.objects.filter(product_id__in=product_ids).values_list(
            "product_id", "status", "units_28", "revenue_28"
        )
    }
    thumbs = dict(
        IgMediaAsset.objects.filter(kind=IgMediaAsset.KIND_PRODUCT, status=IgMediaAsset.STATUS_OK, key__in=[str(s) for s in sources.values()])
        .values_list("key", "pk")
    )
    info = {}
    for code, pid in links:
        entry = info.setdefault(
            code,
            {"product_ids": [], "title": None, "price": None, "thumb": None, "status": None, "units_28": None, "revenue_28": None},
        )
        entry["product_ids"].append(pid)
        entry["title"] = entry["title"] or (titles.get(pid) or "").strip() or None
        price = prices.get(pid)
        if price is not None and (entry["price"] is None or price < entry["price"]):
            entry["price"] = price
        entry["thumb"] = entry["thumb"] or thumbs.get(str(sources.get(pid)))
        if pid in metrics:
            st, u28, r28 = metrics[pid]
            if u28 is not None:
                entry["units_28"] = (entry["units_28"] or 0) + u28
            if r28 is not None:
                entry["revenue_28"] = (entry["revenue_28"] or 0) + r28
            if st and (entry["status"] is None or _STATUS_PRIORITY.get(st, 99) < _STATUS_PRIORITY.get(entry["status"], 99)):
                entry["status"] = st
    for entry in info.values():
        entry["dupes"] = len(entry["product_ids"])
    return info


def product_sales_totals(product_ids):
    """All-time total & ONLINE-only (net_units, revenue) per product_id from ProductDailySales."""
    if not product_ids:
        return {}
    rows = (
        ProductDailySales.objects.filter(product_id__in=product_ids)
        .values("product_id", "sales_line")
        .annotate(units=Sum("net_units"), revenue=Sum("revenue"))
    )
    totals = {}
    for row in rows:
        pid = row["product_id"]
        entry = totals.setdefault(
            pid,
            {"total_units": 0, "total_revenue": 0, "total_online_units": 0, "total_online_revenue": 0},
        )
        u = row["units"] or 0
        r = row["revenue"] or 0
        entry["total_units"] += u
        entry["total_revenue"] += r
        if row["sales_line"] == "ONLINE":
            entry["total_online_units"] += u
            entry["total_online_revenue"] += r
    return totals


def post_product_sales_map(posts, codes_by_post, info):
    """Batch-compute (since_post, since_post_online, total, total_online) sales per (post_id, code)."""
    if not posts:
        return {}
    all_pids = {pid for codes in codes_by_post.values() for c in codes for pid in (info.get(c) or {}).get("product_ids", [])}
    if not all_pids:
        return {}

    all_time = product_sales_totals(all_pids)
    min_day = min(local(p.published_at).date() for p in posts)
    daily_rows = list(
        ProductDailySales.objects.filter(product_id__in=all_pids, day__gte=min_day)
        .values("product_id", "day", "sales_line")
        .annotate(units=Sum("net_units"), revenue=Sum("revenue"))
    )
    by_pid = {}
    for row in daily_rows:
        by_pid.setdefault(row["product_id"], []).append(
            (row["day"], row["sales_line"] == "ONLINE", row["units"] or 0, row["revenue"] or 0)
        )

    result = {}
    for post in posts:
        pub_day = local(post.published_at).date()
        per_code = {}
        for code in codes_by_post.get(post.pk, []):
            pids = (info.get(code) or {}).get("product_ids", [])
            sp_u = sp_r = spo_u = spo_r = tot_u = tot_r = toto_u = toto_r = 0
            for pid in pids:
                at = all_time.get(pid)
                if at:
                    tot_u += at["total_units"]
                    tot_r += at["total_revenue"]
                    toto_u += at["total_online_units"]
                    toto_r += at["total_online_revenue"]
                for day, is_online, u, r in by_pid.get(pid, ()):
                    if day >= pub_day:
                        sp_u += u
                        sp_r += r
                        if is_online:
                            spo_u += u
                            spo_r += r
            per_code[code] = {
                "since_post_units": sp_u,
                "since_post_revenue": sp_r,
                "since_post_online_units": spo_u,
                "since_post_online_revenue": spo_r,
                "total_units": tot_u,
                "total_revenue": tot_r,
                "total_online_units": toto_u,
                "total_online_revenue": toto_r,
                "total_branch_units": max(0, tot_u - toto_u),
                "total_branch_revenue": max(0, tot_r - toto_r),
            }
        result[post.pk] = per_code
    return result


def classify_segment(score, saves, median_saves, since_post_units, sales_threshold):
    """4 content + sales segments: star, viral_low, hidden_gem, fix."""
    content_strong = (score is not None and score >= 1.0) or (
        saves is not None and median_saves is not None and saves >= median_saves * 1.25
    )
    sales_strong = since_post_units >= sales_threshold
    if content_strong and sales_strong:
        return "star"
    if content_strong and not sales_strong:
        return "viral_low"
    if not content_strong and sales_strong:
        return "hidden_gem"
    return "fix"


def weekly_insights(data):
    """Rule-based weekly analysis text & concise insight chips based on last 7–30 days."""
    recent = [p for p in data.posts if p.published_at >= data.now - timedelta(days=7)]
    noon, night = noon_night(data, group="reel", days=rules.MEDIAN_DAYS)
    chips = []
    sentences = []
    if noon and night and night > 0:
        ratio = round(noon / night, 1)
        if ratio >= 1.2:
            chips.append(f"🎬 ریل ظهر (۱۲–۱۵): {texts.fa(ratio)}× بازدید بیشتر")
            sentences.append(f"ریل‌های منتشرشده در ساعات ظهر ({texts.fa(ratio)}×) بازدید بالاتری نسبت به شب داشته‌اند.")
    slides = [p for p in recent_non_fresh(data) if group_of(p) == "slide"]
    reels = [p for p in recent_non_fresh(data) if group_of(p) == "reel"]
    slide_saves = _median(p.saves for p in slides)
    reel_saves = _median(p.saves for p in reels)
    if slide_saves and (not reel_saves or slide_saves >= reel_saves):
        chips.append(f"❐ اسلایدها: بیشترین سیو (میانه {texts.fa(round(slide_saves))} سیو)")
    if recent:
        best_recent = max(recent, key=lambda p: p.views or 0)
        sentences.append(f"پربازدیدترین محتوای هفته اخیر «{texts.post_name(best_recent.caption)}» با {texts.compact(best_recent.views)} بازدید بود.")
    if not sentences:
        sentences.append("بر اساس آمار هفته اخیر، انتشار منظم در ساعات اوج ظهر و معرفی مستقیم کد محصول بهترین نرخ تبدیل را می‌سازد.")
    if not chips:
        chips.append("💎 معرفی کد محصول در کپشن و استوری، نرخ خرید سایت را بالا می‌برد")
    return {"text": texts.fa(" ".join(sentences)), "chips": chips[:3]}


def products(data, since=None):
    rows = _code_rows(data, since)
    info = product_info({code for code, *_ in rows})
    all_pids = {pid for details in info.values() for pid in details["product_ids"]}
    sales_totals = product_sales_totals(all_pids)
    table = {}
    for code, position, share, post, line in rows:
        entry = table.setdefault(code, {"code": code, "posts": 0, "primary_posts": 0, "views": 0.0, "saves": 0.0,
                                        "best": None, "line": line, "last_post_at": None})
        entry["posts"] += 1
        entry["primary_posts"] += position == 0
        entry["views"] += (post.views or 0) * share
        entry["saves"] += (post.saves or 0) * share
        score = data.score(post)
        if score is not None and (entry["best"] is None or score > entry["best"]["score"]):
            entry["best"] = {"post_id": post.pk, "score": score}
        if entry["last_post_at"] is None or post.published_at > entry["last_post_at"]:
            entry["last_post_at"] = post.published_at
    matched, unmatched = [], []
    for code, entry in table.items():
        entry["views"], entry["saves"] = round(entry["views"]), round(entry["saves"])
        details = info.get(code)
        if details:
            tot_u = tot_r = toto_u = toto_r = 0
            for pid in details["product_ids"]:
                st = sales_totals.get(pid)
                if st:
                    tot_u += st["total_units"]
                    tot_r += st["total_revenue"]
                    toto_u += st["total_online_units"]
                    toto_r += st["total_online_revenue"]
            matched.append({
                **entry,
                "title": details["title"],
                "price": details["price"],
                "thumb": details["thumb"],
                "dupes": details["dupes"],
                "status": details["status"],
                "units_28": details["units_28"],
                "revenue_28": details["revenue_28"],
                "total_units": tot_u,
                "total_revenue": tot_r,
                "total_online_units": toto_u,
                "total_online_revenue": toto_r,
                "total_branch_units": max(0, tot_u - toto_u),
                "total_branch_revenue": max(0, tot_r - toto_r),
            })
        else:
            unmatched.append(entry)
    matched.sort(key=lambda row: -row["views"])
    unmatched.sort(key=lambda row: -row["views"])
    return matched, unmatched


# --- Covers and autopsy -----------------------------------------------------------------------------


def thumbs_for(posts):
    """post id → media asset id: the post's cover, else its first product's cached thumbnail, else None."""
    covers = dict(
        IgMediaAsset.objects.filter(kind=IgMediaAsset.KIND_COVER, status=IgMediaAsset.STATUS_OK, key__in=[p.shortcode for p in posts])
        .values_list("key", "pk")
    )
    firsts = dict(IgPostProduct.objects.filter(post__in=posts, position=0).values_list("post_id", "raw_code"))
    info = product_info(set(firsts.values()))
    return {p.pk: covers.get(p.shortcode) or (info.get(firsts.get(p.pk)) or {}).get("thumb") for p in posts}


def autopsy(data, post, code_count, page=None):
    """2 or 3 rule-based sentences (Phase 2 prompt §5)."""
    if data.fresh(post):
        return texts.autopsy_fresh()
    page = page or page_medians(data)
    moment = local(post.published_at)
    parts = []
    if group_of(post) == "reel" and post.skip_rate is not None:
        if post.skip_rate < rules.SKIP_TARGET:
            parts.append(texts.autopsy_skip_good(post.skip_rate, page["skip"] or rules.SKIP_TARGET))
        else:
            parts.append(texts.autopsy_skip_bad(post.skip_rate))
    elif group_of(post) == "slide" and (ratio := slide_reel_ratio(data)):
        parts.append(texts.autopsy_slide(ratio))
    if moment.hour in rules.NOON_HOURS:
        parts.append(texts.autopsy_noon(texts.clock(moment)))
    elif moment.hour in rules.NIGHT_HOURS:
        noon, night = noon_night(data)
        if noon and night and night < noon:
            parts.append(texts.autopsy_night(texts.clock(moment), round((1 - night / noon) * 100)))
    if code_count == 0:
        parts.append(texts.autopsy_brand())
    elif code_count > 2:
        parts.append(texts.autopsy_many_products(code_count))
    return " ".join(parts[:3])
