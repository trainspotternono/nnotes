/**
 * Geöffnete Dokumente („Tabs“): reine Listenlogik, damit sie testbar bleibt.
 * Die Reihenfolge ist die Öffnungsreihenfolge; ein erneut geöffnetes Dokument behält seinen Platz.
 */
import type { LibraryData } from '../../shared/types';

const KEY = 'pw.tabs';

/** Dokument als Tab hinzufügen (hinten anhängen, falls noch nicht offen). */
export function openTab(tabs: string[], id: string): string[] {
  return tabs.includes(id) ? tabs : [...tabs, id];
}

/**
 * Tab schließen. `next` ist das Dokument, das danach angezeigt werden soll, wenn der
 * geschlossene Tab der aktive war: rechter Nachbar, sonst linker, sonst null (Bibliothek).
 */
export function closeTab(tabs: string[], id: string): { tabs: string[]; next: string | null } {
  const i = tabs.indexOf(id);
  if (i < 0) return { tabs, next: null };
  const rest = tabs.filter((t) => t !== id);
  return { tabs: rest, next: rest[Math.min(i, rest.length - 1)] ?? null };
}

/** Nur Dokumente behalten, die es noch gibt und die nicht im Papierkorb liegen. */
export function validTabs(tabs: string[], lib: LibraryData): string[] {
  const ok = tabs.filter((id) => lib.notebooks.some((n) => n.id === id && !n.trashedAt));
  return ok.length === tabs.length ? tabs : ok;
}

export function loadTabs(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function storeTabs(tabs: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(tabs));
  } catch {
    /* optional */
  }
}
