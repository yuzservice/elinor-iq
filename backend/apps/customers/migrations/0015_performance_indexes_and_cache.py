import django.contrib.postgres.indexes
from django.core import management
from django.db import migrations, models

_INDEX_SPECS = [
    ("customers", "Customer", models.Index(fields=["created_at_source"], name="customers_created_src_idx")),
    ("customers", "Customer", models.Index(fields=["last_name", "first_name", "-source_id"], name="customers_name_src_idx")),
    ("customers", "Customer", models.Index(fields=["gender"], name="customers_gender_idx")),
    ("customers", "CustomerMetrics", django.contrib.postgres.indexes.GinIndex(fields=["lines"], name="cm_lines_gin")),
    ("customers", "CustomerMetrics", django.contrib.postgres.indexes.GinIndex(fields=["payments"], name="cm_payments_gin")),
    ("customers", "CustomerMetrics", django.contrib.postgres.indexes.GinIndex(fields=["sizes"], name="cm_sizes_gin")),
    ("customers", "CustomerMetrics", django.contrib.postgres.indexes.GinIndex(fields=["cities"], name="cm_cities_gin")),
    ("customers", "CustomerMetrics", django.contrib.postgres.indexes.GinIndex(fields=["province_ids"], name="cm_province_ids_gin")),
    ("customers", "CustomerMetrics", django.contrib.postgres.indexes.GinIndex(fields=["city_ids"], name="cm_city_ids_gin")),
    ("customers", "CustomerMetrics", models.Index(fields=["last_purchase_at", "customer"], name="cm_last_purch_cust_idx")),
    ("customers", "CustomerMetrics", models.Index(fields=["first_purchase_at", "customer"], name="cm_first_purch_cust_idx")),
    ("customers", "CustomerMetrics", models.Index(fields=["total_amount", "customer"], name="cm_total_amt_cust_idx")),
    ("customers", "CustomerMetrics", models.Index(fields=["avg_basket", "customer"], name="cm_avg_basket_cust_idx")),
    ("customers", "CustomerMetrics", models.Index(fields=["invoice_count", "customer"], name="cm_inv_cnt_cust_idx")),
    ("customers", "CustomerMetrics", models.Index(fields=["channel"], name="cm_channel_idx")),
    ("customers", "CustomerMetrics", models.Index(fields=["birth_month"], name="cm_birth_month_idx")),
]


def _relation_exists(cursor, name):
    cursor.execute(
        "SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = current_schema() AND c.relname = %s",
        [name],
    )
    return cursor.fetchone() is not None


def _apply_forward(apps, schema_editor):
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(7412032)")
        cache_exists = _relation_exists(cursor, "django_cache")
    if not cache_exists:
        management.call_command("createcachetable", database=schema_editor.connection.alias, verbosity=0)

    for app_label, model_name, index in _INDEX_SPECS:
        model = apps.get_model(app_label, model_name)
        with schema_editor.connection.cursor() as cursor:
            exists = _relation_exists(cursor, index.name)
        if not exists:
            schema_editor.add_index(model, index)


def _apply_reverse(apps, schema_editor):
    for app_label, model_name, index in reversed(_INDEX_SPECS):
        model = apps.get_model(app_label, model_name)
        with schema_editor.connection.cursor() as cursor:
            exists = _relation_exists(cursor, index.name)
        if exists:
            schema_editor.remove_index(model, index)


class Migration(migrations.Migration):
    dependencies = [
        ("customers", "0014_customer_metrics_product_gin"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(_apply_forward, reverse_code=_apply_reverse),
            ],
            state_operations=[
                migrations.AddIndex(model_name=model_name.lower(), index=index)
                for _app, model_name, index in _INDEX_SPECS
            ],
        ),
    ]
