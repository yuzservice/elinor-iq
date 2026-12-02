"""Tests for UTC dump parsing and idempotent historical dump timestamp repair."""

from datetime import date, datetime, timezone as dt_timezone
from io import StringIO
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.customers.models import Customer, CustomerAddress, CustomerMetrics
from apps.integrations.elinor.dump_import.mapping import (
    as_date,
    as_dt,
    iso_dt,
    legacy_tehran_date,
    legacy_tehran_dt,
)
from apps.integrations.elinor.dump_import.timezone_repair import repair_dump_timestamps
from apps.integrations.elinor.models import ImportRun
from apps.integrations.elinor.parsers import parse_datetime
from apps.products.models import Category, Product, ProductCategory, Variant
from apps.sales.models import OnlineInvoice, OnlinePayment, Order, PosSale, PosSaleItem, SalesDailySummary, SalesLine

TEHRAN = ZoneInfo("Asia/Tehran")
User = get_user_model()


def _sql_row(*pairs, size=45):
    cells = ["NULL"] * size
    for idx, val in pairs:
        if val is None:
            cells[idx] = "NULL"
        elif isinstance(val, int):
            cells[idx] = str(val)
        else:
            escaped = str(val).replace("\\", "\\\\").replace("'", "\\'")
            cells[idx] = f"'{escaped}'"
    return "(" + ",".join(cells) + ")"


def test_dump_mapping_parses_utc_and_api_parser_stays_tehran():
    # Post-2023 standard +03:30 case: MariaDB UTC '06:38:02' is 10:08:02 Tehran.
    token = "'2025-06-01 06:38:02'"
    fixed = as_dt(token)
    assert fixed == datetime(2025, 6, 1, 6, 38, 2, tzinfo=dt_timezone.utc)
    assert fixed.astimezone(TEHRAN).hour == 10
    assert fixed.astimezone(TEHRAN).minute == 8
    assert iso_dt(token) == "2025-06-01T06:38:02+00:00"
    assert legacy_tehran_dt(token) == datetime(2025, 6, 1, 3, 8, 2, tzinfo=dt_timezone.utc)

    # Pre-Sep 2022 DST +04:30 case: MariaDB UTC '06:45:00' was stored 4h30m early by legacy parser.
    dst_token = "'2022-06-01 06:45:00'"
    assert as_dt(dst_token) == datetime(2022, 6, 1, 6, 45, 0, tzinfo=dt_timezone.utc)
    assert legacy_tehran_dt(dst_token) == datetime(2022, 6, 1, 2, 15, 0, tzinfo=dt_timezone.utc)

    # Date columns keep literal YYYY-MM-DD instead of shifting -1 day on 00:00 Tehran->UTC conversion.
    assert as_date("'1995-03-21 00:00:00'") == "1995-03-21"
    assert legacy_tehran_date("'1995-03-21 00:00:00'") == "1995-03-20"

    # API payloads still return Asia/Tehran local strings and must continue converting Tehran -> UTC.
    api_dt = parse_datetime("2026-11-27 10:33:00")
    assert api_dt == datetime(2026, 11, 27, 7, 3, 0, tzinfo=dt_timezone.utc)
    assert api_dt.astimezone(TEHRAN).hour == 10


