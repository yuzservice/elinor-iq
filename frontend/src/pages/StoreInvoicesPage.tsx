/** «فروشگاه ← فاکتورها»: a light page of branch POS invoices. Only one page (20 rows) is loaded at a time; the rest
 * sits behind the filters and the pager, so opening the page never aggregates over the whole history. */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { JalaliRangeField } from "../components/JalaliDatePicker";
import { LINES } from "../features/products/display";
import { StoreSubNav } from "../features/store/StoreSubNav";
import type { InvoicesResponse } from "../features/store/types";
import { formatJalaliDateTime, toFaDigits } from "../lib/dates";
import { formatToman, shiftTehranIsoDate, tehranTodayIso } from "../lib/format";
import { visibleStoreLines } from "../lib/salesLines";
import { storeMapService } from "../services/storeMap";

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
  { key: "both", label: "فروش و مرجوعی" },
];

const TYPE_LABELS: Record<string, string> = { sell: "فروش", refund: "مرجوعی", both: "فروش و مرجوعی" };

function statusOf(row: InvoicesResponse["results"][number]) {
  if (row.is_cancelled) return { text: "لغوشده", tone: "text-danger" };
  if (row.confirmed === "confirmed") return { text: "تأییدشده", tone: "text-muted" };
  if (row.confirmed === "rejected") return { text: "ردشده", tone: "text-danger" };
  return { text: "بررسی‌نشده", tone: "text-muted" };
}

const fieldClass =
  "min-h-[36px] rounded-[10px] border border-line bg-canvas px-2.5 text-[13px] text-ink outline-none focus:border-accent";

export function StoreInvoicesPage() {
  const [params, setParams] = useSearchParams();
  const storeLines = visibleStoreLines();
  const defaultBranch = storeLines[0] ?? "SARI";
  const branchParam = params.get("branch") || "";
  const branch = (storeLines as string[]).includes(branchParam) ? branchParam : defaultBranch;
  const today = tehranTodayIso();
  const from = params.get("from") || shiftTehranIsoDate(today, -6);
  const to = params.get("to") || today;
  const cashier = params.get("cashier") || "";
  const type = params.get("type") || "";
  const q = params.get("q") || "";
  const page = Math.max(1, Number(params.get("page") || 1) || 1);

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
    storeMapService
      .invoices({ branch, from, to, cashier, type, page, per_page: 20, q })
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError((err as Error).message || "خطا در دریافت فاکتورها"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [branch, from, to, cashier, type, page, q]);

  const cashiers = data?.cashiers ?? [];
  const cashierName = useMemo(
    () => cashiers.find((item) => String(item.id) === cashier)?.name ?? "",
    [cashiers, cashier],
  );
  const branchLabel = LINES.find((line) => line.key === branch)?.label ?? branch;
  const rangeText = from === to ? formatJalaliDateTime(from) : `${formatJalaliDateTime(from)} تا ${formatJalaliDateTime(to)}`;

  return (
    <div className="flex flex-col gap-3.5">
      <StoreSubNav />

      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h1 className="m-0 text-2xl font-extrabold text-ink">فاکتورهای شعبه</h1>
          <p className="m-0 mt-1 text-[12.5px] text-muted">
            هر بار فقط یک صفحه از فاکتورها خوانده می‌شود؛ برای دیدن بقیه، بازه و صندوقدار را فیلتر کنید.
          </p>
        </div>
        {data ? (
          <div className="text-[12px] text-muted">
            {toFaDigits(data.total)} فاکتور · صفحه {toFaDigits(data.page)} از {toFaDigits(data.pages)}
          </div>
        ) : null}
      </div>

      <section aria-label="فیلترهای فاکتور" className={`${CARD} flex flex-wrap items-center gap-2 px-3 py-2.5`}>
        <select aria-label="شعبه" className={fieldClass} value={branch} onChange={(e) => updateParams({ branch: e.target.value === defaultBranch ? null : e.target.value, page: null })}>
          {storeLines.map((line) => (
            <option key={line} value={line}>
              {LINES.find((item) => item.key === line)?.label ?? line}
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

        <select aria-label="صندوقدار" className={fieldClass} value={cashier} onChange={(e) => updateParams({ cashier: e.target.value, page: null })}>
          <option value="">همه صندوقدارها</option>
          {cashiers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name || `صندوقدار ${item.id}`} ({toFaDigits(item.invoices)})
            </option>
          ))}
        </select>

        <select aria-label="نوع فاکتور" className={fieldClass} value={type} onChange={(e) => updateParams({ type: e.target.value, page: null })}>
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
            placeholder="شماره فاکتور یا کد پیگیری"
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
                    <th className="px-3 py-2 text-right font-semibold">صندوقدار</th>
                    <th className="px-3 py-2 text-right font-semibold">نوع</th>
                    <th className="px-3 py-2 text-right font-semibold">کالا</th>
                    <th className="px-3 py-2 text-right font-semibold">پرداختی</th>
                    <th className="px-3 py-2 text-right font-semibold">وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((row) => {
                    const status = statusOf(row);
                    return (
                      <tr key={row.id} className="border-t border-line">
                        <td className="px-3 py-2 text-ink">{formatJalaliDateTime(row.created_at)}</td>
                        <td className="px-3 py-2 text-ink">{row.cashier_name || `صندوقدار ${row.cashier_source_id ?? "—"}`}</td>
                        <td className="px-3 py-2 text-muted">{TYPE_LABELS[row.type] ?? row.type}</td>
                        <td className="px-3 py-2 text-muted">{toFaDigits(row.items)}</td>
                        <td className="px-3 py-2 text-ink">{formatToman(row.paid)}</td>
                        <td className={`px-3 py-2 ${status.tone}`}>{status.text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="m-0 list-none divide-y divide-line p-0 md:hidden">
              {data.results.map((row) => {
                const status = statusOf(row);
                return (
                  <li key={row.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-ink">{row.cashier_name || "صندوقدار نامشخص"}</div>
                      <div className="text-[12px] text-muted">
                        {formatJalaliDateTime(row.created_at)} · {TYPE_LABELS[row.type] ?? row.type} · {toFaDigits(row.items)} کالا
                      </div>
                    </div>
                    <div className="shrink-0 text-left">
                      <div className="text-[13px] text-ink">{formatToman(row.paid)}</div>
                      <div className={`text-[11.5px] ${status.tone}`}>{status.text}</div>
                    </div>
                  </li>
                );
              })}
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
