/** The store floor. Every rack is drawn from its template: line racks as a spine plus pieces (multiple garments split a
 * piece into side-by-side color bars), hub racks as a post with arms and conic-colored dots. Hover, keyboard focus, or
 * touch long-press reveals a viewport-safe card with full non-truncated product titles; tap opens RackDialog on that slot. */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { toFaDigits } from "../../lib/dates";
import {
  CELL, DIR, STORE_MAX, ZOOM, along, armCodes, clampRack, codeFs, conicColors, elementLabel, elements, footprint, hubOrigin, minStore,
  placed, showsCode, sides, slotFor, slotProducts, snap, stepRadius, tipLabelTransform, type Element, type Templates,
} from "./geometry";
import type { Layout, MapProduct, Rack, Template, TemplateArm, TemplatePiece } from "./types";

const WALL = 6;

export type RackTool = "goods" | "template" | "copy" | "rotate" | "delete";

type Design = {
  selected: string | null;
  overlap: Set<string>;
  onSelect: (key: string) => void;
  onChange: (next: Layout) => void;
  onTool: (tool: RackTool, key: string) => void;
};

type Props = {
  layout: Layout;
  templates: Templates;
  zoom: number;
  codesOn: boolean;
  hits?: Set<string> | null;
  focusKey?: string | null;
  fullHeight?: boolean;
  viewportRef?: RefObject<HTMLDivElement>;
  onZoomChange?: (nextZoom: number) => void;
  onOpen?: (key: string, elKey?: string | null) => void;
  design?: Design;
};

type Drag = { mode: "move" | "bw" | "bh" | "door"; key?: string; dx?: number; dy?: number };
type InspectRow = { label?: string; products: MapProduct[] };
type InspectPayload = {
  rackKey: string;
  elKey?: string | null;
  rackCode: string;
  subtitle: string;
  rows: InspectRow[];
  emptyNote?: string;
};
type InspectState = InspectPayload & {
  rect: { left: number; top: number; right: number; bottom: number };
  pinned: boolean;
};
type InspectHandlers = {
  onHoverEnter: (target: HTMLElement, payload: InspectPayload) => void;
  onHoverLeave: (e: ReactPointerEvent<HTMLElement>, rackPayload: InspectPayload) => void;
  onTouchHoldStart: (e: ReactPointerEvent<HTMLElement>, payload: InspectPayload) => void;
  onSelectElement?: (elKey: string) => void;
};

export const doorEdge = (layout: Pick<Layout, "door_side" | "width_cm" | "height_cm">) =>
  layout.door_side === "left" || layout.door_side === "right" ? layout.height_cm : layout.width_cm;

function rackInspectPayload(rack: Rack, t: Template): InspectPayload {
  const rows: InspectRow[] = [];
  for (const el of elements(t)) {
    const items = slotProducts(slotFor(rack, el));
    if (items.length) rows.push({ label: elementLabel(el), products: items });
  }
  const [total, filled] = placed(rack, t);
  return {
    rackKey: rack.key,
    elKey: null,
    rackCode: rack.code,
    subtitle: `${t.name} · ${toFaDigits(filled)} از ${toFaDigits(total)} جایگاه`,
    rows,
    emptyNote: rows.length ? undefined : "همه جایگاه‌های این رگال خالی است",
  };
}

function elementInspectPayload(rack: Rack, t: Template, el: Element): InspectPayload {
  const products = slotProducts(slotFor(rack, el));
  return {
    rackKey: rack.key,
    elKey: el.key,
    rackCode: rack.code,
    subtitle: `${t.name} · ${elementLabel(el)}`,
    rows: products.length ? [{ products }] : [],
    emptyNote: products.length ? undefined : "این جایگاه خالی است",
  };
}

function armInspectPayload(rack: Rack, t: Template, arm: TemplateArm, armIndex: number): InspectPayload {
  const rows: InspectRow[] = Array.from({ length: arm.steps }, (_, step) => {
    const slot = arm.id === null ? undefined : rack.slots.find((s) => s.arm_id === arm.id && s.step === step);
    return { label: `پله ${toFaDigits(step + 1)}`, products: slotProducts(slot) };
  });
  const any = rows.some((r) => r.products.length > 0);
  return {
    rackKey: rack.key,
    elKey: `${arm.key}:0`,
    rackCode: rack.code,
    subtitle: `${t.name} · بازوی ${toFaDigits(armIndex + 1)} (${DIR[arm.angle_deg] ?? ""})`,
    rows: any ? rows : [],
    emptyNote: any ? undefined : "همه پله‌های این بازو خالی است",
  };
}

