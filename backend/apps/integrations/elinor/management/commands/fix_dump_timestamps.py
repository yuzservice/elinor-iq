from django.core.management.base import BaseCommand, CommandError

from apps.integrations.elinor.dump_import.timezone_repair import repair_dump_timestamps


class Command(BaseCommand):
    help = (
        "Idempotently repair historical dump timestamps that were shifted by interpreting UTC "
        "MariaDB dump strings as Asia/Tehran. Runs in --dry-run mode unless --apply is passed."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dump",
            default=None,
            help="Path to historical MariaDB SQL dump (defaults to latest successful ImportRun dump_path).",
        )
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Apply fixes in PostgreSQL and refresh daily/customer summaries (default is dry-run).",
        )
        parser.add_argument(
            "--skip-refresh",
            action="store_true",
            help="Skip refreshing daily_summary, products_daily, customer_metrics, and caches after --apply.",
        )

    def handle(self, *args, **options):
        apply = bool(options["apply"])
        skip_refresh = bool(options["skip_refresh"])
        progress = (lambda msg: self.stdout.write(msg)) if options.get("verbosity", 1) >= 1 else None
        try:
            report = repair_dump_timestamps(
                options["dump"],
                apply=apply,
                refresh=not skip_refresh,
                progress=progress,
            )
        except FileNotFoundError as exc:
            raise CommandError(str(exc)) from exc

        mode = "APPLIED" if apply else "DRY-RUN"
        self.stdout.write(f"[{mode}] dump={report['dump_path']} total={report['total_rows']}")
        before = report["sari_before"]
        after = report["sari_after"]
        self.stdout.write(
            f"  SARI before: n={before['total']} lt10={before['lt10']} ({before['min_time']} .. {before['max_time']})"
        )
        if apply:
            self.stdout.write(
                f"  SARI after:  n={after['total']} lt10={after['lt10']} ({after['min_time']} .. {after['max_time']})"
            )
            self.stdout.write(self.style.SUCCESS("Dump timestamp repair completed."))
        else:
            self.stdout.write(self.style.WARNING("Dry-run only. Re-run with --apply to modify database rows."))
