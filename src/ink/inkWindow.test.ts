import { describe, expect, it } from 'vitest';
import { coversView, inkWindow, OVERSCAN } from './inkWindow';

const view = (scrollTop: number, contentH = 5000) => ({ scrollLeft: 0, scrollTop, width: 1001, height: 701, contentW: 1001, contentH });

describe('Tinten-Ausschnitt beim Scrollen', () => {
  it('deckt an jeder Scrollposition den Bildschirm ab und liegt auf dem 4-px-Raster', () => {
    for (let top = 0; top <= 5000 - 701; top += 33.4) {
      const v = view(top);
      const w = inkWindow(v);
      expect(w.y).toBeLessThanOrEqual(top);
      expect(w.y + w.h).toBeGreaterThanOrEqual(top + v.height);
      expect(w.x).toBe(0);
      expect([w.y, w.w, w.h].map((n) => n % 4)).toEqual([0, 0, 0]);
      // frisch gezeichnet → kein sofortiges erneutes Zeichnen
      expect(coversView(w, v)).toBe(true);
    }
    const end = view(5000 - 701);
    expect(coversView(inkWindow(end), end)).toBe(true);
  });

  it('kleine Wege brauchen kein Neuzeichnen, große schon', () => {
    const w = inkWindow(view(2000));
    expect(coversView(w, view(2000 + OVERSCAN / 2 - 8))).toBe(true);
    expect(coversView(w, view(2000 - OVERSCAN / 2 + 8))).toBe(true);
    expect(coversView(w, view(2000 + OVERSCAN))).toBe(false);
    expect(coversView(w, view(2000 - OVERSCAN))).toBe(false);
  });

  it('passt alles auf den Bildschirm, gibt es keinen Vorlauf', () => {
    expect(inkWindow(view(0, 701)).h).toBeLessThanOrEqual(708);
  });
});
