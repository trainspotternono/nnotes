import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Page, PaperColor } from '../../shared/types';
import { PaperBackground } from '../paper/PaperBackground';
import { PdfCanvas } from '../pdf/PdfCanvas';
import type { PdfRegion } from '../pdf/pdf';
import {
  clampZoom, computeLayout, contentOffset, fitZoom, nearestPage, pageAt, screenToDoc, scrollForAnchor, singleLayout, visiblePages,
  type Layout, type PageRect, type ScrollDirection,
} from './layout';
import type { SavedView } from './viewMemory';
import { MomentumScroller, VelocityTracker } from './momentum';
import { beyondSlop, contactSizeOf, isPalmSize, mayGlide, penNear, shouldUndoPan, touchMayNavigate } from './palmGuard';

export interface StageHandle {
  zoomTo(zoom: number, anchor?: { sx: number; sy: number }): void;
  zoomBy(factor: number): void;
  fit(mode: 'width' | 'page'): void;
  /** Seite unter diesem Bildschirmpunkt auf Fensterbreite zoomen; die Höhe unter dem Zeiger bleibt stehen */
  fitWidthAt(clientX: number, clientY: number): void;
  scrollToPage(index: number, smooth?: boolean): void;
  /** Stelle einer Seite ins obere Bilddrittel holen; false = Bühne noch nicht bereit */
  scrollToPoint(index: number, x: number, y: number, smooth?: boolean): boolean;
  /** Bildschirmpunkt (clientX/Y) → Seite + Seitenkoordinaten in pt (für den Touch-Monitor) */
  docAt(clientX: number, clientY: number): { page: number; x: number; y: number } | null;
}

export interface ViewInfo {
  zoom: number;
  currentPage: number;
}

/** Zeichen-Eingabe, die die Bühne an die Stift-Engine weiterreicht (Meilenstein 3). */
export interface InkInput {
  /** true = Bühne übernimmt diesen Pointer für Tinte/Radierer. */
  wantsPointer(e: PointerEvent): boolean;
  down(e: PointerEvent, ctx: InkContext): void;
  move(e: PointerEvent, ctx: InkContext): void;
  up(e: PointerEvent, ctx: InkContext): void;
  cancel(e: PointerEvent, ctx: InkContext): void;
  /** Geste eines Pointers verwerfen (z. B. wenn sich zwei Finger als Zoom-Geste herausstellen) */
  cancelPointer(pointerId: number): void;
  /** Zeichenmodus per Touch: zwei fast gleichzeitige, nahe Finger = Navigation statt zwei Striche */
  allowTwoFingerNav?(): boolean;
  /** Handflächen-Schwelle in px (Kontaktgröße), für die Handballen-Erkennung beim Verschieben */
  palmThreshold?(): number;
  /** Zwei Finger, der erste auf einer Form/Haftnotiz: Objekt skalieren statt zoomen (a = erster Finger, Dokument-pt) */
  objectPinch?(a: { x: number; y: number }, b: { x: number; y: number }, ctx: InkContext): ObjectPinch | null;
}

/** Laufendes Skalieren eines Objekts mit zwei Fingern */
export interface ObjectPinch {
  update(a: { x: number; y: number }, b: { x: number; y: number }): void;
  end(): void;
  cancel(): void;
}

/** Zwei Touch-Kontakte innerhalb dieses Zeitfensters und Abstands gelten als Zoom/Verschieben. */
export const TWO_FINGER_MS = 160;
export const TWO_FINGER_PX = 300;

/** Doppelklick (Maus) bzw. Doppeltippen (Finger): höchstens so lange und so weit auseinander */
const DOUBLE_MS = 400;
const DOUBLE_PX = { mouse: 6, touch: 24 };
/** ab diesem Weg ist es Ziehen/Wischen, kein Tippen */
const TAP_SLOP_PX = 8;

export interface InkContext {
  layout: Layout;
  zoom: number;
  /** Viewport-Punkt → Dokumentpunkt */
  toDoc(sx: number, sy: number): { x: number; y: number };
  pageAt(x: number, y: number): PageRect | null;
  viewportRect(): DOMRect;
}

/** Wird bei jeder Ansichtsänderung aufgerufen (für Canvas-Rendering der Tinte). */
export type ViewportListener = (v: {
  layout: Layout;
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  contentW: number;
  contentH: number;
}) => void;

