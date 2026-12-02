/** «فروشگاه ← پورسانت»: hourly branch sales per website category, styled after HomePage («فروش»). */
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useSearchParams } from "react-router-dom";
import { JalaliRangeField } from "../components/JalaliDatePicker";
import { CategoryTreeSelect } from "../features/categories/CategoryTreeSelect";
import { parseIds } from "../features/categories/categoryTree";
import { useCategoryTree } from "../features/categories/useCategoryTree";
import { LINES } from "../features/products/display";
import { StoreSubNav } from "../features/store/StoreSubNav";
import type { CommissionResponse } from "../features/store/types";
import { formatJalali, toFaDigits } from "../lib/dates";
import { tehranTodayIso } from "../lib/format";
import { visibleStoreLines } from "../lib/salesLines";
import { storeMapService } from "../services/storeMap";

const CARD = "rounded-[18px] border border-line bg-surface";
const fmt = (n: number) => toFaDigits(n.toLocaleString("en-US"));

const HOUR_OPTIONS: string[] = [];
for (let h = 0; h <= 24; h++) {
  for (const m of h === 24 ? ["00"] : ["00", "30"]) {
    HOUR_OPTIONS.push(`${String(h).padStart(2, "0")}:${m}`);
  }
}

function isoShift(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

const DATE_PRESETS = [
  { key: "today", label: "امروز" },
  { key: "yesterday", label: "دیروز" },
  { key: "7", label: "۷ روز اخیر" },
  { key: "30", label: "۳۰ روز اخیر" },
];

function presetRange(key: string, today: string): { from: string; to: string } {
  if (key === "yesterday") {
    const y = isoShift(today, -1);
    return { from: y, to: y };
  }
  if (key === "7") return { from: isoShift(today, -6), to: today };
  if (key === "30") return { from: isoShift(today, -29), to: today };
  return { from: today, to: today };
}

function useDismiss(ref: RefObject<HTMLElement>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => ref.current && !ref.current.contains(event.target as Node) && onClose();
    const esc = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [ref, open, onClose]);
}

