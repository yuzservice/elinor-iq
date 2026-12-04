/**
 * «فروشگاه ← پورسانت ← کارمندان و ضرایب»: manager-only CRUD for store staff, default rack categories,
 * hourly defaults, linked Elinor cashiers (branch-scoped) and (staff × rack category) rates.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toEnDigits, toFaDigits } from "../../lib/dates";
import { formatNumber } from "../../lib/format";
import type { CategoryNode } from "../categories/categoryTree";
import { LINES } from "../products/display";
import { visibleStoreLines } from "../../lib/salesLines";
import { storeMapService } from "../../services/storeMap";
import { RatesMatrixCard } from "./RatesMatrixCard";
import type { CashierOption, CommissionLineDef, CommissionStaffDef } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const INP =
  "min-h-[38px] w-full rounded-[10px] border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-accent";
const BTN =
  "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";
const GHOST =
  "min-h-[30px] cursor-pointer rounded-[9px] border border-line bg-transparent px-2.5 text-[11.5px] text-muted hover:bg-hover hover:text-ink disabled:opacity-40";

const LABEL = "mb-1 block text-[11.5px] font-semibold text-muted";
const PILL = "flex min-h-[30px] items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2.5 text-[11px] font-semibold text-accent";
const PILL_SAGE = "flex min-h-[30px] items-center gap-1 rounded-full border border-sage/40 bg-sage/10 px-2.5 text-[11px] font-semibold text-sage";

/** Small popover field used for the two multi-pick inputs (categories and cashiers). */
function PickMenu({
  label,
  valueText,
  active,
  empty,
  widthClass = "w-[260px]",
  children,
}: {
  label: string;
  valueText: string;
  active?: boolean;
  empty?: string;
  widthClass?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${label}: ${valueText}`}
        onClick={() => setOpen((cur) => !cur)}
        className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] border px-3 text-[12.5px] ${
          active ? "border-accent/60 bg-accent/[0.07] text-ink" : "border-line bg-elevated text-muted"
        }`}
      >
        <span className="truncate">{valueText || empty || "انتخاب کنید"}</span>
        <span aria-hidden="true" className="text-[10px] text-faint">▾</span>
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={label}
          className={`absolute right-0 top-[calc(100%+6px)] z-40 max-h-[300px] overflow-y-auto rounded-xl border border-line bg-elevated p-2 shadow-2xl ${widthClass}`}
        >
          <div className="px-1 pb-1 text-[10.5px] font-semibold text-faint">{label}</div>
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

function CheckRow({
  label,
  checked,
  onToggle,
  hint,
  tone = "accent",
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  hint?: string;
  tone?: "accent" | "sage";
}) {
  return (
    <label className="flex min-h-[34px] cursor-pointer items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink hover:bg-hover">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className={tone === "sage" ? "accent-sage" : "accent-accent"}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint ? <span className="shrink-0 text-[10.5px] text-faint">{hint}</span> : null}
    </label>
  );
}

