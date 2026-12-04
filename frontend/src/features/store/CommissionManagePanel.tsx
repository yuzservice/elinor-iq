/** «فروشگاه ← پورسانت ← کارمندان و ضرایب»: manager-only CRUD for store staff and (staff × rack category) rates. */
import { useState, type FormEvent } from "react";
import type { CategoryNode } from "../categories/categoryTree";
import { LINES } from "../products/display";
import { visibleStoreLines } from "../../lib/salesLines";
import { storeMapService } from "../../services/storeMap";
import { RatesMatrixCard } from "./RatesMatrixCard";
import type { CommissionLineDef, CommissionStaffDef } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const INP = "min-h-[38px] w-full rounded-[10px] border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-accent";
const BTN = "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";
const GHOST = "min-h-[30px] cursor-pointer rounded-[9px] border border-line bg-transparent px-2.5 text-[11.5px] text-muted hover:bg-hover hover:text-ink disabled:opacity-40";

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
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffErr, setStaffErr] = useState("");

  const resetStaffForm = () => {
    setEditStaffId(null);
    setStaffName("");
    setStaffBranch("");
    setStaffHourFrom("09:30");
    setStaffHourTo("22:30");
    setStaffLines([]);
    setStaffErr("");
  };

  const toggleStaffLine = (id: number) => {
    setStaffLines((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const submitStaff = async (event: FormEvent) => {
    event.preventDefault();
    setStaffErr("");
    setStaffBusy(true);
    try {
      const payload = {
        name: staffName.trim(),
        branch: staffBranch,
        line_ids: staffLines,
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

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className={`${CARD} flex flex-col gap-4 lg:col-span-2`}>
        <div>
          <h2 className="m-0 text-[16px] font-bold text-ink">کارمندان فروشگاه و دسته‌بندی‌های پیش‌فرض هر نفر</h2>
          <p className="m-0 mt-1 text-[12px] text-muted">
            هر کارمند را به شعبه و دسته‌های رگال یا محصول پیش‌فرضش وصل کنید تا در ثبت عملکرد روزانه به‌صورت خودکار انتخاب شوند (مدیریت دسته‌ها در «فروشگاه ← دسته‌بندی رگال‌ها و محصولات»).
          </p>
        </div>

        <form onSubmit={submitStaff} className="space-y-3 rounded-[14px] border border-line bg-elevated/60 p-3.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_160px_130px_130px]">
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-muted" htmlFor="staff-name-input">
                نام کارمند
              </label>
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
              <label className="mb-1 block text-[11.5px] font-semibold text-muted" htmlFor="staff-branch-select">
                شعبه پیش‌فرض
              </label>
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
              <label className="mb-1 block text-[11.5px] font-semibold text-muted" htmlFor="staff-hour-from">
                ساعت ورود پیش‌فرض
              </label>
              <input
                id="staff-hour-from"
                type="time"
                value={staffHourFrom}
                onChange={(e) => setStaffHourFrom(e.target.value)}
                className={INP}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-muted" htmlFor="staff-hour-to">
                ساعت خروج پیش‌فرض
              </label>
              <input
                id="staff-hour-to"
                type="time"
                value={staffHourTo}
                onChange={(e) => setStaffHourTo(e.target.value)}
                className={INP}
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[11.5px] font-semibold text-muted">دسته‌بندی رگال‌ها و محصولات پیش‌فرض کارمند</span>
            {lines.length ? (
              <div className="flex flex-wrap gap-1.5">
                {lines.map((line) => {
                  const on = staffLines.includes(line.id);
                  return (
                    <button
                      key={line.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleStaffLine(line.id)}
                      className={`min-h-[30px] cursor-pointer rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                        on
                          ? "border-accent bg-accent/15 text-accent"
                          : "border-line bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {on ? "✓ " : ""}
                      {line.name}
                      {line.category_ids?.length ? (
                        <span className="ms-1 rounded bg-surface/80 px-1 text-[10px] font-normal text-muted">محصول</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[12px] text-muted">اول در «رگال‌ها ← دسته‌بندی رگال‌ها و محصولات» حداقل یک دسته بسازید.</div>
            )}
          </div>

          {staffErr ? <div role="alert" className="text-[12px] text-rose">{staffErr}</div> : null}

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={staffBusy || !staffName.trim() || !staffLines.length} className={BTN}>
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
              <div
                key={member.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-[14px] border border-line bg-elevated/40 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <strong className="text-[13.5px] text-ink">{member.name}</strong>
                    <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-muted">
                      {member.branch_label}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {member.lines.map((line) => {
                      const hasProductCats = lines.find((l) => l.id === line.id)?.category_ids?.length;
                      return (
                        <span
                          key={line.id}
                          className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent"
                        >
                          {line.name}
                          {hasProductCats ? " (محصول)" : ""}
                        </span>
                      );
                    })}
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
