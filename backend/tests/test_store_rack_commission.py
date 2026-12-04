"""Rack-based store commission: shifts, (staff x line) rates, chronological SlotProductHistory attribution, warehouse fallback, and manual overrides."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.products.models import Category, Product, ProductCategory
from apps.sales.models import PosSale, PosSaleItem, SalesLine
from apps.store_map.models import (
    Rack,
    RackSlot,
    RackTemplate,
    SlotProductHistory,
    StoreCommissionLine,
    StoreCommissionStaff,
    StoreLayout,
)

User = get_user_model()
TEHRAN = ZoneInfo("Asia/Tehran")


def _client(role, suffix=""):
    user = User.objects.create_user(username=f"rc_{role}{suffix}", password="secret-pass", role=role)
    c = APIClient()
    c.force_login(user)
    return c, user


@pytest.fixture
def env(db):
    cat = Category.objects.create(source_id=501, title="مانتو", status=True)
    p1 = Product.objects.create(id=1001, source_id=1001, title="مانتو اول 1001")
    p2 = Product.objects.create(id=1002, source_id=1002, title="مانتو دوم 1002")
    p3 = Product.objects.create(id=1003, source_id=1003, title="مانتو انباری 1003")
    for p in (p1, p2, p3):
        ProductCategory.objects.create(product=p, category=cat)

    line = StoreCommissionLine.objects.create(name="مانتو", category_ids=[cat.id])
    staff_a = StoreCommissionStaff.objects.create(name="مریم", branch=SalesLine.SARI)
    staff_b = StoreCommissionStaff.objects.create(name="زهرا", branch=SalesLine.SARI)
    staff_wh = StoreCommissionStaff.objects.create(name="انباردار", branch=SalesLine.SARI)
    for st in (staff_a, staff_b, staff_wh):
        st.lines.add(line)

    layout = StoreLayout.objects.create(branch=SalesLine.SARI, width_cm=1200, height_cm=1000, version=1)
    tpl = RackTemplate.objects.create(layout=layout, name="خطی", kind="line", length_cm=150, arm_cm=50)
    r1 = Rack.objects.create(layout=layout, template=tpl, code="R-01", x_cm=100, y_cm=100, rotation=0)
    r2 = Rack.objects.create(layout=layout, template=tpl, code="R-02", x_cm=300, y_cm=100, rotation=0)
    s1 = RackSlot.objects.create(rack=r1, side="a", kind="full", offset_cm=0, length_cm=150)
    s2 = RackSlot.objects.create(rack=r2, side="a", kind="full", offset_cm=0, length_cm=150)

    return {
        "line": line,
        "staff_a": staff_a,
        "staff_b": staff_b,
        "staff_wh": staff_wh,
        "r1": r1,
        "r2": r2,
        "s1": s1,
        "s2": s2,
        "p1": p1,
        "p2": p2,
        "p3": p3,
    }


def _make_pos_sale(sale_id, item_id, product, at_dt, amount, qty=1):
    sale = PosSale.objects.create(
        source_id=sale_id,
        store_source_id=1,
        sales_line=SalesLine.SARI,
        type="sell",
        created_at=at_dt,
    )
    return PosSaleItem.objects.create(
        id=item_id,
        source_id=item_id,
        pos_sale=sale,
        product=product,
        quantity=qty,
        amount=amount,
        type="sell",
    )


@pytest.mark.django_db
def test_rack_commission_rules_midday_move_overlap_absence_warehouse_and_override(env):
    manager, user = _client(User.ROLE_SUPER_ADMIN)
    day = "2026-12-02"  # 11 Azar

    # 1. Configure per-unit rates (arbitrary numbers > 100 supported): A=1200, B=2000, Warehouse=500
    rate_resp = manager.put(
        "/api/store-map/commission/rates/",
        {
            "rates": [
                {"staff_id": env["staff_a"].id, "line_id": env["line"].id, "rate_percent": 1200},
                {"staff_id": env["staff_b"].id, "line_id": env["line"].id, "rate_percent": 2000},
                {"staff_id": env["staff_wh"].id, "line_id": env["line"].id, "rate_percent": 500},
            ]
        },
        format="json",
    )
    assert rate_resp.status_code == 200
    bad_rate = manager.put(
        "/api/store-map/commission/rates/",
        {"rates": [{"staff_id": env["staff_a"].id, "line_id": env["line"].id, "rate_percent": -10}]},
        format="json",
    )
    assert bad_rate.status_code == 400

    # 2. Configure shifts for Dec 2:
    # A: 09:00-22:00 on R-01
    # B: 14:00-22:00 on R-02
    # Warehouse: 09:00-22:00 (is_warehouse=True)
    sh_resp = manager.put(
        "/api/store-map/commission/shifts/",
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {"staff_id": env["staff_a"].id, "hour_from": "09:00", "hour_to": "22:00", "is_warehouse": False, "rack_ids": [env["r1"].id]},
                {"staff_id": env["staff_b"].id, "hour_from": "14:00", "hour_to": "22:00", "is_warehouse": False, "rack_ids": [env["r2"].id]},
                {"staff_id": env["staff_wh"].id, "hour_from": "09:00", "hour_to": "22:00", "is_warehouse": True, "rack_ids": []},
            ],
        },
        format="json",
    )
    assert sh_resp.status_code == 200
    assert len(sh_resp.json()["shifts"]) == 3

    # 3. Rack history:
    # 09:00: p1 on R-01, p2 on R-01 AND R-02
    SlotProductHistory.objects.create(slot=env["s1"], new_product=env["p1"], reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    SlotProductHistory.objects.create(slot=env["s1"], new_product=env["p2"], reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    SlotProductHistory.objects.create(slot=env["s2"], new_product=env["p2"], reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    # 13:00: p1 moves from R-01 to R-02
    SlotProductHistory.objects.create(slot=env["s1"], old_product=env["p1"], reason="clear", source="live", user=user, at=datetime(2026, 12, 2, 13, 0, tzinfo=TEHRAN))
    SlotProductHistory.objects.create(slot=env["s2"], new_product=env["p1"], reason="assign", source="live", user=user, at=datetime(2026, 12, 2, 13, 0, tzinfo=TEHRAN))

    # 4. POS Sales:
    # 11:00 p1 (1,000,000) -> 100% A (20,000)
    _make_pos_sale(9001, 8001, env["p1"], datetime(2026, 12, 2, 11, 0, tzinfo=TEHRAN), 1_000_000)
    # 15:00 p1 (1,000,000) -> 100% B (40,000)
    _make_pos_sale(9002, 8002, env["p1"], datetime(2026, 12, 2, 15, 0, tzinfo=TEHRAN), 1_000_000)
    # 11:30 p2 (1,000,000) -> B is absent at 11:30, so 100% A (20,000)
    _make_pos_sale(9003, 8003, env["p2"], datetime(2026, 12, 2, 11, 30, tzinfo=TEHRAN), 1_000_000)
    # 16:00 p2 (1,000,000) -> both A & B present at 100% -> each gets their full 100% share (1 unit each)
    _make_pos_sale(9004, 8004, env["p2"], datetime(2026, 12, 2, 16, 0, tzinfo=TEHRAN), 1_000_000)
    # 12:00 p3 (1,000,000, not on any rack) -> Warehouse (10,000), also listed in unracked_items
    item_wh = _make_pos_sale(9005, 8005, env["p3"], datetime(2026, 12, 2, 12, 0, tzinfo=TEHRAN), 1_000_000)

    rep = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day})
    assert rep.status_code == 200
    body = rep.json()
    assert body["summary"]["total_revenue"] == 5_000_000
    assert body["summary"]["racked_revenue"] == 4_000_000
    assert body["summary"]["warehouse_revenue"] == 1_000_000
    assert len(body["unracked_items"]) == 1
    assert body["unracked_items"][0]["pos_item_id"] == item_wh.id

    by_id = {r["staff_id"]: r for r in body["staff_rows"]}
    assert by_id[env["staff_a"].id]["units"] == 3.0
    assert by_id[env["staff_a"].id]["revenue_share"] == 3_000_000
    assert by_id[env["staff_a"].id]["commission"] == 3_600
    assert by_id[env["staff_b"].id]["units"] == 2.0
    assert by_id[env["staff_b"].id]["revenue_share"] == 2_000_000
    assert by_id[env["staff_b"].id]["commission"] == 4_000
    assert by_id[env["staff_wh"].id]["units"] == 1.0
    assert by_id[env["staff_wh"].id]["revenue_share"] == 1_000_000
    assert by_id[env["staff_wh"].id]["commission"] == 500

    # 5. Manual override of unracked item 8005 to Staff A -> moves 1 unit (1M) from Warehouse to A!
    ov = manager.put(f"/api/store-map/commission/overrides/{item_wh.id}/", {"staff_id": env["staff_a"].id}, format="json")
    assert ov.status_code == 200

    rep2 = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day}).json()
    by_id2 = {r["staff_id"]: r for r in rep2["staff_rows"]}
    assert rep2["summary"]["override_revenue"] == 1_000_000
    assert rep2["summary"]["warehouse_revenue"] == 0
    assert by_id2[env["staff_a"].id]["units"] == 4.0
    assert by_id2[env["staff_a"].id]["revenue_share"] == 4_000_000
    assert by_id2[env["staff_a"].id]["commission"] == 4_800
    assert env["staff_wh"].id not in by_id2


@pytest.mark.django_db
def test_rack_lines_auto_resolve_in_daily_shifts(env):
    manager, user = _client(User.ROLE_SUPER_ADMIN, "_rl")
    day = "2026-12-02"

    # Assign Rack R-01 once to Line 1; Staff A already belongs to Line 1.
    rl_resp = manager.put(
        "/api/store-map/commission/rack-lines/",
        {"branch": SalesLine.SARI, "assignments": [{"rack_id": env["r1"].id, "commission_line_id": env["line"].id}]},
        format="json",
    )
    assert rl_resp.status_code == 200
    assert rl_resp.json()["racks"][0]["commission_line_id"] == env["line"].id

    manager.put(
        "/api/store-map/commission/rates/",
        {"rates": [{"staff_id": env["staff_a"].id, "line_id": env["line"].id, "rate_percent": 1200}]},
        format="json",
    )

    # Shift uses use_staff_lines=True with NO explicit rack_ids!
    sh_resp = manager.put(
        "/api/store-map/commission/shifts/",
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {"staff_id": env["staff_a"].id, "hour_from": "09:00", "hour_to": "22:00", "is_warehouse": False, "use_staff_lines": True, "line_ids": [], "rack_ids": []},
            ],
        },
        format="json",
    )
    assert sh_resp.status_code == 200
    assert sh_resp.json()["shifts"][0]["effective_rack_count"] == 1

    SlotProductHistory.objects.create(slot=env["s1"], new_product=env["p1"], reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    _make_pos_sale(9101, 8101, env["p1"], datetime(2026, 12, 2, 11, 0, tzinfo=TEHRAN), 20_000, qty=100)

    rep = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day}).json()
    assert rep["summary"]["total_units"] == 100
    assert rep["staff_rows"][0]["staff_id"] == env["staff_a"].id
    assert rep["staff_rows"][0]["units"] == 100
    assert rep["staff_rows"][0]["commission"] == 120_000


@pytest.mark.django_db
def test_categoryless_rack_line_rate_fallback(env):
    manager, user = _client(User.ROLE_SUPER_ADMIN, "_nocat")
    day = "2026-12-02"
    # Create a rack-only line with NO categories
    line_resp = manager.post("/api/store-map/commission/lines/", {"name": "لاین ویترین", "category_ids": []}, format="json")
    assert line_resp.status_code == 201
    rack_only_line_id = line_resp.data["id"]

    # Add rack_only_line to Staff A and assign R-01 to it
    env["staff_a"].lines.add(rack_only_line_id)
    manager.put(
        "/api/store-map/commission/rack-lines/",
        {"branch": SalesLine.SARI, "assignments": [{"rack_id": env["r1"].id, "commission_line_id": rack_only_line_id}]},
        format="json",
    )
    manager.put(
        "/api/store-map/commission/rates/",
        {"rates": [{"staff_id": env["staff_a"].id, "line_id": rack_only_line_id, "rate_percent": 1500}]},
        format="json",
    )
    manager.put(
        "/api/store-map/commission/shifts/",
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {"staff_id": env["staff_a"].id, "hour_from": "09:00", "hour_to": "22:00", "is_warehouse": False, "use_staff_lines": True, "line_ids": [], "rack_ids": []},
            ],
        },
        format="json",
    )
    p_uncat = Product.objects.create(id=1099, source_id=1099, title="کالای بدون دسته 1099")
    SlotProductHistory.objects.create(slot=env["s1"], new_product=p_uncat, reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    _make_pos_sale(9201, 8201, p_uncat, datetime(2026, 12, 2, 11, 0, tzinfo=TEHRAN), 500_000, qty=2)

    rep = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day}).json()
    assert rep["staff_rows"][0]["commission"] == 3_000
    assert rep["staff_rows"][0]["by_line"][0]["line_name"] == "لاین ویترین"


@pytest.mark.django_db
def test_rack_meta_patch_code_and_category(env):
    manager, _ = _client(User.ROLE_SUPER_ADMIN, "_meta")
    resp = manager.patch(
        f"/api/store-map/racks/{env['r1'].id}/",
        {"code": "R-01-جلو", "commission_line_id": env["line"].id},
        format="json",
    )
    assert resp.status_code == 200
    assert resp.json()["code"] == "R-01-جلو"
    assert resp.json()["commission_line_id"] == env["line"].id

    # Duplicate code rejected
    dup = manager.patch(f"/api/store-map/racks/{env['r2'].id}/", {"code": "R-01-جلو"}, format="json")
    assert dup.status_code == 400


@pytest.mark.django_db
def test_shift_line_share_percent_split(env):
    manager, user = _client(User.ROLE_SUPER_ADMIN, "_sp")
    day = "2026-12-02"
    manager.put(
        "/api/store-map/commission/rack-lines/",
        {"branch": SalesLine.SARI, "assignments": [{"rack_id": env["r1"].id, "commission_line_id": env["line"].id}]},
        format="json",
    )
    manager.put(
        "/api/store-map/commission/rates/",
        {
            "rates": [
                {"staff_id": env["staff_a"].id, "line_id": env["line"].id, "rate_percent": 1000},
                {"staff_id": env["staff_b"].id, "line_id": env["line"].id, "rate_percent": 1000},
            ]
        },
        format="json",
    )
    # Staff A gets 70%, Staff B gets 30% of the same rack category
    sh_resp = manager.put(
        "/api/store-map/commission/shifts/",
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {
                    "staff_id": env["staff_a"].id,
                    "hour_from": "09:00",
                    "hour_to": "22:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": env["line"].id, "share_percent": 70}],
                    "rack_ids": [],
                },
                {
                    "staff_id": env["staff_b"].id,
                    "hour_from": "09:00",
                    "hour_to": "22:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": env["line"].id, "share_percent": 30}],
                    "rack_ids": [],
                },
            ],
        },
        format="json",
    )
    assert sh_resp.status_code == 200
    by_staff = {s["staff_id"]: s for s in sh_resp.json()["shifts"]}
    assert by_staff[env["staff_a"].id]["line_allocations"] == [{"line_id": env["line"].id, "share_percent": 70.0}]
    assert by_staff[env["staff_b"].id]["line_allocations"] == [{"line_id": env["line"].id, "share_percent": 30.0}]

    SlotProductHistory.objects.create(slot=env["s1"], new_product=env["p1"], reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    _make_pos_sale(9301, 8301, env["p1"], datetime(2026, 12, 2, 11, 0, tzinfo=TEHRAN), 100_000, qty=10)

    rep = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day}).json()
    by_id = {r["staff_id"]: r for r in rep["staff_rows"]}
    assert by_id[env["staff_a"].id]["units"] == 7
    assert by_id[env["staff_a"].id]["commission"] == 7_000
    assert by_id[env["staff_b"].id]["units"] == 3
    assert by_id[env["staff_b"].id]["commission"] == 3_000


@pytest.mark.django_db
def test_rack_commission_manage_permissions(env):
    staff_client, _ = _client(User.ROLE_SALES_STAFF)
    assert staff_client.put("/api/store-map/commission/rates/", {"rates": []}, format="json").status_code == 403
    assert staff_client.put("/api/store-map/commission/rack-lines/", {"branch": SalesLine.SARI, "assignments": []}, format="json").status_code == 403
    assert staff_client.put("/api/store-map/commission/shifts/", {"branch": SalesLine.SARI, "date": "2026-12-02", "shifts": []}, format="json").status_code == 403
    assert staff_client.put("/api/store-map/commission/overrides/1/", {"staff_id": None}, format="json").status_code == 403


@pytest.mark.django_db
def test_concurrent_100_percent_staff_on_same_line_receive_full_units(env):
    manager, user = _client(User.ROLE_SUPER_ADMIN, "_full100")
    day = "2026-12-02"
    staff_c = StoreCommissionStaff.objects.create(name="نگار", branch=SalesLine.SARI)
    staff_c.lines.add(env["line"])

    manager.put(
        "/api/store-map/commission/rack-lines/",
        {"branch": SalesLine.SARI, "assignments": [{"rack_id": env["r1"].id, "commission_line_id": env["line"].id}]},
        format="json",
    )
    manager.put(
        "/api/store-map/commission/rates/",
        {
            "rates": [
                {"staff_id": env["staff_a"].id, "line_id": env["line"].id, "rate_percent": 1200},
                {"staff_id": env["staff_b"].id, "line_id": env["line"].id, "rate_percent": 2000},
                {"staff_id": staff_c.id, "line_id": env["line"].id, "rate_percent": 1000},
            ]
        },
        format="json",
    )
    sh_resp = manager.put(
        "/api/store-map/commission/shifts/",
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {
                    "staff_id": env["staff_a"].id,
                    "hour_from": "10:00",
                    "hour_to": "18:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": env["line"].id, "share_percent": 100}],
                    "rack_ids": [],
                },
                {
                    "staff_id": env["staff_b"].id,
                    "hour_from": "10:00",
                    "hour_to": "16:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": env["line"].id, "share_percent": 100}],
                    "rack_ids": [],
                },
                {
                    "staff_id": staff_c.id,
                    "hour_from": "10:00",
                    "hour_to": "18:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": env["line"].id, "share_percent": 50}],
                    "rack_ids": [],
                },
            ],
        },
        format="json",
    )
    assert sh_resp.status_code == 200

    SlotProductHistory.objects.create(slot=env["s1"], new_product=env["p1"], reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    _make_pos_sale(9401, 8401, env["p1"], datetime(2026, 12, 2, 11, 0, tzinfo=TEHRAN), 100_000, qty=10)
    _make_pos_sale(9402, 8402, env["p1"], datetime(2026, 12, 2, 17, 0, tzinfo=TEHRAN), 100_000, qty=5)

    rep = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day}).json()
    assert rep["summary"]["total_units"] == 15
    by_id = {r["staff_id"]: r for r in rep["staff_rows"]}
    # Multiple staff with 100% each receive full category units (no division across present staff); 50% receives 50%.
    assert by_id[env["staff_a"].id]["units"] == 15.0
    assert by_id[env["staff_a"].id]["commission"] == 18_000
    assert by_id[env["staff_b"].id]["units"] == 10.0
    assert by_id[env["staff_b"].id]["commission"] == 20_000
    assert by_id[staff_c.id]["units"] == 7.5
    assert by_id[staff_c.id]["commission"] == 7_500


@pytest.mark.django_db
def test_unracked_product_category_line_attribution_with_rack_priority(env):
    manager, user = _client(User.ROLE_SUPER_ADMIN, "_catline")
    day = "2026-12-02"

    # Website accessory category + unracked accessory item + item placed on a physical rack
    acc_cat = Category.objects.create(source_id=601, title="اکسسوری", status=True)
    p_acc = Product.objects.create(id=1201, source_id=1201, title="گردنبند ۱۲۰۱")
    p_racked_acc = Product.objects.create(id=1202, source_id=1202, title="کمربند چرمی ۱۲۰۲")
    for p in (p_acc, p_racked_acc):
        ProductCategory.objects.create(product=p, category=acc_cat)

    rack_line_resp = manager.post("/api/store-map/commission/lines/", {"name": "رگال چپ", "category_ids": []}, format="json")
    acc_line_resp = manager.post(
        "/api/store-map/commission/lines/",
        {"name": "اکسسوری", "category_ids": [acc_cat.id]},
        format="json",
    )
    assert rack_line_resp.status_code == 201 and acc_line_resp.status_code == 201
    rack_line_id = rack_line_resp.data["id"]
    acc_line_id = acc_line_resp.data["id"]

    env["staff_a"].lines.add(acc_line_id)
    manager.put(
        "/api/store-map/commission/rack-lines/",
        {"branch": SalesLine.SARI, "assignments": [{"rack_id": env["r1"].id, "commission_line_id": rack_line_id}]},
        format="json",
    )
    manager.put(
        "/api/store-map/commission/rates/",
        {
            "rates": [
                {"staff_id": env["staff_a"].id, "line_id": rack_line_id, "rate_percent": 1200},
                {"staff_id": env["staff_a"].id, "line_id": acc_line_id, "rate_percent": 500},
                {"staff_id": env["staff_b"].id, "line_id": rack_line_id, "rate_percent": 1000},
                {"staff_id": env["staff_wh"].id, "line_id": acc_line_id, "rate_percent": 500},
            ]
        },
        format="json",
    )

    sh_resp = manager.put(
        "/api/store-map/commission/shifts/",
        {
            "branch": SalesLine.SARI,
            "date": day,
            "shifts": [
                {
                    "staff_id": env["staff_a"].id,
                    "hour_from": "10:00",
                    "hour_to": "18:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [
                        {"line_id": rack_line_id, "share_percent": 100},
                        {"line_id": acc_line_id, "share_percent": 100},
                    ],
                    "rack_ids": [],
                },
                {
                    "staff_id": env["staff_b"].id,
                    "hour_from": "10:00",
                    "hour_to": "18:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": rack_line_id, "share_percent": 100}],
                    "rack_ids": [],
                },
                {
                    "staff_id": env["staff_wh"].id,
                    "hour_from": "10:00",
                    "hour_to": "18:00",
                    "is_warehouse": False,
                    "use_staff_lines": False,
                    "line_allocations": [{"line_id": acc_line_id, "share_percent": 50}],
                    "rack_ids": [],
                },
            ],
        },
        format="json",
    )
    assert sh_resp.status_code == 200
    sh_by_staff = {s["staff_id"]: s for s in sh_resp.json()["shifts"]}
    assert sh_by_staff[env["staff_a"].id]["effective_category_line_count"] == 1
    assert sh_by_staff[env["staff_b"].id]["effective_category_line_count"] == 0

    # Place p_racked_acc on R-01; leave p_acc unracked.
    SlotProductHistory.objects.create(slot=env["s1"], new_product=p_racked_acc, reason="assign", source="backfill", user=user, at=datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN))
    _make_pos_sale(9501, 8501, p_acc, datetime(2026, 12, 2, 12, 0, tzinfo=TEHRAN), 200_000, qty=4)
    _make_pos_sale(9502, 8502, p_racked_acc, datetime(2026, 12, 2, 12, 30, tzinfo=TEHRAN), 300_000, qty=3)

    rep = manager.get("/api/store-map/commission/rack-report/", {"branch": SalesLine.SARI, "from": day, "to": day}).json()
    assert rep["summary"]["racked_revenue"] == 900_000
    assert rep["summary"]["category_revenue"] == 800_000
    assert rep["unracked_items"] == []

    by_id = {r["staff_id"]: r for r in rep["staff_rows"]}
    # staff_a: 3 units on rack_line (3,600) + 4 units on acc_line (2,000) = 7 units, 5,600 comm
    assert by_id[env["staff_a"].id]["units"] == 7.0
    assert by_id[env["staff_a"].id]["commission"] == 5_600
    assert any(r["rack_code"] == "دسته: اکسسوری" and r["units"] == 4.0 for r in by_id[env["staff_a"].id]["by_rack"])
    # staff_b: ONLY rack_line (3 units, 3,000), does not receive accessories
    assert by_id[env["staff_b"].id]["units"] == 3.0
    assert by_id[env["staff_b"].id]["commission"] == 3_000
    # staff_wh: 50% share of unracked accessories (2.0 units, 1,000), does not double-count racked p_racked_acc
    assert by_id[env["staff_wh"].id]["units"] == 2.0
    assert by_id[env["staff_wh"].id]["commission"] == 1_000

    # Performance fast-path: include_unracked=0 keeps commission identical while returning empty unracked_items.
    _make_pos_sale(9503, 8503, env["p3"], datetime(2026, 12, 2, 13, 0, tzinfo=TEHRAN), 100_000, qty=1)
    fast = manager.get(
        "/api/store-map/commission/rack-report/",
        {"branch": SalesLine.SARI, "from": day, "to": day, "include_unracked": "0"},
    ).json()
    assert fast["summary"]["total_units"] == 8
    assert fast["unracked_items"] == []
    assert {r["staff_id"]: r["commission"] for r in fast["staff_rows"]} == {
        env["staff_a"].id: 5_600,
        env["staff_b"].id: 3_000,
        env["staff_wh"].id: 1_000,
    }
