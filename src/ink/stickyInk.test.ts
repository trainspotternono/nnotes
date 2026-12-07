import { describe, expect, it } from 'vitest';
import type { Page, Stroke, TextObj } from '../../shared/types';
import { PALETTE } from '../lib/palette';
import { makeSticky } from '../tools/misc';
import { attachStrokeToSticky, eraseStickyInk, stickyAt, toStickyLocal } from './stickyInk';

const stroke = (pts: number[], tool: Stroke['tool'] = 'pen'): Stroke => ({ id: `s${pts.join('-')}`, tool, color: '#000', width: 2, points: pts });
const pageWith = (...objects: Page['objects']): Page => ({ id: 'p', template: 'blank', strokes: [], objects, comments: [] });

describe('Handschrift auf Haftnotizen', () => {
  it('Notiz-Koordinaten berücksichtigen Lage und Drehung', () => {
    const n = { cx: 100, cy: 100, rotation: 90 };
    const q = toStickyLocal(n, 100, 150); // 50 pt unterhalb der Mitte → bei 90° gedreht: rechts (lokal +x)
    expect(q.x).toBeCloseTo(50);
    expect(q.y).toBeCloseTo(0);
  });

  it('Strich, der auf einer Notiz beginnt, gehört zur Notiz', () => {
    const note = makeSticky({ w: 595, h: 842 }, 200, 200, PALETTE.slate200);
    const pages = [pageWith(note)];
    const out = attachStrokeToSticky(pages, 0, stroke([200, 200, 0.5, 230, 210, 0.5]))!;
    expect(out).not.toBeNull();
    expect(out[0].strokes).toHaveLength(0);
    const ink = (out[0].objects[0] as TextObj).ink!;
    expect(ink).toHaveLength(1);
    expect(ink[0].points).toEqual([0, 0, 0.5, 30, 10, 0.5]);
    // daneben begonnen → nicht angehängt
    expect(attachStrokeToSticky(pages, 0, stroke([10, 10, 0.5, 200, 200, 0.5]))).toBeNull();
  });

  it('oberste Notiz gewinnt, eingebettete Notizen nehmen keine Handschrift an', () => {
    const a = makeSticky({ w: 595, h: 842 }, 200, 200, PALETTE.slate200);
    const b = makeSticky({ w: 595, h: 842 }, 220, 220, PALETTE.crimson);
    expect(stickyAt(pageWith(a, b), 210, 210)?.id).toBe(b.id);
    expect(stickyAt(pageWith(a, { ...b, engraved: true }), 210, 210)?.id).toBe(a.id);
  });

  it('Radierer entfernt Handschrift auf der Notiz (auch wenn sie verschoben wurde)', () => {
    const note: TextObj = { ...makeSticky({ w: 595, h: 842 }, 200, 200, PALETTE.slate200), ink: [stroke([0, 0, 0.5, 30, 0, 0.5]), stroke([0, 50, 0.5, 30, 50, 0.5], 'highlighter')] };
    const moved = { ...note, cx: 300 }; // Notiz um 100 pt nach rechts verschoben
    const after = eraseStickyInk([moved], { x: 310, y: 200 }, { x: 315, y: 200 }, 4, 'stroke');
    expect((after[0] as TextObj).ink!.map((s) => s.tool)).toEqual(['highlighter']);
    const onlyHl = eraseStickyInk([moved], { x: 310, y: 200 }, { x: 315, y: 200 }, 4, 'stroke', { highlighterOnly: true });
    expect(onlyHl[0]).toBe(moved);
  });
});
