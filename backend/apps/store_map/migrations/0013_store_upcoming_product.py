import django.db.models.deletion
from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [
        ("store_map", "0012_staff_cashiers"),
        ("products", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="StoreUpcomingProduct",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("branch", models.CharField(choices=[("ONLINE", "Online"), ("SARI", "Sari"), ("GORGAN", "Gorgan")], max_length=16)),
                ("product", models.ForeignKey(db_constraint=False, on_delete=django.db.models.deletion.DO_NOTHING, related_name="+", to="products.product")),
            ],
            options={
                "db_table": "store_upcoming_products",
                "constraints": [models.UniqueConstraint(fields=("branch", "product"), name="store_upcoming_branch_product")],
            },
        ),
    ]
