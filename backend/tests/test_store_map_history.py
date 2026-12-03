"""Store map historical layout reconstruction, backfill saves, and version history timeline."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.products.models import Product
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
