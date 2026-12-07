/**
 * Vorlagen-Leiste für Haftnotizen (links neben dem Papier, nur beim Haftnotiz-Werkzeug).
 * Vorlage auf die Seite ziehen = neue Notiz an der Stelle; auf eine vorhandene Notiz ziehen =
 * Farbe + Text übernehmen. Antippen = Notiz in der Mitte der sichtbaren Seite.
 * Ziehen per Zeiger-Ereignissen, damit es mit Maus, Stift und Finger gleich funktioniert.
 */
import { useRef, useState } from 'react';
import { Palette, Plus, RotateCcw, X } from 'lucide-react';
import { Popover } from '../components/ui';
import { STICKY_COLORS } from '../ink/tools';
import { CustomColorRow } from '../components/CustomColor';
import { t } from '../i18n';
import { inkOn } from '../lib/palette';
import type { StickyTemplate } from './stickyTemplateData';

const DRAG_SLOP = 5;

export function StickyTemplates({
  templates,
  onDrop,
  onInsert,
  onSaveCurrent,
  canSaveCurrent,
  onDelete,
  onColor,
  colorChanged,
}: {
  templates: StickyTemplate[];
  /** Vorlage an Bildschirmposition losgelassen */
  onDrop: (tpl: StickyTemplate, clientX: number, clientY: number) => void;
  /** Vorlage nur angetippt */
  onInsert: (tpl: StickyTemplate) => void;
  onSaveCurrent: () => void;
  canSaveCurrent: boolean;
  onDelete: (tpl: StickyTemplate) => void;
  /** Vorlagenfarbe ändern (null = Standardfarbe einer eingebauten Vorlage) */
  onColor: (tpl: StickyTemplate, color: string | null) => void;
  /** Hat diese eingebaute Vorlage eine eigene Farbe? */
  colorChanged: (tpl: StickyTemplate) => boolean;
}) {
  const [colorPop, setColorPop] = useState<{ tpl: StickyTemplate; anchor: DOMRect } | null>(null);
  const [ghost, setGhost] = useState<{ tpl: StickyTemplate; x: number; y: number } | null>(null);
  const drag = useRef<{ tpl: StickyTemplate; id: number; x0: number; y0: number; moved: boolean } | null>(null);

  const finish = (e: React.PointerEvent, drop: boolean) => {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (!d || d.id !== e.pointerId) return;
    if (!drop) return;
    if (d.moved) onDrop(d.tpl, e.clientX, e.clientY);
    else onInsert(d.tpl);
  };

  return (
    <aside className="sticky-templates" aria-label={t('Vorlagen für Haftnotizen')} data-testid="sticky-templates">
      <div className="sticky-templates-head">{t('Vorlagen')}</div>
      <p className="sticky-templates-hint">{t('Auf die Seite oder eine Notiz ziehen')}</p>
      <div className="sticky-templates-list">
        {templates.map((tpl) => (
          <div key={tpl.id} className="sticky-template-wrap">
            <button
              className="sticky-template"
              style={{ background: tpl.color, color: inkOn(tpl.color) }}
              title={tpl.text ? `${tpl.label}\n\n${tpl.text}` : tpl.label}
              data-testid="sticky-template"
              data-sticky-template={tpl.id}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { tpl, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || d.id !== e.pointerId) return;
                if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > DRAG_SLOP) d.moved = true;
                if (d.moved) setGhost({ tpl, x: e.clientX, y: e.clientY });
              }}
              onPointerUp={(e) => finish(e, true)}
              onPointerCancel={(e) => finish(e, false)}
              onClick={(e) => {
                // Tastatur (Enter/Leertaste) und Bedienungshilfen lösen nur „click“ aus (detail = 0)
                if (e.detail === 0) onInsert(tpl);
              }}
            >
              <span className="sticky-template-label">{tpl.label}</span>
              {tpl.text.split('\n').slice(1).join('\n').trim() && <span className="sticky-template-text">{tpl.text.split('\n').slice(1).join('\n').trim()}</span>}
            </button>
            <button
              className="sticky-template-color"
              onClick={(e) => setColorPop({ tpl, anchor: e.currentTarget.getBoundingClientRect() })}
              title={t('Farbe der Vorlage ändern')}
              aria-label={t('Farbe der Vorlage ändern')}
              data-testid="sticky-template-color"
            >
              <Palette size={13} strokeWidth={2} />
            </button>
            {!tpl.builtin && (
              <button className="sticky-template-delete" onClick={() => onDelete(tpl)} title={t('Vorlage löschen')} aria-label={t('Vorlage löschen')} data-testid="sticky-template-delete">
                <X size={12} strokeWidth={2.2} />
              </button>
            )}
          </div>
        ))}
      </div>
      <button
        className="btn btn-ghost btn-sm sticky-templates-save"
        onMouseDown={(e) => e.preventDefault() /* Notiz bleibt in Bearbeitung */}
        onClick={onSaveCurrent}
        disabled={!canSaveCurrent}
        title={canSaveCurrent ? t('Ausgewählte Haftnotiz als Vorlage speichern') : t('Erst eine Haftnotiz auswählen oder bearbeiten')}
        data-testid="sticky-template-save"
      >
        <Plus size={14} /> {t('Als Vorlage')}
      </button>
      {colorPop && (
        <Popover anchor={colorPop.anchor} onClose={() => setColorPop(null)} testId="sticky-template-color-popover">
          <div className="popover-title">{t('Farbe für „{name}“', { name: colorPop.tpl.label })}</div>
          <div className="color-grid compact">
            {STICKY_COLORS.map((c) => (
              <button
                key={c}
                className={`swatch${colorPop.tpl.color.toLowerCase() === c.toLowerCase() ? ' selected' : ''}`}
                style={{ background: c }}
                aria-label={c}
                onClick={() => {
                  onColor(colorPop.tpl, c);
                  setColorPop(null);
                }}
                data-testid={`sticky-template-swatch-${c.slice(1)}`}
              />
            ))}
          </div>
          <CustomColorRow
            value={colorPop.tpl.color}
            onPick={(c) => {
              onColor(colorPop.tpl, c);
              setColorPop(null);
            }}
            testId="sticky-template-custom-color"
          />
          {colorPop.tpl.builtin && colorChanged(colorPop.tpl) && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onColor(colorPop.tpl, null);
                setColorPop(null);
              }}
            >
              <RotateCcw size={14} /> {t('Standardfarbe')}
            </button>
          )}
        </Popover>
      )}
      {ghost && (
        <div className="sticky-ghost" style={{ left: ghost.x, top: ghost.y, background: ghost.tpl.color, color: inkOn(ghost.tpl.color) }} aria-hidden>
          {ghost.tpl.text || ghost.tpl.label}
        </div>
      )}
    </aside>
  );
}
