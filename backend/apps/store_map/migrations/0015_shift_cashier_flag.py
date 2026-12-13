from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("store_map", "0014_staff_grade_and_target"),
    ]

    operations = [
        migrations.AddField(
            model_name="storestaffshift",
            name="is_cashier",
            field=models.BooleanField(default=True),
        ),
    ]
