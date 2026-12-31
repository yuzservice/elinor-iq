import pytest
from django.utils import timezone

from apps.customers.models import Customer
from apps.sales.models import Order, PosSale
from apps.integrations.elinor.client import ElinorApiError
from apps.integrations.elinor.level_export import (
    DEFAULT_NO_PURCHASE_LEVEL_ID,
    ElinorLevelsClient,
    export_customer_levels,
    get_levels_checkpoint,
    resolve_level_id,
    run_customer_levels_export,
    save_levels_mapping,
)


class _FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self._payload = payload
        self.text = str(payload)

    def json(self):
        return self._payload


class _FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def post(self, url, json=None, headers=None, timeout=None):
        self.calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
        return self.responses.pop(0)


def test_resolve_level_id_handles_base_online_empty_and_unknown():
    assert resolve_level_id("VIP", channel="online") == 1
    assert resolve_level_id("VIP", channel="pos") == 11
    assert resolve_level_id("GOLD_2", channel="pos") == 15
    assert resolve_level_id("BRONZE_3", channel="online") == 8
    assert resolve_level_id("BRONZE_3", channel="pos") == 19
    assert resolve_level_id("ONLINE_GOLD_1", channel="pos") == 3
    assert resolve_level_id("") == DEFAULT_NO_PURCHASE_LEVEL_ID
    assert resolve_level_id(None) == DEFAULT_NO_PURCHASE_LEVEL_ID
    assert resolve_level_id("", no_purchase_level_id=None) is None
    assert resolve_level_id("CUSTOM_99") is None


@pytest.mark.django_db
def test_export_customer_levels_dry_run_and_live_batch():
    Customer.objects.create(source_id=101, mobile="09120000001", tier_code="VIP")
    Customer.objects.create(source_id=102, mobile="9120000002", tier_code="ONLINE_SILVER")
    Customer.objects.create(source_id=103, mobile="09120000003", tier_code=None)
    Customer.objects.create(source_id=104, mobile="invalid", tier_code="VIP")

    dry = export_customer_levels(dry_run=True, batch_size=2)
    assert dry["mapped_count"] == 3
    assert dry["skipped"] == {"invalid_mobile": 1}
    assert dry["batches"] == 0
    assert dry["sample_payload"] == [
        {"mobile": "09120000001", "level_id": 1},
        {"mobile": "09120000002", "level_id": 5},
        {"mobile": "09120000003", "level_id": 27},
    ]

    session = _FakeSession([
        _FakeResponse(200, {"message": "ok", "updated_count": 2, "errors_count": 0, "errors": []}),
        _FakeResponse(
            207,
            {
                "message": "partial",
                "updated_count": 0,
                "errors_count": 1,
                "errors": [{"index": 0, "phone": "09120000003", "reason": "not found"}],
            },
        ),
    ])
    client = ElinorLevelsClient(
        url="https://example.test/v1/customer-import-levels-api",
        api_key="test-token",
        session=session,
        sleep=lambda _s: None,
    )
    live = export_customer_levels(client=client, dry_run=False, batch_size=2)
    assert live["batches"] == 2
    assert live["updated_count"] == 2
    assert live["errors_count"] == 1
    assert len(session.calls) == 2
    assert session.calls[0]["headers"]["Authorization"] == "Bearer test-token"


def test_levels_client_raises_on_401():
    session = _FakeSession([_FakeResponse(401, {"message": "توکن معتبر نیست."})])
    client = ElinorLevelsClient(
        url="https://example.test/v1/customer-import-levels-api",
        api_key="bad",
        session=session,
        sleep=lambda _s: None,
    )
    with pytest.raises(ElinorApiError) as exc:
        client.push_batch([{"mobile": "09120000001", "level_id": 1}])
    assert exc.value.status_code == 401


@pytest.mark.django_db
def test_run_customer_levels_export_respects_60_day_schedule(settings):
    settings.ELINOR_LEVELS_API_URL = "https://example.test/v1/customer-import-levels-api"
    settings.ELINOR_LEVELS_API_KEY = "test-token"
    settings.ELINOR_LEVELS_EXPORT_INTERVAL_DAYS = 60

    Customer.objects.create(source_id=201, mobile="09120000011", tier_code="VIP")
    session = _FakeSession([
        _FakeResponse(200, {"message": "ok", "updated_count": 1, "errors_count": 0, "errors": []}),
    ])
    client = ElinorLevelsClient(session=session, sleep=lambda _s: None)

    first = run_customer_levels_export(client=client, if_due=True)
    assert first["updated_count"] == 1
    assert len(session.calls) == 1

    second = run_customer_levels_export(client=client, if_due=True)
    assert second["skipped"] == "not_due"
    assert len(session.calls) == 1


@pytest.mark.django_db
def test_export_splits_pos_and_online_and_uses_saved_mapping():
    c_pos = Customer.objects.create(source_id=301, mobile="09120000021", tier_code="VIP", tier_channel=None)
    PosSale.objects.create(source_id=9001, customer=c_pos, type="sell", store_source_id=1, created_at=timezone.now())
    Customer.objects.create(source_id=302, mobile="09120000022", tier_code="VIP", tier_channel="online")

    saved = save_levels_mapping({
        "online": {"VIP": 1},
        "pos": {"VIP": 11},
        "no_purchase": 27,
    })
    assert saved["pos"]["VIP"] == 11

    dry = export_customer_levels(dry_run=True)
    assert dry["sample_payload"] == [
        {"mobile": "09120000021", "level_id": 11},
        {"mobile": "09120000022", "level_id": 1},
    ]


@pytest.mark.django_db
def test_run_customer_levels_export_resumes_from_checkpoint_on_error(settings):
    settings.ELINOR_LEVELS_API_URL = "https://example.test/v1/customer-import-levels-api"
    settings.ELINOR_LEVELS_API_KEY = "test-token"
    settings.ELINOR_LEVELS_EXPORT_INTERVAL_DAYS = 60

    Customer.objects.create(source_id=401, mobile="09120000031", tier_code="VIP", tier_channel="online")
    Customer.objects.create(source_id=402, mobile="09120000032", tier_code="VIP", tier_channel="online")

    failing_session = _FakeSession([
        _FakeResponse(200, {"message": "ok", "updated_count": 1, "errors_count": 0, "errors": []}),
        _FakeResponse(500, {"message": "server error"}),
        _FakeResponse(500, {"message": "server error"}),
        _FakeResponse(500, {"message": "server error"}),
    ])
    failing_client = ElinorLevelsClient(session=failing_session, sleep=lambda _s: None)

    with pytest.raises(ElinorApiError):
        run_customer_levels_export(client=failing_client, batch_size=1, force=True)

    cp = get_levels_checkpoint()
    assert cp is not None
    assert cp["last_source_id"] == 401
    assert cp["updated_count"] == 1

    resume_session = _FakeSession([
        _FakeResponse(200, {"message": "ok", "updated_count": 1, "errors_count": 0, "errors": []}),
    ])
    resume_client = ElinorLevelsClient(session=resume_session, sleep=lambda _s: None)
    resumed = run_customer_levels_export(client=resume_client, batch_size=1, if_due=True)

    assert len(resume_session.calls) == 1
    assert resume_session.calls[0]["json"]["users"] == [{"mobile": "09120000032", "level_id": 1}]
    assert resumed["updated_count"] == 2
    assert get_levels_checkpoint() is None
