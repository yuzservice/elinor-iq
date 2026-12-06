/** Rack sales and upcoming tables inside the live map card. Its toolbar-level controls (sales range, collapse) live in the map toolbar. */
import { useEffect, useMemo, useState } from "react";
import { toFaDigits } from "../../lib/dates";
import { formatCompactToman } from "../../lib/format";
import { storeMapService } from "../../services/storeMap";
import { slotProducts } from "./geometry";
import type { MapProduct, Rack } from "./types";

type Props = {
  branch: string;
  racks: Rack[];
  upcoming: MapProduct[];
  upcomingError: string;
  selected: MapProduct | null;
  onChoose: (product: MapProduct | null) => void;
  onAdd: (product: MapProduct) => Promise<void>;
  onRemove: (product: MapProduct) => Promise<void>;
  onLocate: (rackKeys: string[]) => void;
  range: { from: string; to: string };
  rangeError: string;
  filter: string;
};

const CELL = "px-2 py-1 align-middle";
const HEAD = "px-2 py-1.5 text-start text-[10.5px] font-medium text-muted";

export function LayoutPlanningPanel({ branch, racks, upcoming, upcomingError, selected, onChoose, onAdd, onRemove, onLocate, range, rangeError, filter }: Props) {
  const [sales, setSales] = useState<{ complete: boolean; units: Record<number, number>; revenue: Record<number, number> } | null>(null);
  const [salesError, setSalesError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<MapProduct[] | null>(null);
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);

  const products = useMemo(() => {
    const index = new Map<number, { product: MapProduct; rackKeys: Set<string> }>();
    for (const rack of racks) {
      for (const slot of rack.slots) {
        for (const product of slotProducts(slot)) {
          const existing = index.get(product.id);
          if (existing) existing.rackKeys.add(rack.key);
          else index.set(product.id, { product, rackKeys: new Set([rack.key]) });
        }
      }
    }
    return [...index.values()];
  }, [racks]);

  useEffect(() => {
    let active = true;
    setSales(null);
    setSalesError("");
    storeMapService.layoutProductSales(branch, range.from ? range : undefined)
      .then((report) => { if (active) setSales(report); })
      .catch((error: Error) => { if (active) setSalesError(error.message); });
    return () => { active = false; };
  }, [branch, range, products]);

  useEffect(() => {
    if (!searchOpen || !query.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      storeMapService.products(query.trim(), 1)
        .then((page) => { if (active) setMatches(page.results); })
        .catch((error: Error) => { if (active) setAddError(error.message); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [query, searchOpen]);

  const add = async (product: MapProduct) => {
    setAdding(true);
    setAddError("");
    try {
      await onAdd(product);
      setSearchOpen(false);
      setQuery("");
      setMatches(null);
    } catch (error) {
      setAddError((error as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const remove = async (product: MapProduct) => {
    if (!window.confirm(`«${toFaDigits(product.title)}» از فهرست به‌زودیِ این فروشگاه حذف شود؟`)) return;
    setRemovingId(product.id);
    setAddError("");
    try {
      await onRemove(product);
    } catch (error) {
      setAddError((error as Error).message);
    } finally {
      setRemovingId(null);
    }
  };

  const allRows = useMemo(() => (sales ? products.map((row) => ({
    ...row,
    units: sales.units[row.product.id] ?? (sales.complete ? 0 : null),
    revenue: sales.revenue?.[row.product.id] ?? (sales.complete ? 0 : null),
  })).sort((a, b) => a.units === null || b.units === null
    ? Number(a.units === null) - Number(b.units === null)
    : b.units - a.units) : []), [products, sales]);

  const needle = filter.trim().toLowerCase();
  const rows = needle
    ? allRows.filter(({ product }) => product.title.toLowerCase().includes(needle) || String(product.short_code).includes(needle))
    : allRows;
  const upcomingRows = needle
    ? upcoming.filter((product) => product.title.toLowerCase().includes(needle) || String(product.short_code).includes(needle))
    : upcoming;

  return (
    <div className="grid gap-2 rounded-xl border border-line bg-elevated/50 p-2.5 lg:grid-cols-2">
      <section aria-label="گزارش فروش کالاهای رگال‌شده" className="grid min-w-0 content-start gap-1.5">
        <div className="flex min-h-7 items-center">
          <h3 className="m-0 text-xs font-semibold text-ink">فروش کالاهای رگال‌شده</h3>
        </div>
        {rangeError ? <p role="alert" className="m-0 text-xs text-rose">{rangeError}</p> : null}
        {salesError ? <p role="alert" className="m-0 text-xs text-rose">{salesError}</p>
          : !sales ? <p role="status" className="m-0 text-xs text-muted">در حال دریافت فروش…</p>
          : !products.length ? <p className="m-0 text-xs text-muted">هنوز کالایی روی نقشه ثبت نشده است.</p>
          : (
          <div className="max-h-[20rem] overflow-auto rounded-lg border border-line bg-surface">
            <table className="w-full border-collapse text-right text-xs">
              <thead className="sticky top-0 z-10 bg-elevated">
                <tr>
                  <th className={HEAD}>کالا</th>
                  <th className={HEAD}>واحد</th>
                  <th className={HEAD}>مبلغ فروش</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ product, rackKeys, units, revenue }) => (
                  <tr key={product.id} className="border-t border-line/70 hover:bg-elevated/70">
                    <td className={CELL}>
                      <button type="button" title={toFaDigits(product.title)}
                        aria-label={`نمایش ${product.title} روی نقشه، ${units === null ? "فروش نامشخص" : toFaDigits(units) + " واحد فروش"}`}
                        onClick={() => onLocate([...rackKeys])}
                        className="flex min-h-7 w-full min-w-0 cursor-pointer items-baseline gap-1.5 rounded px-0.5 text-start hover:text-accent focus-visible:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2">
                        <span className="min-w-0 flex-1 truncate font-semibold text-ink">{toFaDigits(product.title)}</span>
                        <span className="shrink-0 text-[10.5px] tabular-nums text-muted">{toFaDigits(product.short_code)}</span>
                      </button>
                    </td>
                    <td className={`${CELL} whitespace-nowrap font-semibold tabular-nums text-ink`}>
                      {units === null ? "—" : toFaDigits(units)}
                    </td>
                    <td className={`${CELL} whitespace-nowrap tabular-nums text-ink`}>
                      {revenue === null ? "—" : formatCompactToman(revenue)}
                    </td>
                  </tr>
                ))}
                {!rows.length ? <tr><td colSpan={3} className="px-2 py-3 text-center text-muted">کالایی با این جستجو پیدا نشد.</td></tr> : null}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="کالاهای به‌زودی" className="grid min-w-0 content-start gap-1.5">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-1.5">
          <h3 className="m-0 text-xs font-semibold text-ink">کالاهای به‌زودی</h3>
          <button type="button" className="min-h-7 cursor-pointer rounded-lg border border-line bg-surface px-2 text-[11.5px] text-ink"
            aria-expanded={searchOpen}
            onClick={() => { setSearchOpen(!searchOpen); setAddError(""); }}>+ افزودن کالا</button>
        </div>
        {searchOpen ? (
          <div className="grid gap-1">
            <input autoFocus type="search" aria-label="جستجوی کالا" placeholder="نام یا کد کالا"
              className="min-h-7 rounded-lg border border-line bg-surface px-2 text-xs text-ink"
              value={query} onChange={(event) => { setQuery(event.target.value); setMatches(null); setAddError(""); }} />
            {query.trim() && matches ? <div className="flex max-h-24 flex-wrap gap-1 overflow-auto">
              {matches.map((product) => <button key={product.id} type="button"
                className="min-h-7 cursor-pointer rounded-lg border border-line bg-surface px-2 text-[11.5px] text-ink"
                disabled={adding || removingId !== null || upcoming.some((item) => item.id === product.id)}
                onClick={() => void add(product)}>{toFaDigits(product.title)} · {toFaDigits(product.short_code)}</button>)}
              {!matches.length ? <span className="text-xs text-muted">کالایی پیدا نشد.</span> : null}
            </div> : null}
          </div>
        ) : null}
        {upcomingError ? <p role="alert" className="m-0 text-xs text-rose">{upcomingError}</p> : null}
        {addError ? <p role="alert" className="m-0 text-xs text-rose">{addError}</p> : null}
        <div className="max-h-[20rem] overflow-auto rounded-lg border border-line bg-surface">
          <table className="w-full border-collapse text-right text-xs">
            <thead className="sticky top-0 z-10 bg-elevated">
              <tr>
                <th className={HEAD}>کالا</th>
                <th className={`${HEAD} text-center`}>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {upcomingRows.map((product) => (
                <tr key={product.id} className="border-t border-line/70 hover:bg-elevated/70">
                  <td className={CELL}>
                    <span className="block min-w-0 truncate font-semibold text-ink" title={product.title}>{toFaDigits(product.title)}</span>
                    <span className="text-[10.5px] tabular-nums text-muted">{toFaDigits(product.short_code)}</span>
                  </td>
                  <td className={`${CELL} whitespace-nowrap`}>
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" className="min-h-7 cursor-pointer rounded-lg border border-line bg-elevated px-2 text-[11.5px] text-ink aria-pressed:border-accent aria-pressed:text-accent"
                        disabled={removingId === product.id} aria-pressed={selected?.id === product.id}
                        onClick={() => onChoose(selected?.id === product.id ? null : product)}>رگال کردن</button>
                      <button type="button" className="min-h-7 cursor-pointer rounded-lg border border-line bg-elevated px-2 text-[11.5px] text-rose" aria-label={`حذف ${toFaDigits(product.title)} از به‌زودی`}
                        disabled={adding || removingId !== null} onClick={() => void remove(product)}>
                        {removingId === product.id ? "…" : "حذف"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!upcomingRows.length ? (
                <tr><td colSpan={2} className="px-2 py-3 text-center text-muted">
                  {needle ? "کالایی با این جستجو پیدا نشد." : "فهرست به‌زودی خالی است."}
                </td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {selected ? <div className="flex flex-wrap items-center gap-2 border-t border-line/70 pt-2 text-xs text-accent lg:col-span-2">
        <span>{toFaDigits(selected.title)} · جایگاه مقصد را روی نقشه انتخاب کنید.</span>
        <button type="button" className="min-h-7 cursor-pointer rounded-lg border border-line bg-surface px-2 text-xs text-ink"
          onClick={() => onChoose(null)}>لغو انتخاب</button>
      </div> : null}
    </div>
  );
}
