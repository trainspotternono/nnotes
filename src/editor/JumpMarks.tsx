/** Sprungmarken auf der Seite (im Scrollbereich, bewegen sich mit dem Papier) und der Dialog zum Anlegen/Bearbeiten. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, MapPin, Pencil, Search, Trash2 } from 'lucide-react';
import type { JumpMark, JumpTarget, Page } from '../../shared/types';
import { CustomColorSwatch } from '../components/CustomColor';
import { Modal, Toggle } from '../components/ui';
import { t } from '../i18n';
import { MARK_COLORS, MARK_FONT, MARK_NAME_MAX, simpleChain } from '../lib/marks';
import { inkOn } from '../lib/palette';
import type { Layout } from './layout';
import { contactSizeOf, isPalmSize, penNear } from './palmGuard';

const DRAG_PX = 6;

export const MarkLayer = memo(function MarkLayer({
  pages,
  layout,
  zoom,
  offsetX,
  offsetY,
  editing,
  flash,
  names,
  palmThreshold,
  onActivate,
  onEdit,
  onMove,
}: {
  pages: Page[];
  layout: Layout;
  zoom: number;
  offsetX: number;
  offsetY: number;
  /** Sprungmarken-Werkzeug aktiv: Antippen bearbeitet, Ziehen verschiebt */
  editing: boolean;
  /** gerade angesprungene Marke (kurz hervorgehoben) */
  flash: string | null;
  /** aktuelle Namen der Marken (Ziel kann inzwischen umbenannt sein) */
  names: Map<string, MarkOption>;
  palmThreshold: number;
  onActivate: (m: JumpMark) => void;
  onEdit: (m: JumpMark) => void;
  onMove: (id: string, x: number, y: number) => void;
}) {
  const press = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);

  // Handballen beim Schreiben darf keinen Sprung auslösen
  const penSeenAt = useRef(-1e9);
  useEffect(() => {
    const seen = (e: PointerEvent) => {
      if (e.pointerType === 'pen') penSeenAt.current = performance.now();
    };
    window.addEventListener('pointermove', seen, { passive: true, capture: true });
    window.addEventListener('pointerdown', seen, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointermove', seen, { capture: true });
      window.removeEventListener('pointerdown', seen, { capture: true });
    };
  }, []);

  return (
    <>
      {pages.flatMap((page, pi) => {
        const rect = layout.pages[pi];
        if (!rect || !page.marks) return [];
        return page.marks.map((m) => {
          const d = drag?.id === m.id ? drag : null;
          const tg = m.target && (names.get(m.target.markId) ?? m.target);
          const tip = m.seq
            ? t('Einfache Sprungmarke {n} – antippen springt zur nächsten Nummer dieser Farbe', { n: m.seq })
            : tg ? t('{name} → {target} ({notebook})', { name: m.name, target: tg.name, notebook: tg.notebook }) : t('{name} (noch ohne Ziel)', { name: m.name });
          return (
            <button
              key={m.id}
              className={`jump-mark${m.seq ? ' simple' : m.target ? '' : ' unlinked'}${editing ? ' editing' : ''}${flash === m.id ? ' flash' : ''}${!m.seq && m.x > rect.w * 0.7 ? ' flip' : ''}`}
              style={{
                left: offsetX + (rect.x + m.x) * zoom + (d?.dx ?? 0),
                top: offsetY + (rect.y + m.y) * zoom + (d?.dy ?? 0),
                fontSize: Math.min(26, Math.max(9, MARK_FONT * zoom)),
                background: m.color,
                color: inkOn(m.color),
              }}
              title={tip}
              data-testid="jump-mark"
              data-mark-name={m.name}
              data-mark-seq={m.seq}
              onPointerDown={(e) => {
                suppressClick.current = e.pointerType === 'touch' && (penNear(performance.now(), penSeenAt.current) || isPalmSize(contactSizeOf(e), palmThreshold));
                if (e.button !== 0 || suppressClick.current) return;
                press.current = { id: m.id, x: e.clientX, y: e.clientY, moved: false };
                if (editing) e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const p = press.current;
                if (!p || p.id !== m.id) return;
                const dx = e.clientX - p.x;
                const dy = e.clientY - p.y;
                if (!p.moved && Math.hypot(dx, dy) < DRAG_PX) return;
                p.moved = true;
                if (editing) setDrag({ id: m.id, dx, dy });
              }}
              onPointerUp={(e) => {
                const p = press.current;
                press.current = null;
                setDrag(null);
                if (!p?.moved) return;
                suppressClick.current = true;
                if (!editing) return;
                const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
                onMove(m.id, clamp(m.x + (e.clientX - p.x) / zoom, rect.w), clamp(m.y + (e.clientY - p.y) / zoom, rect.h));
              }}
              onPointerCancel={() => {
                press.current = null;
                setDrag(null);
              }}
              onClick={(e) => {
                e.currentTarget.blur(); // Leertaste gehört dem Verschieben der Ansicht
                const skip = suppressClick.current;
                suppressClick.current = false;
                if (skip) return;
                if (editing || (!m.target && !m.seq)) onEdit(m);
                else onActivate(m);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onEdit(m);
              }}
            >
              {m.seq ? null : m.target ? <ArrowUpRight size="1.2em" strokeWidth={2.4} /> : <MapPin size="1.2em" strokeWidth={2.2} />}
              <span>{m.seq ?? m.name}</span>
            </button>
          );
        });
      })}
    </>
  );
});

