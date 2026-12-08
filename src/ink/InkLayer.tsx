import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { Page } from '../../shared/types';
import { visiblePages, type Layout } from '../editor/layout';
import type { WetItem } from '../tools/types';
import { coversView, inkWindow, type InkWindow } from './inkWindow';
import { drawPageContent, drawShape, drawStroke, onImageLoaded, pageHasAnimation } from './render';

export interface Viewport {
  layout: Layout;
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  /** Größe des scrollbaren Inhalts in CSS-px */
  contentW: number;
  contentH: number;
}

export interface InkLayerHandle {
  setViewport(v: Viewport): void;
}

export interface WetLayerHandle {
  setViewport(v: Viewport): void;
  drawWet(w: WetItem | null): void;
  /** Mehrere gleichzeitig entstehende Striche (Multi-Touch) */
  drawWetAll(items: WetItem[]): void;
}

export function sizeCanvas(c: HTMLCanvasElement, v: Viewport, dpr: number) {
  const w = Math.max(1, Math.round(v.width * dpr));
  const h = Math.max(1, Math.round(v.height * dpr));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
    c.style.width = `${v.width}px`;
    c.style.height = `${v.height}px`;
  }
}

/** Setzt die Transformation Seite → Bildschirm und schneidet auf die Seite zu. */
export function pageTransform(ctx: CanvasRenderingContext2D, v: Viewport, pageIndex: number, dpr: number, clip = true) {
  const p = v.layout.pages[pageIndex];
  const k = dpr * v.zoom;
  ctx.setTransform(k, 0, 0, k, dpr * (v.offsetX + p.x * v.zoom - v.scrollLeft), dpr * (v.offsetY + p.y * v.zoom - v.scrollTop));
  if (clip) {
    ctx.beginPath();
    ctx.rect(0, 0, p.w, p.h);
    ctx.clip();
  }
}

/**
 * Seiten-Zwischenspeicher fürs Scrollen: Der Inhalt einer Seite (Striche, Formen, Texte, Bilder) wird einmal
 * in Gerätepixeln gerendert und danach beim Scrollen nur noch verschoben. Das spart auf schwächeren Geräten
 * mit hoher Pixeldichte (z. B. Surface, devicePixelRatio 2) den Großteil der Arbeit pro Bildschirmframe.
 * Neu gerendert wird nur, wenn sich die Seite, die ausgeblendeten Elemente, der Zoom oder die Pixeldichte ändern.
 */
interface PageCache {
  page: Page;
  hidden: Set<string>;
  zoom: number;
  dpr: number;
  ink: HTMLCanvasElement;
  hl: HTMLCanvasElement | null;
}
/** größte zwischengespeicherte Seite in Gerätepixeln (darüber wird direkt gezeichnet, z. B. bei starkem Zoom) */
export const MAX_PAGE_CACHE_PIXELS = 16_000_000;
/** Während des Zoomens wird direkt gezeichnet; erst wenn der Zoom so lange ruht, entsteht der Zwischenspeicher. */
const ZOOM_SETTLE_MS = 140;

export const viewDocRect = (v: Viewport) => ({ x: (v.scrollLeft - v.offsetX) / v.zoom, y: (v.scrollTop - v.offsetY) / v.zoom, w: v.width / v.zoom, h: v.height / v.zoom });

/**
 * Zwei Canvas-Ebenen im scrollbaren Inhalt:
 *   hl  – Textmarker (multiply + Deckkraft: überlappende Striche dunkeln nicht nach)
 *   ink – Bilder, Formen, Stift, Texte
 * Sie liegen im selben Scrollbereich wie das Papier und decken den Bildschirm plus Vorlauf ab (inkWindow.ts).
 * Chromium scrollt in einem eigenen Thread: Nur so bewegen sich Papier und Handschrift im selben Bild. Eine feste
 * Ebene darüber müsste nachgezeichnet werden und würde beim Scrollen wackeln.
 */