@pytest.mark.django_db
def test_fix_dump_timestamps_dry_run_apply_idempotent_and_preserves_api_rows(tmp_path):
    dump_file = tmp_path / "historical_dump.sql"
    dump_sql = "\n".join(
        [
            "INSERT INTO `customers` VALUES "
            + ",".join(
                [
                    _sql_row(
                        (0, 1001),
                        (9, "1995-03-21 00:00:00"),
                        (16, "2024-01-10 08:00:00"),
                        (17, "2024-01-11 09:00:00"),
                        size=20,
                    ),
                ]
            )
            + ";",
            "INSERT INTO `addresses` VALUES "
            + _sql_row(
                (0, 2001),
                (13, "2024-01-10 08:15:00"),
                (14, "2024-01-11 09:15:00"),
                (15, None),
                size=18,
            )
            + ";",
            "INSERT INTO `products` VALUES "
            + _sql_row(
                (0, 3001),
                (28, "2024-02-01 07:00:00"),
                (29, "2024-02-02 07:30:00"),
                size=32,
            )
            + ";",
            "INSERT INTO `varieties` VALUES "
            + _sql_row(
                (0, 4001),
                (14, "2025-01-01 12:00:00"),
                (15, "2024-02-01 07:05:00"),
                (16, "2024-02-02 07:35:00"),
                size=18,
            )
            + ";",
            "INSERT INTO `orders` VALUES "
            + ",".join(
                [
                    # Pre-Sep 2022 DST (+04:30) order with details_synced_at == created_at and canceled_at
                    _sql_row(
                        (0, 5001),
                        (21, "2022-06-01 06:45:00"),
                        (22, "2022-06-01 07:00:00"),
                        (42, "2022-06-02 08:00:00"),
                        size=45,
                    ),
                    # Order whose details_synced_at & updated_at_source were later refreshed via API sync
                    _sql_row(
                        (0, 5002),
                        (21, "2026-11-26 11:00:00"),
                        (22, "2026-11-26 11:30:00"),
                        (42, None),
                        size=45,
                    ),
                ]
            )
            + ";",
            "INSERT INTO `mini_orders` VALUES "
            + _sql_row(
                (0, 6001),
                (9, "2026-11-26 06:45:00"),
                (10, "2026-11-26 06:46:00"),
                (23, None),
                size=26,
            )
            + ";",
            "INSERT INTO `mini_order_items` VALUES "
            + _sql_row(
                (0, 7001),
                (11, "2026-11-26 06:45:00"),
                (16, None),
                size=18,
            )
            + ";",
            "INSERT INTO `invoices` VALUES "
            + ",".join(
                [
                    _sql_row(
                        (0, 8001),
                        (5, r"App\Modules\Order\Entities\Order"),
                        (10, "2026-11-26 10:00:00"),
                        (11, "2026-11-26 10:05:00"),
                        size=14,
                    ),
                    _sql_row(
                        (0, 8002),
                        (5, r"App\Modules\Order\Entities\Order"),
                        (10, "2026-11-26 11:00:00"),
                        (11, "2026-11-26 11:20:00"),
                        size=14,
                    ),
                ]
            )
            + ";",
            "INSERT INTO `payments` VALUES "
            + ",".join(
                [
                    # Paid_at comes from payment.success_at
                    _sql_row(
                        (0, 9001),
                        (4, "digipay"),
                        (7, "2026-11-26 10:04:00"),
                        (8, "2026-11-26 10:01:00"),
                        (9, "2026-11-26 10:05:00"),
                        size=12,
                    ),
                    # Paid_at fell back to invoice.updated_at_source because success_at is NULL
                    _sql_row(
                        (0, 9002),
                        (4, "snapppay"),
                        (7, None),
                        (8, "2026-11-26 11:01:00"),
                        (9, "2026-11-26 11:02:00"),
                        size=12,
                    ),
                ]
            )
            + ";",
        ]
    )
    dump_file.write_text(dump_sql, encoding="utf-8")
    ImportRun.objects.create(
        kind=ImportRun.KIND_CORE,
        status=ImportRun.STATUS_SUCCESS,
        dump_path=str(dump_file),
    )

    # Seed legacy shifted dump records as produced prior to fix.
    customer = Customer.objects.create(
        source_id=1001,
        first_name="تست",
        last_name="مشتری",
        birth_date=date(1995, 3, 20),
        created_at_source=legacy_tehran_dt("'2024-01-10 08:00:00'"),
        updated_at_source=legacy_tehran_dt("'2024-01-11 09:00:00'"),
    )
    addr = CustomerAddress.objects.create(
        source_id=2001,
        customer=customer,
        created_at_source=legacy_tehran_dt("'2024-01-10 08:15:00'"),
        updated_at_source=legacy_tehran_dt("'2024-01-11 09:15:00'"),
    )
    cat = Category.objects.create(source_id=1, title="شومیز", status=True)
    prod = Product.objects.create(
        source_id=3001,
        title="شومیز نمونه | الینور",
        status="available",
        created_at_source=legacy_tehran_dt("'2024-02-01 07:00:00'"),
        updated_at_source=legacy_tehran_dt("'2024-02-02 07:30:00'"),
    )
    ProductCategory.objects.create(product=prod, category=cat)
    var = Variant.objects.create(
        source_id=4001,
        product=prod,
        deleted_at=legacy_tehran_dt("'2025-01-01 12:00:00'"),
        created_at_source=legacy_tehran_dt("'2024-02-01 07:05:00'"),
        updated_at_source=legacy_tehran_dt("'2024-02-02 07:35:00'"),
    )

    api_synced_at = datetime(2026, 11, 29, 9, 0, 0, tzinfo=dt_timezone.utc)
    api_order_updated_at = datetime(2026, 11, 29, 8, 55, 0, tzinfo=dt_timezone.utc)
    old_ord1_created = legacy_tehran_dt("'2022-06-01 06:45:00'")
    ord1 = Order.objects.create(
        source_id=5001,
        customer=customer,
        status="paid",
        total_amount=500_000,
        created_at=old_ord1_created,
        updated_at_source=legacy_tehran_dt("'2022-06-01 07:00:00'"),
        canceled_at=legacy_tehran_dt("'2022-06-02 08:00:00'"),
        details_synced_at=old_ord1_created,
    )
    ord2 = Order.objects.create(
        source_id=5002,
        customer=customer,
        status="delivered",
        total_amount=700_000,
        created_at=legacy_tehran_dt("'2026-11-26 11:00:00'"),
        updated_at_source=api_order_updated_at,
        details_synced_at=api_synced_at,
    )

    # Shifted Sari dump sale: raw UTC 06:45 (= 10:15 Tehran), mistakenly stored as 03:15 UTC (= 06:45 Tehran).
    dump_sari = PosSale.objects.create(
        source_id=6001,
        customer=customer,
        store_source_id=3,
        sales_line=SalesLine.SARI,
        type="sell",
        is_cancelled=False,
        created_at=legacy_tehran_dt("'2026-11-26 06:45:00'"),
        updated_at_source=legacy_tehran_dt("'2026-11-26 06:46:00'"),
    )
    dump_sari_item = PosSaleItem.objects.create(
        source_id=7001,
        pos_sale=dump_sari,
        product=prod,
        variant=var,
        quantity=2,
        amount=400_000,
        type="sell",
        created_at_source=legacy_tehran_dt("'2026-11-26 06:45:00'"),
    )

    # Post-dump API Sari sale at 10:33 Tehran (07:03 UTC) — must NOT be modified.
    api_sari_created = datetime(2026, 11, 27, 7, 3, 0, tzinfo=dt_timezone.utc)
    api_sari = PosSale.objects.create(
        source_id=6999,
        customer=customer,
        store_source_id=3,
        sales_line=SalesLine.SARI,
        type="sell",
        is_cancelled=False,
        created_at=api_sari_created,
        updated_at_source=api_sari_created,
    )
    PosSaleItem.objects.create(
        source_id=7999,
        pos_sale=api_sari,
        product=prod,
        variant=var,
        quantity=1,
        amount=400_000,
        type="sell",
        created_at_source=api_sari_created,
    )

    inv1 = OnlineInvoice.objects.create(
        source_id=8001,
        order_source_id=5002,
        order=ord2,
        amount=500_000,
        status="success",
        created_at=legacy_tehran_dt("'2026-11-26 10:00:00'"),
        updated_at_source=legacy_tehran_dt("'2026-11-26 10:05:00'"),
    )
    inv2 = OnlineInvoice.objects.create(
        source_id=8002,
        order_source_id=5002,
        order=ord2,
        amount=700_000,
        status="success",
        created_at=legacy_tehran_dt("'2026-11-26 11:00:00'"),
        updated_at_source=legacy_tehran_dt("'2026-11-26 11:20:00'"),
    )
    pay1 = OnlinePayment.objects.create(
        source_id=9001,
        invoice=inv1,
        gateway="digipay",
        status="success",
        amount=500_000,
        success_at=legacy_tehran_dt("'2026-11-26 10:04:00'"),
        paid_at=legacy_tehran_dt("'2026-11-26 10:04:00'"),
        created_at=legacy_tehran_dt("'2026-11-26 10:01:00'"),
        updated_at_source=legacy_tehran_dt("'2026-11-26 10:05:00'"),
    )
    pay2 = OnlinePayment.objects.create(
        source_id=9002,
        invoice=inv2,
        gateway="snapppay",
        status="success",
        amount=700_000,
        success_at=None,
        paid_at=legacy_tehran_dt("'2026-11-26 11:20:00'"),
        created_at=legacy_tehran_dt("'2026-11-26 11:01:00'"),
        updated_at_source=legacy_tehran_dt("'2026-11-26 11:02:00'"),
    )

    # Confirm commission endpoint sees the pre-fix bug (00:00..24:00 != 10:00..24:00 on 2026-11-26).
    user = User.objects.create_user(username="tz_mgr", password="secret", role=User.ROLE_MANAGER)
    client = APIClient()
    client.force_login(user)
    base_params = {"branch": "SARI", "from": "2026-11-26", "to": "2026-11-27"}
    before_00 = client.get("/api/store-map/commission/", {**base_params, "hour_from": "00:00", "hour_to": "24:00"}).json()
    before_10 = client.get("/api/store-map/commission/", {**base_params, "hour_from": "10:00", "hour_to": "24:00"}).json()
    assert before_00["total"]["units"] == 3
    assert before_10["total"]["units"] == 1

    # 1. Dry-run must report exact counts without mutating anything.
    dry_report = repair_dump_timestamps(apply=False)
    assert dry_report["applied"] is False
    assert dry_report["counts"] == {
        "customers": 1,
        "customer_addresses": 1,
        "products": 1,
        "variants": 1,
        "orders": 2,
        "pos_sales": 1,
        "pos_sale_items": 1,
        "online_invoices": 2,
        "online_payments": 2,
    }
    assert dry_report["sari_before"]["lt10"] == 1
    dump_sari.refresh_from_db()
    assert dump_sari.created_at == legacy_tehran_dt("'2026-11-26 06:45:00'")

    # 2. Apply repair via management command.
    out = StringIO()
    call_command("fix_dump_timestamps", "--apply", stdout=out)
    text_out = out.getvalue()
    assert "[APPLIED]" in text_out
    assert "lt10=0" in text_out

    for obj in (customer, addr, prod, var, ord1, ord2, dump_sari, dump_sari_item, api_sari, inv1, inv2, pay1, pay2):
        obj.refresh_from_db()

    assert customer.birth_date == date(1995, 3, 21)
    assert customer.created_at_source == as_dt("'2024-01-10 08:00:00'")
    assert addr.updated_at_source == as_dt("'2024-01-11 09:15:00'")
    assert prod.created_at_source == as_dt("'2024-02-01 07:00:00'")
    assert var.deleted_at == as_dt("'2025-01-01 12:00:00'")

    # Pre-2023 +04:30 DST row moved exactly +4h30m, plus synced details_synced_at.
    assert ord1.created_at == datetime(2022, 6, 1, 6, 45, 0, tzinfo=dt_timezone.utc)
    assert ord1.details_synced_at == ord1.created_at
    assert ord1.canceled_at == datetime(2022, 6, 2, 8, 0, 0, tzinfo=dt_timezone.utc)

    # Order with post-dump API details_synced_at & updated_at_source keeps those untouched while fixing created_at.
    assert ord2.created_at == as_dt("'2026-11-26 11:00:00'")
    assert ord2.updated_at_source == api_order_updated_at
    assert ord2.details_synced_at == api_synced_at

    # Customer first/last order stats refreshed cleanly across orders and pos_sales.
    assert customer.first_order_at == ord1.created_at
    assert customer.last_order_at == api_sari.created_at

    # Dump SARI sale moved to 10:15 Tehran; post-dump API sale stayed 10:33 Tehran.
    assert dump_sari.created_at == as_dt("'2026-11-26 06:45:00'")
    assert dump_sari.created_at.astimezone(TEHRAN).strftime("%H:%M") == "10:15"
    assert dump_sari_item.created_at_source == as_dt("'2026-11-26 06:45:00'")
    assert api_sari.created_at == api_sari_created

    # Invoices and payments (including paid_at fallback from inv.updated_at_source) repaired.
    assert inv2.updated_at_source == as_dt("'2026-11-26 11:20:00'")
    assert pay1.success_at == as_dt("'2026-11-26 10:04:00'")
    assert pay1.paid_at == as_dt("'2026-11-26 10:04:00'")
    assert pay2.paid_at == as_dt("'2026-11-26 11:20:00'")

    # Downstream aggregates refreshed and commission hours 00:00 vs 10:00 now agree completely.
    assert SalesDailySummary.objects.exists()
    assert CustomerMetrics.objects.filter(customer=customer).exists()
    after_00 = client.get("/api/store-map/commission/", {**base_params, "hour_from": "00:00", "hour_to": "24:00"}).json()
    after_10 = client.get("/api/store-map/commission/", {**base_params, "hour_from": "10:00", "hour_to": "24:00"}).json()
    assert after_00["total"]["units"] == 3
    assert after_10["total"]["units"] == 3

    # 3. Running a second time is strictly a zero-row no-op (never double-shifts).
    second_run = repair_dump_timestamps(apply=True, refresh=False)
    assert second_run["total_rows"] == 0
    assert all(v == 0 for v in second_run["counts"].values())
    assert second_run["sari_after"]["lt10"] == 0


@pytest.mark.django_db
def test_fix_dump_timestamps_missing_dump_raises_command_error(tmp_path):
    missing = tmp_path / "does_not_exist.sql"
    with pytest.raises(CommandError):
        call_command("fix_dump_timestamps", "--dump", str(missing))
