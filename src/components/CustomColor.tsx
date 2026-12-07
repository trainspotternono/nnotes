/**
 * „Eigene Farbe“ für jede Farbauswahl (Windows-Farbwähler). Übernommen wird beim Schließen des Wählers
 * (natives change-Ereignis) – so entsteht beim Ziehen im Farbfeld nicht für jeden Zwischenwert ein Rückgängig-Schritt.
 */
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';

const isHex = (v: string | null | undefined): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v);

function usePickedColor(value: string | null | undefined, onPick: (c: string) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const [v, setV] = useState(isHex(value) ? value : '#1a4fd6');
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    if (isHex(value)) setV(value);
  }, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = () => pick.current(el.value.toUpperCase());
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  return { ref, v, setV };
}

/** Zeile „Eigene Farbe [■]“ für Popover und Dialoge. */
export function CustomColorRow({ value, onPick, label, testId }: { value?: string | null; onPick: (c: string) => void; label?: string; testId?: string }) {
  const { ref, v, setV } = usePickedColor(value, onPick);
  return (
    <label className="custom-color-row popover-custom">
      <span>{label ?? t('Eigene Farbe')}</span>
      <input ref={ref} type="color" value={v} onChange={(e) => setV(e.target.value)} data-testid={testId ?? 'custom-color'} />
    </label>
  );
}

/** Kleiner runder Knopf (Regenbogen bzw. aktuelle eigene Farbe) für Werkzeugleisten. */
export function CustomColorSwatch({
  value,
  active,
  onPick,
  title,
  testId,
  onMouseDown,
}: {
  value?: string | null;
  /** aktuelle Farbe ist eine eigene (nicht aus den Feldern) → Knopf zeigt sie und ist markiert */
  active?: boolean;
  onPick: (c: string) => void;
  title?: string;
  testId?: string;
  onMouseDown?: (e: React.MouseEvent) => void;
}) {
  const { ref, v, setV } = usePickedColor(value, onPick);
  return (
    <label className={`color-slot custom-swatch${active ? ' active' : ''}`} title={title ?? t('Eigene Farbe')} onMouseDown={onMouseDown}>
      <span style={active && isHex(value) ? { background: value } : undefined} className={active ? '' : 'rainbow'} />
      <input ref={ref} type="color" value={v} onChange={(e) => setV(e.target.value)} data-testid={testId ?? 'custom-swatch'} aria-label={title ?? t('Eigene Farbe')} />
    </label>
  );
}
