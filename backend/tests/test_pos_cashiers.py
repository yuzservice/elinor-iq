from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.integrations.elinor.sync import pos_cashier_fields
from apps.sales.models import PosSale, SalesLine

TEHRAN = ZoneInfo("Asia/Tehran")

DUMP = """
INSERT INTO `admins` VALUES (53,'حدیث عمران - ساری','09201890078',NULL,'x',NULL,NULL,NULL,2);
INSERT INTO `mini_orders` VALUES (100,1,0,NULL,'sell','Modules\\\\Admin\\\\Entities\\\\Admin',53,'Modules\\\\Admin\\\\Entities\\\\Admin',53,NULL,NULL,NULL,NULL,3,'confirmed',0,0,NULL,NULL,0,0,0,NULL,NULL,0,0,0,0,0,0);
INSERT INTO `mini_orders` VALUES (101,1,0,NULL,'sell','Modules\\\\Admin\\\\Entities\\\\Admin',60,'Modules\\\\Admin\\\\Entities\\\\Admin',60,NULL,NULL,NULL,NULL,3,'confirmed',0,0,NULL,NULL,0,0,0,NULL,NULL,0,0,0,0,0,0);
"""


def _sale(source_id, *, cashier_source_id=None, cashier_name=""):
    return PosSale.objects.create(
        source_id=source_id,
        store_source_id=3,
        sales_line=SalesLine.SARI,
        type="sell",
        created_at=datetime(2026, 9, 23, 12, 0, tzinfo=TEHRAN),
        cashier_source_id=cashier_source_id,
        cashier_name=cashier_name,
    )


def test_pos_cashier_fields_prefers_the_embedded_creator_object():
    assert pos_cashier_fields(
        {"creatorable_id": 53, "creatorable": {"id": 53, "name": "  حدیث عمران - ساری "}}
    ) == {"cashier_source_id": 53, "cashier_name": "حدیث عمران - ساری"}
    assert pos_cashier_fields({"creatorable_id": 53}) == {"cashier_source_id": 53}
    assert pos_cashier_fields({}) == {}


@pytest.mark.django_db
def test_import_pos_cashiers_fills_ids_names_and_keeps_existing_rows(tmp_path):
    dump = tmp_path / "tiny.sql"
    dump.write_text(DUMP, encoding="utf-8")

    keep = _sale(100, cashier_source_id=99, cashier_name="نام از API")
    fill = _sale(101)
    missing = _sale(999)

    call_command("import_pos_cashiers", dump=str(dump), apply=True, verbosity=0)

    keep.refresh_from_db()
    fill.refresh_from_db()
    missing.refresh_from_db()

    assert (keep.cashier_source_id, keep.cashier_name) == (99, "نام از API")
    assert (fill.cashier_source_id, fill.cashier_name) == (60, "")
    assert (missing.cashier_source_id, missing.cashier_name) == (None, "")
    assert timezone.is_aware(fill.created_at)


@pytest.mark.django_db
def test_import_pos_cashiers_dry_run_changes_nothing(tmp_path):
    dump = tmp_path / "tiny.sql"
    dump.write_text(DUMP, encoding="utf-8")
    sale = _sale(100)

    call_command("import_pos_cashiers", dump=str(dump), verbosity=0)

    sale.refresh_from_db()
    assert sale.cashier_source_id is None
