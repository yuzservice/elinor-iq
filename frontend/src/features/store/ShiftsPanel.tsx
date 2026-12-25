import { useCallback, useEffect, useState } from "react";
import { JalaliDateField } from "../../components/JalaliDatePicker";
import { formatJalali, toEnDigits, toFaDigits } from "../../lib/dates";
import { formatNumber, formatToman, tehranTodayIso } from "../../lib/format";
import { visibleStoreLines } from "../../lib/salesLines";
import { storeMapService } from "../../services/storeMap";
import { LINES } from "../products/display";
import type { ShiftsPreviewResponse, ShiftsResponse } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const INP = "min-h-[36px] rounded-[10px] border border-line bg-elevated px-2.5 text-[12.5px] text-ink outline-none focus:border-accent";
const BTN = "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";
const GHOST = "min-h-[32px] cursor-pointer rounded-[9px] border border-line bg-transparent px-2.5 text-[11.5px] text-muted hover:bg-hover hover:text-ink disabled:opacity-40";

type DraftAlloc = { line_id: number; share_percent: string };

type DraftShift = {
  key: string;
  staff_id: number;
  hour_from: string;
  hour_to: string;
  is_warehouse: boolean;
  is_cashier: boolean;
  allocations: DraftAlloc[];
  rack_ids: number[];
  showExtraRacks?: boolean;
};

