from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from apps.integrations.elinor.dump_import.parser import iter_insert_tuples, unquote
from apps.integrations.elinor.dump_import.timezone_repair import resolve_dump_path
from apps.integrations.elinor.parsers import as_int
from apps.sales.models import PosSale

# `mini_orders` dump columns: id, customer_id, discount_amount, description, type, creatorable_type,
# creatorable_id, updaterable_type, updaterable_id, created_at, updated_at, tracking_code,
# transaction_id, store_id, confirmed, ...
CREATOR_IDX = 6
STORE_IDX = 13
CHUNK = 2000


class Command(BaseCommand):
    """Put the POS cashier (invoice creator) on every POS sale, from the historical MariaDB dump.

    Elinor keeps the cashier in `mini_orders.creatorable_id` (always an `admins` row). The API returns it as
    `creatorable` for new invoices; this command covers the history that is only in the dump. Rows that already
    carry a cashier (from the API) are left alone. Runs in --dry-run mode unless --apply is passed.
    """

    help = "Fill PosSale cashier id/name from the historical dump (dry-run unless --apply)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dump",
            default=None,
            help="Path to the historical MariaDB SQL dump (defaults to the latest successful ImportRun dump_path).",
        )
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Write the cashier fields to PostgreSQL (default is dry-run).",
        )
        parser.add_argument(
            "--overwrite-names",
            action="store_true",
            help="Also replace an existing cashier_name with the dump's name (default keeps the API name).",
        )

    def handle(self, *args, **options):
        apply = bool(options["apply"])
        overwrite_names = bool(options["overwrite_names"])
        try:
            dump = resolve_dump_path(options["dump"])
        except FileNotFoundError as exc:
            raise CommandError(str(exc)) from exc

        admins = {}
        by_cashier = {}
        unknown_creator = 0
        for table, fields in iter_insert_tuples(str(dump), ["admins", "mini_orders"]):
            if table == "admins":
                admin_id = as_int(fields[0] if fields else None, default=None)
                if admin_id is not None:
                    admins[admin_id] = (unquote(fields[1] if len(fields) > 1 else None) or "").strip()
                continue
            if len(fields) <= CREATOR_IDX:
                continue
            source_id = as_int(fields[0], default=None)
            creator_id = as_int(fields[CREATOR_IDX], default=None)
            if source_id is None or creator_id is None:
                unknown_creator += 1
                continue
            by_cashier.setdefault(creator_id, []).append(source_id)

        if not by_cashier:
            raise CommandError("No mini_orders rows with a creator found in the dump.")

        mode = "APPLIED" if apply else "DRY-RUN"
        self.stdout.write(f"[{mode}] dump={dump}")

        would_update = 0
        for creator_id, source_ids in sorted(by_cashier.items(), key=lambda item: -len(item[1])):
            name = admins.get(creator_id, "")
            touched = 0
            for start in range(0, len(source_ids), CHUNK):
                chunk = source_ids[start : start + CHUNK]
                scope = PosSale.objects.filter(source_id__in=chunk)
                if overwrite_names:
                    scope = scope.filter(Q(cashier_source_id__isnull=True) | Q(cashier_name=""))
                else:
                    scope = scope.filter(cashier_source_id__isnull=True)
                if apply:
                    touched += scope.update(cashier_source_id=creator_id, cashier_name=name[:120])
                else:
                    touched += scope.count()
            would_update += touched
            label = name or "(بدون نام — حساب حذف‌شده)"
            self.stdout.write(f"  admin {creator_id:>4} {label}: dump={len(source_ids)} rows, matched={touched}")

        if unknown_creator:
            self.stdout.write(self.style.WARNING(f"  mini_orders without a creator: {unknown_creator}"))
        if apply:
            self.stdout.write(self.style.SUCCESS(f"Cashier fields written on {would_update} POS sales."))
        else:
            self.stdout.write(
                self.style.WARNING(
                    f"Dry-run only: {would_update} POS sales would get a cashier. Re-run with --apply."
                )
            )
