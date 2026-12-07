/**
 * Handschrift auf Haftnotizen: Striche, die auf einer Notiz beginnen, gehören zur Notiz
 * (`TextObj.ink`, Koordinaten relativ zur Notizmitte, ungedreht). Dadurch liegen sie über der
 * Notiz, wandern beim Verschieben/Drehen mit und werden mit ihr kopiert oder gelöscht.
 */
import type { Page, PageObject, Stroke, TextObj } from '../../shared/types';
import { erasePrecise, eraseWhole, type EraseOptions, type Pt } from './erase';

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Seitenpunkt → Notiz-Koordinaten */
export function toStickyLocal(o: Pick<TextObj, 'cx' | 'cy' | 'rotation'>, x: number, y: number): Pt {
  const dx = x - o.cx;
  const dy = y - o.cy;
  const a = -rad(o.rotation);
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}

const isSticky = (o: PageObject): o is TextObj => o.type === 'text' && !!o.sticky && !o.engraved;

/** Oberste (nicht eingebettete) Haftnotiz unter dem Punkt. */
export function stickyAt(page: Page, x: number, y: number): TextObj | null {
  for (let i = page.objects.length - 1; i >= 0; i--) {
    const o = page.objects[i];
    if (!isSticky(o)) continue;
    const q = toStickyLocal(o, x, y);
    if (Math.abs(q.x) <= o.w / 2 && Math.abs(q.y) <= o.h / 2) return o;
  }
  return null;
}

/** Strich (Seitenkoordinaten, [x, y, Druck]…) in Notiz-Koordinaten umrechnen. */
export function strokeToLocal(o: TextObj, s: Stroke): Stroke {
  const pts = s.points.slice();
  for (let i = 0; i + 2 < pts.length + 1; i += 3) {
    const q = toStickyLocal(o, pts[i], pts[i + 1]);
    pts[i] = Math.round(q.x * 100) / 100;
    pts[i + 1] = Math.round(q.y * 100) / 100;
  }
  return { ...s, points: pts };
}

/**
 * Strich an die Haftnotiz hängen, auf der er beginnt. Liefert null, wenn er nicht auf einer
 * Notiz beginnt (dann gehört er wie bisher zur Seite).
 */
export function attachStrokeToSticky(pages: Page[], pageIndex: number, s: Stroke): Page[] | null {
  const page = pages[pageIndex];
  if (!page || s.points.length < 3) return null;
  const note = stickyAt(page, s.points[0], s.points[1]);
  if (!note) return null;
  const local = strokeToLocal(note, s);
  return pages.map((p, i) =>
    i !== pageIndex ? p : { ...p, objects: p.objects.map((o) => (o.id === note.id ? { ...(o as TextObj), ink: [...((o as TextObj).ink ?? []), local] } : o)) },
  );
}

/** Radierer auf Notiz-Handschrift anwenden (gleiche Modi wie auf der Seite). */
export function eraseStickyInk(objects: PageObject[], a: Pt, b: Pt, r: number, mode: 'stroke' | 'precision', opts: EraseOptions = {}): PageObject[] {
  let changed = false;
  const next = objects.map((o) => {
    if (!isSticky(o) || !o.ink?.length) return o;
    const la = toStickyLocal(o, a.x, a.y);
    const lb = toStickyLocal(o, b.x, b.y);
    const ink = mode === 'precision' ? erasePrecise(o.ink, la, lb, r, opts) : eraseWhole(o.ink, la, lb, r, opts);
    if (ink === o.ink) return o;
    changed = true;
    return { ...o, ink };
  });
  return changed ? next : objects;
}

export const STICKY_MIN = 48;

/**
 * Haftnotiz auf neue Breite/Höhe bringen; die linke obere Ecke bleibt stehen (auch gedreht).
 * Handschrift bleibt an derselben Stelle auf dem Papier (relativ zur linken oberen Ecke).
 */
export function resizeSticky(o: TextObj, w: number, h: number): TextObj {
  const nw = Math.max(STICKY_MIN, w);
  const nh = Math.max(STICKY_MIN, h);
  const dw = (nw - o.w) / 2;
  const dh = (nh - o.h) / 2;
  const a = rad(o.rotation);
  const cx = o.cx + dw * Math.cos(a) - dh * Math.sin(a);
  const cy = o.cy + dw * Math.sin(a) + dh * Math.cos(a);
  const ink = o.ink?.map((s) => ({ ...s, points: s.points.map((v, i) => (i % 3 === 0 ? v - dw : i % 3 === 1 ? v - dh : v)) }));
  return { ...o, cx, cy, w: nw, h: nh, ...(ink ? { ink } : {}) };
}
