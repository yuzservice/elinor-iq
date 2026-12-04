import { useCallback, useEffect, useState } from "react";
import { toEnDigits, toFaDigits } from "../../lib/dates";
import { storeMapService } from "../../services/storeMap";
import type { CommissionRatesResponse } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const BTN = "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";

export function RatesMatrixCard({ refreshKey }: { refreshKey?: unknown }) {
  const [data, setData] = useState<CommissionRatesResponse | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await storeMapService.commissionRates();
      setData(res);
      const next: Record<string, string> = {};
      for (const r of res.rates) {
        next[`${r.staff_id}:${r.line_id}`] = String(r.rate_percent);
      }
      setValues(next);
    } catch (err) {
      setMsg({ text: (err as Error).message, bad: true });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const save = async () => {
    if (!data) return;
    setSaving(true);
    setMsg(null);
    try {
      const payload: { staff_id: number; line_id: number; rate_percent: number }[] = [];
      for (const s of data.staff) {
        for (const l of data.lines) {
          const raw = toEnDigits((values[`${s.id}:${l.id}`] ?? "0").trim()).replace(/[,٬\s]/g, "");
          const num = Number(raw || "0");
          if (Number.isNaN(num) || !Number.isFinite(num) || num < 0) {
            throw new Error(`ضریب پورسانت برای «${s.name} / ${l.name}» باید عددی نامنفی و معتبر باشد.`);
          }
          payload.push({ staff_id: s.id, line_id: l.id, rate_percent: num });
        }
      }
      await storeMapService.saveCommissionRates(payload);
      setMsg({ text: "جدول ضرایب پورسانت ذخیره شد.", bad: false });
      await load();
    } catch (err) {
      setMsg({ text: (err as Error).message || "خطا در ذخیره ضرایب", bad: true });
    } finally {
      setSaving(false);
    }
  };

  if (!data || !data.staff.length || !data.lines.length) {
    return null;
  }

  return (
    <section className={`${CARD} lg:col-span-2`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 text-[15px] font-bold text-ink">ضریب پورسانت (کارمند × دسته‌بندی رگال / محصول)</h2>
          <p className="m-0 mt-0.5 text-[12px] text-muted">
            مبلغ پورسانت به ازای هر عدد فروش در هر دسته (مثلاً ۱٬۲۰۰ تومان؛ برای ۱۰۰ عدد فروش: ۱۰۰ × ۱٬۲۰۰ = ۱۲۰٬۰۰۰ تومان)
          </p>
        </div>
        <button type="button" onClick={() => void save()} disabled={saving} className={BTN}>
          {saving ? "در حال ذخیره..." : "ذخیره ضرایب"}
        </button>
      </div>

      {msg ? (
        <div
          className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
            msg.bad ? "border-rose/40 bg-rose/10 text-rose" : "border-sage/40 bg-sage/10 text-sage"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-start text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="px-3 py-2 font-semibold">کارمند</th>
              {data.lines.map((l) => (
                <th key={l.id} className="px-3 py-2 text-center font-semibold">
                  {l.name}
                  {l.category_ids?.length ? (
                    <span className="ms-1 rounded bg-elevated px-1.5 py-px text-[10px] font-normal text-accent">محصول</span>
                  ) : null}{" "}
                  <span className="text-[11px] font-normal text-faint">(تومان / عدد)</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.id} className="border-b border-line/60">
                <td className="px-3 py-2 font-semibold text-ink">{s.name}</td>
                {data.lines.map((l) => {
                  const key = `${s.id}:${l.id}`;
                  return (
                    <td key={l.id} className="px-2 py-1.5 text-center">
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        aria-label={`${s.name} - ${l.name}`}
                        value={values[key] ?? "0"}
                        onChange={(e) => setValues((cur) => ({ ...cur, [key]: e.target.value }))}
                        placeholder={toFaDigits("0")}
                        className="min-h-[34px] w-24 rounded-lg border border-line bg-elevated px-2 text-center text-[12.5px] text-ink outline-none focus:border-accent"
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
