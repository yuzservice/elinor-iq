import django.contrib.postgres.fields
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("store_map", "0011_commission_rate_unit_scale"),
    ]

    operations = [
        migrations.AddField(
            model_name="storecommissionstaff",
            name="cashier_ids",
            field=django.contrib.postgres.fields.ArrayField(
                base_field=models.BigIntegerField(), blank=True, default=list, size=None
            ),
        ),
        migrations.AddField(
            model_name="storecommissionstaff",
            name="cashier_rate",
            field=models.DecimalField(decimal_places=2, default=0, max_digits=18),
        ),
    ]
