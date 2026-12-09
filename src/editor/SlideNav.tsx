/**
 * Blätter-Pfeile im Vollbild, frei verschiebbar:
 *  - am Griff oder an den Pfeilen selbst ziehen (Maus, Stift, Finger); kurzes Tippen blättert
 *  - Lage als Anteil des freien Platzes (0 … 1): bleibt auf jedem Bildschirm vollständig sichtbar, wird gemerkt
 *  - Doppelklick auf den Griff = zurück nach unten rechts
 */
import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, GripVertical } from 'lucide-react';
import { t } from '../i18n';

interface NavPos {
  fx: number;
  fy: number;
}

const KEY = 'pw.slideNav';
const HOME: NavPos = { fx: 1, fy: 1 };
/** Abstand zum Bildschirmrand */
const MARGIN = 16;
/** ab diesem Weg ist es Ziehen statt Tippen */
const DRAG_START = 8;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function load(): NavPos {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as NavPos | null;
    if (v && Number.isFinite(v.fx) && Number.isFinite(v.fy)) return { fx: clamp01(v.fx), fy: clamp01(v.fy) };
  } catch {
    /* Standard */
  }
  return HOME;
}
function save(p: NavPos) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* optional */
  }
}

const along = (f: number) => `calc(${MARGIN}px + (100% - ${2 * MARGIN}px) * ${f})`;

export function SlideNav({ current, count, onShow }: { current: number; count: number; onShow: (index: number) => void }) {
  const [pos, setPos] = useState<NavPos>(load);
  const [dragging, setDragging] = useState(false);
  /** der Klick, der auf das Ziehen folgt, darf nicht blättern */
  const moved = useRef(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const el = e.currentTarget;
    const parent = el.parentElement;
    if (!parent) return;
    const id = e.pointerId;
    const b = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    let last: NavPos | null = null;
    moved.current = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (!moved.current) {
        if (Math.hypot(dx, dy) < DRAG_START) return;
        moved.current = true;
        setDragging(true);
        // erst jetzt einfangen: sonst käme ein einfaches Tippen nicht bei den Pfeilen an
        el.setPointerCapture(id);
      }
      const c = parent.getBoundingClientRect();
      const rx = c.width - b.width - 2 * MARGIN;
      const ry = c.height - b.height - 2 * MARGIN;
      last = {
        fx: rx > 0 ? clamp01((b.left + dx - c.left - MARGIN) / rx) : 1,
        fy: ry > 0 ? clamp01((b.top + dy - c.top - MARGIN) / ry) : 1,
      };
      setPos(last);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDragging(false);
      if (last) save(last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <div
      className={`slide-nav${dragging ? ' dragging' : ''}`}
      style={{ left: along(pos.fx), top: along(pos.fy), transform: `translate(${-100 * pos.fx}%, ${-100 * pos.fy}%)` }}
      onPointerDown={onPointerDown}
      onClickCapture={(e) => {
        // Tastaturklicks (detail 0) blättern immer
        if (moved.current && e.detail > 0) e.stopPropagation();
        moved.current = false;
      }}
      data-testid="slide-nav"
    >
      <button onClick={() => onShow(current - 1)} disabled={current <= 0} title={t('Vorherige Seite')} aria-label={t('Vorherige Seite')} data-testid="slide-prev">
        <ChevronLeft size={24} strokeWidth={1.8} />
      </button>
      <div
        className="slide-nav-grip"
        onDoubleClick={() => {
          setPos(HOME);
          save(HOME);
        }}
        title={t('Pfeile verschieben · Doppelklick: zurück nach unten rechts')}
        data-testid="slide-nav-grip"
      >
        <GripVertical size={18} />
      </div>
      <button onClick={() => onShow(current + 1)} disabled={current >= count - 1} title={t('Nächste Seite')} aria-label={t('Nächste Seite')} data-testid="slide-next">
        <ChevronRight size={24} strokeWidth={1.8} />
      </button>
    </div>
  );
}
