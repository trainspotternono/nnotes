/**
 * nNotes läuft parallel zu RailPaper: eigene App-ID, eigener Produktname, eigene Dateinamen,
 * eigener Datenordner, eigene ProgID, eigenes Dokumentformat .nnotes – .noahpalle bleibt lesbar.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOAHPALLE_EXT, NOAHPALLE_MIME } from '../export/noahpalle';
import { BRAND, READABLE_EXTS } from '../../shared/brand';
import { userDataDir } from '../../electron/userData';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('nNotes-Identität (keine Konflikte mit RailPaper)', () => {
  const pkg = JSON.parse(read('package.json'));

  it('Paket- und Build-Konfiguration', () => {
    expect(pkg.name).toBe('nnotes');
    expect(pkg.productName).toBe('nNotes');
    // bewusst die alte ID: so ersetzt der nNotes-Installer eine vorhandene pNotes-Installation
    expect(pkg.build.appId).toBe('local.pnotes.app');
    expect(pkg.build.productName).toBe('nNotes');
    expect(pkg.build.nsis.shortcutName).toBe('nNotes');
    expect(pkg.build.nsis.artifactName).toMatch(/^nNotes-/);
    expect(pkg.build.portable.artifactName).toMatch(/^nNotes-/);
    expect(pkg.build.fileAssociations[0].name).toBe('nNotes.Dokument');
    expect(fs.existsSync(path.join(root, pkg.build.win.icon))).toBe(true);
  });

  it('eigenes Format .nnotes (Installer-Zuordnung), .noahpalle von RailPaper bleibt lesbar', () => {
    expect(NOAHPALLE_EXT).toBe('nnotes');
    expect(pkg.build.fileAssociations[0].ext).toBe('nnotes');
    expect(pkg.build.fileAssociations[0].mimeType).toBe(NOAHPALLE_MIME);
    expect(pkg.build.fileAssociations[1]).toMatchObject({ ext: 'pnotes', name: 'nNotes.Dokument' });
    expect(NOAHPALLE_MIME).toBe('application/vnd.nnotes.document+zip');
    expect(READABLE_EXTS).toEqual(['nnotes', 'pnotes', 'noahpalle']);
  });

  it('eigener Datenordner %APPDATA%\\nNotes, nie der von RailPaper/Papierwerk', () => {
    const main = read('electron/main.ts');
    expect(main).toContain("app.setPath('userData', userDataDir(app.getPath('appData')))");
    expect(main).not.toMatch(/'Papierwerk'|'RailPaper'/);
    expect(read('electron/files.ts')).toContain('PROG_ID = BRAND.progId');
    expect(BRAND.progId).toBe('nNotes.Dokument');
    expect(BRAND.syncFolder).toBe('nNotes-Sync');
  });

  it('vorhandene pNotes-Daten werden weiterbenutzt, sonst %APPDATA%\\nNotes', () => {
    const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'nnotes-userdata-'));
    try {
      expect(userDataDir(appData)).toBe(path.join(appData, 'nNotes'));
      fs.mkdirSync(path.join(appData, 'pNotes', 'library'), { recursive: true });
      expect(userDataDir(appData)).toBe(path.join(appData, 'pNotes'));
      fs.mkdirSync(path.join(appData, 'nNotes', 'library'), { recursive: true });
      expect(userDataDir(appData)).toBe(path.join(appData, 'nNotes'));
    } finally {
      fs.rmSync(appData, { recursive: true, force: true });
    }
  });

  it('kein „RailPaper“ mehr in Oberfläche, Fenstertitel und Übersetzungen', () => {
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const files = [...walk(path.join(root, 'src')), ...walk(path.join(root, 'electron')), path.join(root, 'index.html')].filter(
      (f) => /\.(tsx?|css|html)$/.test(f) && !f.endsWith('identity.test.ts'),
    );
    const hits = files.filter((f) => fs.readFileSync(f, 'utf8').includes('RailPaper')).map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
    expect(read('index.html')).toContain('<title>nNotes</title>');
  });
});
