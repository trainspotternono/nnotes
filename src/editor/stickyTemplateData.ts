/**
 * Vorlagen für Haftnotizen: eingebaute (übersetzt) und eigene (pro Gerät gespeichert).
 * Reine Logik, damit sie testbar bleibt; die Leiste dazu ist StickyTemplates.tsx.
 */
import type { Page, TextObj } from '../../shared/types';
import { INK_EXTRA, inkOn, PALETTE } from '../lib/palette';
import { newId } from '../lib/ids';
import { t } from '../i18n';

export interface StickyTemplate {
  id: string;
  /** Anzeigename; bei eingebauten Vorlagen ein Übersetzungsschlüssel */
  label: string;
  /** Notiztext; bei eingebauten Vorlagen ein Übersetzungsschlüssel */
  text: string;
  color: string;
  builtin?: boolean;
}

/** Eingebaute Vorlagen in der aktuellen Sprache (Text/Name werden bei jedem Aufruf übersetzt), mit eigenen Farben. */
export function builtinTemplates(colors: Record<string, string> = {}): StickyTemplate[] {
  return defaultTemplates().map((x) => (colors[x.id] ? { ...x, color: colors[x.id] } : x));
}

function defaultTemplates(): StickyTemplate[] {
  return [
    { id: 'todo', label: t('To-do-Liste'), text: `${t('To-do')}\n☐ \n☐ \n☐ `, color: PALETTE.slate200, builtin: true },
    { id: 'important', label: t('Wichtig'), text: `❗ ${t('Wichtig')}\n`, color: PALETTE.crimson, builtin: true },
    { id: 'question', label: t('Frage'), text: `❓ ${t('Frage')}\n`, color: INK_EXTRA.blue, builtin: true },
    { id: 'idea', label: t('Idee'), text: `💡 ${t('Idee')}\n`, color: INK_EXTRA.amber, builtin: true },
    { id: 'date', label: t('Termin'), text: `📅 ${t('Termin')}\n${t('Datum:')} \n${t('Uhrzeit:')} `, color: PALETTE.slate300, builtin: true },
    { id: 'remember', label: t('Merken'), text: `⭐ ${t('Merken')}\n`, color: PALETTE.crimson, builtin: true },
    { id: 'procon', label: t('Pro & Contra'), text: `${t('Pro:')}\n+ \n\n${t('Contra:')}\n– `, color: PALETTE.slate100, builtin: true },
    { id: 'empty', label: t('Leere Notiz'), text: '', color: PALETTE.slate500, builtin: true },
  ];
}

const KEY = 'pw.stickyTemplates';
const COLORS_KEY = 'pw.stickyTemplateColors';

/** Eigene Farben der eingebauten Vorlagen (id → #rrggbb) */
export function parseTemplateColors(raw: string | null): Record<string, string> {
  try {
    const v = JSON.parse(raw ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && /^#[0-9a-f]{6}$/i.test(e[1])));
  } catch {
    return {};
  }
}

export function loadTemplateColors(): Record<string, string> {
  try {
    return parseTemplateColors(localStorage.getItem(COLORS_KEY));
  } catch {
    return {};
  }
}

export function storeTemplateColors(c: Record<string, string>): void {
  try {
    localStorage.setItem(COLORS_KEY, JSON.stringify(c));
  } catch {
    /* optional */
  }
}

export function parseCustomTemplates(raw: string | null): StickyTemplate[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v
      .filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string' && typeof x.text === 'string' && typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color))
      .map((x) => ({ id: x.id, label: x.label.slice(0, 60), text: x.text.slice(0, 2000), color: x.color }));
  } catch {
    return [];
  }
}

export function loadCustomTemplates(): StickyTemplate[] {
  try {
    return parseCustomTemplates(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export function storeCustomTemplates(list: StickyTemplate[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.map(({ id, label, text, color }) => ({ id, label, text, color }))));
  } catch {
    /* optional */
  }
}

/** Eigene Vorlage aus einer vorhandenen Haftnotiz (Name = erste Textzeile). */
export function templateFromSticky(note: TextObj, fallbackLabel: string): StickyTemplate {
  const first = note.text.split('\n').find((l) => l.trim())?.trim() ?? '';
  return { id: newId(), label: (first || fallbackLabel).slice(0, 40), text: note.text, color: note.background ?? PALETTE.slate200 };
}

/**
 * Vorlage auf eine vorhandene Haftnotiz ziehen: Farbe übernehmen, Text einsetzen
 * (leere Notiz) bzw. unten anhängen.
 */
export function applyTemplateToSticky(page: Page, id: string, text: string, color: string): Page {
  return {
    ...page,
    objects: page.objects.map((o) => {
      if (o.id !== id || o.type !== 'text' || !o.sticky) return o;
      const merged = !o.text.trim() ? text : text.trim() ? `${o.text.replace(/\s+$/, '')}\n${text}` : o.text;
      return { ...o, text: merged, background: color, color: inkOn(color) };
    }),
  };
}
