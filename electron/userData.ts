import fs from 'node:fs';
import path from 'node:path';

/** Datenordner: %APPDATA%\nNotes; vorhandene Bibliothek aus der Zeit als „pNotes“ wird an Ort und Stelle weiterbenutzt. */
export function userDataDir(appData: string): string {
  const current = path.join(appData, 'nNotes');
  const legacy = path.join(appData, 'pNotes');
  const hasLibrary = (dir: string) => fs.existsSync(path.join(dir, 'library'));
  return !hasLibrary(current) && hasLibrary(legacy) ? legacy : current;
}
