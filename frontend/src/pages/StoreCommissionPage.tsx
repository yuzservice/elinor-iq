/** «فروشگاه ← پورسانت»: commission report, daily attendance/shifts, and staff & rate configuration. */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useSearchParams } from "react-router-dom";
import { JalaliRangeField } from "../components/JalaliDatePicker";
import { LINES } from "../features/products/display";
import { CashierCommissionCard } from "../features/store/CashierCommissionCard";
import { CommissionManagePanel } from "../features/store/CommissionManagePanel";
import { RackCommissionView } from "../features/store/RackCommissionView";
import { ShiftsPanel } from "../features/store/ShiftsPanel";
import { StoreSubNav } from "../features/store/StoreSubNav";
import type { CommissionLineDef, CommissionStaffDef, RackCommissionResponse } from "../features/store/types";
import { useAuth } from "../hooks/useAuth";
import { formatJalali, toFaDigits } from "../lib/dates";
import { tehranTodayIso } from "../lib/format";
import { canManageStoreCommission } from "../lib/nav";
import { visibleStoreLines } from "../lib/salesLines";
import { storeMapService } from "../services/storeMap";

const CARD = "rounded-[18px] border border-line bg-surface";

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
        : "rack";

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
  const branch = storeLines.includes(branchParam as typeof storeLines[number]) ? branchParam : defaultBranch;

  const branchOptions: { key: string; label: string }[] = storeLines.map((key) => ({
    key,
    label: LINES.find((l) => l.key === key)?.label ?? key,
  }));

  const staffIdRaw = params.get("staff_id") || "";
  const activeStaff = staffList.find((s) => String(s.id) === staffIdRaw) ?? null;

  const periodKey = params.get("period") || "today";
  const defaultDates = presetRange(periodKey, today);
  const rawFrom = params.get("from") || defaultDates.from;
  const rawTo = params.get("to") || defaultDates.to;
  const [from, to] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
  const rawHourFrom = HOUR_OPTIONS.includes(params.get("hour_from") || "") ? (params.get("hour_from") as string) : "00:00";
  const rawHourTo = HOUR_OPTIONS.includes(params.get("hour_to") || "") ? (params.get("hour_to") as string) : "24:00";
  const [hourFrom, hourTo] = rawHourFrom <= rawHourTo ? [rawHourFrom, rawHourTo] : [rawHourTo, rawHourFrom];

  const [rackData, setRackData] = useState<RackCommissionResponse | null>(null);
  const [rackLoading, setRackLoading] = useState(true);
  const [rackError, setRackError] = useState("");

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
        include_unracked: "0",
      })
      .then((res) => {
        if (alive) setRackData(res);
      })
      .catch((err) => {
        if (alive) setRackError((err as Error).message || "خطا در محاسبه پورسانت");
      })
      .finally(() => {
        if (alive) setRackLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [viewTab, branch, defaultBranch, from, to, hourFrom, hourTo, activeStaff, staffIdRaw]);

  const branchLabel = branchOptions.find((o) => o.key === branch)?.label ?? branch;
  const dateDisplay = from === to ? formatJalali(from) : `${formatJalali(from)} تا ${formatJalali(to)}`;
  const activePresetLabel = DATE_PRESETS.find((p) => p.key === periodKey)?.label;
  const datePillText = periodKey !== "custom" && activePresetLabel ? `${activePresetLabel} (${dateDisplay})` : dateDisplay;

  const staffValueText = activeStaff ? activeStaff.name : "همه";

  const scopeParts = [
    activeStaff ? activeStaff.name : null,
    `شعبه ${branchLabel}`,
    dateDisplay,
    `ساعت ${toFaDigits(hourFrom)} تا ${toFaDigits(hourTo)}`,
  ].filter(Boolean);

  const tabClass = (active: boolean) =>
    `inline-flex min-h-[34px] cursor-pointer items-center whitespace-nowrap rounded-[10px] border-0 px-3.5 text-[13px] ${
      active ? "bg-accent/15 font-semibold text-ink" : "bg-transparent text-muted hover:text-ink"
    }`;

  return (
    <div className="flex flex-col gap-3.5">
      <StoreSubNav />

      <nav aria-label="بخش‌های پورسانت" className="flex gap-1 overflow-x-auto rounded-[14px] border border-line bg-surface p-1.5">
        <button type="button" onClick={() => updateParams({ tab: null })} className={tabClass(viewTab === "rack")}>
          گزارش پورسانت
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
              ? "تعریف کارمندان، دسته‌بندی پیش‌فرض، صندوقدارهای هر نفر و ضرایب پورسانت در هر دسته رگال یا محصول"
              : viewTab === "shifts"
                ? "ثبت ساعت ورود و خروج، دسته‌بندی رگال‌ها و محصولات در اختیار و درصد سهم هر کارمند در روز"
                : "محاسبه سهم فروش و پورسانت (تعداد سهم × ضریب) بر اساس رگال‌ها، دسته‌های محصول و ساعت حضور"}
          </p>
        </div>
      </div>

      {viewTab === "manage" ? (
        <CommissionManagePanel lines={linesList} staff={staffList} onChanged={loadCatalog} />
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
            </div>

            <span className="text-[12px] text-muted">{scopeParts.join(" · ")}</span>
          </section>

          <RackCommissionView
            data={rackData}
            loading={rackLoading}
            error={rackError}
          />

          <CashierCommissionCard
            branch={branch === "ALL" ? defaultBranch : branch}
            from={from}
            to={to}
            hourFrom={hourFrom}
            hourTo={hourTo}
            staffId={activeStaff ? String(activeStaff.id) : staffIdRaw || undefined}
          />
        </>
      )}
    </div>
  );
}
