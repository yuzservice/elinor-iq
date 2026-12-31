import json

from django.core.management.base import BaseCommand, CommandError

from apps.integrations.elinor.client import ElinorApiError
from apps.integrations.elinor.level_export import ElinorLevelsClient, export_customer_levels


class Command(BaseCommand):
    help = "Push customer tiers from Elinor IQ to Elinor's customer-import-levels API."

    def add_arguments(self, parser):
        parser.add_argument("--url", default="", help="Override ELINOR_LEVELS_API_URL.")
        parser.add_argument("--api-key", default="", help="Override ELINOR_LEVELS_API_KEY.")
        parser.add_argument("--mobile", action="append", default=[], help="Target specific mobile(s); can be repeated.")
        parser.add_argument("--limit", type=int, default=None, help="Maximum number of customers to include.")
        parser.add_argument("--batch-size", type=int, default=50, help="Users per API request (default: 50).")
        parser.add_argument("--dry-run", action="store_true", help="Preview counts and sample payload without calling API.")
        parser.add_argument(
            "--skip-no-purchase",
            action="store_true",
            help="Skip customers with empty tier_code instead of mapping them to level_id=27.",
        )

    def handle(self, *args, **options):
        dry_run = bool(options["dry_run"])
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
