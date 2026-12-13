import { useCallback, useEffect, useMemo, useState } from "react";
import { toEnDigits, toFaDigits } from "../../lib/dates";
import { LINES } from "../products/display";
import { storeMapService } from "../../services/storeMap";
import type { CommissionRatesResponse } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";
const BTN =
  "min-h-[36px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[12.5px] font-bold text-on-accent disabled:opacity-45";

const GRADE_OPTIONS = [
  { value: "", label: "—", defaultTarget: 0 },
  { value: "A", label: "A (۳–۴ م)", defaultTarget: 3_500_000 },
  { value: "B", label: "B (۲–۳ م)", defaultTarget: 2_500_000 },
  { value: "C", label: "C (۱–۲ م)", defaultTarget: 1_500_000 },
  { value: "D", label: "D (۰.۵–۱ م)", defaultTarget: 750_000 },
];
const GRADE_DEFAULT_TARGETS = new Set(GRADE_OPTIONS.map((g) => g.defaultTarget));

function parseRate(raw: string, label: string): number {
  const clean = toEnDigits((raw ?? "0").trim()).replace(/[,٬\s]/g, "");
  const num = Number(clean || "0");
  if (Number.isNaN(num) || !Number.isFinite(num) || num < 0) {
    throw new Error(`ضریب پورسانت برای «${label}» باید عددی نامنفی و معتبر باشد.`);
  }
  return num;
}

