import { describe, expect, it } from 'vitest';
import type { JumpMark, LibraryData, NotebookMeta, Page } from '../../shared/types';
import { clearPage, clonePage, countPageContent, pageHasContent, rotatePage } from '../editor/pages';
import { packNoahpalle, unpackNoahpalle } from '../export/noahpalle';
import { newPage, normalizeContent } from './notebook';
import { addMark, findMark, linkBack, MARK_COLORS, markRefs, normalizeMarks, resolveJump, sameRefs, updateMark } from './marks';

const mark = (id: string, extra: Partial<JumpMark> = {}): JumpMark => ({ id, x: 10, y: 20, name: id, color: MARK_COLORS[0], ...extra });
const page = (...marks: JumpMark[]): Page => ({ ...newPage('blank'), ...(marks.length ? { marks } : {}) });
const nb = (id: string, pages: Page[], extra: Partial<NotebookMeta> = {}): NotebookMeta =>
  ({ id, title: id, folderId: null, coverColor: null, template: 'blank', paperColor: 'white', format: 'A4', orientation: 'portrait', favorite: false, pageCount: 1, createdAt: 1, updatedAt: 1, openedAt: null, trashedAt: null, marks: markRefs(pages), ...extra });
const lib = (...notebooks: NotebookMeta[]): LibraryData => ({ version: 1, folders: [], notebooks });
const to = (markId: string, notebookId: string) => ({ markId, notebookId, name: markId, notebook: notebookId });

describe('Sprungmarken', () => {
  it('sechs Vorschlagsfarben ohne Doppelte', () => {
    expect(new Set(MARK_COLORS).size).toBe(6);
  });

  it('anlegen, ändern, löschen; Verzeichnis mit Seitenzahl', () => {
    let pages = addMark([page(), page()], 1, mark('a'));
    expect(markRefs(pages)).toEqual([{ id: 'a', name: 'a', color: MARK_COLORS[0], page: 1 }]);
    const before = markRefs(pages);
    pages = updateMark(pages, 'a', (m) => ({ ...m, name: 'Neu' }));
    expect(sameRefs(before, markRefs(pages))).toBe(false);
    expect(findMark(pages, 'a')).toMatchObject({ page: 1, mark: { name: 'Neu' } });
    pages = updateMark(pages, 'a', () => null);
    expect('marks' in pages[1]).toBe(false);
  });

  it('Rücksprung überschreibt kein vorhandenes Ziel', () => {
    const pages = [page(mark('a'), mark('b', { target: to('x', 'X') }))];
    expect(findMark(linkBack(pages, 'a', to('q', 'Q')), 'a')!.mark.target!.markId).toBe('q');
    expect(linkBack(pages, 'b', to('q', 'Q'))).toBe(pages);
    expect(linkBack(pages, 'fehlt', to('q', 'Q'))).toEqual(pages);
  });

  it('Ziel finden: eigenes Dokument, gemerktes Dokument, später importiertes Dokument, Papierkorb, fehlt', () => {
    const own = [page(mark('a'))];
    const b = [page(mark('b'))];
    expect(resolveJump(to('a', 'Original'), own, 'Kopie', lib())).toEqual({ kind: 'here' });
    expect(resolveJump(to('b', 'B'), own, 'A', lib(nb('A', own), nb('Kopie', b, { updatedAt: 9 }), nb('B', b)))).toEqual({ kind: 'notebook', id: 'B' });
    // noch nicht in der Bibliothek → fehlt; nach dem Import (neue Dokument-ID) → gefunden
    expect(resolveJump(to('b', 'B'), own, 'A', lib(nb('A', own)))).toEqual({ kind: 'missing' });
    expect(resolveJump(to('b', 'B'), own, 'A', lib(nb('A', own), nb('neu', b)))).toEqual({ kind: 'notebook', id: 'neu' });
    expect(resolveJump(to('b', 'B'), own, 'A', lib(nb('A', own), nb('B', b, { trashedAt: 5 })))).toEqual({ kind: 'trashed' });
  });

  it('Seite drehen, duplizieren, leeren', () => {
    const p = page(mark('a', { target: to('b', 'B') }));
    expect(rotatePage([p], 0, { w: 100, h: 200 })[0].marks![0]).toMatchObject({ x: 180, y: 10 });
    const c = clonePage(p);
    expect(c.marks![0].id).not.toBe('a');
    expect(c.marks![0].target!.markId).toBe('b');
    expect(countPageContent(p).marks).toBe(1);
    expect(pageHasContent(p)).toBe(true);
    expect(clearPage([p], 0, ['ink'])[0].marks).toHaveLength(1);
    expect(pageHasContent(clearPage([p], 0)[0])).toBe(false);
  });

  it('Laden prüft Marken; Export/Import behält IDs und Ziele', async () => {
    expect(normalizeMarks([null, { id: 'a' }, { id: 'a', x: 1, y: 2, color: 'javascript:1', target: { markId: 3 } }])).toEqual([{ id: 'a', x: 1, y: 2, name: '', color: MARK_COLORS[0] }]);
    const p = page(mark('a', { color: '#123456', target: to('b', 'B') }));
    expect(normalizeContent({ version: 1, id: 'n', pages: [p] }, 'n', 'blank').pages[0].marks).toEqual(p.marks);
    const io = { getPdf: async () => null, putPdf: async () => 'b'.repeat(40) };
    const bytes = await packNoahpalle({ title: 'T', format: 'A4', orientation: 'portrait', paperColor: 'white', template: 'blank', coverColor: null }, [p], io);
    expect((await unpackNoahpalle(bytes, io)).pages[0].marks).toEqual(p.marks);
  });
});
