"""Store map historical layout reconstruction, backfill saves, and version history timeline."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.products.models import Product
from apps.store_map.layout import repair_historical_backfill_overlap
from apps.store_map.models import Rack, RackSlot, RackTemplate, SlotProduct, SlotProductHistory, StoreLayout

User = get_user_model()
TEHRAN = ZoneInfo("Asia/Tehran")


def _client(role, name=""):
    user = User.objects.create_user(username=f"hist_{role}{name}", password="secret-pass", role=role)
    client = APIClient()
    client.force_login(user)
    return client


@pytest.fixture
def store_setup(db):
    layout = StoreLayout.objects.create(branch="SARI", width_cm=1200, height_cm=1000, version=1)
    tpl = RackTemplate.objects.create(layout=layout, name="خطی", kind="line", length_cm=150, arm_cm=50)
    rack = Rack.objects.create(layout=layout, template=tpl, code="R1", x_cm=100, y_cm=100, rotation=0)
    slot = RackSlot.objects.create(rack=rack, side="a", kind="full", offset_cm=0, length_cm=150)
    p1 = Product.objects.create(id=101, source_id=101, title="مانتو اول 101")
    p2 = Product.objects.create(id=102, source_id=102, title="بافت دوم 102")
    SlotProduct.objects.create(slot=slot, product=p1, position=0)
    return layout, rack, slot, p1, p2


@pytest.mark.django_db
def test_historical_save_and_time_travel_do_not_touch_live(store_setup):
    _, _, slot, p1, p2 = store_setup
    client = _client(User.ROLE_SUPER_ADMIN)
    past_dt = datetime(2026, 11, 22, 9, 0, tzinfo=TEHRAN)

    resp = client.put(
        "/api/store-map/layout/historical/",
        {"branch": "SARI", "at": past_dt.isoformat(), "slots": [{"slot_id": slot.id, "product_ids": [p2.id]}]},
        format="json",
    )
    assert resp.status_code == 200
    assert resp.json()["written"] == 1
    assert [p["id"] for p in resp.json()["layout"]["racks"][0]["slots"][0]["products"]] == [p2.id]

    # Live SlotProduct must remain untouched (still p1).
    assert list(SlotProduct.objects.filter(slot=slot).values_list("product_id", flat=True)) == [p1.id]

    # Time-travel GET at Nov 22 12:00 sees p2; before Nov 22 09:00 sees empty.
    at_noon = client.get("/api/store-map/layout/", {"branch": "SARI", "at": "2026-11-22T12:00:00+03:30"})
    assert at_noon.status_code == 200
    assert [p["id"] for p in at_noon.json()["layout"]["racks"][0]["slots"][0]["products"]] == [p2.id]

    before = client.get("/api/store-map/layout/", {"branch": "SARI", "at": "2026-11-22T08:00:00+03:30"})
    assert before.status_code == 200
    assert before.json()["layout"]["racks"][0]["slots"][0]["products"] == []


@pytest.mark.django_db
def test_historical_save_permissions_and_future_guard(store_setup):
    _, _, slot, _, p2 = store_setup
    viewer = _client(User.ROLE_STORE_STAFF)
    past_dt = datetime(2026, 11, 22, 9, 0, tzinfo=TEHRAN)
    forbidden = viewer.put(
        "/api/store-map/layout/historical/",
        {"branch": "SARI", "at": past_dt.isoformat(), "slots": [{"slot_id": slot.id, "product_ids": [p2.id]}]},
        format="json",
    )
    assert forbidden.status_code == 403

    manager = _client(User.ROLE_SUPER_ADMIN, "2")
    future_dt = timezone.now() + timedelta(days=1)
    bad = manager.put(
        "/api/store-map/layout/historical/",
        {"branch": "SARI", "at": future_dt.isoformat(), "slots": [{"slot_id": slot.id, "product_ids": [p2.id]}]},
        format="json",
    )
    assert bad.status_code == 400


@pytest.mark.django_db
def test_history_timeline_groups_and_filters_by_date(store_setup):
    _, _, slot, p1, p2 = store_setup
    user = User.objects.create_user(username="hist_editor", password="secret-pass", role=User.ROLE_SUPER_ADMIN)
    SlotProductHistory.objects.create(
        slot=slot,
        old_product=None,
        new_product=p1,
        reason="assign",
        source="backfill",
        user=user,
        at=datetime(2026, 11, 22, 10, 15, tzinfo=TEHRAN),
    )
    SlotProductHistory.objects.create(
        slot=slot,
        old_product=p1,
        new_product=p2,
        reason="assign",
        source="live",
        user=user,
        at=datetime(2026, 11, 23, 14, 30, tzinfo=TEHRAN),
    )

    client = APIClient()
    client.force_login(user)
    resp = client.get("/api/store-map/history/", {"branch": "SARI", "date": "2026-11-22"})
    assert resp.status_code == 200
    results = resp.json()["results"]
    assert len(results) == 1
    assert results[0]["tehran_date"] == "2026-11-22"
    assert results[0]["tehran_time"] == "10:15"
    assert results[0]["source"] == "backfill"
    assert results[0]["user"] == "hist_editor"


@pytest.mark.django_db
def test_backward_backfill_preserves_later_snapshots_and_empty_slots(store_setup):
    layout, rack, slot1, p1, p2 = store_setup
    slot2 = RackSlot.objects.create(rack=rack, side="b", kind="full", offset_cm=0, length_cm=150)
    p3 = Product.objects.create(id=103, source_id=103, title="شلوار سوم 103")
    p4 = Product.objects.create(id=104, source_id=104, title="کت چهارم 104")
    client = _client(User.ROLE_SUPER_ADMIN, "_back")

    azar11 = "2026-12-02T09:00:00+03:30"
    azar1 = "2026-11-22T09:00:00+03:30"
    azar5 = "2026-11-26T09:00:00+03:30"

    # 1. Enter 11 Azar first: slot1=[p1], slot2=[] (empty).
    r1 = client.put(
        "/api/store-map/layout/historical/",
        {"branch": "SARI", "at": azar11, "slots": [{"slot_id": slot1.id, "product_ids": [p1.id]}]},
        format="json",
    )
    assert r1.status_code == 200

    # 2. Then go back to 1 Azar: slot1=[p2, p3], slot2=[p4].
    r2 = client.put(
        "/api/store-map/layout/historical/",
        {
            "branch": "SARI",
            "at": azar1,
            "slots": [
                {"slot_id": slot1.id, "product_ids": [p2.id, p3.id]},
                {"slot_id": slot2.id, "product_ids": [p4.id]},
            ],
        },
        format="json",
    )
    assert r2.status_code == 200

    # 1 Azar shows [p2, p3] and [p4]; intermediate 5 Azar inherits 1 Azar cleanly.
    at_1 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar1}).json()["layout"]["racks"][0]["slots"]
    assert [p["id"] for p in at_1[0]["products"]] == [p2.id, p3.id]
    assert [p["id"] for p in at_1[1]["products"]] == [p4.id]

    at_5 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar5}).json()["layout"]["racks"][0]["slots"]
    assert [p["id"] for p in at_5[0]["products"]] == [p2.id, p3.id]

    # Critical: reopening 11 Azar must still show ONLY [p1] on slot1 and [] on slot2 (no mixing!).
    at_11 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar11}).json()["layout"]["racks"][0]["slots"]
    assert [p["id"] for p in at_11[0]["products"]] == [p1.id]
    assert at_11[1]["products"] == []


@pytest.mark.django_db
def test_repair_historical_backfill_overlap_fixes_mixed_snapshots_idempotently(store_setup):
    _, rack, slot1, p1, p2 = store_setup
    slot2 = RackSlot.objects.create(rack=rack, side="b", kind="full", offset_cm=0, length_cm=150)
    p3 = Product.objects.create(id=103, source_id=103, title="شلوار سوم 103")
    user = User.objects.create_user(username="hist_repair", password="secret-pass", role=User.ROLE_SUPER_ADMIN)

    azar11_dt = datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN)
    azar1_dt = datetime(2026, 11, 22, 9, 0, tzinfo=TEHRAN)

    # Simulate legacy unguarded DB order: 11 Azar written first (smaller IDs), 1 Azar written second (larger IDs).
    SlotProductHistory.objects.create(slot=slot1, old_product=None, new_product=p1, reason="assign", source="backfill", user=user, at=azar11_dt)
    SlotProductHistory.objects.create(slot=slot1, old_product=None, new_product=p2, reason="assign", source="backfill", user=user, at=azar1_dt)
    SlotProductHistory.objects.create(slot=slot2, old_product=None, new_product=p3, reason="assign", source="backfill", user=user, at=azar1_dt)

    client = APIClient()
    client.force_login(user)

    # Confirm the legacy overlap exists at 11 Azar before repair.
    broken = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar11_dt.isoformat()}).json()["layout"]["racks"][0]["slots"]
    assert [p["id"] for p in broken[0]["products"]] == [p2.id, p1.id]
    assert [p["id"] for p in broken[1]["products"]] == [p3.id]

    dry = repair_historical_backfill_overlap("SARI", apply=False)
    assert dry["applied"] is False
    assert dry["total_slots"] == 2
    assert dry["total_events"] == 2

    applied = repair_historical_backfill_overlap("SARI", apply=True)
    assert applied["applied"] is True
    assert applied["total_slots"] == 2

    fixed_11 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar11_dt.isoformat()}).json()["layout"]["racks"][0]["slots"]
    assert [p["id"] for p in fixed_11[0]["products"]] == [p1.id]
    assert fixed_11[1]["products"] == []

    # 1 Azar stays completely intact.
    fixed_1 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar1_dt.isoformat()}).json()["layout"]["racks"][0]["slots"]
    assert [p["id"] for p in fixed_1[0]["products"]] == [p2.id]
    assert [p["id"] for p in fixed_1[1]["products"]] == [p3.id]

    # Idempotent: second run does nothing.
    second = repair_historical_backfill_overlap("SARI", apply=True)
    assert second["total_slots"] == 0
    assert second["total_events"] == 0


@pytest.mark.django_db
def test_repair_uses_per_slot_cutoff_when_later_edits_follow_backfill(store_setup):
    layout, rack, slot1, p1, p2 = store_setup
    tpl = rack.template
    rack2 = Rack.objects.create(layout=layout, template=tpl, code="R2", x_cm=300, y_cm=100, rotation=0)
    slot2 = RackSlot.objects.create(rack=rack, side="b", kind="full", offset_cm=0, length_cm=150)
    slot3 = RackSlot.objects.create(rack=rack2, side="a", kind="full", offset_cm=0, length_cm=150)
    p3 = Product.objects.create(id=103, source_id=103, title="شلوار سوم 103")
    p4 = Product.objects.create(id=104, source_id=104, title="کت چهارم 104")
    user = User.objects.create_user(username="hist_repair_interleaved", password="secret-pass", role=User.ROLE_SUPER_ADMIN)

    azar11_dt = datetime(2026, 12, 2, 9, 0, tzinfo=TEHRAN)
    azar1_dt = datetime(2026, 11, 22, 9, 0, tzinfo=TEHRAN)

    # 1. 11 Azar initial snapshot on slot1.
    SlotProductHistory.objects.create(slot=slot1, old_product=None, new_product=p1, reason="assign", source="backfill", user=user, at=azar11_dt)
    # 2. Backward 1 Azar backfill polluting slot1, empty slot2, and slot3.
    SlotProductHistory.objects.create(slot=slot1, old_product=None, new_product=p2, reason="assign", source="backfill", user=user, at=azar1_dt)
    SlotProductHistory.objects.create(slot=slot2, old_product=None, new_product=p3, reason="assign", source="backfill", user=user, at=azar1_dt)
    SlotProductHistory.objects.create(slot=slot3, old_product=None, new_product=p4, reason="assign", source="backfill", user=user, at=azar1_dt)
    # 3. Post-backfill edit on slot3 at 11 Azar (previously raised global cutoff_id above all 1 Azar rows).
    SlotProductHistory.objects.create(slot=slot3, old_product=p4, new_product=p1, reason="assign", source="backfill", user=user, at=azar11_dt)

    dry = repair_historical_backfill_overlap("SARI", apply=False)
    assert dry["total_slots"] == 2
    assert dry["total_events"] == 2

    applied = repair_historical_backfill_overlap("SARI", apply=True)
    assert applied["total_slots"] == 2
    assert applied["total_events"] == 2

    client = APIClient()
    client.force_login(user)
    at_11 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar11_dt.isoformat()}).json()["layout"]["racks"]
    assert [p["id"] for p in at_11[0]["slots"][0]["products"]] == [p1.id]
    assert at_11[0]["slots"][1]["products"] == []
    assert [p["id"] for p in at_11[1]["slots"][0]["products"]] == [p1.id]

    at_1 = client.get("/api/store-map/layout/", {"branch": "SARI", "at": azar1_dt.isoformat()}).json()["layout"]["racks"]
    assert [p["id"] for p in at_1[0]["slots"][0]["products"]] == [p2.id]
    assert [p["id"] for p in at_1[0]["slots"][1]["products"]] == [p3.id]
    assert [p["id"] for p in at_1[1]["slots"][0]["products"]] == [p4.id]

    assert repair_historical_backfill_overlap("SARI", apply=True)["total_slots"] == 0


@pytest.mark.django_db
def test_historical_save_compact_slots_skips_full_layout(store_setup):
    _, _, slot, _, p2 = store_setup
    client = _client(User.ROLE_SUPER_ADMIN, "_compact")
    past_dt = datetime(2026, 11, 22, 9, 0, tzinfo=TEHRAN)

    resp = client.put(
        "/api/store-map/layout/historical/",
        {"branch": "SARI", "at": past_dt.isoformat(), "slots": [{"slot_id": slot.id, "product_ids": [p2.id]}], "include_layout": False},
        format="json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["written"] == 1
    assert "layout" not in body
    assert body["slots"][0]["id"] == slot.id
    assert [p["id"] for p in body["slots"][0]["products"]] == [p2.id]
