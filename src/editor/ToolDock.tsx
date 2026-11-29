/**
 * Frei verschiebbare Zeichenleiste (Werkzeuge, Farben, Stärke, Linienstil …).
 *  - am Griff ziehen (Maus, Stift oder Finger) – überall im Bearbeitungsbereich ablegbar
 *  - nahe am Rand rastet sie magnetisch ein: oben/unten waagerecht, links/rechts senkrecht
 *  - bleibt immer vollständig sichtbar (auch beim Verkleinern des Fensters / Ein- und Ausblenden
 *    der Seitenleiste); Lage wird gemerkt, Doppelklick auf den Griff = zurück nach oben
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GripVertical, GripHorizontal } from 'lucide-react';
import { PopoverSide } from '../components/ui';
import { t } from '../i18n';

export type DockSide = 'top' | 'bottom' | 'left' | 'right' | 'free';

/** Lage der Leiste: Seite + Position als Anteil des freien Platzes (0 … 1), damit sie Größenänderungen übersteht. */
export interface DockPos {
  side: DockSide;
  fx: number;
  fy: number;
  /** Ausrichtung einer frei schwebenden Leiste (behält die zuletzt eingerastete) */
  vertical?: boolean;
}

export const DEFAULT_DOCK: DockPos = { side: 'top', fx: 0.5, fy: 0 };
const KEY = 'pw.toolDock';
/** Abstand zum Rand des Bearbeitungsbereichs */
export const DOCK_MARGIN = 8;
/** Magnet-Zone: so nah am Rand rastet die Leiste ein */
export const SNAP = 56;
/** Abstand der Griffmitte vom Anfang der Leiste */
const GRIP_OFFSET = 16;

export function loadDock(): DockPos {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as DockPos | null;
    if (v && ['top', 'bottom', 'left', 'right', 'free'].includes(v.side) && Number.isFinite(v.fx) && Number.isFinite(v.fy)) {
      return { side: v.side, fx: clamp01(v.fx), fy: clamp01(v.fy), vertical: !!v.vertical };
    }
  } catch {
    /* Standard */
  }
  return DEFAULT_DOCK;
}
function saveDock(p: DockPos) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* optional */
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const isVertical = (p: DockPos) => p.side === 'left' || p.side === 'right' || (p.side === 'free' && !!p.vertical);

/** Freier Platz (Container minus Leiste minus Rand) in einer Richtung. */
const room = (container: number, bar: number) => Math.max(0, container - bar - 2 * DOCK_MARGIN);

/** Lage → Pixelposition (links/oben im Container), immer vollständig sichtbar. */
export function dockToPx(p: DockPos, cw: number, ch: number, bw: number, bh: number): { left: number; top: number } {
  const rx = room(cw, bw);
  const ry = room(ch, bh);
  let fx = p.fx;
  let fy = p.fy;
  if (p.side === 'top') fy = 0;
  if (p.side === 'bottom') fy = 1;
  if (p.side === 'left') fx = 0;
  if (p.side === 'right') fx = 1;
  return { left: DOCK_MARGIN + clamp01(fx) * rx, top: DOCK_MARGIN + clamp01(fy) * ry };
}

/**
 * Beim Ziehen: gewünschte Pixelposition der Leiste (links/oben) → Lage mit Magnet.
 * `pointer` = Zeigerposition im Container; entscheidet, an welchem Rand eingerastet wird.
 * bw/bh sind die Maße der Leiste in waagerechter (h) bzw. senkrechter (v) Ausrichtung.
 */
export function snapDock(
  pointer: { x: number; y: number },
  want: { left: number; top: number },
  cw: number,
  ch: number,
  sizeH: { w: number; h: number },
  sizeV: { w: number; h: number },
  prevVertical: boolean,
): DockPos {
  const dl = pointer.x;
  const dr = cw - pointer.x;
  const dt = pointer.y;
  const db = ch - pointer.y;
  const min = Math.min(dl, dr, dt, db);
  if (min <= SNAP) {
    if (min === dl || min === dr) {
      const ry = room(ch, sizeV.h);
      // gleiche Ausrichtung: Griffpunkt bleibt; Wechsel: Griff (oben in der Leiste) unter den Zeiger
      const top = (prevVertical ? want.top : pointer.y - GRIP_OFFSET) - DOCK_MARGIN;
      return { side: min === dl ? 'left' : 'right', fx: min === dl ? 0 : 1, fy: ry ? clamp01(top / ry) : 0.5 };
    }
    const rx = room(cw, sizeH.w);
    const left = (prevVertical ? pointer.x - GRIP_OFFSET : want.left) - DOCK_MARGIN;
    return { side: min === dt ? 'top' : 'bottom', fx: rx ? clamp01(left / rx) : 0.5, fy: min === dt ? 0 : 1 };
  }
  const s = prevVertical ? sizeV : sizeH;
  const rx = room(cw, s.w);
  const ry = room(ch, s.h);
  return { side: 'free', vertical: prevVertical, fx: rx ? clamp01((want.left - DOCK_MARGIN) / rx) : 0.5, fy: ry ? clamp01((want.top - DOCK_MARGIN) / ry) : 0.5 };
}

