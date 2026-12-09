/**
 * Sprungmarken (Querverweise): benannte, farbige Marken auf einer Seite. Eine Marke kann auf eine andere Marke
 * zeigen – im selben oder in einem anderen Dokument. Verknüpft wird über die ID der Zielmarke, nicht über die des
 * Dokuments: So stimmt der Verweis auch, wenn das Zieldokument erst später importiert wird (neue Dokument-ID) oder
 * die Seite umzieht. `NotebookMeta.marks` ist das Verzeichnis aller Marken, damit nichts geöffnet werden muss.
 */
import type { JumpMark, JumpTarget, LibraryData, MarkRef, Page } from '../../shared/types';
import { isTrashed } from './library';

/** Vorschlagsfarben: Blau, Grün, Gelb, Rot, Orange, Violett (dazu „Eigene Farbe“) */
export const MARK_COLORS = ['#1D4ED8', '#15803D', '#F2C200', '#D92632', '#E8710A', '#6D28D9'];
export const MARK_NAME_MAX = 60;
/** Schriftgröße des Schilds in pt */
export const MARK_FONT = 10.5;

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Geladene Marken prüfen (fremde/defekte Dateien); undefined = keine. */
export function normalizeMarks(raw: unknown): JumpMark[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const marks = (raw as Partial<JumpMark>[])
    .filter((m) => m && str(m.id) && Number.isFinite(m.x) && Number.isFinite(m.y))
    .map((m): JumpMark => {
      const tg = m.target;
      return {
        id: m.id!,
        x: m.x!,
        y: m.y!,
        name: String(m.name ?? '').slice(0, MARK_NAME_MAX),
        color: /^#[0-9a-f]{6}$/i.test(m.color ?? '') ? m.color! : MARK_COLORS[0],
        ...(tg && str(tg.markId) && str(tg.notebookId)
          ? { target: { markId: tg.markId, notebookId: tg.notebookId, name: String(tg.name ?? ''), notebook: String(tg.notebook ?? '') } }
          : {}),
        ...(Number.isInteger(m.seq) && m.seq! > 0 ? { seq: m.seq } : {}),
      };
    });
  return marks.length ? marks : undefined;
}

export const markRefs = (pages: Page[]): MarkRef[] => pages.flatMap((p, page) => (p.marks ?? []).map((m) => ({ id: m.id, name: m.name, color: m.color, page, ...(m.target ? { target: m.target } : {}), ...(m.seq ? { seq: m.seq } : {}) })));

export const sameRefs = (a: MarkRef[] = [], b: MarkRef[] = []) => JSON.stringify(a) === JSON.stringify(b);

export function findMark(pages: Page[], id: string): { page: number; mark: JumpMark } | null {
  for (let page = 0; page < pages.length; page++) {
    const mark = pages[page].marks?.find((m) => m.id === id);
    if (mark) return { page, mark };
  }
  return null;
}

export const addMark = (pages: Page[], index: number, mark: JumpMark): Page[] => pages.map((p, i) => (i === index ? { ...p, marks: [...(p.marks ?? []), mark] } : p));

/** Marke ändern (fn) oder löschen (fn liefert null). */
export function updateMark(pages: Page[], id: string, fn: (m: JumpMark) => JumpMark | null): Page[] {
  return pages.map((p) => {
    if (!p.marks?.some((m) => m.id === id)) return p;
    const { marks, ...rest } = p;
    const next = marks.flatMap((m) => (m.id === id ? (fn(m) ?? []) : m));
    return next.length ? { ...rest, marks: next } : rest;
  });
}

/** Rücksprung: Zielmarke zeigt zurück – nur, wenn sie noch kein eigenes Ziel hat. */
export const linkBack = (pages: Page[], id: string, target: JumpTarget): Page[] =>
  findMark(pages, id)?.mark.target === undefined ? updateMark(pages, id, (m) => ({ ...m, target })) : pages;

export type Resolved = { kind: 'here' } | { kind: 'notebook'; id: string } | { kind: 'trashed' } | { kind: 'missing' };

/**
 * Wo liegt die Zielmarke? Erst im eigenen Dokument (auch in Kopien/Importen bleiben interne Verweise intern), dann im
 * gemerkten Dokument, dann in irgendeinem Dokument der Bibliothek (z. B. neu importiert; bei mehreren das neueste).
 */
export function resolveJump(target: JumpTarget, ownPages: Page[], ownId: string, lib: LibraryData): Resolved {
  if (findMark(ownPages, target.markId)) return { kind: 'here' };
  const others = lib.notebooks.filter((n) => n.id !== ownId);
  const live = others.filter((n) => !isTrashed(lib, 'notebook', n.id));
  const holds = live.filter((n) => n.marks?.some((m) => m.id === target.markId)).sort((a, b) => b.updatedAt - a.updatedAt);
  const hit = holds.find((n) => n.id === target.notebookId) ?? holds[0];
  if (hit) return { kind: 'notebook', id: hit.id };
  if (others.some((n) => n.marks?.some((m) => m.id === target.markId))) return { kind: 'trashed' };
  return { kind: 'missing' };
}

// ------------------------------------------------------------ Einfache Sprungmarken
/**
 * Einfache Sprungmarken haben keinen Namen und kein festes Ziel, nur eine Farbe und eine laufende Nummer. Jede Farbe
 * bildet eine eigene Kette über alle Dokumente der Bibliothek: 1 → 2 → 3 → … → zurück zur 1.
 */
export interface SimpleRef {
  markId: string;
  color: string;
  seq?: number;
}

export const sameColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Alle einfachen Marken einer Farbe, nach Nummer sortiert */
export function simpleChain<T extends SimpleRef>(all: T[], color: string): T[] {
  return all.filter((m) => m.seq && sameColor(m.color, color)).sort((a, b) => a.seq! - b.seq!);
}

/** Nummer für die nächste neue Marke dieser Farbe (höchste vorhandene + 1) */
export const nextSeq = (all: SimpleRef[], color: string): number => simpleChain(all, color).reduce((n, m) => Math.max(n, m.seq!), 0) + 1;

/** Wohin springt Marke `seq`? Zur nächsthöheren Nummer derselben Farbe, nach der letzten wieder zur ersten; null = allein. */
export function nextInChain<T extends SimpleRef>(all: T[], color: string, seq: number, markId: string): T | null {
  const chain = simpleChain(all, color).filter((m) => m.markId !== markId);
  if (!chain.length) return null;
  return chain.find((m) => m.seq! > seq) ?? chain[0];
}
