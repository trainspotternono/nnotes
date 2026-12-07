/**
 * Handballen-Wächter für Touch-Navigation.
 *
 * Problem: Der Handballen landet oft schon, während der Stift noch schwebt oder kurz nach dem Absetzen –
 * als Ein-Finger-Touch würde er die Ansicht verschieben und per Nachlauf fast eine ganze Seite wegscrollen.
 *
 * Regeln (reine Logik, testbar):
 *  1. Stift in der Nähe (Schweben, Schreiben oder gerade abgehoben) → Touch ignorieren.
 *  2. Große Kontaktfläche (≥ Handflächen-Schwelle) → nie scrollen, auch wenn sie erst während der Bewegung wächst.
 *  3. Totzone: Verschieben beginnt erst nach etwas Weg – kurzes Auflegen ruckelt nicht.
 *  4. Setzt der Stift kurz nach Beginn eines Touch-Verschiebens auf, wird die Ansicht zurückgesetzt.
 *  5. Kein Nachlauf, wenn der Stift gerade in der Nähe war oder der Kontakt breit war.
 */

/** So lange nach dem letzten Stift-Signal (inkl. Schweben) gilt Touch als Handballen. */
export const PEN_NEAR_MS = 800;
/** Weg in px, bevor ein Touch-Verschieben wirklich beginnt. */
export const PAN_SLOP_PX = 14;
/** Setzt der Stift innerhalb dieser Zeit nach Beginn eines Touch-Verschiebens auf, wird es zurückgenommen. */
export const PAN_UNDO_MS = 700;
/** Anteil der Handflächen-Schwelle, ab dem ein Kontakt keinen Nachlauf mehr auslöst. */
export const WIDE_CONTACT_FACTOR = 0.85;

export const penNear = (now: number, penSeenAt: number) => now - penSeenAt < PEN_NEAR_MS;

/** Kontaktgröße in CSS-px; Geräte ohne Angabe melden 0/1 → nie Handfläche. */
export const contactSizeOf = (e: { width?: number; height?: number }) => Math.max(e.width || 0, e.height || 0);

export const isPalmSize = (size: number, palmThreshold: number) => palmThreshold > 0 && size >= palmThreshold;

/** Darf diese neue Touch-Berührung die Ansicht verschieben? */
export function touchMayNavigate(now: number, penSeenAt: number, size: number, palmThreshold: number): boolean {
  return !penNear(now, penSeenAt) && !isPalmSize(size, palmThreshold);
}

export const beyondSlop = (dx: number, dy: number) => Math.hypot(dx, dy) >= PAN_SLOP_PX;

/** Soll ein gerade begonnenes Touch-Verschieben rückgängig gemacht werden, weil der Stift aufsetzt? */
export const shouldUndoPan = (now: number, panStartedAt: number) => now - panStartedAt < PAN_UNDO_MS;

/** Nachlauf nur bei „sauberem“ Fingerwisch. */
export function mayGlide(now: number, penSeenAt: number, maxSize: number, palmThreshold: number): boolean {
  if (penNear(now, penSeenAt)) return false;
  return !(palmThreshold > 0 && maxSize >= palmThreshold * WIDE_CONTACT_FACTOR);
}