function isoShift(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

let seq = 0;
const nextKey = () => `sh-${Date.now()}-${seq++}`;

export function ShiftsPanel() {
  const storeBranches = visibleStoreLines();
  const [branch, setBranch] = useState<string>(storeBranches[0] || "SARI");
  const [date, setDate] = useState(tehranTodayIso);
  const [catalog, setCatalog] = useState<Pick<ShiftsResponse, "staff" | "lines" | "racks">>({
    staff: [],
    lines: [],
    racks: [],
  });
  const [drafts, setDrafts] = useState<DraftShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [preview, setPreview] = useState<ShiftsPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const toDraft = (
    s: ShiftsResponse["shifts"][number],
    staffList: ShiftsResponse["staff"] = [],
  ): DraftShift => {
    const allocs = (s.line_allocations && s.line_allocations.length
      ? s.line_allocations
      : s.line_ids.map((id) => ({ line_id: id, share_percent: 100 }))
    ).map((a) => ({ line_id: a.line_id, share_percent: String(a.share_percent) }));
    const staffObj = staffList.find((st) => st.id === s.staff_id);
    return {
      key: nextKey(),
      staff_id: s.staff_id,
      hour_from: s.hour_from,
      hour_to: s.hour_to,
      is_warehouse: s.is_warehouse,
      is_cashier: s.is_cashier ?? Boolean(staffObj?.cashier_ids?.length),
      allocations: allocs,
      rack_ids: s.rack_ids,
      showExtraRacks: s.rack_ids.length > 0,
    };
  };

  const load = useCallback(async (b: string, d: string) => {
    setLoading(true);
    setMessage(null);
    try {
      const res = await storeMapService.commissionShifts(b, d);
      setCatalog({ staff: res.staff, lines: res.lines, racks: res.racks });
      setDrafts(res.shifts.map((s) => toDraft(s, res.staff)));
    } catch (err) {
      setMessage({ text: (err as Error).message || "خطا در دریافت عملکرد روزانه", bad: true });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(branch, date);
  }, [branch, date, load]);

  useEffect(() => {
    if (loading || !drafts.length || !storeMapService.previewCommissionShifts) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    let payload: Parameters<NonNullable<typeof storeMapService.previewCommissionShifts>>[2];
    try {
      payload = drafts.map((d) => {
        if (!d.hour_from || !d.hour_to || d.hour_from >= d.hour_to) {
          throw new Error("invalid_hours");
        }
        if (!d.is_warehouse && !d.is_cashier && !d.allocations.length && !d.rack_ids.length) {
          throw new Error("empty_scope");
        }
        return {
          staff_id: d.staff_id,
          hour_from: d.hour_from,
          hour_to: d.hour_to,
          is_warehouse: d.is_warehouse,
          is_cashier: d.is_cashier,
          use_staff_lines: false,
          line_allocations: d.allocations.map((a) => {
            const num = Number(toEnDigits((a.share_percent || "100").trim()));
            if (Number.isNaN(num) || num < 0 || num > 100) {
              throw new Error("invalid_share");
            }
            return { line_id: a.line_id, share_percent: num };
          }),
          rack_ids: d.rack_ids,
        };
      });
    } catch {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    const timer = window.setTimeout(() => {
      void storeMapService
        .previewCommissionShifts?.(branch, date, payload)
        .then((res) => {
          if (!cancelled) setPreview(res);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [branch, date, drafts, loading]);

  const coverageCounts = (sh: DraftShift) => {
    const lineSet = new Set(sh.allocations.map((a) => a.line_id));
    const rackSet = new Set(sh.rack_ids);
    for (const r of catalog.racks) {
      if (r.commission_line_id && lineSet.has(r.commission_line_id)) rackSet.add(r.id);
    }
    const categoryLines = sh.allocations.filter((a) =>
      Boolean(catalog.lines.find((l) => l.id === a.line_id)?.category_ids?.length),
    ).length;
    return { racks: rackSet.size, categoryLines };
  };

  const addShift = () => {
    const usedIds = new Set(drafts.map((d) => d.staff_id));
    const fallbackStaff = catalog.staff.find((s) => !usedIds.has(s.id)) ?? catalog.staff[0];
    if (!fallbackStaff) return;
    setDrafts((cur) => [
      ...cur,
      {
        key: nextKey(),
        staff_id: fallbackStaff.id,
        hour_from: fallbackStaff.default_hour_from || "09:30",
        hour_to: fallbackStaff.default_hour_to || "22:30",
        is_warehouse: false,
        is_cashier: Boolean(fallbackStaff.cashier_ids?.length),
        allocations: fallbackStaff.line_ids.map((id) => ({ line_id: id, share_percent: "100" })),
        rack_ids: [],
        showExtraRacks: false,
      },
    ]);
  };

  const addNextSlot = (sh: DraftShift) => {
    const staffObj = catalog.staff.find((s) => s.id === sh.staff_id);
    const preferredEnd = staffObj?.default_hour_to || "22:30";
    const nextEnd = preferredEnd > sh.hour_to ? preferredEnd : sh.hour_to < "23:00" ? "23:00" : "23:59";
    const nextDraft: DraftShift = {
      key: nextKey(),
      staff_id: sh.staff_id,
      hour_from: sh.hour_to,
      hour_to: nextEnd,
      is_warehouse: sh.is_warehouse,
      is_cashier: sh.is_cashier,
      allocations: sh.allocations.map((a) => ({ ...a })),
      rack_ids: [...sh.rack_ids],
      showExtraRacks: sh.showExtraRacks,
    };
    setDrafts((cur) => {
      const idx = cur.findIndex((x) => x.key === sh.key);
      if (idx === -1) return [...cur, nextDraft];
      return [...cur.slice(0, idx + 1), nextDraft, ...cur.slice(idx + 1)];
    });
  };

  const copyYesterday = async () => {
    setMessage(null);
    try {
      const prevDate = isoShift(date, -1);
      const res = await storeMapService.commissionShifts(branch, prevDate);
      if (!res.shifts.length) {
        setMessage({ text: `در تاریخ ${formatJalali(prevDate)} عملکردی ثبت نشده است.`, bad: true });
        return;
      }
      setDrafts(res.shifts.map((s) => toDraft(s, res.staff)));
      setMessage({ text: `عملکرد ${formatJalali(prevDate)} کپی شد. برای ثبت نهایی «ذخیره» را بزنید.`, bad: false });
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    }
  };

  const updateDraft = (key: string, patch: Partial<DraftShift>) => {
    setDrafts((cur) => cur.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const changeStaff = (key: string, newStaffId: number) => {
    const st = catalog.staff.find((s) => s.id === newStaffId);
    updateDraft(key, {
      staff_id: newStaffId,
      hour_from: st?.default_hour_from || "09:30",
      hour_to: st?.default_hour_to || "22:30",
      is_cashier: Boolean(st?.cashier_ids?.length),
      allocations: st ? st.line_ids.map((id) => ({ line_id: id, share_percent: "100" })) : [],
    });
  };

  const toggleCategory = (key: string, lineId: number) => {
    setDrafts((cur) =>
      cur.map((d) => {
        if (d.key !== key) return d;
        const exists = d.allocations.some((a) => a.line_id === lineId);
        return {
          ...d,
          allocations: exists
            ? d.allocations.filter((a) => a.line_id !== lineId)
            : [...d.allocations, { line_id: lineId, share_percent: "100" }],
        };
      }),
    );
  };

  const setCategoryShare = (key: string, lineId: number, share: string) => {
    setDrafts((cur) =>
      cur.map((d) =>
        d.key !== key
          ? d
          : {
              ...d,
              allocations: d.allocations.map((a) => (a.line_id === lineId ? { ...a, share_percent: share } : a)),
            },
      ),
    );
  };

  const toggleRack = (key: string, rackId: number) => {
    setDrafts((cur) =>
      cur.map((d) => {
        if (d.key !== key) return d;
        const has = d.rack_ids.includes(rackId);
        return { ...d, rack_ids: has ? d.rack_ids.filter((id) => id !== rackId) : [...d.rack_ids, rackId] };
      }),
    );
  };

  const saveAll = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const payload = drafts.map((d) => ({
        staff_id: d.staff_id,
        hour_from: d.hour_from,
        hour_to: d.hour_to,
        is_warehouse: d.is_warehouse,
        is_cashier: d.is_cashier,
        use_staff_lines: false,
        line_allocations: d.allocations.map((a) => {
          const num = Number(toEnDigits((a.share_percent || "100").trim()));
          if (Number.isNaN(num) || num < 0 || num > 100) {
            throw new Error("درصد سهم هر دسته‌بندی رگال باید بین ۰ تا ۱۰۰ باشد.");
          }
          return { line_id: a.line_id, share_percent: num };
        }),
        rack_ids: d.rack_ids,
      }));
      const res = await storeMapService.saveCommissionShifts(branch, date, payload);
      setDrafts(res.shifts.map((s) => toDraft(s, res.staff)));
      setMessage({ text: `عملکرد روزانه ${formatJalali(date)} ذخیره شد.`, bad: false });
    } catch (err) {
      setMessage({ text: (err as Error).message || "خطا در ذخیره عملکرد روزانه", bad: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      <section className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={branch}
              aria-label="شعبه"
              onChange={(e) => setBranch(e.target.value)}
              className={INP}
            >
              {storeBranches.map((b) => (
                <option key={b} value={b}>
                  {LINES.find((l) => l.key === b)?.label || b}
                </option>
              ))}
            </select>

            <JalaliDateField value={date} compact onChange={(iso) => iso && setDate(iso)} />

            <button type="button" onClick={() => void copyYesterday()} className={GHOST}>
              کپی از دیروز
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={addShift} disabled={!catalog.staff.length} className={GHOST}>
              + افزودن کارمند
            </button>
            <button type="button" onClick={() => void saveAll()} disabled={saving || loading} className={BTN}>
              {saving ? "در حال ذخیره..." : "ذخیره عملکرد این روز"}
            </button>
          </div>
        </div>

        {message ? (
          <div
            className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
              message.bad ? "border-rose/40 bg-rose/10 text-rose" : "border-sage/40 bg-sage/10 text-sage"
            }`}
          >
            {message.text}
          </div>
        ) : null}

        {loading ? (
          <div className="py-8 text-center text-xs text-muted">در حال دریافت عملکرد روزانه...</div>
        ) : !drafts.length ? (
          <div className="mt-4 rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
            برای {formatJalali(date)} هنوز عملکردی ثبت نشده است. با «+ افزودن کارمند» یا «کپی از دیروز» شروع کنید.
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {drafts.map((sh, shIdx) => {
              const staffShiftCount = drafts.filter((d) => d.staff_id === sh.staff_id).length;
              const staffObj = catalog.staff.find((s) => s.id === sh.staff_id);
              const hasCashierOption = Boolean(staffObj?.cashier_ids?.length) || sh.is_cashier;
              const cashierNames = staffObj?.cashiers?.map((c) => c.name).filter(Boolean) ?? [];
              const cov = coverageCounts(sh);
              const covParts: string[] = [];
              if (cov.racks > 0) covParts.push(`${toFaDigits(cov.racks)} رگال`);
              if (cov.categoryLines > 0) covParts.push(`${toFaDigits(cov.categoryLines)} دسته محصول`);
              if (sh.is_cashier) covParts.push("صندوق");
              const covLabel = covParts.length ? covParts.join(" · ") : "۰ رگال تحت پوشش";
              return (
                <div key={sh.key} className="rounded-[14px] border border-line bg-elevated/60 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={sh.staff_id}
                      aria-label="کارمند"
                      onChange={(e) => changeStaff(sh.key, Number(e.target.value))}
                      className={`${INP} min-w-[160px] font-semibold`}
                    >
                      {catalog.staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>

                    <label className="flex items-center gap-1.5 text-xs text-muted">
                      ورود
                      <input
                        type="time"
                        value={sh.hour_from}
                        onChange={(e) => updateDraft(sh.key, { hour_from: e.target.value })}
                        className={INP}
                      />
                    </label>

                    <label className="flex items-center gap-1.5 text-xs text-muted">
                      خروج
                      <input
                        type="time"
                        value={sh.hour_to}
                        onChange={(e) => updateDraft(sh.key, { hour_to: e.target.value })}
                        className={INP}
                      />
                    </label>

                    <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11.5px] text-muted">
                      {covLabel}
                    </span>

                    <span className="flex-1" />

                    <button
                      type="button"
                      disabled={sh.hour_to >= "23:59"}
                      onClick={() => addNextSlot(sh)}
                      className={GHOST}
                    >
                      + بازه بعدی
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft(sh.key, { showExtraRacks: !sh.showExtraRacks })}
                      className={GHOST}
                    >
                      {sh.showExtraRacks ? "بستن رگال استثنا" : "رگال استثنا"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrafts((cur) => cur.filter((x) => x.key !== sh.key))}
                      className={`${GHOST} !text-rose`}
                    >
                      حذف
                    </button>
                  </div>

                  <div className="mt-3 border-t border-line/70 pt-2.5">
                    <div className="mb-1.5 text-[11.5px] font-semibold text-muted">
                      دسته‌بندی رگال‌ها، محصولات و صندوق در اختیار و درصد سهم فروش (مستقل؛ ۱۰۰٪ = عدد کامل فروش بدون تقسیم بین نفرات):
                    </div>
                    {catalog.lines.length || hasCashierOption ? (
                      <div className="flex flex-wrap gap-2">
                        {hasCashierOption ? (
                          <div
                            className={`flex items-center gap-1.5 rounded-xl border px-2 py-1 ${
                              sh.is_cashier ? "border-accent bg-accent/10" : "border-line bg-surface"
                            }`}
                          >
                            <button
                              type="button"
                              aria-pressed={sh.is_cashier}
                              onClick={() => updateDraft(sh.key, { is_cashier: !sh.is_cashier })}
                              className={`cursor-pointer border-0 bg-transparent px-1 text-[12px] font-semibold ${
                                sh.is_cashier ? "text-ink" : "text-muted hover:text-ink"
                              }`}
                            >
                              {sh.is_cashier ? "✓ " : "+ "}
                              صندوق
                              {cashierNames.length ? (
                                <span className="ms-1 rounded bg-elevated px-1.5 py-px text-[10px] font-normal text-accent">
                                  {cashierNames.join("، ")}
                                </span>
                              ) : null}
                            </button>
                          </div>
                        ) : null}
                        {catalog.lines.map((l) => {
                          const alloc = sh.allocations.find((a) => a.line_id === l.id);
                          const active = Boolean(alloc);
                          return (
                            <div
                              key={l.id}
                              className={`flex items-center gap-1.5 rounded-xl border px-2 py-1 ${
                                active ? "border-accent bg-accent/10" : "border-line bg-surface"
                              }`}
                            >
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleCategory(sh.key, l.id)}
                                className={`cursor-pointer border-0 bg-transparent px-1 text-[12px] font-semibold ${
                                  active ? "text-ink" : "text-muted hover:text-ink"
                                }`}
                              >
                                {active ? "✓ " : "+ "}
                                {l.name}
                                {l.category_ids?.length ? (
                                  <span className="ms-1 rounded bg-elevated px-1 py-px text-[10px] font-normal text-accent">
                                    محصول
                                  </span>
                                ) : null}
                              </button>
                              {active && alloc ? (
                                <div className="flex items-center gap-1">
                                  <label className="flex items-center gap-1 text-[11px] text-muted">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      dir="ltr"
                                      aria-label={`درصد سهم ${l.name}`}
                                      value={alloc.share_percent}
                                      onChange={(e) => setCategoryShare(sh.key, l.id, e.target.value)}
                                      className="min-h-[26px] w-12 rounded-md border border-line bg-surface px-1 text-center text-[11.5px] font-semibold text-ink outline-none focus:border-accent"
                                    />
                                    <span>٪</span>
                                  </label>
                                  {["100", "50", "33"].map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() => setCategoryShare(sh.key, l.id, preset)}
                                      className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                        alloc.share_percent === preset
                                          ? "border-accent bg-accent text-on-accent"
                                          : "border-line bg-surface text-muted hover:text-ink"
                                      }`}
                                    >
                                      {toFaDigits(preset)}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-muted">هنوز دسته‌ای در «رگال‌ها ← دسته‌بندی رگال‌ها و محصولات» تعریف نشده است.</div>
                    )}
                  </div>

                  {sh.showExtraRacks ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2.5">
                      <span className="text-[11.5px] text-muted">رگال‌های اضافه (استثنا):</span>
                      {catalog.racks.map((r) => {
                        const active = sh.rack_ids.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleRack(sh.key, r.id)}
                            className={`min-h-[26px] cursor-pointer rounded-lg border px-2 text-[11px] font-medium ${
                              active
                                ? "border-accent bg-accent text-on-accent"
                                : "border-line bg-surface text-muted hover:border-accent/40 hover:text-ink"
                            }`}
                          >
                            {toFaDigits(r.code)}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {previewLoading || preview ? (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface/80 px-3 py-2 text-[11.5px]">
                      {previewLoading ? (
                        <span className="text-muted">در حال محاسبه پیش‌نمایش عملکرد...</span>
                      ) : preview && !preview.has_sales ? (
                        <span className="text-muted">هنوز فروشی برای این روز ثبت نشده است.</span>
                      ) : preview ? (
                        (() => {
                          const p = preview.by_shift?.[shIdx] ?? preview.by_staff[String(sh.staff_id)];
                          const staffTotal = preview.by_staff[String(sh.staff_id)];
                          if (!p) return null;
                          const hasCashier = p.invoices > 0 || p.cashier_commission > 0;
                          return (
                            <>
                              <div className="flex flex-wrap items-center gap-3 text-muted">
                                <span>
                                  {staffShiftCount > 1 ? "پیش‌نمایش این بازه:" : "پیش‌نمایش عملکرد:"}
                                  <strong className="ms-1 text-ink">{formatNumber(p.units)} عدد</strong>
                                  {" · "}
                                  <span className="text-ink">{formatToman(p.rack_commission)}</span>
                                </span>
                                {hasCashier ? (
                                  <span>
                                    صندوق:
                                    <strong className="ms-1 text-ink">{formatNumber(p.invoices)} فاکتور</strong>
                                    {" · "}
                                    <span className="text-ink">{formatToman(p.cashier_commission)}</span>
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex flex-wrap items-center gap-3">
                                <span className="font-bold text-accent">
                                  {staffShiftCount > 1 ? "جمع این بازه:" : "جمع:"} {formatToman(p.total_commission)}
                                </span>
                                {staffShiftCount > 1 && staffTotal ? (
                                  <span className="rounded-md border border-line bg-elevated px-2 py-0.5 text-[11px] font-bold text-ink">
                                    کل روز {staffObj?.name || ""}: {formatToman(staffTotal.total_commission)}
                                  </span>
                                ) : null}
                              </div>
                            </>
                          );
                        })()
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
