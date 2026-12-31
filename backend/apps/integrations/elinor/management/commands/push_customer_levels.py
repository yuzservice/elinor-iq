import json

from django.core.management.base import BaseCommand, CommandError

from apps.integrations.elinor.client import ElinorApiError
from apps.integrations.elinor.level_export import (
    DEFAULT_LEVELS_BATCH_SIZE,
    ElinorLevelsClient,
    export_customer_levels,
    run_customer_levels_export,
)


class Command(BaseCommand):
    help = "Push customer tiers from Elinor IQ to Elinor's customer-import-levels API."

    def add_arguments(self, parser):
        parser.add_argument("--url", default="", help="Override ELINOR_LEVELS_API_URL.")
        parser.add_argument("--api-key", default="", help="Override ELINOR_LEVELS_API_KEY.")
        parser.add_argument("--mobile", action="append", default=[], help="Target specific mobile(s); can be repeated.")
        parser.add_argument("--limit", type=int, default=None, help="Maximum number of customers to include.")
        parser.add_argument(
            "--batch-size",
            type=int,
            default=DEFAULT_LEVELS_BATCH_SIZE,
            help=f"Users per API request (default: {DEFAULT_LEVELS_BATCH_SIZE}).",
        )
        parser.add_argument("--dry-run", action="store_true", help="Preview counts and sample payload without calling API.")
        parser.add_argument("--if-due", action="store_true", help="Run only when the 60-day schedule is due.")
        parser.add_argument("--force", action="store_true", help="Ignore schedule interval when used with --if-due.")
        parser.add_argument("--restart", action="store_true", help="Ignore any saved checkpoint and start from the beginning.")
        parser.add_argument(
            "--skip-no-purchase",
            action="store_true",
            help="Skip customers with empty tier_code instead of mapping them to level_id=27.",
        )

    def handle(self, *args, **options):
        dry_run = bool(options["dry_run"])
        if options["if_due"] and not dry_run and not options["mobile"] and options["limit"] is None:
            client = None
            if options["url"] or options["api_key"]:
                client = ElinorLevelsClient(url=options["url"] or None, api_key=options["api_key"] or None)
            try:
                summary = run_customer_levels_export(
                    client=client,
                    batch_size=options["batch_size"],
                    force=bool(options["force"]),
                    if_due=True,
                    restart=bool(options["restart"]),
                )
            except ElinorApiError as exc:
                raise CommandError(f"{exc} (status={exc.status_code}, payload={exc.payload})") from exc
            self.stdout.write(json.dumps(summary, ensure_ascii=False, indent=2))
            return

        client = None
        if not dry_run:
            client = ElinorLevelsClient(url=options["url"] or None, api_key=options["api_key"] or None)
        try:
            summary = export_customer_levels(
                client=client,
                mobiles=options["mobile"],
                limit=options["limit"],
                batch_size=options["batch_size"],
                dry_run=dry_run,
                include_no_purchase=not bool(options["skip_no_purchase"]),
            )
        except ElinorApiError as exc:
            raise CommandError(f"{exc} (status={exc.status_code}, payload={exc.payload})") from exc

        self.stdout.write(json.dumps(summary, ensure_ascii=False, indent=2))
