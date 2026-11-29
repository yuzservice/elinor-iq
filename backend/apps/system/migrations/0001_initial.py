from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="BrandingConfig",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("brand_eyebrow", models.CharField(blank=True, default="ELINOR BOUTIQUE", max_length=80)),
                ("header_title", models.CharField(blank=True, default="هوش فروشگاهی", max_length=80)),
                ("login_title", models.CharField(blank=True, default="ورود به هوش خرده‌فروشی", max_length=120)),
                ("login_subtitle", models.CharField(blank=True, default="فضای آرام مدیریت الینور. فقط برای تیم داخلی.", max_length=255)),
                ("logo_text", models.CharField(blank=True, default="E", max_length=4)),
                ("logo_data_url", models.TextField(blank=True, default="")),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "system_branding_config",
            },
        ),
    ]
