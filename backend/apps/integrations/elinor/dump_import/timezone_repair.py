"""Idempotent repair for MariaDB dump timestamps previously imported as Asia/Tehran instead of UTC."""

from __future__ import annotations

import csv
import tempfile
from dataclasses import dataclass
from pathlib import Path

from django.db import connection, transaction

from apps.core import home_cache
from apps.customers.list_query import warm_customers_cache
from apps.customers.metrics import refresh_customer_metrics
from apps.integrations.elinor.dump_import.load import _refresh_customer_stats
from apps.integrations.elinor.dump_import.mapping import (
    as_dt,
    as_int,
    as_text,
    csv_cell,
    date_repair_pair,
    dt_repair_pair,
)
from apps.integrations.elinor.dump_import.parser import iter_insert_tuples
from apps.integrations.elinor.dump_import.runner import DEFAULT_DUMP
from apps.integrations.elinor.gateway_payments import GATEWAY_METRICS, is_order_payable_type
from apps.integrations.elinor.models import ImportRun
from apps.products.daily import run_daily
from apps.sales.daily_summary import refresh_daily_summary


@dataclass(frozen=True)
class ColumnSpec:
    db_column: str
    dump_index: int
    kind: str  # "dt" | "date"

    @property
    def pg_type(self) -> str:
        return "date" if self.kind == "date" else "timestamptz"


@dataclass(frozen=True)
class RepairTableSpec:
    dump_table: str
    db_table: str
    columns: tuple[ColumnSpec, ...]
    require_created_index: int | None = None
    row_filter: str | None = None

    @property
    def staging_table(self) -> str:
        return f"stg_tzfix_{self.dump_table}"

    @property
    def staging_columns(self) -> list[str]:
        cols = ["source_id"]
        for spec in self.columns:
            cols.append(f"old_{spec.db_column}")
            cols.append(f"new_{spec.db_column}")
        return cols