interface Props {
  pages: Page[];
  /** Seitengröße je Seite in pt */
  sizes: { w: number; h: number }[];
  paperColor: PaperColor;
  direction: ScrollDirection;
  onView: (v: ViewInfo) => void;
  ink?: InkInput;
  onViewport?: ViewportListener;
  /** Ebenen im scrollbaren Inhalt (scrollen mit dem Papier) */
  contentOverlay?: React.ReactNode;
  /** Bedienbare Elemente im scrollbaren Inhalt (Sprungmarken) */
  renderContent?: (v: { layout: Layout; zoom: number; offsetX: number; offsetY: number }) => React.ReactNode;
  overlay?: React.ReactNode;
  /** DOM-Overlay, das bei jeder Ansichtsänderung neu positioniert wird (Pins, Textfeld, Auswahlleiste). */
  renderOverlay?: (v: Parameters<ViewportListener>[0]) => React.ReactNode;
  cursor?: string;
  /** Vollbild: nur diese Seite zeigen, bildschirmfüllend (null = normale Ansicht) */
  single?: number | null;
  /** Im Vollbild soll eine andere Seite gezeigt werden */
  onSingle?: (index: number) => void;
  /** Erster Klick/Tipp, aus dem ein Doppelklick werden kann */
  onTap?: () => void;
  /** Doppelklick (Maus) oder Doppeltippen (Finger beim Verschieben); true = erledigt, das Werkzeug bekommt den zweiten Klick nicht */
  onDoubleTap?: (p: { clientX: number; clientY: number; touch: boolean }) => boolean;
  /** Zuletzt angesehene Stelle, die beim ersten Anzeigen wiederhergestellt wird */
  initialView?: SavedView | null;
  /** Meldet bei jeder Scroll-/Zoomänderung die aktuelle Stelle (zum Merken) */
  onViewState?: (v: SavedView) => void;
}

const WHEEL_ZOOM_SPEED = 0.0022;

