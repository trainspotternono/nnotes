/**
 * Merkt sich je Dokument, wo man zuletzt war: Seite, Position auf der Seite (Bruchteil der
 * Seitengröße, damit es bei anderer Fenstergröße passt) und Zoom. Gespeichert pro Gerät.
 */
export interface SavedView {
  /** Seite in der Bildschirmmitte */
  page: number;
  /** Bildschirmmitte relativ zur Seite: 0 = linker/oberer Rand, 1 = rechter/unterer Rand */
  fx: number;
  fy: number;
  zoom: number;
}

const key = (id: string) => `pw.view.${id}`;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function parseView(raw: string | null): SavedView | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SavedView>;
    if (!finite(v.page) || !finite(v.fx) || !finite(v.fy) || !finite(v.zoom) || v.page < 0 || v.zoom <= 0) return null;
    const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
    return { page: Math.floor(v.page), fx: clamp01(v.fx), fy: clamp01(v.fy), zoom: v.zoom };
  } catch {
    return null;
  }
}

export function loadView(id: string): SavedView | null {
  try {
    return parseView(localStorage.getItem(key(id)));
  } catch {
    return null;
  }
}

export function storeView(id: string, v: SavedView): void {
  try {
    localStorage.setItem(key(id), JSON.stringify({ page: v.page, fx: +v.fx.toFixed(4), fy: +v.fy.toFixed(4), zoom: +v.zoom.toFixed(4) }));
  } catch {
    /* optional */
  }
}
