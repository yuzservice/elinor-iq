import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("store_map", "0005_multi_slot_products"),
    ]

    operations = [
        migrations.AddField(
            model_name="slotproducthistory",
            name="source",
            field=models.CharField(
                choices=[("live", "live"), ("backfill", "backfill"), ("sheet_import", "sheet_import")],
                default="live",
                max_length=16,
            ),
        ),
        migrations.AlterField(
            model_name="slotproducthistory",
            name="at",
            field=models.DateTimeField(db_index=True, default=django.utils.timezone.now),
        ),
        migrations.AddIndex(
            model_name="slotproducthistory",
            index=models.Index(fields=["slot", "at"], name="store_slot_hist_slot_at_idx"),
        ),
    ]
