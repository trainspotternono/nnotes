/**
 * Ausschnitt des scrollbaren Inhalts, den die Tinten-Ebenen abdecken: Bildschirm plus Vorlauf auf jeder Seite,
 * begrenzt auf den Inhalt. Alle Angaben in CSS-px des Inhalts.
 */
export interface InkWindow {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface View {
  scrollLeft: number;
  scrollTop: number;
  width: number;
  height: number;
  contentW: number;
  contentH: number;
}

/** Vorlauf je Seite; neu gezeichnet wird, sobald weniger als die Hälfte davon übrig ist. */
export const OVERSCAN = 320;
/** Raster für Lage und Größe: auch bei 125/150/175 % Windows-Skalierung ganze Gerätepixel (sonst Unschärfe/Springen). */
const GRID = 4;

function axis(scroll: number, view: number, content: number): [number, number] {
  const size = Math.max(view, Math.min(content, view + 2 * OVERSCAN));
  const pos = Math.max(0, Math.min(content - size, scroll - (size - view) / 2));
  // eine Rasterweite mehr, weil die Lage abgerundet wird
  return [Math.floor(pos / GRID) * GRID, (Math.ceil(size / GRID) + 1) * GRID];
}

export function inkWindow(v: View): InkWindow {
  const [x, w] = axis(v.scrollLeft, v.width, v.contentW);
  const [y, h] = axis(v.scrollTop, v.height, v.contentH);
  return { x, y, w, h };
}

/** Reicht der gezeichnete Ausschnitt noch, mit genug Vorlauf fürs Weiterscrollen? */
export function coversView(win: InkWindow, v: View): boolean {
  const ok = (pos: number, size: number, scroll: number, view: number, content: number) =>
    scroll - pos >= Math.min(OVERSCAN / 2, scroll) && pos + size - (scroll + view) >= Math.min(OVERSCAN / 2, content - scroll - view);
  return ok(win.x, win.w, v.scrollLeft, v.width, v.contentW) && ok(win.y, win.h, v.scrollTop, v.height, v.contentH);
}
