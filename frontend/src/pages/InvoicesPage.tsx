/** «فروش ← فاکتورها»: branch receipts and online orders in one list. Only one page (20 rows) is loaded at a time;
 * the rest sits behind the filters and the pager, so opening the page never aggregates over the whole history. */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { JalaliRangeField } from "../components/JalaliDatePicker";
import { SalesSubNav } from "../features/sales/SalesSubNav";
import type { InvoiceRow, InvoicesResponse } from "../features/sales/types";
import { formatJalaliDateTime, toFaDigits } from "../lib/dates";
import { formatToman, shiftTehranIsoDate, tehranTodayIso } from "../lib/format";
import { salesService } from "../services/sales";

const CARD = "rounded-[18px] border border-line bg-surface";

const DATE_PRESETS = [
  { key: "today", label: "امروز" },
  { key: "yesterday", label: "دیروز" },
  { key: "7", label: "۷ روز اخیر" },
  { key: "30", label: "۳۰ روز اخیر" },
];

const TYPES: { key: string; label: string }[] = [
  { key: "", label: "همه" },
  { key: "sell", label: "فروش" },
  { key: "refund", label: "مرجوعی" },
  { key: "both", label: "تعویض" },
];

const TONE: Record<InvoiceRow["state_tone"], string> = {
  ok: "text-emerald-600",
  warn: "text-amber-600",
  danger: "text-danger",
  muted: "text-muted",
};

const fieldClass =
  "min-h-[36px] rounded-[10px] border border-line bg-canvas px-2.5 text-[13px] text-ink outline-none focus:border-accent disabled:opacity-50";

