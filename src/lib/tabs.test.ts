import { describe, expect, it } from 'vitest';
import type { LibraryData, NotebookMeta } from '../../shared/types';
import { closeTab, openTab, validTabs } from './tabs';
import { parseView } from '../editor/viewMemory';

describe('Tabs', () => {
  it('öffnen hängt an und dupliziert nicht', () => {
    expect(openTab([], 'a')).toEqual(['a']);
    expect(openTab(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    const t = ['a', 'b'];
    expect(openTab(t, 'a')).toBe(t);
  });

  it('schließen wählt rechten, sonst linken Nachbarn', () => {
    expect(closeTab(['a', 'b', 'c'], 'b')).toEqual({ tabs: ['a', 'c'], next: 'c' });
    expect(closeTab(['a', 'b', 'c'], 'c')).toEqual({ tabs: ['a', 'b'], next: 'b' });
    expect(closeTab(['a'], 'a')).toEqual({ tabs: [], next: null });
    expect(closeTab(['a'], 'x')).toEqual({ tabs: ['a'], next: null });
  });

  it('entfernt gelöschte und Papierkorb-Dokumente', () => {
    const nb = (id: string, trashedAt: number | null = null) => ({ id, trashedAt }) as NotebookMeta;
    const lib = { version: 1, folders: [], notebooks: [nb('a'), nb('b', 5)] } as LibraryData;
    expect(validTabs(['a', 'b', 'c'], lib)).toEqual(['a']);
    const ok = ['a'];
    expect(validTabs(ok, lib)).toBe(ok);
  });
});

describe('Zuletzt angesehene Stelle', () => {
  it('liest gültige Werte und begrenzt sie', () => {
    expect(parseView('{"page":3,"fx":0.5,"fy":1.4,"zoom":1.2}')).toEqual({ page: 3, fx: 0.5, fy: 1, zoom: 1.2 });
  });
  it('verwirft Unsinn', () => {
    expect(parseView(null)).toBeNull();
    expect(parseView('kaputt')).toBeNull();
    expect(parseView('{"page":-1,"fx":0,"fy":0,"zoom":1}')).toBeNull();
    expect(parseView('{"page":1,"fx":0,"fy":0,"zoom":0}')).toBeNull();
    expect(parseView('{"page":1}')).toBeNull();
  });
});
