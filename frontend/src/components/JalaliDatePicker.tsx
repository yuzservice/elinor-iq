import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatJalali,
  isoToJalali,
  jalaliMonthLength,
  jalaliMonthName,
  jalaliToIso,
  toFaDigits,
  toJalaliParts,
  todayIso,
} from "../lib/dates";
import { IconButton } from "./ui";

const WEEKDAYS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export function ChevronRightIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

export function ChevronLeftIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    >
      <path d="M10 3.5 5.5 8 10 12.5" />
    </svg>
  );
}

export function JalaliDateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2 shadow-soft">
      <span className="text-xs text-muted">از</span>
      <JalaliDateField value={from} onChange={(value) => onChange({ from: value, to })} />
      <span className="text-xs text-muted">تا</span>
      <JalaliDateField value={to} onChange={(value) => onChange({ from, to: value })} />
    </div>
  );
}

/**
 * Standalone Jalali Date Field with Portal-based dropdown (immune to overflow/backdrop-filter clipping)
 */
export function JalaliDateField({
  value,
  onChange,
  allowEmpty = false,
  emptyLabel = "تاریخ",
  compact = false,
}: {
  value: string;
  onChange: (iso: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [popupStyle, setPopupStyle] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const root = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const selected = isoToJalali(value) || toJalaliParts(todayIso());
  const [cursor, setCursor] = useState(selected || { jy: 1403, jm: 1, jd: 1 });

  useEffect(() => {
    if (selected) setCursor(selected);
  }, [value]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (root.current?.contains(target) || popupRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", onPointerDown);
      return () => document.removeEventListener("mousedown", onPointerDown);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !root.current) return;

    function updatePosition() {
      if (!root.current) return;
      const rect = root.current.getBoundingClientRect();
      const width = 288;
      const height = 310;
      const margin = 12;

      let left = rect.left;
      if (left + width > window.innerWidth - margin) {
        left = window.innerWidth - margin - width;
      }
      if (left < margin) {
        left = margin;
      }

      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - height - 8);
      }

      setPopupStyle({ top, left });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  const length = jalaliMonthLength(cursor.jy, cursor.jm);
  const firstIso = jalaliToIso(cursor.jy, cursor.jm, 1);
  const firstDate = new Date(`${firstIso}T12:00:00`);
  const offset = (firstDate.getDay() + 1) % 7;
  const days = Array.from({ length }, (_, index) => index + 1);

  function shiftMonth(delta: number) {
    let { jy, jm } = cursor;
    jm += delta;
    if (jm < 1) {
      jm = 12;
      jy -= 1;
    }
    if (jm > 12) {
      jm = 1;
      jy += 1;
    }
    setCursor({ jy, jm, jd: 1 });
  }

  const dropdown = open && typeof document !== "undefined" ? (
    createPortal(
      <div
        ref={popupRef}
        className="fixed z-[9999] w-72 rounded-2xl border border-white/30 bg-surface/72 p-3.5 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 animate-fade-in"
        style={{ top: popupStyle.top, left: popupStyle.left }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <IconButton type="button" onClick={() => shiftMonth(-1)} aria-label="ماه قبل">
            <ChevronRightIcon />
          </IconButton>
          <div className="text-sm font-bold text-ink">
            {jalaliMonthName(cursor.jm)} {toFaDigits(cursor.jy)}
          </div>
          <IconButton type="button" onClick={() => shiftMonth(1)} aria-label="ماه بعد">
            <ChevronLeftIcon />
          </IconButton>
        </div>
        <div className="mb-2 grid grid-cols-7 text-center text-[11px] text-faint font-semibold">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 text-center text-xs gap-1">
          {Array.from({ length: offset }).map((_, index) => (
            <div key={`empty-${index}`} />
          ))}
          {days.map((day) => {
            const iso = jalaliToIso(cursor.jy, cursor.jm, day);
            const active = value.slice(0, 10) === iso;
            return (
              <button
                key={day}
                type="button"
                className={`mx-auto flex h-8 w-8 items-center justify-center rounded-xl transition-all ${
                  active
                    ? "bg-accent text-on-accent font-black shadow-md shadow-accent/30"
                    : "text-ink hover:bg-hover font-semibold"
                }`}
                onClick={() => {
                  onChange(iso);
                  setOpen(false);
                }}
              >
                {toFaDigits(day)}
              </button>
            );
          })}
        </div>
      </div>,
      document.body,
    )
  ) : null;

  return (
    <div className="relative inline-block" ref={root}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`rounded-xl border border-line bg-elevated px-3 tabular text-ink flex items-center justify-between gap-2 hover:border-accent/40 transition-colors ${
          compact ? "h-9 w-[7.5rem] whitespace-nowrap text-xs" : "h-10 min-w-[8.5rem] whitespace-nowrap text-sm"
        }`}
        aria-label="انتخاب تاریخ شمسی"
      >
        <span className="truncate">
          {value ? formatJalali(value) : allowEmpty ? emptyLabel : formatJalali(todayIso())}
        </span>
        <span className="text-muted text-[10px]">📅</span>
      </button>
      {dropdown}
    </div>
  );
}

/** Compact range calendar for report bars: pick a start day, then an end day, then «تأیید». Days after `max` are disabled. */
export function JalaliRangePopover({ from, to, max, onApply, onClose }: {
  from: string;
  to: string;
  max: string;
  onApply: (from: string, to: string) => void;
  onClose: () => void;
}) {
  const [pick, setPick] = useState<string[]>(from && to ? [from, to] : []);
  const start = toJalaliParts(from || max) || { jy: 1405, jm: 1, jd: 1 };
  const [cursor, setCursor] = useState({ jy: start.jy, jm: start.jm });
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => root.current && !root.current.contains(event.target as Node) && onClose();
    const onKey = (event: globalThis.KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const shift = (delta: number) =>
    setCursor(({ jy, jm }) => {
      const m = jm + delta;
      return m < 1 ? { jy: jy - 1, jm: 12 } : m > 12 ? { jy: jy + 1, jm: 1 } : { jy, jm: m };
    });
  const choose = (iso: string) => setPick((current) => (current.length === 1 ? [current[0], iso].sort() : [iso]));
  const length = jalaliMonthLength(cursor.jy, cursor.jm);
  const offset = (new Date(`${jalaliToIso(cursor.jy, cursor.jm, 1)}T12:00:00`).getDay() + 1) % 7;
  const [a, b] = pick;
  const hint = pick.length === 1 ? "روز پایان را انتخاب کنید" : pick.length === 2 ? `${formatJalali(a)} تا ${formatJalali(b)}` : "روز شروع را انتخاب کنید";

  return (
    <div ref={root} role="dialog" aria-label="انتخاب بازه تاریخ" className="absolute right-0 top-[calc(100%+8px)] z-40 flex w-[292px] flex-col gap-2.5 rounded-2xl border border-line bg-elevated p-3.5 shadow-2xl">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => shift(-1)} aria-label="ماه قبل" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] border-0 bg-transparent text-muted hover:bg-hover"><ChevronRightIcon /></button>
        <span className="text-sm font-semibold text-ink">{jalaliMonthName(cursor.jm)} {toFaDigits(cursor.jy)}</span>
        <button type="button" onClick={() => shift(1)} aria-label="ماه بعد" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] border-0 bg-transparent text-muted hover:bg-hover"><ChevronLeftIcon /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((day) => <span key={day} className="py-1 text-[11.5px] text-faint">{day}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`blank-${i}`} />)}
        {Array.from({ length }, (_, i) => {
          const iso = jalaliToIso(cursor.jy, cursor.jm, i + 1);
          const edge = iso === a || iso === b;
          const inside = a && b && iso > a && iso < b;
          const future = iso > max;
          return (
            <button
              key={iso}
              type="button"
              disabled={future}
              aria-label={formatJalali(iso)}
              aria-pressed={edge}
              onClick={() => choose(iso)}
              className={`h-[34px] border-0 text-[12.5px] ${edge ? "rounded-[9px] bg-accent font-semibold text-on-accent" : inside ? "bg-accent/20 text-ink" : "rounded-[9px] bg-transparent text-ink hover:bg-hover"} ${future ? "cursor-default text-faint opacity-50" : "cursor-pointer"}`}
            >
              {toFaDigits(i + 1)}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between border-t border-line pt-2">
        <span className="text-[12.5px] text-muted">{hint}</span>
        <button
          type="button"
          disabled={pick.length !== 2}
          onClick={() => onApply(a, b)}
          className="min-h-[34px] cursor-pointer rounded-[9px] border-0 bg-accent px-4 text-[12.5px] font-semibold text-on-accent disabled:cursor-not-allowed disabled:bg-hover disabled:text-faint"
        >
          تأیید
        </button>
      </div>
    </div>
  );
}

const JALALI_MONTH_NAMES = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
];

function shiftIsoDays(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function diffIsoDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T12:00:00Z`);
  const b = Date.parse(`${toIso}T12:00:00Z`);
  return Math.round(Math.abs(b - a) / 86_400_000) + 1;
}

/**
 * Professional RTL Jalali range picker with quick presets, hover range preview,
 * month/year jump view, and Portal positioning immune to container overflow.
 */
export function JalaliRangeField({
  from,
  to,
  onChange,
  label = "بازه:",
  displayValue,
  customPresets,
  activeKey,
  onSelectPreset,
  compact = false,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  label?: string;
  displayValue?: string;
  customPresets?: { key: string; label: string }[];
  activeKey?: string;
  onSelectPreset?: (key: string) => void;
  compact?: boolean;
}) {
  const today = todayIso();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"days" | "ym">("days");
  const [draftFrom, setDraftFrom] = useState(from || today);
  const [draftTo, setDraftTo] = useState(to || today);
  const [pickingEnd, setPickingEnd] = useState(false);
  const [hoverIso, setHoverIso] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string>("custom");
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const initialParts = toJalaliParts(from || today) || { jy: 1405, jm: 1, jd: 1 };
  const [cursor, setCursor] = useState({ jy: initialParts.jy, jm: initialParts.jm });

  useEffect(() => {
    if (from && to) {
      setDraftFrom(from);
      setDraftTo(to);
    }
  }, [from, to]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePos = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const width = Math.min(460, window.innerWidth - 24);
      const height = 360;
      const margin = 12;
      let left = Math.min(Math.max(margin, rect.right - width), window.innerWidth - width - margin);
      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - height - 8);
      }
      setPos({ top, left });
    };
    updatePos();
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open]);

  const shiftMonth = (delta: number) =>
    setCursor(({ jy, jm }) => {
      const next = jm + delta;
      return next < 1 ? { jy: jy - 1, jm: 12 } : next > 12 ? { jy: jy + 1, jm: 1 } : { jy, jm: next };
    });

  const applyPreset = (key: string) => {
    const tParts = toJalaliParts(today) || { jy: 1405, jm: 1, jd: 1 };
    let nextFrom = today;
    let nextTo = today;
    if (key === "yesterday") {
      nextFrom = shiftIsoDays(today, -1);
      nextTo = nextFrom;
    } else if (key === "7d") {
      nextFrom = shiftIsoDays(today, -6);
      nextTo = today;
    } else if (key === "30d") {
      nextFrom = shiftIsoDays(today, -29);
      nextTo = today;
    } else if (key === "this_month") {
      nextFrom = jalaliToIso(tParts.jy, tParts.jm, 1);
      nextTo = jalaliToIso(tParts.jy, tParts.jm, jalaliMonthLength(tParts.jy, tParts.jm));
    } else if (key === "prev_month") {
      const pm = tParts.jm === 1 ? 12 : tParts.jm - 1;
      const py = tParts.jm === 1 ? tParts.jy - 1 : tParts.jy;
      nextFrom = jalaliToIso(py, pm, 1);
      nextTo = jalaliToIso(py, pm, jalaliMonthLength(py, pm));
    }
    setActivePreset(key);
    setPickingEnd(false);
    setHoverIso(null);
    setDraftFrom(nextFrom);
    setDraftTo(nextTo);
    const p = toJalaliParts(nextFrom);
    if (p) setCursor({ jy: p.jy, jm: p.jm });
    setMode("days");
    onChange({ from: nextFrom, to: nextTo });
  };

  const pickDay = (iso: string) => {
    setActivePreset("custom");
    if (!pickingEnd) {
      setDraftFrom(iso);
      setDraftTo(iso);
      setPickingEnd(true);
      setHoverIso(iso);
    } else {
      const [a, b] = iso < draftFrom ? [iso, draftFrom] : [draftFrom, iso];
      setDraftFrom(a);
      setDraftTo(b);
      setPickingEnd(false);
      setHoverIso(null);
      onChange({ from: a, to: b });
    }
  };

  const length = jalaliMonthLength(cursor.jy, cursor.jm);
  const offset = (new Date(`${jalaliToIso(cursor.jy, cursor.jm, 1)}T12:00:00`).getDay() + 1) % 7;
  const endCandidate = pickingEnd && hoverIso ? hoverIso : draftTo;
  const lo = draftFrom <= endCandidate ? draftFrom : endCandidate;
  const hi = draftFrom <= endCandidate ? endCandidate : draftFrom;
  const daysCount = from && to ? diffIsoDays(from, to) : 0;

  const presets = customPresets ?? [
    { key: "today", label: "امروز" },
    { key: "yesterday", label: "دیروز" },
    { key: "7d", label: "۷ روز اخیر" },
    { key: "30d", label: "۳۰ روز اخیر" },
    { key: "this_month", label: "این ماه" },
    { key: "prev_month", label: "ماه قبل" },
  ];
  const currentActive = activeKey ?? activePreset;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            setMode("days");
            const p = toJalaliParts(from || today);
            if (p) setCursor({ jy: p.jy, jm: p.jm });
          }
          setOpen((v) => !v);
        }}
        className={
          compact
            ? `inline-flex min-h-[34px] w-full cursor-pointer items-center justify-between gap-1.5 rounded-[10px] border bg-elevated px-2.5 text-[12px] text-ink transition-all sm:min-h-[36px] sm:w-auto sm:justify-start sm:px-3 sm:text-[13px] ${
                open ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-accent/50"
              }`
            : `inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border bg-surface px-3.5 text-[12.5px] text-ink transition-all ${
                open ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-accent/50"
              }`
        }
      >
        {compact ? (
          <>
            <span className="truncate">
              <span className="hidden text-[12px] text-muted sm:inline">{label} </span>
              <b className="font-semibold">{displayValue ?? (from && to ? `${formatJalali(from)} تا ${formatJalali(to)}` : "انتخاب بازه")}</b>
            </span>
            <span aria-hidden="true" className="text-[10px] text-faint">▾</span>
          </>
        ) : (
          <>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
            </svg>
            <span className="text-[11.5px] text-faint">{label}</span>
            <strong className="tabular font-semibold">
              {displayValue ?? (from && to ? `${formatJalali(from)} تا ${formatJalali(to)}` : "انتخاب بازه")}
            </strong>
            {!displayValue && daysCount > 0 ? (
              <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent tabular">
                {toFaDigits(daysCount)} روز
              </span>
            ) : null}
          </>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            dir="rtl"
            role="dialog"
            aria-label="تقویم شمسی انتخاب بازه"
            style={{ top: pos.top, left: pos.left, width: "min(460px, calc(100vw - 24px))" }}
            className="fixed z-[90] flex flex-col gap-3 rounded-3xl border border-white/30 bg-surface/70 p-4 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15"
          >
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[118px_minmax(0,1fr)]">
              {/* Quick Presets */}
              <div className="flex flex-wrap gap-1 border-b border-line pb-2.5 sm:flex-col sm:border-b-0 sm:border-l sm:pb-0 sm:pl-3">
                {presets.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => {
                      if (onSelectPreset) {
                        setActivePreset(p.key);
                        onSelectPreset(p.key);
                        setOpen(false);
                      } else {
                        applyPreset(p.key);
                      }
                    }}
                    className={`cursor-pointer rounded-xl border-0 px-2.5 py-1.5 text-right text-xs transition-colors ${
                      currentActive === p.key
                        ? "bg-accent/15 font-bold text-accent"
                        : "bg-transparent text-muted hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Calendar Body */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    aria-label="ماه قبل"
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-line bg-elevated text-sm text-muted hover:bg-hover hover:text-ink"
                  >
                    <ChevronRightIcon />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode((m) => (m === "days" ? "ym" : "days"))}
                    className="cursor-pointer rounded-full border border-transparent bg-elevated px-3 py-1 text-[13px] font-bold text-ink hover:border-accent/50"
                  >
                    {jalaliMonthName(cursor.jm)} {toFaDigits(cursor.jy)}
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    aria-label="ماه بعد"
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-line bg-elevated text-sm text-muted hover:bg-hover hover:text-ink"
                  >
                    <ChevronLeftIcon />
                  </button>
                </div>

                {mode === "ym" ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setCursor((c) => ({ ...c, jy: c.jy - 1 }))}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-transparent px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-ink"
                      >
                        <ChevronRightIcon /> سال قبل
                      </button>
                      <strong className="tabular text-sm text-ink">{toFaDigits(cursor.jy)}</strong>
                      <button
                        type="button"
                        onClick={() => setCursor((c) => ({ ...c, jy: c.jy + 1 }))}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-transparent px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-ink"
                      >
                        سال بعد <ChevronLeftIcon />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {JALALI_MONTH_NAMES.map((name, idx) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => {
                            setCursor((c) => ({ ...c, jm: idx + 1 }));
                            setMode("days");
                          }}
                          className={`cursor-pointer rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                            cursor.jm === idx + 1
                              ? "border-accent bg-accent/15 text-accent"
                              : "border-line bg-elevated text-muted hover:border-accent/40 hover:text-ink"
                          }`}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="mb-1 grid grid-cols-7 gap-0.5 text-center">
                      {WEEKDAYS.map((day, idx) => (
                        <span
                          key={day}
                          className={`py-1 text-[11px] font-semibold ${
                            idx === 6 ? "text-rose opacity-80" : "text-faint"
                          }`}
                        >
                          {day}
                        </span>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-0.5 text-center">
                      {Array.from({ length: offset }, (_, i) => (
                        <span key={`b-${i}`} />
                      ))}
                      {Array.from({ length }, (_, i) => {
                        const iso = jalaliToIso(cursor.jy, cursor.jm, i + 1);
                        const wd = (offset + i) % 7;
                        const isEdge = iso === lo || iso === hi;
                        const inside = iso > lo && iso < hi;
                        const isToday = iso === today;
                        return (
                          <button
                            key={iso}
                            type="button"
                            onMouseEnter={() => pickingEnd && setHoverIso(iso)}
                            onClick={() => pickDay(iso)}
                            aria-label={formatJalali(iso)}
                            aria-pressed={isEdge}
                            className={`relative flex h-[34px] cursor-pointer items-center justify-center border text-[12.5px] tabular transition-colors ${
                              isEdge
                                ? "rounded-[10px] border-transparent bg-accent font-bold text-on-accent shadow-sm"
                                : inside
                                  ? "rounded-md border-transparent bg-accent/15 text-accent"
                                  : `rounded-[10px] border-transparent bg-transparent hover:border-line hover:bg-hover ${
                                      wd === 6 ? "text-rose" : "text-ink"
                                    }`
                            } ${isToday && !isEdge ? "!border-accent/60 font-bold" : ""}`}
                          >
                            {toFaDigits(i + 1)}
                            {isToday ? (
                              <span className="absolute bottom-1 h-1 w-1 rounded-full bg-current" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-line pt-2.5">
              <span className="tabular text-[11.5px] text-faint">
                {pickingEnd
                  ? `شروع: ${formatJalali(draftFrom)} · پایان را انتخاب کنید`
                  : `${formatJalali(draftFrom)} تا ${formatJalali(draftTo)}`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const p = toJalaliParts(today);
                    if (p) setCursor({ jy: p.jy, jm: p.jm });
                    setMode("days");
                  }}
                  className="cursor-pointer rounded-full border border-line bg-transparent px-3 py-1 text-xs text-muted hover:bg-hover hover:text-ink"
                >
                  امروز
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickingEnd(false);
                    onChange({ from: draftFrom, to: draftTo });
                    setOpen(false);
                  }}
                  className="cursor-pointer rounded-full border-0 bg-accent px-3.5 py-1 text-xs font-semibold text-on-accent hover:opacity-90"
                >
                  تأیید
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
