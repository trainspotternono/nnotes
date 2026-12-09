/**
 * Formen und Haftnotizen mit zwei Fingern skalieren: Liegt der erste Finger auf einem solchen Objekt, wenn der zweite
 * dazukommt, skaliert die Geste das Objekt (Mittelpunkt der Finger bleibt unter den Fingern) statt die Seite zu zoomen.
 * Haftnotizen: nur das Papier wird größer/kleiner, Schrift und Handschrift bleiben gleich groß (siehe transformObject).
 */
import type { Page, PageObject, TextObj } from '../../shared/types';
import { expandToGroups } from '../editor/groups';
import { hitObject, type ItemRefs } from '../ink/hit';
import { isClosedKind, pointInPolygon, shapeOutline } from '../ink/shapes';
import { STICKY_MIN } from '../ink/stickyInk';
import { compose, scaleAbout, translate, type Mat } from '../ink/transform';

type Pt = { x: number; y: number };

/** Skalierungsgrenzen relativ zur Ausgangsgröße */
export const PINCH_MIN = 0.1;
export const PINCH_MAX = 20;

const isSticky = (o: PageObject): o is TextObj => o.type === 'text' && !!o.sticky;

/** Form oder Haftnotiz unter dem Finger (seitenlokale pt), sonst null */
export function pinchTargetAt(page: Page, p: Pt, tol: number): PageObject | null {
  const sticky = hitObject(page, p.x, p.y, tol, ['text']);
  if (sticky && isSticky(sticky)) return sticky;
  const line = hitObject(page, p.x, p.y, tol, ['shape']);
  if (line) return line;
  // geschlossene Formen (Rechteck, Kreis …) auch ungefüllt innen greifen
  for (let i = page.objects.length - 1; i >= 0; i--) {
    const o = page.objects[i];
    if (o.type === 'shape' && !o.engraved && isClosedKind(o.kind) && pointInPolygon(p.x, p.y, shapeOutline(o).pts)) return o;
  }
  return null;
}

/** Objekt samt seiner Gruppe */
export const pinchRefs = (page: Page, o: PageObject): ItemRefs => expandToGroups(page, { strokeIds: [], objectIds: [o.id] });

/** Kleinster Faktor: Haftnotizen nicht unter die Mindestgröße */
export function minScaleFor(o: PageObject): number {
  if (isSticky(o)) return Math.min(1, Math.max(PINCH_MIN, STICKY_MIN / Math.max(1, Math.min(o.w, o.h))));
  return PINCH_MIN;
}

/** Abbildung von Start-Fingern (a0, b0) auf aktuelle (a1, b1): Skalieren um die Start-Mitte, dann mitverschieben. */
export function pinchMatrix(a0: Pt, b0: Pt, a1: Pt, b1: Pt, minScale = PINCH_MIN): Mat {
  const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y) || 1;
  const k = Math.min(PINCH_MAX, Math.max(minScale, Math.hypot(a1.x - b1.x, a1.y - b1.y) / d0));
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  return compose(translate(m1.x - m0.x, m1.y - m0.y), scaleAbout(k, m0.x, m0.y));
}