export const InkLayer = forwardRef<InkLayerHandle, { pages: Page[]; hidden: Set<string>; darkPaper: boolean }>(function InkLayer({ pages, hidden, darkPaper }, ref) {
  const hlRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<{ v: Viewport; win: InkWindow; dpr: number } | null>(null);
  const vpRef = useRef<Viewport | null>(null);
  const state = useRef({ pages, hidden });
  const frame = useRef<number | null>(null);
  const caches = useRef(new Map<number, PageCache>());
  const zoomState = useRef({ zoom: 0, changedAt: 0, timer: 0 });
  const idle = useRef<number | null>(null);
  state.current = { pages, hidden };

  const render = useCallback(() => {
    frame.current = null;
    const view = vpRef.current;
    const hl = hlRef.current;
    const ink = inkRef.current;
    if (!view || !hl || !ink) return;
    const dpr = window.devicePixelRatio || 1;
    const win = inkWindow(view);
    drawn.current = { v: view, win, dpr };
    // Ab hier ist „Viewport“ der gezeichnete Ausschnitt des Inhalts (Bildschirm + Vorlauf)
    const v: Viewport = { ...view, scrollLeft: win.x, scrollTop: win.y, width: win.w, height: win.h };
    for (const c of [hl, ink]) {
      c.style.left = `${win.x}px`;
      c.style.top = `${win.y}px`;
    }
    sizeCanvas(hl, v, dpr);
    sizeCanvas(ink, v, dpr);
    const hctx = hl.getContext('2d')!;
    const ictx = ink.getContext('2d')!;
    for (const ctx of [hctx, ictx]) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, hl.width, hl.height);
    }
    // Zoom ändert sich gerade? Dann direkt zeichnen und den Zwischenspeicher erst nach dem Zoomen aufbauen.
    const zs = zoomState.current;
    const now = performance.now();
    if (v.zoom !== zs.zoom) {
      zs.zoom = v.zoom;
      zs.changedAt = now;
      window.clearTimeout(zs.timer);
      zs.timer = window.setTimeout(() => {
        if (frame.current === null) frame.current = requestAnimationFrame(renderRef.current);
      }, ZOOM_SETTLE_MS + 10);
    }
    const zoomSettled = now - zs.changedAt >= ZOOM_SETTLE_MS;
    const { hidden } = state.current;
    const seen = new Set<number>();
    let animating = false;
    for (const rect of visiblePages(v.layout, viewDocRect(v))) {
      const page = state.current.pages[rect.index];
      if (!page || (page.strokes.length === 0 && page.objects.length === 0)) continue;
      const animated = pageHasAnimation(page);
      if (animated) animating = true;
      const pw = Math.ceil(rect.w * v.zoom * dpr);
      const ph = Math.ceil(rect.h * v.zoom * dpr);
      const cacheable = !animated && zoomSettled && pw * ph <= MAX_PAGE_CACHE_PIXELS;
      if (cacheable) {
        seen.add(rect.index);
        let c = caches.current.get(rect.index);
        if (!c || c.page !== page || c.hidden !== hidden || c.zoom !== v.zoom || c.dpr !== dpr) {
          c = buildPageCache(page, hidden, v.zoom, dpr, rect.w, rect.h, c);
          caches.current.set(rect.index, c);
        }
        // Gerätepixel-genau verschieben (keine Unschärfe durch Zwischenpixel)
        const x = Math.round(dpr * (v.offsetX + rect.x * v.zoom - v.scrollLeft));
        const y = Math.round(dpr * (v.offsetY + rect.y * v.zoom - v.scrollTop));
        ictx.drawImage(c.ink, x, y);
        if (c.hl) hctx.drawImage(c.hl, x, y);
        continue;
      }
      hctx.save();
      ictx.save();
      pageTransform(hctx, v, rect.index, dpr);
      pageTransform(ictx, v, rect.index, dpr);
      drawPageContent(ictx, page, { hl: hctx, hidden });
      hctx.restore();
      ictx.restore();
    }
    // Nachbarseiten (bis eine Bildschirmhöhe entfernt) im Leerlauf vorbereiten, damit beim Weiterscrollen
    // keine Seite erst im Moment des Erscheinens gerendert werden muss; alles Weitere freigeben (Speicher).
    const near = zoomSettled ? visiblePages(view.layout, viewDocRect(view), Math.max(view.width, view.height) / view.zoom) : [];
    const keep = new Set([...seen, ...near.map((r) => r.index)]);
    for (const k of [...caches.current.keys()]) if (!keep.has(k)) caches.current.delete(k);
    const missing = near.filter((r) => {
      const page = state.current.pages[r.index];
      if (!page || (page.strokes.length === 0 && page.objects.length === 0) || pageHasAnimation(page)) return false;
      if (Math.ceil(r.w * v.zoom * dpr) * Math.ceil(r.h * v.zoom * dpr) > MAX_PAGE_CACHE_PIXELS) return false;
      const c = caches.current.get(r.index);
      return !c || c.page !== page || c.hidden !== hidden || c.zoom !== v.zoom || c.dpr !== dpr;
    });
    if (missing.length && idle.current === null) {
      const prepare = () => {
        idle.current = null;
        const vv = vpRef.current;
        if (!vv) return;
        const r = missing[0];
        const page = state.current.pages[r.index];
        if (page && vv.zoom === v.zoom) {
          caches.current.set(r.index, buildPageCache(page, state.current.hidden, vv.zoom, window.devicePixelRatio || 1, r.w, r.h, caches.current.get(r.index)));
          if (missing.length > 1) idle.current = requestIdle(prepare);
          missing.shift();
        }
      };
      idle.current = requestIdle(prepare);
    }
    // Sichtbare animierte GIFs: weiterzeichnen (~30 fps), sonst ruht die Ebene
    if (animating && anim.current === null) {
      anim.current = window.setTimeout(() => {
        anim.current = null;
        if (frame.current === null) frame.current = requestAnimationFrame(renderRef.current);
      }, 33);
    }
  }, []);
  const anim = useRef<number | null>(null);
  const renderRef = useRef(render);
  renderRef.current = render;

  const schedule = useCallback(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(render);
  }, [render]);

  useEffect(() => {
    schedule();
  }, [pages, hidden, schedule]);

  useEffect(() => {
    // Ein Bild ist fertig geladen → zwischengespeicherte Seiten neu rendern
    const off = onImageLoaded(() => {
      caches.current.clear();
      schedule();
    });
    return () => {
      off();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (anim.current !== null) window.clearTimeout(anim.current);
      window.clearTimeout(zoomState.current.timer);
      if (idle.current !== null) cancelIdle(idle.current);
      caches.current.clear();
    };
  }, [schedule]);

  useImperativeHandle(
    ref,
    () => ({
      setViewport(v) {
        vpRef.current = v;
        // Reines Scrollen innerhalb des Vorlaufs: nichts zu tun, die Ebenen scrollen mit dem Papier.
        const d = drawn.current;
        const same =
          d && d.v.layout === v.layout && d.v.zoom === v.zoom && d.v.offsetX === v.offsetX && d.v.offsetY === v.offsetY && d.v.width === v.width && d.v.height === v.height && d.dpr === (window.devicePixelRatio || 1);
        if (!same || !coversView(d.win, v)) render();
      },
    }),
    [render],
  );

  return (
    <>
      <canvas ref={hlRef} className={`ink-layer hl${darkPaper ? ' on-dark' : ''}`} data-testid="ink-hl" />
      <canvas ref={inkRef} className="ink-layer ink" data-testid="ink" />
    </>
  );
});

