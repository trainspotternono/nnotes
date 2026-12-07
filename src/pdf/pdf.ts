/**
 * PDF-Rendering mit pdf.js (lokal, Worker im eigenen Thread).
 *  - Dokumente werden pro Asset einmal geladen und gecacht
 *  - Seiten werden erst gerendert, wenn sie sichtbar sind (Warteschlange, max. 2 parallel,
 *    neueste Anfrage zuerst), abbrechbar beim Wegscrollen
 *  - Auflösung in √2-Stufen (beim Zoomen wird nicht bei jedem Schritt neu gerendert),
 *    begrenzt auf 4096 px Kantenlänge; LRU-Cache mit Pixelbudget
 *  - reicht das (starker Zoom, Langpläne), wird zusätzlich nur der sichtbare Ausschnitt in
 *    voller Bildschirmauflösung gerendert (renderPdfRegion)
 */
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from '../lib/api';
import { t } from '../i18n';
import { PDF_PAPER } from '../lib/palette';

/** pdf.js wird erst bei der ersten PDF nachgeladen (schneller App-Start). */
let lib: Promise<typeof import('pdfjs-dist')> | null = null;
function pdfjsLib() {
  if (!lib) {
    lib = import('pdfjs-dist').then((m) => {
      m.GlobalWorkerOptions.workerSrc = workerUrl;
      return m;
    });
  }
  return lib;
}

/** Ressourcen (Schrift-Maps, Standardschriften, WASM-Decoder) liegen lokal unter ./pdfjs/ */
const resource = (dir: string) => new URL(`./pdfjs/${dir}/`, document.baseURI).href;

const docs = new Map<string, Promise<PDFDocumentProxy>>();
/** Ladevorgang je Dokument (pdf.js 6: Freigeben über den Ladevorgang, nicht mehr über das Dokument) */
const tasks = new WeakMap<PDFDocumentProxy, PDFDocumentLoadingTask>();

async function open(data: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await pdfjsLib();
  const task = pdfjs.getDocument({
    data,
    cMapUrl: resource('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: resource('standard_fonts'),
    wasmUrl: resource('wasm'),
    // Sicherheit: keine XFA-Formulare (zusätzliche Angriffsfläche, für Notizen nicht nötig)
    enableXfa: false,
  });
  const doc = await task.promise;
  tasks.set(doc, task);
  return doc;
}

/** Lädt eine gespeicherte PDF (Asset) – einmal pro Sitzung. */
export function loadPdf(asset: string): Promise<PDFDocumentProxy> {
  let p = docs.get(asset);
  if (!p) {
    p = api.assetGet(asset, 'pdf').then((bytes) => {
      if (!bytes) throw new Error(t('PDF-Datei fehlt im Speicherort (evtl. noch nicht synchronisiert).'));
      return open(bytes);
    });
    p.catch(() => docs.delete(asset));
    docs.set(asset, p);
  }
  return p;
}

/** Öffnet eine noch nicht gespeicherte PDF (Import-Vorschau). pdf.js übernimmt den Puffer, daher Kopie. */
export function openPdfBytes(key: string, bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const p = open(bytes.slice());
  docs.set(key, p);
  p.catch(() => docs.delete(key));
  return p;
}

/** Nach dem Speichern: Vorschau-Dokument unter der endgültigen Asset-ID weiterverwenden. */
export function aliasPdf(fromKey: string, asset: string) {
  const p = docs.get(fromKey);
  if (p && !docs.has(asset)) docs.set(asset, p);
  docs.delete(fromKey);
}

export function closePdf(key: string) {
  const p = docs.get(key);
  docs.delete(key);
  void p?.then((d) => tasks.get(d)?.destroy()).catch(() => undefined);
}

/** Seitengrößen in pt (PDF-Einheiten = pt), inkl. Seitendrehung. */
export async function pageSizes(doc: PDFDocumentProxy): Promise<{ w: number; h: number }[]> {
  const out: { w: number; h: number }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    out.push({ w: Math.round(vp.width * 100) / 100, h: Math.round(vp.height * 100) / 100 });
  }
  return out;
}

// ------------------------------------------------------------ Render-Stufen & Cache

export const MAX_RENDER_EDGE = 4096;

/** Render-Maßstab: nächste √2-Stufe ≥ Bedarf, begrenzt auf MAX_RENDER_EDGE. */
export function scaleBucket(cssWidth: number, pageW: number, pageH: number, dpr = window.devicePixelRatio || 1): number {
  const need = Math.max(0.1, (cssWidth * dpr) / pageW);
  const bucket = Math.pow(Math.SQRT2, Math.ceil(Math.log(need) / Math.log(Math.SQRT2)));
  const cap = MAX_RENDER_EDGE / Math.max(pageW, pageH);
  return Math.min(bucket, cap);
}

