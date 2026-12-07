import { describe, expect, it } from 'vitest';
import { PAN_SLOP_PX, PEN_NEAR_MS, PAN_UNDO_MS, beyondSlop, isPalmSize, mayGlide, penNear, shouldUndoPan, touchMayNavigate } from './palmGuard';

describe('Handballen-Wächter', () => {
  it('Touch während der Stift schwebt oder eben abgehoben wurde → kein Scrollen', () => {
    expect(penNear(1000 + PEN_NEAR_MS - 1, 1000)).toBe(true);
    expect(touchMayNavigate(1200, 1000, 5, 48)).toBe(false);
    expect(touchMayNavigate(1000 + PEN_NEAR_MS + 1, 1000, 5, 48)).toBe(true);
  });

  it('große Kontaktfläche scrollt nie, Geräte ohne Größenangabe schon', () => {
    expect(isPalmSize(60, 48)).toBe(true);
    expect(touchMayNavigate(1e6, 0, 60, 48)).toBe(false);
    expect(touchMayNavigate(1e6, 0, 0, 48)).toBe(true);
  });

  it('Totzone: kleines Zittern verschiebt nichts', () => {
    expect(beyondSlop(5, 5)).toBe(false);
    expect(beyondSlop(0, PAN_SLOP_PX)).toBe(true);
  });

  it('Stift kurz nach Scroll-Beginn → Scrollen wird zurückgenommen', () => {
    expect(shouldUndoPan(1000 + PAN_UNDO_MS - 1, 1000)).toBe(true);
    expect(shouldUndoPan(1000 + PAN_UNDO_MS + 1, 1000)).toBe(false);
  });

  it('kein Nachlauf nach breitem Kontakt oder Stift in der Nähe', () => {
    expect(mayGlide(1e6, 0, 10, 48)).toBe(true);
    expect(mayGlide(1e6, 0, 44, 48)).toBe(false);
    expect(mayGlide(1100, 1000, 10, 48)).toBe(false);
  });
});
