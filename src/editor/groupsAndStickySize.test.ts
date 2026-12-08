/** Gruppieren, Haftnotiz-Größe/-Deckkraft und Vorlagenfarben (reine Logik). */
import { describe, expect, it } from 'vitest';
import type { Page, ShapeObj, Stroke, TextObj } from '../../shared/types';
import { scaleAbout, transformObject, translate } from '../ink/transform';
import { resizeSticky, STICKY_MIN } from '../ink/stickyInk';
import { stickyOpacity } from '../ink/render';
import { PALETTE } from '../lib/palette';
import { makeSticky } from '../tools/misc';
import { pasteItems } from './doc';
import { canGroup, expandToGroups, groupItems, isGrouped, isSingleGroup, ungroupItems } from './groups';
import { builtinTemplates, parseTemplateColors } from './stickyTemplateData';

const rect: ShapeObj = { id: 'r', type: 'shape', kind: 'rect', points: [0, 0, 100, 0, 100, 60, 0, 60], color: '#000', width: 2, fill: null } as ShapeObj;
const text: TextObj = { id: 't', type: 'text', cx: 50, cy: 30, w: 80, h: 20, rotation: 0, text: 'Hallo', font: 'sans', size: 14, color: '#000', background: null, align: 'left' };
const stroke: Stroke = { id: 's', tool: 'pen', color: '#000', width: 2, points: [200, 200, 0.5, 210, 210, 0.5] };
const page = (): Page => ({ id: 'p', template: 'blank', strokes: [stroke], objects: [rect, text], comments: [] });

describe('Gruppieren', () => {
  it('Rechteck + Text gruppieren → Antippen eines Teils wählt beide', () => {
    const pages = groupItems([page()], 0, { strokeIds: [], objectIds: ['r', 't'] });
    const pg = pages[0];
    expect(pg.objects[0].groupId).toBeTruthy();
    expect(pg.objects[0].groupId).toBe(pg.objects[1].groupId);
    expect(expandToGroups(pg, { strokeIds: [], objectIds: ['t'] }).objectIds.sort()).toEqual(['r', 't']);
    expect(expandToGroups(pg, { strokeIds: ['s'], objectIds: [] })).toEqual({ strokeIds: ['s'], objectIds: [] });
    expect(isGrouped(pg, { strokeIds: [], objectIds: ['r'] })).toBe(true);
    expect(isSingleGroup(pg, { strokeIds: [], objectIds: ['r', 't'] })).toBe(true);
    expect(isSingleGroup(pg, { strokeIds: ['s'], objectIds: ['r', 't'] })).toBe(false);
  });

  it('Gruppierung aufheben; ein einzelnes Element lässt sich nicht gruppieren', () => {
    const grouped = groupItems([page()], 0, { strokeIds: ['s'], objectIds: ['r', 't'] });
    expect(grouped[0].strokes[0].groupId).toBe(grouped[0].objects[0].groupId);
    const un = ungroupItems(grouped, 0, { strokeIds: ['s'], objectIds: ['r', 't'] });
    expect([...un[0].strokes, ...un[0].objects].some((x) => 'groupId' in x)).toBe(false);
    expect(canGroup({ strokeIds: [], objectIds: ['r'] })).toBe(false);
    const p = [page()];
    expect(groupItems(p, 0, { strokeIds: [], objectIds: ['r'] })).toBe(p);
  });

  it('Kopien bekommen eine eigene Gruppe', () => {
    const pages = groupItems([page()], 0, { strokeIds: [], objectIds: ['r', 't'] });
    const g = pages[0].objects[0].groupId;
    const { pages: out, refs } = pasteItems(pages, 0, { strokes: [], objects: pages[0].objects }, translate(10, 10));
    const copies = out[0].objects.filter((o) => refs.objectIds.includes(o.id));
    expect(copies).toHaveLength(2);
    expect(copies[0].groupId).toBe(copies[1].groupId);
    expect(copies[0].groupId).not.toBe(g);
  });
});

