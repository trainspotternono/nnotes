import { describe, expect, it } from 'vitest';
import { buildManualPages, MANUAL, MANUAL_EN, MANUAL_ID, MANUAL_TITLE, MANUAL_TITLE_EN, manualMeta } from './manual';
import { pageSize } from './formats';

// Ohne Canvas: grobe Höhe aus Zeichenzahl (≈ 0,5 em pro Zeichen)
const measure = (t: { text: string; size: number; w: number; sticky?: boolean }) => {
  const perLine = Math.max(1, Math.floor(t.w / (t.size * 0.5)));
  const lines = t.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return lines * t.size * 1.35 + (t.sticky ? 28 : 8);
};

describe('Bedienungsanleitung', () => {
  const pages = buildManualPages(measure);
  const { w, h } = pageSize('A4', 'portrait');

  it('alle Abschnitte auf mehreren A4-Seiten, nichts ragt über den Rand', () => {
    expect(pages.length).toBeGreaterThanOrEqual(4);
    const objs = pages.flatMap((p) => p.objects);
    expect(objs).toHaveLength(MANUAL.length);
    for (const p of pages) {
      for (const o of p.objects) {
        if (o.type !== 'text') continue;
        expect(o.cy - o.h / 2).toBeGreaterThanOrEqual(0);
        expect(o.cy + o.h / 2).toBeLessThanOrEqual(h);
        expect(o.cx + o.w / 2).toBeLessThanOrEqual(w);
      }
    }
    expect(new Set([...pages.map((p) => p.id), ...objs.map((o) => o.id)]).size).toBe(pages.length + objs.length);
  });

  it('erste Seite: Titel und Hinweis zum Löschen als Haftnotiz; GitHub-Issues am Ende', () => {
    const first = pages[0].objects.map((o) => (o.type === 'text' ? o.text : ''));
    expect(first[0]).toContain('Bedienungsanleitung');
    expect(pages[0].objects.some((o) => o.type === 'text' && o.sticky && o.text.includes('In den Papierkorb'))).toBe(true);
    const last = pages[pages.length - 1].objects;
    expect(last.some((o) => o.type === 'text' && o.text.includes('github.com/trainspotternono/pnotes/issues'))).toBe(true);
  });

  it('Bibliothekseintrag: feste ID, Favorit, gut sichtbar', () => {
    const m = manualMeta(pages.length, 1000);
    expect(m).toMatchObject({ id: MANUAL_ID, title: MANUAL_TITLE, favorite: true, pageCount: pages.length, trashedAt: null, updatedAt: 1000 });
  });

  it('englische Fassung: gleicher Aufbau, eigener Titel', () => {
    expect(MANUAL_EN).toHaveLength(MANUAL.length);
    MANUAL.forEach((b, i) => expect(Object.keys(MANUAL_EN[i])).toEqual(Object.keys(b)));
    const en = buildManualPages(measure, 'en');
    expect(en[0].objects[0].type === 'text' && en[0].objects[0].text).toContain('User Guide');
    expect(en[0].objects.some((o) => o.type === 'text' && o.sticky && o.text.includes('Move to trash'))).toBe(true);
    expect(manualMeta(en.length, 1, 'en').title).toBe(MANUAL_TITLE_EN);
  });
});
