import { Fragment, useState } from "react";
import { toFaDigits } from "../../lib/dates";
import { formatNumber, formatToman } from "../../lib/format";
import type { RackCommissionResponse } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const fmt = (n: number) => toFaDigits(n.toLocaleString("en-US"));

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

  if (loading && !data) {
    return <div className={`${CARD} text-center text-sm text-muted`}>در حال محاسبه پورسانت...</div>;
  }
  if (error) {
    return <div role="alert" className={`${CARD} text-sm text-rose`}>{error}</div>;
  }
  if (!data) return null;

  const { summary, staff_rows } = data;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className={CARD}>
          <div className="text-[11.5px] text-muted">فروش کل شعبه</div>
          <div className="mt-1 text-lg font-extrabold text-ink">{formatToman(summary.total_revenue)}</div>
          <div className="mt-0.5 text-[11px] text-muted">{fmt(summary.total_units)} عدد</div>
        </div>
        <div className={CARD}>
          <div className="text-[11.5px] text-muted">جمع پورسانت محاسبه‌شده</div>
          <div className="mt-1 text-lg font-extrabold text-sage">{formatToman(summary.total_commission)}</div>
        </div>
        <div className={CARD}>
          <div className="text-[11.5px] text-muted">فروش از روی رگال</div>
          <div className="mt-1 text-base font-bold text-ink">{formatToman(summary.racked_revenue)}</div>
        </div>
        <div className={CARD}>
          <div className="text-[11.5px] text-muted">فروش از دسته‌بندی محصول</div>
          <div className="mt-1 text-base font-bold text-ink">{formatToman(summary.category_revenue ?? 0)}</div>
          <div className="mt-0.5 text-[11px] text-muted">اقلام بدون رگالِ دارای دسته (مثل اکسسوری)</div>
        </div>
      </div>

      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-[15px] font-bold text-ink">سهم فروش و پورسانت کارمندان</h2>
          <span className="text-[12px] text-muted">روی نام هر کارمند کلیک کنید تا تفکیک دسته‌ها و رگال‌ها باز شود</span>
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
                  <th className="px-3 py-2 font-semibold">رگال‌ها و دسته‌های مؤثر</th>
                </tr>
              </thead>
              <tbody>
                {staff_rows.map((row) => {
                  const isOpen = expandedStaff === row.staff_id;
                  const totalComm = row.total_commission ?? (row.commission + (row.cashier_commission ?? 0));
                  const cashierComm = row.cashier_commission ?? 0;
                  const target = row.monthly_target_commission ?? 0;
                  const pct = row.target_progress_percent ?? (target > 0 ? Math.round((totalComm / target) * 1000) / 10 : null);
                  const barWidth = pct != null ? Math.min(100, Math.max(0, pct)) : 0;
                  const barTone = pct != null && pct >= 100 ? "bg-sage" : pct != null && pct >= 60 ? "bg-accent" : "bg-amber-500";
                  return (
                    <Fragment key={row.staff_id}>
                      <tr
                        onClick={() => setExpandedStaff(isOpen ? null : row.staff_id)}
                        className="cursor-pointer border-b border-line/60 hover:bg-hover/50"
                      >
                        <td className="px-3 py-2.5 font-bold text-ink">
                          <div className="flex items-center gap-1.5">
                            <span>
                              {isOpen ? "▾ " : "▸ "}
                              {row.name}
                            </span>
                            {row.grade ? (
                              <span className="rounded bg-accent/15 px-1.5 py-px text-[10.5px] font-bold text-accent">
                                گرید {row.grade}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-ink">{formatNumber(row.units)} عدد</td>
                        <td className="px-3 py-2.5 font-semibold text-ink">{formatToman(row.revenue_share)}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-extrabold text-sage">{formatToman(totalComm)}</div>
                          {cashierComm > 0 ? (
                            <div className="text-[10.5px] text-muted">
                              رگال {formatNumber(row.commission)} + صندوق {formatNumber(cashierComm)}
                            </div>
                          ) : null}
                        </td>
                        <td className="min-w-[180px] px-3 py-2.5">
                          {target > 0 && pct != null ? (
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-muted">
                                  از {formatToman(target)}
                                </span>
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
                          {row.by_rack.slice(0, 6).map((r) => toFaDigits(r.rack_code)).join("، ")}
                          {row.by_rack.length > 6 ? ` (+${toFaDigits(row.by_rack.length - 6)})` : ""}
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className="border-b border-line bg-elevated/40">
                          <td colSpan={6} className="p-3">
                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <div className="mb-1.5 text-[11.5px] font-semibold text-muted">تفکیک بر اساس دسته‌بندی (تعداد × ضریب)</div>
                                <div className="space-y-1">
                                  {row.by_line.map((l, idx) => (
                                    <div key={idx} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs">
                                      <span>
                                        {l.line_name}{" "}
                                        <span className="text-muted">({formatNumber(l.units)} عدد × {formatNumber(l.rate_percent)} تومان)</span>
                                      </span>
                                      <span className="font-bold text-sage">{formatToman(l.commission)}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <div className="mb-1.5 text-[11.5px] font-semibold text-muted">تفکیک بر اساس رگال / منبع</div>
                                <div className="flex flex-wrap gap-1.5">
                                  {row.by_rack.map((r) => (
                                    <span key={r.rack_code} className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink">
                                      {toFaDigits(r.rack_code)}: {formatNumber(r.units)} عدد ({formatToman(r.revenue_share)})
                                    </span>
                                  ))}
                                </div>
                              </div>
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
