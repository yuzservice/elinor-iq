import { useCallback, useEffect, useState } from "react";
import { JalaliDateField } from "../../components/JalaliDatePicker";
import { formatJalali, toEnDigits, toFaDigits } from "../../lib/dates";
import { formatNumber, formatToman, tehranTodayIso } from "../../lib/format";
import { visibleStoreLines } from "../../lib/salesLines";
import { storeMapService } from "../../services/storeMap";
import { LINES } from "../products/display";
import type { ShiftsPreviewResponse, ShiftsResponse } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const INP = "min-h-[34px] rounded-[10px] border border-line bg-elevated px-2.5 text-[12px] text-ink outline-none focus:border-accent";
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
  const [openAddFor, setOpenAddFor] = useState<string | null>(null);
  const [openPctFor, setOpenPctFor] = useState<string | null>(null);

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
    setOpenAddFor(null);
    setOpenPctFor(null);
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
            if (Number.isNaN(num) || num < 0 || num > 200) {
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

  const addEmployee = () => {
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
      const lastIdx = cur.map((x) => x.staff_id).lastIndexOf(sh.staff_id);
      if (lastIdx === -1) return [...cur, nextDraft];
      return [...cur.slice(0, lastIdx + 1), nextDraft, ...cur.slice(lastIdx + 1)];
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

  const changeEmployeeForGroup = (oldStaffId: number, newStaffId: number) => {
    const st = catalog.staff.find((s) => s.id === newStaffId);
    setDrafts((cur) =>
      cur.map((d) =>
        d.staff_id !== oldStaffId
          ? d
          : {
              ...d,
              staff_id: newStaffId,
              is_cashier: Boolean(st?.cashier_ids?.length),
              allocations: st && cur.filter((x) => x.staff_id === oldStaffId).length === 1
                ? st.line_ids.map((id) => ({ line_id: id, share_percent: "100" }))
                : d.allocations,
            },
      ),
    );
  };

  const addLine = (key: string, lineId: number) => {
    setDrafts((cur) =>
      cur.map((d) => {
        if (d.key !== key || d.allocations.some((a) => a.line_id === lineId)) return d;
        return { ...d, allocations: [...d.allocations, { line_id: lineId, share_percent: "100" }] };
      }),
    );
    setOpenAddFor(null);
  };

  const removeLine = (key: string, lineId: number) => {
    setDrafts((cur) =>
      cur.map((d) => (d.key !== key ? d : { ...d, allocations: d.allocations.filter((a) => a.line_id !== lineId) })),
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
          if (Number.isNaN(num) || num < 0 || num > 200) {
            throw new Error("درصد سهم هر دسته‌بندی رگال باید بین ۰ تا ۲۰۰ باشد.");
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

  // Group drafts by staff_id in first-seen order, preserving original index for preview.by_shift
  const employeeGroups: { staff_id: number; slots: { draft: DraftShift; index: number }[] }[] = [];
  const seenStaff = new Map<number, number>();
  drafts.forEach((draft, index) => {
    const existingGroupIdx = seenStaff.get(draft.staff_id);
    if (existingGroupIdx === undefined) {
      seenStaff.set(draft.staff_id, employeeGroups.length);
      employeeGroups.push({ staff_id: draft.staff_id, slots: [{ draft, index }] });
    } else {
      employeeGroups[existingGroupIdx].slots.push({ draft, index });
    }
  });

  return (
    <div className="flex flex-col gap-3.5">
      <section className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select value={branch} aria-label="شعبه" onChange={(e) => setBranch(e.target.value)} className={INP}>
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
            <button type="button" onClick={addEmployee} disabled={!catalog.staff.length} className={GHOST}>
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
        ) : !employeeGroups.length ? (
          <div className="mt-4 rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
            برای {formatJalali(date)} هنوز عملکردی ثبت نشده است. با «+ افزودن کارمند» یا «کپی از دیروز» شروع کنید.
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {employeeGroups.map((group) => {
              const staffObj = catalog.staff.find((s) => s.id === group.staff_id);
              const staffName = staffObj?.name || `کارمند #${group.staff_id}`;
              const hasCashierOption = Boolean(staffObj?.cashier_ids?.length);
              const cashierNames = staffObj?.cashiers?.map((c) => c.name).filter(Boolean) ?? [];
              const staffTotal = preview?.by_staff[String(group.staff_id)];
              const lastSlot = group.slots[group.slots.length - 1].draft;

              return (
                <div key={group.staff_id} className="rounded-[16px] border border-line bg-surface p-3.5 shadow-sm">
                  {/* Employee Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-accent/15 text-[13px] font-extrabold text-accent">
                        {staffName.slice(0, 1)}
                      </span>
                      <select
                        value={group.staff_id}
                        aria-label="کارمند"
                        onChange={(e) => changeEmployeeForGroup(group.staff_id, Number(e.target.value))}
                        className={`${INP} min-w-[150px] font-bold`}
                      >
                        {catalog.staff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <span className="rounded-full bg-elevated px-2 py-0.5 text-[11px] text-muted">
                        {toFaDigits(group.slots.length)} بازه ساعتی
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {previewLoading ? (
                        <span className="text-[11px] text-muted">در حال محاسبه...</span>
                      ) : preview && !preview.has_sales ? (
                        <span className="text-[11px] text-muted">بدون فروش در این روز</span>
                      ) : staffTotal ? (
                        <div className="flex items-center gap-2 rounded-[10px] bg-sage/10 px-2.5 py-1 text-[12px] font-extrabold text-sage">
                          <span>کل روز: {formatToman(staffTotal.total_commission)}</span>
                          <span className="text-[10.5px] font-semibold opacity-80">({formatNumber(staffTotal.units)} عدد)</span>
                        </div>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => setDrafts((cur) => cur.filter((x) => x.staff_id !== group.staff_id))}
                        className={`${GHOST} !border-0 !text-rose`}
                      >
                        حذف
                      </button>
                    </div>
                  </div>

                  {/* Compact Time Slots */}
                  <div className="flex flex-col gap-2">
                    {group.slots.map(({ draft: sh, index: shIdx }) => {
                      const slotPreview = preview?.by_shift?.[shIdx] ?? staffTotal;
                      const activeLineIds = new Set(sh.allocations.map((a) => a.line_id));
                      const availableLines = catalog.lines.filter((l) => !activeLineIds.has(l.id));
                      const cov = coverageCounts(sh);
                      const covParts: string[] = [];
                      if (cov.racks > 0) covParts.push(`${toFaDigits(cov.racks)} رگال`);
                      if (cov.categoryLines > 0) covParts.push(`${toFaDigits(cov.categoryLines)} دسته محصول`);
                      if (sh.is_cashier) covParts.push("صندوق");

                      return (
                        <div
                          key={sh.key}
                          className="rounded-[12px] border border-line/80 bg-elevated/60 px-3 py-2.5"
                        >
                          <div className="grid grid-cols-1 items-center gap-2.5 md:grid-cols-[auto_1fr_auto]">
                            {/* Time range */}
                            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                              <input
                                type="time"
                                aria-label="ساعت ورود"
                                value={sh.hour_from}
                                onChange={(e) => updateDraft(sh.key, { hour_from: e.target.value })}
                                className="min-h-[30px] rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-accent"
                              />
                              <span>تا</span>
                              <input
                                type="time"
                                aria-label="ساعت خروج"
                                value={sh.hour_to}
                                onChange={(e) => updateDraft(sh.key, { hour_to: e.target.value })}
                                className="min-h-[30px] rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-accent"
                              />
                              {covParts.length ? (
                                <span className="text-[10.5px] text-faint">({covParts.join(" · ")})</span>
                              ) : null}
                            </div>

                            {/* Active chips + Add popover */}
                            <div className="relative flex flex-wrap items-center gap-1.5">
                              {hasCashierOption || sh.is_cashier ? (
                                <button
                                  type="button"
                                  aria-pressed={sh.is_cashier}
                                  onClick={() => updateDraft(sh.key, { is_cashier: !sh.is_cashier })}
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-[9px] border px-2 py-1 text-[11.5px] font-semibold ${
                                    sh.is_cashier
                                      ? "border-accent bg-accent/10 text-ink"
                                      : "border-line bg-surface text-muted hover:text-ink"
                                  }`}
                                >
                                  {sh.is_cashier ? "✓ " : "+ "}
                                  صندوق
                                  {cashierNames.length ? (
                                    <span className="rounded bg-elevated px-1 text-[10px] text-accent">
                                      {cashierNames.join("، ")}
                                    </span>
                                  ) : null}
                                </button>
                              ) : null}

                              {sh.allocations.map((alloc) => {
                                const line = catalog.lines.find((l) => l.id === alloc.line_id);
                                if (!line) return null;
                                const pctKey = `${sh.key}:${line.id}`;
                                const pctOpen = openPctFor === pctKey;
                                return (
                                  <div
                                    key={line.id}
                                    className="relative inline-flex items-center gap-1 rounded-[9px] border border-line bg-surface px-2 py-0.5 text-[11.5px] font-semibold text-ink"
                                  >
                                    <span>{line.name}</span>
                                    {line.category_ids?.length ? (
                                      <span className="rounded bg-elevated px-1 py-px text-[9.5px] font-normal text-accent">
                                        محصول
                                      </span>
                                    ) : null}
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      dir="ltr"
                                      aria-label={`درصد سهم ${line.name}`}
                                      value={alloc.share_percent}
                                      onFocus={() => setOpenPctFor(pctKey)}
                                      onChange={(e) => setCategoryShare(sh.key, line.id, e.target.value)}
                                      className="min-h-[24px] w-10 rounded border border-line bg-elevated px-1 text-center text-[11px] font-bold text-accent outline-none focus:border-accent"
                                    />
                                    <span className="text-[10.5px] text-muted">٪</span>
                                    <button
                                      type="button"
                                      aria-label={`حذف ${line.name}`}
                                      onClick={() => removeLine(sh.key, line.id)}
                                      className="cursor-pointer border-0 bg-transparent px-0.5 text-[12px] text-faint hover:text-rose"
                                    >
                                      ×
                                    </button>
                                    {pctOpen ? (
                                      <div className="absolute right-0 top-[calc(100%+4px)] z-20 flex items-center gap-1 rounded-lg border border-line bg-surface p-1 shadow-lg">
                                        {["200", "100", "50", "33", "25"].map((preset) => (
                                          <button
                                            key={preset}
                                            type="button"
                                            onClick={() => {
                                              setCategoryShare(sh.key, line.id, preset);
                                              setOpenPctFor(null);
                                            }}
                                            className={`cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-bold ${
                                              alloc.share_percent === preset
                                                ? "bg-accent text-on-accent"
                                                : "bg-elevated text-ink hover:bg-hover"
                                            }`}
                                          >
                                            {toFaDigits(preset)}٪
                                          </button>
                                        ))}
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })}

                              {availableLines.length ? (
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={() => setOpenAddFor(openAddFor === sh.key ? null : sh.key)}
                                    className="min-h-[28px] cursor-pointer rounded-[9px] border border-dashed border-line bg-transparent px-2 text-[11px] text-muted hover:border-accent hover:text-accent"
                                  >
                                    + رگال
                                  </button>
                                  {openAddFor === sh.key ? (
                                    <div className="absolute right-0 top-[calc(100%+4px)] z-20 flex min-w-[200px] flex-col gap-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
                                      {availableLines.map((l) => (
                                        <button
                                          key={l.id}
                                          type="button"
                                          onClick={() => addLine(sh.key, l.id)}
                                          className="flex cursor-pointer items-center justify-between rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-right text-[11.5px] text-ink hover:bg-elevated"
                                        >
                                          <span>{l.name}</span>
                                          <span className="text-[10.5px] text-accent">+ افزودن</span>
                                        </button>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}

                              <button
                                type="button"
                                onClick={() => updateDraft(sh.key, { showExtraRacks: !sh.showExtraRacks })}
                                className="cursor-pointer border-0 bg-transparent px-1 text-[10.5px] text-faint hover:text-ink"
                              >
                                {sh.showExtraRacks ? "بستن استثنا" : "رگال استثنا"}
                              </button>
                            </div>

                            {/* Slot Preview + Delete Slot */}
                            <div className="flex items-center justify-between gap-2.5 md:justify-end">
                              {preview && preview.has_sales && slotPreview ? (
                                <div className="text-left text-[11px]">
                                  <div className="font-extrabold text-ink">{formatToman(slotPreview.total_commission)}</div>
                                  <div className="text-[10px] text-muted">
                                    {formatNumber(slotPreview.units)} عدد · {formatToman(slotPreview.rack_commission)}
                                    {slotPreview.invoices > 0 || slotPreview.cashier_commission > 0
                                      ? ` · ${formatNumber(slotPreview.invoices)} فاکتور`
                                      : ""}
                                  </div>
                                </div>
                              ) : null}

                              {group.slots.length > 1 ? (
                                <button
                                  type="button"
                                  title="حذف این بازه"
                                  onClick={() => setDrafts((cur) => cur.filter((x) => x.key !== sh.key))}
                                  className="cursor-pointer border-0 bg-transparent px-1 text-[13px] text-faint hover:text-rose"
                                >
                                  ✕
                                </button>
                              ) : null}
                            </div>
                          </div>

                          {sh.showExtraRacks ? (
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2">
                              <span className="text-[11px] text-muted">رگال‌های اضافه (استثنا):</span>
                              {catalog.racks.map((r) => {
                                const active = sh.rack_ids.includes(r.id);
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => toggleRack(sh.key, r.id)}
                                    className={`min-h-[24px] cursor-pointer rounded-md border px-2 text-[10.5px] font-medium ${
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
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      disabled={lastSlot.hour_to >= "23:59"}
                      onClick={() => addNextSlot(lastSlot)}
                      className="cursor-pointer rounded-[10px] border border-dashed border-line bg-transparent py-1.5 text-center text-[11.5px] font-semibold text-muted hover:border-accent hover:bg-accent/5 hover:text-accent disabled:opacity-40"
                    >
                      + افزودن بازه ساعتی بعدی برای {staffName}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
