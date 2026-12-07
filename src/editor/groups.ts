/**
 * Gruppieren: Striche, Formen, Texte, Haftnotizen und Bilder einer Seite bekommen eine gemeinsame
 * `groupId` und werden danach immer zusammen ausgewählt, verschoben, skaliert, gedreht, kopiert
 * und gelöscht (z. B. Rechteck + Text darin).
 */
import type { Page } from '../../shared/types';
import type { ItemRefs } from '../ink/hit';
import { newId } from '../lib/ids';

/** Gruppen-IDs der ausgewählten Elemente */
function groupsOf(page: Page, refs: ItemRefs): Set<string> {
  const s = new Set(refs.strokeIds);
  const o = new Set(refs.objectIds);
  const g = new Set<string>();
  for (const x of page.strokes) if (s.has(x.id) && x.groupId) g.add(x.groupId);
  for (const x of page.objects) if (o.has(x.id) && x.groupId) g.add(x.groupId);
  return g;
}

/** Auswahl um alle Mitglieder der berührten Gruppen erweitern (eingravierte Elemente bleiben außen vor). */
export function expandToGroups(page: Page, refs: ItemRefs): ItemRefs {
  const g = groupsOf(page, refs);
  if (!g.size) return refs;
  const strokeIds = new Set(refs.strokeIds);
  const objectIds = new Set(refs.objectIds);
  for (const x of page.strokes) if (x.groupId && g.has(x.groupId) && !x.engraved) strokeIds.add(x.id);
  for (const x of page.objects) if (x.groupId && g.has(x.groupId) && !x.engraved) objectIds.add(x.id);
  if (strokeIds.size === refs.strokeIds.length && objectIds.size === refs.objectIds.length) return refs;
  return { strokeIds: [...strokeIds], objectIds: [...objectIds] };
}

export const canGroup = (refs: ItemRefs) => refs.strokeIds.length + refs.objectIds.length >= 2;
export const isGrouped = (page: Page, refs: ItemRefs) => groupsOf(page, refs).size > 0;

function setGroup(pages: Page[], index: number, refs: ItemRefs, groupId: string | null): Page[] {
  const s = new Set(refs.strokeIds);
  const o = new Set(refs.objectIds);
  const assign = <T extends { id: string; groupId?: string }>(x: T, hit: boolean): T => {
    if (!hit) return x;
    if (groupId) return { ...x, groupId };
    if (!x.groupId) return x;
    const n = { ...x };
    delete n.groupId;
    return n;
  };
  return pages.map((p, i) =>
    i !== index ? p : { ...p, strokes: p.strokes.map((x) => assign(x, s.has(x.id))), objects: p.objects.map((x) => assign(x, o.has(x.id))) },
  );
}

/** Auswahl zu einer (neuen) Gruppe zusammenfassen – bestehende Gruppen darin gehen in ihr auf. */
export function groupItems(pages: Page[], index: number, refs: ItemRefs): Page[] {
  if (!canGroup(refs)) return pages;
  return setGroup(pages, index, refs, newId());
}

/** Gruppierung der ausgewählten Elemente aufheben. */
export const ungroupItems = (pages: Page[], index: number, refs: ItemRefs) => setGroup(pages, index, refs, null);

/** Beim Einfügen/Duplizieren: neue Gruppen-IDs, damit Kopien nicht mit dem Original verbunden sind. */
export function remapGroups<T extends { groupId?: string }>(items: T[], map: Map<string, string>): T[] {
  return items.map((x) => {
    if (!x.groupId) return x;
    let g = map.get(x.groupId);
    if (!g) {
      g = newId();
      map.set(x.groupId, g);
    }
    return { ...x, groupId: g };
  });
}

/** Besteht die Auswahl genau aus einer vollständigen Gruppe? (dann ist „Gruppieren“ überflüssig) */
export function isSingleGroup(page: Page, refs: ItemRefs): boolean {
  const s = new Set(refs.strokeIds);
  const o = new Set(refs.objectIds);
  const ids = [...page.strokes.filter((x) => s.has(x.id)), ...page.objects.filter((x) => o.has(x.id))].map((x) => x.groupId);
  return ids.length > 0 && !!ids[0] && ids.every((g) => g === ids[0]);
}