# Order ensures online_invoices is repaired before online_payments.paid_at recomputation.
REPAIR_SPECS: tuple[RepairTableSpec, ...] = (
    RepairTableSpec(
        dump_table="customers",
        db_table="customers",
        columns=(
            ColumnSpec("birth_date", 9, "date"),
            ColumnSpec("created_at_source", 16, "dt"),
            ColumnSpec("updated_at_source", 17, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="addresses",
        db_table="customer_addresses",
        columns=(
            ColumnSpec("created_at_source", 13, "dt"),
            ColumnSpec("updated_at_source", 14, "dt"),
            ColumnSpec("deleted_at", 15, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="products",
        db_table="products",
        columns=(
            ColumnSpec("created_at_source", 28, "dt"),
            ColumnSpec("updated_at_source", 29, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="varieties",
        db_table="variants",
        columns=(
            ColumnSpec("deleted_at", 14, "dt"),
            ColumnSpec("created_at_source", 15, "dt"),
            ColumnSpec("updated_at_source", 16, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="orders",
        db_table="orders",
        require_created_index=21,
        columns=(
            ColumnSpec("canceled_at", 42, "dt"),
            ColumnSpec("created_at", 21, "dt"),
            ColumnSpec("updated_at_source", 22, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="mini_orders",
        db_table="pos_sales",
        require_created_index=9,
        columns=(
            ColumnSpec("deleted_at", 23, "dt"),
            ColumnSpec("created_at", 9, "dt"),
            ColumnSpec("updated_at_source", 10, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="mini_order_items",
        db_table="pos_sale_items",
        columns=(
            ColumnSpec("deleted_at", 16, "dt"),
            ColumnSpec("created_at_source", 11, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="invoices",
        db_table="online_invoices",
        require_created_index=10,
        row_filter="invoice",
        columns=(
            ColumnSpec("created_at", 10, "dt"),
            ColumnSpec("updated_at_source", 11, "dt"),
        ),
    ),
    RepairTableSpec(
        dump_table="payments",
        db_table="online_payments",
        require_created_index=8,
        row_filter="payment",
        columns=(
            ColumnSpec("success_at", 7, "dt"),
            ColumnSpec("created_at", 8, "dt"),
            ColumnSpec("updated_at_source", 9, "dt"),
        ),
    ),
)

_SPEC_BY_DUMP_TABLE = {spec.dump_table: spec for spec in REPAIR_SPECS}


def resolve_dump_path(dump_path: str | Path | None = None) -> Path:
    if dump_path:
        candidate = Path(dump_path)
        if not candidate.exists():
            raise FileNotFoundError(f"Dump file not found: {candidate}")
        return candidate

    latest = (
        ImportRun.objects.filter(kind=ImportRun.KIND_CORE, status=ImportRun.STATUS_SUCCESS)
        .exclude(dump_path="")
        .order_by("-finished_at", "-id")
        .first()
    )
    if latest and Path(latest.dump_path).exists():
        return Path(latest.dump_path)

    default_candidate = Path(DEFAULT_DUMP)
    if default_candidate.exists():
        return default_candidate

    recorded = latest.dump_path if latest else "(none)"
    raise FileNotFoundError(f"No readable historical dump found (latest ImportRun={recorded}, default={DEFAULT_DUMP}).")


def _field(fields: list[str], idx: int) -> str | None:
    return fields[idx] if idx < len(fields) else None


def _row_allowed(spec: RepairTableSpec, fields: list[str]) -> bool:
    if spec.row_filter == "invoice":
        return is_order_payable_type(as_text(_field(fields, 5)))
    if spec.row_filter == "payment":
        return (as_text(_field(fields, 4)) or "").strip().lower() in GATEWAY_METRICS
    return True


def _parse_pair(kind: str, token: str | None) -> tuple[str | None, str | None]:
    if kind == "date":
        return date_repair_pair(token)
    return dt_repair_pair(token)


def _extract_repair_csvs(dump_path: Path, work_dir: Path) -> dict[str, Path]:
    paths: dict[str, Path] = {}
    handles = {}
    writers = {}
    try:
        for spec in REPAIR_SPECS:
            csv_path = work_dir / f"{spec.dump_table}.csv"
            paths[spec.dump_table] = csv_path
            handle = open(csv_path, "w", encoding="utf-8", newline="")
            handles[spec.dump_table] = handle
            writers[spec.dump_table] = csv.writer(handle)

        for table, fields in iter_insert_tuples(str(dump_path), _SPEC_BY_DUMP_TABLE.keys()):
            spec = _SPEC_BY_DUMP_TABLE[table]
            if not _row_allowed(spec, fields):
                continue
            source_id = as_int(_field(fields, 0))
            if source_id is None:
                continue
            if spec.require_created_index is not None and as_dt(_field(fields, spec.require_created_index)) is None:
                continue

            row = [csv_cell(source_id)]
            any_diff = False
            for col in spec.columns:
                old_val, new_val = _parse_pair(col.kind, _field(fields, col.dump_index))
                if old_val != new_val:
                    any_diff = True
                row.append(csv_cell(old_val))
                row.append(csv_cell(new_val))
            if any_diff:
                writers[table].writerow(row)
    finally:
        for handle in handles.values():
            handle.close()
    return paths


def _create_and_load_staging(cursor, spec: RepairTableSpec, csv_path: Path) -> None:
    col_defs = ["source_id bigint"]
    for col in spec.columns:
        col_defs.append(f"old_{col.db_column} {col.pg_type}")
        col_defs.append(f"new_{col.db_column} {col.pg_type}")
    cursor.execute(f"DROP TABLE IF EXISTS pg_temp.{spec.staging_table}")
    cursor.execute(f"CREATE TEMP TABLE {spec.staging_table} ({', '.join(col_defs)}) ON COMMIT DROP")

    cols_sql = ", ".join(spec.staging_columns)
    with open(csv_path, "r", encoding="utf-8") as handle:
        with cursor.copy(f"COPY {spec.staging_table} ({cols_sql}) FROM STDIN WITH (FORMAT csv)") as copy:
            while chunk := handle.read(1024 * 1024):
                copy.write(chunk)
    cursor.execute(f"CREATE INDEX ON {spec.staging_table} (source_id)")
    cursor.execute(f"ANALYZE {spec.staging_table}")


def _column_match_expr(alias_t: str, alias_s: str, col: str) -> str:
    return (
        f"({alias_t}.{col} IS NOT DISTINCT FROM {alias_s}.old_{col} "
        f"AND {alias_s}.new_{col} IS DISTINCT FROM {alias_s}.old_{col})"
    )


def _table_predicates_and_sets(spec: RepairTableSpec) -> tuple[list[str], list[str]]:
    predicates: list[str] = []
    assignments: list[str] = []
    for col_spec in spec.columns:
        col = col_spec.db_column
        cond = _column_match_expr("t", "s", col)
        predicates.append(cond)
        assignments.append(f"{col} = CASE WHEN {cond} THEN s.new_{col} ELSE t.{col} END")

    if spec.db_table == "orders":
        synced_cond = (
            "(t.details_synced_at IS NOT DISTINCT FROM s.old_created_at "
            "AND s.new_created_at IS DISTINCT FROM s.old_created_at)"
        )
        predicates.append(synced_cond)
        assignments.append(f"details_synced_at = CASE WHEN {synced_cond} THEN s.new_created_at ELSE t.details_synced_at END")

    return predicates, assignments


def _apply_or_count_standard(cursor, spec: RepairTableSpec, *, apply: bool) -> int:
    predicates, assignments = _table_predicates_and_sets(spec)
    where_cond = " OR ".join(predicates)
    if not apply:
        cursor.execute(
            f"""
            SELECT COUNT(*)
            FROM {spec.db_table} AS t
            JOIN {spec.staging_table} AS s ON t.source_id = s.source_id
            WHERE {where_cond}
            """
        )
        return int(cursor.fetchone()[0])

    cursor.execute(
        f"""
        UPDATE {spec.db_table} AS t
        SET {', '.join(assignments)}
        FROM {spec.staging_table} AS s
        WHERE t.source_id = s.source_id
          AND ({where_cond})
        """
    )
    return int(cursor.rowcount)


def _apply_or_count_online_payments(cursor, spec: RepairTableSpec, *, apply: bool) -> int:
    predicates, assignments = _table_predicates_and_sets(spec)
    inv_old_upd = (
        "CASE WHEN s.si_source_id IS NOT NULL "
        "AND (s.inv_upd IS NOT DISTINCT FROM s.si_old_upd OR s.inv_upd IS NOT DISTINCT FROM s.si_new_upd) "
        "THEN s.si_old_upd ELSE s.inv_upd END"
    )
    inv_new_upd = (
        "CASE WHEN s.si_source_id IS NOT NULL "
        "AND (s.inv_upd IS NOT DISTINCT FROM s.si_old_upd OR s.inv_upd IS NOT DISTINCT FROM s.si_new_upd) "
        "THEN s.si_new_upd ELSE s.inv_upd END"
    )
    inv_old_crt = (
        "CASE WHEN s.si_source_id IS NOT NULL "
        "AND (s.inv_crt IS NOT DISTINCT FROM s.si_old_crt OR s.inv_crt IS NOT DISTINCT FROM s.si_new_crt) "
        "THEN s.si_old_crt ELSE s.inv_crt END"
    )
    inv_new_crt = (
        "CASE WHEN s.si_source_id IS NOT NULL "
        "AND (s.inv_crt IS NOT DISTINCT FROM s.si_old_crt OR s.inv_crt IS NOT DISTINCT FROM s.si_new_crt) "
        "THEN s.si_new_crt ELSE s.inv_crt END"
    )

    old_paid_at = f"COALESCE(s.old_success_at, {inv_old_upd}, s.old_created_at, {inv_old_crt})"
    new_paid_at = f"COALESCE(s.new_success_at, {inv_new_upd}, s.new_created_at, {inv_new_crt})"
    paid_cond = f"(t.paid_at IS NOT DISTINCT FROM {old_paid_at} AND {new_paid_at} IS DISTINCT FROM {old_paid_at})"

    predicates.append(paid_cond)
    assignments.append(f"paid_at = CASE WHEN {paid_cond} THEN {new_paid_at} ELSE t.paid_at END")
    where_cond = " OR ".join(predicates)

    join_sql = f"""
        SELECT
            p0.id AS pay_id,
            sp.source_id,
            sp.old_success_at,
            sp.new_success_at,
            sp.old_created_at,
            sp.new_created_at,
            sp.old_updated_at_source,
            sp.new_updated_at_source,
            si.source_id AS si_source_id,
            inv.updated_at_source AS inv_upd,
            inv.created_at AS inv_crt,
            si.old_updated_at_source AS si_old_upd,
            si.new_updated_at_source AS si_new_upd,
            si.old_created_at AS si_old_crt,
            si.new_created_at AS si_new_crt
        FROM online_payments AS p0
        JOIN {spec.staging_table} AS sp ON sp.source_id = p0.source_id
        LEFT JOIN online_invoices AS inv ON inv.id = p0.invoice_id
        LEFT JOIN stg_tzfix_invoices AS si ON si.source_id = inv.source_id
    """

    if not apply:
        cursor.execute(
            f"""
            SELECT COUNT(*)
            FROM ({join_sql}) AS s
            JOIN online_payments AS t ON t.id = s.pay_id
            WHERE {where_cond}
            """
        )
        return int(cursor.fetchone()[0])

    cursor.execute(
        f"""
        UPDATE online_payments AS t
        SET {', '.join(assignments)}
        FROM ({join_sql}) AS s
        WHERE t.id = s.pay_id
          AND ({where_cond})
        """
    )
    return int(cursor.rowcount)


def sari_hour_summary() -> dict[str, object]:
    """Inspect SARI POS sales clock hours (Asia/Tehran) to verify morning opening bounds."""
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT
                COUNT(*),
                COUNT(*) FILTER (WHERE EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Tehran')) < 10),
                TO_CHAR(MIN((created_at AT TIME ZONE 'Asia/Tehran')::time), 'HH24:MI'),
                TO_CHAR(MAX((created_at AT TIME ZONE 'Asia/Tehran')::time), 'HH24:MI')
            FROM pos_sales
            WHERE sales_line = 'SARI'
            """
        )
        total, lt10, min_time, max_time = cursor.fetchone()
    return {
        "total": int(total or 0),
        "lt10": int(lt10 or 0),
        "min_time": min_time or "-",
        "max_time": max_time or "-",
    }


def _refresh_downstream_views() -> None:
    refresh_daily_summary()
    run_daily(if_due=False)
    refresh_customer_metrics()
    warm_customers_cache(force=True)
    home_cache.clear()


def repair_dump_timestamps(
    dump_path: str | Path | None = None,
    *,
    apply: bool = False,
    refresh: bool = True,
    progress=None,
) -> dict[str, object]:
    """Repair historical dump rows that were shifted by parsing UTC strings as Asia/Tehran.

    Dry-run by default (`apply=False`). Never modifies API-synced rows added or updated after import.
    """
    resolved = resolve_dump_path(dump_path)
    before_sari = sari_hour_summary()
    counts: dict[str, int] = {}
    notify = progress or (lambda _msg: None)

    notify(f"Scanning dump {resolved} ...")
    with tempfile.TemporaryDirectory(prefix="elinor_tz_repair_") as tmp:
        csv_paths = _extract_repair_csvs(resolved, Path(tmp))
        notify("Loading staging tables and checking/updating PostgreSQL ...")
        with transaction.atomic(), connection.cursor() as cursor:
            if apply:
                cursor.execute("SET LOCAL synchronous_commit TO OFF")
            for spec in REPAIR_SPECS:
                _create_and_load_staging(cursor, spec, csv_paths[spec.dump_table])
                if spec.db_table == "online_payments":
                    counts[spec.db_table] = _apply_or_count_online_payments(cursor, spec, apply=apply)
                else:
                    counts[spec.db_table] = _apply_or_count_standard(cursor, spec, apply=apply)
                notify(f"  {spec.db_table}: {counts[spec.db_table]}")
            if apply:
                _refresh_customer_stats(cursor)
            for spec in reversed(REPAIR_SPECS):
                cursor.execute(f"DROP TABLE IF EXISTS pg_temp.{spec.staging_table}")

    if apply and refresh:
        notify("Refreshing daily summaries, customer metrics, and caches ...")
        _refresh_downstream_views()

    after_sari = sari_hour_summary()
    return {
        "dump_path": str(resolved),
        "applied": apply,
        "counts": counts,
        "total_rows": sum(counts.values()),
        "sari_before": before_sari,
        "sari_after": after_sari,
    }
