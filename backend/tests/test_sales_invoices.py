"""«فروش ← فاکتورها»: both channels in one list, branch filters, paging and access."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.sales.models import Order, PosSale, PosSaleItem, SalesLine

User = get_user_model()
URL = "/api/sales/invoices/"
TEHRAN = ZoneInfo("Asia/Tehran")


def _client(role="super_admin", name=""):
    user = User.objects.create_user(username=f"inv_{role}{name}", password="secret-pass", role=role)
    client = APIClient()
    client.force_login(user)
    return client


def _sale(
    source_id,
    *,
    line=SalesLine.SARI,
    cashier_source_id=53,
    cashier_name="حدیث عمران - ساری",
    day=(2026, 11, 10),
    hour=12,
    minute=0,
    sale_type="sell",
    items=1,
    cancelled=False,
    confirmed="",
    tracking_code="",
):
    sale = PosSale.objects.create(
        source_id=source_id,
        store_source_id={"SARI": 3, "GORGAN": 2}.get(line, 3),
        sales_line=line,
        type=sale_type,
        confirmed=confirmed,
        is_cancelled=cancelled,
        tracking_code=tracking_code,
        cashier_source_id=cashier_source_id,
        cashier_name=cashier_name,
        cash_amount=100_000,
        snappay_cashier_amount=50_000,
        created_at=datetime(*day, hour, minute, tzinfo=TEHRAN),
    )
    for index in range(items):
        PosSaleItem.objects.create(
            source_id=source_id * 10 + index,
            pos_sale=sale,
            quantity=1,
            amount=100_000,
            type="sell",
        )
    return sale


def _order(source_id, *, day=(2026, 11, 10), hour=13, status="delivered", items=2, amount=2_400_000, receiver="سارا"):
    return Order.objects.create(
        source_id=source_id,
        status=status,
        receiver=receiver,
        total_amount=amount,
        items_count=items,
        created_at=datetime(*day, hour, tzinfo=TEHRAN),
    )


@pytest.mark.django_db
def test_invoices_merge_every_branch_and_the_online_channel_newest_first():
    _sale(1, hour=10)
    _sale(2, line=SalesLine.GORGAN, hour=11, cashier_source_id=52, cashier_name="شهرزاد ساداتی-گرگان")
    _order(9, hour=15)

    payload = _client().get(URL, {"from": "2026-11-10", "to": "2026-11-10"}).json()

    assert payload["branch"] == "all"
    assert payload["total"] == 3
    assert [row["key"] for row in payload["results"]] == ["online-9", "pos-2", "pos-1"]

    online, gorgan, sari = payload["results"]
    assert online["channel"] == "online" and online["line"] == "ONLINE"
    assert online["kind"] == "سفارش آنلاین"
    assert online["state"] == "ارسال شده"
    assert online["amount"] == 2_400_000 and online["amount_note"] == "مبلغ سفارش"
    assert online["party"] == "سارا"
    assert gorgan["cashier_name"] == "شهرزاد ساداتی-گرگان"
    assert gorgan["amount"] == 150_000 and gorgan["amount_note"] == "پرداختی"
    assert gorgan["kind"] == "فروش"
    assert sari["items"] == 1


@pytest.mark.django_db
def test_invoices_filter_by_branch_and_online_only():
    _sale(1)
    _sale(2, line=SalesLine.GORGAN)
    _order(9)

    client = _client()
    sari = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "branch": "SARI"}).json()
    assert [row["key"] for row in sari["results"]] == ["pos-1"]

    online = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "branch": "ONLINE"}).json()
    assert [row["key"] for row in online["results"]] == ["online-9"]
    assert online["cashiers"] == []


@pytest.mark.django_db
def test_invoices_filter_by_cashier_type_and_search():
    _sale(1)
    _sale(2, cashier_source_id=52, cashier_name="شهرزاد ساداتی-ساری")
    _sale(3, sale_type="refund", tracking_code="ABC-77")
    _order(9, receiver="مریم احمدی")

    client = _client()
    params = {"from": "2026-11-10", "to": "2026-11-10"}

    by_cashier = client.get(URL, {**params, "cashier": "52"}).json()
    assert [row["key"] for row in by_cashier["results"]] == ["pos-2"]

    refunds = client.get(URL, {**params, "type": "refund"}).json()
    assert [row["key"] for row in refunds["results"]] == ["pos-3"]

    by_number = client.get(URL, {**params, "q": "9"}).json()
    assert [row["key"] for row in by_number["results"]] == ["online-9"]

    by_tracking = client.get(URL, {**params, "q": "abc"}).json()
    assert [row["key"] for row in by_tracking["results"]] == ["pos-3"]

    by_name = client.get(URL, {**params, "q": "مریم"}).json()
    assert [row["key"] for row in by_name["results"]] == ["online-9"]


@pytest.mark.django_db
def test_invoices_page_size_is_capped_and_pages_do_not_overlap_across_channels():
    for index in range(1, 6):
        _sale(index, hour=index + 8)
        _order(100 + index, hour=index + 14)

    client = _client()
    params = {"from": "2026-11-10", "to": "2026-11-10", "per_page": "4"}
    page_one = client.get(URL, params).json()
    page_two = client.get(URL, {**params, "page": "2"}).json()
    page_three = client.get(URL, {**params, "page": "3"}).json()
    huge = client.get(URL, {**params, "per_page": "500"}).json()

    assert page_one["total"] == 10 and page_one["pages"] == 3
    assert [row["key"] for row in page_one["results"]] == ["online-105", "online-104", "online-103", "online-102"]
    assert [row["key"] for row in page_two["results"]] == ["online-101", "pos-5", "pos-4", "pos-3"]
    assert [row["key"] for row in page_three["results"]] == ["pos-2", "pos-1"]
    assert huge["per_page"] == 50


@pytest.mark.django_db
def test_invoices_reject_bad_input_and_keep_store_floor_staff_out():
    _sale(1)
    client = _client()

    assert client.get(URL, {"from": "not-a-date"}).status_code == 400
    assert client.get(URL, {"branch": "CAPRI2"}).status_code == 400
    assert client.get(URL, {"type": "exchange"}).status_code == 400
    assert client.get(URL, {"cashier": "حدیث"}).status_code == 400
    assert _client("store_staff", "x").get(URL).status_code == 403
    assert _client("sales_agent", "y").get(URL).status_code == 403
    assert _client("analyst", "z").get(URL).status_code == 200


@pytest.mark.django_db
def test_invoices_default_to_the_last_seven_days():
    _sale(1, day=(2026, 1, 1))
    payload = _client().get(URL, {"to": "2026-11-10"}).json()
    assert payload["from"] == "2026-11-04"
    assert payload["total"] == 0
