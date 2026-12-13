"""«پورسانت صندوق»: staff linked to Elinor cashiers, invoice counting and access."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.sales.models import PosSale, SalesLine
from apps.store_map.models import StoreCommissionLine, StoreCommissionStaff

User = get_user_model()
TEHRAN = ZoneInfo("Asia/Tehran")
STAFF_URL = "/api/store-map/commission/staff/"
SHIFTS_URL = "/api/store-map/commission/shifts/"
REPORT_URL = "/api/store-map/commission/cashier-report/"
CASHIERS_URL = "/api/store-map/commission/cashiers/"


def _client(role, suffix=""):
    user = User.objects.create_user(username=f"cash_{role}{suffix}", password="secret-pass", role=role)
    client = APIClient()
    client.force_login(user)
    return client


def _sale(sale_id, cashier_id, at_dt, *, cashier_name="", line=SalesLine.SARI, sale_type="sell",
          cancelled=False, deleted_at=None):
    return PosSale.objects.create(
        source_id=sale_id,
        store_source_id=3,
        sales_line=line,
        type=sale_type,
        cashier_source_id=cashier_id,
        cashier_name=cashier_name,
        is_cancelled=cancelled,
        deleted_at=deleted_at,
        created_at=at_dt,
    )


@pytest.fixture
def env(db):
    # Cashiers must exist on real invoices so the staff form can validate them.
    _sale(1, 7, datetime(2026, 12, 1, 10, 0, tzinfo=TEHRAN), cashier_name="حدیث عمران")
    _sale(2, 8, datetime(2026, 12, 1, 10, 0, tzinfo=TEHRAN), cashier_name="شهرزاد ساداتی")
    return {}


def _shift(manager, *staff, day="2026-12-02", hour_from="09:00", hour_to="22:00"):
    """One PUT for the whole day: save_shifts replaces every shift of that branch+date."""
    return manager.put(
        SHIFTS_URL,
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {
                    "staff_id": member.id,
                    "hour_from": hour_from,
                    "hour_to": hour_to,
                    "is_warehouse": True,
                    "line_allocations": [],
                    "rack_ids": [],
                    "use_staff_lines": False,
                }
                for member in staff
            ],
        },
        format="json",
    )


def test_staff_stores_cashiers(env):
    manager = _client(User.ROLE_MANAGER)

    created = manager.post(
        STAFF_URL,
        {"name": "حدیث", "branch": SalesLine.SARI, "line_ids": [], "cashier_ids": [7, 8]},
        format="json",
    )
    assert created.status_code == 201
    body = created.json()
    assert body["cashier_ids"] == [7, 8]
    assert [row["name"] for row in body["cashiers"]] == ["حدیث عمران", "شهرزاد ساداتی"]
    # The old Toman/multiplier field is gone from the payload and the response: the invoice count is the commission.
    assert "cashier_rate" not in body

    # A staff member may be cashier-only (no rack line) — racks still work for others.
    unknown = manager.post(
        STAFF_URL,
        {"name": "نامعتبر", "branch": SalesLine.SARI, "line_ids": [], "cashier_ids": [9999]},
        format="json",
    )
    assert unknown.status_code == 400

    empty = manager.post(STAFF_URL, {"name": "خالی", "branch": SalesLine.SARI, "line_ids": []}, format="json")
    assert empty.status_code == 400

    line = StoreCommissionLine.objects.create(name="مانتو")
    both = manager.post(
        STAFF_URL,
        {
            "name": "مریم",
            "branch": SalesLine.SARI,
            "line_ids": [line.id],
            "cashier_ids": [7],
        },
        format="json",
    )
    assert both.status_code == 201
    assert both.json()["line_ids"] == [line.id]

    listed = manager.get(STAFF_URL).json()["results"]
    assert {row["name"] for row in listed} == {"حدیث", "مریم"}
    staff_cashier = _client(User.ROLE_SALES_STAFF, "ro")
    assert staff_cashier.get(STAFF_URL).status_code == 200
    assert (
        staff_cashier.post(
            STAFF_URL,
            {"name": "x", "branch": "", "line_ids": [], "cashier_ids": [7]},
            format="json",
        ).status_code
        == 403
    )


def test_cashier_commission_counts_only_qualifying_invoices_inside_shift(env):
    manager = _client(User.ROLE_MANAGER)
    staff = StoreCommissionStaff.objects.create(name="مریم", branch=SalesLine.SARI, cashier_ids=[7], cashier_rate=2500)
    assert _shift(manager, staff).status_code == 200

    # Counted: three qualifying invoices by cashier 7 inside the shift.
    _sale(11, 7, datetime(2026, 12, 2, 10, 0, tzinfo=TEHRAN))
    _sale(12, 7, datetime(2026, 12, 2, 11, 30, tzinfo=TEHRAN), sale_type="both")
    _sale(13, 7, datetime(2026, 12, 2, 21, 59, tzinfo=TEHRAN))
    # Excluded: outside the shift, cashier not linked, cancelled, deleted, refund-only, another branch.
    _sale(14, 7, datetime(2026, 12, 2, 8, 30, tzinfo=TEHRAN))
    _sale(15, 8, datetime(2026, 12, 2, 12, 0, tzinfo=TEHRAN))
    _sale(16, 7, datetime(2026, 12, 2, 12, 30, tzinfo=TEHRAN), cancelled=True)
    _sale(17, 7, datetime(2026, 12, 2, 13, 0, tzinfo=TEHRAN), deleted_at=datetime(2026, 12, 2, 14, 0, tzinfo=TEHRAN))
    _sale(18, 7, datetime(2026, 12, 2, 13, 30, tzinfo=TEHRAN), sale_type="refund")
    _sale(19, 7, datetime(2026, 12, 2, 14, 0, tzinfo=TEHRAN), line=SalesLine.GORGAN)

    report = manager.get(REPORT_URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02"}).json()
    assert report["summary"]["invoices"] == 3
    assert report["summary"]["commission"] == 7500
    assert report["summary"]["staff_count"] == 1
    row = report["staff_rows"][0]
    assert row["staff_id"] == staff.id
    assert row["invoices"] == 3
    assert row["cashier_rate"] == 2500.0
    assert row["commission"] == 7500
    assert row["by_cashier"][0]["name"] == "حدیث عمران"
    assert row["by_cashier"][0]["invoices"] == 3

    windowed = manager.get(
        REPORT_URL,
        {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "hour_from": "11:00", "hour_to": "12:00"},
    ).json()
    assert windowed["summary"]["invoices"] == 1
    assert windowed["summary"]["commission"] == 2500

    # Rates endpoint saves cashier_rate alongside line rates.
    rates_res = manager.put(
        "/api/store-map/commission/rates/",
        {"rates": [], "cashier_rates": [{"staff_id": staff.id, "rate": 3000}]},
        format="json",
    )
    assert rates_res.status_code == 200
    assert rates_res.json()["staff"][0]["cashier_rate"] == 3000.0


def test_shared_cashier_is_credited_to_one_staff(env):
    manager = _client(User.ROLE_MANAGER)
    first = StoreCommissionStaff.objects.create(name="زهرا", branch=SalesLine.SARI, cashier_ids=[7])
    second = StoreCommissionStaff.objects.create(name="سارا", branch=SalesLine.SARI, cashier_ids=[7])
    assert _shift(manager, first, second).status_code == 200

    _sale(21, 7, datetime(2026, 12, 2, 10, 0, tzinfo=TEHRAN))

    report = manager.get(REPORT_URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02"}).json()
    assert report["summary"]["invoices"] == 1
    # Same shift window: the lower staff id owns the invoice, so it is never counted twice.
    assert [row["name"] for row in report["staff_rows"]] == ["زهرا"]

    # Narrowed to the other owner: attribution already went to the first one, so the row honestly shows zero.
    filtered = manager.get(
        REPORT_URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02", "staff_id": second.id}
    ).json()
    assert filtered["summary"]["invoices"] == 0
    assert filtered["staff_rows"] == []
    assert [row["name"] for row in filtered["cashiers"]] == ["حدیث عمران"]


def test_cashier_report_needs_a_shift(env):
    manager = _client(User.ROLE_MANAGER)
    StoreCommissionStaff.objects.create(name="سارا", branch=SalesLine.SARI, cashier_ids=[7])
    _sale(31, 7, datetime(2026, 12, 2, 10, 0, tzinfo=TEHRAN))

    report = manager.get(REPORT_URL, {"branch": "SARI", "from": "2026-12-02", "to": "2026-12-02"}).json()
    assert report["summary"]["invoices"] == 0
    assert report["staff_rows"] == []
    assert [row["name"] for row in report["cashiers"]] == ["حدیث عمران"]


@pytest.mark.parametrize(
    "role,expected",
    [
        (User.ROLE_MANAGER, 200),
        (User.ROLE_SALES_STAFF, 200),
        (User.ROLE_SUPER_ADMIN, 200),
        (User.ROLE_STORE_STAFF, 403),
        (User.ROLE_SALES_AGENT, 403),
    ],
)
def test_cashier_report_and_cashier_list_access(env, role, expected):
    client = _client(role)
    assert client.get(REPORT_URL, {"branch": "SARI"}).status_code == expected
    assert client.get(CASHIERS_URL).status_code == expected


def test_bad_branch_is_rejected(env):
    manager = _client(User.ROLE_MANAGER)
    assert manager.get(REPORT_URL, {"branch": "CAPRI"}).status_code == 400
