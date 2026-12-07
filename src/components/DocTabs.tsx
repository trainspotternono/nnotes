/**
 * Leiste der geöffneten Dokumente (oben in der Titelleiste). Klick wechselt, × oder
 * Mittelklick schließt. Ein Klick auf den aktiven Tab ruft `onActiveClick` auf (z. B. Umbenennen).
 */
import { FileText, X } from 'lucide-react';
import { t } from '../i18n';
import { useLibrary } from '../state/library';

export interface DocTabsProps {
  tabs: string[];
  active: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onActiveClick?: () => void;
}

export function DocTabs({ tabs, active, onSelect, onClose, onActiveClick }: DocTabsProps) {
  const { lib } = useLibrary();
  return (
    <div className="doc-tabs no-drag" role="tablist" aria-label={t('Geöffnete Dokumente')} data-testid="doc-tabs">
      {tabs.map((id) => {
        const title = lib.notebooks.find((n) => n.id === id)?.title ?? '';
        const isActive = id === active;
        return (
          <div
            key={id}
            role="tab"
            tabIndex={0}
            aria-selected={isActive}
            className={`doc-tab${isActive ? ' active' : ''}`}
            title={isActive && onActiveClick ? `${title} – ${t('Umbenennen')}` : title}
            data-testid="doc-tab"
            data-id={id}
            onClick={() => (isActive ? onActiveClick?.() : onSelect(id))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (isActive) onActiveClick?.();
                else onSelect(id);
              }
            }}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onClose(id);
              }
            }}
          >
            <FileText size={14} strokeWidth={1.8} className="doc-tab-icon" />
            <span className="doc-tab-title">{title}</span>
            <button
              className="doc-tab-close"
              onClick={(e) => {
                e.stopPropagation();
                onClose(id);
              }}
              title={t('Tab schließen')}
              aria-label={t('Tab schließen')}
              data-testid="doc-tab-close"
            >
              <X size={13} strokeWidth={2} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