describe('Haftnotiz-Größe', () => {
  it('Griff: linke obere Ecke bleibt stehen, Handschrift bleibt auf dem Papier', () => {
    const n: TextObj = { ...makeSticky({ w: 595, h: 842 }, 200, 200, PALETTE.slate200), ink: [{ ...stroke, points: [-50, -50, 0.5] }] };
    const r = resizeSticky(n, n.w + 40, n.h + 20);
    expect(r.cx - r.w / 2).toBeCloseTo(n.cx - n.w / 2);
    expect(r.cy - r.h / 2).toBeCloseTo(n.cy - n.h / 2);
    // Punkt 50/50 von der linken oberen Ecke entfernt bleibt dort
    expect(r.ink![0].points[0] + r.w / 2).toBeCloseTo(-50 + n.w / 2);
    expect(r.ink![0].points[1] + r.h / 2).toBeCloseTo(-50 + n.h / 2);
    expect(resizeSticky(n, 5, 5)).toMatchObject({ w: STICKY_MIN, h: STICKY_MIN });
  });

  it('Skalieren mit „Auswählen“: nur das Papier wächst, Schriftgröße und Handschrift bleiben', () => {
    const n: TextObj = { ...makeSticky({ w: 595, h: 842 }, 200, 200, PALETTE.slate200, 'x'), ink: [{ ...stroke, points: [10, 20, 0.5, 30, 50, 0.7], width: 2 }] };
    const s = transformObject(n, scaleAbout(2, 0, 0)) as TextObj;
    expect(s.w).toBeCloseTo(n.w * 2);
    expect(s.size).toBe(n.size);
    const [x0, y0, p0, x1, y1, p1] = s.ink![0].points;
    expect(s.ink![0].width).toBe(2);
    expect([x1 - x0, y1 - y0, p0, p1].map((v) => +v.toFixed(6))).toEqual([20, 30, 0.5, 0.7]);
    // Abstand zur linken oberen Ecke bleibt
    expect(x0 + s.w / 2).toBeCloseTo(10 + n.w / 2);
    expect(y0 + s.h / 2).toBeCloseTo(20 + n.h / 2);
    // kleiner und wieder groß: nichts geht verloren
    const back = transformObject(transformObject(n, scaleAbout(0.5, 0, 0)), scaleAbout(2, 0, 0)) as TextObj;
    back.ink![0].points.forEach((v, i) => expect(v).toBeCloseTo(n.ink![0].points[i]));
    // normale Textbox skaliert die Schrift weiterhin mit
    expect((transformObject(text, scaleAbout(2, 0, 0)) as TextObj).size).toBe(28);
  });
});

describe('Haftnotiz-Deckkraft und Vorlagenfarben', () => {
  it('Deckkraft nur fürs Papier, begrenzt auf 15–100 %', () => {
    expect(stickyOpacity({})).toBe(1);
    expect(stickyOpacity({ opacity: 0.5 })).toBe(0.5);
    expect(stickyOpacity({ opacity: 0 })).toBe(0.15);
    expect(makeSticky({ w: 595, h: 842 }, 1, 1, PALETTE.slate200, '', 'hand', 0.4).opacity).toBe(0.4);
    expect('opacity' in makeSticky({ w: 595, h: 842 }, 1, 1, PALETTE.slate200)).toBe(false);
  });

  it('eigene Farben für eingebaute Vorlagen', () => {
    const colors = parseTemplateColors(JSON.stringify({ todo: PALETTE.crimson, idea: 'blau' }));
    expect(colors).toEqual({ todo: PALETTE.crimson });
    const list = builtinTemplates(colors);
    expect(list.find((x) => x.id === 'todo')!.color).toBe(PALETTE.crimson);
    expect(list.find((x) => x.id === 'idea')!.color).toBe(builtinTemplates().find((x) => x.id === 'idea')!.color);
    expect(parseTemplateColors('kaputt')).toEqual({});
  });
});
