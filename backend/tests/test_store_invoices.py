"""/api/store-map/invoices/: branch isolation, filters, paging and access."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.sales.models import PosSale, PosSaleItem, SalesLine

User = get_user_model()
URL = "/api/store-map/invoices/"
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
    sale_type="sell",
    items=1,
    cancelled=False,
    tracking_code="",
):
    sale = PosSale.objects.create(
        source_id=source_id,
        store_source_id={"SARI": 3, "GORGAN": 2}.get(line, 3),
        sales_line=line,
        type=sale_type,
        is_cancelled=cancelled,
        tracking_code=tracking_code,
        cashier_source_id=cashier_source_id,
        cashier_name=cashier_name,
        cash_amount=100_000,
        snappay_cashier_amount=50_000,
        created_at=datetime(*day, hour, 0, tzinfo=TEHRAN),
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


@pytest.mark.django_db
def test_invoices_are_branch_scoped_newest_first_with_cashier_and_tenders():
    _sale(1, hour=10)
    _sale(2, hour=14, cashier_source_id=52, cashier_name="شهرزاد ساداتی-ساری", items=2)
    _sale(3, line=SalesLine.GORGAN)

    response = _client().get(URL, {"from": "2026-11-10", "to": "2026-11-10"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 2
    assert [row["id"] for row in payload["results"]] == [2, 1]
    first = payload["results"][0]
    assert first["cashier_name"] == "شهرزاد ساداتی-ساری"
    assert first["items"] == 2
    assert first["paid"] == 150_000
    assert first["tenders"]["snappay_cashier_amount"] == 50_000
    assert sorted(option["id"] for option in payload["cashiers"]) == [52, 53]


@pytest.mark.django_db
def test_invoices_filter_by_cashier_type_and_invoice_number():
    _sale(1)
    _sale(2, cashier_source_id=52, cashier_name="شهرزاد ساداتی-ساری")
    _sale(3, sale_type="refund", tracking_code="ABC-77")

    client = _client()
    by_cashier = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "cashier": "52"}).json()
    assert [row["id"] for row in by_cashier["results"]] == [2]

    refunds = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "type": "refund"}).json()
    assert [row["id"] for row in refunds["results"]] == [3]

    by_number = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "q": "1"}).json()
    assert [row["id"] for row in by_number["results"]] == [1]

    by_tracking = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "q": "abc"}).json()
    assert [row["id"] for row in by_tracking["results"]] == [3]


@pytest.mark.django_db
def test_invoices_page_size_is_capped_and_pages_do_not_overlap():
    for index in range(1, 8):
        _sale(index, hour=index + 8)

    client = _client()
    page_one = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "per_page": "2"}).json()
    page_two = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "per_page": "2", "page": "2"}).json()
    huge = client.get(URL, {"from": "2026-11-10", "to": "2026-11-10", "per_page": "500"}).json()

    assert page_one["pages"] == 4 and page_one["total"] == 7
    assert [row["id"] for row in page_one["results"]] == [7, 6]
    assert [row["id"] for row in page_two["results"]] == [5, 4]
    assert huge["per_page"] == 50


@pytest.mark.django_db
def test_invoices_reject_bad_input_and_hide_themselves_from_other_roles():
    _sale(1)
    client = _client()

    assert client.get(URL, {"from": "not-a-date"}).status_code == 400
    assert client.get(URL, {"branch": "ONLINE"}).status_code == 400
    assert client.get(URL, {"type": "exchange"}).status_code == 400
    assert client.get(URL, {"cashier": "حدیث"}).status_code == 400
    assert _client("sales_agent", "x").get(URL).status_code == 403


@pytest.mark.django_db
def test_invoices_default_to_the_last_seven_days():
    _sale(1, day=(2026, 1, 1))
    payload = _client().get(URL, {"to": "2026-11-10"}).json()
    assert payload["from"] == "2026-11-04"
    assert payload["total"] == 0
