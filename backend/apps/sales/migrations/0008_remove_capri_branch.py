from django.db import migrations, models


def delete_capri_rows(apps, schema_editor):
    for app_label, model_name, filters in (
        ("sales", "PosSale", {"sales_line": "CAPRI"}),
        ("sales", "SalesTarget", {"sales_line": "CAPRI"}),
        ("sales", "SalesTargetAudit", {"sales_line": "CAPRI"}),
        ("sales", "SalesDailySummary", {"sales_line": "CAPRI"}),
        ("sales", "Store", {"source_id": 4}),
        ("products", "ProductDailySales", {"sales_line": "CAPRI"}),
        ("elinor", "PosDaySync", {"branch": "capri"}),
        ("store_map", "StoreLayout", {"branch": "CAPRI"}),
    ):
        try:
            model = apps.get_model(app_label, model_name)
        except LookupError:
            continue
        model.objects.filter(**filters).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("sales", "0007_sales_daily_summary"),
    ]

    operations = [
        migrations.RunPython(delete_capri_rows, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="salestarget",
            name="sales_line",
            field=models.CharField(
                choices=[("ONLINE", "Online"), ("SARI", "Sari"), ("GORGAN", "Gorgan")],
                max_length=16,
            ),
        ),
    ]
