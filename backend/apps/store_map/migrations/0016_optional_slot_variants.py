import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("store_map", "0015_shift_cashier_flag"),
        ("products", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="slotproduct",
            name="variant",
            field=models.ForeignKey(
                blank=True,
                db_constraint=False,
                null=True,
                on_delete=django.db.models.deletion.DO_NOTHING,
                related_name="+",
                to="products.variant",
            ),
        ),
        migrations.AddField(
            model_name="slotproducthistory",
            name="old_variant",
            field=models.ForeignKey(
                blank=True,
                db_constraint=False,
                null=True,
                on_delete=django.db.models.deletion.DO_NOTHING,
                related_name="+",
                to="products.variant",
            ),
        ),
        migrations.AddField(
            model_name="slotproducthistory",
            name="new_variant",
            field=models.ForeignKey(
                blank=True,
                db_constraint=False,
                null=True,
                on_delete=django.db.models.deletion.DO_NOTHING,
                related_name="+",
                to="products.variant",
            ),
        ),
        migrations.RemoveConstraint(
            model_name="slotproduct",
            name="store_slot_product_unique",
        ),
        migrations.AddConstraint(
            model_name="slotproduct",
            constraint=models.UniqueConstraint(
                fields=("slot", "product", "variant"),
                nulls_distinct=False,
                name="store_slot_product_variant_unique",
            ),
        ),
    ]
