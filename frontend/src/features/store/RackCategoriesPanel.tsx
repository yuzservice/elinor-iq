import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toFaDigits } from "../../lib/dates";
import { storeMapService } from "../../services/storeMap";
import type { CommissionLineDef } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const INP = "min-h-[38px] w-full rounded-[10px] border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-accent";
const BTN = "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";
const GHOST = "min-h-[30px] cursor-pointer rounded-[9px] border border-line bg-transparent px-2.5 text-[11.5px] text-muted hover:bg-hover hover:text-ink disabled:opacity-40";

export function RackCategoriesPanel() {
  const [lines, setLines] = useState<CommissionLineDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await storeMapService.commissionLines();
      setLines(res.results);
    } catch (e) {
      setErr((e as Error).message || "خطا در دریافت دسته‌بندی رگال‌ها");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reset = () => {
    setEditId(null);
    setName("");
    setErr("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const payload = { name: name.trim(), category_ids: [] as number[] };
      if (editId == null) await storeMapService.createCommissionLine(payload);
      else await storeMapService.updateCommissionLine(editId, payload);
      reset();
      await load();
    } catch (e) {
      setErr((e as Error).message || "ذخیره دسته‌بندی رگال با خطا مواجه شد.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (line: CommissionLineDef) => {
    setErr("");
    try {
      await storeMapService.deleteCommissionLine(line.id);
      if (editId === line.id) reset();
      await load();
    } catch (e) {
      setErr((e as Error).message || "حذف دسته‌بندی رگال با خطا مواجه شد.");
    }
  };

  return (
    <section className={`${CARD} flex flex-col gap-4`}>
      <div>
        <h2 className="m-0 text-[16px] font-bold text-ink">دسته‌بندی رگال‌ها</h2>
        <p className="m-0 mt-1 text-[12px] text-muted">
          دسته‌های رگال فروشگاه را بسازید؛ سپس روی نقشه هر رگال را به دسته خودش وصل کنید.
        </p>
      </div>

      <form onSubmit={submit} className="flex flex-wrap items-end gap-2.5 rounded-[14px] border border-line bg-elevated/60 p-3.5">
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-[11.5px] font-semibold text-muted" htmlFor="rack-cat-name-input">
            نام دسته رگال
          </label>
          <input
            id="rack-cat-name-input"
            type="text"
            maxLength={80}
            placeholder="مثلاً: مانتو و کت"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INP}
          />
        </div>
        <button type="submit" disabled={busy || !name.trim()} className={BTN}>
          {busy ? "در حال ذخیره..." : editId == null ? "+ ثبت دسته" : "ذخیره تغییرات"}
        </button>
        {editId != null ? (
          <button type="button" onClick={reset} className={GHOST}>
            انصراف
          </button>
        ) : null}
      </form>

      {err ? <div role="alert" className="text-[12px] text-rose">{err}</div> : null}

      {loading ? (
        <div className="py-4 text-center text-xs text-muted">در حال دریافت...</div>
      ) : lines.length ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {lines.map((line) => (
            <div
              key={line.id}
              className="flex items-center justify-between gap-2 rounded-[14px] border border-line bg-elevated/40 px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2">
                <strong className="text-[13.5px] text-ink">{line.name}</strong>
                <span className="text-[11px] text-muted">({toFaDigits(line.staff_count)} کارمند)</span>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditId(line.id);
                    setName(line.name);
                    setErr("");
                  }}
                  className={GHOST}
                >
                  ویرایش
                </button>
                <button
                  type="button"
                  onClick={() => void remove(line)}
                  className={`${GHOST} text-rose hover:text-rose`}
                >
                  حذف
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="m-0 py-4 text-center text-[12.5px] text-muted">هنوز دسته‌بندی رگالی ثبت نشده است.</p>
      )}
    </section>
  );
}
