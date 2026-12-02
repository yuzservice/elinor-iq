/** «فروشگاه ← پورسانت ← لاین‌ها و کارمندها»: manager-only CRUD for store lines (categories) and staff. */
import { useState, type FormEvent } from "react";
import { CategoryTreeSelect } from "../categories/CategoryTreeSelect";
import type { CategoryNode } from "../categories/categoryTree";
import { LINES } from "../products/display";
import { toFaDigits } from "../../lib/dates";
import { visibleStoreLines } from "../../lib/salesLines";
import { storeMapService } from "../../services/storeMap";
import type { CommissionLineDef, CommissionStaffDef } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const INP = "min-h-[38px] w-full rounded-[10px] border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-accent";
const BTN = "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";
const GHOST = "min-h-[30px] cursor-pointer rounded-[9px] border border-line bg-transparent px-2.5 text-[11.5px] text-muted hover:bg-hover hover:text-ink disabled:opacity-40";

export function CommissionManagePanel({
  nodes,
  lines,
  staff,
  onChanged,
}: {
  nodes: CategoryNode[];
  lines: CommissionLineDef[];
  staff: CommissionStaffDef[];
  onChanged: () => Promise<void> | void;
}) {
  const storeLines = visibleStoreLines();

  // Line form state
  const [editLineId, setEditLineId] = useState<number | null>(null);
  const [lineName, setLineName] = useState("");
  const [lineCats, setLineCats] = useState<number[]>([]);
  const [lineBusy, setLineBusy] = useState(false);
  const [lineErr, setLineErr] = useState("");

  // Staff form state
  const [editStaffId, setEditStaffId] = useState<number | null>(null);
  const [staffName, setStaffName] = useState("");
  const [staffBranch, setStaffBranch] = useState("");
  const [staffLines, setStaffLines] = useState<number[]>([]);
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffErr, setStaffErr] = useState("");

  const resetLineForm = () => {
    setEditLineId(null);
    setLineName("");
    setLineCats([]);
    setLineErr("");
  };

  const resetStaffForm = () => {
    setEditStaffId(null);
    setStaffName("");
    setStaffBranch("");
    setStaffLines([]);
    setStaffErr("");
  };

  const submitLine = async (event: FormEvent) => {
    event.preventDefault();
    setLineErr("");
    setLineBusy(true);
    try {
      const payload = { name: lineName.trim(), category_ids: lineCats };
      if (editLineId == null) await storeMapService.createCommissionLine(payload);
      else await storeMapService.updateCommissionLine(editLineId, payload);
      resetLineForm();
      await onChanged();
    } catch (err) {
      setLineErr((err as Error).message || "ذخیره لاین با خطا مواجه شد.");
    } finally {
      setLineBusy(false);
    }
  };

  const removeLine = async (line: CommissionLineDef) => {
    setLineErr("");
    try {
      await storeMapService.deleteCommissionLine(line.id);
      if (editLineId === line.id) resetLineForm();
      await onChanged();
    } catch (err) {
      setLineErr((err as Error).message || "حذف لاین با خطا مواجه شد.");
    }
  };

  const toggleStaffLine = (id: number) => {
    setStaffLines((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const submitStaff = async (event: FormEvent) => {
    event.preventDefault();
    setStaffErr("");
    setStaffBusy(true);
    try {
      const payload = { name: staffName.trim(), branch: staffBranch, line_ids: staffLines };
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
      {/* 1. Store Lines Card */}
      <section className={`${CARD} flex flex-col gap-4`}>
        <div>
          <h2 className="m-0 text-[16px] font-bold text-ink">لاین‌ها و دسته‌بندی‌ها</h2>
          <p className="m-0 mt-1 text-[12px] text-muted">
            هر لاین شامل دسته‌بندی‌های ثابت خود است تا در گزارش پورسانت با یک کلیک انتخاب شود.
          </p>
        </div>

        <form onSubmit={submitLine} className="space-y-3 rounded-[14px] border border-line bg-elevated/60 p-3.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-muted" htmlFor="line-name-input">
                نام لاین
              </label>
              <input
                id="line-name-input"
                type="text"
                maxLength={80}
                placeholder="مثلاً: لاین مانتو و کت"
                value={lineName}
                onChange={(e) => setLineName(e.target.value)}
                className={INP}
              />
            </div>
            <div>
              <span className="mb-1 block text-[11.5px] font-semibold text-muted">دسته‌بندی‌های لاین</span>
              <CategoryTreeSelect overlay label="دسته‌ها" nodes={nodes} selected={lineCats} onChange={setLineCats} />
            </div>
          </div>

          {lineErr ? <div role="alert" className="text-[12px] text-rose">{lineErr}</div> : null}

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={lineBusy || !lineName.trim() || !lineCats.length} className={BTN}>
              {lineBusy ? "در حال ذخیره..." : editLineId == null ? "+ ثبت لاین" : "ذخیره تغییرات"}
            </button>
            {editLineId != null ? (
              <button type="button" onClick={resetLineForm} className={GHOST}>
                انصراف
              </button>
            ) : null}
          </div>
        </form>

        <div className="space-y-2">
          {lines.length ? (
            lines.map((line) => (
              <div
                key={line.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-[14px] border border-line bg-elevated/40 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <strong className="text-[13.5px] text-ink">{line.name}</strong>
                    <span className="text-[11px] text-muted">({toFaDigits(line.staff_count)} کارمند)</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {line.categories.map((cat) => (
                      <span
                        key={cat.id}
                        className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] text-ink"
                      >
                        {cat.label}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditLineId(line.id);
                      setLineName(line.name);
                      setLineCats(line.category_ids);
                      setLineErr("");
                    }}
                    className={GHOST}
                  >
                    ویرایش
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeLine(line)}
                    className={`${GHOST} text-rose hover:text-rose`}
                  >
                    حذف
                  </button>
                </div>
              </div>
            ))
          ) : (
            <p className="m-0 py-4 text-center text-[12.5px] text-muted">هنوز لاینی ثبت نشده است.</p>
          )}
        </div>
      </section>

      {/* 2. Store Commission Staff Card */}
      <section className={`${CARD} flex flex-col gap-4`}>
        <div>
          <h2 className="m-0 text-[16px] font-bold text-ink">کارمندان فروشگاه و لاین‌های هر نفر</h2>
          <p className="m-0 mt-1 text-[12px] text-muted">
            هر کارمند را به شعبه و یک یا چند لاین وصل کنید تا در گزارش پورسانت مستقیم اسم او را انتخاب کنید.
          </p>
        </div>

        <form onSubmit={submitStaff} className="space-y-3 rounded-[14px] border border-line bg-elevated/60 p-3.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_140px]">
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
                شعبه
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
          </div>

          <div>
            <span className="mb-1.5 block text-[11.5px] font-semibold text-muted">لاین‌های کاری کارمند</span>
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
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[12px] text-muted">اول در ستون کناری حداقل یک لاین بسازید.</div>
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

        <div className="space-y-2">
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
                    {member.lines.map((line) => (
                      <span
                        key={line.id}
                        className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent"
                      >
                        {line.name}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditStaffId(member.id);
                      setStaffName(member.name);
                      setStaffBranch(member.branch);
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
            <p className="m-0 py-4 text-center text-[12.5px] text-muted">هنوز کارمندی ثبت نشده است.</p>
          )}
        </div>
      </section>
    </div>
  );
}
