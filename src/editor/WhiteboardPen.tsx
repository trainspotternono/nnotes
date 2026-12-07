/**
 * Whiteboard-Stift (passive Stifte an IR-Touch-Displays): Farbe der dünnen und der dicken Spitze.
 * Die Unterscheidung erfolgt über die gemeldete Kontaktgröße (Spitzen-Erkennung, siehe inputRouting.ts).
 * „Wie Stift“ = aktuelle Stiftfarbe verwenden.
 */
import { useState } from 'react';
import { Presentation } from 'lucide-react';
import { Popover, Toggle } from '../components/ui';
import { t } from '../i18n';
import { INK_COLORS, isLight } from '../lib/colors';
import type { ToolState } from '../ink/tools';
import { CustomColorRow } from '../components/CustomColor';

type Tip = 'thin' | 'thick';

export function WhiteboardPen({ tools, setTools }: { tools: ToolState; setTools: (fn: (t: ToolState) => ToolState) => void }) {
  const [pop, setPop] = useState<{ tip: Tip; anchor: DOMRect } | null>(null);
  const tc = tools.touch;
  const colorOf = (tip: Tip) => (tip === 'thin' ? tc.thinColor : tc.thickColor);
  const setColor = (tip: Tip, color: string | null) =>
    setTools((s) => ({ ...s, touch: { ...s.touch, ...(tip === 'thin' ? { thinColor: color } : { thickColor: color }) } }));

  const swatch = (tip: Tip) => {
    const c = colorOf(tip);
    return (
      <button
        className={`wb-tip${pop?.tip === tip ? ' open' : ''}`}
        onClick={(e) => setPop({ tip, anchor: e.currentTarget.getBoundingClientRect() })}
        title={tip === 'thin' ? t('Farbe der dünnen Spitze') : t('Farbe der dicken Spitze')}
        data-testid={`wb-${tip}`}
      >
        <span className={`wb-dot ${tip}${c ? '' : ' auto'}${c && isLight(c) ? ' light' : ''}`} style={c ? { background: c } : undefined} />
        <span className="wb-label">{tip === 'thin' ? t('Dünn') : t('Dick')}</span>
      </button>
    );
  };

  return (
    <div className={`wb-pen${tc.tipDetect ? '' : ' off'}`} role="group" aria-label={t('Whiteboard-Stift')} data-testid="wb-pen">
      <Presentation size={16} strokeWidth={1.7} className="wb-icon" aria-hidden />
      {swatch('thin')}
      {swatch('thick')}
      {pop && (
        <Popover anchor={pop.anchor} onClose={() => setPop(null)} testId="wb-popover">
          <div className="popover-title">{pop.tip === 'thin' ? t('Whiteboard-Stift: dünne Spitze') : t('Whiteboard-Stift: dicke Spitze')}</div>
          <Toggle
            label={t('Feine / dicke Spitze unterscheiden')}
            checked={tc.tipDetect}
            onChange={(v) => setTools((s) => ({ ...s, touch: { ...s.touch, tipDetect: v } }))}
            testId="wb-tip-detect"
          />
          {!tc.tipDetect && <p className="popover-note">{t('Die Farben gelten, sobald die Spitzen-Erkennung an ist (Touch & großes Display → „Spitzen kalibrieren …“ hilft beim Einstellen).')}</p>}
          {pop.tip === 'thick' && tc.thickAction === 'eraser' && <p className="popover-note">{t('Die dicke Spitze ist als Radierer eingestellt – die Farbe wird erst bei „Dicker Strich“ oder „Textmarker“ verwendet.')}</p>}
          <div className="popover-sep" />
          <button className={`btn btn-ghost btn-sm wb-auto${colorOf(pop.tip) ? '' : ' active'}`} onClick={() => (setColor(pop.tip, null), setPop(null))} data-testid="wb-color-auto">
            <span className="wb-dot auto" /> {t('Wie aktueller Stift')}
          </button>
          <div className="color-grid compact">
            {[...new Set(INK_COLORS)].map((c) => (
              <button
                key={c}
                className={`swatch${colorOf(pop.tip)?.toLowerCase() === c.toLowerCase() ? ' selected' : ''}`}
                style={{ background: c }}
                aria-label={c}
                onClick={() => (setColor(pop.tip, c), setPop(null))}
                data-testid={`wb-color-${c.slice(1)}`}
              />
            ))}
          </div>
          <CustomColorRow value={colorOf(pop.tip)} onPick={(c) => (setColor(pop.tip, c), setPop(null))} testId="wb-custom-color" />
        </Popover>
      )}
    </div>
  );
}
