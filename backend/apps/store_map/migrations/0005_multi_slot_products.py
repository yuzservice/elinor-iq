import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("store_map", "0004_store_lines_and_staff"),
    ]

    operations = [
        migrations.AddField(
            model_name="slotproduct",
            name="position",
            field=models.PositiveSmallIntegerField(default=0),
        ),
        migrations.AlterField(
            model_name="slotproduct",
            name="slot",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.PROTECT,
                related_name="assignments",
                to="store_map.rackslot",
            ),
        ),
        migrations.AlterModelOptions(
            name="slotproduct",
            options={"ordering": ["position", "id"]},
        ),
        migrations.AddConstraint(
            model_name="slotproduct",
            constraint=models.UniqueConstraint(fields=("slot", "product"), name="store_slot_product_unique"),
        ),
    ]
