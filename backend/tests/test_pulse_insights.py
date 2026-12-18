from datetime import timedelta

import pytest
from django.utils import timezone

from apps.products.models import CentralStock, Product
from apps.pulse import insights, sync
from apps.pulse.captions import normalize_title, parse_codes
from apps.pulse.models import IgAccount, IgAccountDaily, IgPost, IgPostProduct, IgPostSnapshot, IgProductCode, IgStory


def test_parse_codes_matches_carousel_product_by_normalized_title():
    title_index = {normalize_title("کت لامر یقه ایستاده زنانه 8504 | الینور"): "8504"}
    caption = (
        "اسلاید اول: کت لامر یقه ایستاده زنانه\n"
        "قیمت: 1,450,000 تومان\n"
        "شلوار جین مام استایل\n"
        "کدمحصول: 1122\n"
        "قیمت: ۹۸۰,۰۰۰"
    )
    found = parse_codes(caption, title_index=title_index)
    assert [row.code for row in found] == ["8504", "1122"]
    assert found[0].price == 1450000
    assert found[1].price == 980000


@pytest.mark.django_db
def test_insights_payload_runs_cleanly_with_stories_velocity_and_format_lab():
    now = timezone.now()
    acc = IgAccount.objects.create(handle="elinor_boutique", zernio_account_id="acc-1")
    prod = Product.objects.create(source_id=9001, title="کت لامر یقه ایستاده زنانه 8504 | الینور")
    IgProductCode.objects.create(code="8504", product=prod, title=prod.title)
    CentralStock.objects.create(variant_id=99001, product_id=prod.pk, balance=3, fetched_at=now)

    # Baseline older posts at age 1
    for idx in range(3):
        p = IgPost.objects.create(
            account=acc,
            shortcode=f"OLD{idx}",
            url=f"https://instagram.com/p/OLD{idx}/",
            product_type="REELS",
            media="video",
            published_at=now - timedelta(days=10 + idx),
            views=1000,
            duration_s=20,
            skip_rate=62.0,
            avg_watch_ms=11000,
            is_brand_content=False,
        )
        IgPostSnapshot.objects.create(post=p, date=timezone.localtime(p.published_at).date() + timedelta(days=1), views=1000)

    # Accelerating recent post
    viral = IgPost.objects.create(
        account=acc,
        shortcode="VIRAL1",
        url="https://instagram.com/p/VIRAL1/",
        product_type="REELS",
        media="video",
        published_at=now - timedelta(days=1),
        caption="کت لامر یقه ایستاده زنانه",
        views=3000,
        duration_s=22,
        is_brand_content=False,
    )
    IgPostProduct.objects.create(post=viral, position=0, raw_code="8504", raw_line="کت لامر یقه ایستاده زنانه", caption_price=1450000)
    IgAccountDaily.objects.create(account=acc, date=timezone.localdate(), reach=5000, profile_views=250, link_taps=40, follows=12, unfollows=2)
    IgStory.objects.create(account=acc, ig_media_id="ST1", media_type="video", caption="کت لامر یقه ایستاده زنانه", published_at=now - timedelta(hours=4), views=1200, reach=1100, codes=["8504"])

    payload = insights.insights_payload(now=now)
    assert payload["funnel"]["current"]["link_taps"] == 40
    assert payload["stories"]["total_stories"] == 1
    assert payload["velocity"][0]["post_id"] == viral.pk
    assert payload["velocity"][0]["low_stock"] is True
    assert payload["format_lab"]["durations"][1]["count"] == 3