export function CommissionManagePanel({
  nodes: _nodes,
  lines,
  staff,
  onChanged,
}: {
  nodes?: CategoryNode[];
  lines: CommissionLineDef[];
  staff: CommissionStaffDef[];
  onChanged: () => Promise<void> | void;
}) {
  const storeLines = visibleStoreLines();

  const [editStaffId, setEditStaffId] = useState<number | null>(null);
  const [staffName, setStaffName] = useState("");
  const [staffBranch, setStaffBranch] = useState("");
  const [staffHourFrom, setStaffHourFrom] = useState("09:30");
  const [staffHourTo, setStaffHourTo] = useState("22:30");
  const [staffLines, setStaffLines] = useState<number[]>([]);
  const [cashierMode, setCashierMode] = useState(false);
  const [staffCashierIds, setStaffCashierIds] = useState<number[]>([]);
  const [staffCashierRate, setStaffCashierRate] = useState("1");
  const [cashierOptions, setCashierOptions] = useState<CashierOption[]>([]);
  const [cashierLoading, setCashierLoading] = useState(true);
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffErr, setStaffErr] = useState("");

  // Cashiers are always the ones of the chosen branch, so the picker can never offer another store's cashier.
  useEffect(() => {
    let alive = true;
    setCashierLoading(true);
    storeMapService
      .commissionCashiers(staffBranch || undefined)
      .then((res) => {
        if (!alive) return;
        setCashierOptions(res.results);
        if (res.results.length) {
          setStaffCashierIds((cur) => cur.filter((id) => res.results.some((row) => row.id === id)));
        }
      })
      .catch(() => {
        if (alive) setCashierOptions([]);
      })
      .finally(() => {
        if (alive) setCashierLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [staffBranch]);

  const resetStaffForm = () => {
    setEditStaffId(null);
    setStaffName("");
    setStaffBranch("");
    setStaffHourFrom("09:30");
    setStaffHourTo("22:30");
    setStaffLines([]);
    setCashierMode(false);
    setStaffCashierIds([]);
    setStaffCashierRate("1");
    setStaffErr("");
  };

  const toggleStaffLine = (id: number) => {
    setStaffLines((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const toggleStaffCashier = (id: number) => {
    setStaffCashierIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const submitStaff = async (event: FormEvent) => {
    event.preventDefault();
    setStaffErr("");
    setStaffBusy(true);
    try {
      const rate = Number(toEnDigits((staffCashierRate || "0").trim()).replace(/[,٬\s]/g, ""));
      if (!Number.isFinite(rate) || rate < 0) throw new Error("ضریب پورسانت صندوق باید یک عدد نامنفی باشد.");
      if (cashierMode && !staffCashierIds.length) throw new Error("برای پورسانت صندوق، دست‌کم یک صندوقدار انتخاب کنید.");
      const payload = {
        name: staffName.trim(),
        branch: staffBranch,
        line_ids: staffLines,
        cashier_ids: cashierMode ? staffCashierIds : [],
        cashier_rate: cashierMode ? rate : 0,
        default_hour_from: staffHourFrom,
        default_hour_to: staffHourTo,
      };
      if (editStaffId == null) await storeMapService.createCommissionStaff(payload);
      else await storeMapService.updateCommissionStaff(editStaffId, payload);
      resetStaffForm();
      await onChanged();
    } catch (err) {
      setStaffErr((err as Error).message || "ذخیره کارمند با خطا مواجه شد.");
    } finally {
      setStaffBusy(false);
    }
  };

  const removeStaff = async (member: CommissionStaffDef) => {
    setStaffErr("");
    try {
      await storeMapService.deleteCommissionStaff(member.id);
      if (editStaffId === member.id) resetStaffForm();
      await onChanged();
    } catch (err) {
      setStaffErr((err as Error).message || "حذف کارمند با خطا مواجه شد.");
    }
  };

  const selectedLines = lines.filter((line) => staffLines.includes(line.id));
  const selectedCashiers = cashierOptions.filter((cashier) => staffCashierIds.includes(cashier.id));
  const branchLabel = staffBranch ? (LINES.find((l) => l.key === staffBranch)?.label ?? staffBranch) : "همه شعب";
  const pickerText = [
    selectedLines.length ? `${toFaDigits(selectedLines.length)} دسته` : "",
    cashierMode ? "صندوق" : "",
  ]
    .filter(Boolean)
    .join(" + ");

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className={`${CARD} flex flex-col gap-4 lg:col-span-2`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="m-0 text-[16px] font-bold text-ink">کارمندان فروشگاه و پیش‌فرض‌های هر نفر</h2>
            <p className="m-0 mt-1 text-[12px] text-muted">
              هر کارمند را به شعبه، دسته‌های رگال پیش‌فرض و ساعت کاری وصل کنید. با انتخاب «صندوق»، صندوقدارهای همان شعبه و
              ضریب هر فاکتور هم روی همان کارمند ثبت می‌شود.
            </p>
          </div>
          {editStaffId != null ? (
            <span className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              در حال ویرایش: {staffName || "—"}
            </span>
          ) : null}
        </div>

        <form onSubmit={submitStaff} className="space-y-3 rounded-[14px] border border-line bg-elevated/60 p-3.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1.1fr_0.85fr_0.85fr]">
            <div>
              <label className={LABEL} htmlFor="staff-name-input">نام کارمند</label>
              <input
                id="staff-name-input"
                type="text"
                maxLength={80}
                placeholder="مثلاً: سارا محمدی"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                className={INP}
              />
            </div>

            <div>
              <label className={LABEL} htmlFor="staff-branch-select">شعبه پیش‌فرض</label>
              <select
                id="staff-branch-select"
                value={staffBranch}
                onChange={(e) => setStaffBranch(e.target.value)}
                className={INP}
              >
                <option value="">همه شعب</option>
                {storeLines.map((key) => (
                  <option key={key} value={key}>
                    {LINES.find((l) => l.key === key)?.label ?? key}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className={LABEL}>دسته‌بندی پیش‌فرض</span>
              <PickMenu label="دسته‌بندی رگال‌ها و صندوق" valueText={pickerText} active={Boolean(pickerText)} widthClass="w-[280px]">
                {(close) => (
                  <div className="flex flex-col">
                    {lines.length ? (
                      lines.map((line) => (
                        <CheckRow
                          key={line.id}
                          label={line.name}
                          hint={line.category_ids?.length ? "محصول" : undefined}
                          checked={staffLines.includes(line.id)}
                          onToggle={() => toggleStaffLine(line.id)}
                        />
                      ))
                    ) : (
                      <p className="m-0 px-2 py-1.5 text-[12px] text-muted">
                        اول در «رگال‌ها ← دسته‌بندی رگال‌ها و محصولات» یک دسته بسازید.
                      </p>
                    )}
                    <div className="my-1 h-px bg-line" />
                    <CheckRow
                      label="صندوق (پورسانت هر فاکتور)"
                      tone="sage"
                      hint="صندوقدار"
                      checked={cashierMode}
                      onToggle={() => {
                        setCashierMode((cur) => {
                          if (cur) setStaffCashierIds([]);
                          return !cur;
                        });
                        close();
                      }}
                    />
                  </div>
                )}
              </PickMenu>
            </div>

            <div>
              <label className={LABEL} htmlFor="staff-hour-from">ساعت ورود پیش‌فرض</label>
              <input
                id="staff-hour-from"
                type="time"
                dir="ltr"
                value={staffHourFrom}
                onChange={(e) => setStaffHourFrom(e.target.value)}
                className={INP}
              />
            </div>

            <div>
              <label className={LABEL} htmlFor="staff-hour-to">ساعت خروج پیش‌فرض</label>
              <input
                id="staff-hour-to"
                type="time"
                dir="ltr"
                value={staffHourTo}
                onChange={(e) => setStaffHourTo(e.target.value)}
                className={INP}
              />
            </div>
          </div>

          {selectedLines.length || cashierMode ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-faint">انتخاب‌شده:</span>
              {selectedLines.map((line) => (
                <span key={line.id} className={PILL}>
                  {line.name}
                  <button
                    type="button"
                    aria-label={`حذف ${line.name}`}
                    onClick={() => toggleStaffLine(line.id)}
                    className="cursor-pointer border-0 bg-transparent p-0 text-[12px] leading-none text-accent/70 hover:text-accent"
                  >
                    ×
                  </button>
                </span>
              ))}
              {cashierMode ? (
                <span className={PILL_SAGE}>
                  صندوق
                  {selectedCashiers.length ? ` · ${toFaDigits(selectedCashiers.length)} صندوقدار` : ""}
                  <button
                    type="button"
                    aria-label="حذف صندوق"
                    onClick={() => {
                      setCashierMode(false);
                      setStaffCashierIds([]);
                    }}
                    className="cursor-pointer border-0 bg-transparent p-0 text-[12px] leading-none text-sage/70 hover:text-sage"
                  >
                    ×
                  </button>
                </span>
              ) : null}
            </div>
          ) : null}

          {cashierMode ? (
            <div className="grid grid-cols-1 gap-2.5 rounded-[12px] border border-sage/30 bg-sage/[0.06] p-3 sm:grid-cols-[1fr_180px]">
              <div>
                <span className={LABEL}>صندوقدارهای این کارمند</span>
                <PickMenu
                  label={staffBranch ? `صندوقدارهای شعبه ${branchLabel}` : "صندوقدارهای همه شعبه‌ها"}
                  valueText={
                    selectedCashiers.length
                      ? selectedCashiers.map((c) => c.name || `صندوق ${toFaDigits(c.id)}`).join("، ")
                      : ""
                  }
                  empty={cashierLoading ? "در حال دریافت صندوقدارها..." : "انتخاب صندوقدار"}
                  active={Boolean(selectedCashiers.length)}
                  widthClass="w-[300px]"
                >
                  {() =>
                    cashierOptions.length ? (
                      cashierOptions.map((cashier) => (
                        <CheckRow
                          key={cashier.id}
                          tone="sage"
                          label={cashier.name || `صندوق ${toFaDigits(cashier.id)}`}
                          hint={`${toFaDigits(cashier.invoices)} فاکتور`}
                          checked={staffCashierIds.includes(cashier.id)}
                          onToggle={() => toggleStaffCashier(cashier.id)}
                        />
                      ))
                    ) : (
                      <p className="m-0 px-2 py-1.5 text-[12px] text-muted">
                        {cashierLoading ? "در حال دریافت..." : "برای این شعبه صندوقداری در فاکتورها ثبت نشده است."}
                      </p>
                    )
                  }
                </PickMenu>
                <p className="m-0 mt-1 text-[11px] text-faint">
                  فقط صندوقدارهای {staffBranch ? `شعبه ${branchLabel}` : "همه شعبه‌ها"} نمایش داده می‌شوند.
                </p>
              </div>

              <div>
                <label className={LABEL} htmlFor="staff-cashier-rate">ضریب هر فاکتور</label>
                <input
                  id="staff-cashier-rate"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  placeholder="مثلاً 1.5"
                  value={staffCashierRate}
                  onChange={(e) => setStaffCashierRate(e.target.value)}
                  className={INP}
                />
                <p className="m-0 mt-1 text-[11px] text-faint">تعداد فاکتور خودکار شمرده می‌شود؛ فقط ضریب را وارد کنید.</p>
              </div>
            </div>
          ) : null}

          {staffErr ? <div role="alert" className="text-[12px] text-rose">{staffErr}</div> : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={
                staffBusy ||
                !staffName.trim() ||
                (!staffLines.length && !(cashierMode && staffCashierIds.length))
              }
              className={BTN}
            >
              {staffBusy ? "در حال ذخیره..." : editStaffId == null ? "+ ثبت کارمند" : "ذخیره تغییرات"}
            </button>
            {editStaffId != null ? (
              <button type="button" onClick={resetStaffForm} className={GHOST}>
                انصراف
              </button>
            ) : null}
          </div>
        </form>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {staff.length ? (
            staff.map((member) => (
              <article
                key={member.id}
                className="flex flex-col gap-2 rounded-[14px] border border-line bg-elevated/40 px-3.5 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <strong className="text-[13.5px] text-ink">{member.name}</strong>
                    <div className="mt-0.5 text-[11.5px] text-muted">
                      {member.branch_label} · {toFaDigits(member.default_hour_from || "—")} تا{" "}
                      {toFaDigits(member.default_hour_to || "—")}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditStaffId(member.id);
                        setStaffName(member.name);
                        setStaffBranch(member.branch);
                        setStaffHourFrom(member.default_hour_from || "09:30");
                        setStaffHourTo(member.default_hour_to || "22:30");
                        setStaffLines(member.line_ids);
                        setCashierMode(Boolean(member.cashier_ids?.length));
                        setStaffCashierIds(member.cashier_ids ?? []);
                        setStaffCashierRate(String(member.cashier_rate ?? 0));
                        setStaffErr("");
                      }}
                      className={GHOST}
                    >
                      ویرایش
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeStaff(member)}
                      className={`${GHOST} text-rose hover:text-rose`}
                    >
                      حذف
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1">
                  {member.lines.length ? (
                    member.lines.map((line) => {
                      const hasProductCats = lines.find((l) => l.id === line.id)?.category_ids?.length;
                      return (
                        <span key={line.id} className={PILL}>
                          {line.name}
                          {hasProductCats ? " (محصول)" : ""}
                        </span>
                      );
                    })
                  ) : (
                    <span className="text-[11px] text-faint">بدون دسته‌بندی رگال</span>
                  )}
                </div>

                {member.cashiers?.length ? (
                  <div className="flex flex-wrap gap-1">
                    {member.cashiers.map((cashier) => (
                      <span key={cashier.id} className={PILL_SAGE}>
                        {cashier.name}
                      </span>
                    ))}
                    <span className="flex min-h-[30px] items-center rounded-full border border-line bg-surface px-2.5 text-[11px] text-muted">
                      ضریب هر فاکتور: {formatNumber(member.cashier_rate)}
                    </span>
                  </div>
                ) : null}
              </article>
            ))
          ) : (
            <p className="m-0 py-4 text-center text-[12.5px] text-muted md:col-span-2">هنوز کارمندی ثبت نشده است.</p>
          )}
        </div>
      </section>

      <RatesMatrixCard refreshKey={`${lines.length}:${staff.length}`} />
    </div>
  );
}
