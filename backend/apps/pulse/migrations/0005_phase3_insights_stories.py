import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("pulse", "0004_phase22_small_covers"),
    ]

    operations = [
        migrations.AddField(
            model_name="igaccount",
            name="audience_demographics",
            field=models.JSONField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccount",
            name="audience_updated_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccountdaily",
            name="accounts_engaged",
            field=models.BigIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccountdaily",
            name="follows",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccountdaily",
            name="link_taps",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccountdaily",
            name="profile_views",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccountdaily",
            name="total_interactions",
            field=models.BigIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="igaccountdaily",
            name="unfollows",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name="IgStory",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("ig_media_id", models.CharField(max_length=64, unique=True)),
                ("zernio_id", models.CharField(blank=True, max_length=64, null=True, unique=True)),
                ("media_type", models.CharField(blank=True, max_length=16)),
                ("caption", models.TextField(blank=True)),
                ("media_url", models.TextField(blank=True)),
                ("published_at", models.DateTimeField(db_index=True)),
                ("expires_at", models.DateTimeField(blank=True, null=True)),
                ("views", models.BigIntegerField(blank=True, null=True)),
                ("reach", models.BigIntegerField(blank=True, null=True)),
                ("replies", models.IntegerField(blank=True, null=True)),
                ("shares", models.IntegerField(blank=True, null=True)),
                ("taps_forward", models.IntegerField(blank=True, null=True)),
                ("taps_back", models.IntegerField(blank=True, null=True)),
                ("exits", models.IntegerField(blank=True, null=True)),
                ("link_clicks", models.IntegerField(blank=True, null=True)),
                ("codes", models.JSONField(blank=True, default=list)),
                ("metrics_updated_at", models.DateTimeField(blank=True, null=True)),
                (
                    "account",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="stories",
                        to="pulse.igaccount",
                    ),
                ),
            ],
            options={
                "db_table": "ig_stories",
                "ordering": ["-published_at"],
            },
        ),
    ]
