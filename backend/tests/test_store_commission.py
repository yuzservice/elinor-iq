"""Store commission («فروشگاه ← پورسانت»): access matrix, Tehran hour slicing, branch isolation, multi-category shares."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APIClient

from apps.customers.models import Customer, InternalAccount
from apps.products.models import Category, Product, ProductCategory
from apps.sales.models import Order, OrderItem, PosSale, PosSaleItem, SalesLine

User = get_user_model()
URL = "/api/store-map/commission/"
TEHRAN = ZoneInfo("Asia/Tehran")


def _client(role, name=""):
    user = User.objects.create_user(username=f"comm_{role}{name}", password="secret-pass", role=role)
    client = APIClient()
    client.force_login(user)
    return client


def _sale(line, local_dt, product, qty=1, *, sale_type="sell", item_type="sell", cancelled=False, deleted_at=None,
          item_deleted=None, customer=None, sid=1):
    sale = PosSale.objects.create(
        source_id=sid,
        store_source_id={"SARI": 3, "GORGAN": 2, "CAPRI": 4}.get(line, 3),
        sales_line=line,
        type=sale_type,
        is_cancelled=cancelled,
        deleted_at=deleted_at,
        customer=customer,
        created_at=local_dt,
    )
    PosSaleItem.objects.create(
        source_id=sid * 10,
        pos_sale=sale,
        product=product,
        quantity=qty,
        amount=1_000_000,
        type=item_type,
        deleted_at=item_deleted,
    )
    return sale


@pytest.fixture
def fixture_data(db):
    root = Category.objects.create(source_id=1, title="لباس زنانه", status=True)
    sub_blouse = Category.objects.create(source_id=11, title="شومیز", parent=root, status=True)
    sub_vest = Category.objects.create(source_id=12, title="وست", parent=root, status=True)
    trend = Category.objects.create(source_id=41, title="رنگ چری", status=True)

    p_vest = Product.objects.create(source_id=101, title="وست جین زنانه ۷۵۵۶ | الینور", status="available")
    ProductCategory.objects.create(product=p_vest, category=sub_vest)
    ProductCategory.objects.create(product=p_vest, category=trend)  # multi-category product

    p_blouse = Product.objects.create(source_id=102, title="شومیز کرم ۴۳۱۹ | الینور", status="available")
    ProductCategory.objects.create(product=p_blouse, category=sub_blouse)

    p_bag = Product.objects.create(source_id=103, title="کیف دوشی ۳۱۰۴ | الینور", status="available")
    ProductCategory.objects.create(product=p_bag, category=trend)

    return {
        "root": root,
        "sub_blouse": sub_blouse,
        "sub_vest": sub_vest,
        "trend": trend,
        "vest": p_vest,
        "blouse": p_blouse,
        "bag": p_bag,
    }


COMMISSION_ROLES = {
    User.ROLE_SUPER_ADMIN: 200,
    User.ROLE_ADMIN: 200,
    User.ROLE_MANAGER: 200,
    User.ROLE_SALES_STAFF: 200,
    User.ROLE_ANALYST: 200,
    User.ROLE_STAFF: 200,
    User.ROLE_STORE_STAFF: 403,
    User.ROLE_SALES_AGENT: 403,
    User.ROLE_CONTENT: 403,
}


@pytest.mark.parametrize("role,expected", list(COMMISSION_ROLES.items()))
def test_commission_role_access(db, role, expected):
    client = _client(role)
    resp = client.get(URL)
    assert resp.status_code == expected
    me = client.get("/api/auth/me/").data
    assert me["store_commission"] is (expected == 200)


def test_commission_tehran_hour_slices_and_shifts(fixture_data):
    client = _client(User.ROLE_MANAGER)
    vest, blouse = fixture_data["vest"], fixture_data["blouse"]

    # Morning shift (10:15) vs exact shift boundary (16:00:00) vs late night (23:59:30)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 10, 15, tzinfo=TEHRAN), blouse, qty=2, sid=1)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 16, 0, 0, tzinfo=TEHRAN), vest, qty=3, sid=2)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 23, 59, 30, tzinfo=TEHRAN), vest, qty=1, sid=3)
    # Different branch and hidden/online lines must never bleed into SARI
    _sale(SalesLine.GORGAN, datetime(2026, 12, 2, 17, 0, tzinfo=TEHRAN), vest, qty=5, sid=4)
    _sale("CAPRI", datetime(2026, 12, 2, 17, 0, tzinfo=TEHRAN), vest, qty=9, sid=5)

    cust = Customer.objects.create(source_id=99, mobile="09110000099")
    online = Order.objects.create(source_id=77, customer=cust, status="delivered", total_amount=1_000_000,
                                  created_at=datetime(2026, 12, 2, 17, 0, tzinfo=TEHRAN))
    OrderItem.objects.create(source_id=770, order=online, product=vest, quantity=4, amount=250_000, status=1)

    morning = client.get(URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "hour_from": "09:00", "hour_to": "16:00"}).data
    assert morning["total"]["units"] == 2
    assert [r["id"] for r in morning["results"]] == [blouse.id]

    evening = client.get(URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "hour_from": "16:00", "hour_to": "22:30"}).data
    assert evening["total"]["units"] == 3
    assert [r["id"] for r in evening["results"]] == [vest.id]

    full_day = client.get(URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "hour_from": "00:00", "hour_to": "24:00"}).data
    assert full_day["total"]["units"] == 6

    persian_hours = client.get(URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "hour_from": "۱۶:۰۰", "hour_to": "۲۲:۳۰"}).data
    assert persian_hours["total"]["units"] == 3

    zero_window = client.get(URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "hour_from": "16:00", "hour_to": "16:00"}).data
    assert zero_window["total"]["units"] == 0 and zero_window["results"] == []

    all_branches = client.get(URL, {"branch": "ALL", "from": "2026-12-02", "to": "2026-12-02"}).data
    assert all_branches["total"]["units"] == 11

    assert client.get(URL, {"branch": "CAPRI"}).status_code == 400
    assert client.get(URL, {"branch": "ONLINE"}).status_code == 400


def test_commission_multi_category_shares_and_returns(fixture_data):
    client = _client(User.ROLE_SUPER_ADMIN)
    root, sub_blouse, sub_vest, trend = (
        fixture_data["root"],
        fixture_data["sub_blouse"],
        fixture_data["sub_vest"],
        fixture_data["trend"],
    )
    vest, blouse, bag = fixture_data["vest"], fixture_data["blouse"], fixture_data["bag"]

    # vest is in BOTH sub_vest AND trend; bag is only in trend; blouse is in sub_blouse
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 18, 0, tzinfo=TEHRAN), vest, qty=4, sid=10)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 18, 30, tzinfo=TEHRAN), vest, qty=1, sale_type="refund", item_type="refund", sid=11)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 19, 0, tzinfo=TEHRAN), bag, qty=2, sid=12)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 19, 30, tzinfo=TEHRAN), blouse, qty=5, sid=13)
    # Cancelled and deleted rows ignored
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 20, 0, tzinfo=TEHRAN), vest, qty=8, cancelled=True, sid=14)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 20, 30, tzinfo=TEHRAN), vest, qty=8, item_deleted=datetime(2026, 12, 2, 21, 0, tzinfo=TEHRAN), sid=15)

    # Selecting sub_vest + trend: vest counts once in total, and counts in BOTH selected categories
    resp = client.get(URL, {
        "branch": "SARI",
        "from": "2026-12-02",
        "to": "2026-12-02",
        "category_ids": f"{sub_vest.id},{trend.id}",
    }).data
    assert resp["total"] == {"units": 5, "sold": 6, "returned": 1, "products": 2}
    cat_units = {c["id"]: c["units"] for c in resp["categories"]}
    assert cat_units == {sub_vest.id: 3, trend.id: 5}
    vest_row = next(r for r in resp["results"] if r["id"] == vest.id)
    assert vest_row["sold"] == 4 and vest_row["returned"] == 1 and vest_row["units"] == 3
    assert {c["id"] for c in vest_row["categories"]} == {sub_vest.id, trend.id}

    # Selecting parent category (root) resolves subtree (sub_blouse + sub_vest)
    parent_resp = client.get(URL, {
        "branch": "SARI",
        "from": "2026-12-02",
        "to": "2026-12-02",
        "category_ids": str(root.id),
    }).data
    assert parent_resp["total"]["units"] == 8
    assert {r["id"] for r in parent_resp["results"]} == {vest.id, blouse.id}


@override_settings(PRODUCTS_EXCLUDE_INTERNAL_SALES=True)
def test_commission_respects_internal_account_setting(fixture_data):
    client = _client(User.ROLE_ADMIN)
    vest = fixture_data["vest"]
    staff = Customer.objects.create(source_id=501, mobile="09115555555")
    InternalAccount.objects.create(customer=staff, kind="desk")

    _sale(SalesLine.SARI, datetime(2026, 12, 2, 18, 0, tzinfo=TEHRAN), vest, qty=3, customer=staff, sid=20)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 18, 10, tzinfo=TEHRAN), vest, qty=2, sid=21)

    data = client.get(URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02"}).data
    assert data["total"]["units"] == 2


LINES_URL = "/api/store-map/commission/lines/"
STAFF_URL = "/api/store-map/commission/staff/"

MANAGE_ROLES = {
    User.ROLE_SUPER_ADMIN: (200, 201),
    User.ROLE_ADMIN: (200, 201),
    User.ROLE_MANAGER: (200, 201),
    User.ROLE_SALES_STAFF: (200, 403),
    User.ROLE_ANALYST: (200, 403),
    User.ROLE_STAFF: (200, 403),
    User.ROLE_STORE_STAFF: (403, 403),
    User.ROLE_SALES_AGENT: (403, 403),
    User.ROLE_CONTENT: (403, 403),
}


@pytest.mark.parametrize("role,expected", list(MANAGE_ROLES.items()))
def test_lines_and_staff_management_roles(fixture_data, role, expected):
    client = _client(role, "_mgmt")
    read_code, write_code = expected
    assert client.get(LINES_URL).status_code == read_code
    assert client.get(STAFF_URL).status_code == read_code
    created = client.post(LINES_URL, {"name": f"لاین {role}", "category_ids": [fixture_data["sub_vest"].id]}, format="json")
    assert created.status_code == write_code
    assert client.get("/api/auth/me/").data["store_commission_manage"] is (write_code == 201)


def test_lines_and_staff_crud_and_report_integration(fixture_data):
    manager = _client(User.ROLE_MANAGER, "_lead")
    sub_vest = fixture_data["sub_vest"]
    trend = fixture_data["trend"]
    vest, bag = fixture_data["vest"], fixture_data["bag"]

    # Create two lines: L1 = sub_vest, L2 = trend (vest is in BOTH categories!)
    r1 = manager.post(LINES_URL, {"name": "لاین وست", "category_ids": [sub_vest.id]}, format="json")
    r2 = manager.post(LINES_URL, {"name": "لاین ترند", "category_ids": [trend.id]}, format="json")
    assert r1.status_code == 201 and r2.status_code == 201
    l1, l2 = r1.data["id"], r2.data["id"]

    # Validation: duplicate name rejected; empty categories allowed (rack-only lines)
    assert manager.post(LINES_URL, {"name": "لاین وست", "category_ids": [sub_vest.id]}, format="json").status_code == 400
    empty_cat = manager.post(LINES_URL, {"name": "بدون دسته", "category_ids": []}, format="json")
    assert empty_cat.status_code == 201
    assert manager.delete(f"{LINES_URL}{empty_cat.data['id']}/").status_code == 204

    # Create staff member working in SARI on BOTH lines
    s_res = manager.post(STAFF_URL, {"name": "سارا محمدی", "branch": "SARI", "line_ids": [l1, l2]}, format="json")
    assert s_res.status_code == 201
    staff_id = s_res.data["id"]
    assert manager.post(STAFF_URL, {"name": "سارا محمدی", "branch": "SARI", "line_ids": [l1]}, format="json").status_code == 400
    assert manager.post(STAFF_URL, {"name": "نامعتبر", "branch": "ONLINE", "line_ids": [l1]}, format="json").status_code == 400

    _sale(SalesLine.SARI, datetime(2026, 12, 2, 18, 0, tzinfo=TEHRAN), vest, qty=4, sid=30)
    _sale(SalesLine.SARI, datetime(2026, 12, 2, 19, 0, tzinfo=TEHRAN), bag, qty=2, sid=31)
    _sale(SalesLine.GORGAN, datetime(2026, 12, 2, 19, 0, tzinfo=TEHRAN), vest, qty=9, sid=32)

    # Selecting staff auto-defaults branch to SARI and reports per-line shares without double-counting total
    rep = manager.get(URL, {"staff_id": staff_id, "from": "2026-12-02", "to": "2026-12-02"}).data
    assert rep["branch"] == "SARI"
    assert rep["staff"]["name"] == "سارا محمدی"
    assert rep["total"]["units"] == 6
    assert {row["id"]: row["units"] for row in rep["lines"]} == {l1: 4, l2: 6}

    # Deleting a line clears it from staff and allows name reuse
    assert manager.delete(f"{LINES_URL}{l2}/").status_code == 204
    staff_after = manager.get(STAFF_URL).data["results"][0]
    assert staff_after["line_ids"] == [l1]
    assert manager.post(LINES_URL, {"name": "لاین ترند", "category_ids": [trend.id]}, format="json").status_code == 201
    assert manager.delete(f"{STAFF_URL}{staff_id}/").status_code == 204
    assert manager.get(STAFF_URL).data["results"] == []
