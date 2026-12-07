from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.integrations.elinor.models import SyncCursor, SyncRun
from apps.integrations.elinor.sync import SyncService
from apps.sales.models import Order, PosSale


class Command(BaseCommand):
    help = "Run the hourly Elinor sync: recent online orders, online details, and POS sales."

    def add_arguments(self, parser):
        parser.add_argument(
            "--nightly",
            action="store_true",
            help="Force-recheck the last 7 closed days once per day to catch late edits/cancellations.",
        )

    def handle(self, *args, **options):
        if options.get("nightly"):
            today = timezone.localdate()
            cursor, _ = SyncCursor.objects.get_or_create(key="nightly_recheck", defaults={"value": {}})
            if (cursor.value or {}).get("last_date") == today.isoformat():
                self.stdout.write("Nightly 7-day recheck already ran today; skipping.")
                return
            start = today - timedelta(days=7)
            end = today - timedelta(days=2)
            if start <= end:
                run = SyncService(SyncRun.KIND_POS).execute_pos(
                    start_date=start,
                    end_date=end,
                    force=True,
                )
                if run.status == SyncRun.STATUS_SUCCESS:
                    cursor.value = {"last_date": today.isoformat()}
                    cursor.save(update_fields=["value", "updated_at"])
                self.stdout.write(f"Nightly 7-day recheck finished: status={run.status}")
            return

        service = SyncService(SyncRun.KIND_HOURLY)
        run = service.execute_hourly()
        report = run.report or {}
        self.stdout.write(self.style.SUCCESS("Hourly sync finished."))
        self.stdout.write(f"Status: {run.status}")
        self.stdout.write(f"Online window: {run.window_start} → {run.window_end}")
        self.stdout.write(f"Online orders upserted: {run.orders_upserted}")
        self.stdout.write(f"Online items upserted: {run.items_upserted}")
        self.stdout.write(f"POS sales upserted: {report.get('pos_sales_upserted', 0)}")
        self.stdout.write(f"POS items upserted: {report.get('pos_items_upserted', 0)}")
        self.stdout.write(f"Orders total: {Order.objects.count()}")
        self.stdout.write(f"POS sales total: {PosSale.objects.count()}")
        self.stdout.write(f"API requests: {run.requests_made}")
        try:
            from apps.customers.list_query import warm_customers_cache

            changed = bool(run.orders_upserted or report.get("pos_sales_upserted"))
            warm_customers_cache(force=changed)
        except Exception:
            pass
        if run.error_message:
            self.stdout.write(self.style.WARNING(run.error_message))
