/**
 * Erzeugt THIRD-PARTY-NOTICES.txt: Lizenztexte aller Fremdkomponenten, die im Programm stecken.
 * Die Paketliste kommt aus den Sourcemaps des Vite-Builds (= was wirklich gebündelt ist), dazu pdf.js mit
 * seinen Schriften/WASM-Decodern und Electron. Läuft in `npm run build` nach `vite build`;
 * electron-builder legt die Datei neben die EXE (package.json → build.extraFiles).
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

// Paketordner, auch verschachtelte (node_modules/a/node_modules/b)
const dirs = new Set(['node_modules/pdfjs-dist', 'node_modules/electron']);
for (const map of walk(path.join(root, 'dist')).filter((f) => f.endsWith('.map'))) {
  for (const src of JSON.parse(fs.readFileSync(map, 'utf8')).sources ?? []) {
    const m = /^(?:.*?\/)?(node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+)\//.exec(src.replaceAll('\\', '/'));
    if (m) dirs.add(m[1]);
  }
}
if (!dirs.has('node_modules/react')) throw new Error('Keine Pakete in den Sourcemaps gefunden – zuerst „vite build“ ausführen.');

const line = '='.repeat(78);
const section = (title, text) => `\n${line}\n${title}\n${line}\n${text.replaceAll('\r\n', '\n').trim()}\n`;

const sections = [...dirs].sort().map((dir) => {
  const abs = path.join(root, dir);
  const p = JSON.parse(fs.readFileSync(path.join(abs, 'package.json'), 'utf8'));
  const files = fs.readdirSync(abs).filter((f) => /^(licen[sc]e|copying|notice|copyrightnotice)(\.|$)/i.test(f));
  if (!files.length) throw new Error(`Kein Lizenztext in ${dir}`);
  return section(`${p.name} ${p.version} (${p.license})`, files.map((f) => fs.readFileSync(path.join(abs, f), 'utf8').trim()).join('\n\n'));
});
// In pdf.js enthaltene Schriften, Schrift-Maps und WASM-Decoder
const pdfjs = path.join(root, 'node_modules', 'pdfjs-dist');
for (const sub of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const f of fs.readdirSync(path.join(pdfjs, sub)).filter((x) => /^LICENSE/.test(x)).sort()) {
    sections.push(section(`pdfjs-dist: ${sub}/${f}`, fs.readFileSync(path.join(pdfjs, sub, f), 'utf8')));
  }
}

const head = `${app.productName} – Hinweise zu Fremdkomponenten / Third-party notices

${app.productName} enthält die folgenden Komponenten. Sie stehen unter ihren eigenen Lizenzen.
Die Lizenzen von Chromium und seinen Bestandteilen liegen der App als LICENSES.chromium.html bei.
`;
fs.writeFileSync(path.join(root, 'THIRD-PARTY-NOTICES.txt'), head + sections.join(''));
console.log(`THIRD-PARTY-NOTICES.txt: ${[...dirs].map((d) => d.replace(/^.*node_modules\//, '')).sort().join(', ')}`);
