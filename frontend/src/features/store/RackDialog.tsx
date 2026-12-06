/** Rack popup: the rack drawn from its template (line: spine and pieces; hub: top view with a button per step), its slots
 * (each holding 0..N side-by-side products), and (for edit roles) product search. A bottom sheet on phones. */
import { useCallback, useEffect, useRef, useState } from "react";
import { toEnDigits, toFaDigits } from "../../lib/dates";
import { storeMapService, type SlotUpdate } from "../../services/storeMap";
import { STATUS } from "../products/display";
import { SAVE_TEXT, type SaveStatus } from "./autosave";
import { conicColors, elementLabel, elements, firstEmpty, inkOn, placed, placedProducts, slotFor, slotProducts, type Element } from "./geometry";
import type { MapProduct, Rack, Template } from "./types";

type Props = {
  rack: Rack;
  template: Template;
  readOnly: boolean;
  layoutDateLabel?: string;
  plannedProduct?: MapProduct | null;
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

function Swatch({ product, size = 26 }: { product: MapProduct | null; size?: number }) {
  return (
    <span className="flex-none rounded-[7px]" style={{ width: size, height: size, ...(product ? { background: product.color ?? "var(--accent)", border: "1px solid var(--border)" } : { border: "1px dashed var(--text-faint)" }) }} />
  );
}


type PickElement = (key: string, productId?: number) => void;

function LineDrawing({ rack, t, selected, setSelected, readOnly }: { rack: Rack; t: Template; selected: string | null; setSelected: PickElement; readOnly: boolean }) {
  const len = t.length_cm || 1;
  return (
    <div className="absolute inset-y-[18px] left-11 right-11">
      <span aria-hidden="true" className="absolute inset-x-0 top-[calc(50%-2px)] h-1 rounded-sm" style={{ background: "var(--map-spine)" }} />
      {elements(t).map((el) => {
        const p = el.piece!;
        const items = slotProducts(slotFor(rack, el));
        const has = items.length > 0;
        const on = el.key === selected;
        const a0 = (p.offset_cm / len) * 100, w = p.kind === "full" ? ((p.length_cm ?? 0) / len) * 100 : 0;
        const vert = p.side === "a" ? { top: 0, bottom: "calc(50% + 4px)" } : { top: "calc(50% + 4px)", bottom: 0 };
        const names = items.map((x) => toFaDigits(x.title)).join(" / ");
        return (
          <button key={el.key} type="button" aria-pressed={on} aria-label={`${elementLabel(el)}، ${has ? names : "خالی"}`}
            title={has ? names : undefined} onClick={(event) => {
              const productId = (event.target as HTMLElement).closest("[data-product-id]")?.getAttribute("data-product-id");
              setSelected(el.key, productId ? Number(productId) : undefined);
            }}
            className="absolute flex cursor-pointer items-center justify-center overflow-hidden p-0 font-[inherit] text-inherit"
            style={p.kind === "full"
              ? { ...vert, right: `${a0}%`, width: `${w}%`, borderRadius: 8, boxSizing: "border-box", border: `2px ${has ? "solid" : "dashed"} ${on ? "var(--accent)" : has ? "var(--text-secondary)" : "var(--text-faint)"}`,
                background: "transparent", boxShadow: on ? "0 0 0 4px color-mix(in srgb, var(--accent) 25%, transparent)" : undefined }
              : { ...vert, right: `calc(${a0}% - 34px)`, width: 68, border: 0, borderRadius: 8, background: on ? "color-mix(in srgb, var(--accent) 15%, transparent)" : "transparent" }}>
            {p.kind === "half" ? (
              <span aria-hidden="true" className="absolute inset-y-0 left-[calc(50%-2px)] flex w-1 flex-col overflow-hidden rounded-sm">
                {has ? items.map((item) => (
                  <span key={item.id} className="flex-1" style={{ background: on ? "var(--accent)" : item.color ?? "var(--accent)" }} />
                )) : <span className="flex-1" style={{ background: on ? "var(--accent)" : "var(--text-faint)" }} />}
              </span>
            ) : null}
            {p.kind === "full" && has ? (
              <span dir="rtl" className="flex h-full w-full items-stretch">
                {items.map((item, idx) => (
                  <span
                    key={item.id}
                    data-product-id={item.id}
                    className="flex min-w-0 flex-1 items-center justify-center px-1"
                    style={{
                      background: `color-mix(in srgb, ${item.color ?? "var(--accent)"} 38%, transparent)`,
                      borderInlineEnd: idx < items.length - 1 ? "1px solid rgba(255,255,255,.35)" : undefined,
                    }}
                  >
                    <span className="truncate text-xs font-semibold text-ink">{toFaDigits(item.short_code)}</span>
                  </span>
                ))}
              </span>
            ) : (
              <span className={`relative block truncate px-1.5 text-xs font-semibold ${has ? "text-ink" : "text-muted"} ${p.kind === "half" ? "rounded-md" : ""}`}
                style={p.kind === "half" ? { background: "var(--map-chip)" } : undefined}>
                {has ? items.map((item, index) => (
                  <span key={item.id} data-product-id={item.id}>{index > 0 ? " · " : ""}{toFaDigits(item.short_code)}</span>
                )) : readOnly ? "خالی" : "+ کالا"}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function HubDrawing({ rack, t, selected, setSelected, readOnly }: { rack: Rack; t: Template; selected: string | null; setSelected: PickElement; readOnly: boolean }) {
  const mk = 100 / Math.max(30, ...t.arms.map((a) => a.length_cm));
  return (
    <div dir="ltr" className="absolute left-1/2 top-1/2 h-0 w-0">
      {t.arms.map((arm, i) => {
        const deg = arm.angle_deg + rack.rotation, c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
        const gap = (arm.length_cm * mk - 14) / arm.steps;
        return (
          <span key={arm.key}>
            <span aria-hidden="true" className="absolute left-0 top-[-2px] h-1 rounded-sm" style={{ width: arm.length_cm * mk, background: "var(--map-spine)", transformOrigin: "0 50%", transform: `rotate(${-deg}deg)` }} />
            <span className="absolute h-5 w-5 rounded-full bg-elevated text-center text-[11px] font-bold leading-5 text-muted"
              style={{ left: c * (arm.length_cm * mk + 16), top: -s * (arm.length_cm * mk + 16), transform: "translate(-50%, -50%)" }}>
              {toFaDigits(i + 1)}
            </span>
            {Array.from({ length: arm.steps }, (_, step) => {
              const el: Element = { key: `${arm.key}:${step}`, arm, armIndex: i, step };
              const items = slotProducts(slotFor(rack, el));
              const has = items.length > 0;
              const on = el.key === selected;
              const r = 14 + gap * (step + 0.5), off = gap < 32 ? (step % 2 ? 1 : -1) * 26 : 0;
              const names = items.map((x) => toFaDigits(x.title)).join(" / ");
              return (
                <button key={step} type="button" aria-pressed={on} onClick={(event) => {
                  const productId = (event.target as HTMLElement).closest("[data-product-id]")?.getAttribute("data-product-id");
                  setSelected(el.key, productId ? Number(productId) : undefined);
                }}
                  aria-label={`بازوی ${toFaDigits(i + 1)}، پله ${toFaDigits(step + 1)}، ${has ? names : "خالی"}`}
                  title={has ? names : undefined}
                  className="absolute z-[2] h-[26px] min-w-[40px] max-w-[120px] cursor-pointer rounded-lg px-[7px] font-[inherit] text-[11.5px] font-bold"
                  style={{ left: c * r + s * off, top: -s * r + c * off, transform: "translate(-50%, -50%)", boxSizing: "border-box",
                    background: has ? conicColors(items, "var(--accent)") : "var(--elevated)",
                    color: items.length === 1 ? inkOn(items[0].color) : "var(--text-secondary)",
                    border: `2px ${has ? "solid" : "dashed"} ${on ? "var(--accent)" : has ? "color-mix(in srgb, var(--text) 25%, transparent)" : "var(--text-faint)"}`,
                    boxShadow: on ? "0 0 0 4px color-mix(in srgb, var(--accent) 30%, transparent)" : undefined }}>
                  {items.length >= 2 ? (
                    <span className="block truncate rounded bg-[var(--map-chip)] px-1 text-[10.5px] text-ink">
                      {items.map((item, index) => <span key={item.id} data-product-id={item.id}>{index > 0 ? " · " : ""}{toFaDigits(item.short_code)}</span>)}
                    </span>
                  ) : items.length === 1 ? toFaDigits(items[0].short_code) : readOnly ? "خالی" : "+"}
                </button>
              );
            })}
          </span>
        );
      })}
      <span aria-hidden="true" className="absolute -left-[7px] -top-[7px] h-3.5 w-3.5 rounded-full" style={{ background: "var(--map-spine)", border: "3px solid var(--map-floor)", boxSizing: "border-box" }} />
    </div>
  );
}

export function RackDialog({
  rack,
  template: t,
  readOnly,
  layoutDateLabel,
  plannedProduct,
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
  const [q, setQ] = useState("");
  const [picker, setPicker] = useState<{ slotId: number; oldProduct?: MapProduct; nextProduct?: MapProduct } | null>(() => {
    const element = elements(t).find((item) => item.key === selected);
    const initialSlot = element ? slotFor(rack, element) : undefined;
    const items = slotProducts(initialSlot);
    return !readOnly && initialSlot && (plannedProduct || items.length <= 1)
      ? { slotId: initialSlot.id, oldProduct: items.length === 1 ? items[0] : undefined, nextProduct: plannedProduct ?? undefined }
      : null;
  });
  const [deleteSlotId, setDeleteSlotId] = useState<number | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [results, setResults] = useState<{ items: MapProduct[]; page: number; pages: number } | null>(null);
  const [error, setError] = useState("");
  const [draftCode, setDraftCode] = useState(rack.code);
  const [draftLineId, setDraftLineId] = useState<number | null>(rack.commission_line_id ?? null);
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSaved, setMetaSaved] = useState(false);
  const metaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pickerTriggerRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const draftCodeRef = useRef(rack.code);
  const draftLineIdRef = useRef<number | null>(rack.commission_line_id ?? null);
  const savedRackRef = useRef({ id: rack.id, code: rack.code, lineId: rack.commission_line_id ?? null });
  const els = elements(t);
  const el = els.find((e) => e.key === selected) ?? null;
  const slot = el ? slotFor(rack, el) : undefined;
  const slotItems = slotProducts(slot);
  const activePicker = !readOnly && picker?.slotId === slot?.id ? picker : null;
  const canSearch = Boolean(activePicker);
  const deleting = !readOnly && deleteSlotId !== null && deleteSlotId === slot?.id;
  const pickerSlotId = activePicker?.slotId;
  const pickerProductId = activePicker?.oldProduct?.id;
  const [total, filled] = placed(rack, t);
  const totalItems = placedProducts(rack);

  useEffect(() => {
    setSelected(initialElementKey ?? firstEmpty(rack, t));
  }, [rack.key, initialElementKey]);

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

  const saveMeta = useCallback(async (nextCode = draftCodeRef.current, nextLineId = draftLineIdRef.current) => {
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
      await onUpdateRackMeta(rack.id, {
        code: trimmed,
        commission_line_id: nextLineId,
      });
      setMetaSaved(true);
    } catch (err) {
      setError((err as Error).message || "ذخیره مشخصات رگال انجام نشد.");
    } finally {
      setSavingMeta(false);
    }
  }, [onUpdateRackMeta, rack.id, rack.code, rack.commission_line_id]);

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
      if (e.key !== "Escape") return;
      if (canSearch || deleting) {
        e.preventDefault();
        setPicker(null);
        setDeleteSlotId(null);
        pickerTriggerRef.current?.focus();
      } else {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSearch, deleting, handleClose]);

  useEffect(() => {
    if (!canSearch) return;
    let alive = true;
    const timer = setTimeout(() => {
      storeMapService.products(q.trim(), 1)
        .then((page) => alive && setResults({ items: page.results, page: page.page, pages: page.pages }))
        .catch(() => alive && setResults({ items: [], page: 1, pages: 1 }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, canSearch, pickerSlotId, pickerProductId]);

  const more = async () => {
    if (!results || results.page >= results.pages) return;
    try {
      const page = await storeMapService.products(q.trim(), results.page + 1);
      setResults((current) => current === results
        ? { items: [...results.items, ...page.results], page: page.page, pages: page.pages }
        : current);
    } catch (err) {
      setError((err as Error).message || "دریافت کالاهای بیشتر انجام نشد.");
    }
  };

  const runUpdate = async (update: SlotUpdate, optimisticProduct?: MapProduct | null, clearSearch = false) => {
    if (!el || !slot) return;
    setError("");
    if (clearSearch) setQ("");
    try {
      await onUpdateSlot(slot.id, update, optimisticProduct);
    } catch (err) {
      setError((err as Error).message || "ذخیره نشد؛ دوباره امتحان کنید.");
    }
  };

  const openPicker = (slotId: number, oldProduct?: MapProduct, nextProduct = plannedProduct ?? undefined) => {
    pickerTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQ("");
    setResults(null);
    setError("");
    setDeleteSlotId(null);
    setPicker({ slotId, oldProduct, nextProduct });
  };

  const confirmReplacement = async (nextProduct: MapProduct, confirmedUpcomingId?: number) => {
    const oldProduct = activePicker?.oldProduct;
    if (!slot || !oldProduct || replacing || slotSaveStatus?.status === "saving") return;
    if (!slotItems.some((p) => p.id === oldProduct.id) || slotItems.some((p) => p.id === nextProduct.id)) return;
    const product_ids = slotItems.map((p) => p.id === oldProduct.id ? nextProduct.id : p.id);
    setReplacing(true);
    setPicker(null);
    try {
      setError("");
      await onUpdateSlot(slot.id, { product_ids, confirmed_upcoming_id: confirmedUpcomingId }, nextProduct);
    } catch (err) {
      setError((err as Error).message || "ذخیره نشد؛ دوباره امتحان کنید.");
    } finally {
      setReplacing(false);
    }
  };

  const selectElement: PickElement = (key, productId) => {
    setSelected(key);
    setDeleteSlotId(null);
    const element = els.find((item) => item.key === key);
    const target = element ? slotFor(rack, element) : undefined;
    const items = slotProducts(target);
    const product = productId === undefined && items.length === 1 ? items[0] : items.find((item) => item.id === productId);
    if (!readOnly && !replacing && target && (product || plannedProduct || items.length === 0)) {
      if (activePicker?.slotId === target.id && activePicker.oldProduct?.id === product?.id) {
        searchRef.current?.focus();
      } else {
        openPicker(target.id, product);
      }
    } else {
      setPicker(null);
    }
  };

  const normalizedCode = toEnDigits(q.trim()).replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  const exactMatches = results?.pages === 1 ? results.items.filter((item) => item.short_code === normalizedCode) : [];
  const exactProduct = normalizedCode && exactMatches.length === 1 ? exactMatches[0] : undefined;

  const applyPickerProduct = (product: MapProduct, confirmedInDialog = false) => {
    if (!activePicker || replacing || slotSaveStatus?.status === "saving" || slotItems.some((item) => item.id === product.id)) return;
    const upcoming = upcomingIds?.has(product.id);
    if (upcoming && !confirmedInDialog && !window.confirm(`«${toFaDigits(product.title)}» روی رگال قرار می‌گیرد و از فهرست به‌زودیِ این فروشگاه خارج می‌شود. تأیید می‌کنید؟`)) return;
    const confirmedUpcomingId = upcoming ? product.id : undefined;
    if (activePicker.oldProduct) {
      void confirmReplacement(product, confirmedUpcomingId);
    } else {
      setPicker(null);
      void runUpdate({ action: "add", product_id: product.id, confirmed_upcoming_id: confirmedUpcomingId }, product);
    }
    pickerTriggerRef.current?.focus();
  };

  const metaDirty =
    draftCode.trim() !== rack.code || draftLineId !== (rack.commission_line_id ?? null);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-5 backdrop-blur-[3px] max-sm:items-end max-sm:p-0" onClick={handleClose}>
      <div role="dialog" aria-modal="true" aria-label={`کالاهای رگال ${rack.code}`} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100vh-40px)] w-[min(860px,100%)] flex-col gap-3.5 overflow-auto rounded-[20px] border border-line bg-surface px-5 py-[18px] shadow-soft max-sm:max-h-[88vh] max-sm:rounded-b-none max-sm:px-3.5 max-sm:pb-5 max-sm:pt-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-[3px]">
            <h2 className="m-0 text-lg font-extrabold text-ink">کالاهای رگال {rack.code}</h2>
            <span className="text-[12.5px] text-muted">
              {t.name}
              {rack.commission_line_name ? ` · دسته: ${rack.commission_line_name}` : ""}
              {` · ${toFaDigits(filled)} از ${toFaDigits(total)} جایگاه`}
              {totalItems > 0 ? ` (${toFaDigits(totalItems)} کالا)` : ""}
              {layoutDateLabel ? ` · ${layoutDateLabel}` : ""}
            </span>
          </div>
          <button type="button" aria-label="بستن" onClick={handleClose} className="h-[34px] w-[34px] flex-none cursor-pointer rounded-lg border border-line bg-transparent text-[15px] text-muted hover:text-ink">✕</button>
        </div>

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

        {!readOnly ? (
          <div className="flex flex-col gap-2">
            <div role="group" aria-label="اقدام روی جایگاه انتخاب‌شده" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={Boolean(activePicker && !activePicker.oldProduct)}
                disabled={!slot || replacing} onClick={() => {
                  if (activePicker && !activePicker.oldProduct) searchRef.current?.focus();
                  else if (slot) openPicker(slot.id);
                }}
                className="min-h-9 rounded-[10px] border border-line px-3 text-[13px] text-ink aria-pressed:border-accent aria-pressed:bg-accent/10 disabled:opacity-40">
                رگال کردن
              </button>
              <button type="button" aria-pressed={!deleting && Boolean(activePicker?.oldProduct || (!activePicker && slotItems.length))}
                disabled={!slotItems.length || replacing} onClick={() => {
                  if (!slot) return;
                  if (activePicker?.oldProduct) {
                    searchRef.current?.focus();
                  } else if (slotItems.length === 1) {
                    openPicker(slot.id, slotItems[0]);
                  } else {
                    setPicker(null);
                    setDeleteSlotId(null);
                  }
                }}
                className="min-h-9 rounded-[10px] border border-line px-3 text-[13px] text-ink aria-pressed:border-accent aria-pressed:bg-accent/10 disabled:opacity-40">
                تعویض
              </button>
              <button type="button" aria-pressed={deleting} disabled={!slotItems.length || replacing}
                onClick={(event) => {
                  if (!slot) return;
                  pickerTriggerRef.current = event.currentTarget;
                  setPicker(null);
                  setDeleteSlotId(slot.id);
                }}
                className="min-h-9 rounded-[10px] border border-line px-3 text-[13px] text-rose aria-pressed:border-rose aria-pressed:bg-rose/10 disabled:opacity-40">
                حذف
              </button>
            </div>
            <p className="m-0 rounded-[10px] bg-accent/10 px-3 py-2 text-[13px] font-bold text-ink">
              برای تعویض سریع، رو رگال کلیک کنید ، کد جدید را تایپ و اینتر کنید.
            </p>
          </div>
        ) : null}

        {/* flex: none — the drawing never shrinks when the sheet is short */}
        <div className={`relative flex-none overflow-hidden rounded-[14px] border border-line ${t.kind === "hub" ? "h-[260px] max-sm:h-[250px]" : "h-[190px] max-sm:h-[150px]"}`} style={{ background: "var(--map-floor)" }}>
          {t.kind === "hub"
            ? <HubDrawing rack={rack} t={t} selected={selected} setSelected={selectElement} readOnly={readOnly} />
            : <LineDrawing rack={rack} t={t} selected={selected} setSelected={selectElement} readOnly={readOnly} />}
        </div>

        <div>
          {!el ? null : (
            <div className="flex flex-col gap-2 rounded-[14px] border border-accent/25 p-3" style={{ background: "var(--map-floor)" }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-muted">
                  {deleting ? `کالای موردنظر برای حذف از ${elementLabel(el)} را انتخاب کنید`
                    : slotItems.length ? `کالاهای ${elementLabel(el)}` : `${readOnly ? "کالاهای " : "افزودن کالا به "}${elementLabel(el)}`}
                </span>
                {slotItems.length >= 2 && deleting && !replacing ? (
                  <button type="button" disabled={slotSaveStatus?.status === "saving"} onClick={() => {
                    setDeleteSlotId(null);
                    void runUpdate({ product_ids: [] });
                  }}
                    className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] text-muted hover:text-rose">
                    پاک کردن همه
                  </button>
                ) : null}
              </div>

              {!slot ? (
                <span className="text-[12.5px] text-warning">این جایگاه هنوز ذخیره نشده است؛ چند لحظه صبر کنید.</span>
              ) : (
                <>
                  {slotItems.length ? (
                    <div className="flex flex-col gap-1.5">
                      {slotItems.map((p) => (
                        <div key={p.id} className="flex items-start justify-between gap-2 rounded-[10px] bg-accent/10 px-2.5 py-2">
                          <span className="flex min-w-0 items-start gap-2">
                            <span className="mt-0.5"><Swatch product={p} size={16} /></span>
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <b className="break-words text-[13px] leading-5 text-ink">{toFaDigits(p.title)}</b>
                              <span className="text-[11.5px] text-muted">کد {toFaDigits(p.short_code)}</span>
                            </span>
                          </span>
                          {readOnly || canSearch ? null : (
                            <div className="flex flex-wrap gap-1">
                            {!deleting ? <button type="button" onClick={() => openPicker(slot.id, p)} disabled={replacing}
                              className="min-h-7 rounded-[10px] border border-line px-2.5 text-[12px] font-semibold text-accent disabled:opacity-50">
                              تعویض کالا
                            </button> : null}
                            {deleting ? <button type="button" disabled={replacing || slotSaveStatus?.status === "saving"} onClick={() => {
                              setDeleteSlotId(null);
                              void runUpdate({ action: "remove", product_id: p.id });
                            }}
                              className="min-h-7 flex-none cursor-pointer rounded-[10px] border border-line bg-transparent px-2.5 text-[12px] text-muted hover:text-rose">
                              حذف کالا
                            </button> : null}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : readOnly ? (
                    <span className="px-1 py-2 text-[12.5px] text-faint">این جایگاه خالی است.</span>
                  ) : null}

                  {activePicker ? (
                    <>
                      {activePicker.oldProduct ? <p className="m-0 text-[13px] text-ink">کالای فعلی · {toFaDigits(activePicker.oldProduct.title)}</p> : null}
                      <input key={`${pickerSlotId}:${pickerProductId ?? "add"}`} ref={searchRef} autoFocus type="search" value={q} onKeyDown={(e) => {
                        if (e.key !== "Enter" || e.nativeEvent.isComposing || e.repeat) return;
                        e.preventDefault();
                        const product = activePicker.nextProduct ?? exactProduct;
                        if (product) applyPickerProduct(product);
                      }} onChange={(e) => {
                        setQ(e.target.value);
                        setResults(null);
                        setPicker({ ...activePicker, nextProduct: undefined });
                      }} placeholder="کد یا نام کالا" aria-label="جستجوی کالا"
                        className="min-h-9 rounded-[10px] border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-accent" />
                      <div className="flex max-h-[260px] flex-col gap-1 overflow-y-auto">
                        {(results?.items ?? []).map((p) => {
                          const on = slotItems.some((item) => item.id === p.id);
                          const highlighted = p.id === (activePicker.nextProduct ?? exactProduct)?.id;
                          const status = p.status ? STATUS[p.status] : null;
                          return (
                            <button key={p.id} type="button" disabled={on} aria-pressed={highlighted}
                              onClick={() => {
                                if (activePicker.oldProduct || upcomingIds?.has(p.id)) {
                                  setPicker({ ...activePicker, nextProduct: p });
                                  searchRef.current?.focus();
                                } else {
                                  applyPickerProduct(p);
                                }
                              }}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-2.5 py-2 text-start font-[inherit] text-inherit ${on || highlighted ? "border-accent/50 bg-accent/15" : "border-transparent bg-transparent hover:bg-hover"}`}>
                              <Swatch product={p} size={30} />
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="break-words text-[13px] leading-5 text-ink">{toFaDigits(p.title)}</span>
                                <span className="text-[11.5px] text-muted">کد {toFaDigits(p.short_code)}</span>
                              </span>
                              <span className="flex flex-none flex-col items-end gap-1">
                                {status ? <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ color: status.color, background: `color-mix(in srgb, ${status.color} 12%, transparent)` }}>{status.label}</span> : null}
                                {on ? <span className="text-[11px] font-semibold text-accent">روی جایگاه ✓</span> : null}
                              </span>
                            </button>
                          );
                        })}
                        {results && !results.items.length ? <span className="px-1 py-2.5 text-[12.5px] text-muted">کالایی پیدا نشد.</span> : null}
                        {results && results.page < results.pages ? (
                          <button type="button" onClick={more} className="min-h-8 cursor-pointer rounded-[10px] border border-line bg-transparent text-[12.5px] text-muted hover:text-ink">کالاهای بیشتر</button>
                        ) : null}
                      </div>
                      {exactProduct && !slotItems.some((item) => item.id === exactProduct.id) ? <p className="m-0 text-[12px] text-muted">برای ثبت کد دقیق Enter بزنید.</p> : null}
                      {activePicker.nextProduct ? <p aria-live="polite" className="m-0 text-[13px] text-ink">{activePicker.oldProduct ? "کالای جایگزین" : "کالا برای رگال کردن"} · {toFaDigits(activePicker.nextProduct.title)}</p> : null}
                      {activePicker.nextProduct && upcomingIds?.has(activePicker.nextProduct.id) ? (
                        <p className="m-0 rounded-lg bg-warning/10 px-2 py-1 text-[13px] text-ink">
                          پس از ثبت روی این رگال، کالا از فهرست «به‌زودیِ این فروشگاه» خارج می‌شود.
                        </p>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        {activePicker.oldProduct || activePicker.nextProduct ? (
                          <button type="button" disabled={!activePicker.nextProduct || replacing || slotSaveStatus?.status === "saving"}
                            onClick={() => { if (activePicker.nextProduct) applyPickerProduct(activePicker.nextProduct, true); }} className="min-h-9 rounded-[10px] bg-accent px-3 text-[13px] font-semibold text-on-accent disabled:opacity-50">
                            {activePicker.oldProduct ? "تأیید جایگزینی" : "رگال کردن"}
                          </button>
                        ) : null}
                        <button type="button" onClick={() => setPicker(null)} className="min-h-9 rounded-[10px] border border-line px-3 text-[13px] text-muted">
                          {activePicker.oldProduct ? "انصراف" : "بستن جستجو"}
                        </button>
                      </div>
                    </>
                  ) : null}
                </>
              )}
              {error ? <span role="alert" className="text-[12.5px] text-rose">{error}</span> : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
            <span>
              {readOnly ? "روی هر جایگاه یا کالا بزنید تا جزئیاتش دیده شود." : "تغییرها همان لحظه خودکار ذخیره می‌شوند. می‌توانید چند کالا کنار هم در یک جایگاه اضافه کنید."}
            </span>
            {!readOnly && slotSaveStatus && slotSaveStatus.status !== "idle" ? (
              <span role="status" className={slotSaveStatus.status === "saved" ? "text-sage" : slotSaveStatus.status === "error" ? "text-warning" : "text-muted"}>
                · {SAVE_TEXT[slotSaveStatus.status]}
              </span>
            ) : null}
            {!readOnly && slotSaveStatus?.status === "error" && onRetrySave ? (
              <button type="button" onClick={onRetrySave} className="cursor-pointer rounded-lg border border-line bg-elevated px-2 py-0.5 text-[11px] text-ink hover:bg-hover">
                تلاش دوباره
              </button>
            ) : null}
          </div>
          <button type="button" onClick={handleClose} className="min-h-[34px] cursor-pointer rounded-[10px] border-0 bg-accent px-3.5 text-[13px] font-semibold text-on-accent">تمام</button>
        </div>
      </div>
    </div>
  );
}
