import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OpenedFile } from '../shared/types';
import { useToast } from './components/ui';
import { importNoahpalle } from './export/importDocument';
import { t } from './i18n';
import { api } from './lib/api';
import { patchNotebook, getNotebook } from './lib/library';
import { closeTab, loadTabs, openTab, storeTabs, validTabs } from './lib/tabs';
import { LibraryView, type LibraryLocation } from './library/LibraryView';
import { EditorView, type JumpRequest } from './editor/EditorView';
import { useLibrary } from './state/library';
import { useSync } from './state/sync';
import { initFullScreen } from './lib/fullscreen';
import { hasManual, manualSeeded, markManualSeeded, seedManual } from './lib/manual';

export type ThemeSetting = 'system' | 'light' | 'dark';

type Route = { view: 'library' } | { view: 'editor'; notebookId: string; jump?: JumpRequest };

function useTheme(): [ThemeSetting, (t: ThemeSetting) => void] {
  const [setting, setSetting] = useState<ThemeSetting>(() => (localStorage.getItem('pw.theme') as ThemeSetting) || 'system');
  useEffect(() => {
    let alive = true;
    api.setTheme(setting).then((effective) => {
      if (alive) document.documentElement.dataset.theme = effective;
    });
    try {
      localStorage.setItem('pw.theme', setting);
    } catch {
      /* optional */
    }
    const off = api.onSystemThemeChanged((t) => {
      if (setting === 'system') document.documentElement.dataset.theme = t;
    });
    return () => {
      alive = false;
      off();
    };
  }, [setting]);
  return [setting, setSetting];
}

/** `lang` nur, damit ein Sprachwechsel neu rendert. */
export function App(_props: { lang?: string }) {
  const { ready, lib, update } = useLibrary();
  const [theme, setTheme] = useTheme();
  const [route, setRoute] = useState<Route>({ view: 'library' });
  const [location, setLocation] = useState<LibraryLocation>({ section: 'documents', folderId: null });

  const sync = useSync();
  useEffect(() => initFullScreen(), []);

  // Bedienungsanleitung beim ersten Start in die Bibliothek legen (bleibt, bis man sie selbst löscht).
  // „Angelegt“ gilt erst, wenn sie wirklich in der Bibliothek steht; sonst bis zu 3 Versuche pro Programmstart.
  const manualTry = useRef({ busy: false, tries: 0 });
  useEffect(() => {
    if (!ready) return;
    if (hasManual(lib)) {
      markManualSeeded();
      return;
    }
    const testMode = api.automatedTest && localStorage.getItem('pw.manualTest') !== 'on';
    const m = manualTry.current;
    if (testMode || manualSeeded() || m.busy || m.tries >= 3) return;
    m.busy = true;
    m.tries++;
    seedManual(lib, api.saveNotebook, update)
      .catch((e: Error) => console.error('Bedienungsanleitung:', e?.message ?? e))
      .finally(() => {
        m.busy = false;
      });
  }, [ready, lib, update]);

  const autoSync = !!sync.config?.configured && !!sync.config.autoSync;
  const [opening, setOpening] = useState(false);

  // Geöffnete Dokumente (Tabs oben in der Leiste); bleiben beim Zurück zur Bibliothek offen
  const [rawTabs, setTabs] = useState<string[]>(loadTabs);
  const tabs = useMemo(() => (ready ? validTabs(rawTabs, lib) : rawTabs), [ready, rawTabs, lib]);
  useEffect(() => {
    if (ready) storeTabs(tabs);
  }, [ready, tabs]);

  const jumpNonce = useRef(0);
  /** Direkt anzeigen (ohne Sync), z. B. beim Wechsel zwischen Tabs */
  const showNotebook = useCallback(
    (id: string, markId?: string) => {
      update((l) => patchNotebook(l, id, { openedAt: Date.now() }));
      setTabs((ts) => openTab(validTabs(ts, lib), id));
      // Sprungmarke: nach dem Laden dorthin (nonce: derselbe Sprung funktioniert auch mehrmals)
      setRoute({ view: 'editor', notebookId: id, ...(markId ? { jump: { markId, nonce: ++jumpNonce.current } } : {}) });
    },
    [update, lib],
  );
  // „Zurück“ in einer Meldung kann länger leben als dieser Render
  const showRef = useRef(showNotebook);
  showRef.current = showNotebook;
  const jumpToMark = useCallback((id: string, markId: string) => showRef.current(id, markId), []);

  const openNotebook = useCallback(
    async (id: string) => {
      // Auto-Sync beim Öffnen: aktuellen Stand holen, bevor der Editor lädt
      if (autoSync) {
        setOpening(true);
        await sync.run('open');
        setOpening(false);
      }
      showNotebook(id);
    },
    [showNotebook, autoSync, sync],
  );

  const closeNotebook = useCallback(() => {
    setRoute({ view: 'library' });
    // Auto-Sync beim Schließen (der Editor hat vorher gespeichert)
    if (autoSync) void sync.run('close');
  }, [autoSync, sync]);

  const closeDocTab = useCallback(
    (id: string) => {
      const { tabs: rest, next } = closeTab(tabs, id);
      setTabs(rest);
      if (route.view !== 'editor' || route.notebookId !== id) return;
      if (next) showNotebook(next);
      else closeNotebook();
    },
    [tabs, route, showNotebook, closeNotebook],
  );

  // .nnotes per Doppelklick / „Öffnen mit“ / zweite Instanz: als Notizbuch übernehmen und öffnen
  const toast = useToast();
  const openDoc = useRef<(f: OpenedFile) => void>(() => undefined);
  openDoc.current = (f: OpenedFile) => {
    importNoahpalle(f, update, route.view === 'library' && location.section === 'documents' ? location.folderId : null)
      .then((id) => {
        toast(t('„{name}“ geöffnet', { name: f.name }));
        setTabs((ts) => openTab(ts, id));
        setRoute({ view: 'editor', notebookId: id });
      })
      .catch((e: Error) => toast(t('„{name}“ konnte nicht geöffnet werden: {error}', { name: f.name, error: e.message })));
  };
  useEffect(() => {
    if (!ready) return;
    const off = api.onOpenDocument((f) => openDoc.current(f));
    void api.takePendingDocuments().then((files) => files.forEach((f) => openDoc.current(f)));
    return off;
  }, [ready]);

  if (!ready) return <div className="boot" />;

  if (route.view === 'editor') {
    const meta = getNotebook(lib, route.notebookId);
    if (meta) {
      return <EditorView key={meta.id} meta={meta} jump={route.jump} onJump={jumpToMark} onBack={closeNotebook} tabs={{ ids: tabs, onSwitch: (id) => showNotebook(id), onClose: closeDocTab }} />;
    }
  }

  if (opening) {
    return (
      <div className="boot boot-sync">
        <span>{t('Synchronisiere …')}</span>
      </div>
    );
  }

  return (
    <LibraryView
      location={location}
      onLocation={setLocation}
      onOpenNotebook={openNotebook}
      theme={theme}
      onTheme={setTheme}
      tabs={tabs.length > 0 ? { tabs, active: null, onSelect: (id) => void openNotebook(id), onClose: closeDocTab } : undefined}
    />
  );
}