function LinePieces({
  rack, t, Z, codesOn, inspect, interactive,
}: {
  rack: Rack; t: Template; Z: number; codesOn: boolean; inspect?: InspectHandlers; interactive: boolean;
}) {
  const [fw, fh] = footprint(t, rack.rotation);
  const vertical = rack.rotation % 180 !== 0;
  const one = sides(t) === 1;
  const lengthPx = ((vertical ? fh : fw) / CELL) * Z, depthPx = ((vertical ? fw : fh) / CELL) * Z;
  const len = t.length_cm || 1;
  const rackSummary = rackInspectPayload(rack, t);

  const piece = (p: TemplatePiece) => {
    const el: Element = { key: p.key, piece: p };
    const items = slotProducts(slotFor(rack, el));
    const has = items.length > 0;
    const a0 = (p.offset_cm / len) * 100, w = p.kind === "full" ? ((p.length_cm ?? 0) / len) * 100 : 0;
    const half = p.kind === "half";
    const line = has ? "rgba(255,255,255,.55)" : "var(--map-empty-line)";
    const base: CSSProperties = half
      ? { position: "absolute", borderRadius: 2, background: has ? "transparent" : "var(--map-empty-line)", zIndex: 2 }
      : {
        position: "absolute", boxSizing: "border-box", border: `1px solid ${line}`, borderRadius: 3,
        background: has ? "transparent" : "var(--map-empty)", display: has ? "flex" : undefined,
        flexDirection: vertical ? "column" : "row", overflow: has ? "hidden" : undefined,
      };
    const across: CSSProperties = !vertical
      ? one ? { top: "8%", bottom: "8%" } : p.side === "a" ? { top: "6%", bottom: "calc(50% + 1px)" } : { top: "calc(50% + 1px)", bottom: "6%" }
      : one ? { left: "8%", right: "8%" } : p.side === "a" ? { right: "6%", left: "calc(50% + 1px)" } : { left: "6%", right: "calc(50% + 1px)" };
    const alongStyle: CSSProperties = !vertical
      ? half ? { right: `calc(${a0}% - 2px)`, width: 4 } : { right: `${a0}%`, width: `${w}%` }
      : half ? { top: `calc(${a0}% - 2px)`, height: 4 } : { top: `${a0}%`, height: `${w}%` };
    const pieceLen = half ? 0 : ((p.length_cm ?? 0) / len) * lengthPx;
    const thick = depthPx * (one ? 0.84 : 0.42);
    const segLen = has ? pieceLen / items.length : pieceLen;
    const outer = p.side === "a" || one;
    const halfChipStyle: CSSProperties = {
      position: "absolute", whiteSpace: "nowrap", fontSize: codeFs(Z * 0.26), fontWeight: 700, color: "var(--text)",
      pointerEvents: "none", padding: "1px 4px", borderRadius: 5, background: "var(--map-chip)",
      border: `1px solid ${items[0]?.color ?? "var(--map-wall)"}`, lineHeight: "14px",
      ...(vertical ? { top: "50%", transform: "translateY(-50%)", ...(outer ? { right: -3 } : { left: -3 }) } : { left: "50%", transform: "translateX(-50%)", ...(outer ? { top: -3 } : { bottom: -3 }) }),
    };
    const payload = elementInspectPayload(rack, t, el);

    return (
      <span
        key={p.key}
        data-slot-hover="1"
        dir={!vertical && has && !half ? "rtl" : undefined}
        onPointerEnter={inspect ? (e) => { if (e.pointerType !== "touch") inspect.onHoverEnter(e.currentTarget, payload); } : undefined}
        onPointerLeave={inspect ? (e) => inspect.onHoverLeave(e, rackSummary) : undefined}
        onPointerDown={inspect && interactive ? (e) => inspect.onTouchHoldStart(e, payload) : undefined}
        onClick={inspect?.onSelectElement ? (e) => { e.stopPropagation(); inspect.onSelectElement!(el.key); } : undefined}
        style={{ ...base, ...across, ...alongStyle }}
      >
        {half && has ? (
          <span aria-hidden="true" style={{ position: "absolute", inset: 0, display: "flex", flexDirection: vertical ? "row" : "column", borderRadius: 2, overflow: "hidden", pointerEvents: "none" }}>
            {items.map((item) => (
              <span key={item.id} style={{ flex: 1, background: item.color ?? "var(--accent)" }} />
            ))}
          </span>
        ) : null}
        {half && has && codesOn ? (
          <span style={halfChipStyle}>{items.map((item) => toFaDigits(item.short_code)).join(" · ")}</span>
        ) : null}
        {!half && has ? items.map((item, idx) => {
          const show = showsCode(p, true, segLen, thick, codesOn);
          return (
            <span
              key={item.id}
              style={{
                flex: 1, minWidth: 0, minHeight: 0, position: "relative", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
                background: `${item.color ?? "#3b82f6"}cc`,
                borderInlineEnd: !vertical && idx < items.length - 1 ? "1px solid rgba(255,255,255,.45)" : undefined,
                borderBottom: vertical && idx < items.length - 1 ? "1px solid rgba(255,255,255,.45)" : undefined,
              }}
            >
              {show ? (
                <span style={{
                  whiteSpace: "nowrap", fontSize: codeFs(Math.min(thick * 0.55, segLen / 4.4)), fontWeight: 800, letterSpacing: "-.2px", color: "#fff",
                  textShadow: "0 0 3px #000, 0 1px 2px #000", pointerEvents: "none", writingMode: vertical ? "vertical-rl" : undefined,
                }}>
                  {toFaDigits(item.short_code)}
                </span>
              ) : null}
            </span>
          );
        }) : null}
      </span>
    );
  };

  return (
    <>
      <span aria-hidden="true" style={vertical
        ? { position: "absolute", top: 0, bottom: 0, width: 2, background: "var(--map-spine)", ...(one ? { right: 0 } : { left: "calc(50% - 1px)" }) }
        : { position: "absolute", left: 0, right: 0, height: 2, background: "var(--map-spine)", ...(one ? { bottom: 0 } : { top: "calc(50% - 1px)" }) }} />
      {t.pieces.map(piece)}
    </>
  );
}

