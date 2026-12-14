/** Rack popup: 2-column layout (right: rack map + restock & upcoming tables; left: slot chips with × delete + search/filters + product list with inline variant dropdowns). */
import { useCallback, useEffect, useRef, useState } from "react";
import { toEnDigits, toFaDigits } from "../../lib/dates";
import { storeMapService, type SlotUpdate } from "../../services/storeMap";
import { STATUS } from "../products/display";
import type { ProductStatus } from "../products/types";
import { SAVE_TEXT, type SaveStatus } from "./autosave";
import { elementLabel, elements, firstEmpty, placed, placedProducts, slotFor, slotItemCode, slotProducts, type Element } from "./geometry";
import type { MapProduct, MapVariant, Rack, Template } from "./types";

const productKey = (product: { id: number; variant_id?: number | null }) => `${product.id}:${product.variant_id ?? ""}`;

const normalizeDigits = (text: string) =>
  toEnDigits(text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))).trim();

const STATUS_FILTERS: { key: ProductStatus | ""; label: string }[] = [
  { key: "", label: "همه" },
  { key: "driver", label: STATUS.driver.label },
  { key: "growth", label: STATUS.growth.label },
  { key: "normal", label: STATUS.normal.label },
  { key: "slow", label: STATUS.slow.label },
  { key: "stale", label: STATUS.stale.label },
];

type Props = {
  rack: Rack;
  template: Template;
  readOnly: boolean;
  layoutDateLabel?: string;
  plannedProduct?: MapProduct | null;
  upcoming?: MapProduct[];
  upcomingIds?: ReadonlySet<number>;
  initialElementKey?: string | null;
  commissionLines?: { id: number; name: string }[];
  slotSaveStatus?: { status: SaveStatus; message?: string };
  onRetrySave?: () => void;
  onUpdateRackMeta?: (rackId: number, patch: { code: string; commission_line_id: number | null }) => Promise<void>;
  onUpdateSlot: (slotId: number, update: SlotUpdate, optimisticProduct?: MapProduct | null) => Promise<void>;
  onClose: () => void;
};

const rad = (deg: number) => (deg * Math.PI) / 180;
type PickElement = (key: string, productId?: number, variantId?: number) => void;

