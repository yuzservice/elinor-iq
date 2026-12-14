/** «فروشگاه»: «چیدمان فروشگاه» (every allowed role; products for edit roles), «طراحی نقشه» and «قالب رگال‌ها» (super admin).
 * The designer and the template editor autosave through one queue and share the layout version (one 409 flow). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { JalaliDateField, JalaliRangeField } from "../components/JalaliDatePicker";
import { formatJalali, toEnDigits, toFaDigits, todayIso } from "../lib/dates";
import { StoreSubNav } from "../features/store/StoreSubNav";
import { storeMapService, type SlotUpdate } from "../services/storeMap";
import { Autosave, SAVE_TEXT, createSerial, type SaveStatus, type VersionRef } from "../features/store/autosave";
import { Board, doorEdge, type RackTool } from "../features/store/Board";
import { HistoryPanel } from "../features/store/HistoryPanel";
import { RackCategoriesPanel } from "../features/store/RackCategoriesPanel";
import { RackDialog } from "../features/store/RackDialog";
import { LayoutPlanningPanel } from "../features/store/LayoutPlanningPanel";
import { TemplateMini, TemplatesPanel, templateMeta } from "../features/store/TemplatesPanel";
import {
  STORE_MAX, STORE_MIN, ZOOM, applyCreated, applyTemplateResult, byId, clampRack, copyRack, findRacks, fitZoom, fromServer, newRack, nextRotation, overlapping,
  placed, placedProducts, slotProducts, templateFromServer, toDoc, toTemplateDoc,
} from "../features/store/geometry";
import type { Access, DoorSide, HistoryRevision, Layout, MapProduct, Slot, Template } from "../features/store/types";

const BRANCH = "SARI";
const BRANCH_LABEL = "ساری";
const GHOST = "min-h-8 cursor-pointer rounded-[10px] border border-line bg-transparent px-3 text-[12.5px] text-muted hover:text-ink disabled:opacity-35";
const DOOR_SIDES: [DoorSide, string][] = [["right", "راست"], ["left", "چپ"], ["top", "بالا"], ["bottom", "پایین"]];
const STATUS_COLOR: Record<SaveStatus, string> = { saved: "text-sage", saving: "text-muted", dirty: "text-muted", error: "text-warning", conflict: "text-rose", idle: "text-muted" };

type Saver = Pick<Autosave<never>, "change" | "flush" | "unsaved" | "status" | "dispose">;

const initialZoom = () => (typeof window !== "undefined" && window.innerWidth < 700 ? ZOOM.mobile : ZOOM.desktop);
const isMobileDevice = () => typeof window !== "undefined" && (window.innerWidth < 1024 || window.matchMedia?.("(pointer: coarse)").matches);
const isPortraitView = () => typeof window !== "undefined" && window.innerHeight > window.innerWidth;
const meters = (cm: number) => toFaDigits(String(cm / 100).replace(".", "٫"));

function Tabs({ design, edit }: { design: boolean; edit: boolean }) {
  const tab = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-[34px] items-center whitespace-nowrap rounded-[10px] px-3.5 text-[13px] no-underline ${isActive ? "bg-accent/15 font-semibold text-ink" : "text-muted hover:text-ink"}`;
  const badge = <span className="ms-1.5 rounded-full bg-warning/15 px-[7px] py-px text-[10.5px] text-warning">فقط مدیر</span>;
  return (
    <nav aria-label="فروشگاه" className="flex gap-1 overflow-x-auto rounded-[14px] border border-line bg-surface p-1.5">
      <NavLink to="/store" end className={tab}>چیدمان فروشگاه</NavLink>
      {edit ? <NavLink to="/store/categories" className={tab}>دسته‌بندی رگال‌ها و محصولات</NavLink> : null}
      {design ? <NavLink to="/store/design" className={tab}>طراحی نقشه{badge}</NavLink> : null}
      {design ? <NavLink to="/store/templates" className={tab}>قالب رگال‌ها{badge}</NavLink> : null}
    </nav>
  );
}

function SaveState({ status, onRetry }: { status: { status: SaveStatus; message?: string }; onRetry: () => void }) {
  return (
    <>
      <span role="status" className={`text-[11.5px] ${STATUS_COLOR[status.status]}`}>{SAVE_TEXT[status.status]}</span>
      {status.status === "error" ? <button type="button" className={GHOST} onClick={onRetry}>تلاش دوباره</button> : null}
      {status.status === "conflict" ? (
        <>
          <span className="text-[11.5px] text-rose">{status.message}</span>
          <button type="button" className={GHOST} onClick={() => window.location.reload()}>بارگیری دوباره</button>
        </>
      ) : null}
    </>
  );
}

export function StorePage() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const access = (user?.store_map ?? null) as Access | null;
  const view =
    access !== "view" && pathname.startsWith("/store/categories")
      ? "categories"
      : access === "design" && pathname.startsWith("/store/design")
        ? "design"
        : access === "design" && pathname.startsWith("/store/templates")
          ? "templates"
          : "map";
  const [layout, setLayout] = useState<Layout | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [zoom, setZoom] = useState(initialZoom);
  const [codesOn, setCodesOn] = useState(true);
  const [find, setFind] = useState("");
  const [hitIndex, setHitIndex] = useState(0);
  const [immersive, setImmersive] = useState(isMobileDevice);
  const [portrait, setPortrait] = useState(isPortraitView);
  const [portraitHintDismissed, setPortraitHintDismissed] = useState(false);
  const [open, setOpen] = useState<{ key: string; elKey?: string | null } | null>(null);
  const [upcoming, setUpcoming] = useState<MapProduct[]>([]);
  const [upcomingError, setUpcomingError] = useState("");
  const [plannedProduct, setPlannedProduct] = useState<MapProduct | null>(null);
  const [planningHits, setPlanningHits] = useState<string[]>([]);
  const slotQueueRef = useRef(new Map<number, Promise<void>>());
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [retemplateKey, setRetemplateKey] = useState<string | null>(null);
  const [layoutStatus, setLayoutStatus] = useState<{ status: SaveStatus; message?: string }>({ status: "idle" });
  const [templateStatus, setTemplateStatus] = useState<{ status: SaveStatus; message?: string }>({ status: "idle" });
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyDate, setHistoryDate] = useState("");
  const [historyTime, setHistoryTime] = useState("09:00");
  const [previewAt, setPreviewAt] = useState<string | null>(null);
  const planningEnabled = view === "map" && (access === "edit" || access === "design") && !historyDate && !previewAt;
  const [reportRange, setReportRange] = useState({ from: "", to: "" });
  const [reportError, setReportError] = useState("");
  const [reportOpen, setReportOpen] = useState(true);
  const [revisions, setRevisions] = useState<HistoryRevision[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [slotSaveStatus, setSlotSaveStatus] = useState<{ status: SaveStatus; message?: string }>({ status: "idle" });
  const pendingSlotSavesRef = useRef(0);
  const pendingMetaSavesRef = useRef(0);
  const failedHistoricalRef = useRef<Record<number, { rackKey: string; atIso: string; items: { product_id: number; variant_id?: number | null }[] }>>({});
  const slotSerial = useRef(createSerial()).current;
  const [commissionLines, setCommissionLines] = useState<{ id: number; name: string }[]>([]);
  const layoutRef = useRef<Layout | null>(null);
  const boardViewportRef = useRef<HTMLDivElement>(null);
  const didAutoFitRef = useRef(false);
  const wasFullscreenRef = useRef(false);
  const version = useRef<VersionRef>({ current: null }).current;
  const serial = useRef(createSerial()).current;
  const dirtyTemplates = useRef(new Set<number>());
  const saversRef = useRef<{ layout: Saver; templates: Saver } | null>(null);

  const isImmersive = immersive && view === "map" && !!layout;

  const fitToScreen = useCallback(() => {
    const cur = layoutRef.current;
    const vp = boardViewportRef.current;
    if (!cur || !vp) return;
    setZoom(fitZoom(cur.width_cm, cur.height_cm, vp.clientWidth, vp.clientHeight));
  }, []);

  const enterLandscapeFullscreen = useCallback(async () => {
    setImmersive(true);
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) {
        await el.requestFullscreen();
        wasFullscreenRef.current = true;
      }
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (orientation?.lock) {
        await orientation.lock("landscape");
      }
    } catch {
      // iOS Safari or restricted webviews may reject fullscreen/orientation lock; immersive overlay still works.
    }
  }, []);

  const exitImmersive = useCallback(() => {
    setImmersive(false);
    wasFullscreenRef.current = false;
    try {
      const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
      orientation?.unlock?.();
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen();
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    const onResize = () => {
      const nextPortrait = isPortraitView();
      setPortrait((prev) => {
        if (prev && !nextPortrait && immersive && view === "map") {
          requestAnimationFrame(() => fitToScreen());
        }
        return nextPortrait;
      });
    };
    const onFsChange = () => {
      if (wasFullscreenRef.current && !document.fullscreenElement) {
        wasFullscreenRef.current = false;
        setImmersive(false);
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [fitToScreen, immersive, view]);

  useEffect(() => {
    if (!isImmersive || didAutoFitRef.current) return;
    didAutoFitRef.current = true;
    const id = requestAnimationFrame(() => fitToScreen());
    return () => cancelAnimationFrame(id);
  }, [fitToScreen, isImmersive]);

  const apply = useCallback((next: Layout | null) => {
    layoutRef.current = next;
    setLayout(next);
  }, []);

  const load = useCallback(async (at?: string) => {
    const data = await storeMapService.layout(BRANCH, at);
    const loaded = fromServer(data.layout);
    version.current = loaded?.version ?? null;
    apply(loaded);
    return loaded;
  }, [apply, version]);

  const loadHistory = useCallback(async (date?: string) => {
    setHistoryLoading(true);
    try {
      const res = await storeMapService.history(BRANCH, date || undefined);
      setRevisions(res.results);
    } catch {
      setRevisions([]);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const openHistoryPanel = useCallback(() => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) void loadHistory(historyDate);
  }, [historyDate, historyOpen, loadHistory]);

  const flushPendingSlots = useCallback(async () => {
    const queue = Array.from(slotQueueRef.current.values());
    if (queue.length) await Promise.allSettled(queue);
    const failedEntries = Object.entries(failedHistoricalRef.current);
    if (!failedEntries.length) return;
    setSlotSaveStatus({ status: "saving" });
    const byAt = new Map<string, { slot_id: number; items: { product_id: number; variant_id?: number | null }[] }[]>();
    for (const [sid, item] of failedEntries) {
      const list = byAt.get(item.atIso) ?? [];
      list.push({ slot_id: Number(sid), items: item.items });
      byAt.set(item.atIso, list);
    }
    try {
      for (const [atIso, slots] of byAt.entries()) {
        await slotSerial(() => storeMapService.saveHistorical(BRANCH, atIso, slots, true));
      }
      failedHistoricalRef.current = {};
      setSlotSaveStatus({ status: "saved" });
    } catch (err) {
      setSlotSaveStatus({ status: "error", message: (err as Error).message });
      throw err;
    }
  }, [slotSerial]);

  const selectHistoricalDate = useCallback(async (nextDate: string, nextTime = historyTime) => {
    await flushPendingSlots().catch(() => undefined);
    setHistoryDate(nextDate);
    setPreviewAt(null);
    failedHistoricalRef.current = {};
    setSlotSaveStatus({ status: "idle" });
    setMessage(null);
    if (!nextDate) {
      await load();
      if (historyOpen) void loadHistory();
      return;
    }
    const atIso = `${nextDate}T${nextTime || "09:00"}:00+03:30`;
    await load(atIso);
    if (historyOpen) void loadHistory(nextDate);
  }, [flushPendingSlots, historyOpen, historyTime, load, loadHistory]);

  const selectRevision = useCallback(async (at: string) => {
    await flushPendingSlots().catch(() => undefined);
    setPreviewAt(at);
    failedHistoricalRef.current = {};
    setSlotSaveStatus({ status: "idle" });
    await load(at);
  }, [flushPendingSlots, load]);

  const exitHistorical = useCallback(async () => {
    await flushPendingSlots().catch(() => undefined);
    setHistoryDate("");
    setPreviewAt(null);
    failedHistoricalRef.current = {};
    setSlotSaveStatus({ status: "idle" });
    setMessage(null);
    await load();
    if (historyOpen) void loadHistory();
  }, [flushPendingSlots, historyOpen, load, loadHistory]);

  useEffect(() => {
    let alive = true;
    load()
      .then((loaded) => alive && setSelected(loaded?.racks[0]?.key ?? null))
      .catch((err) => alive && setLoadError((err as Error).message))
      .finally(() => alive && setLoading(false));
    if (access && access !== "view") {
      storeMapService
        .commissionLines()
        .then((res) => alive && setCommissionLines(res.results.map((l) => ({ id: l.id, name: l.name }))))
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [access, load, view]);

  const updateRackMeta = useCallback(
    async (rackId: number, patch: { code: string; commission_line_id: number | null }) => {
      pendingMetaSavesRef.current += 1;
      try {
        const saved = await storeMapService.updateRackMeta(rackId, patch);
        const cur = layoutRef.current;
        if (!cur) return;
        apply({
          ...cur,
          racks: cur.racks.map((r) =>
            r.id !== rackId
              ? r
              : {
                  ...r,
                  code: saved.code,
                  commission_line_id: saved.commission_line_id,
                  commission_line_name: saved.commission_line_name,
                },
          ),
        });
      } finally {
        pendingMetaSavesRef.current = Math.max(0, pendingMetaSavesRef.current - 1);
      }
    },
    [apply],
  );

  if (!saversRef.current && access === "design") {
    saversRef.current = {
      layout: new Autosave({
        build: () => toDoc(layoutRef.current!),
        save: (doc, v, leaving) => storeMapService.save(BRANCH, { ...doc, version: v }, leaving),
        onSaved: (result) => apply(applyCreated(layoutRef.current!, result.created, result.version, result.updated)),
        onBlocked: (text) => {
          setMessage({ text, bad: true });
          void load();
        },
        onStatus: (status, text) => setLayoutStatus({ status, message: text }),
        version, serial,
      }),
      templates: new Autosave({
        build: () => [...dirtyTemplates.current],
        // One request per changed template, each document built from the latest state and the latest version.
        save: async (ids, v, leaving) => {
          let current = v;
          for (const id of ids) {
            const t = layoutRef.current?.templates.find((x) => x.id === id);
            if (!t) {
              dirtyTemplates.current.delete(id);
              continue;
            }
            const result = await storeMapService.saveTemplate(BRANCH, id, toTemplateDoc(t, current), leaving);
            current = result.version;
            version.current = current;
            dirtyTemplates.current.delete(id);
            apply(applyTemplateResult(layoutRef.current!, result));
          }
          return { version: current ?? 0 };
        },
        onSaved: () => undefined,
        onStatus: (status, text) => setTemplateStatus({ status, message: text }),
        // A refused removal: show why and put the saved template back.
        onBlocked: (text) => {
          dirtyTemplates.current.clear();
          setMessage({ text, bad: true });
          void load();
        },
        version, serial,
      }),
    };
  }

  useEffect(() => {
    const savers = () => (saversRef.current ? [saversRef.current.layout, saversRef.current.templates] : []);
    const unsavedSlotsOrMeta = () =>
      pendingSlotSavesRef.current > 0 ||
      pendingMetaSavesRef.current > 0 ||
      Object.keys(failedHistoricalRef.current).length > 0;
    const unsaved = () => savers().some((s) => s.unsaved) || unsavedSlotsOrMeta();
    const flushAll = () => {
      savers().forEach((s) => void s.flush(true));
      if (Object.keys(failedHistoricalRef.current).length > 0) void flushPendingSlots().catch(() => undefined);
    };
    const hide = () => document.visibilityState === "hidden" && flushAll();
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      flushAll();
      e.preventDefault();
      e.returnValue = "";
    };
    // In-app links: save first; ask only when the last save failed (leaving would lose the change).
    const click = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest?.("a[href]");
      if (!link || !unsaved()) return;
      const hasError =
        savers().some((s) => s.unsaved && (s.status === "error" || s.status === "conflict")) ||
        Object.keys(failedHistoricalRef.current).length > 0;
      if (hasError && !window.confirm("آخرین تغییرهای نقشه هنوز ذخیره نشده است. صفحه را ترک می‌کنید؟")) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      flushAll();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", flushAll);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", flushAll);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
      flushAll();
      savers().forEach((s) => s.dispose());
    };
  }, [flushPendingSlots]);

  const change = useCallback((next: Layout) => {
    apply(next);
    saversRef.current?.layout.change();
  }, [apply]);

  /** A template edit: autosaved; racks built from it are kept inside the store if the template grew. */
  const changeTemplate = useCallback((t: Template) => {
    const cur = layoutRef.current!;
    const templates = cur.templates.map((x) => (x.id === t.id ? t : x));
    const map = byId(templates);
    const racks = cur.racks.map((r) => (r.template_id === t.id ? clampRack(r, map, cur) : r));
    const moved = racks.some((r, i) => r !== cur.racks[i] && (r.x_cm !== cur.racks[i].x_cm || r.y_cm !== cur.racks[i].y_cm));
    apply({ ...cur, templates, racks });
    setMessage(null);
    dirtyTemplates.current.add(t.id);
    saversRef.current?.templates.change();
    if (moved) saversRef.current?.layout.change();
  }, [apply]);

  /** Products on a slot: queued per slot cleanly, optimistic, auto-saved in both live and historical modes. */
  const updateSlot = useCallback((rackKey: string, slotId: number, update: SlotUpdate, optimisticProduct?: MapProduct | null) => {
    const prev = slotQueueRef.current.get(slotId) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(async () => {
      const current = layoutRef.current;
      const beforeSlot = current?.racks.find((r) => r.key === rackKey)?.slots.find((s) => s.id === slotId);
      const beforeItems = slotProducts(beforeSlot);
      const putSlot = (next: Slot | { products: MapProduct[]; product: MapProduct | null }) => {
        const now = layoutRef.current;
        if (!now) return;
        apply({
          ...now,
          racks: now.racks.map((r) => (r.key !== rackKey ? r : {
            ...r,
            slots: r.slots.map((s) => (s.id !== slotId ? s : { ...s, products: next.products, product: next.product })),
          })),
        });
      };

      const itemKey = (p: MapProduct) => `${p.id}:${p.variant_id ?? ""}`;
      let nextItems = beforeItems;
      if ("action" in update) {
        const key = `${update.product_id}:${update.variant_id ?? ""}`;
        if (update.action === "add" && optimisticProduct && !beforeItems.some((p) => itemKey(p) === key)) {
          nextItems = [...beforeItems, optimisticProduct];
        } else if (update.action === "remove") {
          nextItems = beforeItems.filter((p) => itemKey(p) !== key);
        }
      } else if ("items" in update) {
        const map = new Map(beforeItems.map((p) => [itemKey(p), p]));
        if (optimisticProduct) map.set(itemKey(optimisticProduct), optimisticProduct);
        nextItems = update.items.map((item) => map.get(`${item.product_id}:${item.variant_id ?? ""}`)).filter((p): p is MapProduct => !!p);
      } else if ("product_ids" in update) {
        const map = new Map(beforeItems.map((p) => [p.id, p]));
        if (optimisticProduct) map.set(optimisticProduct.id, optimisticProduct);
        nextItems = update.product_ids.map((id) => map.get(id)).filter((p): p is MapProduct => !!p);
      } else {
        nextItems = update.product_id === null ? [] : optimisticProduct ? [optimisticProduct] : beforeItems;
      }

      pendingSlotSavesRef.current += 1;
      setSlotSaveStatus({ status: "saving" });
      putSlot({ products: nextItems, product: nextItems[0] ?? null });

      if (historyDate && !previewAt) {
        const atIso = `${historyDate}T${historyTime || "09:00"}:00+03:30`;
        const targetItems = nextItems.map((p) => ({ product_id: p.id, variant_id: p.variant_id ?? null }));
        try {
          const res = await slotSerial(() =>
            storeMapService.saveHistorical(BRANCH, atIso, [{ slot_id: slotId, items: targetItems }], true),
          );
          delete failedHistoricalRef.current[slotId];
          const syncedSlot =
            res.slots?.find((s) => s.id === slotId) ??
            (res.layout ? fromServer(res.layout)?.racks.find((r) => r.key === rackKey)?.slots.find((s) => s.id === slotId) : undefined);
          if (syncedSlot) putSlot(syncedSlot);
          if (historyOpen) void loadHistory(historyDate);
        } catch (err) {
          failedHistoricalRef.current[slotId] = { rackKey, atIso, items: targetItems };
          setSlotSaveStatus({ status: "error", message: (err as Error).message });
          throw err;
        } finally {
          pendingSlotSavesRef.current = Math.max(0, pendingSlotSavesRef.current - 1);
          if (pendingSlotSavesRef.current === 0 && Object.keys(failedHistoricalRef.current).length === 0) {
            setSlotSaveStatus({ status: "saved" });
          }
        }
        return;
      }

      try {
        const saved = await storeMapService.updateSlot(slotId, update);
        putSlot(saved);
        const placedId = update.confirmed_upcoming_id;
        if (placedId !== undefined) {
          setUpcoming((items) => items.filter((product) => product.id !== placedId));
          setPlannedProduct((previous) => previous?.id === placedId ? null : previous);
          setMessage({ text: "کالا روی رگال ثبت شد و از فهرست به‌زودی خارج شد.", bad: false });
        }
      } catch (err) {
        putSlot({ products: beforeItems, product: beforeItems[0] ?? null });
        setSlotSaveStatus({ status: "error", message: (err as Error).message });
        throw err;
      } finally {
        pendingSlotSavesRef.current = Math.max(0, pendingSlotSavesRef.current - 1);
        if (pendingSlotSavesRef.current === 0 && Object.keys(failedHistoricalRef.current).length === 0) {
          setSlotSaveStatus((cur) => (cur.status === "error" ? cur : { status: "saved" }));
        }
      }
    });
    slotQueueRef.current.set(slotId, run);
    return run;
  }, [apply, historyDate, historyOpen, historyTime, loadHistory, previewAt, slotSerial]);

  const templates = useMemo(() => byId(layout?.templates ?? []), [layout?.templates]);
  useEffect(() => {
    if (!planningEnabled) {
      setPlannedProduct(null);
      setPlanningHits([]);
      return;
    }
    let active = true;
    setUpcomingError("");
    storeMapService.upcoming(BRANCH)
      .then(({ results }) => { if (active) setUpcoming(results); })
      .catch((error: Error) => { if (active) setUpcomingError(error.message); });
    return () => { active = false; };
  }, [planningEnabled]);
  const upcomingIds = useMemo(() => new Set(upcoming.map((product) => product.id)), [upcoming]);
  const hits = useMemo(() => {
    if (planningEnabled && !find.trim() && planningHits.length) return new Set(planningHits);
    return layout && view === "map" ? findRacks(layout.racks, find) : null;
  }, [layout, find, view, planningEnabled, planningHits]);
  const reportPanel = planningEnabled && layout ? (
    <LayoutPlanningPanel branch={BRANCH} racks={layout.racks} upcoming={upcoming} selected={plannedProduct}
      upcomingError={upcomingError} onChoose={setPlannedProduct}
      onAdd={async (product) => { setUpcoming((await storeMapService.addUpcoming(BRANCH, product.id)).results); }}
      onRemove={async (product) => {
        await storeMapService.removeUpcoming(BRANCH, product.id);
        setUpcoming((items) => items.filter((item) => item.id !== product.id));
        setPlannedProduct((previous) => previous?.id === product.id ? null : previous);
      }}
      onLocate={(keys) => { setFind(""); setHitIndex(0); setPlanningHits(keys); }}
      range={reportRange} rangeError={reportError} filter={find} />
  ) : null;
  const hitList = useMemo(() => (hits ? [...hits] : []), [hits]);
  const focusKey = hitList.length ? hitList[hitIndex % hitList.length] : null;
  const overlap = useMemo(() => (layout && view === "design" ? overlapping(layout.racks, templates) : new Set<string>()), [layout, view, templates]);

  if (!access) return null;
  const openRack = open ? layout?.racks.find((r) => r.key === open.key) ?? null : null;
  const openTemplate = openRack ? templates.get(openRack.template_id) : undefined;
  const all = (layout?.racks ?? []).reduce((acc, r) => {
    const [total, filled] = placed(r, templates.get(r.template_id));
    return [acc[0] + total, acc[1] + filled];
  }, [0, 0]);

  const tool = (action: RackTool, key: string) => {
    const cur = layoutRef.current!;
    const rack = cur.racks.find((r) => r.key === key);
    if (!rack) return;
    const t = templates.get(rack.template_id);
    if (action === "goods") setOpen({ key });
    if (action === "template") navigate(`/store/templates?t=${rack.template_id}`);
    if (action === "retemplate") setRetemplateKey(key);
    if (action === "rotate" && t) change({ ...cur, racks: cur.racks.map((r) => (r.key === key ? clampRack({ ...r, rotation: nextRotation(t, r.rotation) }, templates, cur) : r)) });
    if (action === "copy") {
      const copy = copyRack(rack, cur.racks, templates, cur);
      change({ ...cur, racks: [...cur.racks, copy] });
      setSelected(copy.key);
    }
    if (action === "delete") {
      const count = placedProducts(rack);
      const note = count ? ` ${toFaDigits(count)} کالای روی آن هم برداشته می‌شود.` : "";
      if (!window.confirm(`رگال ${rack.code} حذف شود؟${note}`)) return;
      const racks = cur.racks.filter((r) => r.key !== key);
      change({ ...cur, racks });
      setSelected(racks[racks.length - 1]?.key ?? null);
    }
  };
  const addRack = (t: Template) => {
    const cur = layoutRef.current!;
    const rack = newRack(t, cur.racks, templates, cur);
    change({ ...cur, racks: [...cur.racks, rack] });
    setSelected(rack.key);
    setAdding(false);
  };
  const createTemplate = async (name: string, shape: Pick<Template, "kind" | "length_cm" | "arm_cm" | "pieces" | "arms">) => {
    await saversRef.current?.templates.flush();
    const draft: Template = { id: 0, name, racks: 0, ...shape };
    const result = await serial(() => storeMapService.createTemplate(BRANCH, toTemplateDoc(draft, version.current)));
    version.current = result.version;
    const cur = layoutRef.current!;
    apply({ ...cur, version: result.version, templates: [...cur.templates, templateFromServer(result.template)] });
    setParams({ t: String(result.template.id) });
    setMessage({ text: "قالب ساخته شد. شکلش را با کشیدن تنظیم کنید؛ بعد در «طراحی نقشه» از «+ رگال» آن را روی نقشه بگذارید.", bad: false });
  };
  const deleteTemplate = async (t: Template) => {
    if (!window.confirm(`قالب «${t.name}» حذف شود؟`)) return;
    try {
      await saversRef.current?.templates.flush();
      dirtyTemplates.current.delete(t.id);
      const result = await serial(() => storeMapService.deleteTemplate(BRANCH, t.id, version.current));
      version.current = result.version;
      const cur = layoutRef.current!;
      apply({ ...cur, version: result.version, templates: cur.templates.filter((x) => x.id !== t.id) });
      setParams({});
      setMessage(null);
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    }
  };

  const titles = {
    map: [`چیدمان فروشگاه ${BRANCH_LABEL}`, access === "view" ? "روی هر رگال بزنید تا کالاهایش را ببینید." : "روی هر رگال بزنید تا کالاهایش را ببینید یا کالا اضافه کنید."],
    categories: ["دسته‌بندی رگال‌ها و محصولات", "تعریف دسته‌های رگال برای نقشه و دسته‌های محصول (مثل اکسسوری) برای محاسبه پورسانت."],
    design: [`طراحی نقشه فروشگاه ${BRANCH_LABEL}`, "رگال‌ها را از قالب‌ها روی نقشه بچینید. شکل هر رگال در «قالب رگال‌ها» ساخته می‌شود."],
    templates: ["قالب رگال‌ها", "هر قالب یک بار ساخته می‌شود و هر چند بار روی نقشه می‌نشیند؛ تغییر قالب روی همه‌ی رگال‌های آن اعمال می‌شود."],
  }[view];
  const summary = !layout || view === "map" ? "" : view === "templates" ? `${toFaDigits(layout.templates.length)} قالب`
    : `${toFaDigits(layout.racks.length)} رگال · ${toFaDigits(all[1])} از ${toFaDigits(all[0])} جایگاه کالا دارد${overlap.size ? ` · ${toFaDigits(overlap.size)} رگال روی هم` : ""}`;
  const selectedTemplate = Number(params.get("t")) || null;

  return (
    <div className="flex flex-col gap-3.5">
      {isImmersive ? (
        <div className="fixed inset-0 z-[55] flex flex-col bg-canvas">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface/95 px-2.5 py-1.5 backdrop-blur-md">
            <button type="button" onClick={exitImmersive}
              className="min-h-8 cursor-pointer rounded-[10px] border border-line bg-elevated px-2.5 text-xs font-semibold text-ink hover:bg-hover">
              خروج از نقشه
            </button>
            <input type="search" value={find} onChange={(e) => { setFind(e.target.value); setHitIndex(0); }}
              placeholder="کد یا نام کالا..." aria-label="پیدا کردن کالا روی نقشه"
              className="min-h-8 min-w-[110px] max-w-[240px] flex-1 rounded-[10px] border border-line bg-canvas px-2.5 text-[12.5px] text-ink outline-none focus:border-accent" />
            {hits ? (
              <span className="flex items-center gap-1 text-[11.5px] text-muted">
                <span>{hits.size ? `${toFaDigits(hits.size)} رگال` : "نیست"}</span>
                {hitList.length > 1 ? (
                  <button type="button" onClick={() => setHitIndex((i) => (i + 1) % hitList.length)}
                    className="min-h-7 cursor-pointer rounded-lg border border-line bg-elevated px-2 text-[11px] text-ink">
                    بعدی
                  </button>
                ) : null}
              </span>
            ) : null}
            <span className="flex-1" />
            <button type="button" aria-label="کوچک‌نمایی" onClick={() => setZoom(Math.max(ZOOM.min, zoom - ZOOM.step))}
              className="h-8 w-8 cursor-pointer rounded-lg border border-line bg-transparent p-0 text-sm text-muted hover:text-ink">−</button>
            <button type="button" aria-label="بزرگ‌نمایی" onClick={() => setZoom(Math.min(ZOOM.max, zoom + ZOOM.step))}
              className="h-8 w-8 cursor-pointer rounded-lg border border-line bg-transparent p-0 text-sm text-muted hover:text-ink">+</button>
          </div>
          {portrait && !portraitHintDismissed ? (
            <div className="flex items-center justify-between gap-2 border-b border-accent/25 bg-accent/10 px-3 py-1.5 text-xs text-ink">
              <span>برای تسلط کامل روی رگال‌ها، گوشی را افقی (Landscape) بچرخانید.</span>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={enterLandscapeFullscreen}
                  className="min-h-7 cursor-pointer whitespace-nowrap rounded-lg border-0 bg-accent px-2.5 text-[11.5px] font-semibold text-on-accent">
                  تمام‌صفحه افقی
                </button>
                <button type="button" aria-label="بستن راهنما" onClick={() => setPortraitHintDismissed(true)}
                  className="h-7 w-7 cursor-pointer rounded-lg border border-line bg-transparent text-xs text-muted">✕</button>
              </div>
            </div>
          ) : null}
          <Board layout={layout} templates={templates} zoom={zoom} codesOn hits={hits} focusKey={focusKey}
            fullHeight viewportRef={boardViewportRef} onZoomChange={setZoom} onOpen={(key, elKey) => setOpen({ key, elKey })} />
        </div>
      ) : null}

      <StoreSubNav />
      <Tabs design={access === "design"} edit={access !== "view"} />
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        {view === "map" ? null : (
          <div className="flex flex-col gap-1">
            <h1 className="m-0 text-2xl font-extrabold text-ink">{titles[0]}</h1>
            <span className="text-[12.5px] text-muted">{titles[1]}</span>
          </div>
        )}
        <span className="flex items-center gap-2 text-[12.5px] text-muted">
          {view === "templates" ? <SaveState status={templateStatus} onRetry={() => void saversRef.current?.templates.flush()} /> : null}
          {summary}
        </span>
      </div>

      {loading ? <div className="p-8 text-sm text-muted">در حال دریافت اطلاعات...</div> : null}
      {loadError ? <div role="alert" className="rounded-xl border border-line bg-surface p-4 text-sm text-rose">{loadError}</div> : null}

      {!loading && !loadError && !layout ? (
        view !== "map" ? <EmptyDesigner onCreate={async (w, h) => {
          const created: Layout = { branch: BRANCH, width_cm: w, height_cm: h, door_side: "left", door_offset_cm: Math.max(0, Math.round(h / 200) * 100 - 100), door_width_cm: 150, version: null, templates: [], racks: [] };
          const result = await serial(() => storeMapService.save(BRANCH, toDoc(created)));
          version.current = result.version;
          apply({ ...created, version: result.version });
        }} /> : (
          <div className="rounded-[18px] border border-line bg-surface p-6 text-sm text-muted">
            هنوز نقشه‌ای برای فروشگاه {BRANCH_LABEL} ساخته نشده است.{access === "design" ? <> از «<NavLink to="/store/design" className="text-accent">طراحی نقشه</NavLink>» شروع کنید.</> : null}
          </div>
        )
      ) : null}

      {view === "categories" ? (
        <RackCategoriesPanel />
      ) : null}

      {layout && view === "templates" ? (
        <TemplatesPanel templates={layout.templates} racks={layout.racks} selectedId={selectedTemplate}
          onSelect={(id) => (setParams({ t: String(id) }), setMessage(null))} onCreate={createTemplate} onChange={changeTemplate} onDelete={deleteTemplate}
          message={message} onMessage={(text, bad) => setMessage({ text, bad })} />
      ) : null}

      {layout && view !== "templates" && view !== "categories" && !isImmersive ? (
        <>
        <section aria-label="نقشه کف" className="flex flex-col gap-2.5 rounded-[18px] border border-line bg-surface px-4 py-3.5 max-sm:px-2.5">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-elevated px-2.5 py-2">
            {view === "design" ? (
              <>
                <span className="relative">
                  <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}
                    className="min-h-8 cursor-pointer rounded-[10px] border-0 bg-accent px-3.5 text-[13px] font-semibold text-on-accent">+ رگال</button>
                  {adding ? (
                    <div className="absolute right-0 top-[calc(100%+6px)] z-20 flex w-[270px] flex-col gap-1 rounded-[14px] border border-accent/35 bg-surface p-2 shadow-soft">
                      <span className="px-1 py-0.5 text-[11.5px] text-muted">از کدام قالب؟</span>
                      {layout.templates.map((t) => (
                        <button key={t.id} type="button" onClick={() => addRack(t)}
                          className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-transparent bg-elevated px-2 py-[7px] text-start font-[inherit] text-[12.5px] text-ink hover:border-accent/40">
                          <TemplateMini t={t} size={40} />
                          <span className="flex flex-col gap-px"><b className="font-semibold">{t.name}</b><span className="text-[11px] text-muted">{templateMeta(t)}</span></span>
                        </button>
                      ))}
                      <button type="button" className={`${GHOST} mt-0.5`} onClick={() => navigate("/store/templates")}>قالب تازه بسازید ←</button>
                    </div>
                  ) : null}
                </span>
                <SaveState status={layoutStatus} onRetry={() => void saversRef.current?.layout.flush()} />
                <DoorPicker layout={layout} onChange={change} />
                <span className="text-[11.5px] text-muted max-md:hidden">رگال را بکشید · لبه راست و پایین نقشه اندازه فروشگاه</span>
              </>
            ) : (
              <>
                <input type="search" value={find} onChange={(e) => { setFind(e.target.value); setHitIndex(0); }} placeholder="جستجو روی نقشه · نام یا کد" aria-label="پیدا کردن کالا روی نقشه"
                  className="min-h-8 max-w-[340px] flex-[1_1_200px] rounded-[10px] border border-line bg-surface px-3 text-xs text-ink outline-none focus:border-accent" />
                {hits && find.trim() ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    <span>{hits.size ? `${toFaDigits(hits.size)} رگال پیدا شد` : "روی هیچ رگالی نیست"}</span>
                    {hitList.length > 1 ? (
                      <button type="button" onClick={() => setHitIndex((i) => (i + 1) % hitList.length)} className={GHOST}>بعدی</button>
                    ) : null}
                  </span>
                ) : null}
              </>
            )}
            {planningEnabled ? (
              <>
                <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-line lg:block" />
                <JalaliRangeField from={reportRange.from} to={reportRange.to} compact label="بازه فروش"
                  displayValue={reportRange.from ? undefined : "۲۴ ساعت اخیر"}
                  onChange={(next) => {
                    if (!next.from || !next.to || next.from > next.to || next.to > todayIso()) {
                      setReportError("بازهٔ فروش باید معتبر باشد و به تاریخ آینده نرسد.");
                      return;
                    }
                    setReportError("");
                    setReportRange(next);
                  }} />
                <button type="button" aria-expanded={reportOpen} onClick={() => setReportOpen(!reportOpen)} className={GHOST}>
                  {reportOpen ? "جمع کردن گزارش" : "باز کردن گزارش"}
                </button>
              </>
            ) : null}
            <span className="flex-1" />
            {view === "map" ? (
              <>
                <JalaliDateField
                  value={historyDate}
                  compact
                  allowEmpty
                  emptyLabel="نمای زنده (امروز)"
                  onChange={(nextDate) => {
                    if (nextDate && nextDate > todayIso()) {
                      setMessage({ text: "تاریخ آینده قابل انتخاب نیست.", bad: true });
                      return;
                    }
                    void selectHistoricalDate(nextDate);
                  }}
                />
                {historyDate ? (
                  <input
                    type="time"
                    value={historyTime}
                    aria-label="ساعت چیدمان تاریخی"
                    onChange={(e) => {
                      const nextTime = e.target.value || "09:00";
                      setHistoryTime(nextTime);
                      void selectHistoricalDate(historyDate, nextTime);
                    }}
                    className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink"
                  />
                ) : null}
                <button
                  type="button"
                  aria-pressed={historyOpen}
                  onClick={openHistoryPanel}
                  className={`${GHOST} ${historyOpen ? "!border-accent/50 bg-accent/15 !text-ink" : ""}`}
                >
                  تاریخچه نسخه‌ها
                </button>
                <button type="button" onClick={enterLandscapeFullscreen} className={GHOST}>تمام‌صفحه</button>
              </>
            ) : null}
            {view === "design" ? (
              <>
                <button type="button" aria-pressed={codesOn} onClick={() => setCodesOn(!codesOn)} className={GHOST}>کد کالا روی رگال</button>
                <button type="button" onClick={fitToScreen} className={GHOST}>کل نقشه</button>
                <span className="text-xs text-muted">{meters(layout.width_cm)} × {meters(layout.height_cm)} متر</span>
              </>
            ) : null}
            <div role="group" aria-label="بزرگ‌نمایی نقشه" className="flex overflow-hidden rounded-lg border border-line">
              <button type="button" aria-label="کوچک‌نمایی" onClick={() => setZoom(Math.max(ZOOM.min, zoom - ZOOM.step))} className="h-[30px] w-[30px] cursor-pointer border-0 border-e border-line bg-transparent p-0 text-sm text-muted hover:bg-hover">−</button>
              <button type="button" aria-label="بزرگ‌نمایی" onClick={() => setZoom(Math.min(ZOOM.max, zoom + ZOOM.step))} className="h-[30px] w-[30px] cursor-pointer border-0 bg-transparent p-0 text-sm text-muted hover:bg-hover">+</button>
            </div>
          </div>
          {planningEnabled && reportOpen ? reportPanel : null}
          {view === "map" && (historyDate || previewAt) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-ink">
              <span>
                {previewAt
                  ? `پیش‌نمایش نسخه تاریخی (${toFaDigits(new Date(previewAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit", year: "numeric", month: "2-digit", day: "2-digit" }))}) — فقط مشاهده`
                  : `حالت چیدمان روز گذشته: ${formatJalali(historyDate)} ساعت ${toFaDigits(historyTime)} (تغییرات خودکار ذخیره می‌شوند و نقشه زنده تغییر نمی‌کند)`}
              </span>
              <div className="flex items-center gap-2">
                {!previewAt && access !== "view" ? (
                  <SaveState status={slotSaveStatus} onRetry={() => void flushPendingSlots().catch(() => undefined)} />
                ) : null}
                <button type="button" onClick={() => void exitHistorical()} className={GHOST}>
                  بازگشت به الان
                </button>
              </div>
            </div>
          ) : null}
          {message && view === "map" ? (
            <div className={`rounded-xl border px-3 py-2 text-xs ${message.bad ? "border-rose/40 bg-rose/10 text-rose" : "border-sage/40 bg-sage/10 text-sage"}`}>
              {message.text}
            </div>
          ) : null}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
            <div className="min-w-0 flex-1">
              <Board layout={layout} templates={templates} zoom={zoom} codesOn={view === "map" || codesOn} hits={hits} focusKey={focusKey}
                viewportRef={boardViewportRef} onZoomChange={setZoom} onOpen={(key, elKey) => setOpen({ key, elKey })}
                design={view === "design" ? { selected, overlap, onSelect: setSelected, onChange: change, onTool: tool } : undefined} />
            </div>
            {view === "map" && historyOpen ? (
              <HistoryPanel
                revisions={revisions}
                loading={historyLoading}
                activeAt={previewAt}
                onSelect={(at) => void selectRevision(at)}
                onClose={() => setHistoryOpen(false)}
              />
            ) : null}
          </div>
          <span className="text-[11.5px] text-muted">
            {view === "design"
              ? "روی رگال بزنید تا ابزارهایش بیاید: کالاها، قالب، کپی، چرخش، حذف."
              : "با نگه‌داشتن نشانگر یا لمس طولانی نام کامل دیده می‌شود؛ با زدن روی رگال " + (access === "view" ? "تمام کالاهایش را ببینید." : "کالا اضافه یا ویرایش کنید.")}
          </span>
          {view === "design" && !layout.racks.length ? <span className="text-[12.5px] text-muted">نقشه خالی است؛ با «+ رگال» اولین رگال را از یک قالب بگذارید.</span> : null}
        </section>
        </>
      ) : null}

      {openRack && openTemplate ? (
        <RackDialog
          key={openRack.key}
          rack={openRack}
          template={openTemplate}
          readOnly={access === "view" || Boolean(previewAt)}
          plannedProduct={planningEnabled ? plannedProduct : null}
          upcoming={planningEnabled ? upcoming : undefined}
          upcomingIds={planningEnabled ? upcomingIds : undefined}
          layoutDateLabel={previewAt || historyDate ? formatJalali(previewAt || historyDate, "long") : "نمای زنده (امروز)"}
          initialElementKey={open?.elKey}
          commissionLines={commissionLines}
          slotSaveStatus={slotSaveStatus}
          onRetrySave={() => void flushPendingSlots().catch(() => undefined)}
          onUpdateRackMeta={view === "design" ? updateRackMeta : undefined}
          onClose={() => setOpen(null)}
          onUpdateSlot={(slotId, update, optimistic) => updateSlot(openRack.key, slotId, update, optimistic)}
        />
      ) : null}

      {retemplateKey && layout ? (() => {
        const targetRack = layout.racks.find((r) => r.key === retemplateKey);
        if (!targetRack) return null;
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px]" onClick={() => setRetemplateKey(null)}>
            <div role="dialog" aria-modal="true" aria-label={`تغییر قالب رگال ${targetRack.code}`} onClick={(e) => e.stopPropagation()}
              className="flex max-h-[80vh] w-[min(420px,100%)] flex-col gap-2.5 overflow-auto rounded-[18px] border border-line bg-surface p-4 shadow-soft">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-[15px] font-bold text-ink">تغییر قالب رگال {targetRack.code}</h2>
                <button type="button" aria-label="بستن" onClick={() => setRetemplateKey(null)} className="h-8 w-8 cursor-pointer rounded-lg border border-line bg-transparent text-sm text-muted hover:text-ink">✕</button>
              </div>
              <p className="m-0 text-xs text-muted">کالاها و تاریخچه جایگاه‌های هم‌نوع با قالب جدید حفظ می‌شوند.</p>
              <div className="flex flex-col gap-1.5">
                {layout.templates.map((tpl) => {
                  const active = tpl.id === targetRack.template_id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={active}
                      onClick={() => {
                        const cur = layoutRef.current!;
                        change({
                          ...cur,
                          racks: cur.racks.map((r) => (r.key === retemplateKey ? clampRack({ ...r, template_id: tpl.id }, templates, cur) : r)),
                        });
                        setRetemplateKey(null);
                      }}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-start font-[inherit] text-[12.5px] ${
                        active ? "border-accent bg-accent/15 text-ink opacity-70" : "border-line bg-elevated text-ink hover:border-accent/50"
                      }`}
                    >
                      <TemplateMini t={tpl} size={40} />
                      <span className="flex flex-col gap-px">
                        <b className="font-semibold">{tpl.name}{active ? " (فعلی)" : ""}</b>
                        <span className="text-[11px] text-muted">{templateMeta(tpl)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}

function DoorPicker({ layout, onChange }: { layout: Layout; onChange: (next: Layout) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      ورودی
      <select value={layout.door_side} aria-label="دیوار ورودی"
        onChange={(e) => {
          const next = { ...layout, door_side: e.target.value as DoorSide };
          onChange({ ...next, door_offset_cm: Math.min(next.door_offset_cm, doorEdge(next) - next.door_width_cm) });
        }}
        className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink">
        {DOOR_SIDES.map(([side, label]) => <option key={side} value={side}>{label}</option>)}
      </select>
    </label>
  );
}

function EmptyDesigner({ onCreate }: { onCreate: (widthCm: number, heightCm: number) => Promise<void> }) {
  const [width, setWidth] = useState("18");
  const [height, setHeight] = useState("14");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const parse = (v: string) => Math.round(Number(toEnDigits(v).replace("٫", ".")) * 2) * 50;
  const w = parse(width), h = parse(height);
  const valid = w >= STORE_MIN.w && w <= STORE_MAX.w && h >= STORE_MIN.h && h <= STORE_MAX.h;
  const input = "min-h-9 w-24 rounded-[10px] border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-accent";
  return (
    <section className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface p-5">
      <h2 className="m-0 text-[15px] font-semibold text-ink">هنوز نقشه‌ای ساخته نشده است</h2>
      <p className="m-0 text-[12.5px] text-muted">اول اندازه فروشگاه را وارد کنید؛ بعد در «قالب رگال‌ها» قالب بسازید و در «طراحی نقشه» رگال بگذارید.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">عرض (متر)<input className={input} inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">طول (متر)<input className={input} inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} /></label>
        <button type="button" disabled={!valid || busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onCreate(w, h);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
          className="min-h-9 cursor-pointer rounded-[10px] border-0 bg-accent px-4 text-[13px] font-semibold text-on-accent disabled:opacity-40">
          ساخت نقشه
        </button>
      </div>
      <span className="text-[11.5px] text-faint">بین {toFaDigits(STORE_MIN.w / 100)}×{toFaDigits(STORE_MIN.h / 100)} و {toFaDigits(STORE_MAX.w / 100)}×{toFaDigits(STORE_MAX.h / 100)} متر.</span>
      {error ? <span role="alert" className="text-[12.5px] text-rose">{error}</span> : null}
    </section>
  );
}
