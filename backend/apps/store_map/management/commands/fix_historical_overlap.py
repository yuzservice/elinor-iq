from django.core.management.base import BaseCommand

from apps.store_map.layout import repair_historical_backfill_overlap


class Command(BaseCommand):
    help = (
        "Idempotently clean up historical SlotProductHistory snapshots that absorbed earlier-dated "
        "backfills entered out of chronological order. Runs in --dry-run mode unless --apply is passed."
    )

    def add_arguments(self, parser):
        parser.add_argument("--branch", default=None, help="Optional branch code (e.g. SARI).")
        parser.add_argument("--apply", action="store_true", help="Write compensating clear/assign events.")

    def handle(self, *args, **options):
        apply = bool(options["apply"])
        report = repair_historical_backfill_overlap(options["branch"], apply=apply)
        mode = "APPLIED" if apply else "DRY-RUN"
        self.stdout.write(
            f"[{mode}] branches={len(report['branches'])} total_slots={report['total_slots']} total_events={report['total_events']}"
        )
        for branch_item in report["branches"]:
            self.stdout.write(f"  branch={branch_item['branch']}")
            for snap in branch_item["snapshots"]:
                self.stdout.write(f"    {snap['at']}: slots={snap['slots']} events={snap['events']}")
        if apply:
            self.stdout.write(self.style.SUCCESS("Historical layout overlap repair completed."))
        else:
            self.stdout.write(self.style.WARNING("Dry-run only. Re-run with --apply to write repairs."))