/**
 * Bildspeicher für gerenderte PDF-Seiten: 48 Mio. Pixel (≈ 190 MB) bei normaler Pixeldichte. Bei hoher Pixeldichte
 * (z. B. Surface, devicePixelRatio 2) braucht jede Seite viermal so viele Pixel – dann doppelter Speicher, damit beim
 * Zurückscrollen durch Folien nicht ständig neu gerendert werden muss.
 */
const MAX_CACHE_PIXELS = Math.round(48_000_000 * Math.min(2, Math.max(1, (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1) ** 2 / 2)));
const cache = new Map<string, HTMLCanvasElement>();
let cachePixels = 0;

function cachePut(key: string, c: HTMLCanvasElement) {
  cache.set(key, c);
  cachePixels += c.width * c.height;
  for (const [k, v] of cache) {
    if (cachePixels <= MAX_CACHE_PIXELS || k === key) break;
    cache.delete(k);
    cachePixels -= v.width * v.height;
  }
}

function cacheGet(key: string): HTMLCanvasElement | undefined {
  const c = cache.get(key);
  if (c) {
    cache.delete(key); // LRU: ans Ende
    cache.set(key, c);
  }
  return c;
}

/** Beste bereits gerenderte Stufe einer Seite (als Platzhalter während die bessere lädt). */
export function bestCached(asset: string, page: number): HTMLCanvasElement | undefined {
  let best: HTMLCanvasElement | undefined;
  const prefix = `${asset}:${page}:`;
  for (const [k, v] of cache) if (k.startsWith(prefix) && (!best || v.width > best.width)) best = v;
  return best;
}

// ------------------------------------------------------------ Warteschlange

interface Job {
  key: string;
  start: () => Promise<void>;
}
const queue: Job[] = [];
let active = 0;
const CONCURRENCY = 2;
const inflight = new Map<string, Inflight>();
type RenderParams = Parameters<PDFPageProxy['render']>[0];

function pump() {
  while (active < CONCURRENCY && queue.length) {
    const job = queue.pop()!; // LIFO: zuletzt sichtbar gewordene Seite zuerst
    active++;
    void job.start().finally(() => {
      active--;
      pump();
    });
  }
}

interface Inflight {
  promise: Promise<HTMLCanvasElement>;
  waiters: number;
  cancel: () => void;
}

/**
 * Stellt einen Render-Auftrag in die Warteschlange (dedupliziert über `key`).
 * Abbruch über `signal`: hängt niemand mehr an der Anfrage, wird das Rendern gestoppt.
 */
function schedule(
  key: string,
  asset: string,
  page: number,
  draw: (p: PDFPageProxy) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; params: Omit<RenderParams, 'canvasContext' | 'canvas'> },
  cacheIt: boolean,
  signal: AbortSignal,
): Promise<HTMLCanvasElement> {
  let entry = inflight.get(key);
  if (!entry) {
    let cancelled = false;
    let task: { cancel(): void } | null = null;
    let queued: Job | null = null;
    const promise = new Promise<HTMLCanvasElement>((resolve, reject) => {
      queued = {
        key,
        start: async () => {
          if (cancelled) return reject(new DOMException('abgebrochen', 'AbortError'));
          try {
            const doc = await loadPdf(asset);
            const p = await doc.getPage(page);
            if (cancelled) throw new DOMException('abgebrochen', 'AbortError');
            const { canvas, ctx, params } = draw(p);
            ctx.fillStyle = PDF_PAPER; // Papier der PDF selbst (Dokumentinhalt)
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            const t = p.render({ ...params, canvasContext: ctx, canvas });
            task = t;
            await t.promise;
            if (cancelled) throw new DOMException('abgebrochen', 'AbortError');
            if (cacheIt) cachePut(key, canvas);
            resolve(canvas);
          } catch (err) {
            reject(err);
          } finally {
            inflight.delete(key);
          }
        },
      };
      queue.push(queued);
      pump();
    });
    entry = {
      promise,
      waiters: 0,
      cancel: () => {
        cancelled = true;
        task?.cancel();
        const i = queued ? queue.indexOf(queued) : -1;
        if (i >= 0) {
          queue.splice(i, 1);
          inflight.delete(key);
        }
      },
    };
    entry.promise.catch(() => undefined);
    inflight.set(key, entry);
  }
  const e = entry;
  e.waiters++;
  signal.addEventListener(
    'abort',
    () => {
      e.waiters--;
      if (e.waiters <= 0) e.cancel();
    },
    { once: true },
  );
  return e.promise;
}

function newCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(w));
  canvas.height = Math.max(1, Math.floor(h));
  const ctx = canvas.getContext('2d', { alpha: false })!;
  return { canvas, ctx };
}

/**
 * Rendert eine PDF-Seite im gegebenen Maßstab (gecacht, dedupliziert).
 * Abbruch über `signal`: hängt niemand mehr an der Anfrage, wird das Rendern gestoppt.
 */
export function renderPdfPage(asset: string, page: number, scale: number, signal: AbortSignal): Promise<HTMLCanvasElement> {
  const key = `${asset}:${page}:${scale.toFixed(4)}`;
  const hit = cacheGet(key);
  if (hit) return Promise.resolve(hit);
  return schedule(
    key,
    asset,
    page,
    (p) => {
      const viewport = p.getViewport({ scale });
      return { ...newCanvas(viewport.width, viewport.height), params: { viewport } };
    },
    true,
    signal,
  );
}

/** Ausschnitt einer Seite in pt (unverdrehte Seitenkoordinaten). */
export interface PdfRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Größte Kantenlänge / Fläche eines Detail-Ausschnitts (Chromium-Canvas-Grenzen mit Reserve). */
export const MAX_DETAIL_EDGE = 12_000;
export const MAX_DETAIL_PIXELS = 40_000_000;

/**
 * Rendert nur einen Ausschnitt der Seite in hoher Auflösung (für starkes Hineinzoomen bzw.
 * sehr große Seiten wie Langpläne, deren Gesamtbild auf MAX_RENDER_EDGE begrenzt ist).
 * Nicht gecacht – der Ausschnitt ändert sich mit jedem Scrollen.
 */
export function renderPdfRegion(asset: string, page: number, scale: number, region: PdfRegion, signal: AbortSignal): Promise<HTMLCanvasElement> {
  const key = `${asset}:${page}:${scale.toFixed(4)}:R${region.x.toFixed(2)},${region.y.toFixed(2)},${region.w.toFixed(2)},${region.h.toFixed(2)}`;
  return schedule(
    key,
    asset,
    page,
    (p) => {
      const viewport = p.getViewport({ scale });
      // Seite um den Ausschnitt-Ursprung verschieben; alles außerhalb des Canvas wird von pdf.js weggeclippt
      const transform = [1, 0, 0, 1, -region.x * scale, -region.y * scale];
      return { ...newCanvas(Math.ceil(region.w * scale), Math.ceil(region.h * scale)), params: { viewport, transform } };
    },
    false,
    signal,
  );
}

/** Benötigter Render-Maßstab (Gerätepixel pro pt) für die angezeigte Breite. */
export function neededScale(cssWidth: number, pageW: number, dpr = window.devicePixelRatio || 1): number {
  return Math.max(0.1, (cssWidth * dpr) / pageW);
}

/**
 * Detail-Ausschnitt um den sichtbaren Bereich (mit Rand fürs Scrollen), auf die Seite begrenzt
 * und so verkleinert, dass er die Canvas-Grenzen einhält. null = kein sichtbarer Teil.
 */
export function detailRegion(view: PdfRegion, pageW: number, pageH: number, scale: number, margin = 0.35): PdfRegion | null {
  const x0 = Math.max(0, view.x);
  const y0 = Math.max(0, view.y);
  const x1 = Math.min(pageW, view.x + view.w);
  const y1 = Math.min(pageH, view.y + view.h);
  if (x1 <= x0 || y1 <= y0) return null;
  const vw = x1 - x0;
  const vh = y1 - y0;
  // Rand so weit reduzieren, bis Kanten- und Flächenlimit passen
  let m = margin;
  for (;;) {
    const rx0 = Math.max(0, x0 - vw * m);
    const ry0 = Math.max(0, y0 - vh * m);
    const rx1 = Math.min(pageW, x1 + vw * m);
    const ry1 = Math.min(pageH, y1 + vh * m);
    const pw = (rx1 - rx0) * scale;
    const ph = (ry1 - ry0) * scale;
    if ((pw <= MAX_DETAIL_EDGE && ph <= MAX_DETAIL_EDGE && pw * ph <= MAX_DETAIL_PIXELS) || m <= 0) {
      return { x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 };
    }
    m = m > 0.05 ? m / 2 : 0;
  }
}
