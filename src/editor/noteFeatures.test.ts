/** Schnellstifte, frei einstellbare Stärke, Lesezeichen und Haftnotiz-Vorlagen (reine Logik). */
import { describe, expect, it } from 'vitest';
import type { Page, TextObj } from '../../shared/types';
import { applyPreset, DEFAULT_TOOLS, STICKY_COLORS, loadPresets, loadTools, presetActive, presetFromTools, PRESET_COUNT, WIDTH_RANGE } from '../ink/tools';
import { normalizeContent } from '../lib/notebook';
import { PALETTE } from '../lib/palette';
import { makeSticky } from '../tools/misc';
import { bookmarkedPages, clearAllPages, clonePage, countContent, toggleBookmark } from './pages';
import { applyTemplateToSticky, builtinTemplates, parseCustomTemplates, templateFromSticky } from './stickyTemplateData';

const page = (id: string, extra: Partial<Page> = {}): Page => ({ id, template: 'blank', strokes: [], objects: [], comments: [], ...extra });

describe('Schnellstifte', () => {
  it('8 Standardstifte aus der Palette', () => {
    expect(DEFAULT_TOOLS.presets).toHaveLength(PRESET_COUNT);
    expect(DEFAULT_TOOLS.presets.some((p) => p.tool === 'highlighter')).toBe(true);
  });

  it('Schnellstift wählt Werkzeug, Stifttyp, Farbe und Stärke in einem Schritt', () => {
    const marker = DEFAULT_TOOLS.presets.find((p) => p.tool === 'highlighter')!;
    const s = applyPreset(DEFAULT_TOOLS, marker);
    expect(s.tool).toBe('highlighter');
    expect(s.highlighter.colors[s.highlighter.colorIndex]).toBe(marker.color);
    expect(s.highlighter.widths[s.highlighter.widthIndex]).toBe(marker.width);
    expect(presetActive(s, marker)).toBe(true);

    const ball = { tool: 'pen' as const, style: 'ballpoint' as const, color: PALETTE.crimsonDark, width: 2 };
    const s2 = applyPreset(s, ball);
    expect(s2.tool).toBe('pen');
    expect(s2.pen.style).toBe('ballpoint');
    expect(presetActive(s2, ball)).toBe(true);
    expect(presetActive(s2, marker)).toBe(false);
  });

  it('fremde Farbe/Stärke ersetzt den aktiven Farbslot bzw. den nächstgelegenen Stärke-Slot', () => {
    const p = { tool: 'pen' as const, style: 'fountain' as const, color: '#1a4fd6', width: 3.1 };
    const s = applyPreset(DEFAULT_TOOLS, p);
    expect(s.pen.colors).toHaveLength(DEFAULT_TOOLS.pen.colors.length);
    expect(s.pen.colors[s.pen.colorIndex]).toBe('#1a4fd6');
    expect(s.pen.widths).toEqual([1.2, 2, 3.1]); // 3,4 → 3,1 (nächster Slot)
    expect(s.pen.widthIndex).toBe(2);
    expect(presetFromTools(s)).toEqual(p);
  });

  it('gespeicherte Schnellstifte werden geprüft und aufgefüllt', () => {
    const loaded = loadPresets([{ tool: 'pen', style: 'brush', color: '#123456', width: 99 }, { tool: 'laser' }, null]);
    expect(loaded).toHaveLength(PRESET_COUNT);
    expect(loaded[0]).toEqual({ tool: 'pen', style: 'brush', color: '#123456', width: WIDTH_RANGE.pen.max });
    expect(loaded[1]).toEqual(DEFAULT_TOOLS.presets[1]);
    expect(loadTools({ tool: 'pen' }).presets).toEqual(DEFAULT_TOOLS.presets);
  });

  it('kein Schnellstift aus Radierer & Co.', () => {
    expect(presetFromTools({ ...DEFAULT_TOOLS, tool: 'eraser' })).toBeNull();
  });
});

describe('Lesezeichen', () => {
  it('setzen, entfernen, auflisten', () => {
    const pages = [page('a'), page('b'), page('c')];
    const one = toggleBookmark(pages, 2);
    expect(bookmarkedPages(one)).toEqual([2]);
    expect(one[0]).toBe(pages[0]);
    const none = toggleBookmark(one, 2);
    expect(bookmarkedPages(none)).toEqual([]);
    expect('bookmark' in none[2]).toBe(false);
    expect(toggleBookmark(pages, 9)).toBe(pages);
  });

  it('bleibt beim Laden erhalten, Kopien starten ohne Lesezeichen', () => {
    const c = normalizeContent({ version: 1, id: 'x', pages: [page('a', { bookmark: true }), page('b')] }, 'x', 'blank');
    expect(c.pages.map((p) => !!p.bookmark)).toEqual([true, false]);
    expect(clonePage(c.pages[0]).bookmark).toBeUndefined();
  });
});