function HubArms({
  rack, t, Z, codesOn, inspect, interactive,
}: {
  rack: Rack; t: Template; Z: number; codesOn: boolean; inspect?: InspectHandlers; interactive: boolean;
}) {
  const { ox, oy } = hubOrigin(t, rack.rotation, Z);
  const k = Z / CELL;
  const dot = Math.max(8, Math.round(Z * 0.25));
  const rackSummary = rackInspectPayload(rack, t);

  return (
    <>
      {t.arms.map((arm, armIndex) => {
        const deg = arm.angle_deg + rack.rotation;
        const codes = armCodes(rack, arm);
        const any = codes.some((c) => c !== "—");
        const [tx, ty] = along(ox, oy, deg, arm.length_cm * k + 5);
        const armPayload = armInspectPayload(rack, t, arm, armIndex);

        return (
          <span key={arm.key}>
            <span aria-hidden="true" style={{ position: "absolute", left: ox, top: oy - 1.5, width: arm.length_cm * k, height: 3, borderRadius: 2, background: "var(--map-spine)", transformOrigin: "0 50%", transform: `rotate(${-deg}deg)` }} />
            {Array.from({ length: arm.steps }, (_, step) => {
              const [x, y] = along(ox, oy, deg, stepRadius(arm, step) * k);
              const el: Element = { key: `${arm.key}:${step}`, arm, armIndex, step };
              const items = slotProducts(arm.id === null ? undefined : rack.slots.find((s) => s.arm_id === arm.id && s.step === step));
              const stepPayload = elementInspectPayload(rack, t, el);
              return (
                <span
                  key={step}
                  data-slot-hover="1"
                  onPointerEnter={inspect ? (e) => { if (e.pointerType !== "touch") inspect.onHoverEnter(e.currentTarget, stepPayload); } : undefined}
                  onPointerLeave={inspect ? (e) => inspect.onHoverLeave(e, rackSummary) : undefined}
                  onPointerDown={inspect && interactive ? (e) => inspect.onTouchHoldStart(e, stepPayload) : undefined}
                  onClick={inspect?.onSelectElement ? (e) => { e.stopPropagation(); inspect.onSelectElement!(el.key); } : undefined}
                  style={{
                    position: "absolute", left: x - dot / 2, top: y - dot / 2, width: dot, height: dot, borderRadius: "50%", boxSizing: "border-box", zIndex: 2,
                    background: items.length ? conicColors(items) : "var(--map-floor)",
                    border: `1px solid ${items.length ? "rgba(255,255,255,.65)" : "var(--text-faint)"}`,
                  }}
                />
              );
            })}
            {codesOn && any ? (
              <span
                data-slot-hover="1"
                onPointerEnter={inspect ? (e) => { if (e.pointerType !== "touch") inspect.onHoverEnter(e.currentTarget, armPayload); } : undefined}
                onPointerLeave={inspect ? (e) => inspect.onHoverLeave(e, rackSummary) : undefined}
                onPointerDown={inspect && interactive ? (e) => inspect.onTouchHoldStart(e, armPayload) : undefined}
                onClick={inspect?.onSelectElement ? (e) => { e.stopPropagation(); inspect.onSelectElement!(`${arm.key}:0`); } : undefined}
                style={{
                  position: "absolute", left: tx, top: ty, transform: tipLabelTransform(deg), padding: "2px 5px", borderRadius: 6, background: "var(--map-chip)",
                  border: "1px solid var(--map-wall)", whiteSpace: "pre", textAlign: "center", fontSize: codeFs(Z * 0.28), fontWeight: 700, lineHeight: 1.25, color: "var(--text)", zIndex: 4,
                }}
              >
                {codes.join("\n")}
              </span>
            ) : null}
          </span>
        );
      })}
      <span aria-hidden="true" style={{ position: "absolute", left: ox - 4, top: oy - 4, width: 8, height: 8, borderRadius: "50%", background: "var(--map-spine)", zIndex: 3 }} />
    </>
  );
}