// ------------------------------------------------------------ Dialog

/** Wählbares Ziel: eine Marke in diesem oder einem anderen Dokument */
export interface MarkOption extends JumpTarget {
  color: string;
  page: number;
  here: boolean;
  /** wohin diese Marke selbst springt */
  target?: JumpTarget;
  /** einfache Sprungmarke: Nummer innerhalb der Farbe */
  seq?: number;
}

export type EditableMark = Pick<JumpMark, 'id' | 'name' | 'color' | 'target' | 'seq'>;

const optionKey = (o: { notebookId: string; markId: string }) => `${o.notebookId}/${o.markId}`;

/** Suche über Marken- und Dokumentnamen, gruppiert nach Dokument */
function groupOptions(options: MarkOption[], query: string): MarkOption[][] {
  const q = query.trim().toLowerCase();
  const out = new Map<string, MarkOption[]>();
  for (const o of options) {
    if (q && !`${o.name} ${o.notebook}`.toLowerCase().includes(q)) continue;
    out.set(o.notebookId, [...(out.get(o.notebookId) ?? []), o]);
  }
  return [...out.values()];
}

/** Übersicht aller Sprungmarken der Bibliothek: anspringen, bearbeiten, löschen – auch in nicht geöffneten Dokumenten. */
export function MarkManager({
  options,
  names,
  onGo,
  onEdit,
  onDelete,
  onClose,
}: {
  options: MarkOption[];
  names: Map<string, MarkOption>;
  onGo: (o: MarkOption) => void;
  onEdit: (o: MarkOption) => void;
  onDelete: (o: MarkOption) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const groups = groupOptions(options, query);
  return (
    <Modal title={t('Alle Sprungmarken')} onClose={onClose} width={580} testId="mark-manager">
      {options.length === 0 ? (
        <p className="modal-text">{t('Noch keine Sprungmarken. Wähle das Werkzeug „Sprungmarke“ (J) und tippe auf eine Stelle der Seite.')}</p>
      ) : (
        <span className="mark-search">
          <Search size={14} />
          <input className="input" value={query} placeholder={t('Marke oder Dokument suchen')} onChange={(e) => setQuery(e.target.value)} data-testid="mark-manager-search" />
        </span>
      )}
      <div className="mark-list tall">
        {groups.map((g) => (
          <div key={g[0].notebookId}>
            <div className="mark-group">{g[0].here ? t('{name} (dieses Dokument)', { name: g[0].notebook }) : g[0].notebook}</div>
            {g.map((o) => {
              const known = o.target && names.get(o.target.markId);
              const tg = known ?? o.target;
              return (
                <div key={optionKey(o)} className="mark-row" data-testid="mark-row" data-mark-name={o.name}>
                  <button className="mark-option" onClick={() => onGo(o)} title={t('Zu dieser Marke gehen')} data-testid="mark-row-go">
                    <span className="mark-dot" style={{ background: o.color }} />
                    <span className="mark-row-text">
                      <span>{o.seq ? t('Einfache Sprungmarke {n}', { n: o.seq }) : o.name}</span>
                      <small className={o.target && !known ? 'missing' : ''}>
                        {o.seq ? t('springt zur nächsten Nummer dieser Farbe') : null}
                        {o.seq ? null : !tg ? t('ohne Ziel') : known ? `→ ${tg.name} (${tg.notebook})` : t('→ {name} („{notebook}“ nicht gefunden)', { name: tg.name, notebook: tg.notebook })}
                      </small>
                    </span>
                    <small>{t('Seite {n}', { n: o.page + 1 })}</small>
                  </button>
                  <button className="icon-btn" onClick={() => onEdit(o)} title={t('Sprungmarke bearbeiten')} data-testid="mark-row-edit">
                    <Pencil size={15} />
                  </button>
                  <button className="icon-btn" onClick={() => onDelete(o)} title={t('Sprungmarke löschen')} data-testid="mark-row-delete">
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function MarkDialog({
  mark,
  defaultName,
  defaultColor,
  options,
  onSave,
  onDelete,
  onJump,
  onClose,
}: {
  /** null = neue Marke */
  mark: EditableMark | null;
  defaultName: string;
  defaultColor: string;
  options: MarkOption[];
  onSave: (v: { name: string; color: string; target: JumpTarget | null; back: boolean }) => void;
  onDelete?: () => void;
  onJump?: () => void;
  onClose: () => void;
}) {
  const simple = !!mark?.seq;
  const [name, setName] = useState(mark?.name ?? defaultName);
  const [color, setColor] = useState(mark?.color ?? defaultColor);
  const [target, setTarget] = useState<JumpTarget | null>(mark?.target ?? null);
  const [back, setBack] = useState(true);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // Gemerktes Ziel in der Liste wiederfinden (Dokument-ID kann sich durch Import geändert haben)
  const selected = target && (options.find((o) => optionKey(o) === optionKey(target)) ?? options.find((o) => o.markId === target.markId));
  const groups = useMemo(() => groupOptions(options, query), [options, query]);

  const ok = simple || name.trim().length > 0;
  const save = () => {
    if (!ok) return;
    const tg = selected ? { markId: selected.markId, notebookId: selected.notebookId, name: selected.name, notebook: selected.notebook } : target;
    onSave({ name: name.trim(), color, target: tg, back: back && !!selected });
    onClose();
  };

  return (
    <Modal
      title={simple ? t('Einfache Sprungmarke {n}', { n: mark!.seq! }) : mark ? t('Sprungmarke bearbeiten') : t('Neue Sprungmarke')}
      onClose={onClose}
      width={480}
      testId="mark-dialog"
      footer={
        <>
          {onDelete && (
            <button
              className="btn mark-delete"
              onClick={() => {
                onDelete();
                onClose();
              }}
              data-testid="mark-delete"
            >
              <Trash2 size={15} /> {t('Löschen')}
            </button>
          )}
          {onJump && (
            <button
              className="btn"
              onClick={() => {
                onClose();
                onJump();
              }}
              data-testid="mark-jump"
            >
              <ArrowUpRight size={15} /> {t('Springen')}
            </button>
          )}
          <button className="btn" onClick={onClose} data-testid="dialog-cancel">
            {t('Abbrechen')}
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!ok} data-testid="mark-save">
            {t('Speichern')}
          </button>
        </>
      }
    >
      {simple ? (
        <>
          <div className="field">
            <span className="field-label">{t('Farbe')}</span>
            <MarkColors value={color} onPick={setColor} testPrefix="mark-dialog-color" />
            <span className="field-hint">{t('Andere Farbe = die Marke bekommt dort die nächste freie Nummer.')}</span>
          </div>
        </>
      ) : (
      <>
      <label className="field">
        <span className="field-label">{t('Name')}</span>
        <input ref={input} className="input" value={name} maxLength={MARK_NAME_MAX} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} data-testid="mark-name" />
      </label>
      <div className="field">
        <span className="field-label">{t('Farbe')}</span>
        <MarkColors value={color} onPick={setColor} testPrefix="mark-dialog-color" />
      </div>
      <div className="field">
        <span className="field-label">{t('Springt zu')}</span>
        {options.length > 6 && (
          <span className="mark-search">
            <Search size={14} />
            <input className="input" value={query} placeholder={t('Marke oder Dokument suchen')} onChange={(e) => setQuery(e.target.value)} data-testid="mark-search" />
          </span>
        )}
        <div className="mark-list" role="radiogroup" aria-label={t('Springt zu')}>
          <button role="radio" aria-checked={!target} className={`mark-option${target ? '' : ' active'}`} onClick={() => setTarget(null)} data-testid="mark-target-none">
            <span className="mark-dot none" />
            <span>{t('Kein Ziel (nur Sprungziel für andere Marken)')}</span>
          </button>
          {target && !selected && (
            <button role="radio" aria-checked className="mark-option active">
              <span className="mark-dot none" />
              <span>{target.name}</span>
              <small>{t('„{notebook}“ ist noch nicht in der Bibliothek', { notebook: target.notebook })}</small>
            </button>
          )}
          {groups.map((g) => (
            <div key={g[0].notebookId}>
              <div className="mark-group">{g[0].here ? t('Dieses Dokument') : g[0].notebook}</div>
              {g.map((o) => {
                const on = !!selected && optionKey(selected) === optionKey(o);
                return (
                  <button key={optionKey(o)} role="radio" aria-checked={on} className={`mark-option${on ? ' active' : ''}`} onClick={() => setTarget(o)} data-testid="mark-option" data-mark-name={o.name}>
                    <span className="mark-dot" style={{ background: o.color }} />
                    <span>{o.name}</span>
                    <small>{t('Seite {n}', { n: o.page + 1 })}</small>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {options.length === 0 && <span className="field-hint">{t('Noch keine andere Marke vorhanden: Speichere diese und setze die zweite an der gewünschten Stelle – auch in einem anderen Dokument.')}</span>}
      </div>
      {selected && <Toggle label={t('Zielmarke springt hierher zurück (falls sie noch kein Ziel hat)')} checked={back} onChange={setBack} testId="mark-back" />}
      </>
      )}
    </Modal>
  );
}

/** Sechs Vorschlagsfarben + eigene Farbe (Werkzeugleiste und Dialog) */
export function MarkColors({ value, onPick, testPrefix }: { value: string; onPick: (c: string) => void; testPrefix: string }) {
  return (
    <div className="toolbar-group mark-colors" aria-label={t('Farbe')}>
      {MARK_COLORS.map((c) => (
        <button key={c} className={`color-slot${value.toLowerCase() === c.toLowerCase() ? ' active' : ''}`} style={{ ['--slot' as string]: c }} title={t('Farbe wählen')} onClick={() => onPick(c)} data-testid={`${testPrefix}-${c.slice(1)}`}>
          <span />
        </button>
      ))}
      <CustomColorSwatch value={value} active={!MARK_COLORS.some((c) => c.toLowerCase() === value.toLowerCase())} onPick={onPick} testId={`${testPrefix}-custom`} />
    </div>
  );
}

/** Einfache Sprungmarken der gewählten Farbe: welche Nummer liegt in welchem Dokument (Werkzeugleiste). */
export function SimpleMarkOverview({ options, color, onGo }: { options: MarkOption[]; color: string; onGo: (o: MarkOption) => void }) {
  const chain = simpleChain(options, color);
  const docs = new Map<string, MarkOption[]>();
  for (const o of chain) docs.set(o.notebookId, [...(docs.get(o.notebookId) ?? []), o]);
  return (
    <div className="simple-overview" data-testid="simple-overview">
      <div className="popover-title">
        <span className="mark-dot" style={{ background: color }} /> {t('Einfache Sprungmarken dieser Farbe')}
      </div>
      {chain.length === 0 ? (
        <p className="popover-note">{t('Noch keine Marke in dieser Farbe. Tippe auf die Seite – die erste bekommt die Nummer 1.')}</p>
      ) : (
        [...docs.values()].map((g) => (
          <div key={g[0].notebookId} className="simple-doc" data-testid="simple-doc" data-notebook={g[0].notebook}>
            <div className="mark-group">{g[0].here ? t('{name} (dieses Dokument)', { name: g[0].notebook }) : g[0].notebook}</div>
            <div className="simple-nums">
              {g.map((o) => (
                <button key={o.markId} className="simple-num" style={{ background: o.color, color: inkOn(o.color) }} title={t('Nummer {n} · Seite {p}', { n: o.seq!, p: o.page + 1 })} onClick={() => onGo(o)} data-testid="simple-num">
                  {o.seq}
                </button>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