export const PageStage = forwardRef<StageHandle, Props>(function PageStage(
  { pages, sizes, paperColor, direction, onView, ink, onViewport, contentOverlay, renderContent, overlay, renderOverlay, cursor, initialView, onViewState, single = null, onSingle, onTap, onDoubleTap },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  const [vp, setVp] = useState({ w: 0, h: 0 });
  const [scroll, setScroll] = useState({ left: 0, top: 0 });
  const pendingAnchor = useRef<{ dx: number; dy: number; sx: number; sy: number } | null>(null);
  const pendingPage = useRef<number | null>(null);

  const layout = useMemo(() => (single === null ? computeLayout(sizes, direction) : singleLayout(sizes, single, direction)), [sizes, direction, single]);
  const metrics = useMemo(() => ({ zoom: zoom || 1, viewportW: vp.w, viewportH: vp.h }), [zoom, vp]);
  const offset = useMemo(() => contentOffset(layout, metrics), [layout, metrics]);

  // Aktuelle Werte für Event-Handler ohne Neu-Registrierung
  const live = useRef({ layout, metrics, zoom, offset, single, onSingle, onTap, onDoubleTap });
  live.current = { layout, metrics, zoom, offset, single, onSingle, onTap, onDoubleTap };

  // Nachlauf nach dem Loslassen einer Verschiebe-Geste
  const momentum = useRef<MomentumScroller | null>(null);
  const tracker = useRef(new VelocityTracker());
  const stopMomentum = useCallback(() => momentum.current?.stop(), []);
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    const m = new MomentumScroller(el, () => el.classList.remove('gliding'));
    momentum.current = m;
    return () => {
      m.stop();
      momentum.current = null;
    };
  }, []);

  // Viewport-Größe beobachten; beim ersten Messen auf Seitenbreite zoomen.
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    const ro = new ResizeObserver(() => setVp({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setVp({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Gibt es eine gemerkte Stelle, stattdessen dorthin (Seite + Position + Zoom).
  const restore = useRef(initialView ?? null);
  useLayoutEffect(() => {
    if (zoom !== 0 || vp.w <= 0) return;
    const r = restore.current;
    restore.current = null;
    const p = r ? layout.pages[Math.min(r.page, layout.pages.length - 1)] : undefined;
    if (r && p) {
      pendingAnchor.current = { dx: p.x + r.fx * p.w, dy: p.y + r.fy * p.h, sx: vp.w / 2, sy: vp.h / 2 };
      setZoom(clampZoom(r.zoom));
      return;
    }
    setZoom(Math.min(1.6, fitZoom(layout.pages[0]?.w ?? 595, layout.pages[0]?.h ?? 842, vp.w, vp.h, 'width')));
  }, [zoom, vp, layout]);

  // Nach Zoom-/Layoutänderung die Scrollposition so setzen, dass der Anker stehen bleibt.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !zoom) return;
    const a = pendingAnchor.current;
    if (a) {
      const s = scrollForAnchor(layout, metrics, a.dx, a.dy, a.sx, a.sy);
      el.scrollLeft = s.left;
      el.scrollTop = s.top;
      pendingAnchor.current = null;
    }
    if (pendingPage.current !== null) {
      const p = layout.pages[Math.min(pendingPage.current, layout.pages.length - 1)];
      if (p) {
        el.scrollTop = direction === 'vertical' ? offset.y + p.y * zoom - 16 : 0;
        el.scrollLeft = direction === 'horizontal' ? offset.x + p.x * zoom - 16 : el.scrollLeft;
      }
      pendingPage.current = null;
    }
    setScroll({ left: el.scrollLeft, top: el.scrollTop });
  }, [zoom, layout, metrics, offset, direction]);

  // Vollbild: Seite einpassen (beim Einschalten, Blättern, anderer Bildschirmgröße); danach zurück zur vorherigen Ansicht
  const normalView = useRef<SavedView | null>(initialView ?? null);
  const shownSingle = useRef<number | null>(null);
  const slideW = single === null ? 0 : (sizes[single]?.w ?? 0);
  const slideH = single === null ? 0 : (sizes[single]?.h ?? 0);
  useLayoutEffect(() => {
    if (vp.w <= 0 || vp.h <= 0) return;
    const was = shownSingle.current;
    shownSingle.current = single;
    if (single !== null) {
      if (!slideW || !slideH) return;
      momentum.current?.stop();
      pendingAnchor.current = null;
      pendingPage.current = null;
      setZoom(fitZoom(slideW, slideH, vp.w, vp.h, 'page', 0));
      return;
    }
    if (was === null) return;
    const v = normalView.current;
    const p = layout.pages[Math.min(was, layout.pages.length - 1)];
    if (!p) return;
    const z = v?.zoom ?? fitZoom(p.w, p.h, vp.w, vp.h, 'width');
    if (v && v.page === was) pendingAnchor.current = { dx: p.x + v.fx * p.w, dy: p.y + v.fy * p.h, sx: vp.w / 2, sy: vp.h / 2 };
    else pendingPage.current = was;
    setZoom(clampZoom(z));
    setVp((o) => ({ ...o })); // Anker auch anwenden, wenn der Zoom zufällig gleich bleibt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [single, slideW, slideH, vp.w, vp.h]);

  const zoomTo = useCallback((z: number, anchor?: { sx: number; sy: number }) => {
    const el = scrollRef.current;
    const { layout: l, metrics: m, zoom: cur } = live.current;
    if (!el || !cur) return;
    momentum.current?.stop();
    const next = clampZoom(z);
    if (Math.abs(next - cur) < 1e-4) return;
    const sx = anchor?.sx ?? m.viewportW / 2;
    const sy = anchor?.sy ?? m.viewportH / 2;
    const d = screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, sx, sy);
    pendingAnchor.current = { dx: d.x, dy: d.y, sx, sy };
    setZoom(next);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      zoomTo,
      zoomBy: (f) => zoomTo(live.current.zoom * f),
      fit: (mode) => {
        const { metrics: m, single: only } = live.current;
        const el = scrollRef.current;
        if (!el) return;
        stopMomentum();
        if (only !== null) {
          const r = live.current.layout.pages[only];
          if (r) setZoom(fitZoom(r.w, r.h, m.viewportW, m.viewportH, 'page', 0));
          return;
        }
        const page = nearestPage(live.current.layout, ...centerDoc(el));
        pendingPage.current = page;
        const rect = live.current.layout.pages[page];
        if (rect) setZoom(fitZoom(rect.w, rect.h, m.viewportW, m.viewportH, mode));
      },
      fitWidthAt: (clientX, clientY) => {
        const el = scrollRef.current;
        const { layout: l, metrics: m, zoom: z } = live.current;
        if (!el || !z) return;
        const r = el.getBoundingClientRect();
        const sy = clientY - r.top;
        const d = screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, clientX - r.left, sy);
        const p = l.pages[nearestPage(l, d.x, d.y)];
        if (!p) return;
        stopMomentum();
        pendingAnchor.current = { dx: p.x + p.w / 2, dy: d.y, sx: m.viewportW / 2, sy };
        setZoom(fitZoom(p.w, p.h, m.viewportW, m.viewportH, 'width'));
        setVp((o) => ({ ...o })); // auch bei unverändertem Zoom auf die Seite ausrichten
      },
      scrollToPage: (index, smooth = true) => {
        const el = scrollRef.current;
        const { layout: l, zoom: z, offset: o } = live.current;
        const p = l.pages[index];
        if (!el || !p) return;
        stopMomentum();
        if (live.current.single !== null) {
          live.current.onSingle?.(index);
          return;
        }
        const target = direction === 'vertical' ? { top: o.y + p.y * z - 16 } : { left: o.x + p.x * z - 16 };
        el.scrollTo({ ...target, behavior: smooth ? 'smooth' : 'auto' });
      },
      scrollToPoint: (index, x, y, smooth = true) => {
        const el = scrollRef.current;
        const { layout: l, zoom: z, offset: o, metrics: m } = live.current;
        const p = l.pages[index];
        if (!el || !p || !z || !m.viewportH) return false;
        stopMomentum();
        if (live.current.single !== null) {
          live.current.onSingle?.(index);
          return true;
        }
        el.scrollTo({ left: o.x + (p.x + x) * z - m.viewportW / 2, top: o.y + (p.y + y) * z - m.viewportH / 3, behavior: smooth ? 'smooth' : 'auto' });
        return true;
      },
      docAt: (clientX, clientY) => {
        const el = scrollRef.current;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const { layout: l, metrics: m } = live.current;
        const d = screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, clientX - r.left, clientY - r.top);
        const p = pageAt(l, d.x, d.y);
        return p ? { page: p.index, x: d.x - p.x, y: d.y - p.y } : null;
      },
    }),
    [zoomTo, direction, stopMomentum],
  );

  function centerDoc(el: HTMLDivElement): [number, number] {
    const { layout: l, metrics: m } = live.current;
    const d = screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, m.viewportW / 2, m.viewportH / 2);
    return [d.x, d.y];
  }

  // Beim Wechsel der Scrollrichtung die aktuelle Seite im Blick behalten.
  const lastPage = useRef(0);
  const lastDirection = useRef(direction);
  if (lastDirection.current !== direction) {
    lastDirection.current = direction;
    pendingPage.current = lastPage.current;
  }

  // Aktuelle Seite + Zoom melden
  const viewState = useRef(onViewState);
  viewState.current = onViewState;
  useEffect(() => {
    if (!zoom || !scrollRef.current) return;
    const [x, y] = centerDoc(scrollRef.current);
    lastPage.current = nearestPage(layout, x, y);
    onView({ zoom, currentPage: lastPage.current });
    const p = layout.pages[lastPage.current];
    if (p && p.w > 0 && p.h > 0) {
      const f = (n: number) => Math.min(1, Math.max(0, n));
      const v = normalView.current;
      if (single === null && shownSingle.current === null && !pendingAnchor.current) {
        normalView.current = { page: lastPage.current, fx: f((x - p.x) / p.w), fy: f((y - p.y) / p.h), zoom };
        viewState.current?.(normalView.current);
      } else if (single !== null) {
        // im Vollbild nur die Seite merken, nicht den Vollbild-Zoom
        viewState.current?.(v && v.page === single ? v : { page: single, fx: 0.5, fy: 0.3, zoom: v?.zoom ?? zoom });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, scroll, layout, onView]);

  // Viewport an Tinten-Renderer melden
  useLayoutEffect(() => {
    if (!zoom || !onViewport) return;
    onViewport({ layout, zoom, scrollLeft: scroll.left, scrollTop: scroll.top, offsetX: offset.x, offsetY: offset.y, width: vp.w, height: vp.h, contentW: offset.scrollW, contentH: offset.scrollH });
  }, [onViewport, layout, zoom, scroll, offset, vp]);

  // Strg + Mausrad / Touchpad-Pinch (kommt in Chromium als ctrl+wheel) = Zoom am Cursor
  useEffect(() => {
    const el = scrollRef.current!;
    const onWheel = (e: WheelEvent) => {
      momentum.current?.stop();
      if (!e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const f = Math.min(1.35, Math.max(0.74, Math.exp(-e.deltaY * unit * WHEEL_ZOOM_SPEED)));
      const r = el.getBoundingClientRect();
      zoomTo(live.current.zoom * f, { sx: e.clientX - r.left, sy: e.clientY - r.top });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  // ------------------------------------------------ Pointer: Gesten + Tinte
  const gesture = useRef<{
    touches: Map<number, { x: number; y: number }>;
    /** armed = Totzone überschritten, erst dann wird wirklich verschoben */
    pan: { id: number; x: number; y: number; left: number; top: number; armed: boolean } | null;
    pinch: { dist: number; zoom: number; dx: number; dy: number } | null;
    /** Zwei-Finger-Skalieren eines Objekts (statt Zoom): beteiligte Finger in Reihenfolge */
    objPinch: { h: ObjectPinch; ids: [number, number] } | null;
    /** laufende Zeichen-/Werkzeug-Gesten: pointerId → Typ, Startzeit, letzte Position (Multi-Touch) */
    ink: Map<number, { type: string; t: number; x: number; y: number }>;
    /** Handballen-Erkennung: letztes Stift-Signal (auch Schweben), ignorierte Kontakte, Start des Touch-Verschiebens */
    penSeenAt: number;
    ignored: Set<number>;
    panOrigin: { left: number; top: number; t: number } | null;
    maxSize: number;
    /** letzter kurzer Klick/Tipp (für Doppelklick) */
    tap: { id: number; type: string; x: number; y: number; t: number; second: boolean } | null;
  }>({ touches: new Map(), pan: null, pinch: null, objPinch: null, ink: new Map(), penSeenAt: -1e9, ignored: new Set(), panOrigin: null, maxSize: 0, tap: null });
  const spaceDown = useRef(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        spaceDown.current = true;
        scrollRef.current?.classList.add('panning-ready');
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown.current = false;
        scrollRef.current?.classList.remove('panning-ready');
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const inkCtx = useCallback((): InkContext => {
    const el = scrollRef.current!;
    const { layout: l, metrics: m, zoom: z } = live.current;
    return {
      layout: l,
      zoom: z,
      toDoc: (sx, sy) => screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, sx, sy),
      pageAt: (x, y) => pageAt(l, x, y),
      viewportRect: () => el.getBoundingClientRect(),
    };
  }, []);

  useEffect(() => {
    const el = scrollRef.current!;
    const g = gesture.current;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const toDocPt = (p: { x: number; y: number }) => {
      const { layout: l, metrics: m } = live.current;
      return screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, p.x, p.y);
    };
    const startPinch = () => {
      const [[ida, a], [idb, b]] = [...g.touches.entries()];
      // erster Finger auf Form/Haftnotiz → Objekt skalieren
      const h = ink?.objectPinch?.(toDocPt(a), toDocPt(b), inkCtx());
      if (h) {
        momentum.current?.stop();
        if (g.panOrigin) undoPan();
        g.objPinch = { h, ids: [ida, idb] };
        g.pinch = null;
        g.pan = null;
        g.panOrigin = null;
        g.tap = null;
        return;
      }
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const { layout: l, metrics: m, zoom: z } = live.current;
      const d = screenToDoc(l, m, { left: el.scrollLeft, top: el.scrollTop }, mid.x, mid.y);
      g.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: z, dx: d.x, dy: d.y };
      g.pan = null;
      g.panOrigin = null;
    };

    const penActive = () => [...g.ink.values()].some((v) => v.type === 'pen');
    const track = () => tracker.current.add(performance.now(), el.scrollLeft, el.scrollTop);
    const beginPan = (id: number, p: { x: number; y: number }, touchOnly = false) => {
      g.pan = { id, x: p.x, y: p.y, left: el.scrollLeft, top: el.scrollTop, armed: !touchOnly };
      tracker.current.reset();
      track();
    };
    const palmT = () => ink?.palmThreshold?.() ?? 0;
    // Stift-Signale überall mitbekommen – auch Schweben über Bühne oder Leisten (Capture vor allen anderen Handlern)
    const notePen = (e: PointerEvent) => {
      if (e.pointerType === 'pen') g.penSeenAt = performance.now();
    };
    /** Touch-Verschieben zurücknehmen (Handballen hat gescrollt, bevor er erkannt wurde) */
    const undoPan = () => {
      if (!g.panOrigin) return;
      momentum.current?.stop();
      el.scrollLeft = g.panOrigin.left;
      el.scrollTop = g.panOrigin.top;
      g.panOrigin = null;
    };
    const ignoreTouch = (id: number) => {
      g.ignored.add(id);
      g.touches.delete(id);
      if (g.pan?.id === id) g.pan = null;
    };
    const glide = (touch = false) => {
      const now = performance.now();
      const v = tracker.current.velocity(now);
      tracker.current.reset();
      const max = g.maxSize;
      g.maxSize = 0;
      if (touch && !mayGlide(now, g.penSeenAt, max, palmT())) return;
      momentum.current?.start(v);
      if (momentum.current?.running) el.classList.add('gliding');
    };

    const onDown = (e: PointerEvent) => {
      // Jede neue Berührung hält eine nachlaufende Ansicht sofort an (wie am Tablet)
      const now = performance.now();
      const p = local(e);
      const isTouch = e.pointerType === 'touch';
      if (isTouch) g.maxSize = Math.max(g.maxSize, contactSizeOf(e));
      // Handballen: Stift schwebt/schreibt gerade oder wurde eben abgehoben → Berührung komplett ignorieren
      if (isTouch && penNear(now, g.penSeenAt)) {
        ignoreTouch(e.pointerId);
        return;
      }
      // Stift setzt kurz nach einem Touch-Verschieben auf → das war der Handballen: Ansicht zurücksetzen
      if (e.pointerType === 'pen' && g.panOrigin && shouldUndoPan(now, g.panOrigin.t)) undoPan();
      momentum.current?.stop();
      // Sprungmarken behandeln ihren Pointer selbst (antippen = springen, ziehen = verschieben)
      if (e.button === 0 && (e.target as Element).closest?.('.jump-mark')) return;
      // Doppelklick/Doppeltippen = Seitenbreite. Nie mit dem Stift (i-Punkte, Doppelpunkte) oder einem zeichnenden Finger.
      const tapType = e.pointerType === 'mouse' ? 'mouse' : isTouch && g.touches.size === 0 && !ink?.wantsPointer(e) && touchMayNavigate(now, g.penSeenAt, contactSizeOf(e), palmT()) ? 'touch' : null;
      const tap = g.tap;
      g.tap = null;
      if (tapType && e.button === 0 && !spaceDown.current && live.current.single === null) {
        const isDouble = !!tap && !tap.second && tap.type === tapType && now - tap.t < DOUBLE_MS && Math.hypot(tap.x - p.x, tap.y - p.y) <= DOUBLE_PX[tapType];
        // Maus sofort (sonst entstünde ein zweiter Punkt); Finger erst beim Loslassen – es könnte ein Wischen werden
        if (isDouble && !isTouch && live.current.onDoubleTap?.({ clientX: e.clientX, clientY: e.clientY, touch: false })) {
          e.preventDefault();
          return;
        }
        g.tap = { id: e.pointerId, type: tapType, x: p.x, y: p.y, t: now, second: isDouble && isTouch };
        live.current.onTap?.();
      }
      // Laufende Touch-Navigation (Zoom/Verschieben) oder Objekt-Skalieren: weitere Finger gehören dazu
      if (isTouch && (g.pinch || g.objPinch)) {
        g.touches.set(e.pointerId, p);
        return;
      }
      // Zeichenmodus per Touch: zweiter Finger kurz nach dem ersten und nah daneben → Zoom-Geste statt zweitem Strich
      if (isTouch && ink?.allowTwoFingerNav?.()) {
        const now = performance.now();
        const partner = [...g.ink.entries()].find(([, v]) => v.type === 'touch' && now - v.t < TWO_FINGER_MS && Math.hypot(v.x - p.x, v.y - p.y) < TWO_FINGER_PX);
        if (partner) {
          const [pid, v] = partner;
          ink.cancelPointer(pid);
          g.ink.delete(pid);
          g.touches = new Map([
            [pid, { x: v.x, y: v.y }],
            [e.pointerId, p],
          ]);
          startPinch();
          return;
        }
      }
      // Zeichnen/Radieren/Auswählen – mehrere Pointer gleichzeitig möglich (Multi-Touch, zwei Personen)
      if (ink && e.button !== 1 && !spaceDown.current && !(isTouch && penActive()) && ink.wantsPointer(e)) {
        g.ink.set(e.pointerId, { type: e.pointerType, t: performance.now(), x: p.x, y: p.y });
        if (e.pointerType === 'pen') {
          // Handballen lag evtl. schon auf: laufendes Verschieben/Zoomen per Touch beenden
          g.pan = null;
          g.pinch = null;
          g.touches.clear();
          g.panOrigin = null;
        }
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* synthetische Events */
        }
        ink.down(e, inkCtx());
        e.preventDefault();
        return;
      }
      // Handballen-Erkennung: Berührungen während einer Stift-Geste ignorieren (kein Scrollen unter dem Stift)
      if (isTouch && penActive()) return;
      // Touch während anderer Zeichengesten (z. B. Handfläche im Zeichenmodus) verschiebt die Ansicht nicht
      if (isTouch && g.ink.size > 0) return;
      if (isTouch) {
        // große Kontaktfläche (Handballen) scrollt nie
        if (!touchMayNavigate(now, g.penSeenAt, contactSizeOf(e), palmT())) {
          ignoreTouch(e.pointerId);
          return;
        }
        g.touches.set(e.pointerId, p);
        if (g.touches.size === 1) beginPan(e.pointerId, p, true);
        else if (g.touches.size === 2) startPinch();
        return;
      }
      // Mittlere Maustaste oder Leertaste + Ziehen = Verschieben
      if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
        e.preventDefault();
        beginPan(e.pointerId, p);
        el.classList.add('panning');
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* ignorieren */
        }
      }
    };

    const onMove = (e: PointerEvent) => {
      // gezogen statt geklickt → kein Doppelklick
      if (g.tap && g.tap.type === e.pointerType && e.buttons) {
        const q = local(e);
        if (Math.hypot(q.x - g.tap.x, q.y - g.tap.y) > TAP_SLOP_PX) g.tap = null;
      }
      const gi = g.ink.get(e.pointerId);
      if (gi && ink) {
        const q = local(e);
        gi.x = q.x;
        gi.y = q.y;
        ink.move(e, inkCtx());
        return;
      }
      if (g.ignored.has(e.pointerId)) return;
      const p = local(e);
      if (e.pointerType === 'touch' && g.touches.has(e.pointerId)) {
        const size = contactSizeOf(e);
        g.maxSize = Math.max(g.maxSize, size);
        // Kontakt wächst erst beim Abrollen zur Handfläche → Verschieben zurücknehmen und ignorieren
        if (isPalmSize(size, palmT()) && !g.pinch && !g.objPinch) {
          if (g.pan?.id === e.pointerId) undoPan();
          ignoreTouch(e.pointerId);
          return;
        }
      }
      if (g.touches.has(e.pointerId)) g.touches.set(e.pointerId, p);
      if (g.objPinch) {
        const [ia, ib] = g.objPinch.ids;
        const a = g.touches.get(ia);
        const b = g.touches.get(ib);
        if (a && b) g.objPinch.h.update(toDocPt(a), toDocPt(b));
        return;
      }
      if (g.pinch && g.touches.size >= 2) {
        const [a, b] = [...g.touches.values()];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const z = clampZoom((g.pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch.dist);
        pendingAnchor.current = { dx: g.pinch.dx, dy: g.pinch.dy, sx: mid.x, sy: mid.y };
        if (Math.abs(z - live.current.zoom) > 1e-4) {
          setZoom(z);
          // Während sich der Zoom ändert, ist die Scroll-Geschwindigkeit kein Wisch → nicht nachlaufen
          tracker.current.reset();
        } else {
          const s = scrollForAnchor(live.current.layout, live.current.metrics, g.pinch.dx, g.pinch.dy, mid.x, mid.y);
          el.scrollLeft = s.left;
          el.scrollTop = s.top;
          pendingAnchor.current = null;
          track();
        }
        return;
      }
      if (g.pan && g.pan.id === e.pointerId) {
        if (!g.pan.armed) {
          // Totzone: kurzes Auflegen/Zittern verschiebt nichts
          if (!beyondSlop(p.x - g.pan.x, p.y - g.pan.y)) return;
          g.pan = { ...g.pan, x: p.x, y: p.y, armed: true };
          g.panOrigin = { left: g.pan.left, top: g.pan.top, t: performance.now() };
          tracker.current.reset();
        }
        el.scrollLeft = g.pan.left - (p.x - g.pan.x);
        el.scrollTop = g.pan.top - (p.y - g.pan.y);
        track();
      }
    };

    const onUp = (e: PointerEvent) => {
      if (g.ink.has(e.pointerId) && ink) {
        g.ink.delete(e.pointerId);
        if (e.type === 'pointercancel') ink.cancel(e, inkCtx());
        else ink.up(e, inkCtx());
        return;
      }
      if (g.ignored.delete(e.pointerId)) return;
      g.touches.delete(e.pointerId);
      const cancelled = e.type === 'pointercancel';
      if (g.tap?.second && g.tap.id === e.pointerId) {
        const quick = performance.now() - g.tap.t < DOUBLE_MS;
        g.tap = null;
        if (!cancelled && quick && !g.pinch && live.current.onDoubleTap?.({ clientX: e.clientX, clientY: e.clientY, touch: true })) {
          g.pan = null;
          return;
        }
      }
      if (g.objPinch) {
        if (g.objPinch.ids.includes(e.pointerId)) {
          const { h } = g.objPinch;
          g.objPinch = null;
          if (cancelled) h.cancel();
          else h.end();
        }
        // restliche Finger verschieben danach nicht die Ansicht
        g.pan = null;
        return;
      }
      if (g.pinch && g.touches.size < 2) {
        g.pinch = null;
        const rest = [...g.touches.entries()][0];
        g.pan = rest ? { id: rest[0], x: rest[1].x, y: rest[1].y, left: el.scrollLeft, top: el.scrollTop, armed: true } : null;
        if (!rest && !cancelled) glide(true);
      } else if (g.pan?.id === e.pointerId) {
        const wasArmed = g.pan.armed;
        g.pan = null;
        el.classList.remove('panning');
        if (!cancelled && wasArmed) glide(e.pointerType === 'touch');
      }
    };

    // Mittlere Maustaste: Autoscroll des Browsers unterdrücken
    const onMouseDown = (e: MouseEvent) => e.button === 1 && e.preventDefault();
    // Stift „gedrückt halten“ bzw. Seitentaste löst unter Windows ein Kontextmenü aus – auf der Bühne nie gewünscht
    const onContextMenu = (e: Event) => e.preventDefault();

    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointerover'] as const) window.addEventListener(t, notePen, true);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('contextmenu', onContextMenu);
    return () => {
      for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointerover'] as const) window.removeEventListener(t, notePen, true);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('contextmenu', onContextMenu);
    };
  }, [ink, inkCtx]);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) setScroll({ left: el.scrollLeft, top: el.scrollTop });
  }, []);

  // Nur sichtbare Seiten (plus Vorlauf) bekommen ihre SVG-Vorlage.
  const z = zoom || 1;
  const viewDoc = { x: (scroll.left - offset.x) / z, y: (scroll.top - offset.y) / z, w: vp.w / z, h: vp.h / z };
  const visible = new Set(visiblePages(layout, viewDoc, 600).map((p) => p.index));

  return (
    <div className="stage" data-zoom={zoom.toFixed(3)}>
      <div ref={scrollRef} className="stage-scroll" onScroll={onScroll} style={{ cursor }} data-testid="stage">
        <div className="stage-content" style={{ width: offset.scrollW, height: offset.scrollH }}>
          {zoom > 0 &&
            layout.pages.filter((p) => single === null || p.index === single).map((p) => (
              <PageSheet
                key={pages[p.index].id}
                rect={p}
                left={offset.x + p.x * z}
                top={offset.y + p.y * z}
                zoom={z}
                template={pages[p.index].template}
                pdf={pages[p.index].pdf}
                rotation={pages[p.index].rotation ?? 0}
                paperColor={paperColor}
                visible={visible.has(p.index)}
                pdfView={pages[p.index].pdf && visible.has(p.index) ? pdfViewOf(p, viewDoc, pages[p.index].rotation ?? 0) : null}
              />
            ))}
          {/* Tinte und Auswahl: im Scrollbereich, damit sie sich exakt mit dem Papier bewegen */}
          <div className="content-overlay">
            {contentOverlay}
            {renderContent && zoom > 0 && renderContent({ layout, zoom, offsetX: offset.x, offsetY: offset.y })}
          </div>
        </div>
      </div>
      {overlay}
      {renderOverlay && zoom > 0 && (
        <div className="dom-overlay">
          {renderOverlay({ layout, zoom, scrollLeft: scroll.left, scrollTop: scroll.top, offsetX: offset.x, offsetY: offset.y, width: vp.w, height: vp.h, contentW: offset.scrollW, contentH: offset.scrollH })}
        </div>
      )}
    </div>
  );
});