/** Der gerade entstehende Strich bzw. die eingerastete Form: feste Ebene über der Bühne (desynchronized = geringe Latenz). */
export const WetLayer = forwardRef<WetLayerHandle>(function WetLayer(_props, ref) {
  const wetRef = useRef<HTMLCanvasElement>(null);
  const wetCtx = useRef<CanvasRenderingContext2D | null>(null);
  const vpRef = useRef<Viewport | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      setViewport(v) {
        vpRef.current = v;
      },
      drawWet(w) {
        drawWetAll(w ? [w] : []);
      },
      drawWetAll,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  function drawWetAll(items: WetItem[]) {
    const c = wetRef.current;
    const v = vpRef.current;
    if (!c || !v) return;
    const dpr = window.devicePixelRatio || 1;
    sizeCanvas(c, v, dpr);
    if (!wetCtx.current) wetCtx.current = c.getContext('2d', { desynchronized: true }) ?? c.getContext('2d');
    const ctx = wetCtx.current!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    for (const w of items) {
      if (!v.layout.pages[w.pageIndex]) continue;
      ctx.save();
      pageTransform(ctx, v, w.pageIndex, dpr);
      if (w.stroke) {
        ctx.globalAlpha = w.stroke.tool === 'highlighter' ? 0.45 : 1;
        drawStroke(ctx, w.stroke, false);
      } else if (w.shape) {
        drawShape(ctx, w.shape);
      }
      ctx.restore();
    }
  }

  return <canvas ref={wetRef} className="ink-layer wet" />;
});

/** Seite einmal in eigene Canvas-Flächen rendern (Textmarker getrennt, wegen Multiplizieren + Deckkraft der Ebene). */
function buildPageCache(page: Page, hidden: Set<string>, zoom: number, dpr: number, w: number, h: number, reuse?: PageCache): PageCache {
  const pw = Math.ceil(w * zoom * dpr);
  const ph = Math.ceil(h * zoom * dpr);
  const prep = (c: HTMLCanvasElement | null | undefined) => {
    const canvas = c ?? document.createElement('canvas');
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.setTransform(zoom * dpr, 0, 0, zoom * dpr, 0, 0);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    return { canvas, ctx };
  };
  const hasHl = page.strokes.some((s) => s.tool === 'highlighter');
  const ink = prep(reuse?.ink);
  const hl = hasHl ? prep(reuse?.hl) : null;
  // ohne Textmarker-Striche wird keine eigene Textmarker-Fläche gebraucht
  drawPageContent(ink.ctx, page, { hl: hl?.ctx ?? ink.ctx, hidden });
  return { page, hidden, zoom, dpr, ink: ink.canvas, hl: hl?.canvas ?? null };
}

/** Leerlauf-Rückruf (Fallback: kurzer Timer) */
const requestIdle = (fn: () => void): number =>
  typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 300 }) : window.setTimeout(fn, 60);
const cancelIdle = (id: number) => (typeof window.cancelIdleCallback === 'function' ? window.cancelIdleCallback(id) : window.clearTimeout(id));
