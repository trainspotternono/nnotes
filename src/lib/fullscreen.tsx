/**
 * Vollbild: Zustand für die ganze App (F11, Knopf in Titelleiste und Bibliothek). Im Vollbild gibt es
 * keine Fensterknöpfe oben rechts → die Titelleiste braucht dort keinen Platz mehr (data-fullscreen).
 */
import { useCallback, useEffect, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { t } from '../i18n';
import { api } from './api';

let current = false;
const listeners = new Set<(on: boolean) => void>();

function publish(on: boolean) {
  current = on;
  document.documentElement.dataset.fullscreen = on ? '1' : '0';
  listeners.forEach((l) => l(on));
}

/** Einmal beim App-Start: Zustand holen, Änderungen vom Fenster übernehmen, F11 umschaltet. */
export function initFullScreen(): () => void {
  void api.isFullScreen().then(publish);
  const off = api.onFullScreenChanged(publish);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'F11') {
      e.preventDefault();
      void toggleFullScreen();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => {
    off();
    window.removeEventListener('keydown', onKey);
  };
}

export async function toggleFullScreen(on?: boolean): Promise<void> {
  publish(await api.setFullScreen(on ?? !current));
}

export function useFullScreen(): [boolean, () => void] {
  const [on, setOn] = useState(current);
  useEffect(() => {
    listeners.add(setOn);
    setOn(current);
    return () => {
      listeners.delete(setOn);
    };
  }, []);
  return [on, useCallback(() => void toggleFullScreen(), [])];
}

/** Knopf „Vollbild“ / „Vollbild beenden“ (F11). */
export function FullScreenButton({ className = 'icon-btn' }: { className?: string }) {
  const [on, toggle] = useFullScreen();
  return (
    <button className={`${className}${on ? ' active' : ''}`} onClick={toggle} aria-pressed={on} title={on ? t('Vollbild beenden (F11)') : t('Vollbild (F11)')} data-testid="fullscreen-toggle">
      {on ? <Minimize2 size={17} strokeWidth={1.8} /> : <Maximize2 size={17} strokeWidth={1.8} />}
    </button>
  );
}
