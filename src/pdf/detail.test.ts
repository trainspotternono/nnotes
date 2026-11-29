import { describe, expect, it } from 'vitest';
import { detailRegion, MAX_DETAIL_EDGE, MAX_DETAIL_PIXELS } from './pdf';
import { pdfViewOf } from '../editor/PageStage';

describe('PDF-Detailausschnitt', () => {
  it('begrenzt den Ausschnitt auf die Seite und gibt Rand zum Scrollen', () => {
    const r = detailRegion({ x: 1000, y: 100, w: 400, h: 200 }, 10000, 800, 6)!;
    expect(r.x).toBeLessThan(1000);
    expect(r.x + r.w).toBeGreaterThan(1400);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.h).toBeLessThanOrEqual(800);
  });
  it('hält Canvas-Grenzen ein', () => {
    const r = detailRegion({ x: 0, y: 0, w: 2000, h: 1000 }, 10000, 3000, 4)!;
    expect(r.w * 4).toBeLessThanOrEqual(MAX_DETAIL_EDGE);
    expect(r.w * 4 * r.h * 4).toBeLessThanOrEqual(MAX_DETAIL_PIXELS);
    expect(r.x).toBe(0);
    expect(r.w).toBeGreaterThanOrEqual(2000);
  });
  it('null außerhalb der Seite', () => {
    expect(detailRegion({ x: 2000, y: 0, w: 10, h: 10 }, 1000, 1000, 2)).toBeNull();
  });
});

describe('pdfViewOf (sichtbarer Seitenteil, unverdreht)', () => {
  const rect = { x: 100, y: 50, w: 300, h: 200 }; // gedrehte Lage im Dokument
  const view = { x: 150, y: 60, w: 100, h: 40 }; // lokal: x 50..150, y 10..50
  it('ohne Drehung', () => {
    expect(pdfViewOf(rect, view, 0)).toEqual({ x: 50, y: 10, w: 100, h: 40 });
  });
  it('180°', () => {
    expect(pdfViewOf(rect, view, 180)).toEqual({ x: 150, y: 150, w: 100, h: 40 });
  });
  it('90° (Basis 200×300)', () => {
    // lokal px 50..150 → by = 300−px → 150..250 ; py 10..50 → bx 10..50
    expect(pdfViewOf(rect, view, 90)).toEqual({ x: 10, y: 150, w: 40, h: 100 });
  });
  it('270° (Basis 200×300)', () => {
    // by = px → 50..150 ; bx = bw − py = 200 − py → 150..190
    expect(pdfViewOf(rect, view, 270)).toEqual({ x: 150, y: 50, w: 40, h: 100 });
  });
  it('null wenn nicht im Bild', () => {
    expect(pdfViewOf(rect, { x: 0, y: 0, w: 50, h: 20 }, 0)).toBeNull();
  });
});
