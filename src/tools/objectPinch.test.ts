/** Formen und Haftnotizen mit zwei Fingern skalieren (reine Logik). */
import { describe, expect, it } from 'vitest';
import type { Page, ShapeObj, TextObj } from '../../shared/types';
import { transformItems } from '../editor/doc';
import { STICKY_MIN } from '../ink/stickyInk';
import { apply } from '../ink/transform';
import { minScaleFor, pinchMatrix, pinchRefs, pinchTargetAt } from './objectPinch';

const rect: ShapeObj = { id: 'r', type: 'shape', kind: 'rect', points: [0, 0, 100, 0, 100, 60, 0, 60], color: '#000', width: 2, fill: null } as ShapeObj;
const line: ShapeObj = { id: 'l', type: 'shape', kind: 'line', points: [300, 0, 400, 0], color: '#000', width: 2, fill: null } as ShapeObj;
const sticky: TextObj = {
  id: 'n', type: 'text', sticky: true, cx: 250, cy: 250, w: 120, h: 120, rotation: 0, text: 'Hallo', font: 'hand', size: 16, color: '#000', background: '#F2C200', align: 'left',
  ink: [{ id: 'i', tool: 'pen', color: '#000', width: 2, points: [-20, -20, 0.5, 20, 20, 0.5] }],
};
const text: TextObj = { id: 't', type: 'text', cx: 600, cy: 600, w: 80, h: 20, rotation: 0, text: 'x', font: 'sans', size: 14, color: '#000', background: null, align: 'left' };
const page: Page = { id: 'p', template: 'blank', strokes: [], objects: [rect, line, sticky, text], comments: [] };

describe('Zwei-Finger-Skalieren von Objekten', () => {
  it('greift Haftnotizen und Formen – Rechtecke auch innen, normalen Text nicht', () => {
    expect(pinchTargetAt(page, { x: 50, y: 30 }, 4)?.id).toBe('r'); // Innenfläche des ungefüllten Rechtecks
    expect(pinchTargetAt(page, { x: 350, y: 1 }, 4)?.id).toBe('l');
    expect(pinchTargetAt(page, { x: 250, y: 250 }, 4)?.id).toBe('n');
    expect(pinchTargetAt(page, { x: 600, y: 600 }, 4)).toBeNull();
    expect(pinchTargetAt(page, { x: 800, y: 800 }, 4)).toBeNull();
  });

  it('Finger auseinander → Faktor = Abstandsverhältnis, Fingermitte bleibt unter den Fingern', () => {
    const m = pinchMatrix({ x: 40, y: 30 }, { x: 60, y: 30 }, { x: 30, y: 30 }, { x: 70, y: 30 });
    expect(apply(m, 50, 30)).toEqual([50, 30]);
    expect(apply(m, 60, 30)).toEqual([70, 30]);
    // Mitverschieben: beide Finger wandern 10 nach rechts
    const moved = pinchMatrix({ x: 40, y: 30 }, { x: 60, y: 30 }, { x: 50, y: 30 }, { x: 70, y: 30 });
    expect(apply(moved, 50, 30)).toEqual([60, 30]);
  });

  it('Rechteck wird proportional größer', () => {
    const m = pinchMatrix({ x: 40, y: 30 }, { x: 60, y: 30 }, { x: 30, y: 30 }, { x: 70, y: 30 });
    const out = transformItems([page], page, 0, pinchRefs(page, rect), m)[0].objects[0] as ShapeObj;
    expect(out.points).toEqual([-50, -30, 150, -30, 150, 90, -50, 90]);
  });

  it('Haftnotiz: nur das Papier wächst, Schrift und Handschrift bleiben gleich groß', () => {
    const m = pinchMatrix({ x: 240, y: 250 }, { x: 260, y: 250 }, { x: 230, y: 250 }, { x: 270, y: 250 });
    const out = transformItems([page], page, 0, pinchRefs(page, sticky), m)[0].objects[2] as TextObj;
    expect([out.w, out.h, out.size]).toEqual([240, 240, 16]);
    expect(out.ink![0].width).toBe(2);
    const s = out.ink![0].points;
    expect(s[3] - s[0]).toBe(40); // Strichlänge unverändert
  });

  it('Haftnotiz nicht kleiner als die Mindestgröße, Grenzen werden eingehalten', () => {
    const min = minScaleFor(sticky);
    expect(min).toBeCloseTo(STICKY_MIN / 120);
    const m = pinchMatrix({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 49, y: 0 }, { x: 51, y: 0 }, min);
    const out = transformItems([page], page, 0, pinchRefs(page, sticky), m)[0].objects[2] as TextObj;
    expect(out.w).toBeCloseTo(STICKY_MIN);
    expect(minScaleFor(rect)).toBe(0.1);
  });
});
