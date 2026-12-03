/** «فروشگاه ← پورسانت»: calm HomePage-style commission report + manager tab for Lines & Staff. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useSearchParams } from "react-router-dom";
import { JalaliRangeField } from "../components/JalaliDatePicker";
import { CategoryTreeSelect } from "../features/categories/CategoryTreeSelect";
import { parseIds } from "../features/categories/categoryTree";
import { useCategoryTree } from "../features/categories/useCategoryTree";
import { LINES } from "../features/products/display";
import { CommissionManagePanel } from "../features/store/CommissionManagePanel";
import { RackCommissionView } from "../features/store/RackCommissionView";
import { ShiftsPanel } from "../features/store/ShiftsPanel";
import { StoreSubNav } from "../features/store/StoreSubNav";
import type { CommissionLineDef, CommissionResponse, CommissionStaffDef, RackCommissionResponse } from "../features/store/types";
import { useAuth } from "../hooks/useAuth";
import { formatJalali, toFaDigits } from "../lib/dates";
import { tehranTodayIso } from "../lib/format";
import { canManageStoreCommission } from "../lib/nav";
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

function DropdownPill({
  label,
  valueText,
  highlighted = false,
  menuAriaLabel,
  minWidthClass = "min-w-[190px]",
  children,
}: {
  label: string;
  valueText: string;
  highlighted?: boolean;
  menuAriaLabel: string;
  minWidthClass?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, open, () => setOpen(false));

  return (
    <div ref={root} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((cur) => !cur)}
        className={`inline-flex min-h-[36px] cursor-pointer items-center justify-between gap-2 rounded-[10px] border bg-elevated px-3 text-[12.5px] sm:text-[13px] ${
          highlighted ? "border-blue-400/60 text-ink" : "border-line text-ink"
        }`}
      >
        <span className="truncate">
          <span className="text-[12px] text-muted">{label} </span>
          <b className="font-semibold">{valueText}</b>
        </span>
        <span aria-hidden="true" className="text-[10px] text-faint">▾</span>
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={menuAriaLabel}
          className={`absolute right-0 top-[calc(100%+6px)] z-40 rounded-xl border border-line bg-elevated p-2 shadow-2xl ${minWidthClass}`}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

function OptionList({ options, selectedKey, onPick }: {
  options: { key: string; label: string; hint?: string }[];
  selectedKey: string;
  onPick: (key: string) => void;
}) {
  return (
    <div className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto">
      {options.map((opt) => (
        <button
          key={opt.key}
          type="button"
          onClick={() => onPick(opt.key)}
          className={`flex min-h-[34px] cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2.5 text-right text-[13px] ${
            selectedKey === opt.key ? "bg-accent/15 text-ink" : "bg-transparent text-muted hover:bg-hover"
          }`}
        >
          <span className="truncate">
            {opt.label}
            {opt.hint ? <span className="ms-1.5 text-[11px] text-faint">({opt.hint})</span> : null}
          </span>
          <span className={`text-xs text-accent ${selectedKey === opt.key ? "visible" : "invisible"}`}>✓</span>
        </button>
      ))}
    </div>
  );
}

function HourPicker({ hourFrom, hourTo, onChange }: {
  hourFrom: string;
  hourTo: string;
  onChange: (from: string, to: string) => void;
}) {
  const handleFrom = (nextFrom: string) => {
    const idx = HOUR_OPTIONS.indexOf(nextFrom);
    if (nextFrom >= hourTo && idx >= 0 && idx + 1 < HOUR_OPTIONS.length) onChange(nextFrom, HOUR_OPTIONS[idx + 1]);
    else onChange(nextFrom, hourTo);
  };
  const handleTo = (nextTo: string) => {
    const idx = HOUR_OPTIONS.indexOf(nextTo);
    if (nextTo <= hourFrom && idx > 0) onChange(HOUR_OPTIONS[idx - 1], nextTo);
    else onChange(hourFrom, nextTo);
  };

  return (
    <DropdownPill
      label="ساعت"
      valueText={`${toFaDigits(hourFrom)} تا ${toFaDigits(hourTo)}`}
      highlighted={hourFrom !== "00:00" || hourTo !== "24:00"}
      menuAriaLabel="بازه ساعت"
      minWidthClass="w-[250px] p-3"
    >
      {() => (
        <div>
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
      )}
    </DropdownPill>
  );
}

export function StoreCommissionPage() {
  const { user } = useAuth();
  const canManage = canManageStoreCommission(user);
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab") || "rack";
  const viewTab =
    canManage && rawTab === "manage"
      ? "manage"
      : canManage && rawTab === "shifts"
        ? "shifts"
        : rawTab === "report"
          ? "report"
          : "rack";

  const nodes = useCategoryTree();
  const today = tehranTodayIso();

  const [linesList, setLinesList] = useState<CommissionLineDef[]>([]);
  const [staffList, setStaffList] = useState<CommissionStaffDef[]>([]);

  const loadCatalog = useCallback(async () => {
    try {
      const [linesRes, staffRes] = await Promise.all([
        storeMapService.commissionLines(),
        storeMapService.commissionStaff(),
      ]);
      setLinesList(linesRes.results);
      setStaffList(staffRes.results);
    } catch {
      // Errors on the report query itself are surfaced below cleanly.
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const storeLines = visibleStoreLines();
  const defaultBranch = storeLines.includes("SARI") ? "SARI" : storeLines[0] ?? "ALL";
  const branchParam = (params.get("branch") || defaultBranch).toUpperCase();
  const branch = branchParam === "ALL" || storeLines.includes(branchParam as typeof storeLines[number]) ? branchParam : defaultBranch;

  const branchOptions: { key: string; label: string }[] = storeLines.map((key) => ({
    key,
    label: LINES.find((l) => l.key === key)?.label ?? key,
  }));
  if (storeLines.length > 1 && viewTab === "report") branchOptions.push({ key: "ALL", label: "همه شعب" });

  const staffIdRaw = params.get("staff_id") || "";
  const activeStaff = staffList.find((s) => String(s.id) === staffIdRaw) ?? null;
  const rawLineIds = useMemo(() => parseIds(params.get("line_ids")), [params]);
  const selectedLines = useMemo(
    () => (linesList.length ? rawLineIds.filter((id) => linesList.some((l) => l.id === id)) : rawLineIds),
    [rawLineIds, linesList],
  );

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
  const [rackData, setRackData] = useState<RackCommissionResponse | null>(null);
  const [rackLoading, setRackLoading] = useState(true);
  const [rackError, setRackError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const updateParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => (value == null ? next.delete(key) : next.set(key, value)));
    setParams(next);
  };

  useEffect(() => {
    if (viewTab !== "rack") return;
    let alive = true;
    setRackLoading(true);
    setRackError("");
    storeMapService
      .rackCommission({
        branch: branch === "ALL" ? defaultBranch : branch,
        from,
        to,
        hour_from: hourFrom,
        hour_to: hourTo,
        staff_id: activeStaff ? String(activeStaff.id) : staffIdRaw || undefined,
      })
      .then((res) => {
        if (alive) setRackData(res);
      })
      .catch((err) => {
        if (alive) setRackError((err as Error).message || "خطا در محاسبه پورسانت رگال");
      })
      .finally(() => {
        if (alive) setRackLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [viewTab, branch, defaultBranch, from, to, hourFrom, hourTo, activeStaff, staffIdRaw, reloadKey]);

  useEffect(() => {
    if (viewTab !== "report") return;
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
        staff_id: activeStaff ? String(activeStaff.id) : staffIdRaw || undefined,
        line_ids: selectedLines.length ? selectedLines.join(",") : undefined,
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
  }, [viewTab, branch, from, to, hourFrom, hourTo, activeStaff, staffIdRaw, selectedLines, selectedCats, reloadKey]);

  const branchLabel = branchOptions.find((o) => o.key === branch)?.label ?? branch;
  const dateDisplay = from === to ? formatJalali(from) : `${formatJalali(from)} تا ${formatJalali(to)}`;
  const activePresetLabel = DATE_PRESETS.find((p) => p.key === periodKey)?.label;
  const datePillText = periodKey !== "custom" && activePresetLabel ? `${activePresetLabel} (${dateDisplay})` : dateDisplay;

  const staffValueText = activeStaff ? activeStaff.name : "همه";
  const selectedLineNames = selectedLines
    .map((id) => linesList.find((l) => l.id === id)?.name)
    .filter(Boolean) as string[];
  const linesValueText = !selectedLines.length
    ? "همه"
    : selectedLineNames.length === 1
      ? selectedLineNames[0]
      : `${fmt(selectedLines.length)} لاین`;

  const scopeParts = [
    activeStaff ? activeStaff.name : null,
    selectedLineNames.length ? selectedLineNames.join("، ") : null,
    branch === "ALL" ? branchLabel : `شعبه ${branchLabel}`,
    dateDisplay,
    `ساعت ${toFaDigits(hourFrom)} تا ${toFaDigits(hourTo)}`,
  ].filter(Boolean);

  const hasLineBreakdown = Boolean(data && data.lines.length > 0);
  const tabClass = (active: boolean) =>
    `inline-flex min-h-[34px] cursor-pointer items-center whitespace-nowrap rounded-[10px] border-0 px-3.5 text-[13px] ${
      active ? "bg-accent/15 font-semibold text-ink" : "bg-transparent text-muted hover:text-ink"
    }`;

  return (
    <div className="flex flex-col gap-3.5">
      <StoreSubNav />

      <nav aria-label="بخش‌های پورسانت" className="flex gap-1 overflow-x-auto rounded-[14px] border border-line bg-surface p-1.5">
        <button type="button" onClick={() => updateParams({ tab: null })} className={tabClass(viewTab === "rack")}>
          پورسانت رگال
        </button>
        <button type="button" onClick={() => updateParams({ tab: "report" })} className={tabClass(viewTab === "report")}>
          گزارش لاین و کالا
        </button>
        {canManage ? (
          <>
            <button type="button" onClick={() => updateParams({ tab: "shifts" })} className={tabClass(viewTab === "shifts")}>
              ثبت عملکرد روزانه
            </button>
            <button type="button" onClick={() => updateParams({ tab: "manage" })} className={tabClass(viewTab === "manage")}>
              کارمندان و ضرایب
            </button>
          </>
        ) : null}
      </nav>

      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h1 className="m-0 text-2xl font-extrabold text-ink">پورسانت</h1>
          <p className="m-0 mt-1 text-[12.5px] text-muted">
            {viewTab === "manage"
              ? "تعریف کارمندان و جدول ضریب پورسانت هر کارمند در هر دسته رگال"
              : viewTab === "shifts"
                ? "ثبت ساعت ورود و خروج، دسته‌بندی رگال‌های در اختیار و درصد سهم هر کارمند در روز"
                : viewTab === "rack"
                  ? "محاسبه سهم فروش و پورسانت (تعداد سهم × ضریب) بر اساس چیدمان رگال‌ها، ساعت حضور و دسته رگال"
                  : "تعداد فروش هر کالا و جمع کل بر اساس کارمند، لاین، شعبه، دسته‌بندی و ساعت فاکتور"}
          </p>
        </div>
      </div>

      {viewTab === "manage" ? (
        <CommissionManagePanel nodes={nodes} lines={linesList} staff={staffList} onChanged={loadCatalog} />
      ) : viewTab === "shifts" ? (
        <ShiftsPanel />
      ) : (
        <>
          {/* HomePage-style slim filter bar */}
          <section aria-label="فیلترهای پورسانت" className={`${CARD} relative z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5`}>
            <div className="flex flex-wrap items-center gap-2">
              {staffList.length ? (
                <DropdownPill
                  label="کارمند"
                  valueText={staffValueText}
                  highlighted={Boolean(activeStaff)}
                  menuAriaLabel="انتخاب کارمند"
                >
                  {(close) => (
                    <OptionList
                      options={[
                        { key: "", label: "همه کارمندان" },
                        ...staffList.map((s) => ({
                          key: String(s.id),
                          label: s.name,
                          hint: s.lines.map((l) => l.name).join("، "),
                        })),
                      ]}
                      selectedKey={activeStaff ? String(activeStaff.id) : ""}
                      onPick={(key) => {
                        const picked = staffList.find((s) => String(s.id) === key);
                        updateParams({
                          staff_id: key || null,
                          branch: picked?.branch ? (picked.branch === defaultBranch ? null : picked.branch) : params.get("branch"),
                        });
                        close();
                      }}
                    />
                  )}
                </DropdownPill>
              ) : null}

              {viewTab === "report" && linesList.length ? (
                <DropdownPill
                  label="لاین"
                  valueText={linesValueText}
                  highlighted={selectedLines.length > 0}
                  menuAriaLabel="انتخاب لاین"
                  minWidthClass="w-[240px] p-2.5"
                >
                  {() => (
                    <div className="space-y-1">
                      <div className="max-h-[240px] space-y-0.5 overflow-y-auto">
                        {linesList.map((line) => {
                          const on = selectedLines.includes(line.id);
                          return (
                            <label
                              key={line.id}
                              className="flex min-h-[32px] cursor-pointer items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink hover:bg-hover"
                            >
                              <input
                                type="checkbox"
                                checked={on}
                                onChange={() => {
                                  const next = on
                                    ? selectedLines.filter((x) => x !== line.id)
                                    : [...selectedLines, line.id];
                                  updateParams({ line_ids: next.length ? next.join(",") : null });
                                }}
                              />
                              <span className="truncate">{line.name}</span>
                            </label>
                          );
                        })}
                      </div>
                      {selectedLines.length ? (
                        <div className="flex justify-end border-t border-line pt-1.5">
                          <button
                            type="button"
                            onClick={() => updateParams({ line_ids: null })}
                            className="cursor-pointer border-0 bg-transparent text-[12px] text-accent"
                          >
                            پاک کردن
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </DropdownPill>
              ) : null}

              <DropdownPill label="شعبه" valueText={branchLabel} menuAriaLabel="شعبه">
                {(close) => (
                  <OptionList
                    options={branchOptions}
                    selectedKey={branch}
                    onPick={(key) => {
                      updateParams({ branch: key === defaultBranch ? null : key });
                      close();
                    }}
                  />
                )}
              </DropdownPill>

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

              {viewTab === "report" ? (
                <CategoryTreeSelect
                  overlay
                  label="دسته‌بندی"
                  nodes={nodes}
                  selected={selectedCats}
                  onChange={(ids) => updateParams({ category_ids: ids.length ? ids.join(",") : null })}
                />
              ) : null}
            </div>

            <span className="text-[12px] text-muted">{scopeParts.join(" · ")}</span>
          </section>

          {viewTab === "rack" ? (
            <RackCommissionView
              data={rackData}
              loading={rackLoading}
              error={rackError}
              staffList={staffList}
              canManage={canManage}
              onReload={() => setReloadKey((k) => k + 1)}
            />
          ) : (
            <>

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

          {/* Two simple overview cards */}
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
                  {hasLineBreakdown
                    ? "سهم هر لاین"
                    : selectedCats.length
                      ? "سهم هر دسته‌بندی انتخاب‌شده"
                      : "سهم دسته‌بندی‌ها"}
                </span>
                <span className="text-[11.5px] text-muted">
                  کالای مشترک بین چند {hasLineBreakdown ? "لاین یا دسته" : "دسته"} در سهم هر کدام حساب شده است
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {loading && !data ? (
                  <span className="text-xs text-muted">در حال دریافت...</span>
                ) : data && hasLineBreakdown ? (
                  <>
                    {data.lines.map((line) => (
                      <div
                        key={`line-${line.id}`}
                        className="inline-flex items-center gap-2 rounded-[11px] border border-accent/35 bg-accent/10 px-3 py-1.5 text-[12.5px] text-ink"
                      >
                        <span>{line.name}</span>
                        <b className="text-[14px] font-extrabold text-accent">{fmt(line.units)} عدد</b>
                      </div>
                    ))}
                    {selectedCats.length
                      ? data.categories.map((cat) => (
                          <div
                            key={`cat-${cat.id}`}
                            className="inline-flex items-center gap-2 rounded-[11px] border border-line bg-elevated px-3 py-1.5 text-[12.5px] text-ink"
                          >
                            <span>{cat.label}</span>
                            <b className="text-[14px] font-extrabold text-ink">{fmt(cat.units)} عدد</b>
                          </div>
                        ))
                      : null}
                  </>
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
                    <th className="px-4 py-3 font-semibold">{hasLineBreakdown ? "لاین و دسته‌بندی" : "دسته‌بندی"}</th>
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
                            {row.lines.map((line) => (
                              <span
                                key={`l-${line.id}`}
                                className="inline-block rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11.5px] font-semibold text-accent"
                              >
                                {line.name}
                              </span>
                            ))}
                            {row.categories.map((cat) => (
                              <span
                                key={`c-${cat.id}`}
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
            </>
          )}
        </>
      )}
    </div>
  );
}