export function RatesMatrixCard({ refreshKey }: { refreshKey?: unknown }) {
  const [data, setData] = useState<CommissionRatesResponse | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [cashierValues, setCashierValues] = useState<Record<number, string>>({});
  const [grades, setGrades] = useState<Record<number, string>>({});
  const [targets, setTargets] = useState<Record<number, string>>({});
  const [branchFilter, setBranchFilter] = useState("");
  const [dirty, setDirty] = useState(false);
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
      const nextCashier: Record<number, string> = {};
      const nextGrades: Record<number, string> = {};
      const nextTargets: Record<number, string> = {};
      for (const s of res.staff) {
        if (s.cashier_rate !== undefined) {
          nextCashier[s.id] = String(s.cashier_rate);
        }
        nextGrades[s.id] = s.grade ?? "";
        nextTargets[s.id] = String(s.monthly_target_commission ?? 0);
      }
      setValues(next);
      setCashierValues(nextCashier);
      setGrades(nextGrades);
      setTargets(nextTargets);
      setDirty(false);
    } catch (err) {
      setMsg({ text: (err as Error).message, bad: true });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const branches = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    for (const s of data.staff) {
      if (s.branch) seen.add(s.branch);
    }
    return Array.from(seen);
  }, [data]);

  const visibleStaff = useMemo(() => {
    if (!data) return [];
    if (!branchFilter) return data.staff;
    return data.staff.filter((s) => s.branch === branchFilter || !s.branch);
  }, [data, branchFilter]);

  const hasCashierColumn = Boolean(
    data?.staff.some((s) => s.cashier_rate !== undefined || s.cashier_ids !== undefined),
  );
  const hasTargetColumns = Boolean(
    data?.staff.some((s) => s.grade !== undefined || s.monthly_target_commission !== undefined),
  );

  const handleGradeChange = (staffId: number, nextGrade: string) => {
    setGrades((cur) => ({ ...cur, [staffId]: nextGrade }));
    const opt = GRADE_OPTIONS.find((g) => g.value === nextGrade);
    if (opt) {
      setTargets((cur) => {
        const currentNum = Number(toEnDigits((cur[staffId] ?? "0").trim()).replace(/[,٬\s]/g, "") || "0");
        if (currentNum === 0 || GRADE_DEFAULT_TARGETS.has(currentNum)) {
          return { ...cur, [staffId]: String(opt.defaultTarget) };
        }
        return cur;
      });
    }
    setDirty(true);
  };

  const save = async () => {
    if (!data) return;
    setSaving(true);
    setMsg(null);
    try {
      const payload: { staff_id: number; line_id: number; rate_percent: number }[] = [];
      for (const s of data.staff) {
        for (const l of data.lines) {
          const num = parseRate(values[`${s.id}:${l.id}`] ?? "0", `${s.name} / ${l.name}`);
          payload.push({ staff_id: s.id, line_id: l.id, rate_percent: num });
        }
      }

      const cashierPayload = hasCashierColumn
        ? data.staff.map((s) => ({
            staff_id: s.id,
            rate: parseRate(cashierValues[s.id] ?? "0", `${s.name} / صندوق`),
          }))
        : undefined;

      const targetsPayload = hasTargetColumns
        ? data.staff.map((s) => ({
            staff_id: s.id,
            grade: grades[s.id] ?? "",
            monthly_target_commission: Math.round(parseRate(targets[s.id] ?? "0", `${s.name} / تارگت`)),
          }))
        : undefined;

      if (targetsPayload !== undefined) {
        await storeMapService.saveCommissionRates(payload, cashierPayload, targetsPayload);
      } else if (cashierPayload !== undefined) {
        await storeMapService.saveCommissionRates(payload, cashierPayload);
      } else {
        await storeMapService.saveCommissionRates(payload);
      }

      setMsg({ text: "جدول ضرایب پورسانت ذخیره شد.", bad: false });
      await load();
    } catch (err) {
      setMsg({ text: (err as Error).message || "خطا در ذخیره ضرایب", bad: true });
    } finally {
      setSaving(false);
    }
  };

  if (!data || !data.staff.length || (!data.lines.length && !hasCashierColumn)) {
    return null;
  }

  return (
    <section className={`${CARD} lg:col-span-2`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[15px] font-bold text-ink">ضریب پورسانت (کارمند × دسته‌بندی و صندوق)</h2>
          <p className="m-0 mt-0.5 text-[12px] text-muted">
            مبلغ پورسانت به ازای هر عدد فروش در دسته‌ها و هر فاکتور برای صندوقداران (تومان). گرید و تارگت ماهانه برای
            پیگیری پیشرفت در گزارش پورسانت استفاده می‌شود.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 1 ? (
            <select
              aria-label="فیلتر شعبه در جدول ضرایب"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="min-h-[34px] rounded-[10px] border border-line bg-elevated px-2.5 text-[12px] text-ink outline-none focus:border-accent"
            >
              <option value="">همه شعب</option>
              {branches.map((key) => (
                <option key={key} value={key}>
                  {LINES.find((l) => l.key === key)?.label ?? key}
                </option>
              ))}
            </select>
          ) : null}

          {dirty ? (
            <span className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              تغییرات ذخیره‌نشده
            </span>
          ) : null}

          <button type="button" onClick={() => void save()} disabled={saving} className={BTN}>
            {saving ? "در حال ذخیره..." : "ذخیره ضرایب"}
          </button>
        </div>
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

      <div className="overflow-x-auto rounded-[12px] border border-line/70">
        <table className="w-full border-collapse text-start text-[12.5px]">
          <thead>
            <tr className="border-b border-line bg-elevated/60 text-muted">
              <th className="sticky right-0 z-10 bg-elevated px-3 py-2.5 font-semibold">کارمند</th>
              <th className="min-w-[115px] px-2.5 py-2.5 text-center font-semibold">گرید</th>
              <th className="min-w-[135px] px-2.5 py-2.5 text-center font-semibold">
                <div className="flex flex-col items-center gap-0.5">
                  <span className="text-ink">تارگت ماهانه</span>
                  <span className="text-[10.5px] font-normal text-faint">(تومان)</span>
                </div>
              </th>
              {data.lines.map((l) => (
                <th key={l.id} className="min-w-[120px] px-3 py-2.5 text-center font-semibold">
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="flex items-center gap-1 text-ink">
                      {l.name}
                      {l.category_ids?.length ? (
                        <span className="rounded bg-accent/15 px-1.5 py-px text-[10px] font-medium text-accent">
                          محصول
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[10.5px] font-normal text-faint">(تومان / عدد)</span>
                  </div>
                </th>
              ))}
              {hasCashierColumn ? (
                <th className="min-w-[130px] border-s border-line/70 bg-sage/[0.06] px-3 py-2.5 text-center font-semibold">
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="flex items-center gap-1 text-sage">
                      صندوق
                      <span className="rounded bg-sage/15 px-1.5 py-px text-[10px] font-medium text-sage">
                        صندوقدار
                      </span>
                    </span>
                    <span className="text-[10.5px] font-normal text-faint">(تومان / فاکتور)</span>
                  </div>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {visibleStaff.map((s) => {
              const assignedLines = new Set(s.line_ids ?? []);
              const isCashier = Boolean(s.cashier_ids?.length);
              const branchName = s.branch ? (LINES.find((l) => l.key === s.branch)?.label ?? s.branch) : "همه شعب";
              return (
                <tr key={s.id} className="border-b border-line/60 last:border-b-0 hover:bg-hover/30">
                  <td className="sticky right-0 z-10 bg-surface px-3 py-2">
                    <div className="font-semibold text-ink">{s.name}</div>
                    <div className="text-[10.5px] text-faint">{branchName}</div>
                  </td>

                  <td className="px-2 py-2 text-center">
                    <select
                      aria-label={`${s.name} - گرید`}
                      value={grades[s.id] ?? ""}
                      onChange={(e) => handleGradeChange(s.id, e.target.value)}
                      className="min-h-[34px] w-24 rounded-lg border border-line/70 bg-elevated/60 px-2 text-center text-[12px] font-semibold text-ink outline-none focus:border-accent"
                    >
                      {GRADE_OPTIONS.map((g) => (
                        <option key={g.value || "none"} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="px-2 py-2 text-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      aria-label={`${s.name} - تارگت`}
                      value={targets[s.id] ?? "0"}
                      onChange={(e) => {
                        setTargets((cur) => ({ ...cur, [s.id]: e.target.value }));
                        setDirty(true);
                      }}
                      placeholder={toFaDigits("0")}
                      className="min-h-[34px] w-28 rounded-lg border border-line/70 bg-elevated/40 px-2 text-center text-[12.5px] text-ink outline-none focus:border-accent"
                    />
                  </td>

                  {data.lines.map((l) => {
                    const key = `${s.id}:${l.id}`;
                    const assigned = assignedLines.has(l.id);
                    return (
                      <td key={l.id} className="px-2 py-2 text-center">
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          aria-label={`${s.name} - ${l.name}`}
                          value={values[key] ?? "0"}
                          onChange={(e) => {
                            setValues((cur) => ({ ...cur, [key]: e.target.value }));
                            setDirty(true);
                          }}
                          placeholder={toFaDigits("0")}
                          className={`min-h-[34px] w-24 rounded-lg border px-2 text-center text-[12.5px] outline-none transition-colors focus:border-accent ${
                            assigned
                              ? "border-accent/45 bg-accent/[0.05] font-semibold text-ink"
                              : "border-line/70 bg-elevated/40 text-muted"
                          }`}
                        />
                      </td>
                    );
                  })}

                  {hasCashierColumn ? (
                    <td className="border-s border-line/70 bg-sage/[0.03] px-2 py-2 text-center">
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        aria-label={`${s.name} - صندوق`}
                        value={cashierValues[s.id] ?? "0"}
                        onChange={(e) => {
                          setCashierValues((cur) => ({ ...cur, [s.id]: e.target.value }));
                          setDirty(true);
                        }}
                        placeholder={toFaDigits("0")}
                        className={`min-h-[34px] w-24 rounded-lg border px-2 text-center text-[12.5px] outline-none transition-colors focus:border-sage ${
                          isCashier
                            ? "border-sage/50 bg-sage/[0.08] font-semibold text-ink"
                            : "border-line/70 bg-elevated/40 text-muted"
                        }`}
                      />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
