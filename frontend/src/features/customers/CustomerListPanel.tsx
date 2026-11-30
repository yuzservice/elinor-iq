import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { JalaliDateField } from "../../components/JalaliDatePicker";
import { useApi } from "../../hooks/useApi";
import { useAuth } from "../../hooks/useAuth";
import { useTiers } from "../../hooks/useTiers";
import { formatMobile, formatNumber } from "../../lib/format";
import { ApiError } from "../../services/api";
import { callsService } from "../../services/calls";
import { customersService } from "../../services/customers";
import type { CustomerListSummary, CustomerRow } from "../../types";
import { CreateCallList } from "../calls/CreateCallList";
import { CustomerOverview } from "./CustomerOverview";
import { MultiSelect } from "./MultiSelect";
import { CategoryTreeSelect } from "../categories/CategoryTreeSelect";
import { parseIds } from "../categories/categoryTree";
import { useCategoryTree } from "../categories/useCategoryTree";
import {
  DATE_TYPES,
  DAY_OPTIONS,
  PRESETS,
  activeChips,
  ariaSort,
  clearCategory,
  dependentOptions,
  basketBar,
  buildCategories,
  categoryCount,
  channelCell,
  columnsKey,
  compareNote,
  currentPage,
  currentSort,
  datePrefixParams,
  dateRows,
  daysAgoText,
  daysSince,
  filterParams,
  hasFilters,
  listQuery,
  millionText,
  nextSort,
  readColumns,
  recencyColor,
  replaceFilters,
  splitList,
  switchDateType,
  tierColors,
  withChanges,
  writeColumns,
  type Category,
  type DatePrefix,
  type Field,
  type Option,
  type OptionalColumns,
  type SortKey,
} from "./customerListUrl";

const PER_PAGE = 20;
const PANEL_WIDTH = 600;
const DEBOUNCE_MS = 300;
const CARD = "rounded-[18px] border border-line bg-surface";
const MUTED = "text-[12.5px] text-muted";
const SOFT = "text-slate-600 dark:text-slate-300";
const LABEL = `text-[13px] font-semibold ${SOFT}`;
const INPUT = "min-h-10 rounded-[11px] border border-slate-300/70 px-3 text-[13px] text-ink outline-none focus:border-accent dark:border-white/[0.12]";
const GHOST = `min-h-[38px] cursor-pointer rounded-[10px] border border-slate-300 bg-transparent px-[13px] text-[12.5px] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.14] ${SOFT}`;
const PRIMARY = "min-h-[38px] cursor-pointer rounded-[10px] border-0 bg-accent px-3.5 text-[12.5px] font-semibold text-on-accent";

type Props = { canManage: boolean; onEditTierRules: () => void };

