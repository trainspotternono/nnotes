import { describe, expect, it } from 'vitest';
import { DOCK_MARGIN, dockToPx, isVertical, snapDock } from './ToolDock';
import { placePopover } from '../components/ui';

const H = { w: 600, h: 44 }; // waagerechte Leiste
const V = { w: 48, h: 520 }; // senkrechte Leiste

describe('Zeichenleiste: Lage → Pixel', () => {
  it('oben mittig', () => {
    expect(dockToPx({ side: 'top', fx: 0.5, fy: 0.7 }, 1000, 800, 600, 44)).toEqual({ left: 200, top: DOCK_MARGIN });
  });
  it('unten / rechts am Rand', () => {
    expect(dockToPx({ side: 'bottom', fx: 0, fy: 0 }, 1000, 800, 600, 44)).toEqual({ left: DOCK_MARGIN, top: 800 - 44 - DOCK_MARGIN });
    expect(dockToPx({ side: 'right', fx: 0, fy: 0 }, 1000, 800, 48, 520).left).toBe(1000 - 48 - DOCK_MARGIN);
  });
  it('bleibt sichtbar, auch wenn die Leiste größer als der Bereich ist', () => {
    const p = dockToPx({ side: 'free', fx: 1, fy: 1 }, 400, 300, 600, 44);
    expect(p.left).toBe(DOCK_MARGIN);
    expect(p.top + 44).toBeLessThanOrEqual(300);
  });
});

describe('Zeichenleiste: Magnet', () => {
  it('rastet links ein und wird senkrecht', () => {
    const p = snapDock({ x: 20, y: 300 }, { left: 0, top: 290 }, 1000, 800, H, V, false);
    expect(p.side).toBe('left');
    expect(isVertical(p)).toBe(true);
  });
  it('rastet rechts / unten / oben ein', () => {
    expect(snapDock({ x: 990, y: 300 }, { left: 900, top: 290 }, 1000, 800, H, V, false).side).toBe('right');
    expect(snapDock({ x: 500, y: 790 }, { left: 300, top: 770 }, 1000, 800, H, V, true).side).toBe('bottom');
    expect(snapDock({ x: 500, y: 10 }, { left: 300, top: 0 }, 1000, 800, H, V, false).side).toBe('top');
  });
  it('frei schwebend behält die Ausrichtung', () => {
    const p = snapDock({ x: 500, y: 400 }, { left: 476, top: 380 }, 1000, 800, H, V, true);
    expect(p.side).toBe('free');
    expect(isVertical(p)).toBe(true);
    const q = snapDock({ x: 500, y: 400 }, { left: 300, top: 380 }, 1000, 800, H, V, false);
    expect(isVertical(q)).toBe(false);
    // Rückweg: Pixel stimmen mit der gewünschten Position überein
    expect(dockToPx(q, 1000, 800, H.w, H.h).left).toBeCloseTo(300);
  });
});

describe('Popover-Platzierung', () => {
  const r = (x: number, y: number, w = 30, h = 30) => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y }) as DOMRect;
  it('über einer unten angedockten Leiste', () => {
    const p = placePopover(r(500, 760), 280, 200, 'top', 1280, 800);
    expect(p.top + 200).toBeLessThanOrEqual(760);
  });
  it('rechts neben einer links angedockten Leiste', () => {
    const p = placePopover(r(10, 300), 280, 200, 'right', 1280, 800);
    expect(p.left).toBeGreaterThanOrEqual(40);
  });
  it('weicht bei Platzmangel auf die Gegenseite aus', () => {
    const p = placePopover(r(500, 760), 280, 200, 'bottom', 1280, 800);
    expect(p.top + 200).toBeLessThanOrEqual(760);
  });
});