const PageSheet = memo(function PageSheet({
  rect,
  left,
  top,
  zoom,
  template,
  pdf,
  rotation,
  paperColor,
  visible,
  pdfView,
}: {
  rect: PageRect;
  left: number;
  top: number;
  zoom: number;
  template: Page['template'];
  pdf?: Page['pdf'];
  rotation: number;
  paperColor: PaperColor;
  visible: boolean;
  /** sichtbarer Teil der PDF-Seite in pt (unverdrehte Koordinaten), null = nicht sichtbar */
  pdfView: PdfRegion | null;
}) {
  const cssW = rect.w * zoom;
  // Hintergrund in unverdrehter Größe, per CSS gedreht (Inhalte liegen bereits in der gedrehten Lage)
  const odd = rotation === 90 || rotation === 270;
  const bw = odd ? rect.h : rect.w;
  const bh = odd ? rect.w : rect.h;
  return (
    <div className={`page-sheet${pdf ? ' is-pdf' : ''}`} style={{ left, top, width: cssW, height: rect.h * zoom }} data-testid="page" data-page={rect.index} data-rotation={rotation}>
      <RotatedBackground rotation={rotation} baseW={bw * zoom} baseH={bh * zoom}>
        {pdf ? (
          // PDF-Seite: nur sichtbare Seiten werden gerendert (lazy), Auflösung folgt dem Zoom in Stufen
          <PdfCanvas pdf={pdf} pageW={bw} pageH={bh} cssWidth={bw * zoom} active={visible} view={pdfView} />
        ) : visible ? (
          <PaperBackground template={template} paperColor={paperColor} width={bw} height={bh} style={{ width: '100%', height: '100%', display: 'block' }} />
        ) : (
          <div className={`page-placeholder paper-${paperColor}`} />
        )}
      </RotatedBackground>
    </div>
  );
});