describe('Alle Seiten leeren', () => {
  const stroke = { id: 's', tool: 'pen' as const, color: '#000', width: 2, points: [0, 0, 0.5, 5, 5, 0.5] };
  const pages = [
    page('a', { strokes: [stroke], bookmark: true, pdf: { asset: 'a'.repeat(40), page: 1 } }),
    page('b'),
    page('c', { strokes: [stroke], objects: [makeSticky({ w: 595, h: 842 }, 50, 50, PALETTE.slate200, 'x')] }),
  ];

  it('zählt über alle Seiten und leert alle (Hintergrund, Lesezeichen bleiben)', () => {
    expect(countContent(pages)).toMatchObject({ ink: 2, stickies: 1 });
    const out = clearAllPages(pages);
    expect(out.every((p) => p.strokes.length === 0 && p.objects.length === 0)).toBe(true);
    expect(out[0].pdf).toEqual(pages[0].pdf);
    expect(out[0].bookmark).toBe(true);
    expect(out[1]).toBe(pages[1]); // unveränderte Seite bleibt dasselbe Objekt
  });

  it('nur gewählte Kategorien; nichts zu tun → dasselbe Array', () => {
    const out = clearAllPages(pages, ['stickies']);
    expect(out[2].strokes).toHaveLength(1);
    expect(out[2].objects).toHaveLength(0);
    expect(clearAllPages(pages, ['images'])).toBe(pages);
  });
});

describe('Haftnotiz-Vorlagen', () => {
  it('eingebaute Vorlagen mit Notizfarben', () => {
    const list = builtinTemplates();
    expect(list.length).toBeGreaterThanOrEqual(8);
    expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    expect(list.every((x) => (STICKY_COLORS as readonly string[]).includes(x.color))).toBe(true);
  });

  it('Vorlage auf leere Notiz: Text + Farbe; auf beschriebene Notiz: Text wird angehängt', () => {
    const note = makeSticky({ w: 595, h: 842 }, 100, 100, PALETTE.slate200);
    let p = page('a', { objects: [note] });
    p = applyTemplateToSticky(p, note.id, 'To-do\n☐ ', PALETTE.crimson);
    let n = p.objects[0] as TextObj;
    expect(n.text).toBe('To-do\n☐ ');
    expect(n.background).toBe(PALETTE.crimson);
    expect(n.color).toBe(PALETTE.slate100); // lesbar auf Rot
    p = applyTemplateToSticky(p, note.id, '❗ Wichtig\n', PALETTE.slate200);
    n = p.objects[0] as TextObj;
    expect(n.text).toBe('To-do\n☐\n❗ Wichtig\n');
    expect(n.background).toBe(PALETTE.slate200);
  });

  it('neue Notiz bleibt auf der Seite', () => {
    const n = makeSticky({ w: 300, h: 400 }, 295, 2, PALETTE.slate100, 'x');
    expect(n.cx + n.w / 2).toBeLessThanOrEqual(300);
    expect(n.cy - n.h / 2).toBeGreaterThanOrEqual(0);
    expect(n.text).toBe('x');
  });

  it('eigene Vorlagen: aus Notiz erzeugen, gespeicherte prüfen', () => {
    const note = makeSticky({ w: 595, h: 842 }, 100, 100, PALETTE.crimsonDark, '\n  Einkauf  \nMilch');
    const tpl = templateFromSticky(note, 'Eigene');
    expect(tpl).toMatchObject({ label: 'Einkauf', text: note.text, color: PALETTE.crimsonDark });
    expect(templateFromSticky(makeSticky({ w: 595, h: 842 }, 1, 1, PALETTE.slate200), 'Eigene').label).toBe('Eigene');
    const parsed = parseCustomTemplates(JSON.stringify([tpl, { id: 'x', label: 'kaputt', text: 'a', color: 'rot' }, 5]));
    expect(parsed).toEqual([{ id: tpl.id, label: tpl.label, text: tpl.text, color: tpl.color }]);
    expect(parseCustomTemplates('nicht json')).toEqual([]);
  });
});
