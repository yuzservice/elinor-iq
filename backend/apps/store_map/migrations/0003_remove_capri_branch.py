from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("store_map", "0002_rack_templates"),
    ]

    operations = [
        migrations.AlterField(
            model_name="storelayout",
            name="branch",
            field=models.CharField(
                choices=[("ONLINE", "Online"), ("SARI", "Sari"), ("GORGAN", "Gorgan")],
                max_length=16,
                unique=True,
            ),
        ),
    ]