/** Dreht einen Hintergrund (Größe baseW×baseH in CSS-px) um seinen Mittelpunkt in die Seitenlage. */
export function RotatedBackground({ rotation, baseW, baseH, children }: { rotation: number; baseW: number; baseH: number; children: React.ReactNode }) {
  if (!rotation) return <>{children}</>;
  const odd = rotation === 90 || rotation === 270;
  const outerW = odd ? baseH : baseW;
  const outerH = odd ? baseW : baseH;
  return (
    <div
      className="rotated-bg"
      style={{ position: 'absolute', width: baseW, height: baseH, left: (outerW - baseW) / 2, top: (outerH - baseH) / 2, transform: `rotate(${rotation}deg)` }}
    >
      {children}
    </div>
  );
}

/**
 * Sichtbarer Teil einer Seite (Dokumentkoordinaten → unverdrehte Seitenkoordinaten in pt),
 * für den scharfen PDF-Ausschnitt. null = Seite nicht im Bild.
 */
export function pdfViewOf(rect: { x: number; y: number; w: number; h: number }, view: { x: number; y: number; w: number; h: number }, rotation: number): PdfRegion | null {
  const x0 = Math.max(0, view.x - rect.x);
  const y0 = Math.max(0, view.y - rect.y);
  const x1 = Math.min(rect.w, view.x + view.w - rect.x);
  const y1 = Math.min(rect.h, view.y + view.h - rect.y);
  if (x1 <= x0 || y1 <= y0) return null;
  const odd = rotation === 90 || rotation === 270;
  const bw = odd ? rect.h : rect.w;
  const bh = odd ? rect.w : rect.h;
  // Umkehrung der CSS-Drehung (im Uhrzeigersinn um die Mitte)
  switch (rotation) {
    case 90: // Seite (px,py) = (bh − by, bx)
      return { x: y0, y: bh - x1, w: y1 - y0, h: x1 - x0 };
    case 180:
      return { x: bw - x1, y: bh - y1, w: x1 - x0, h: y1 - y0 };
    case 270: // Seite (px,py) = (by, bw − bx)
      return { x: bw - y1, y: x0, w: y1 - y0, h: x1 - x0 };
    default:
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
}