function InspectCard({
  inspect, onHoverCard, onLeaveCard, onClose, onOpenRack, canOpen,
}: {
  inspect: InspectState;
  onHoverCard: () => void;
  onLeaveCard: () => void;
  onClose: () => void;
  onOpenRack?: () => void;
  canOpen: boolean;
}) {
  const vw = typeof window === "undefined" ? 1200 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const narrow = vw < 640;
  const cardW = Math.min(340, vw - 24);
  const cx = (inspect.rect.left + inspect.rect.right) / 2;
  const left = Math.max(12, Math.min(vw - cardW - 12, cx - cardW / 2));
  const preferTop = inspect.rect.top > 190 || vh - inspect.rect.bottom < 170;

  const posStyle: CSSProperties = narrow
    ? { position: "fixed", left: 12, right: 12, bottom: 12, zIndex: 58, maxHeight: Math.min(340, vh - 24) }
    : {
      position: "fixed",
      left,
      width: cardW,
      zIndex: 58,
      ...(preferTop ? { bottom: Math.max(12, vh - inspect.rect.top + 8) } : { top: Math.max(12, inspect.rect.bottom + 8) }),
      maxHeight: Math.min(320, vh - 24),
    };

  return (
    <div
      dir="rtl"
      role="tooltip"
      data-inspect-card="1"
      onPointerEnter={onHoverCard}
      onPointerLeave={onLeaveCard}
      style={posStyle}
      className="flex flex-col gap-2 overflow-y-auto rounded-[14px] border border-accent/35 bg-surface/95 p-3 shadow-soft backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] font-extrabold text-ink">{inspect.rackCode}</span>
          <span className="text-[11.5px] text-muted">{inspect.subtitle}</span>
        </div>
        {inspect.pinned ? (
          <button
            type="button"
            aria-label="بستن پیش‌نمایش"
            onClick={onClose}
            className="h-6 w-6 flex-none cursor-pointer rounded-md border border-line bg-elevated text-xs text-muted hover:text-ink"
          >
            ✕
          </button>
        ) : null}
      </div>

      {inspect.emptyNote ? (
        <span className="rounded-lg bg-elevated px-2.5 py-1.5 text-xs text-muted">{inspect.emptyNote}</span>
      ) : (
        <div className="flex flex-col gap-1.5">
          {inspect.rows.map((row, idx) => (
            <div key={idx} className="flex flex-col gap-1">
              {row.label ? <span className="text-[11px] font-semibold text-muted">{row.label}</span> : null}
              {row.products.length ? row.products.map((p) => (
                <div key={p.id} className="flex items-start gap-2 rounded-lg bg-elevated px-2 py-1.5">
                  <span className="mt-1 h-3 w-3 flex-none rounded-[4px] border border-line" style={{ background: p.color ?? "var(--accent)" }} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="break-words text-[12.5px] font-semibold leading-snug text-ink">{toFaDigits(p.title)}</span>
                    <span className="text-[11px] text-muted">کد {toFaDigits(p.short_code)}</span>
                  </div>
                </div>
              )) : <span className="px-2 text-[11.5px] text-faint">خالی</span>}
            </div>
          ))}
        </div>
      )}

      {inspect.pinned && canOpen && onOpenRack ? (
        <button
          type="button"
          onClick={onOpenRack}
          className="mt-0.5 min-h-8 cursor-pointer rounded-[10px] border-0 bg-accent px-3 text-xs font-semibold text-on-accent"
        >
          باز کردن رگال
        </button>
      ) : null}
    </div>
  );
}