/** Immediate on initial mount, debounced afterwards; a newer request aborts the previous one. */
function useLiveQuery<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: boolean }>({ data: null, loading: true, error: false });
  const mountedRef = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    const immediate = !mountedRef.current;
    mountedRef.current = true;
    setState((prev) => ({ ...prev, loading: true, error: false }));
    const run = () => {
      load(controller.signal)
        .then((data) => setState({ data, loading: false, error: false }))
        .catch((error) => {
          if (error?.name !== "AbortError") setState((prev) => ({ ...prev, loading: false, error: true }));
        });
    };
    if (immediate) {
      run();
      return () => controller.abort();
    }
    const timer = window.setTimeout(run, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-[34px] cursor-pointer rounded-full border px-3 text-[12.5px] ${
        on ? "border-blue-400 bg-blue-500/20 text-ink" : "border-black/10 bg-transparent text-muted dark:border-white/[0.12]"
      }`}
    >
      {children}
    </button>
  );
}

export function CustomerListPanel({ canManage, onEditTierRules }: Props) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { tiers } = useTiers();
  const canManageCalls = Boolean(user?.can_manage_calls);

  const options = useApi(() => customersService.listOptions(), []);
  // Titles of products in the URL (chips) and of products found while searching.
  const [productLabels, setProductLabels] = useState<Record<string, string>>({});
  const productIds = params.get("products") ?? "";
  useEffect(() => {
    const missing = splitList(productIds).filter((id) => !(id in productLabels));
    if (!missing.length) return;
    customersService
      .listProducts({ ids: missing.join(",") })
      .then((data) => setProductLabels((prev) => ({ ...prev, ...Object.fromEntries(data.results.map((row) => [String(row.id), row.title])) })))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productIds]);
  const categoryTree = useCategoryTree();
  const categories = useMemo(
    () =>
      buildCategories({
        tiers: tiers.map((tier) => ({ value: tier.code, label: tier.title })),
        callResults: (options.data?.call_results ?? []).map((value) => ({ value, label: value })),
        callTags: (options.data?.call_tags ?? []).map((tag) => ({ value: String(tag.id), label: tag.title })),
        categoryTree,
        sizes: options.data?.sizes ?? [],
        provinces: (options.data?.provinces ?? []).map((row) => ({ value: String(row.id), label: row.name, count: row.count })),
        citiesById: (options.data?.cities_by_id ?? []).map((row) => ({ value: String(row.id), label: row.name, count: row.count, group: String(row.province_id) })),
        products: Object.entries(productLabels).map(([value, label]) => ({ value, label })),
        fillRates: options.data?.fill_rates,
      }),
    [tiers, options.data, productLabels, categoryTree],
  );

  const [panel, setPanel] = useState<string | null>(null);
  const [panelRight, setPanelRight] = useState(0);
  const openPanel = (key: string, anchor: HTMLElement) => {
    if (panel === key) {
      setPanel(null);
      return;
    }
    // Desktop: the panel opens under its button, kept inside the toolbar.
    const box = toolbarRef.current?.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    if (box) setPanelRight(Math.max(0, Math.min(box.right - rect.right, box.width - Math.min(PANEL_WIDTH, box.width))));
    setPanel(key);
  };
  const [selected, setSelected] = useState<number[]>([]);
  const [retry, setRetry] = useState(0);
  const [message, setMessage] = useState("");
  const [callListOpen, setCallListOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const storageKey = columnsKey(user?.id);
  const [columns, setColumns] = useState<OptionalColumns>(() => readColumns(storageKey));
  const [refreshingTiers, setRefreshingTiers] = useState(false);
  const toolbarRef = useRef<HTMLElement>(null);

  const change = (changes: Record<string, string | null>) => {
    setMessage("");
    setParams(withChanges(params, changes), { replace: true });
  };
  const applyFilters = (filters: Record<string, unknown>) => {
    setMessage("");
    setPanel(null);
    setParams(replaceFilters(params, filters), { replace: true });
  };

  const query = listQuery(params, PER_PAGE);
  const summaryQuery = useMemo(() => {
    const scoped = new URLSearchParams(query);
    ["page", "per_page", "sort", "dir"].forEach((key) => scoped.delete(key));
    return scoped.toString();
  }, [query]);
  const list = useLiveQuery(`${query}|${retry}`, (signal) => customersService.rows(query, signal));
  const summary = useLiveQuery(`${summaryQuery}|${retry}`, (signal) => customersService.listSummary(summaryQuery, signal));

  // Editing a call list: its saved filters become the URL once, then the banner saves what is on screen.
  const editListId = canManageCalls ? Number(params.get("edit_list")) || null : null;
  const editingList = useApi(() => callsService.list(editListId as number), [editListId], editListId != null);
  useEffect(() => {
    if (editingList.data) setParams(replaceFilters(params, editingList.data.filter_params), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingList.data]);
  const saveListFilters = async () => {
    if (!editListId) return;
    try {
      await callsService.updateList(editListId, { filter_params: filterParams(params) });
      navigate("/calls?section=programs", { state: { message: "تغییرات لیست ذخیره شد" } });
    } catch (error) {
      setMessage(error instanceof ApiError && error.message ? error.message : "ذخیره تغییرات انجام نشد.");
    }
  };

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setPanel(null);
    const onDown = (event: globalThis.MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(event.target as Node)) setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [panel]);

  const handleExport = async () => {
    setExporting(true);
    setMessage("");
    try {
      await customersService.exportRows(listQuery(params, PER_PAGE, selected));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "خروجی اکسل با خطا مواجه شد.");
    } finally {
      setExporting(false);
    }
  };

  const handleRefreshTiers = async () => {
    setRefreshingTiers(true);
    setMessage("");
    try {
      const started = await customersService.refreshTiers();
      setMessage(started.detail);
      const deadline = Date.now() + 10 * 60 * 1000;
      let running = true;
      while (running && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        running = (await customersService.tierRefreshStatus()).running;
      }
      setMessage(running ? "به‌روزرسانی هنوز ادامه دارد. کمی بعد لیست را دوباره باز کنید." : "سطح‌ها به‌روز شد.");
      if (!running) setRetry((value) => value + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "به‌روزرسانی سطح‌ها با خطا مواجه شد.");
    } finally {
      setRefreshingTiers(false);
    }
  };

  const toggleColumn = (key: keyof OptionalColumns, on: boolean) => {
    const next = { ...columns, [key]: on };
    setColumns(next);
    writeColumns(storageKey, next);
  };

  const chips = activeChips(categories, params);
  const total = list.data?.total ?? 0;
  const page = currentPage(params);
  const rows = list.data?.results ?? [];
  const pageMax = Math.max(0, ...rows.map((row) => row.avg_basket ?? 0));
  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="flex flex-col gap-3.5">
      {editListId != null ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-accent bg-blue-500/10 px-3.5 py-2.5 text-[13px] text-ink">
          <span className="me-auto font-semibold">در حال ویرایش لیست {editingList.data?.name ?? "..."}</span>
          <button type="button" onClick={saveListFilters} disabled={!editingList.data} className={`${PRIMARY} disabled:opacity-50`}>ذخیره تغییرات</button>
          <button type="button" onClick={() => navigate("/calls?section=programs")} className={GHOST}>انصراف</button>
        </div>
      ) : null}

      <CustomerOverview canManage={canManage} onEditTierRules={onEditTierRules} onRefreshTiers={handleRefreshTiers} refreshingTiers={refreshingTiers} />

      {/* Open: above the mobile dock, so the bottom sheet is not covered. */}
      <section ref={toolbarRef} className={`${CARD} relative ${panel ? "z-[70]" : "z-[5]"} flex flex-col gap-2.5 px-3.5 py-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative flex max-w-[320px] flex-[1_1_220px]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="absolute right-3 top-3 text-faint">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.5" y2="16.5" />
            </svg>
            <input
              className={`${INPUT} w-full bg-elevated pr-9`}
              type="search"
              aria-label="جستجوی مشتری"
              placeholder="جستجوی نام یا شماره"
              value={params.get("search") ?? ""}
              onChange={(event) => change({ search: event.target.value })}
            />
          </span>
          {categories.map((category) => (
            <CategoryButton key={category.key} label={category.label} count={categoryCount(category, params)} open={panel === category.key} onClick={(event) => openPanel(category.key, event.currentTarget)} />
          ))}
          <CategoryButton label="میان‌برها و نماها" count={0} open={panel === "views"} quiet onClick={(event) => openPanel("views", event.currentTarget)} />
        </div>

        {panel ? (
          <>
            <div aria-hidden="true" className="fixed inset-0 z-[55] bg-black/40 sm:hidden" onClick={() => setPanel(null)} />
            <div
              role="dialog"
              aria-label={panel === "views" ? "میان‌برها و نماها" : categories.find((item) => item.key === panel)?.label}
              style={{ "--panel-right": `${panelRight}px` } as CSSProperties}
              className="fixed inset-x-0 bottom-0 z-[60] flex max-h-[85vh] flex-col rounded-t-2xl border border-slate-300/70 bg-elevated shadow-2xl dark:border-white/[0.14] sm:absolute sm:bottom-auto sm:left-auto sm:right-[var(--panel-right)] sm:top-[calc(100%+6px)] sm:z-20 sm:max-h-[72vh] sm:w-[min(600px,100%)] sm:rounded-2xl"
            >
              <div className="overflow-y-auto p-4">
                {panel === "views" ? (
                  <ViewsPanel params={params} onApply={applyFilters} />
                ) : (
                  <FieldsPanel category={categories.find((item) => item.key === panel) as Category} params={params} change={change} onProductLabels={(labels) => setProductLabels((prev) => ({ ...prev, ...labels }))} />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5">
                <span className={MUTED}>{list.loading ? "در حال شمارش..." : `${formatNumber(total)} مشتری با این فیلترها`}</span>
                <span className="flex items-center gap-1.5">
                  {panel !== "views" ? (
                    <button type="button" onClick={() => change(clearCategory(categories.find((item) => item.key === panel) as Category))} className="min-h-9 cursor-pointer border-0 bg-transparent px-2 text-[12.5px] text-blue-600 dark:text-blue-300">
                      پاک کردن این دسته
                    </button>
                  ) : null}
                  <button type="button" onClick={() => setPanel(null)} className="min-h-9 cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[13px] font-semibold text-on-accent">
                    نمایش نتیجه
                  </button>
                </span>
              </div>
            </div>
          </>
        ) : null}

        {chips.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                aria-label={chip.aria}
                onClick={() => change(chip.remove)}
                className="min-h-8 cursor-pointer rounded-full border border-blue-400/40 bg-blue-500/[0.16] px-[11px] text-[12.5px] text-blue-800 dark:text-blue-100"
              >
                {chip.label} ✕
              </button>
            ))}
            <button type="button" onClick={() => applyFilters({})} className="min-h-8 cursor-pointer border-0 bg-transparent px-2 text-[12.5px] text-blue-600 dark:text-blue-300">
              پاک کردن همه
            </button>
          </div>
        ) : null}
      </section>

      <SummaryCards summary={summary.data} failed={summary.error} active={hasFilters(params)} />

      {callListOpen ? <CreateCallList selectedIds={selected} filterParams={filterParams(params)} total={total} onClose={() => setCallListOpen(false)} /> : null}

      <section className={`${CARD} flex flex-col px-2 pb-2.5 pt-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink">{selected.length ? `${formatNumber(selected.length)} مشتری انتخاب شد` : `${formatNumber(total)} مشتری`}</span>
            {selected.length ? (
              <button type="button" onClick={() => setSelected([])} className="min-h-[30px] cursor-pointer border-0 bg-transparent text-[12.5px] text-blue-600 dark:text-blue-300">لغو انتخاب</button>
            ) : null}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" aria-expanded={colsOpen} onClick={() => setColsOpen(!colsOpen)} className={GHOST}>ستون‌ها</button>
            <button type="button" disabled={exporting} onClick={handleExport} className={GHOST}>{exporting ? "در حال استخراج..." : "خروجی اکسل"}</button>
            {canManageCalls && editListId == null ? (
              <button type="button" onClick={() => setCallListOpen(true)} className={PRIMARY}>
                {selected.length ? `ساخت لیست تماس (${formatNumber(selected.length)})` : "ساخت لیست تماس"}
              </button>
            ) : null}
          </div>
        </div>
        {colsOpen ? (
          <div className="mx-2 mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-elevated px-3 py-2">
            {(
              [
                ["total", "مجموع خرید"],
                ["first", "اولین خرید"],
                ["city", "شهر"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className={`inline-flex min-h-[34px] items-center gap-[7px] text-[13px] ${SOFT}`}>
                <input type="checkbox" checked={columns[key]} onChange={(event) => toggleColumn(key, event.target.checked)} />
                {label}
              </label>
            ))}
          </div>
        ) : null}
        {message ? <p role="status" className="mx-2 mb-2.5 mt-0 rounded-[10px] bg-blue-500/[0.14] px-3 py-2 text-[13px] text-ink">{message}</p> : null}

        <CustomerTable
          rows={rows}
          loading={list.loading}
          hasData={Boolean(list.data)}
          params={params}
          columns={columns}
          pageMax={pageMax}
          selected={selected}
          onSort={(column) => setParams(nextSort(params, column), { replace: true })}
          onToggle={(id) => setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))}
          onOpen={(id) => navigate(`/customers/${id}`)}
        />

        {list.error ? (
          <p className={`${MUTED} m-0 p-[30px] text-center`} role="alert">
            لیست بارگذاری نشد.{" "}
            <button type="button" onClick={() => setRetry((value) => value + 1)} className="cursor-pointer border-0 bg-transparent text-blue-600 dark:text-blue-300">تلاش دوباره</button>
          </p>
        ) : !list.loading && !rows.length ? (
          <p className={`${MUTED} m-0 p-[30px] text-center`}>مشتری‌ای با این فیلترها پیدا نشد. یکی از فیلترها را بردارید.</p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 pb-0.5 pt-3">
          <span className={MUTED}>
            {total ? `نمایش ${formatNumber((page - 1) * PER_PAGE + 1)} تا ${formatNumber(Math.min(page * PER_PAGE, total))} از ${formatNumber(total)}` : ""}
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" className={GHOST} disabled={page <= 1} onClick={() => goToPage(setParams, params, page - 1)}>قبلی</button>
            <button type="button" className={GHOST} disabled={page >= lastPage} onClick={() => goToPage(setParams, params, page + 1)}>بعدی</button>
          </div>
        </div>
      </section>
    </div>
  );
}

function goToPage(setParams: ReturnType<typeof useSearchParams>[1], params: URLSearchParams, page: number) {
  const next = new URLSearchParams(params);
  next.set("page", String(page));
  setParams(next);
}

function CategoryButton({ label, count, open, quiet, onClick }: { label: string; count: number; open: boolean; quiet?: boolean; onClick: (event: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className={`inline-flex min-h-10 cursor-pointer items-center gap-[7px] rounded-[11px] border px-3.5 text-[13px] ${
        open ? "border-blue-400 bg-blue-500/[0.18] text-ink" : `${count ? "border-blue-400/45 text-ink" : `border-slate-300/70 dark:border-white/[0.12] ${SOFT}`} ${quiet ? "bg-transparent" : "bg-elevated"}`
      }`}
    >
      {label}
      {count ? <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent text-[11px] text-on-accent">{formatNumber(count)}</span> : null}
      <span aria-hidden="true" className="text-[10px] text-faint">▾</span>
    </button>
  );
}

function FieldsPanel({ category, params, change, onProductLabels }: {
  category: Category;
  params: URLSearchParams;
  change: (changes: Record<string, string | null>) => void;
  onProductLabels: (labels: Record<string, string>) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {category.fields.map((field) => {
        const wide = field.kind === "dates" || field.kind === "daterange" || field.kind === "range";
        const note = "note" in field && field.note ? field.note : null;
        return (
          <div key={field.key} className={`flex min-w-0 flex-col gap-1.5 ${wide ? "sm:col-span-2" : "max-w-[240px] sm:max-w-none"}`}>
            <span className="text-[12px] font-semibold text-muted" id={`filter-${field.key}`}>{field.label}</span>
            <div className={wide ? "" : "max-w-[240px]"}>
              <FieldInput field={field} params={params} change={change} onProductLabels={onProductLabels} />
            </div>
            {note && field.key === "city" ? <span id={`filter-${field.key}-note`} className="text-[11.5px] text-faint">{note}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

const CONTROL = "min-h-9 rounded-[10px] border border-slate-300/70 bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-accent dark:border-white/[0.12]";

function FieldInput({ field, params, change, onProductLabels }: {
  field: Field;
  params: URLSearchParams;
  change: (changes: Record<string, string | null>) => void;
  onProductLabels: (labels: Record<string, string>) => void;
}) {
  if (field.kind === "range") {
    const shown = (param: string) => (params.get(param) ? String(Number(params.get(param)) / field.scale) : "");
    const set = (param: string, value: string) => change({ [param]: value === "" ? null : String(Math.round(Number(value) * field.scale)) });
    return (
      <div className="flex flex-nowrap items-center gap-1.5">
        <input className={`${CONTROL} w-[96px]`} type="number" min="0" step="any" aria-label={`${field.label} از`} placeholder="از" value={shown(field.min)} onChange={(event) => set(field.min, event.target.value)} />
        <input className={`${CONTROL} w-[96px]`} type="number" min="0" step="any" aria-label={`${field.label} تا`} placeholder="تا" value={shown(field.max)} onChange={(event) => set(field.max, event.target.value)} />
        <span className={MUTED}>{field.unit}</span>
      </div>
    );
  }
  if (field.kind === "dates") return <DateRows params={params} change={change} />;
  if (field.kind === "daterange") {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {field.direction ? (
          <select
            aria-label={field.label}
            value={params.get(field.direction.param) ?? ""}
            onChange={(event) => change({ [field.direction?.param as string]: event.target.value || null })}
            className={CONTROL}
          >
            <option value="">انتخاب</option>
            {field.direction.options.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        ) : null}
        <span className={MUTED}>از</span>
        <JalaliDateField compact allowEmpty emptyLabel="از تاریخ" value={params.get(field.after) ?? ""} onChange={(iso) => change({ [field.after]: iso })} />
        <span className={MUTED}>تا</span>
        <JalaliDateField compact allowEmpty emptyLabel="تا تاریخ" value={params.get(field.before) ?? ""} onChange={(iso) => change({ [field.before]: iso })} />
      </div>
    );
  }
  if (field.kind === "products") return <ProductPicker field={field} params={params} change={change} onProductLabels={onProductLabels} />;
  if (field.kind === "tree") {
    return (
      <CategoryTreeSelect
        label={field.label}
        nodes={field.nodes}
        selected={parseIds(params.get(field.param))}
        onChange={(ids) => change({ [field.param]: ids.join(",") || null })}
      />
    );
  }
  return (
    <MultiSelect
      label={field.label}
      options={dependentOptions(field, params)}
      selected={splitList(params.get(field.param))}
      single={field.kind === "single"}
      describedBy={"note" in field && field.note && field.key === "city" ? `filter-${field.key}-note` : undefined}
      onChange={(values) => change({ [field.param]: values.join(",") || null })}
    />
  );
}

/** Debounced product search (top 20); selected titles stay listed so they can be unticked. */
function ProductPicker({ field, params, change, onProductLabels }: {
  field: Extract<Field, { kind: "products" }>;
  params: URLSearchParams;
  change: (changes: Record<string, string | null>) => void;
  onProductLabels: (labels: Record<string, string>) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Option[]>([]);
  useEffect(() => {
    if (query.trim().length < 2) {
      setFound([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      customersService
        .listProducts({ q: query.trim() }, controller.signal)
        .then((data) => {
          setFound(data.results.map((row) => ({ value: String(row.id), label: row.title })));
          onProductLabels(Object.fromEntries(data.results.map((row) => [String(row.id), row.title])));
        })
        .catch(() => undefined);
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  const selected = splitList(params.get(field.param));
  const selectedOptions = field.options.filter((option) => selected.includes(option.value));
  const options = [...selectedOptions, ...found.filter((option) => !selected.includes(option.value))];
  return (
    <MultiSelect
      label={field.label}
      options={options}
      selected={selected}
      onQuery={setQuery}
      onChange={(values) => change({ [field.param]: values.join(",") || null })}
    />
  );
}

/** One row per date type: [آخرین خرید | اولین خرید] + از + تا. A second row adds the other type. */
function DateRows({ params, change }: { params: URLSearchParams; change: (changes: Record<string, string | null>) => void }) {
  const [added, setAdded] = useState<DatePrefix[]>([]);
  const rows = dateRows(params, added);
  const shown: DatePrefix[] = rows.length ? rows : ["last"];
  const unused = DATE_TYPES.find((type) => !shown.includes(type.value));
  const remove = (prefix: DatePrefix) => {
    setAdded((prev) => prev.filter((item) => item !== prefix));
    change(Object.fromEntries(datePrefixParams(prefix).map((param) => [param, null])));
  };
  const switchType = (from: DatePrefix, to: DatePrefix) => {
    setAdded((prev) => [...prev.filter((item) => item !== from), to]);
    change(switchDateType(params, from, to));
  };
  return (
    <div className="flex flex-col gap-2">
      {shown.map((prefix) => {
        const relative = DAY_OPTIONS.find((option) => option.value === params.get(`${prefix}_days`));
        return (
          <div key={prefix} className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="نوع تاریخ"
              value={prefix}
              onChange={(event) => switchType(prefix, event.target.value as DatePrefix)}
              className={CONTROL}
            >
              {DATE_TYPES.map((type) => (
                <option key={type.value} value={type.value} disabled={type.value !== prefix && shown.includes(type.value)}>
                  {type.label}
                </option>
              ))}
            </select>
            <span className={MUTED}>از</span>
            <JalaliDateField compact allowEmpty emptyLabel="از تاریخ" value={params.get(`${prefix}_after`) ?? ""} onChange={(iso) => change({ [`${prefix}_after`]: iso, [`${prefix}_days`]: null })} />
            <span className={MUTED}>تا</span>
            <JalaliDateField compact allowEmpty emptyLabel="تا تاریخ" value={params.get(`${prefix}_before`) ?? ""} onChange={(iso) => change({ [`${prefix}_before`]: iso, [`${prefix}_days`]: null })} />
            {relative ? <span className={MUTED}>({relative.label})</span> : null}
            {rows.includes(prefix) ? (
              <button type="button" aria-label={`حذف شرط ${DATE_TYPES.find((type) => type.value === prefix)?.label}`} onClick={() => remove(prefix)} className="min-h-9 min-w-9 cursor-pointer rounded-lg border-0 bg-transparent text-faint hover:text-ink">
                ✕
              </button>
            ) : null}
          </div>
        );
      })}
      {unused ? (
        <button type="button" onClick={() => setAdded((prev) => [...prev, ...shown.filter((item) => !prev.includes(item)), unused.value])} className="min-h-9 self-start cursor-pointer rounded-lg border border-dashed border-blue-400/50 bg-transparent px-3 text-[12.5px] text-blue-600 dark:text-blue-300">
          + شرط تاریخ دیگر
        </button>
      ) : null}
    </div>
  );
}

function ViewsPanel({ params, onApply }: { params: URLSearchParams; onApply: (filters: Record<string, unknown>) => void }) {
  const [reload, setReload] = useState(0);
  const views = useApi(() => customersService.listViews(), [reload]);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");

  const save = async () => {
    setMessage("");
    try {
      await customersService.createListView(name.trim(), filterParams(params));
      setMessage(`نمای «${name.trim()}» ذخیره شد.`);
      setName("");
      setReload((value) => value + 1);
    } catch (error) {
      setMessage(error instanceof ApiError && error.message ? error.message : "ذخیره نما انجام نشد.");
    }
  };
  const remove = async (id: number) => {
    await customersService.deleteListView(id);
    setReload((value) => value + 1);
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-2">
        <span className={LABEL}>میان‌برها</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((preset) => (
            <Chip key={preset.label} on={false} onClick={() => onApply(preset.filters)}>{preset.label}</Chip>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className={LABEL}>نماهای من</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {views.data?.results.map((view) => (
            <span key={view.id} className="inline-flex items-center">
              <Chip on={false} onClick={() => onApply(view.filters)}>{view.name}</Chip>
              <button type="button" aria-label={`حذف نمای ${view.name}`} onClick={() => remove(view.id)} className="min-h-[34px] min-w-[34px] cursor-pointer border-0 bg-transparent text-faint">✕</button>
            </span>
          ))}
          {views.data && !views.data.results.length ? <span className={MUTED}>هنوز نمایی ذخیره نشده است.</span> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input className={`${INPUT} w-[200px] bg-surface`} aria-label="نام نما" placeholder="نام نمای جدید" value={name} onChange={(event) => setName(event.target.value)} />
        <button type="button" className={GHOST} disabled={!name.trim()} onClick={save}>ذخیره فیلترهای فعلی</button>
        {message ? <span className={MUTED}>{message}</span> : null}
      </div>
    </div>
  );
}

function SummaryCards({ summary, failed, active }: { summary: CustomerListSummary | null; failed: boolean; active: boolean }) {
  const fa1 = (value: number | null | undefined, scale = 1) =>
    value == null ? "—" : new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 }).format(Math.round((value / scale) * 10) / 10);
  if (!summary) {
    return (
      <section aria-label="خلاصه نتیجه فیلتر" className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        {[0, 1, 2, 3].map((index) =>
          failed ? (
            <div key={index} className={`${CARD} flex h-[106px] items-center justify-center ${MUTED}`}>خلاصه بارگذاری نشد</div>
          ) : (
            <div key={index} className={`${CARD} h-[106px] animate-pulse`} />
          ),
        )}
      </section>
    );
  }
  const basket = compareNote(summary.avg_basket, summary.baseline.avg_basket);
  const frequency = compareNote(summary.avg_invoice_count, summary.baseline.avg_invoice_count);
  const tone = (sign: number) => (sign > 0 ? "text-[var(--delta-up)]" : sign < 0 ? "text-[var(--delta-down)]" : "text-muted");
  const cards = [
    { label: "مشتریان این نتیجه", value: formatNumber(summary.count), unit: "نفر", note: `${fa1(summary.share)}٪ از کل مشتریان`, noteClass: "text-muted" },
    { label: "مجموع خرید", value: fa1(summary.total_amount, 1_000_000_000), unit: "میلیارد تومان", note: "از ابتدا تا امروز", noteClass: "text-muted" },
    {
      label: "میانگین سبد خرید",
      value: fa1(summary.avg_basket, 1_000_000),
      unit: "میلیون تومان",
      note: active ? basket.text : "مبلغ تقسیم بر فاکتور",
      noteClass: active ? tone(basket.sign) : "text-muted",
    },
    {
      label: "میانگین تعداد خرید",
      value: fa1(summary.avg_invoice_count),
      unit: "فاکتور",
      note: active ? frequency.text : "برای هر مشتری",
      noteClass: active ? tone(frequency.sign) : "text-muted",
    },
  ];
  return (
    <section aria-label="خلاصه نتیجه فیلتر" className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
      {cards.map((card) => (
        <div key={card.label} className={`${CARD} flex flex-col gap-[5px] px-[18px] py-3.5`}>
          <span className={`text-[13px] ${SOFT}`}>{card.label}</span>
          <span className="flex items-baseline gap-[5px]">
            <span className="text-[26px] font-extrabold tracking-[-0.5px] text-ink">{card.value}</span>
            <span className={MUTED}>{card.unit}</span>
          </span>
          <span className={`text-[12.5px] ${card.noteClass}`}>{card.note}</span>
        </div>
      ))}
    </section>
  );
}

function Dot({ color }: { color: string | null }) {
  return color ? <span className="h-[7px] w-[7px] flex-none rounded-full" style={{ background: color }} /> : null;
}

function TierPill({ row }: { row: CustomerRow }) {
  if (row.is_operator) return <span className="whitespace-nowrap rounded-full bg-amber-500/15 px-2.5 py-[3px] text-xs text-amber-700 dark:text-amber-400">{row.operator_label ?? "اپراتور"}</span>;
  if (!row.tier_code) return <span className="text-muted">—</span>;
  const [dark, light] = tierColors(row.tier_code);
  const style = { "--tier-dark": dark, "--tier-light": light, "--tier-dark-bg": `${dark}22`, "--tier-light-bg": `${light}1a` } as CSSProperties;
  return (
    <span style={style} className="whitespace-nowrap rounded-full bg-[var(--tier-light-bg)] px-2.5 py-[3px] text-xs text-[var(--tier-light)] dark:bg-[var(--tier-dark-bg)] dark:text-[var(--tier-dark)]">
      {row.tier_label}
    </span>
  );
}

const HEADER: { key: string; label: string; sort?: SortKey; optional?: keyof OptionalColumns }[] = [
  { key: "name", label: "مشتری", sort: "name" },
  { key: "tier", label: "سطح", sort: "tier" },
  { key: "avg", label: "میانگین سبد خرید", sort: "avg_basket" },
  { key: "count", label: "تعداد فاکتور", sort: "invoice_count" },
  { key: "total", label: "مجموع خرید", sort: "total_amount", optional: "total" },
  { key: "last", label: "آخرین خرید", sort: "last_purchase" },
  { key: "first", label: "اولین خرید", sort: "first_purchase", optional: "first" },
  { key: "channel", label: "کانال" },
  { key: "city", label: "شهر", optional: "city" },
];

function CustomerTable({ rows, loading, hasData, params, columns, pageMax, selected, onSort, onToggle, onOpen }: {
  rows: CustomerRow[];
  loading: boolean;
  hasData: boolean;
  params: URLSearchParams;
  columns: OptionalColumns;
  pageMax: number;
  selected: number[];
  onSort: (column: SortKey) => void;
  onToggle: (id: number) => void;
  onOpen: (id: number) => void;
}) {
  const visible = HEADER.filter((column) => !column.optional || columns[column.optional]);
  const { sort } = currentSort(params);
  const onRowClick = (event: MouseEvent, id: number) => {
    // Checkboxes, links and buttons inside the row keep their own behavior.
    if (!(event.target as HTMLElement).closest("a, button, input, label")) onOpen(id);
  };
  const cellClass = (column?: SortKey) => (column && column === sort ? "font-semibold text-ink" : SOFT);
  const TH = "whitespace-nowrap px-2.5 py-1.5 text-right font-medium text-muted";
  const TD = "whitespace-nowrap px-2.5 py-[9px]";

  return (
    <div className={`relative overflow-x-auto transition-opacity ${loading && hasData ? "opacity-60" : ""}`} aria-busy={loading}>
      <table className="w-full min-w-[760px] border-collapse text-[13px]">
        <thead>
          <tr>
            <th scope="col" className={TH}><span className="sr-only">انتخاب</span></th>
            {visible.map((column) => {
              const aria = column.sort ? ariaSort(params, column.sort) : undefined;
              const on = column.sort === sort;
              return (
                <th key={column.key} scope="col" aria-sort={aria} className={TH}>
                  {column.sort ? (
                    <button type="button" onClick={() => onSort(column.sort as SortKey)} className={`min-h-9 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] ${on ? "font-semibold text-ink" : "text-muted"}`}>
                      {column.label} <span className={`text-[10px] ${on ? "text-blue-500" : "text-faint"}`}>{on ? (aria === "ascending" ? "▲" : "▼") : "↕"}</span>
                    </button>
                  ) : (
                    <span>{column.label}</span>
                  )}
                </th>
              );
            })}
            <th scope="col" className={TH}><span className="sr-only">پروفایل</span></th>
          </tr>
        </thead>
        <tbody>
          {!hasData && loading
            ? Array.from({ length: 10 }, (_, index) => (
                <tr key={index} className="border-t border-black/[0.06] dark:border-white/[0.06]">
                  <td colSpan={visible.length + 2} className="px-2.5 py-[9px]"><div className="h-[34px] animate-pulse rounded-lg bg-elevated" /></td>
                </tr>
              ))
            : rows.map((row) => {
                const last = daysSince(row.last_invoice_at);
                const channel = channelCell(row.channel, row.sales_lines);
                const name = row.name;
                return (
                  <tr key={row.id} onClick={(event) => onRowClick(event, row.id)} className="cursor-pointer border-t border-black/[0.06] hover:bg-hover dark:border-white/[0.06]">
                    <td className={TD}>
                      <input type="checkbox" aria-label={`انتخاب ${name}`} checked={selected.includes(row.id)} onChange={() => onToggle(row.id)} />
                    </td>
                    {visible.map((column) => {
                      if (column.key === "name") {
                        return (
                          <td key={column.key} className={TD}>
                            <Link to={`/customers/${row.id}`} className="flex flex-col items-start gap-px">
                              <span className="text-[13.5px] font-semibold text-slate-800 dark:text-slate-200">{name}</span>
                              <span dir="ltr" className="text-xs text-muted">{row.mobile ? formatMobile(row.mobile) : "—"}</span>
                            </Link>
                          </td>
                        );
                      }
                      if (column.key === "tier") return <td key={column.key} className={TD}><TierPill row={row} /></td>;
                      if (column.key === "avg") {
                        return (
                          <td key={column.key} className={`${TD} ${cellClass("avg_basket")}`}>
                            <span className="flex min-w-[90px] flex-col gap-1">
                              <span>{millionText(row.avg_basket)}</span>
                              <span className="h-[3px] rounded-sm bg-black/[0.07] dark:bg-white/[0.07]">
                                <span className="block h-[3px] rounded-sm bg-accent" style={{ width: `${basketBar(row.avg_basket, pageMax)}%` }} />
                              </span>
                            </span>
                          </td>
                        );
                      }
                      if (column.key === "count") return <td key={column.key} className={`${TD} ${cellClass("invoice_count")}`}>{formatNumber(row.invoice_count)}</td>;
                      if (column.key === "total") return <td key={column.key} className={`${TD} ${cellClass("total_amount")}`}>{millionText(row.total_amount)}</td>;
                      if (column.key === "last") {
                        return (
                          <td key={column.key} className={`${TD} ${cellClass("last_purchase")}`}>
                            <span className="inline-flex items-center gap-[7px]"><Dot color={recencyColor(last)} />{daysAgoText(last)}</span>
                          </td>
                        );
                      }
                      if (column.key === "first") return <td key={column.key} className={`${TD} ${cellClass("first_purchase")}`}>{daysAgoText(daysSince(row.first_invoice_at))}</td>;
                      if (column.key === "channel") {
                        return (
                          <td key={column.key} className={`${TD} ${SOFT}`}>
                            <span className="inline-flex items-center gap-[7px]"><Dot color={channel.color} />{channel.text}</span>
                          </td>
                        );
                      }
                      return <td key={column.key} className={`${TD} ${SOFT}`}>{row.city || "—"}</td>;
                    })}
                    <td className={TD}>
                      <Link to={`/customers/${row.id}`} aria-label={`باز کردن پروفایل ${name}`} className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] text-base text-faint">‹</Link>
                    </td>
                  </tr>
                );
              })}
        </tbody>
      </table>
    </div>
  );
}
