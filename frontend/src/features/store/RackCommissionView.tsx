import { useState } from "react";
import { formatJalali, toFaDigits } from "../../lib/dates";
import { formatToman } from "../../lib/format";
import { storeMapService } from "../../services/storeMap";
import type { CommissionStaffDef, RackCommissionResponse, UnrackedSaleItem } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const fmt = (n: number) => toFaDigits(n.toLocaleString("en-US"));

const REASON_TEXT: Record<UnrackedSaleItem["reason"], string> = {
  no_rack: "روی هیچ رگالی نبود (مسئول انبار)",
  no_present_staff: "رگال مسئول حاضر نداشت",
  no_rack_no_warehouse: "بدون رگال و بدون مسئول انبار",
};

export function RackCommissionView({
  data,
  loading,
  error,
  staffList,
  canManage,
  onReload,
}: {
  data: RackCommissionResponse | null;
  loading: boolean;
  error: string;
  staffList: CommissionStaffDef[];
  canManage: boolean;
  onReload: () => Promise<void> | void;
}) {
  const [savingId, setSavingId] = useState<number | null>(null);
  const [expandedStaff, setExpandedStaff] = useState<number | null>(null);
  const [overrideErr, setOverrideErr] = useState("");

  const assignOverride = async (item: UnrackedSaleItem, rawStaffId: string) => {
    setOverrideErr("");
    setSavingId(item.pos_item_id);
    try {
      const staffId = rawStaffId ? Number(rawStaffId) : null;
      await storeMapService.saveCommissionOverride(item.pos_item_id, staffId);
      await onReload();
    } catch (err) {
      setOverrideErr((err as Error).message || "خطا در ثبت تخصیص دستی");
    } finally {
      setSavingId(null);
    }
  };

  if (loading && !data) {
    return <div className={`${CARD} text-center text-sm text-muted`}>در حال محاسبه پورسانت رگال‌ها...</div>;
  }
  if (error) {
    return <div role="alert" className={`${CARD} text-sm text-rose`}>{error}</div>;
  }
  if (!data) return null;

  const { summary, staff_rows, unracked_items } = data;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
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
          <div className="text-[11.5px] text-muted">سهم مسئول انبار</div>
          <div className="mt-1 text-base font-bold text-ink">{formatToman(summary.warehouse_revenue)}</div>
        </div>
        <div className={CARD}>
          <div className="text-[11.5px] text-muted">بدون مسئول / نیازمند بررسی</div>
          <div className="mt-1 text-base font-bold text-warning">{formatToman(summary.unassigned_revenue)}</div>
          <div className="mt-0.5 text-[11px] text-muted">
            تخصیص دستی: {formatToman(summary.override_revenue)}
          </div>
        </div>
      </div>

      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-[15px] font-bold text-ink">سهم فروش و پورسانت کارمندان</h2>
          <span className="text-[12px] text-muted">روی نام هر کارمند کلیک کنید تا تفکیک دسته رگال و رگال‌ها باز شود</span>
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
                  <th className="px-3 py-2 font-semibold">رگال‌های مؤثر</th>
                </tr>
              </thead>
              <tbody>
                {staff_rows.map((row) => {
                  const isOpen = expandedStaff === row.staff_id;
                  return (
                    <>
                      <tr
                        key={row.staff_id}
                        onClick={() => setExpandedStaff(isOpen ? null : row.staff_id)}
                        className="cursor-pointer border-b border-line/60 hover:bg-hover/50"
                      >
                        <td className="px-3 py-2.5 font-bold text-ink">
                          {isOpen ? "▾ " : "▸ "}
                          {row.name}
                        </td>
                        <td className="px-3 py-2.5 text-ink">{toFaDigits(row.units)}</td>
                        <td className="px-3 py-2.5 font-semibold text-ink">{formatToman(row.revenue_share)}</td>
                        <td className="px-3 py-2.5 font-extrabold text-sage">{formatToman(row.commission)}</td>
                        <td className="px-3 py-2.5 text-[11.5px] text-muted">
                          {row.by_rack.slice(0, 6).map((r) => toFaDigits(r.rack_code)).join("، ")}
                          {row.by_rack.length > 6 ? ` (+${toFaDigits(row.by_rack.length - 6)})` : ""}
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr key={`${row.staff_id}-detail`} className="border-b border-line bg-elevated/40">
                          <td colSpan={5} className="p-3">
                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <div className="mb-1.5 text-[11.5px] font-semibold text-muted">تفکیک بر اساس دسته‌بندی رگال و ضریب</div>
                                <div className="space-y-1">
                                  {row.by_line.map((l, idx) => (
                                    <div key={idx} className="flex items-center justify-between rounded-lg bg-surface px-2.5 py-1.5 text-xs">
                                      <span>
                                        {l.line_name}{" "}
                                        <span className="text-muted">({toFaDigits(l.rate_percent)}٪)</span>
                                      </span>
                                      <span className="font-semibold text-ink">
                                        {formatToman(l.revenue_share)} ← <span className="text-sage">{formatToman(l.commission)}</span>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <div className="mb-1.5 text-[11.5px] font-semibold text-muted">تفکیک بر اساس رگال / منبع</div>
                                <div className="flex flex-wrap gap-1.5">
                                  {row.by_rack.map((r) => (
                                    <span key={r.rack_code} className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink">
                                      {toFaDigits(r.rack_code)}: {formatToman(r.revenue_share)} ({toFaDigits(r.units)})
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[15px] font-bold text-ink">
              اقلام بدون رگال / نیازمند بررسی ({fmt(unracked_items.length)})
            </h2>
            <p className="m-0 mt-0.5 text-[12px] text-muted">
              کالاهایی که در لحظه فروش روی هیچ رگالی ثبت نبودند (یا رگال مسئول حاضر نداشت)؛ در صورت نیاز دستی به کارمند اختصاص دهید.
            </p>
          </div>
        </div>

        {overrideErr ? <div className="mb-2 text-xs text-rose">{overrideErr}</div> : null}

        {!unracked_items.length ? (
          <div className="py-5 text-center text-xs text-muted">همه اقلام فروخته‌شده در این بازه روی رگال با مسئول مشخص بوده‌اند.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start text-[12px]">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="px-2.5 py-2 font-semibold">زمان</th>
                  <th className="px-2.5 py-2 font-semibold">کالا</th>
                  <th className="px-2.5 py-2 font-semibold">تعداد / مبلغ</th>
                  <th className="px-2.5 py-2 font-semibold">وضعیت</th>
                  <th className="px-2.5 py-2 font-semibold">تخصیص دستی</th>
                </tr>
              </thead>
              <tbody>
                {unracked_items.slice(0, 150).map((item) => (
                  <tr key={item.pos_item_id} className="border-b border-line/60">
                    <td className="whitespace-nowrap px-2.5 py-2 text-muted">
                      {formatJalali(item.tehran_date)} · {toFaDigits(item.tehran_time)}
                    </td>
                    <td className="px-2.5 py-2 text-ink">
                      <span className="me-1.5 rounded bg-elevated px-1.5 py-0.5 font-mono text-[11px]">
                        {toFaDigits(item.short_code)}
                      </span>
                      {item.title}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-ink">
                      {fmt(item.quantity)} × · {formatToman(item.revenue)}
                    </td>
                    <td className="px-2.5 py-2 text-muted">
                      <div>{REASON_TEXT[item.reason]}</div>
                      {item.default_staff.length ? (
                        <div className="text-[11px] text-ink">پیش‌فرض: {item.default_staff.join("، ")}</div>
                      ) : null}
                      {item.rack_codes.length ? (
                        <div className="text-[11px]">رگال: {item.rack_codes.map(toFaDigits).join("، ")}</div>
                      ) : null}
                    </td>
                    <td className="px-2.5 py-2">
                      {canManage ? (
                        <select
                          aria-label={`تخصیص دستی ${item.short_code}`}
                          disabled={savingId === item.pos_item_id}
                          value={item.override_staff_id ?? ""}
                          onChange={(e) => void assignOverride(item, e.target.value)}
                          className="min-h-[32px] rounded-lg border border-line bg-elevated px-2 text-xs text-ink"
                        >
                          <option value="">پیش‌فرض سیستم</option>
                          {staffList.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-ink">{item.override_staff_name || "پیش‌فرض سیستم"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
