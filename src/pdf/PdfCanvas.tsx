import { memo, useEffect, useRef, useState } from 'react';
import { FileWarning } from 'lucide-react';
import type { PdfPageRef } from '../../shared/types';
import { bestCached, detailRegion, neededScale, renderPdfPage, renderPdfRegion, scaleBucket, type PdfRegion } from './pdf';

/** Wartezeit nach dem letzten Zoom-/Scrollschritt, bevor der scharfe Ausschnitt gerendert wird. */
const DETAIL_DELAY_MS = 140;

/**
 * Zeigt eine PDF-Seite. Gerendert wird nur, wenn `active` (sichtbar) – bzw. bei `observe`
 * sobald das Element in den sichtbaren Bereich kommt (Seitenleiste, Dialoge). Während eine
 * schärfere Stufe lädt, bleibt die bisherige sichtbar.
 *
 * Mit `view` (sichtbarer Teil der Seite in pt): Reicht das Gesamtbild nicht für die
 * Bildschirmauflösung (starker Zoom, sehr große Seiten wie Langpläne), wird der sichtbare
 * Ausschnitt zusätzlich gestochen scharf darübergelegt.
 */
export const PdfCanvas = memo(function PdfCanvas({
  pdf,
  pageW,
  pageH,
  cssWidth,
  active = true,
  observe = false,
  view,
  className,
}: {
  pdf: PdfPageRef;
  /** Seitengröße in pt */
  pageW: number;
  pageH: number;
  /** angezeigte Breite in CSS-px (bestimmt die Render-Auflösung) */
  cssWidth: number;
  active?: boolean;
  observe?: boolean;
  /** sichtbarer Ausschnitt in pt (unverdrehte Seitenkoordinaten) – aktiviert die Detail-Ebene */
  view?: PdfRegion | null;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const detailRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(!observe);
  const [error, setError] = useState<string | null>(null);
  const scale = scaleBucket(cssWidth, pageW, pageH);
  const need = neededScale(cssWidth, pageW);
  // Gesamtbild ist gedeckelt → Detail-Ebene nötig (kleine Toleranz gegen Rundung)
  const wantDetail = !!view && active && visible && need > scale * 1.02;
  const viewKey = wantDetail && view ? `${view.x.toFixed(1)},${view.y.toFixed(1)},${view.w.toFixed(1)},${view.h.toFixed(1)}` : '';
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    if (!observe || !ref.current) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '200px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [observe]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !active || !visible) return;
    const show = (src: HTMLCanvasElement) => {
      if (c.width !== src.width || c.height !== src.height) {
        c.width = src.width;
        c.height = src.height;
      }
      c.getContext('2d')!.drawImage(src, 0, 0);
    };
    const placeholder = bestCached(pdf.asset, pdf.page);
    if (placeholder) show(placeholder);
    const ctrl = new AbortController();
    renderPdfPage(pdf.asset, pdf.page, scale, ctrl.signal)
      .then((src) => {
        if (!ctrl.signal.aborted) {
          show(src);
          setError(null);
        }
      })
      .catch((err: Error) => {
        if (err?.name !== 'AbortError' && !/cancel/i.test(err?.message ?? '') && !ctrl.signal.aborted) setError(err.message);
      });
    return () => ctrl.abort();
  }, [pdf.asset, pdf.page, scale, active, visible]);

  // Detail-Ebene: scharfer Ausschnitt, kurz nach dem letzten Zoom-/Scrollschritt.
  // Der bisherige Ausschnitt bleibt (prozentual positioniert, also passend) sichtbar, bis der neue fertig ist.
  const detailShown = useRef<{ x: number; y: number; w: number; h: number; scale: number } | null>(null);
  useEffect(() => {
    const d = detailRef.current;
    if (!d) return;
    if (!wantDetail) {
      if (detailShown.current) {
        detailShown.current = null;
        d.style.display = 'none';
        d.width = d.height = 1; // Speicher freigeben
      }
      return;
    }
    const v = viewRef.current!;
    const region = detailRegion(v, pageW, pageH, need);
    if (!region) return;
    // Aktueller Ausschnitt deckt den sichtbaren Bereich schon in passender Schärfe ab → nichts zu tun
    const cur = detailShown.current;
    const vx1 = Math.min(pageW, v.x + v.w);
    const vy1 = Math.min(pageH, v.y + v.h);
    if (
      cur &&
      Math.abs(cur.scale - need) / need < 0.01 &&
      cur.x <= Math.max(0, v.x) + 0.5 &&
      cur.y <= Math.max(0, v.y) + 0.5 &&
      cur.x + cur.w >= vx1 - 0.5 &&
      cur.y + cur.h >= vy1 - 0.5
    ) {
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      renderPdfRegion(pdf.asset, pdf.page, need, region, ctrl.signal)
        .then((src) => {
          if (ctrl.signal.aborted) return;
          d.width = src.width;
          d.height = src.height;
          d.getContext('2d')!.drawImage(src, 0, 0);
          // Canvas ist auf ganze Pixel aufgerundet → tatsächlich abgedeckte Fläche in pt
          const w = src.width / need;
          const h = src.height / need;
          Object.assign(d.style, {
            display: 'block',
            left: `${(region.x / pageW) * 100}%`,
            top: `${(region.y / pageH) * 100}%`,
            width: `${(w / pageW) * 100}%`,
            height: `${(h / pageH) * 100}%`,
          });
          detailShown.current = { x: region.x, y: region.y, w, h, scale: need };
        })
        .catch(() => undefined);
    }, DETAIL_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
    // viewKey fasst den sichtbaren Ausschnitt zusammen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantDetail, viewKey, need, pageW, pageH, pdf.asset, pdf.page]);

  // Seite/Datei gewechselt → alter Ausschnitt gehört nicht mehr dazu
  useEffect(() => {
    const d = detailRef.current;
    return () => {
      detailShown.current = null;
      if (d) {
        d.style.display = 'none';
        d.width = d.height = 1;
      }
    };
  }, [pdf.asset, pdf.page]);

  return (
    <div className={`pdf-page ${className ?? ''}`} data-pdf-page={pdf.page}>
      <canvas ref={ref} />
      {view !== undefined && <canvas ref={detailRef} className="pdf-detail" data-testid="pdf-detail" />}
      {error && (
        <div className="pdf-error" title={error}>
          <FileWarning size={22} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
});