const POPOVER_SIDE: Record<DockSide, 'bottom' | 'top' | 'left' | 'right'> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left', free: 'bottom' };

export function ToolDock({ children, largeUi }: { children: ReactNode; largeUi?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<DockPos>(loadDock);
  const [px, setPx] = useState<{ left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const posRef = useRef(pos);
  posRef.current = pos;
  /** zuletzt gemessene Leistengröße je Ausrichtung (für die Magnet-Vorschau beim Wechsel) */
  const sizes = useRef<{ h?: { w: number; h: number }; v?: { w: number; h: number } }>({});
  const vertical = isVertical(pos);

  /** Position aus Lage + aktuellen Maßen neu berechnen (auch nach Größenänderungen). */
  const layout = useCallback(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const c = parent.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    sizes.current[isVertical(posRef.current) ? 'v' : 'h'] = { w: b.width, h: b.height };
    const next = dockToPx(posRef.current, c.width, c.height, b.width, b.height);
    setPx((old) => (old && Math.abs(old.left - next.left) < 0.5 && Math.abs(old.top - next.top) < 0.5 ? old : next));
  }, []);

  useLayoutEffect(layout, [layout, pos, largeUi]);
  useEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const ro = new ResizeObserver(() => layout());
    ro.observe(parent);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout]);

  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const b = el.getBoundingClientRect();
    // Griffpunkt relativ zur Leiste – beim Ausrichtungswechsel bleibt der Griff unter dem Zeiger
    const grab = { x: e.clientX - b.left, y: e.clientY - b.top };
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      if (!moved) {
        moved = true;
        setDragging(true);
      }
      const c = parent.getBoundingClientRect();
      const cur = el.getBoundingClientRect();
      const vNow = isVertical(posRef.current);
      sizes.current[vNow ? 'v' : 'h'] = { w: cur.width, h: cur.height };
      const sh = sizes.current.h ?? { w: cur.height, h: cur.width };
      const sv = sizes.current.v ?? { w: sh.h, h: Math.min(sh.w, c.height - 2 * DOCK_MARGIN) };
      const pointer = { x: ev.clientX - c.left, y: ev.clientY - c.top };
      const next = snapDock(pointer, { left: pointer.x - grab.x, top: pointer.y - grab.y }, c.width, c.height, sh, sv, vNow);
      posRef.current = next;
      setPos(next);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      setDragging(false);
      if (moved) saveDock(posRef.current);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  };

  const edge = useCallback(() => ref.current?.getBoundingClientRect() ?? null, []);
  const popSide = POPOVER_SIDE[pos.side];
  const popCtx = useMemo(() => ({ side: popSide, edge }), [popSide, edge]);

  const reset = () => {
    setPos(DEFAULT_DOCK);
    saveDock(DEFAULT_DOCK);
  };

  return (
    <div
      ref={ref}
      className={`tool-dock ${vertical ? 'vertical' : 'horizontal'}${dragging ? ' dragging' : ''}`}
      style={px ? { left: px.left, top: px.top } : { visibility: 'hidden' }}
      role="toolbar"
      aria-label={t('Zeichenleiste')}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      data-side={pos.side}
      data-testid="tool-dock"
    >
      <div
        className="tool-dock-inner"
        onWheel={(e) => {
          // waagerecht übergelaufen: Mausrad scrollt seitlich durch die Leiste
          const el = e.currentTarget;
          if (!vertical && el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
        }}
      >
        <div
          className="tool-dock-grip"
          onPointerDown={onGripDown}
          onDoubleClick={reset}
          title={t('Leiste verschieben – an einen Rand ziehen zum Einrasten · Doppelklick: zurück nach oben')}
          data-testid="tool-dock-grip"
        >
          {vertical ? <GripHorizontal size={16} /> : <GripVertical size={16} />}
        </div>
        <PopoverSide.Provider value={popCtx}>{children}</PopoverSide.Provider>
      </div>
    </div>
  );
}
