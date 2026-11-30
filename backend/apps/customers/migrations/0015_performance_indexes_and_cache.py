import django.contrib.postgres.indexes
from django.core import management
from django.db import migrations, models


def _create_cache_table(apps, schema_editor):
    management.call_command("createcachetable", database=schema_editor.connection.alias, verbosity=0)


class Migration(migrations.Migration):
    dependencies = [
        ("customers", "0014_customer_metrics_product_gin"),
    ]

    operations = [
        migrations.RunPython(_create_cache_table, reverse_code=migrations.RunPython.noop),
        migrations.AddIndex(
            model_name="customer",
            index=models.Index(fields=["created_at_source"], name="customers_created_src_idx"),
        ),
        migrations.AddIndex(
            model_name="customer",
            index=models.Index(fields=["last_name", "first_name", "-source_id"], name="customers_name_src_idx"),
        ),
        migrations.AddIndex(
            model_name="customer",
            index=models.Index(fields=["gender"], name="customers_gender_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=django.contrib.postgres.indexes.GinIndex(fields=["lines"], name="cm_lines_gin"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=django.contrib.postgres.indexes.GinIndex(fields=["payments"], name="cm_payments_gin"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=django.contrib.postgres.indexes.GinIndex(fields=["sizes"], name="cm_sizes_gin"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=django.contrib.postgres.indexes.GinIndex(fields=["cities"], name="cm_cities_gin"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=django.contrib.postgres.indexes.GinIndex(fields=["province_ids"], name="cm_province_ids_gin"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=django.contrib.postgres.indexes.GinIndex(fields=["city_ids"], name="cm_city_ids_gin"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["last_purchase_at", "customer"], name="cm_last_purch_cust_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["first_purchase_at", "customer"], name="cm_first_purch_cust_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["total_amount", "customer"], name="cm_total_amt_cust_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["avg_basket", "customer"], name="cm_avg_basket_cust_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["invoice_count", "customer"], name="cm_inv_cnt_cust_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["channel"], name="cm_channel_idx"),
        ),
        migrations.AddIndex(
            model_name="customermetrics",
            index=models.Index(fields=["birth_month"], name="cm_birth_month_idx"),
        ),
    ]
