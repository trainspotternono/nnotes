/**
 * 8 Schnellstifte: ein Klick wählt Werkzeug, Stifttyp, Farbe und Stärke zugleich
 * (z. B. Kugelschreiber schwarz → Marker fett rot). Rechtsklick oder langes Drücken speichert
 * den aktuellen Stift/Textmarker auf diesem Platz.
 */
import { useRef } from 'react';
import { useToast } from '../components/ui';
import { t, tk } from '../i18n';
import { isLight } from '../lib/colors';
import { INK_EXTRA, PALETTE } from '../lib/palette';
import { applyPreset, presetActive, presetFromTools, type PenPreset, type ToolState } from '../ink/tools';
import { fmtWidth } from './ToolPalette';

const LONG_PRESS_MS = 550;

const STYLE_LABEL = { ballpoint: tk('Kugelschreiber'), fountain: tk('Füller'), brush: tk('Pinsel') } as const;

const COLOR_NAMES: Record<string, string> = {
  [PALETTE.slate900]: tk('Schwarz'),
  [PALETTE.slate800]: tk('Dunkelgrau'),
  [PALETTE.slate700]: tk('Dunkelgrau'),
  [PALETTE.slate500]: tk('Grau'),
  [PALETTE.slate300]: tk('Hellgrau'),
  [PALETTE.slate200]: tk('Hellgrau'),
  [PALETTE.slate100]: tk('Hellgrau'),
  [PALETTE.crimson]: tk('Rot'),
  [PALETTE.crimsonDark]: tk('Dunkelrot'),
  [INK_EXTRA.blue]: tk('Blau'),
  [INK_EXTRA.green]: tk('Grün'),
  [INK_EXTRA.amber]: tk('Orange'),
  [INK_EXTRA.violet]: tk('Violett'),
};

function colorName(c: string): string {
  const key = Object.keys(COLOR_NAMES).find((k) => k.toLowerCase() === c.toLowerCase());
  return key ? t(COLOR_NAMES[key]) : c.toUpperCase();
}

export function presetLabel(p: PenPreset): string {
  const kind = p.tool === 'highlighter' ? t('Textmarker') : t(STYLE_LABEL[p.style]);
  return `${kind} · ${colorName(p.color)} · ${fmtWidth(p.width)} pt`;
}

function PresetGlyph({ p }: { p: PenPreset }) {
  if (p.tool === 'highlighter') {
    const h = Math.min(14, Math.max(4, p.width / 2.2));
    return (
      <svg width="30" height="22" viewBox="0 0 30 22" aria-hidden>
        <rect x="3" y={11 - h / 2} width="24" height={h} rx="1.5" fill={p.color} fillOpacity="0.5" />
      </svg>
    );
  }
  const sw = Math.min(7, Math.max(1.3, p.width * (p.style === 'brush' ? 1.1 : 1.4)));
  return (
    <svg width="30" height="22" viewBox="0 0 30 22" aria-hidden>
      <path d="M4 15 C 9 5, 13 5, 15 11 S 22 18, 26 7" fill="none" stroke={p.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PenPresets({ tools, setTools }: { tools: ToolState; setTools: (fn: (t: ToolState) => ToolState) => void }) {
  const toast = useToast();
  const press = useRef<{ timer: number; fired: boolean } | null>(null);

  const save = (i: number) => {
    const p = presetFromTools(tools);
    if (!p) {
      toast(t('Erst Stift oder Textmarker wählen, dann hier speichern'));
      return;
    }
    const before = tools.presets[i];
    setTools((s) => ({ ...s, presets: s.presets.map((x, j) => (j === i ? p : x)) }));
    toast(t('Schnellstift {n} gespeichert: {pen}', { n: i + 1, pen: presetLabel(p) }), {
      label: t('Rückgängig'),
      run: () => setTools((s) => ({ ...s, presets: s.presets.map((x, j) => (j === i ? before : x)) })),
    });
  };

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
  };

  return (
    <div className="pen-presets" role="group" aria-label={t('Schnellstifte')} data-testid="pen-presets">
      {tools.presets.map((p, i) => {
        const active = presetActive(tools, p);
        return (
          <button
            key={i}
            className={`pen-preset${active ? ' active' : ''}`}
            title={`${t('Schnellstift {n}', { n: i + 1 })}: ${presetLabel(p)}\n${t('Rechtsklick oder lange drücken: aktuellen Stift hier speichern')}`}
            aria-pressed={active}
            data-testid={`pen-preset-${i}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              cancelPress();
              const state = { fired: false, timer: 0 };
              state.timer = window.setTimeout(() => {
                state.fired = true;
                save(i);
              }, LONG_PRESS_MS);
              press.current = state;
            }}
            onPointerUp={cancelPress}
            onPointerLeave={cancelPress}
            onPointerCancel={cancelPress}
            onClick={() => {
              if (press.current?.fired) {
                press.current = null;
                return;
              }
              setTools((s) => applyPreset(s, p));
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              cancelPress();
              save(i);
            }}
          >
            {/* Papierfläche hinter dem Strich: dunkle Farben auch in der dunklen Oberfläche lesbar, sehr helle auf dunklem Grund */}
            <span className={`pen-preset-paper${isLight(p.color) ? ' dark' : ''}`}>
              <PresetGlyph p={p} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