const TOOLS: [RackTool, string, string][] = [["goods", "کالاها", ""], ["template", "قالب", "ویرایش قالب این رگال"], ["copy", "⧉", "کپی این رگال"], ["rotate", "⟳", "چرخش ۹۰ درجه"], ["delete", "✕", "حذف رگال"]];

export function Board({ layout, templates, zoom: Z, codesOn, hits, focusKey, fullHeight, viewportRef, onZoomChange, onOpen, design }: Props) {
  const internalViewportRef = useRef<HTMLDivElement>(null);
  const scrollRef = viewportRef ?? internalViewportRef;
  const boardRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [inspect, setInspect] = useState<InspectState | null>(null);
  const hideTimer = useRef<number | null>(null);
  const holdRef = useRef<{ timer: number | null; x: number; y: number; fired: boolean }>({ timer: null, x: 0, y: 0, fired: false });
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const zoomRef = useRef(Z);
  zoomRef.current = Z;
  const onZoomRef = useRef(onZoomChange);
  onZoomRef.current = onZoomChange;
  const px = (cm: number) => (cm / CELL) * Z;

  const clearHideTimer = () => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  const clearHoldTimer = () => {
    if (holdRef.current.timer !== null) {
      window.clearTimeout(holdRef.current.timer);
      holdRef.current.timer = null;
    }
  };

  const showHover = (el: HTMLElement, payload: InspectPayload) => {
    if (drag) return;
    clearHideTimer();
    const r = el.getBoundingClientRect();
    setInspect((cur) => (cur?.pinned ? cur : { ...payload, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, pinned: false }));
  };

  const scheduleHide = () => {
    clearHideTimer();
    hideTimer.current = window.setTimeout(() => {
      setInspect((cur) => (cur && !cur.pinned ? null : cur));
    }, 100);
  };

  const leaveToRack = (e: ReactPointerEvent<HTMLElement>, rackSummary: InspectPayload) => {
    const next = e.relatedTarget as HTMLElement | null;
    const rackEl = e.currentTarget.closest?.("[data-rack-key]") as HTMLElement | null;
    if (next && rackEl && next.closest?.("[data-rack-key]") === rackEl && !next.closest?.("[data-slot-hover]")) {
      showHover(rackEl, rackSummary);
      return;
    }
    scheduleHide();
  };

  const startTouchHold = (e: ReactPointerEvent<HTMLElement>, payload: InspectPayload) => {
    if (design || e.pointerType !== "touch") return;
    if (e.isPrimary === false) {
      clearHoldTimer();
      return;
    }
    e.stopPropagation();
    clearHoldTimer();
    const targetEl = e.currentTarget;
    holdRef.current = { timer: null, x: e.clientX, y: e.clientY, fired: false };
    holdRef.current.timer = window.setTimeout(() => {
      holdRef.current.timer = null;
      holdRef.current.fired = true;
      suppressClickRef.current = true;
      const r = targetEl.getBoundingClientRect();
      setInspect({ ...payload, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, pinned: true });
    }, 280);
  };

  // Two-finger pinch-to-zoom on touch screens, preserving the midpoint under the fingers.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let pinch: { dist: number; startZoom: number; contentX: number; contentY: number; viewX: number; viewY: number } | null = null;
    const dist = (t1: Touch, t2: Touch) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) clearHoldTimer();
      if (e.touches.length !== 2 || !onZoomRef.current) {
        pinch = null;
        return;
      }
      const [t1, t2] = [e.touches[0], e.touches[1]];
      const rect = el.getBoundingClientRect();
      const viewX = (t1.clientX + t2.clientX) / 2 - rect.left;
      const viewY = (t1.clientY + t2.clientY) / 2 - rect.top;
      const curZ = zoomRef.current;
      pinch = {
        dist: Math.max(10, dist(t1, t2)),
        startZoom: curZ,
        contentX: (el.scrollLeft + viewX) / curZ,
        contentY: (el.scrollTop + viewY) / curZ,
        viewX,
        viewY,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2 || !onZoomRef.current) return;
      e.preventDefault();
      const [t1, t2] = [e.touches[0], e.touches[1]];
      const scale = dist(t1, t2) / pinch.dist;
      const nextZoom = Math.round(Math.max(ZOOM.min, Math.min(ZOOM.max, pinch.startZoom * scale)));
      if (nextZoom !== zoomRef.current) {
        onZoomRef.current(nextZoom);
        const targetLeft = pinch.contentX * nextZoom - pinch.viewX;
        const targetTop = pinch.contentY * nextZoom - pinch.viewY;
        requestAnimationFrame(() => {
          el.scrollLeft = targetLeft;
          el.scrollTop = targetTop;
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [scrollRef]);

  // Smoothly center the focused rack (e.g. from product search) inside the scroll viewport.
  useEffect(() => {
    if (!focusKey) return;
    const target = boardRef.current?.querySelector<HTMLElement>(`[data-rack-key="${focusKey}"]`);
    target?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  }, [focusKey]);

  // Touch-hold inspect listeners + mouse drag-to-pan in read/edit map mode (touch uses native momentum scrolling).
  const panRef = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const onViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (design || e.pointerType !== "mouse" || e.button !== 0) return;
    const el = scrollRef.current;
    if (!el) return;
    panRef.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
  };
  useEffect(() => {
    if (drag) setInspect(null);
  }, [drag]);
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (holdRef.current.timer !== null && Math.hypot(e.clientX - holdRef.current.x, e.clientY - holdRef.current.y) > 8) {
        clearHoldTimer();
      }
      const p = panRef.current;
      const el = scrollRef.current;
      if (!design && p && el) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        if (!p.moved && Math.hypot(dx, dy) > 4) p.moved = true;
        if (p.moved) {
          el.scrollLeft = p.left - dx;
          el.scrollTop = p.top - dy;
        }
      }
    };
    const onUp = () => {
      clearHoldTimer();
      if (holdRef.current.fired) {
        holdRef.current.fired = false;
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 350);
      }
      if (panRef.current?.moved) {
        suppressClickRef.current = true;
        setTimeout(() => { suppressClickRef.current = false; }, 0);
      }
      panRef.current = null;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInspect(null);
    };
    const onOutsideDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("[data-inspect-card]")) return;
      setInspect((cur) => (cur?.pinned ? null : cur));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onOutsideDown);
    return () => {
      clearHideTimer();
      clearHoldTimer();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onOutsideDown);
    };
  }, [design, scrollRef]);

  useEffect(() => {
    if (!drag || !design) return;
    const move = (e: PointerEvent) => {
      const el = boardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const xCm = ((e.clientX - rect.left - WALL) / Z) * CELL, yCm = ((e.clientY - rect.top - WALL) / Z) * CELL;
      const cur = layoutRef.current;
      if (drag.mode === "bw" || drag.mode === "bh") {
        const min = minStore(cur.racks, templates);
        const next = drag.mode === "bw"
          ? { ...cur, width_cm: Math.max(min.w, Math.min(STORE_MAX.w, snap(xCm, 100))) }
          : { ...cur, height_cm: Math.max(min.h, Math.min(STORE_MAX.h, snap(yCm, 100))) };
        if (next.width_cm !== cur.width_cm || next.height_cm !== cur.height_cm) design.onChange({ ...next, door_offset_cm: Math.min(next.door_offset_cm, doorEdge(next) - next.door_width_cm) });
        return;
      }
      if (drag.mode === "door") {
        const pos = cur.door_side === "left" || cur.door_side === "right" ? yCm : xCm;
        const offset = Math.max(0, Math.min(doorEdge(cur) - cur.door_width_cm, snap(pos - cur.door_width_cm / 2, CELL)));
        if (offset !== cur.door_offset_cm) design.onChange({ ...cur, door_offset_cm: offset });
        return;
      }
      const index = cur.racks.findIndex((r) => r.key === drag.key);
      if (index < 0) return;
      const rack = cur.racks[index];
      const next = clampRack({ ...rack, x_cm: (Math.floor(xCm / CELL) - (drag.dx ?? 0)) * CELL, y_cm: (Math.floor(yCm / CELL) - (drag.dy ?? 0)) * CELL }, templates, cur);
      if (next.x_cm === rack.x_cm && next.y_cm === rack.y_cm) return;
      design.onChange({ ...cur, racks: cur.racks.map((r, i) => (i === index ? next : r)) });
    };
    const up = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [drag, design, Z, templates]);

  const start = (mode: Drag["mode"]) => (e: ReactPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setDrag({ mode });
  };

  const grid = design ? "var(--map-grid)" : "color-mix(in srgb, var(--map-grid) 55%, transparent)";
  const vertical = layout.door_side === "left" || layout.door_side === "right";
  const doorStyle: CSSProperties = {
    position: "absolute", background: "var(--map-door)", cursor: design ? (vertical ? "ns-resize" : "ew-resize") : undefined, touchAction: "none",
    ...(vertical ? { top: px(layout.door_offset_cm), height: px(layout.door_width_cm), width: WALL + (design ? 4 : 0), [layout.door_side]: -WALL - (design ? 2 : 0) }
      : { left: px(layout.door_offset_cm), width: px(layout.door_width_cm), height: WALL + (design ? 4 : 0), [layout.door_side]: -WALL - (design ? 2 : 0) }),
  };
  const doorLabel: CSSProperties = {
    position: "absolute", fontSize: 11, color: "var(--map-door)", whiteSpace: "nowrap", pointerEvents: "none",
    ...(vertical ? { top: px(layout.door_offset_cm) - 18, [layout.door_side]: -WALL } : { left: px(layout.door_offset_cm), [layout.door_side]: -22 }),
  };

  return (
    // LTR scroll box: scrolling starts at the store's origin (top-left), where the door and the first racks usually are.
    <div
      ref={scrollRef}
      dir="ltr"
      onPointerDown={onViewportPointerDown}
      className={`overflow-auto ${fullHeight ? "min-h-0 flex-1 rounded-none" : "rounded-xl"}`}
      style={{
        ...(fullHeight ? {} : { maxHeight: "calc(100dvh - 150px)", minHeight: 220 }),
        background: "var(--map-backdrop)",
        padding: fullHeight ? "44px 32px 32px 24px" : "52px 40px 40px 30px",
        touchAction: design ? undefined : "pan-x pan-y",
      }}
    >
      <div
        ref={boardRef}
        className="relative select-none"
        style={{
          width: px(layout.width_cm), height: px(layout.height_cm), border: `${WALL}px solid var(--map-wall)`, borderRadius: 4, boxSizing: "content-box",
          backgroundColor: "var(--map-floor)",
          backgroundImage: `linear-gradient(${grid} 1px, transparent 1px), linear-gradient(90deg, ${grid} 1px, transparent 1px)`,
          backgroundSize: `${2 * Z}px ${2 * Z}px`, touchAction: drag ? "none" : undefined,
        }}
      >
        <span aria-hidden="true" style={doorStyle} onPointerDown={design ? start("door") : undefined} title={design ? "ورودی را در امتداد دیوار بکشید" : undefined} />
        <span dir="rtl" style={doorLabel}>ورودی</span>
        {layout.racks.map((rack) => {
          const t = templates.get(rack.template_id);
          if (!t) return null;
          const [fw, fh] = footprint(t, rack.rotation);
          const on = design?.selected === rack.key;
          const found = hits?.has(rack.key);
          const [total, filled] = placed(rack, t);
          const outline = design?.overlap.has(rack.key) ? "2px solid var(--danger)" : on ? "2px dashed var(--accent)" : found ? "3px solid var(--warning)" : undefined;
          const summary = rackInspectPayload(rack, t);
          const inspectHandlers: InspectHandlers = {
            onHoverEnter: showHover,
            onHoverLeave: leaveToRack,
            onTouchHoldStart: startTouchHold,
            onSelectElement: design || !onOpen ? undefined : (elKey) => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              setInspect(null);
              onOpen(rack.key, elKey);
            },
          };
          return (
            <div
              key={rack.key}
              data-rack-key={rack.key}
              role="button"
              tabIndex={0}
              aria-label={`${rack.code}، ${toFaDigits(filled)} از ${toFaDigits(total)} جایگاه کالا دارد`}
              aria-pressed={design ? on : undefined}
              onContextMenu={(e) => {
                if (!design && (holdRef.current.timer !== null || holdRef.current.fired || inspect?.pinned)) e.preventDefault();
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === "touch") return;
                if ((e.target as HTMLElement).closest?.("[data-slot-hover]")) return;
                showHover(e.currentTarget, summary);
              }}
              onPointerLeave={() => scheduleHide()}
              onFocus={(e) => {
                if (e.target === e.currentTarget) showHover(e.currentTarget, summary);
              }}
              onBlur={() => scheduleHide()}
              onClick={() => {
                if (design || suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                setInspect(null);
                onOpen?.(rack.key, null);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                if (design) design.onSelect(rack.key);
                else onOpen?.(rack.key, null);
              }}
              onPointerDown={(e) => {
                if (design) {
                  e.preventDefault();
                  setInspect(null);
                  const r = e.currentTarget.getBoundingClientRect();
                  design.onSelect(rack.key);
                  setDrag({ mode: "move", key: rack.key, dx: Math.floor((e.clientX - r.left) / Z), dy: Math.floor((e.clientY - r.top) / Z) });
                  return;
                }
                startTouchHold(e, summary);
              }}
              style={{
                position: "absolute", left: px(rack.x_cm), top: px(rack.y_cm), width: px(fw), height: px(fh), boxSizing: "border-box", borderRadius: 4,
                cursor: design ? (drag?.key === rack.key ? "grabbing" : "grab") : "pointer",
                zIndex: on ? 3 : 1, opacity: hits && !found ? 0.3 : 1, outline, outlineOffset: on ? 3 : 2, touchAction: design ? "none" : undefined,
              }}
            >
              {t.kind === "hub"
                ? <HubArms rack={rack} t={t} Z={Z} codesOn={codesOn} inspect={inspectHandlers} interactive={!design} />
                : <LinePieces rack={rack} t={t} Z={Z} codesOn={codesOn} inspect={inspectHandlers} interactive={!design} />}
              <span style={{ position: "absolute", ...(t.kind === "hub" ? { right: -34, top: -20 } : { right: -2, top: -17 }), padding: "0 5px", borderRadius: 4,
                background: "var(--map-floor)", fontSize: 11, fontWeight: 700, lineHeight: "15px", color: on ? "var(--accent)" : "var(--text-secondary)", pointerEvents: "none", whiteSpace: "nowrap", zIndex: 5 }}>
                {rack.code}
              </span>
              {on && design && !drag ? (
                <span dir="rtl" onPointerDown={(e) => e.stopPropagation()}
                  className="absolute z-[6] flex gap-0.5 whitespace-nowrap rounded-[10px] border border-line bg-elevated p-[3px] shadow-soft"
                  style={{ left: "50%", transform: "translateX(-50%)", bottom: "calc(100% + 20px)" }}>
                  {TOOLS.map(([tool, label, hint]) => (
                    <button key={tool} type="button" title={hint || undefined} aria-label={hint || undefined}
                      onClick={(e) => (e.stopPropagation(), design.onTool(tool, rack.key))}
                      className={`min-h-[26px] cursor-pointer rounded-[7px] border-0 bg-transparent px-[9px] text-xs hover:bg-hover ${tool === "delete" ? "text-rose" : "text-ink"}`}>
                      {label}
                    </button>
                  ))}
                </span>
              ) : null}
            </div>
          );
        })}
        {design ? (
          <>
            <span title="عرض فروشگاه را بکشید" onPointerDown={start("bw")} style={{ position: "absolute", right: -14 - WALL, top: "calc(50% - 26px)", width: 10, height: 52, borderRadius: 5, background: "var(--map-wall)", cursor: "ew-resize", touchAction: "none" }} />
            <span title="طول فروشگاه را بکشید" onPointerDown={start("bh")} style={{ position: "absolute", bottom: -14 - WALL, left: "calc(50% - 26px)", width: 52, height: 10, borderRadius: 5, background: "var(--map-wall)", cursor: "ns-resize", touchAction: "none" }} />
          </>
        ) : null}
      </div>
      {inspect ? (
        <InspectCard
          inspect={inspect}
          onHoverCard={clearHideTimer}
          onLeaveCard={scheduleHide}
          onClose={() => setInspect(null)}
          canOpen={!design && !!onOpen}
          onOpenRack={onOpen ? () => {
            const target = inspect;
            setInspect(null);
            onOpen(target.rackKey, target.elKey ?? null);
          } : undefined}
        />
      ) : null}
    </div>
  );
}