export function InvoicesPage() {
  const [params, setParams] = useSearchParams();
  const today = tehranTodayIso();
  const branch = params.get("branch") || "";
  const from = params.get("from") || shiftTehranIsoDate(today, -6);
  const to = params.get("to") || today;
  const cashier = params.get("cashier") || "";
  const type = params.get("type") || "";
  const q = params.get("q") || "";
  const page = Math.max(1, Number(params.get("page") || 1) || 1);
  const onlineOnly = branch === "ONLINE";

  const [data, setData] = useState<InvoicesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(q);

  const updateParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => (value == null || value === "" ? next.delete(key) : next.set(key, value)));
    setParams(next);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    salesService
      .invoices({ branch, from, to, cashier, type, page, per_page: 20, q })
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError((err as Error).message || "خطا در دریافت فاکتورها"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [branch, from, to, cashier, type, page, q]);

  const branches = data?.branches ?? [];
  const cashiers = data?.cashiers ?? [];
  const cashierName = useMemo(
    () => cashiers.find((item) => String(item.id) === cashier)?.name ?? "",
    [cashiers, cashier],
  );
  const branchLabel = branches.find((item) => item.key === branch)?.label ?? "همه شعبات";
  const rangeText = from === to ? formatJalaliDateTime(from) : `${formatJalaliDateTime(from)} تا ${formatJalaliDateTime(to)}`;

  const party = (row: InvoiceRow) => (row.channel === "online" ? row.party || "خریدار آنلاین" : row.cashier_name || "صندوقدار نامشخص");
  const lineLabel = (row: InvoiceRow) => branches.find((item) => item.key === row.line)?.label ?? row.line;

  return (
    <div className="flex flex-col gap-3.5">
      <SalesSubNav />

      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h1 className="m-0 text-2xl font-extrabold text-ink">فاکتورها</h1>
          <p className="m-0 mt-1 text-[12.5px] text-muted">
            فاکتورهای حضوری همهٔ شعبات و سفارش‌های آنلاین؛ هر بار فقط یک صفحه خوانده می‌شود.
          </p>
        </div>
        {data ? (
          <div className="text-[12px] text-muted">
            {toFaDigits(data.total)} فاکتور · صفحه {toFaDigits(data.page)} از {toFaDigits(data.pages)}
          </div>
        ) : null}
      </div>

      <section aria-label="فیلترهای فاکتور" className={`${CARD} flex flex-wrap items-center gap-2 px-3 py-2.5`}>
        <select
          aria-label="شعبه"
          className={fieldClass}
          value={branch}
          onChange={(e) => updateParams({ branch: e.target.value, cashier: null, page: null })}
        >
          <option value="">همه شعبات</option>
          {branches
            .filter((item) => item.key !== "all")
            .map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
        </select>

        <JalaliRangeField
          compact
          label="بازه"
          from={from}
          to={to}
          displayValue={rangeText}
          customPresets={DATE_PRESETS}
          onChange={({ from: a, to: b }) => updateParams({ from: a, to: b, page: null })}
        />

        <select
          aria-label="صندوقدار"
          className={fieldClass}
          value={cashier}
          disabled={onlineOnly}
          onChange={(e) => updateParams({ cashier: e.target.value, page: null })}
        >
          <option value="">همه صندوقدارها</option>
          {cashiers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name || `صندوقدار ${item.id}`} ({toFaDigits(item.invoices)})
            </option>
          ))}
        </select>

        <select
          aria-label="نوع فاکتور"
          className={fieldClass}
          value={type}
          disabled={onlineOnly}
          onChange={(e) => updateParams({ type: e.target.value, page: null })}
        >
          {TYPES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>

        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            updateParams({ q: search.trim(), page: null });
          }}
        >
          <input
            aria-label="جستجوی فاکتور"
            className={fieldClass}
            placeholder="شماره فاکتور، کد پیگیری یا نام خریدار"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" className="min-h-[36px] rounded-[10px] border border-line bg-canvas px-3 text-[13px] text-ink">
            جستجو
          </button>
          {q ? (
            <button
              type="button"
              className="min-h-[36px] rounded-[10px] px-2 text-[12.5px] text-muted"
              onClick={() => {
                setSearch("");
                updateParams({ q: null, page: null });
              }}
            >
              ✕
            </button>
          ) : null}
        </form>

        <span className="text-[12px] text-muted">
          {branchLabel} {cashierName ? `· ${cashierName}` : ""}
        </span>
      </section>

      <section className={CARD}>
        {error ? <div className="p-4 text-[13px] text-danger">{error}</div> : null}
        {!error && loading && !data ? <div className="p-4 text-[13px] text-muted">در حال دریافت فاکتورها…</div> : null}

        {data && !data.results.length && !loading ? (
          <div className="p-6 text-center text-[13px] text-muted">در این بازه فاکتوری نیست.</div>
        ) : null}

        {data?.results.length ? (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="text-muted">
                    <th className="px-3 py-2 text-right font-semibold">زمان</th>
                    <th className="px-3 py-2 text-right font-semibold">شعبه</th>
                    <th className="px-3 py-2 text-right font-semibold">صندوقدار / خریدار</th>
                    <th className="px-3 py-2 text-right font-semibold">نوع</th>
                    <th className="px-3 py-2 text-right font-semibold">کالا</th>
                    <th className="px-3 py-2 text-right font-semibold">مبلغ</th>
                    <th className="px-3 py-2 text-right font-semibold">وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((row) => (
                    <tr key={row.key} className="border-t border-line">
                      <td className="px-3 py-2 text-ink">{formatJalaliDateTime(row.created_at)}</td>
                      <td className="px-3 py-2 text-muted">{lineLabel(row)}</td>
                      <td className="px-3 py-2 text-ink">{party(row)}</td>
                      <td className="px-3 py-2 text-muted">{row.kind}</td>
                      <td className="px-3 py-2 text-muted">{toFaDigits(row.items)}</td>
                      <td className="px-3 py-2 text-ink">
                        {formatToman(row.amount)}
                        <span className="ms-1.5 text-[11px] text-muted">{row.amount_note}</span>
                      </td>
                      <td className={`px-3 py-2 ${TONE[row.state_tone]}`}>{row.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="m-0 list-none divide-y divide-line p-0 md:hidden">
              {data.results.map((row) => (
                <li key={row.key} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-ink">{party(row)}</div>
                    <div className="text-[12px] text-muted">
                      {formatJalaliDateTime(row.created_at)} · {lineLabel(row)} · {row.kind} · {toFaDigits(row.items)} کالا
                    </div>
                  </div>
                  <div className="shrink-0 text-left">
                    <div className="text-[13px] text-ink">{formatToman(row.amount)}</div>
                    <div className={`text-[11.5px] ${TONE[row.state_tone]}`}>{row.state}</div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {data && data.pages > 1 ? (
          <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2.5">
            <button
              type="button"
              className="min-h-[34px] rounded-[10px] border border-line px-3 text-[12.5px] text-ink disabled:opacity-40"
              disabled={data.page <= 1 || loading}
              onClick={() => updateParams({ page: String(data.page - 1) })}
            >
              صفحه قبل
            </button>
            <span className="text-[12px] text-muted">
              {toFaDigits(data.page)} / {toFaDigits(data.pages)}
            </span>
            <button
              type="button"
              className="min-h-[34px] rounded-[10px] border border-line px-3 text-[12.5px] text-ink disabled:opacity-40"
              disabled={data.page >= data.pages || loading}
              onClick={() => updateParams({ page: String(data.page + 1) })}
            >
              صفحه بعد
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