function LineDrawing({ rack, t, selected, setSelected, readOnly }: { rack: Rack; t: Template; selected: string | null; setSelected: PickElement; readOnly: boolean }) {
  const len = t.length_cm || 1;
  return (
    <div className="absolute inset-y-[16px] left-9 right-9">
      <span aria-hidden="true" className="absolute inset-x-0 top-[calc(50%-2px)] h-1 rounded-sm" style={{ background: "var(--map-spine)" }} />
      {elements(t).map((el) => {
        const p = el.piece!;
        const items = slotProducts(slotFor(rack, el));
        const has = items.length > 0;
        const on = el.key === selected;
        const a0 = (p.offset_cm / len) * 100;
        const w = p.kind === "full" ? ((p.length_cm ?? 0) / len) * 100 : 0;
        const vert = p.side === "a" ? { top: 0, bottom: "calc(50% + 4px)" } : { top: "calc(50% + 4px)", bottom: 0 };
        const names = items.map((x) => toFaDigits(`${x.title}${x.variant_label ? ` · ${x.variant_label}` : ""}`)).join(" / ");
        return (
          <button
            key={el.key}
            type="button"
            aria-pressed={on}
            aria-label={`${elementLabel(el)}، ${has ? names : "خالی"}`}
            title={has ? names : undefined}
            onClick={(event) => {
              const productId = (event.target as HTMLElement).closest("[data-product-id]")?.getAttribute("data-product-id");
              const variantId = (event.target as HTMLElement).closest("[data-variant-id]")?.getAttribute("data-variant-id");
              setSelected(el.key, productId ? Number(productId) : undefined, variantId ? Number(variantId) : undefined);
            }}
            className="absolute flex cursor-pointer items-center justify-center overflow-hidden p-0 font-[inherit] text-inherit"
            style={
              p.kind === "full"
                ? {
                    ...vert,
                    right: `${a0}%`,
                    width: `${w}%`,
                    borderRadius: 8,
                    boxSizing: "border-box",
                    border: `2px ${has ? "solid" : "dashed"} ${on ? "var(--accent)" : has ? "var(--text-secondary)" : "var(--text-faint)"}`,
                    background: "transparent",
                    boxShadow: on ? "0 0 0 4px color-mix(in srgb, var(--accent) 25%, transparent)" : undefined,
                  }
                : {
                    ...vert,
                    right: `calc(${a0}% - 34px)`,
                    width: 68,
                    border: 0,
                    borderRadius: 8,
                    background: on ? "color-mix(in srgb, var(--accent) 15%, transparent)" : "transparent",
                  }
            }
          >
            {p.kind === "half" ? (
              <span aria-hidden="true" className="absolute inset-y-0 left-[calc(50%-2px)] flex w-1 flex-col overflow-hidden rounded-sm">
                {has ? (
                  items.map((item) => <span key={productKey(item)} className="flex-1" style={{ background: on ? "var(--accent)" : "#f3f3f3" }} />)
                ) : (
                  <span className="flex-1" style={{ background: on ? "var(--accent)" : "var(--text-faint)" }} />
                )}
              </span>
            ) : null}
            {p.kind === "full" && has ? (
              <span dir="rtl" className="flex h-full w-full items-stretch">
                {items.map((item, idx) => (
                  <span
                    key={productKey(item)}
                    data-product-id={item.id}
                    data-variant-id={item.variant_id ?? undefined}
                    className="flex min-w-0 flex-1 items-center justify-center px-1"
                    style={{
                      background: "#f3f3f3",
                      borderInlineEnd: idx < items.length - 1 ? "1px solid rgba(15,23,42,.18)" : undefined,
                    }}
                  >
                    <span className="truncate text-xs font-semibold text-[#0f172a]">{slotItemCode(item)}</span>
                  </span>
                ))}
              </span>
            ) : (
              <span
                className={`relative block truncate px-1.5 text-xs font-semibold ${has ? "text-ink" : "text-muted"} ${p.kind === "half" ? "rounded-md" : ""}`}
                style={p.kind === "half" ? { background: "var(--map-chip)" } : undefined}
              >
                {has
                  ? items.map((item, index) => (
                      <span key={productKey(item)} data-product-id={item.id} data-variant-id={item.variant_id ?? undefined}>
                        {index > 0 ? " · " : ""}
                        {slotItemCode(item)}
                      </span>
                    ))
                  : readOnly
                    ? "خالی"
                    : "+ کالا"}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function HubDrawing({ rack, t, selected, setSelected, readOnly }: { rack: Rack; t: Template; selected: string | null; setSelected: PickElement; readOnly: boolean }) {
  const mk = 95 / Math.max(30, ...t.arms.map((a) => a.length_cm));
  return (
    <div dir="ltr" className="absolute left-1/2 top-1/2 h-0 w-0">
      {t.arms.map((arm, i) => {
        const deg = arm.angle_deg + rack.rotation;
        const c = Math.cos(rad(deg));
        const s = Math.sin(rad(deg));
        const gap = (arm.length_cm * mk - 14) / arm.steps;
        return (
          <span key={arm.key}>
            <span
              aria-hidden="true"
              className="absolute left-0 top-[-2px] h-1 rounded-sm"
              style={{ width: arm.length_cm * mk, background: "var(--map-spine)", transformOrigin: "0 50%", transform: `rotate(${-deg}deg)` }}
            />
            <span
              className="absolute h-5 w-5 rounded-full bg-elevated text-center text-[11px] font-bold leading-5 text-muted"
              style={{ left: c * (arm.length_cm * mk + 16), top: -s * (arm.length_cm * mk + 16), transform: "translate(-50%, -50%)" }}
            >
              {toFaDigits(i + 1)}
            </span>
            {Array.from({ length: arm.steps }, (_, step) => {
              const el: Element = { key: `${arm.key}:${step}`, arm, armIndex: i, step };
              const items = slotProducts(slotFor(rack, el));
              const has = items.length > 0;
              const on = el.key === selected;
              const r = 14 + gap * (step + 0.5);
              const off = gap < 32 ? (step % 2 ? 1 : -1) * 26 : 0;
              const names = items.map((x) => toFaDigits(`${x.title}${x.variant_label ? ` · ${x.variant_label}` : ""}`)).join(" / ");
              return (
                <button
                  key={step}
                  type="button"
                  aria-pressed={on}
                  onClick={(event) => {
                    const productId = (event.target as HTMLElement).closest("[data-product-id]")?.getAttribute("data-product-id");
                    const variantId = (event.target as HTMLElement).closest("[data-variant-id]")?.getAttribute("data-variant-id");
                    setSelected(el.key, productId ? Number(productId) : undefined, variantId ? Number(variantId) : undefined);
                  }}
                  aria-label={`بازوی ${toFaDigits(i + 1)}، پله ${toFaDigits(step + 1)}، ${has ? names : "خالی"}`}
                  title={has ? names : undefined}
                  className="absolute z-[2] h-[26px] min-w-[40px] max-w-[120px] cursor-pointer rounded-lg px-[7px] font-[inherit] text-[11.5px] font-bold"
                  style={{
                    left: c * r + s * off,
                    top: -s * r + c * off,
                    transform: "translate(-50%, -50%)",
                    boxSizing: "border-box",
                    background: has ? "#f3f3f3" : "var(--elevated)",
                    color: has ? "#0f172a" : "var(--text-secondary)",
                    border: `2px ${has ? "solid" : "dashed"} ${on ? "var(--accent)" : has ? "var(--map-wall)" : "var(--text-faint)"}`,
                    boxShadow: on ? "0 0 0 4px color-mix(in srgb, var(--accent) 30%, transparent)" : undefined,
                  }}
                >
                  {items.length >= 2 ? (
                    <span className="block truncate rounded bg-[var(--map-chip)] px-1 text-[10.5px] text-ink">
                      {items.map((item, index) => (
                        <span key={productKey(item)} data-product-id={item.id} data-variant-id={item.variant_id ?? undefined}>
                          {index > 0 ? " · " : ""}
                          {slotItemCode(item)}
                        </span>
                      ))}
                    </span>
                  ) : items.length === 1 ? (
                    <span className="block truncate">{slotItemCode(items[0])}</span>
                  ) : readOnly ? (
                    "خالی"
                  ) : (
                    "+"
                  )}
                </button>
              );
            })}
          </span>
        );
      })}
      <span
        aria-hidden="true"
        className="absolute -left-[7px] -top-[7px] h-3.5 w-3.5 rounded-full"
        style={{ background: "var(--map-spine)", border: "3px solid var(--map-floor)", boxSizing: "border-box" }}
      />
    </div>
  );
}

function QuickTable({
  title,
  badgeColor,
  items,
  emptyText,
  hasSlotItems,
  busy,
  onReplace,
  onAdd,
}: {
  title: string;
  badgeColor: string;
  items: MapProduct[];
  emptyText: string;
  hasSlotItems: boolean;
  busy: boolean;
  onReplace: (product: MapProduct) => void;
  onAdd: (product: MapProduct) => void;
}) {
  return (
    <section aria-label={title} className="flex flex-col overflow-hidden rounded-xl border border-line bg-elevated/40">
      <div className="flex items-center justify-between border-b border-line bg-elevated/70 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: badgeColor }} />
          <h3 className="m-0 text-xs font-bold text-ink">{title}</h3>
        </div>
        <span className="text-[11px] text-muted">{toFaDigits(items.length)} کالا</span>
      </div>
      <div className="max-h-[160px] overflow-y-auto">
        {items.length ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead className="sticky top-0 bg-surface/95 text-[10.5px] text-muted">
              <tr>
                <th className="px-2.5 py-1.5 font-medium">کد</th>
                <th className="px-2 py-1.5 font-medium">کالا</th>
                <th className="px-2.5 py-1.5 text-left font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-t border-line/60 hover:bg-hover/60">
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] font-bold text-accent">{toFaDigits(p.short_code)}</td>
                  <td className="max-w-[140px] truncate px-2 py-1.5 font-medium text-ink" title={toFaDigits(p.title)}>
                    {toFaDigits(p.title)}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-left">
                    <div className="inline-flex items-center gap-1">
                      {hasSlotItems ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onReplace(p)}
                          className="cursor-pointer rounded-md border border-accent/40 bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-accent hover:bg-accent hover:text-on-accent disabled:opacity-40"
                        >
                          جایگزینی
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAdd(p)}
                        className="cursor-pointer rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10.5px] font-semibold text-ink hover:border-accent hover:text-accent disabled:opacity-40"
                      >
                        + افزودن
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="m-0 px-3 py-3 text-center text-[11.5px] text-muted">{emptyText}</p>
        )}
      </div>
    </section>
  );
}

export function RackDialog({
  rack,
  template: t,
  readOnly,
  layoutDateLabel,
  plannedProduct,
  upcoming = [],
  upcomingIds,
  initialElementKey,
  commissionLines = [],
  slotSaveStatus,
  onRetrySave,
  onUpdateRackMeta,
  onUpdateSlot,
  onClose,
}: Props) {
  const [selected, setSelected] = useState<string | null>(() => initialElementKey ?? firstEmpty(rack, t));
  const [replaceTargetKey, setReplaceTargetKey] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProductStatus | "">("");
  const [results, setResults] = useState<{ items: MapProduct[]; page: number; pages: number } | null>(null);
  const [restockItems, setRestockItems] = useState<MapProduct[]>([]);
  const [expandedProductIds, setExpandedProductIds] = useState<Record<number, boolean>>({});
  const [variantsByProduct, setVariantsByProduct] = useState<Record<number, MapVariant[]>>({});
  const [loadingVariants, setLoadingVariants] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Optional rack metadata editing (design mode only)
  const [draftCode, setDraftCode] = useState(rack.code);
  const [draftLineId, setDraftLineId] = useState<number | null>(rack.commission_line_id ?? null);
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSaved, setMetaSaved] = useState(false);
  const metaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftCodeRef = useRef(rack.code);
  const draftLineIdRef = useRef<number | null>(rack.commission_line_id ?? null);
  const savedRackRef = useRef({ id: rack.id, code: rack.code, lineId: rack.commission_line_id ?? null });
  const searchRef = useRef<HTMLInputElement>(null);

  const els = elements(t);
  const el = els.find((e) => e.key === selected) ?? null;
  const slot = el ? slotFor(rack, el) : undefined;
  const slotItems = slotProducts(slot);
  const [total, filled] = placed(rack, t);
  const totalItems = placedProducts(rack);

  const effectiveTarget = slotItems.find((item) => productKey(item) === replaceTargetKey) ?? slotItems[0] ?? null;

  useEffect(() => {
    setSelected(initialElementKey ?? firstEmpty(rack, t));
  }, [rack.key, initialElementKey]);

  useEffect(() => {
    if (!slotItems.length) {
      setReplaceTargetKey(null);
    } else if (!replaceTargetKey || !slotItems.some((item) => productKey(item) === replaceTargetKey)) {
      setReplaceTargetKey(productKey(slotItems[0]));
    }
  }, [slot?.id, slotItems.length]);

  useEffect(() => {
    const prev = savedRackRef.current;
    const nextLine = rack.commission_line_id ?? null;
    if (prev.id !== rack.id) {
      setDraftCode(rack.code);
      setDraftLineId(nextLine);
      draftCodeRef.current = rack.code;
      draftLineIdRef.current = nextLine;
      setMetaSaved(false);
    } else {
      if (rack.code !== prev.code && draftCodeRef.current === prev.code) {
        setDraftCode(rack.code);
        draftCodeRef.current = rack.code;
      }
      if (nextLine !== prev.lineId && draftLineIdRef.current === prev.lineId) {
        setDraftLineId(nextLine);
        draftLineIdRef.current = nextLine;
      }
    }
    savedRackRef.current = { id: rack.id, code: rack.code, lineId: nextLine };
  }, [rack.id, rack.code, rack.commission_line_id]);

  useEffect(() => () => {
    if (metaTimerRef.current) clearTimeout(metaTimerRef.current);
  }, []);

  const saveMeta = useCallback(
    async (nextCode = draftCodeRef.current, nextLineId = draftLineIdRef.current) => {
      if (metaTimerRef.current) {
        clearTimeout(metaTimerRef.current);
        metaTimerRef.current = null;
      }
      const trimmed = nextCode.trim();
      const curLine = rack.commission_line_id ?? null;
      if (!onUpdateRackMeta || rack.id == null || !trimmed) return;
      if (trimmed === rack.code && nextLineId === curLine) return;
      setSavingMeta(true);
      setError("");
      setMetaSaved(false);
      try {
        await onUpdateRackMeta(rack.id, { code: trimmed, commission_line_id: nextLineId });
        setMetaSaved(true);
      } catch (err) {
        setError((err as Error).message || "ذخیره مشخصات رگال انجام نشد.");
      } finally {
        setSavingMeta(false);
      }
    },
    [onUpdateRackMeta, rack.id, rack.code, rack.commission_line_id],
  );

  const handleClose = useCallback(() => {
    if (!readOnly && onUpdateRackMeta && rack.id != null) {
      const trimmed = draftCodeRef.current.trim();
      const curLine = rack.commission_line_id ?? null;
      if (trimmed && (trimmed !== rack.code || draftLineIdRef.current !== curLine)) {
        void saveMeta(draftCodeRef.current, draftLineIdRef.current);
      }
    }
    onClose();
  }, [onClose, onUpdateRackMeta, rack.commission_line_id, rack.code, rack.id, readOnly, saveMeta]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleClose]);

  // Fetch «شارژی‌ها» (stock_flag=charge) once when editing
  useEffect(() => {
    if (readOnly) return;
    let alive = true;
    storeMapService
      .products("", 1, { stock_flag: "charge" })
      .then((page) => {
        if (alive) setRestockItems(page.results ?? []);
      })
      .catch(() => {
        if (alive) setRestockItems([]);
      });
    return () => {
      alive = false;
    };
  }, [readOnly]);

  // Debounced product search + status filter
  useEffect(() => {
    if (readOnly) return;
    let alive = true;
    const timer = setTimeout(() => {
      storeMapService
        .products(q.trim(), 1, statusFilter ? { status: statusFilter } : undefined)
        .then((page) => {
          if (alive) setResults({ items: page.results, page: page.page, pages: page.pages });
        })
        .catch(() => {
          if (alive) setResults({ items: [], page: 1, pages: 1 });
        });
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, statusFilter, readOnly]);

  const loadMore = async () => {
    if (!results || results.page >= results.pages) return;
    try {
      const page = await storeMapService.products(q.trim(), results.page + 1, statusFilter ? { status: statusFilter } : undefined);
      setResults((cur) => (cur === results ? { items: [...results.items, ...page.results], page: page.page, pages: page.pages } : cur));
    } catch (err) {
      setError((err as Error).message || "دریافت کالاهای بیشتر انجام نشد.");
    }
  };

  const toggleVariants = async (productId: number) => {
    const nextOpen = !expandedProductIds[productId];
    setExpandedProductIds((prev) => ({ ...prev, [productId]: nextOpen }));
    if (nextOpen && !variantsByProduct[productId] && !loadingVariants[productId]) {
      setLoadingVariants((prev) => ({ ...prev, [productId]: true }));
      try {
        const res = await storeMapService.productVariants(productId, "");
        setVariantsByProduct((prev) => ({ ...prev, [productId]: res.results ?? [] }));
      } catch {
        setVariantsByProduct((prev) => ({ ...prev, [productId]: [] }));
      } finally {
        setLoadingVariants((prev) => ({ ...prev, [productId]: false }));
      }
    }
  };

  const selectElement: PickElement = (key, productId, variantId) => {
    setSelected(key);
    const element = els.find((item) => item.key === key);
    const targetSlot = element ? slotFor(rack, element) : undefined;
    const items = slotProducts(targetSlot);
    if (productId !== undefined) {
      const matched = items.find((item) => item.id === productId && (item.variant_id ?? null) === (variantId ?? null));
      if (matched) setReplaceTargetKey(productKey(matched));
    } else if (items.length) {
      setReplaceTargetKey(productKey(items[0]));
    }
    if (!readOnly) searchRef.current?.focus();
  };

  const handleRemoveItem = async (item: MapProduct) => {
    if (!slot || busy || slotSaveStatus?.status === "saving") return;
    setBusy(true);
    setError("");
    try {
      await onUpdateSlot(slot.id, { action: "remove", product_id: item.id, variant_id: item.variant_id ?? null });
    } catch (err) {
      setError((err as Error).message || "حذف انجام نشد؛ دوباره امتحان کنید.");
    } finally {
      setBusy(false);
    }
  };

  const toSlotItem = (product: MapProduct, variant?: MapVariant | null): MapProduct => {
    if (!variant) return { ...product, variant_id: null, variant_label: null, variant_short: null };
    const variantShort = [variant.color?.trim(), variant.size?.trim()].filter(Boolean).join(" ");
    return { ...product, variant_id: variant.id, variant_label: variant.label, variant_short: variantShort || null };
  };

  const handleAddProduct = async (product: MapProduct, variant?: MapVariant | null, clearSearch = false) => {
    if (!slot || busy || slotSaveStatus?.status === "saving") return;
    const nextItem = toSlotItem(product, variant);
    if (slotItems.some((item) => productKey(item) === productKey(nextItem))) return;
    const confirmedUpcomingId = upcomingIds?.has(nextItem.id) ? nextItem.id : undefined;
    setBusy(true);
    setError("");
    if (clearSearch) setQ("");
    try {
      await onUpdateSlot(
        slot.id,
        { action: "add", product_id: nextItem.id, variant_id: nextItem.variant_id, confirmed_upcoming_id: confirmedUpcomingId },
        nextItem,
      );
    } catch (err) {
      setError((err as Error).message || "ذخیره نشد؛ دوباره امتحان کنید.");
    } finally {
      setBusy(false);
    }
  };

  const handleReplaceProduct = async (product: MapProduct, variant?: MapVariant | null, clearSearch = false) => {
    if (!slot || !effectiveTarget || busy || slotSaveStatus?.status === "saving") return;
    const nextItem = toSlotItem(product, variant);
    if (
      slotItems.some(
        (item) => productKey(item) === productKey(nextItem) && productKey(item) !== productKey(effectiveTarget),
      )
    ) {
      return;
    }
    const items = slotItems.map((p) =>
      productKey(p) === productKey(effectiveTarget)
        ? { product_id: nextItem.id, variant_id: nextItem.variant_id ?? null }
        : { product_id: p.id, variant_id: p.variant_id ?? null },
    );
    const confirmedUpcomingId = upcomingIds?.has(nextItem.id) ? nextItem.id : undefined;
    setBusy(true);
    setError("");
    if (clearSearch) setQ("");
    try {
      await onUpdateSlot(slot.id, { items, confirmed_upcoming_id: confirmedUpcomingId }, nextItem);
      setReplaceTargetKey(productKey(nextItem));
    } catch (err) {
      setError((err as Error).message || "جایگزینی انجام نشد؛ دوباره امتحان کنید.");
    } finally {
      setBusy(false);
    }
  };

  const normalizedQuery = normalizeDigits(q);
  const exactMatches = results?.items.filter((item) => normalizeDigits(item.short_code) === normalizedQuery) ?? [];
  const enterTarget =
    normalizedQuery && exactMatches.length === 1
      ? exactMatches[0]
      : results && results.items.length === 1
        ? results.items[0]
        : undefined;

  const metaDirty = draftCode.trim() !== rack.code || draftLineId !== (rack.commission_line_id ?? null);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px] max-sm:items-end max-sm:p-0"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`کالاهای رگال ${rack.code}`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100vh-32px)] w-[min(1040px,100%)] flex-col gap-3 overflow-hidden rounded-[20px] border border-line bg-surface px-5 py-4 shadow-soft max-sm:max-h-[92vh] max-sm:rounded-b-none max-sm:px-3.5 max-sm:pb-5 max-sm:pt-3.5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-lg font-extrabold text-ink">کالاهای رگال {rack.code}</h2>
            <span className="text-[12.5px] text-muted">
              {t.name}
              {rack.commission_line_name ? ` · دسته: ${rack.commission_line_name}` : ""}
              {` · ${toFaDigits(filled)} از ${toFaDigits(total)} جایگاه`}
              {totalItems > 0 ? ` (${toFaDigits(totalItems)} کالا)` : ""}
              {layoutDateLabel ? ` · ${layoutDateLabel}` : ""}
            </span>
          </div>
          <button
            type="button"
            aria-label="بستن"
            onClick={handleClose}
            className="h-[34px] w-[34px] flex-none cursor-pointer rounded-lg border border-line bg-transparent text-[15px] text-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        {/* Design-mode optional rack metadata */}
        {!readOnly && rack.id != null && onUpdateRackMeta ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-elevated/60 px-3 py-2">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              عنوان رگال
              <input
                type="text"
                maxLength={32}
                value={draftCode}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftCode(val);
                  draftCodeRef.current = val;
                  setMetaSaved(false);
                  if (metaTimerRef.current) clearTimeout(metaTimerRef.current);
                  if (val.trim()) {
                    metaTimerRef.current = setTimeout(() => {
                      void saveMeta(draftCodeRef.current, draftLineIdRef.current);
                    }, 500);
                  }
                }}
                onBlur={() => {
                  if (metaDirty && draftCodeRef.current.trim()) {
                    void saveMeta(draftCodeRef.current, draftLineIdRef.current);
                  }
                }}
                className="min-h-8 w-28 rounded-lg border border-line bg-surface px-2 text-xs font-semibold text-ink outline-none focus:border-accent"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              دسته رگال
              <select
                value={draftLineId ?? ""}
                onChange={(e) => {
                  const nextLine = e.target.value ? Number(e.target.value) : null;
                  setDraftLineId(nextLine);
                  draftLineIdRef.current = nextLine;
                  setMetaSaved(false);
                  void saveMeta(draftCodeRef.current, nextLine);
                }}
                className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink outline-none focus:border-accent"
              >
                <option value="">بدون دسته</option>
                {commissionLines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-[11.5px] text-muted">
              {savingMeta ? "در حال ذخیره…" : metaSaved ? <span className="text-sage">ذخیره خودکار انجام شد ✓</span> : "ذخیره خودکار"}
            </span>
          </div>
        ) : null}

        {/* Planned product quick-assign banner when coming from LayoutPlanningPanel */}
        {!readOnly && plannedProduct && slot ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-ink">
            <span>
              کالای انتخاب‌شده از برنامه‌ریزی: <b>{toFaDigits(plannedProduct.title)}</b> (کد {toFaDigits(plannedProduct.short_code)})
            </span>
            <div className="flex items-center gap-1.5">
              {slotItems.length > 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReplaceProduct(plannedProduct)}
                  className="cursor-pointer rounded-lg bg-accent px-2.5 py-1 text-[11.5px] font-semibold text-on-accent disabled:opacity-40"
                >
                  جایگزینی در جایگاه فعلی
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAddProduct(plannedProduct)}
                className="cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-semibold text-ink hover:border-accent disabled:opacity-40"
              >
                + افزودن به جایگاه
              </button>
            </div>
          </div>
        ) : null}

        {/* Main 2-column body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto md:grid-cols-12">
          {/* Right column (RTL): Rack map + Restock & Upcoming tables */}
          <div className="flex flex-col gap-3 md:col-span-5">
            <div
              className={`relative flex-none overflow-hidden rounded-[14px] border border-line ${
                t.kind === "hub" ? "h-[230px] max-sm:h-[210px]" : "h-[175px] max-sm:h-[145px]"
              }`}
              style={{ background: "var(--map-floor)" }}
            >
              {t.kind === "hub" ? (
                <HubDrawing rack={rack} t={t} selected={selected} setSelected={selectElement} readOnly={readOnly} />
              ) : (
                <LineDrawing rack={rack} t={t} selected={selected} setSelected={selectElement} readOnly={readOnly} />
              )}
            </div>

            {!readOnly && slot ? (
              <>
                <QuickTable
                  title="شارژی‌ها"
                  badgeColor="var(--delta-down)"
                  items={restockItems}
                  emptyText="کالایی در لیست شارژ فوری نیست."
                  hasSlotItems={slotItems.length > 0}
                  busy={busy}
                  onReplace={(p) => void handleReplaceProduct(p)}
                  onAdd={(p) => void handleAddProduct(p)}
                />
                <QuickTable
                  title="به‌زودی‌ها"
                  badgeColor="var(--accent)"
                  items={upcoming}
                  emptyText="فهرست به‌زودی خالی است."
                  hasSlotItems={slotItems.length > 0}
                  busy={busy}
                  onReplace={(p) => void handleReplaceProduct(p)}
                  onAdd={(p) => void handleAddProduct(p)}
                />
              </>
            ) : null}
          </div>

          {/* Left column (RTL): Selected slot chips + Search + Filters + Product list with inline variants */}
          <div className="flex min-h-0 flex-col gap-2.5 md:col-span-7">
            {/* Selected slot box */}
            {el ? (
              <div className="flex flex-col gap-2 rounded-[14px] border border-accent/25 p-3" style={{ background: "var(--map-floor)" }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-ink">{elementLabel(el)}</span>
                  <span className="text-[11.5px] text-muted">
                    {slotItems.length > 1
                      ? "روی کالا بزنید تا هدف جایگزینی شود"
                      : slotItems.length === 1
                        ? "۱ کالا روی جایگاه"
                        : "جایگاه خالی"}
                  </span>
                </div>

                {!slot ? (
                  <span className="text-[12.5px] text-warning">این جایگاه هنوز ذخیره نشده است؛ چند لحظه صبر کنید.</span>
                ) : slotItems.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {slotItems.map((p) => {
                      const k = productKey(p);
                      const isTarget = !readOnly && effectiveTarget && productKey(effectiveTarget) === k;
                      return (
                        <div
                          key={k}
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-xs transition ${
                            isTarget
                              ? "border-accent bg-accent/15 text-ink"
                              : "border-line bg-surface/90 text-ink hover:border-accent/50"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setReplaceTargetKey(k)}
                            className="flex min-w-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-start font-[inherit] text-inherit"
                            title={readOnly ? undefined : "انتخاب به‌عنوان هدف جایگزینی"}
                          >
                            <span className="font-mono text-[11px] font-bold text-accent">{toFaDigits(p.short_code)}</span>
                            <span className="truncate font-semibold">{toFaDigits(p.title)}</span>
                            {p.variant_label ? (
                              <span className="truncate text-[11px] text-accent">· {toFaDigits(p.variant_label)}</span>
                            ) : null}
                          </button>
                          {!readOnly ? (
                            <button
                              type="button"
                              disabled={busy || slotSaveStatus?.status === "saving"}
                              aria-label={`حذف ${toFaDigits(p.title)}`}
                              onClick={() => void handleRemoveItem(p)}
                              className="flex h-5 w-5 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-sm text-muted hover:bg-rose/15 hover:text-rose disabled:opacity-40"
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-[12px] text-muted">
                    {readOnly ? "این جایگاه خالی است." : "کد کالا را وارد و اینتر کنید یا از لیست زیر بیفزایید."}
                  </span>
                )}
              </div>
            ) : null}

            {/* Search, filters & product list */}
            {!readOnly && slot ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-[14px] border border-line bg-elevated/30 p-3">
                <input
                  ref={searchRef}
                  autoFocus
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.repeat) return;
                    e.preventDefault();
                    if (!enterTarget) return;
                    if (slotItems.length > 0) {
                      void handleReplaceProduct(enterTarget, null, true);
                    } else {
                      void handleAddProduct(enterTarget, null, true);
                    }
                  }}
                  placeholder={
                    slotItems.length > 0
                      ? "کد یا نام کالا (اینتر = جایگزینی سریع)..."
                      : "کد یا نام کالا (اینتر = افزودن سریع)..."
                  }
                  aria-label="جستجوی کالا برای جایگاه"
                  className="min-h-9 w-full rounded-[10px] border border-line bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent"
                />

                {/* Status filter pills */}
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_FILTERS.map((f) => {
                    const active = statusFilter === f.key;
                    return (
                      <button
                        key={f.key || "all"}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStatusFilter(f.key)}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11.5px] transition ${
                          active
                            ? "border-accent bg-accent/15 font-semibold text-accent"
                            : "border-line bg-surface text-muted hover:text-ink"
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                {/* Product list */}
                <div className="flex max-h-[300px] min-h-[160px] flex-col gap-1.5 overflow-y-auto pe-0.5">
                  {(results?.items ?? []).map((p) => {
                    const onSlot = slotItems.some((item) => item.id === p.id && item.variant_id == null);
                    const isEnterMatch = enterTarget?.id === p.id;
                    const status = p.status ? STATUS[p.status] : null;
                    const isExpanded = Boolean(expandedProductIds[p.id]);
                    const variants = variantsByProduct[p.id] ?? [];
                    const isLoadingVar = Boolean(loadingVariants[p.id]);
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-col rounded-[10px] border ${
                          isEnterMatch ? "border-accent bg-accent/10" : "border-line/70 bg-surface"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-accent">{toFaDigits(p.short_code)}</span>
                              <span className="truncate text-[13px] font-semibold text-ink" title={toFaDigits(p.title)}>
                                {toFaDigits(p.title)}
                              </span>
                              {status ? (
                                <span
                                  className="flex-none rounded-full px-2 py-0.5 text-[10.5px]"
                                  style={{ color: status.color, background: `color-mix(in srgb, ${status.color} 12%, transparent)` }}
                                >
                                  {status.label}
                                </span>
                              ) : null}
                            </div>
                            {onSlot ? <span className="text-[10.5px] font-semibold text-accent">در این جایگاه موجود است</span> : null}
                          </div>

                          <div className="flex flex-none items-center gap-1">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => void toggleVariants(p.id)}
                              className="cursor-pointer rounded-lg border border-line bg-elevated px-2 py-1 text-[11px] text-muted hover:text-ink"
                            >
                              تنوع‌ها {isExpanded ? "▴" : "▾"}
                            </button>
                            {slotItems.length > 0 ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleReplaceProduct(p)}
                                className="cursor-pointer rounded-lg border border-accent/40 bg-accent/15 px-2 py-1 text-[11.5px] font-semibold text-accent hover:bg-accent hover:text-on-accent disabled:opacity-40"
                              >
                                جایگزینی
                              </button>
                            ) : null}
                            <button
                              type="button"
                              disabled={busy || onSlot}
                              onClick={() => void handleAddProduct(p)}
                              className="cursor-pointer rounded-lg border border-line bg-elevated px-2 py-1 text-[11.5px] font-semibold text-ink hover:border-accent hover:text-accent disabled:opacity-40"
                            >
                              + افزودن
                            </button>
                          </div>
                        </div>

                        {/* Collapsible variants dropdown */}
                        {isExpanded ? (
                          <div className="flex flex-col gap-1 border-t border-line/60 bg-elevated/40 px-3 py-2 ps-6">
                            {isLoadingVar ? (
                              <span className="text-[11.5px] text-muted">در حال دریافت تنوع‌ها...</span>
                            ) : variants.length ? (
                              variants.map((v) => {
                                const varOnSlot = slotItems.some((item) => item.id === p.id && item.variant_id === v.id);
                                return (
                                  <div
                                    key={v.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-line/60 bg-surface px-2.5 py-1.5 text-xs"
                                  >
                                    <span className="min-w-0 truncate text-ink">{toFaDigits(v.label)}</span>
                                    <div className="flex flex-none items-center gap-1">
                                      {slotItems.length > 0 ? (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => void handleReplaceProduct(p, v)}
                                          className="cursor-pointer rounded-md border border-accent/40 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent hover:bg-accent hover:text-on-accent disabled:opacity-40"
                                        >
                                          جایگزینی
                                        </button>
                                      ) : null}
                                      <button
                                        type="button"
                                        disabled={busy || varOnSlot}
                                        onClick={() => void handleAddProduct(p, v)}
                                        className="cursor-pointer rounded-md border border-line bg-elevated px-2 py-0.5 text-[11px] font-semibold text-ink hover:border-accent hover:text-accent disabled:opacity-40"
                                      >
                                        + افزودن
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <span className="text-[11.5px] text-muted">تنوعی برای این کالا ثبت نشده است.</span>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  {results && !results.items.length ? (
                    <span className="px-2 py-4 text-center text-[12.5px] text-muted">کالایی پیدا نشد.</span>
                  ) : null}

                  {results && results.page < results.pages ? (
                    <button
                      type="button"
                      onClick={() => void loadMore()}
                      className="min-h-8 cursor-pointer rounded-[10px] border border-line bg-transparent text-[12px] text-muted hover:text-ink"
                    >
                      کالاهای بیشتر
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {error ? (
              <span role="alert" className="text-[12.5px] text-rose">
                {error}
              </span>
            ) : null}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
            <span>
              {readOnly
                ? "روی هر جایگاه بزنید تا کالاهایش دیده شود."
                : "تغییرها همان لحظه خودکار ذخیره می‌شوند."}
            </span>
            {!readOnly && slotSaveStatus && slotSaveStatus.status !== "idle" ? (
              <span
                role="status"
                className={
                  slotSaveStatus.status === "saved"
                    ? "text-sage"
                    : slotSaveStatus.status === "error"
                      ? "text-warning"
                      : "text-muted"
                }
              >
                · {SAVE_TEXT[slotSaveStatus.status]}
              </span>
            ) : null}
            {!readOnly && slotSaveStatus?.status === "error" && onRetrySave ? (
              <button
                type="button"
                onClick={onRetrySave}
                className="cursor-pointer rounded-lg border border-line bg-elevated px-2 py-0.5 text-[11px] text-ink hover:bg-hover"
              >
                تلاش دوباره
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[34px] cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[13px] font-semibold text-on-accent"
          >
            تمام
          </button>
        </div>
      </div>
    </div>
  );
}
