import { Fragment, useState } from "react";
import { toFaDigits } from "../../lib/dates";
import { formatNumber, formatToman } from "../../lib/format";
import type { RackCommissionResponse, RackCommissionStaffRow } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const GHOST = "min-h-[32px] cursor-pointer rounded-[9px] border border-line bg-transparent px-3 text-[11.5px] font-semibold text-muted hover:bg-hover hover:text-ink disabled:opacity-40";
const fmt = (n: number) => toFaDigits(n.toLocaleString("en-US"));

function csvCell(value: string | number | null | undefined): string {
  const s = String(value ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function lineTagsFor(row: RackCommissionStaffRow): string[] {
  const names = [
    ...row.by_line.map((l) => l.line_name).filter(Boolean),
    ...(row.by_cashier ?? []).map((c) => c.name).filter(Boolean),
  ];
  if (names.length) return Array.from(new Set(names));
  return row.by_rack.map((r) => toFaDigits(r.rack_code));
}

function exportCommissionCsv(data: RackCommissionResponse) {
  const headers = [
    "کارمند",
    "گرید",
    "تعداد کالا",
    "فاکتور صندوق",
    "سهم فروش (تومان)",
    "پورسانت رگال (تومان)",
    "پورسانت صندوق (تومان)",
    "جمع کل پورسانت (تومان)",
    "تارگت ماهانه (تومان)",
    "درصد تحقق تارگت",
    "دسته رگال",
  ];
  const rows = data.staff_rows.map((row) => {
    const rackComm = row.commission;
    const cashierComm = row.cashier_commission ?? 0;
    const totalComm = row.total_commission ?? rackComm + cashierComm;
    const target = row.monthly_target_commission ?? 0;
    const pct = row.target_progress_percent ?? (target > 0 ? Math.round((totalComm / target) * 1000) / 10 : "");
    return [
      row.name,
      row.grade || "",
      row.units,
      row.cashier_invoices ?? 0,
      row.revenue_share,
      rackComm,
      cashierComm,
      totalComm,
      target,
      pct === "" ? "" : `${pct}%`,
      lineTagsFor(row).join(" | "),
    ]
      .map(csvCell)
      .join(",");
  });
  const csv = "\uFEFF" + [headers.map(csvCell).join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `commission-${data.branch}-${data.range.from}_${data.range.to}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function RackCommissionView({
  data,
  loading,
  error,
}: {
  data: RackCommissionResponse | null;
  loading: boolean;
  error: string;
}) {
  const [expandedStaff, setExpandedStaff] = useState<number | null>(null);
  const [onlyCashiers, setOnlyCashiers] = useState(false);

  if (loading && !data) {
    return <div className={`${CARD} text-center text-sm text-muted`}>در حال محاسبه پورسانت...</div>;
  }
  if (error) {
    return <div role="alert" className={`${CARD} text-sm text-rose`}>{error}</div>;
  }
  if (!data) return null;

  const { summary, staff_rows } = data;
  const cashierStaffCount = staff_rows.filter(
    (r) => (r.cashier_invoices ?? 0) > 0 || (r.cashier_commission ?? 0) > 0
  ).length;
  const visibleRows = onlyCashiers
    ? staff_rows.filter((r) => (r.cashier_invoices ?? 0) > 0 || (r.cashier_commission ?? 0) > 0)
    : staff_rows;
  const rackTotalComm = summary.total_commission;
  const cashierTotalComm =
    summary.cashier_commission ?? staff_rows.reduce((sum, r) => sum + (r.cashier_commission ?? 0), 0);
  const grandTotalComm = summary.grand_total_commission ?? rackTotalComm + cashierTotalComm;
  const commRatioPct =
    summary.total_revenue > 0 ? Math.round((grandTotalComm / summary.total_revenue) * 1000) / 10 : null;

  const assignedRevenue = summary.racked_revenue + (summary.category_revenue ?? 0);
  const coveragePct =
    summary.total_revenue > 0 ? Math.min(100, Math.round((assignedRevenue / summary.total_revenue) * 100)) : 0;

  const targetStaff = staff_rows
    .map((r) => {
      const totalComm = r.total_commission ?? r.commission + (r.cashier_commission ?? 0);
      const t = r.monthly_target_commission ?? 0;
      const pct = r.target_progress_percent ?? (t > 0 ? Math.round((totalComm / t) * 1000) / 10 : null);
      return { name: r.name, target: t, pct };
    })
    .filter((x) => x.target > 0 && x.pct != null);
  const avgTargetPct = targetStaff.length
    ? Math.round(targetStaff.reduce((s, x) => s + (x.pct ?? 0), 0) / targetStaff.length)
    : null;
  const nearTargetCount = targetStaff.filter((x) => (x.pct ?? 0) >= 80).length;
  const topTargetStaff = targetStaff.length
    ? targetStaff.reduce((best, cur) => ((cur.pct ?? 0) > (best.pct ?? 0) ? cur : best))
    : null;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top 4 Practical KPI Cards */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`${CARD} flex flex-col justify-between gap-1.5`}>
          <div className="flex items-center justify-between text-[11.5px] text-muted">
            <span>فروش کل شعبه</span>
            {(summary.total_invoices ?? 0) > 0 ? (
              <span className="rounded-full bg-accent/15 px-2 py-px text-[10.5px] font-bold text-accent">
                {fmt(summary.total_invoices ?? 0)} فاکتور
              </span>
            ) : null}
          </div>
          <div className="text-lg font-extrabold text-ink">{formatToman(summary.total_revenue)}</div>
          <div className="text-[11px] text-muted">
            {fmt(summary.total_units)} عدد کالا
            {(summary.total_invoices ?? 0) > 0
              ? ` · میانگین: ${formatToman(Math.round(summary.total_revenue / (summary.total_invoices || 1)))}`
              : ""}
          </div>
        </div>

        <div className={`${CARD} flex flex-col justify-between gap-1.5`}>
          <div className="flex items-center justify-between text-[11.5px] text-muted">
            <span>جمع کل پورسانت (رگال + صندوق)</span>
            {commRatioPct != null ? (
              <span className="rounded-full bg-sage/15 px-2 py-px text-[10.5px] font-bold text-sage">
                {formatNumber(commRatioPct)}٪ از فروش
              </span>
            ) : null}
          </div>
          <div className="text-lg font-extrabold text-sage">{formatToman(grandTotalComm)}</div>
          <div className="text-[11px] text-muted">
            رگال: {formatToman(rackTotalComm)}
            {cashierTotalComm > 0 ? ` · صندوق: ${formatToman(cashierTotalComm)}` : ""}
          </div>
        </div>

        <div className={`${CARD} flex flex-col justify-between gap-1.5`}>
          <div className="flex items-center justify-between text-[11.5px] text-muted">
            <span>پوشش فروش منتسب به کارمندان</span>
            <span className="rounded-full bg-sage/15 px-2 py-px text-[10.5px] font-bold text-sage">
              {formatNumber(coveragePct)}٪ پوشش
            </span>
          </div>
          <div className="text-base font-extrabold text-ink">{formatToman(assignedRevenue)}</div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
            <div className="h-full rounded-full bg-sage" style={{ width: `${coveragePct}%` }} />
          </div>
          <div className="text-[11px] text-muted">
            رگال: {formatToman(summary.racked_revenue)}
            {(summary.category_revenue ?? 0) > 0 ? ` · دسته محصول: ${formatToman(summary.category_revenue ?? 0)}` : ""}
          </div>
        </div>

        <div className={`${CARD} flex flex-col justify-between gap-1.5`}>
          <div className="flex items-center justify-between text-[11.5px] text-muted">
            <span>وضعیت تارگت تیم</span>
            {targetStaff.length ? (
              <span className="rounded-full bg-amber-500/15 px-2 py-px text-[10.5px] font-bold text-amber-500">
                {formatNumber(nearTargetCount)} از {formatNumber(targetStaff.length)} نفر ≥ ۸۰٪
              </span>
            ) : null}
          </div>
          <div className="text-base font-extrabold text-ink">
            {avgTargetPct != null ? `${formatNumber(avgTargetPct)}٪ میانگین تیم` : "تارگتی ثبت نشده"}
          </div>
          {avgTargetPct != null ? (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.min(100, avgTargetPct)}%` }}
              />
            </div>
          ) : null}
          <div className="text-[11px] text-muted">
            {topTargetStaff
              ? `برترین: ${topTargetStaff.name} (${formatNumber(topTargetStaff.pct ?? 0)}٪)`
              : "تارگت ماهانه در تنظیمات تعریف می‌شود"}
          </div>
        </div>
      </div>

      {/* Unified Staff Table */}
      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[15px] font-bold text-ink">سهم فروش و پورسانت کارمندان</h2>
            <span className="text-[11.5px] text-muted">
              شامل فروشندگان رگال و صندوقداران · روی هر ردیف کلیک کنید تا تفکیک باز شود
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cashierStaffCount > 0 ? (
              <div className="inline-flex rounded-[9px] border border-line bg-elevated p-0.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setOnlyCashiers(false)}
                  className={`cursor-pointer rounded-[7px] px-2.5 py-1 font-semibold transition ${
                    !onlyCashiers ? "bg-surface text-ink shadow-xs" : "text-muted hover:text-ink"
                  }`}
                >
                  همه ({toFaDigits(staff_rows.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyCashiers(true)}
                  className={`cursor-pointer rounded-[7px] px-2.5 py-1 font-semibold transition ${
                    onlyCashiers ? "bg-accent text-white shadow-xs" : "text-muted hover:text-ink"
                  }`}
                >
                  گزارش صندوق ({toFaDigits(cashierStaffCount)})
                </button>
              </div>
            ) : null}
            <button
              type="button"
              disabled={!staff_rows.length}
              onClick={() => exportCommissionCsv(data)}
              className={GHOST}
            >
              خروجی اکسل
            </button>
          </div>
        </div>

        {!staff_rows.length ? (
          <div className="py-6 text-center text-xs text-muted">
            در این بازه هنوز سهم فروشی برای کارمندان ثبت نشده است (شیفت‌های روزانه و ضرایب را چک کنید).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="px-3 py-2 font-semibold">کارمند</th>
                  <th className="px-3 py-2 font-semibold">تعداد سهم</th>
                  <th className="px-3 py-2 font-semibold">سهم فروش</th>
                  <th className="px-3 py-2 font-semibold">پورسانت</th>
                  <th className="px-3 py-2 font-semibold">گرید و تارگت</th>
                  <th className="px-3 py-2 font-semibold">دسته رگال</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const isOpen = expandedStaff === row.staff_id;
                  const totalComm = row.total_commission ?? row.commission + (row.cashier_commission ?? 0);
                  const cashierComm = row.cashier_commission ?? 0;
                  const cashierInvoices = row.cashier_invoices ?? 0;
                  const hasCashier = cashierInvoices > 0 || cashierComm > 0;
                  const isCashierOnly = row.units === 0 && hasCashier;
                  const target = row.monthly_target_commission ?? 0;
                  const pct =
                    row.target_progress_percent ?? (target > 0 ? Math.round((totalComm / target) * 1000) / 10 : null);
                  const barWidth = pct != null ? Math.min(100, Math.max(0, pct)) : 0;
                  const barTone =
                    pct != null && pct >= 100 ? "bg-sage" : pct != null && pct >= 60 ? "bg-accent" : "bg-amber-500";
                  const tags = lineTagsFor(row);

                  return (
                    <Fragment key={row.staff_id}>
                      <tr
                        onClick={() => setExpandedStaff(isOpen ? null : row.staff_id)}
                        className="cursor-pointer border-b border-line/60 hover:bg-hover/50"
                      >
                        <td className="px-3 py-2.5 font-bold text-ink">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>
                              {isOpen ? "▾ " : "▸ "}
                              {row.name}
                            </span>
                            {row.grade ? (
                              <span className="rounded bg-accent/15 px-1.5 py-px text-[10.5px] font-bold text-accent">
                                گرید {row.grade}
                              </span>
                            ) : null}
                            {isCashierOnly ? (
                              <span className="rounded bg-amber-500/15 px-1.5 py-px text-[10.5px] font-bold text-amber-500">
                                صندوقدار
                              </span>
                            ) : hasCashier ? (
                              <span className="rounded border border-accent/25 bg-accent/10 px-1.5 py-px text-[10.5px] font-bold text-accent">
                                صندوق
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-ink">
                          {row.units > 0 && cashierInvoices > 0 ? (
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5 text-[12px] font-bold tabular-nums">
                                <span className="rounded bg-elevated px-1.5 py-px text-[10px] font-semibold text-muted">
                                  رگال
                                </span>
                                <span>{formatNumber(row.units)} عدد</span>
                              </div>
                              <div className="inline-flex w-fit items-center gap-1.5 rounded-md border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[11.5px] font-bold text-accent tabular-nums">
                                <span className="text-[10px] font-semibold opacity-80">صندوق</span>
                                <span>{formatNumber(cashierInvoices)} فاکتور</span>
                              </div>
                            </div>
                          ) : cashierInvoices > 0 ? (
                            <div className="inline-flex w-fit items-center gap-1.5 rounded-md border border-accent/25 bg-accent/10 px-2 py-0.5 text-[12px] font-bold text-accent tabular-nums">
                              <span className="text-[10px] font-semibold opacity-80">صندوق</span>
                              <span>{formatNumber(cashierInvoices)} فاکتور</span>
                            </div>
                          ) : (
                            <span className="font-semibold tabular-nums">{formatNumber(row.units)} عدد</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-ink">
                          {row.revenue_share > 0 ? formatToman(row.revenue_share) : "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-extrabold text-sage tabular-nums">{formatToman(totalComm)}</div>
                          {row.commission > 0 && cashierComm > 0 ? (
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10.5px] tabular-nums">
                              <span className="rounded bg-elevated px-1.5 py-px text-muted">
                                رگال: {formatNumber(row.commission)}
                              </span>
                              <span className="rounded bg-accent/10 px-1.5 py-px font-semibold text-accent">
                                صندوق: {formatNumber(cashierComm)}
                              </span>
                            </div>
                          ) : row.commission === 0 && cashierComm > 0 ? (
                            <div className="mt-0.5 text-[10.5px] font-semibold text-accent">پورسانت صندوق</div>
                          ) : null}
                        </td>
                        <td className="min-w-[180px] px-3 py-2.5">
                          {target > 0 && pct != null ? (
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-muted">از {formatToman(target)}</span>
                                <span className={`font-bold ${pct >= 100 ? "text-sage" : "text-ink"}`}>
                                  {formatNumber(pct)}٪
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                                <div className={`h-full rounded-full ${barTone}`} style={{ width: `${barWidth}%` }} />
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-faint">تارگت ثبت نشده</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[11.5px] text-muted">
                          <div className="flex flex-wrap gap-1">
                            {tags.slice(0, 4).map((tag) => (
                              <span key={tag} className="rounded-md border border-line bg-elevated px-2 py-0.5 text-[11px]">
                                {tag}
                              </span>
                            ))}
                            {tags.length > 4 ? (
                              <span className="text-[10.5px] text-faint">+{toFaDigits(tags.length - 4)}</span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className="border-b border-line bg-elevated/40">
                          <td colSpan={6} className="p-3">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {row.by_line.map((line) => (
                                <div
                                  key={`${line.line_id ?? "none"}`}
                                  className="rounded-xl border border-line bg-surface p-2.5 text-[11.5px]"
                                >
                                  <div className="flex items-center justify-between gap-2 font-bold text-ink">
                                    <span>{line.line_name}</span>
                                    <span className="text-sage">{formatToman(line.commission)}</span>
                                  </div>
                                  <div className="mt-1 text-muted">
                                    {formatNumber(line.units)} عدد × {formatToman(line.rate_percent)} · سهم:{" "}
                                    {formatToman(line.revenue_share)}
                                  </div>
                                </div>
                              ))}
                              {(row.by_cashier ?? []).map((c) => (
                                <div
                                  key={`cashier-${c.id}`}
                                  className="rounded-xl border border-line bg-surface p-2.5 text-[11.5px]"
                                >
                                  <div className="flex items-center justify-between gap-2 font-bold text-ink">
                                    <span>{c.name} (صندوقدار)</span>
                                    <span className="text-sage">
                                      {formatToman(Math.round(c.invoices * (row.cashier_rate ?? 0)))}
                                    </span>
                                  </div>
                                  <div className="mt-1 text-muted">
                                    {formatNumber(c.invoices)} فاکتور صندوق × {formatToman(row.cashier_rate ?? 0)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
