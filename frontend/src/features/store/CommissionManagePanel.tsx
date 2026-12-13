/**
 * «فروشگاه ← پورسانت ← کارمندان و ضرایب»: manager-only CRUD for store staff, default rack/product categories,
 * hourly defaults, linked Elinor cashiers (branch-scoped) and (staff × category/cashier) rates.
 */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toFaDigits } from "../../lib/dates";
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
const PILL =
  "inline-flex min-h-[26px] items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2.5 text-[11px] font-semibold text-accent";
const PILL_SAGE =
  "inline-flex min-h-[26px] items-center gap-1 rounded-full border border-sage/40 bg-sage/10 px-2.5 text-[11px] font-semibold text-sage";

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

  const [formOpen, setFormOpen] = useState(staff.length === 0);
  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState("");

  const [editStaffId, setEditStaffId] = useState<number | null>(null);
  const [staffName, setStaffName] = useState("");
  const [staffBranch, setStaffBranch] = useState("");
  const [staffHourFrom, setStaffHourFrom] = useState("09:30");
  const [staffHourTo, setStaffHourTo] = useState("22:30");
  const [staffLines, setStaffLines] = useState<number[]>([]);
  const [cashierMode, setCashierMode] = useState(false);
  const [staffCashierIds, setStaffCashierIds] = useState<number[]>([]);
  const [cashierOptions, setCashierOptions] = useState<CashierOption[]>([]);
  const [cashierLoading, setCashierLoading] = useState(true);
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffErr, setStaffErr] = useState("");

  // Cashiers are always scoped to the chosen branch so you never link another branch's cashier.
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

  const resetStaffForm = (closeAfter = false) => {
    setEditStaffId(null);
    setStaffName("");
    setStaffBranch("");
    setStaffHourFrom("09:30");
    setStaffHourTo("22:30");
    setStaffLines([]);
    setCashierMode(false);
    setStaffCashierIds([]);
    setStaffErr("");
    if (closeAfter && staff.length > 0) setFormOpen(false);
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
      if (cashierMode && !staffCashierIds.length) {
        throw new Error("برای پورسانت صندوق، دست‌کم یک صندوقدار انتخاب کنید.");
      }
      const payload = {
        name: staffName.trim(),
        branch: staffBranch,
        line_ids: staffLines,
        cashier_ids: cashierMode ? staffCashierIds : [],
        default_hour_from: staffHourFrom,
        default_hour_to: staffHourTo,
      };
      if (editStaffId == null) await storeMapService.createCommissionStaff(payload);
      else await storeMapService.updateCommissionStaff(editStaffId, payload);
      resetStaffForm(true);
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
      if (editStaffId === member.id) resetStaffForm(true);
      await onChanged();
    } catch (err) {
      setStaffErr((err as Error).message || "حذف کارمند با خطا مواجه شد.");
    }
  };

  const startEdit = (member: CommissionStaffDef) => {
    setEditStaffId(member.id);
    setStaffName(member.name);
    setStaffBranch(member.branch);
    setStaffHourFrom(member.default_hour_from || "09:30");
    setStaffHourTo(member.default_hour_to || "22:30");
    setStaffLines(member.line_ids);
    setCashierMode(Boolean(member.cashier_ids?.length));
    setStaffCashierIds(member.cashier_ids ?? []);
    setStaffErr("");
    setFormOpen(true);
  };

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staff.filter((member) => {
      if (branchFilter && member.branch !== branchFilter) return false;
      if (q && !member.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [staff, branchFilter, search]);

  const branchLabel = staffBranch ? (LINES.find((l) => l.key === staffBranch)?.label ?? staffBranch) : "همه شعب";

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className={`${CARD} flex flex-col gap-4 lg:col-span-2`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="m-0 text-[16px] font-bold text-ink">کارمندان فروشگاه</h2>
              <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                {toFaDigits(staff.length)} نفر
              </span>
            </div>
            <p className="m-0 mt-1 text-[12px] text-muted">
              شعبه، ساعت کاری، دسته‌های رگال/محصول و نقش صندوقدار هر کارمند را مشخص کنید؛ سپس ضریب هر کدام را در جدول
              پایین وارد کنید.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (formOpen && editStaffId != null) {
                resetStaffForm(false);
              } else {
                setFormOpen((cur) => !cur);
              }
            }}
            className={formOpen ? GHOST : BTN}
          >
            {formOpen ? "بستن فرم" : "+ افزودن کارمند"}
          </button>
        </div>

        {formOpen ? (
          <form onSubmit={submitStaff} className="space-y-4 rounded-[14px] border border-line bg-elevated/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[13.5px] text-ink">
                {editStaffId == null ? "تعریف کارمند جدید" : `ویرایش کارمند: ${staffName || "—"}`}
              </strong>
              {editStaffId != null ? (
                <button type="button" onClick={() => resetStaffForm(true)} className={GHOST}>
                  انصراف از ویرایش
                </button>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-[12px] border border-line bg-surface/70 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-bold text-ink">دسته‌بندی‌های رگال و محصول</span>
                  <span className="text-[11px] text-faint">
                    {staffLines.length ? `${toFaDigits(staffLines.length)} انتخاب` : "اختیاری"}
                  </span>
                </div>
                {lines.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {lines.map((line) => {
                      const active = staffLines.includes(line.id);
                      const isProduct = Boolean(line.category_ids?.length);
                      return (
                        <button
                          key={line.id}
                          type="button"
                          onClick={() => toggleStaffLine(line.id)}
                          className={`inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors ${
                            active
                              ? "border-accent bg-accent/15 font-semibold text-accent"
                              : "border-line bg-elevated text-muted hover:border-accent/40 hover:text-ink"
                          }`}
                        >
                          <span>{active ? "✓" : "+"}</span>
                          <span>{line.name}</span>
                          {isProduct ? (
                            <span className="rounded bg-surface/80 px-1.5 py-px text-[10px] text-faint">محصول</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="m-0 text-[12px] text-muted">
                    اول در بخش «رگال‌ها ← دسته‌بندی رگال‌ها و محصولات» یک دسته بسازید.
                  </p>
                )}
              </div>

              <div className="rounded-[12px] border border-sage/35 bg-sage/[0.05] p-3">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <div>
                    <span className="block text-[12px] font-bold text-ink">نقش صندوقدار (صندوق)</span>
                    <span className="text-[11px] text-muted">
                      اتصال به صندوقدارهای شعبه {branchLabel} برای محاسبه پورسانت هر فاکتور
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={cashierMode}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCashierMode(checked);
                      if (!checked) setStaffCashierIds([]);
                    }}
                    className="h-4 w-4 cursor-pointer accent-sage"
                  />
                </label>

                {cashierMode ? (
                  <div className="mt-2.5 border-t border-sage/20 pt-2.5">
                    {cashierLoading ? (
                      <p className="m-0 text-[12px] text-muted">در حال دریافت لیست صندوقدارها...</p>
                    ) : cashierOptions.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {cashierOptions.map((cashier) => {
                          const active = staffCashierIds.includes(cashier.id);
                          return (
                            <button
                              key={cashier.id}
                              type="button"
                              onClick={() => toggleStaffCashier(cashier.id)}
                              className={`inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors ${
                                active
                                  ? "border-sage bg-sage/20 font-semibold text-sage"
                                  : "border-line bg-elevated text-muted hover:border-sage/50 hover:text-ink"
                              }`}
                            >
                              <span>{active ? "✓" : "+"}</span>
                              <span>{cashier.name || `صندوق ${toFaDigits(cashier.id)}`}</span>
                              <span className="text-[10.5px] opacity-75">
                                ({toFaDigits(cashier.invoices)} فاکتور)
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="m-0 text-[12px] text-muted">
                        برای شعبه {branchLabel} صندوقداری در فاکتورها ثبت نشده است.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            </div>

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
                <button type="button" onClick={() => resetStaffForm(true)} className={GHOST}>
                  انصراف
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        {staff.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBranchFilter("")}
                className={`min-h-[30px] cursor-pointer rounded-full border px-3 text-[11.5px] font-semibold ${
                  branchFilter === ""
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-elevated text-muted hover:text-ink"
                }`}
              >
                همه شعب
              </button>
              {storeLines.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setBranchFilter(key)}
                  className={`min-h-[30px] cursor-pointer rounded-full border px-3 text-[11.5px] font-semibold ${
                    branchFilter === key
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-elevated text-muted hover:text-ink"
                  }`}
                >
                  {LINES.find((l) => l.key === key)?.label ?? key}
                </button>
              ))}
            </div>

            <input
              type="search"
              placeholder="جستجوی نام کارمند..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-[32px] w-full rounded-[10px] border border-line bg-elevated px-3 text-[12px] text-ink outline-none focus:border-accent sm:w-56"
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {filteredStaff.length ? (
            filteredStaff.map((member) => (
              <article
                key={member.id}
                className={`flex flex-col justify-between gap-2.5 rounded-[14px] border px-3.5 py-3 transition-colors ${
                  editStaffId === member.id
                    ? "border-accent/60 bg-accent/[0.04]"
                    : "border-line bg-elevated/40 hover:border-line"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[13px] font-bold text-accent">
                      {member.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <strong className="block truncate text-[13.5px] text-ink">{member.name}</strong>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {member.branch_label} · {toFaDigits(member.default_hour_from || "—")} تا{" "}
                        {toFaDigits(member.default_hour_to || "—")}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button type="button" onClick={() => startEdit(member)} className={GHOST}>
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
                  {member.lines.map((line) => {
                    const hasProductCats = lines.find((l) => l.id === line.id)?.category_ids?.length;
                    return (
                      <span key={line.id} className={PILL}>
                        {line.name}
                        {hasProductCats ? " (محصول)" : ""}
                      </span>
                    );
                  })}
                  {member.cashiers?.map((cashier) => (
                    <span key={`c-${cashier.id}`} className={PILL_SAGE}>
                      صندوق: {cashier.name}
                    </span>
                  ))}
                  {!member.lines.length && !member.cashiers?.length ? (
                    <span className="text-[11px] text-faint">بدون دسته‌بندی</span>
                  ) : null}
                </div>
              </article>
            ))
          ) : (
            <p className="m-0 py-4 text-center text-[12.5px] text-muted md:col-span-2 xl:col-span-3">
              {staff.length ? "کارمندی با این فیلتر پیدا نشد." : "هنوز کارمندی ثبت نشده است."}
            </p>
          )}
        </div>
      </section>

      <RatesMatrixCard refreshKey={`${lines.length}:${staff.length}`} />
    </div>
  );
}
