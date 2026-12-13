from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("store_map", "0013_store_upcoming_product"),
    ]

    operations = [
        migrations.AddField(
            model_name="storecommissionstaff",
            name="grade",
            field=models.CharField(blank=True, default="", max_length=4),
        ),
        migrations.AddField(
            model_name="storecommissionstaff",
            name="monthly_target_commission",
            field=models.BigIntegerField(default=0),
        ),
    ]