function BranchPicker({ value, options, onPick }: {
  value: string;
  options: [string, string][];
  onPick: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, open, () => setOpen(false));

  const currentLabel = options.find(([key]) => key === value)?.[1] ?? value;

  return (
    <div ref={root} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((cur) => !cur)}
        className="inline-flex min-h-[36px] cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-line bg-elevated px-3 text-[12.5px] text-ink sm:text-[13px]"
      >
        <span className="truncate">
          <span className="text-[12px] text-muted">شعبه </span>
          <b className="font-semibold">{currentLabel}</b>
        </span>
        <span aria-hidden="true" className="text-[10px] text-faint">▾</span>
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label="شعبه"
          className="popover absolute right-0 top-[calc(100%+6px)] z-40 flex min-w-[180px] flex-col gap-0.5 rounded-xl border border-line bg-elevated p-1.5 shadow-2xl"
        >
          {options.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={value === key}
              onClick={() => {
                onPick(key);
                setOpen(false);
              }}
              className={`flex min-h-[34px] cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2.5 text-right text-[13px] ${
                value === key ? "bg-accent/15 text-ink" : "bg-transparent text-muted hover:bg-hover"
              }`}
            >
              <span>{label}</span>
              <span className={`text-xs text-accent ${value === key ? "visible" : "invisible"}`}>✓</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function HourPicker({ hourFrom, hourTo, onChange }: {
  hourFrom: string;
  hourTo: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, open, () => setOpen(false));

  const handleFrom = (nextFrom: string) => {
    const idx = HOUR_OPTIONS.indexOf(nextFrom);
    if (nextFrom >= hourTo && idx >= 0 && idx + 1 < HOUR_OPTIONS.length) {
      onChange(nextFrom, HOUR_OPTIONS[idx + 1]);
    } else {
      onChange(nextFrom, hourTo);
    }
  };

  const handleTo = (nextTo: string) => {
    const idx = HOUR_OPTIONS.indexOf(nextTo);
    if (nextTo <= hourFrom && idx > 0) {
      onChange(HOUR_OPTIONS[idx - 1], nextTo);
    } else {
      onChange(hourFrom, nextTo);
    }
  };

  return (
    <div ref={root} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((cur) => !cur)}
        className="inline-flex min-h-[36px] cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-line bg-elevated px-3 text-[12.5px] text-ink sm:text-[13px]"
      >
        <span className="truncate">
          <span className="text-[12px] text-muted">ساعت </span>
          <b className="font-semibold">{`${toFaDigits(hourFrom)} تا ${toFaDigits(hourTo)}`}</b>
        </span>
        <span aria-hidden="true" className="text-[10px] text-faint">▾</span>
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="بازه ساعت"
          className="absolute right-0 top-[calc(100%+6px)] z-40 w-[250px] rounded-xl border border-line bg-elevated p-3 shadow-2xl"
        >
          <div className="mb-2 text-[11.5px] text-muted">ساعت فاکتورهای شعبه (وقت تهران)</div>
          <div className="flex items-center gap-2">
            <select
              aria-label="از ساعت"
              value={hourFrom}
              onChange={(event) => handleFrom(event.target.value)}
              className="flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent"
            >
              {HOUR_OPTIONS.slice(0, -1).map((opt) => (
                <option key={opt} value={opt}>{toFaDigits(opt)}</option>
              ))}
            </select>
            <span className="text-xs text-muted">تا</span>
            <select
              aria-label="تا ساعت"
              value={hourTo}
              onChange={(event) => handleTo(event.target.value)}
              className="flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent"
            >
              {HOUR_OPTIONS.slice(1).map((opt) => (
                <option key={opt} value={opt}>{toFaDigits(opt)}</option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function StoreCommissionPage() {
  const [params, setParams] = useSearchParams();
  const nodes = useCategoryTree();
  const today = tehranTodayIso();

  const storeLines = visibleStoreLines();
  const defaultBranch = storeLines.includes("SARI") ? "SARI" : storeLines[0] ?? "ALL";
  const branchParam = (params.get("branch") || defaultBranch).toUpperCase();
  const branch = branchParam === "ALL" || storeLines.includes(branchParam as typeof storeLines[number]) ? branchParam : defaultBranch;

  const branchOptions: [string, string][] = storeLines.map((key) => [
    key,
    LINES.find((l) => l.key === key)?.label ?? key,
  ]);
  if (storeLines.length > 1) branchOptions.push(["ALL", "همه شعب"]);

  const periodKey = params.get("period") || "today";
  const defaultDates = presetRange(periodKey, today);
  const rawFrom = params.get("from") || defaultDates.from;
  const rawTo = params.get("to") || defaultDates.to;
  const [from, to] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
  const rawHourFrom = HOUR_OPTIONS.includes(params.get("hour_from") || "") ? (params.get("hour_from") as string) : "00:00";
  const rawHourTo = HOUR_OPTIONS.includes(params.get("hour_to") || "") ? (params.get("hour_to") as string) : "24:00";
  const [hourFrom, hourTo] = rawHourFrom <= rawHourTo ? [rawHourFrom, rawHourTo] : [rawHourTo, rawHourFrom];
  const selectedCats = useMemo(() => parseIds(params.get("category_ids")), [params]);

  const [data, setData] = useState<CommissionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const updateParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => (value == null ? next.delete(key) : next.set(key, value)));
    setParams(next);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    storeMapService
      .commission({
        branch,
        from,
        to,
        hour_from: hourFrom,
        hour_to: hourTo,
        category_ids: selectedCats.length ? selectedCats.join(",") : undefined,
      })
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "خطا در دریافت اطلاعات");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [branch, from, to, hourFrom, hourTo, selectedCats, reloadKey]);

  const branchLabel = branchOptions.find(([k]) => k === branch)?.[1] ?? branch;
  const dateDisplay = from === to ? formatJalali(from) : `${formatJalali(from)} تا ${formatJalali(to)}`;
  const activePresetLabel = DATE_PRESETS.find((p) => p.key === periodKey)?.label;
  const datePillText = periodKey !== "custom" && activePresetLabel ? `${activePresetLabel} (${dateDisplay})` : dateDisplay;
  const scopeSummary = `${branch === "ALL" ? branchLabel : `شعبه ${branchLabel}`} · ${dateDisplay} · ساعت ${toFaDigits(hourFrom)} تا ${toFaDigits(hourTo)}`;

  return (
    <div className="flex flex-col gap-3.5">
      <StoreSubNav />

      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h1 className="m-0 text-2xl font-extrabold text-ink">پورسانت</h1>
          <p className="m-0 mt-1 text-[12.5px] text-muted">
            تعداد فروش هر کالا و جمع کل بر اساس شعبه، دسته‌بندی و ساعت فاکتور
          </p>
        </div>
      </div>

      {/* HomePage-style slim filter bar */}
      <section aria-label="فیلترهای پورسانت" className={`${CARD} relative z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5`}>
        <div className="flex flex-wrap items-center gap-2">
          <BranchPicker
            value={branch}
            options={branchOptions}
            onPick={(key) => updateParams({ branch: key === defaultBranch ? null : key })}
          />

          <JalaliRangeField
            compact
            label="بازه"
            displayValue={datePillText}
            from={from}
            to={to}
            customPresets={DATE_PRESETS}
            activeKey={periodKey}
            onSelectPreset={(key) => {
              const range = presetRange(key, today);
              updateParams({
                period: key === "today" ? null : key,
                from: key === "today" ? null : range.from,
                to: key === "today" ? null : range.to,
              });
            }}
            onChange={({ from: a, to: b }) => updateParams({ period: "custom", from: a, to: b })}
          />

          <HourPicker
            hourFrom={hourFrom}
            hourTo={hourTo}
            onChange={(hf, ht) =>
              updateParams({
                hour_from: hf === "00:00" && ht === "24:00" ? null : hf,
                hour_to: hf === "00:00" && ht === "24:00" ? null : ht,
              })
            }
          />

          <CategoryTreeSelect
            overlay
            label="دسته‌بندی"
            nodes={nodes}
            selected={selectedCats}
            onChange={(ids) => updateParams({ category_ids: ids.length ? ids.join(",") : null })}
          />
        </div>

        <span className="text-[12px] text-muted">{scopeSummary}</span>
      </section>

      {error ? (
        <div role="alert" className={`${CARD} flex items-center justify-between gap-3 p-4 text-sm text-rose`}>
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="min-h-8 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-xs text-ink hover:bg-hover"
          >
            تلاش دوباره
          </button>
        </div>
      ) : null}

      {/* Two simple summary cards */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-[280px_1fr]">
        <div
          className={`${CARD} flex flex-col justify-center gap-1 px-5 py-4`}
          style={{ background: "radial-gradient(120% 140% at 100% 0%, rgba(59, 130, 246, 0.12), transparent 65%), var(--surface)" }}
        >
          <span className="text-[12.5px] text-muted">جمع کل تعداد فروش</span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[32px] font-extrabold leading-tight text-ink">
              {loading && !data ? "…" : fmt(data?.total.units ?? 0)}
            </span>
            <span className="text-[12.5px] text-muted">عدد</span>
          </div>
          <span className="text-[12px] text-muted">
            {data
              ? `${fmt(data.total.products)} کالا${data.total.returned > 0 ? ` · فروش ${fmt(data.total.sold)} − مرجوعی ${fmt(data.total.returned)}` : ""}`
              : "در حال محاسبه..."}
          </span>
        </div>

        <div className={`${CARD} flex flex-col justify-center gap-2.5 px-5 py-4`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-ink">
              {selectedCats.length ? "سهم هر دسته‌بندی انتخاب‌شده" : "سهم دسته‌بندی‌ها"}
            </span>
            <span className="text-[11.5px] text-muted">
              کالای مشترک بین چند دسته در سهم هر دسته حساب شده است
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {loading && !data ? (
              <span className="text-xs text-muted">در حال دریافت...</span>
            ) : data && data.categories.length ? (
              (() => {
                const visibleCats = selectedCats.length ? data.categories : data.categories.slice(0, 8);
                const extraCount = data.categories.length - visibleCats.length;
                return (
                  <>
                    {visibleCats.map((cat) => (
                      <div
                        key={cat.id}
                        className="inline-flex items-center gap-2 rounded-[11px] border border-line bg-elevated px-3 py-1.5 text-[12.5px] text-ink"
                      >
                        <span>{cat.label}</span>
                        <b className="text-[14px] font-extrabold text-accent">{fmt(cat.units)} عدد</b>
                      </div>
                    ))}
                    {extraCount > 0 ? (
                      <span className="inline-flex items-center px-2 text-xs text-muted">و {fmt(extraCount)} دسته دیگر</span>
                    ) : null}
                  </>
                );
              })()
            ) : (
              <span className="text-xs text-muted">موردی برای نمایش نیست.</span>
            )}
          </div>
        </div>
      </section>

      {/* Clean 4-column table */}
      <section className={`${CARD} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line text-right text-[12px] text-muted">
                <th className="w-14 px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">نام کالا</th>
                <th className="px-4 py-3 font-semibold">دسته‌بندی</th>
                <th className="w-40 px-4 py-3 font-semibold">تعداد فروش</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted">
                    در حال دریافت اطلاعات...
                  </td>
                </tr>
              ) : data && data.results.length ? (
                data.results.map((row, idx) => (
                  <tr key={row.id} className="border-b border-line hover:bg-hover">
                    <td className="px-4 py-3 text-faint">{fmt(idx + 1)}</td>
                    <td className="px-4 py-3 font-semibold text-ink">{row.title}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {row.categories.map((cat) => (
                          <span
                            key={cat.id}
                            className="inline-block rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11.5px] text-ink"
                          >
                            {cat.label}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-[14.5px] font-bold text-emerald-500">{fmt(row.units)} عدد</span>
                      {row.returned > 0 ? (
                        <span className="ms-1.5 text-[11px] text-muted">
                          (فروش {fmt(row.sold)}، مرجوعی {fmt(row.returned)})
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted">
                    در این بازه و شعبه فروشی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
            {data && data.results.length ? (
              <tfoot>
                <tr className="border-t-2 border-accent bg-accent/10 text-[14px] font-extrabold text-ink">
                  <td colSpan={3} className="px-4 py-3.5">
                    جمع کل
                  </td>
                  <td className="px-4 py-3.5">{fmt(data.total.units)} عدد</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </section>
    </div>
  );
}
