/**
 * Automatischer Smoke-Test: startet die echte App (gebaute Dateien) mit einem
 * temporären Datenordner, klickt Szenarien durch, prüft Ergebnisse und speichert
 * Screenshots unter ./smoke-output. Aufruf: `npm run smoke` (alle) oder
 * `electron . --smoke=library|editor|draw`.
 */
import { shell, type BrowserWindow, type WebContents } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BRAND } from '../shared/brand';
import { openDocumentPath } from './files';
import { setLoginPageOpener } from './sync';
import { startMockServer } from './sync/mock-server';
import { makeLangplanPdf, makeTestPdf } from './testPdf';

interface Ctx {
  win: BrowserWindow;
  wc: WebContents;
  dataDir: string;
  outDir: string;
  steps: string[];
}

type Scenario = (c: Ctx) => Promise<void>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const js = <T = unknown>(c: Ctx, code: string): Promise<T> => c.wc.executeJavaScript(code, true);

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion fehlgeschlagen: ${msg}`);
}

async function waitFor(c: Ctx, selector: string, timeout = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await js<boolean>(c, `!!document.querySelector(${JSON.stringify(selector)})`)) return;
    await sleep(50);
  }
  throw new Error(`Timeout: ${selector} erscheint nicht`);
}

async function waitUntil(c: Ctx, expr: string, what: string, timeout = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await js<boolean>(c, `!!(${expr})`)) return;
    await sleep(50);
  }
  throw new Error(`Timeout: ${what}`);
}

async function click(c: Ctx, selector: string): Promise<void> {
  await waitFor(c, selector);
  await js(c, `document.querySelector(${JSON.stringify(selector)}).click()`);
  await sleep(60);
}

async function contextMenu(c: Ctx, selector: string): Promise<void> {
  await waitFor(c, selector);
  await js(
    c,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)});
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + 20 })); })()`,
  );
  await sleep(60);
}

async function setInput(c: Ctx, selector: string, value: string): Promise<void> {
  await waitFor(c, selector);
  await js(
    c,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)});
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  );
  await sleep(60);
}

const count = (c: Ctx, selector: string) =>
  js<number>(c, `document.querySelectorAll(${JSON.stringify(selector)}).length`);

async function screenshot(c: Ctx, name: string): Promise<void> {
  await sleep(250);
  const img = await c.wc.capturePage();
  const file = path.join(c.outDir, `${name}.png`);
  fs.writeFileSync(file, img.toPNG());
  c.steps.push(`Screenshot: ${file}`);
}

async function reload(c: Ctx): Promise<void> {
  const done = new Promise<void>((r) => c.wc.once('did-finish-load', () => r()));
  c.wc.reload();
  await done;
}

function readJsonFile<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Legt über den echten Dialog ein Notizbuch an (Editor wird danach ggf. verlassen). */
async function createNotebook(c: Ctx, title: string, template: string, leaveEditor = true) {
  await click(c, '[data-testid=new-menu]');
  await click(c, '[data-testid=ctx-new-notebook]');
  await waitFor(c, '[data-testid=new-notebook-dialog]');
  await setInput(c, '[data-testid=notebook-title]', title);
  await click(c, `[data-template=${template}]`);
  await click(c, '[data-testid=create-notebook]');
  await sleep(300);
  if (leaveEditor && (await count(c, '[data-testid=editor]')) > 0) {
    await click(c, '[data-testid=editor-back]');
    await waitFor(c, '[data-testid=library]');
  }
}

// ---------------------------------------------------------------- Szenarien

const library: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  c.steps.push('Bibliothek geladen');

  await click(c, '[data-testid=new-menu]');
  await click(c, '[data-testid=ctx-new-folder]');
  await setInput(c, '[data-testid=prompt-input]', 'Uni');
  await click(c, '[data-testid=prompt-confirm]');
  assert((await count(c, '[data-testid=item-folder]')) === 1, 'Ordner „Uni“ angelegt');
  c.steps.push('Ordner angelegt');

  await createNotebook(c, 'Mathe', 'squared');
  assert((await count(c, '[data-testid=item-notebook]')) === 1, 'Notizbuch „Mathe“ angelegt');
  c.steps.push('Notizbuch im Stammordner angelegt');

  await click(c, '[data-testid=item-folder] [data-testid=item-open]');
  await waitUntil(c, `document.querySelector('[data-testid=breadcrumb]')?.textContent.includes('Uni')`, 'Breadcrumb zeigt Uni');
  await createNotebook(c, 'Physik', 'ruled');
  assert((await count(c, '[data-testid=item-notebook]')) === 1, 'Notizbuch im Ordner');
  await click(c, '[data-testid=crumb-root]');
  c.steps.push('Unterordner + Notizbuch angelegt, Breadcrumb-Navigation ok');

  await setInput(c, '[data-testid=search]', 'phy');
  await waitUntil(c, `document.querySelectorAll('[data-testid=item-notebook]').length === 1 && document.body.textContent.includes('Physik')`, 'Suche findet Physik');
  await setInput(c, '[data-testid=search]', '');
  c.steps.push('Rekursive Suche ok');

  await contextMenu(c, '[data-testid=item-notebook]');
  await click(c, '[data-testid=ctx-trash]');
  assert((await count(c, '[data-testid=item-notebook]')) === 0, 'Notizbuch im Papierkorb');
  await click(c, '[data-testid=nav-trash]');
  assert((await count(c, '[data-testid=item-notebook]')) === 1, 'Papierkorb zeigt Notizbuch');
  await contextMenu(c, '[data-testid=item-notebook]');
  await click(c, '[data-testid=ctx-restore]');
  await click(c, '[data-testid=nav-documents]');
  assert((await count(c, '[data-testid=item-notebook]')) === 1, 'Wiederhergestellt');
  c.steps.push('Papierkorb + Wiederherstellen ok');

  await contextMenu(c, '[data-testid=item-folder]');
  await click(c, '[data-testid=ctx-favorite]');
  await click(c, '[data-testid=nav-favorites]');
  assert((await count(c, '[data-testid=item-folder]')) === 1, 'Favorit sichtbar');
  await click(c, '[data-testid=nav-documents]');
  c.steps.push('Favoriten ok');

  await screenshot(c, 'm1-library-light');
  await click(c, '[data-testid=theme-dark]');
  await screenshot(c, 'm1-library-dark');
  await click(c, '[data-testid=theme-light]');

  await click(c, '[data-testid=new-menu]');
  await click(c, '[data-testid=ctx-new-notebook]');
  await screenshot(c, 'm1-new-notebook-dialog');
  await click(c, '[data-testid=dialog-cancel]');

  await sleep(900); // Autosave (debounced)
  const lib = readJsonFile<{ folders: unknown[]; notebooks: unknown[] }>(path.join(c.dataDir, 'library.json'));
  assert(lib && lib.folders.length === 1 && lib.notebooks.length === 2, 'library.json enthält 1 Ordner / 2 Notizbücher');
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=item-notebook]').length === 1 && document.querySelectorAll('[data-testid=item-folder]').length === 1`, 'Daten nach Neustart vorhanden');
  c.steps.push('Persistenz nach Reload ok');
};

const zoomPct = async (c: Ctx) => parseInt(await js<string>(c, `document.querySelector('[data-testid=zoom-label]').textContent`), 10);

const editor: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Editor-Test', 'ruled', false);
  await waitFor(c, '[data-testid=page]');
  assert((await count(c, '[data-testid=page]')) === 1, 'Neues Notizbuch hat 1 Seite');
  c.steps.push('Editor geöffnet (Liniert)');

  await click(c, '[data-testid=add-page]');
  await click(c, '[data-testid=add-page]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=page]').length === 3`, '3 Seiten');
  c.steps.push('Seiten hinzugefügt (3)');

  const z0 = await zoomPct(c);
  await click(c, '[data-testid=zoom-in]');
  const z1 = await zoomPct(c);
  assert(z1 > z0, `Zoom-in erhöht Zoom (${z0}% → ${z1}%)`);
  // Strg + Mausrad über der Seite
  const r = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-testid=stage]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  for (let i = 0; i < 3; i++) {
    c.wc.sendInputEvent({ type: 'mouseWheel', x: r.x, y: r.y, deltaX: 0, deltaY: -120, modifiers: ['control'] } as Electron.MouseWheelInputEvent);
    await sleep(80);
  }
  const z2 = await zoomPct(c);
  assert(z2 !== z1, `Strg+Mausrad ändert Zoom (${z1}% → ${z2}%)`);
  c.steps.push(`Zoom ok (${z0}% → ${z1}% → ${z2}%)`);
  await click(c, '[data-testid=zoom-fit]');

  await click(c, '[data-testid=undo]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=page]').length === 2`, 'Undo entfernt Seite');
  await click(c, '[data-testid=redo]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=page]').length === 3`, 'Redo stellt Seite wieder her');
  c.steps.push('Undo/Redo für Seiten ok');

  await contextMenu(c, '[data-testid=thumb]:nth-child(2)');
  await click(c, '[data-testid=ctx-template-squared]');
  await waitUntil(c, `document.querySelector('[data-page="1"] [data-paper]')?.getAttribute('data-paper') === 'squared'`, 'Vorlage gewechselt');
  c.steps.push('Vorlage pro Seite wechseln ok');

  await click(c, '[data-testid=more-menu]');
  await click(c, '[data-testid=ctx-dir-horizontal]');
  await sleep(300);
  await screenshot(c, 'm2-editor-horizontal');
  await click(c, '[data-testid=more-menu]');
  await click(c, '[data-testid=ctx-dir-vertical]');
  await screenshot(c, 'm2-editor-vertical');

  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await sleep(500);
  const lib = readJsonFile<{ notebooks: { id: string; title: string; pageCount: number }[] }>(path.join(c.dataDir, 'library.json'));
  const nb = lib?.notebooks.find((n) => n.title === 'Editor-Test');
  assert(nb && nb.pageCount === 3, 'pageCount in library.json = 3');
  const content = readJsonFile<{ pages: { template: string }[] }>(path.join(c.dataDir, 'notebooks', `${nb.id}.json`));
  assert(content && content.pages.length === 3 && content.pages[1].template === 'squared', 'Notizbuch-Datei gespeichert (3 Seiten, Seite 2 kariert)');
  c.steps.push('Autosave der Seiten ok');
};

/** Echte Maus-Eingabe über Electron (erzeugt PointerEvents vom Typ "mouse"). */
async function drag(c: Ctx, pts: [number, number][]) {
  const [x0, y0] = pts[0];
  c.wc.sendInputEvent({ type: 'mouseMove', x: x0, y: y0 });
  c.wc.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button: 'left', clickCount: 1 });
  for (const [x, y] of pts.slice(1)) {
    c.wc.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftbuttondown'] });
    await sleep(8);
  }
  const [x1, y1] = pts[pts.length - 1];
  c.wc.sendInputEvent({ type: 'mouseUp', x: x1, y: y1, button: 'left', clickCount: 1 });
  await sleep(120);
}

async function key(c: Ctx, keyCode: string, modifiers: ('control' | 'shift')[] = []) {
  c.wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  c.wc.sendInputEvent({ type: 'char', keyCode, modifiers });
  c.wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  await sleep(120);
}

const strokeCount = (c: Ctx) => js<number>(c, `Number(document.querySelector('[data-testid=editor]').dataset.strokes)`);

const draw: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Zeichentest', 'dotted', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  const r = await js<{ x: number; y: number; w: number }>(
    c,
    `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; })()`,
  );
  const wave = (y: number): [number, number][] => Array.from({ length: 60 }, (_, i) => [r.x + 80 + i * 6, Math.round(r.y + y + Math.sin(i / 5) * 18)]);

  await key(c, 'p'); // Klick auf den schon aktiven Stift würde dessen Optionen (Popover) öffnen
  await drag(c, wave(100));
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.strokes === '1'`, 'Stift-Strich angelegt');
  c.steps.push('Stift-Strich per Maus gezeichnet');

  await key(c, 'z', ['control']);
  assert((await strokeCount(c)) === 0, 'Strg+Z entfernt den Strich');
  await key(c, 'y', ['control']);
  assert((await strokeCount(c)) === 1, 'Strg+Y stellt ihn wieder her');
  c.steps.push('Undo/Redo per Tastatur ok');

  await key(c, 'h');
  await drag(c, wave(200));
  assert((await strokeCount(c)) === 2, 'Textmarker-Strich angelegt');
  await screenshot(c, 'm3-draw');

  await key(c, 'e');
  await drag(c, Array.from({ length: 20 }, (_, i) => [r.x + 80 + 90, r.y + 60 + i * 4] as [number, number]));
  assert((await strokeCount(c)) === 1, 'Radierer (ganzer Strich) entfernt den Stift-Strich');
  c.steps.push('Radierer ok');
  await screenshot(c, 'm3-erased');

  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await sleep(500);
  const lib = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'));
  const nb = lib?.notebooks.find((n) => n.title === 'Zeichentest');
  assert(nb, 'Notizbuch in library.json');
  const content = readJsonFile<{ pages: { strokes: { tool: string; points: number[] }[] }[] }>(path.join(c.dataDir, 'notebooks', `${nb.id}.json`));
  const strokes = content?.pages[0].strokes ?? [];
  assert(strokes.length === 1 && strokes[0].tool === 'highlighter' && strokes[0].points.length >= 6, 'Striche lokal gespeichert (1 Textmarker)');
  c.steps.push('Striche in notebooks/<id>.json gespeichert');
};

/** Ziehen mit Halten am Ende (Zeichnen und Halten). */
async function dragHold(c: Ctx, pts: [number, number][], holdMs: number) {
  const [x0, y0] = pts[0];
  c.wc.sendInputEvent({ type: 'mouseMove', x: x0, y: y0 });
  c.wc.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button: 'left', clickCount: 1 });
  for (const [x, y] of pts.slice(1)) {
    c.wc.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftbuttondown'] });
    await sleep(8);
  }
  await sleep(holdMs);
  const [x1, y1] = pts[pts.length - 1];
  c.wc.sendInputEvent({ type: 'mouseUp', x: x1, y: y1, button: 'left', clickCount: 1 });
  await sleep(150);
}

const editorCounts = (c: Ctx) =>
  js<{ strokes: number; objects: number }>(c, `(() => { const d = document.querySelector('[data-testid=editor]').dataset; return { strokes: +d.strokes, objects: +d.objects }; })()`);

const shapes: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Formentest', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  const r = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; })()`);
  const cx = r.x + 200;
  const cy = r.y + 180;

  // Kreis mit dem Stift zeichnen und am Ende halten → Ellipse/Kreis + Form-Leiste
  await key(c, 'p');
  const circle: [number, number][] = Array.from({ length: 61 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2.03;
    return [Math.round(cx + Math.cos(a) * 60 + Math.sin(i) * 1.5), Math.round(cy + Math.sin(a) * 58)];
  });
  await dragHold(c, circle, 750);
  await waitFor(c, '[data-testid=shape-bar]');
  assert((await editorCounts(c)).objects === 1, 'Kreis eingerastet');
  c.steps.push('Hold-to-Shape: Kreis eingerastet');

  // „Als Freihand“ stellt den Originalstrich wieder her
  await click(c, '[data-testid=shape-keep-freehand]');
  const afterKeep = await editorCounts(c);
  assert(afterKeep.objects === 0 && afterKeep.strokes === 1, '„Als Freihand“ ersetzt die Form durch den Originalstrich');
  c.steps.push('„Als Freihand behalten“ ok');

  // Fünfeck mit dem Formen-Werkzeug → bleibt Freihand (keine Polygone)
  await key(c, 's');
  const pent: [number, number][] = [];
  for (let s = 0; s < 5; s++) {
    const a0 = (s / 5) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((s + 1) / 5) * Math.PI * 2 - Math.PI / 2;
    for (let i = 0; i < 15; i++) {
      const t = i / 15;
      pent.push([Math.round(cx + 260 + Math.cos(a0) * 70 * (1 - t) + Math.cos(a1) * 70 * t), Math.round(cy + Math.sin(a0) * 70 * (1 - t) + Math.sin(a1) * 70 * t)]);
    }
  }
  pent.push(pent[0]);
  await dragHold(c, pent, 0);
  const afterPent = await editorCounts(c);
  assert(afterPent.objects === 0 && afterPent.strokes === 2, `Fünfeck bleibt Freihand (Objekte ${afterPent.objects}, Striche ${afterPent.strokes})`);
  c.steps.push('Fünfeck → Freihandstrich');

  // Rechteck mit dem Formen-Werkzeug → rastet ein
  const rect: [number, number][] = [];
  const corners: [number, number][] = [[cx - 60, cy + 120], [cx + 140, cy + 120], [cx + 140, cy + 220], [cx - 60, cy + 220], [cx - 60, cy + 120]];
  for (let s = 0; s < 4; s++) for (let i = 0; i < 20; i++) rect.push([Math.round(corners[s][0] + ((corners[s + 1][0] - corners[s][0]) * i) / 20), Math.round(corners[s][1] + ((corners[s + 1][1] - corners[s][1]) * i) / 20)]);
  rect.push(corners[0]);
  await dragHold(c, rect, 0);
  assert((await editorCounts(c)).objects === 1, 'Rechteck eingerastet');
  c.steps.push('Formen-Werkzeug: Rechteck eingerastet');
  await screenshot(c, 'shapes');
};

/** Datei in ein <input type=file> setzen (wie eine Auswahl im Windows-Dateidialog), per CDP. */
async function setFile(c: Ctx, selector: string, file: string) {
  const dbg = c.wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  const { root } = await dbg.sendCommand('DOM.getDocument', { depth: 1 });
  const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector });
  assert(nodeId, `Datei-Input ${selector} gefunden`);
  await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [file] });
}

/** Mittelpixel des farbigen Balkens oben auf einer gerenderten PDF-Seite (null = noch nicht gerendert). */
const pdfPixel = (c: Ctx, page: number) =>
  js<number[] | null>(
    c,
    `(() => { const cv = document.querySelector('[data-page="${page}"] .pdf-page canvas'); if (!cv || cv.width < 10) return null;
      const d = cv.getContext('2d').getImageData(Math.floor(cv.width * 0.5), Math.floor(cv.height * 0.13), 1, 1).data; if (d[3] === 0) return null; /* noch nicht gemalt */ return [cv.width, cv.height, d[0], d[1], d[2]]; })()`,
  );

const pdf: Scenario = async (c) => {
  const file = path.join(c.outDir, 'nNotes-Testdokument.pdf');
  fs.writeFileSync(file, makeTestPdf(3));
  await waitFor(c, '[data-testid=library]');

  // 1) PDF als neues Notizbuch, nur Seiten 1 und 3
  await setFile(c, '[data-testid=library-pdf-file]', file);
  await waitFor(c, '[data-testid=pdf-import-dialog]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=pdf-cell]').length === 3`, 'Dialog zeigt 3 PDF-Seiten', 15000);
  await setInput(c, '[data-testid=pdf-range]', '1, 3');
  await waitUntil(c, `document.querySelectorAll('[data-testid=pdf-cell].on').length === 2`, 'Bereich „1, 3“ wählt 2 Seiten');
  await screenshot(c, 'pdf-import-dialog');
  await click(c, '[data-testid=pdf-import-confirm]');
  await waitFor(c, '[data-testid=editor]', 10000);
  await waitUntil(c, `document.querySelectorAll('.page-sheet.is-pdf').length === 2`, '2 PDF-Seiten im Notizbuch');
  c.steps.push('PDF als Notizbuch importiert (Seiten 1 und 3)');

  // 2) pdf.js hat gerendert: Pixel im blauen Balken der ersten Seite
  let px: number[] | null = null;
  for (let i = 0; i < 100 && !px; i++) {
    px = await pdfPixel(c, 0);
    if (!px) await sleep(100);
  }
  assert(px, 'PDF-Seite wurde gerendert');
  assert(px[4] > 150 && px[2] < 100, `Seite 1 zeigt den blauen PDF-Balken (RGB ${px.slice(2).join(',')}, ${px[0]}×${px[1]} px)`);
  c.steps.push(`pdf.js-Rendering ok (${px[0]}×${px[1]} px, Balken RGB ${px.slice(2).join(',')})`);

  // 3) Auf der PDF-Seite markieren
  const r = await js<{ x: number; y: number; w: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; })()`);
  await key(c, 'h');
  await drag(c, Array.from({ length: 30 }, (_, i) => [r.x + 60 + i * 12, r.y + Math.round(r.w * 0.34)] as [number, number]));
  assert((await strokeCount(c)) === 1, 'Textmarker auf PDF-Seite');
  await screenshot(c, 'pdf-editor');
  c.steps.push('Textmarker auf PDF-Seite gezeichnet');

  // 4) PDF-Seiten in das bestehende Notizbuch einfügen (alle, am Ende)
  await setFile(c, '[data-testid=pdf-file]', file);
  await waitFor(c, '[data-testid=pdf-import-dialog]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=pdf-cell].on').length === 3`, 'Alle 3 Seiten vorausgewählt', 15000);
  await click(c, '[data-testid=pdf-position] [data-value=end]');
  await click(c, '[data-testid=pdf-import-confirm]');
  await waitUntil(c, `document.querySelectorAll('.page-sheet.is-pdf').length === 5`, '5 PDF-Seiten nach dem Einfügen');
  c.steps.push('PDF-Seiten am Ende eingefügt (2 + 3 = 5)');

  // 5) Gespeichert: Seiten verweisen auf das Asset, PDF liegt einmal im Asset-Ordner
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await sleep(600);
  const lib = readJsonFile<{ notebooks: { id: string; title: string; coverPdf?: { asset: string } }[] }>(path.join(c.dataDir, 'library.json'));
  const nb = lib?.notebooks.find((n) => n.title === 'nNotes-Testdokument');
  assert(nb?.coverPdf?.asset, 'Notizbuch mit PDF-Cover in library.json');
  const content = readJsonFile<{ pages: { pdf?: { asset: string; page: number }; size?: { w: number }; strokes: unknown[] }[] }>(path.join(c.dataDir, 'notebooks', `${nb.id}.json`));
  assert(content?.pages.map((p) => p.pdf?.page).join(',') === '1,3,1,2,3', `Seitenreihenfolge ${content?.pages.map((p) => p.pdf?.page).join(',')}`);
  assert(content.pages[0].strokes.length === 1, 'Textmarker an PDF-Seite 1 gespeichert');
  assert(Math.round(content.pages[3].size!.w) === 842, 'Querformat-Seite behält ihre Größe');
  const assets = fs.readdirSync(path.join(c.dataDir, 'assets'));
  assert(assets.length === 1 && assets[0] === `${nb.coverPdf.asset}.pdf`, `genau eine PDF im Asset-Ordner (${assets.join(', ')})`);
  c.steps.push(`Gespeichert: notebooks/${nb.id}.json → assets/${assets[0]}`);
  await waitUntil(c, `!!document.querySelector('.cover-pdf canvas') && document.querySelector('.cover-pdf canvas').width > 10`, 'PDF-Cover in der Bibliothek gerendert', 10000);
  await screenshot(c, 'pdf-library');
};

/** Langplan (9000 pt breit): beim Hineinzoomen wird der sichtbare Ausschnitt in voller Auflösung nachgerendert. */
const langplan: Scenario = async (c) => {
  const file = path.join(c.outDir, 'Langplan.pdf');
  fs.writeFileSync(file, makeLangplanPdf());
  await waitFor(c, '[data-testid=library]');
  await setFile(c, '[data-testid=library-pdf-file]', file);
  await waitFor(c, '[data-testid=pdf-import-dialog]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=pdf-cell]').length === 1`, 'Dialog zeigt den Langplan', 15000);
  await click(c, '[data-testid=pdf-import-confirm]');
  await waitFor(c, '[data-testid=editor]', 10000);
  await waitUntil(c, `(() => { const cv = document.querySelector('.page-sheet.is-pdf .pdf-page canvas'); return !!cv && cv.width > 10; })()`, 'Langplan gerendert', 15000);
  const dpr = await js<number>(c, 'window.devicePixelRatio');
  // Schärfe = Gerätepixel des Bildes pro angezeigtem Gerätepixel (1 = gestochen scharf)
  const sharpness = (sel: string) =>
    js<number | null>(c, `(() => { const cv = document.querySelector('${sel}'); if (!cv || getComputedStyle(cv).display === 'none') return null;
      const r = cv.getBoundingClientRect(); return cv.width / (r.width * ${dpr}); })()`);
  for (let i = 0; i < 12; i++) await click(c, '[data-testid=zoom-in]');
  const zoom = Number(await js<string>(c, `document.querySelector('.stage').dataset.zoom`));
  const base = (await sharpness('.page-sheet.is-pdf .pdf-page canvas:not(.pdf-detail)'))!;
  await waitUntil(c, `(() => { const d = document.querySelector('[data-testid=pdf-detail]'); return !!d && getComputedStyle(d).display !== 'none'; })()`, 'scharfer Ausschnitt erscheint', 15000);
  const detail = (await sharpness('[data-testid=pdf-detail]'))!;
  assert(base < 0.5, `Gesamtbild allein wäre unscharf (Schärfe ${base.toFixed(2)})`);
  assert(detail > 0.97 && detail < 1.05, `Ausschnitt in voller Auflösung (Schärfe ${detail.toFixed(3)})`);
  // Ausschnitt deckt den sichtbaren Bereich ab
  const covers = await js<boolean>(c, `(() => { const d = document.querySelector('[data-testid=pdf-detail]').getBoundingClientRect(); const s = document.querySelector('[data-testid=stage]').getBoundingClientRect(); const p = document.querySelector('.page-sheet.is-pdf').getBoundingClientRect();
    const l = Math.max(s.left, p.left), t = Math.max(s.top, p.top), r = Math.min(s.right, p.right), b = Math.min(s.bottom, p.bottom); return d.left <= l + 1 && d.top <= t + 1 && d.right >= r - 1 && d.bottom >= b - 1; })()`);
  assert(covers, 'Ausschnitt deckt den sichtbaren Bereich ab');
  c.steps.push(`Zoom ${Math.round(zoom * 100)} %: Gesamtbild Schärfe ${base.toFixed(2)}, Ausschnitt ${detail.toFixed(3)}`);
  await screenshot(c, 'langplan-zoom');
  // Weiterscrollen → neuer Ausschnitt wird nachgerendert
  await js(c, `document.querySelector('[data-testid=stage]').scrollLeft += 3000`);
  await waitUntil(c, `(() => { const d = document.querySelector('[data-testid=pdf-detail]').getBoundingClientRect(); const s = document.querySelector('[data-testid=stage]').getBoundingClientRect(); return d.left <= s.left + 1 && d.right >= s.right - 1; })()`, 'Ausschnitt folgt dem Scrollen', 15000);
  c.steps.push('Nach dem Scrollen wird der neue Ausschnitt scharf nachgerendert');
  await screenshot(c, 'langplan-scrolled');
};

/** Frei verschiebbare Zeichenleiste: Einrasten an allen Rändern, immer sichtbar, Lage gemerkt. */
const dock: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Leiste', 'squared', false);
  await waitFor(c, '[data-testid=editor]');
  await waitFor(c, '[data-testid=tool-dock]');
  await key(c, 'p');
  type Info = { side: string; vertical: boolean; inside: boolean; d: number[]; s: number[] };
  const info = () =>
    js<Info>(c, `(() => { const d = document.querySelector('[data-testid=tool-dock]'); const a = document.querySelector('.stage-area').getBoundingClientRect(); const r = d.getBoundingClientRect();
      return { side: d.dataset.side, vertical: d.classList.contains('vertical'), inside: r.left >= a.left - 0.5 && r.top >= a.top - 0.5 && r.right <= a.right + 0.5 && r.bottom <= a.bottom + 0.5,
        d: [r.left, r.top, r.right, r.bottom].map(Math.round), s: [a.left, a.top, a.right, a.bottom].map(Math.round) }; })()`);
  const grip = () => js<number[]>(c, `(() => { const r = document.querySelector('[data-testid=tool-dock-grip]').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  const moveTo = async (x: number, y: number) => {
    const [gx, gy] = await grip();
    await drag(c, Array.from({ length: 17 }, (_, i) => [Math.round(gx + ((x - gx) * i) / 16), Math.round(gy + ((y - gy) * i) / 16)] as [number, number]));
    await sleep(150);
    return info();
  };
  const i0 = await info();
  assert(i0.side === 'top' && !i0.vertical && i0.inside, `Start: oben waagerecht (${JSON.stringify(i0)})`);
  const [L, T, R, B] = i0.s;

  const ib = await moveTo((L + R) / 2, B - 10);
  assert(ib.side === 'bottom' && !ib.vertical && ib.inside && Math.abs(ib.d[3] - (B - 8)) <= 2, `unten eingerastet (${JSON.stringify(ib)})`);
  // Farb-Popover öffnet über der Leiste
  await click(c, '[data-testid=color-0]');
  await click(c, '[data-testid=color-0]');
  await waitFor(c, '[data-testid=color-popover]');
  const popBottom = await js<number>(c, `document.querySelector('[data-testid=color-popover]').getBoundingClientRect().bottom`);
  assert(popBottom <= ib.d[1], `Farbwähler öffnet über der unteren Leiste (${Math.round(popBottom)} ≤ ${ib.d[1]})`);
  await key(c, 'Escape');
  await screenshot(c, 'dock-bottom');
  c.steps.push('Unten eingerastet, Farbwähler öffnet nach oben');

  const il = await moveTo(L + 12, (T + B) / 2);
  assert(il.side === 'left' && il.vertical && il.inside && Math.abs(il.d[0] - (L + 8)) <= 2, `links senkrecht eingerastet (${JSON.stringify(il)})`);
  await click(c, '[data-testid=dash-style]');
  await waitFor(c, '[data-testid=dash-popover]');
  const popLeft = await js<number>(c, `document.querySelector('[data-testid=dash-popover]').getBoundingClientRect().left`);
  assert(popLeft >= il.d[2], `Linienstil-Menü öffnet rechts neben der Leiste`);
  await click(c, '[data-testid=dash-dashed]');
  await screenshot(c, 'dock-left');
  c.steps.push('Links senkrecht eingerastet, Menüs öffnen nach rechts, Linienstil gewählt');

  const ir = await moveTo(R - 10, (T + B) / 2);
  assert(ir.side === 'right' && ir.vertical && ir.inside && Math.abs(ir.d[2] - (R - 8)) <= 2, `rechts eingerastet (${JSON.stringify(ir)})`);
  c.steps.push('Rechts senkrecht eingerastet');

  const ifr = await moveTo((L + R) / 2, (T + B) / 2);
  assert(ifr.side === 'free' && ifr.inside, `frei in der Mitte abgelegt (${JSON.stringify(ifr)})`);
  // weit aus dem Fenster ziehen → bleibt sichtbar
  const io = await moveTo(R + 400, B + 400);
  assert(io.inside, `bleibt beim Ziehen über den Rand vollständig sichtbar (${JSON.stringify(io)})`);
  c.steps.push(`Frei abgelegt; über den Rand gezogen bleibt sie sichtbar (${io.side})`);

  // Zeichnen funktioniert weiter, Leiste blockiert nur ihre eigene Fläche
  await moveTo((L + R) / 2, B - 10);
  const before = await strokeCount(c);
  const cx = Math.round((L + R) / 2);
  const cy = Math.round((T + B) / 2);
  await drag(c, Array.from({ length: 20 }, (_, i) => [cx - 100 + i * 10, cy] as [number, number]));
  assert((await strokeCount(c)) === before + 1, 'Zeichnen auf der Seite klappt weiter');

  // Fenster verkleinern → Leiste bleibt im Bereich
  const win = c.win.getBounds();
  c.win.setBounds({ ...win, width: 900, height: 600 });
  await sleep(500);
  const ismall = await info();
  assert(ismall.inside && ismall.side === 'bottom', `nach Verkleinern weiterhin unten und sichtbar (${JSON.stringify(ismall)})`);
  await screenshot(c, 'dock-small-window');
  c.win.setBounds(win);
  await sleep(400);
  c.steps.push('Fenster verkleinert: Leiste bleibt sichtbar unten');

  // Lage wird gemerkt
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await click(c, '[data-testid=item-notebook] [data-testid=item-open]');
  await waitFor(c, '[data-testid=tool-dock]');
  await sleep(300);
  assert((await info()).side === 'bottom', 'Lage nach Neustart gemerkt');
  // Doppelklick auf den Griff → zurück nach oben
  const [gx, gy] = await grip();
  c.wc.sendInputEvent({ type: 'mouseDown', x: gx, y: gy, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: gx, y: gy, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseDown', x: gx, y: gy, button: 'left', clickCount: 2 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: gx, y: gy, button: 'left', clickCount: 2 });
  await sleep(300);
  assert((await info()).side === 'top', 'Doppelklick auf den Griff setzt nach oben zurück');
  c.steps.push('Lage nach Neustart gemerkt, Doppelklick → oben');
};

/** Nextcloud-SSO (Login Flow v2) gegen den Mock: Login-Name ≠ Benutzer-ID, danach echter Sync und Trennen (Widerruf). */
const sso: Scenario = async (c) => {
  const server = await startMockServer({ user: 'u-7f3a', loginName: 'anna@example.com', password: 'ssoAp-pPass-word0-12345-abcde' });
  let opened = '';
  // „Browser“: Anmeldeseite laden, kurz warten (App pollt bereits), dann „Zugriff gewähren“
  setLoginPageOpener(async (url) => {
    opened = url;
    setTimeout(() => {
      void fetch(url)
        .then(() => sleep(2500))
        .then(() => fetch(url.replace('/flow/', '/grant/'), { method: 'POST' }));
    }, 0);
  });
  try {
    await createNotebook(c, 'SSO-Test', 'ruled');
    await click(c, '[data-testid=sync-indicator]');
    await click(c, '[data-testid=sync-setup]');
    await waitFor(c, '[data-testid=sync-settings]');
    assert((await count(c, '[data-testid=sync-password]')) === 0, 'Passwortfeld standardmäßig ausgeblendet');
    await setInput(c, '[data-testid=sync-url]', server.url);
    await click(c, '[data-testid=sso-login]');
    await waitFor(c, '[data-testid=sso-cancel]');
    await screenshot(c, 'sso-waiting');
    assert(opened.startsWith(`${server.url}/login/v2/flow/`), `Anmeldeseite geöffnet (${opened})`);
    await waitUntil(c, `!document.querySelector('[data-testid=sync-settings]')`, 'Dialog schließt nach Anmeldung', 15000);
    c.steps.push('SSO: Anmeldung im (simulierten) Browser abgeschlossen');
    await waitUntil(c, `document.querySelector('[data-testid=sync-indicator]').classList.contains('sync-idle')`, 'Sync erfolgreich', 15000);
    const cfg = readJsonFile<{ username: string; loginName?: string; authMethod?: string; passwordEnc?: string }>(path.join(path.dirname(c.dataDir), 'sync-config.json'));
    assert(cfg?.authMethod === 'sso' && cfg.username === 'u-7f3a' && cfg.loginName === 'anna@example.com', `sync-config.json (${JSON.stringify({ ...cfg, passwordEnc: cfg?.passwordEnc ? '…' : null })})`);
    assert(cfg.passwordEnc && !cfg.passwordEnc.includes('ssoAp'), 'App-Passwort verschlüsselt gespeichert');
    assert([...server.files.keys()].some((k) => k.startsWith('/nNotes-Sync/notebooks/')), 'Notizbuch auf den Server hochgeladen');
    c.steps.push(`SSO: als u-7f3a (Login anna@example.com) verbunden, ${[...server.files.keys()].filter((k) => k.includes('/notebooks/')).length} Notizbuch hochgeladen`);

    await click(c, '[data-testid=sync-indicator]');
    await click(c, '[data-testid=sync-popover] .btn-ghost');
    await waitFor(c, '[data-testid=sso-box]');
    await screenshot(c, 'sso-connected');
    await click(c, '[data-testid=sync-clear]');
    await waitUntil(c, `document.querySelector('[data-testid=sync-indicator]').classList.contains('sync-off')`, 'Sync getrennt');
    await sleep(300);
    assert(server.revoked === 1, 'App-Passwort beim Trennen widerrufen');
    c.steps.push('SSO: Trennen widerruft das App-Passwort auf dem Server');
  } finally {
    setLoginPageOpener((url) => shell.openExternal(url));
    await server.close();
  }
};

// ---------------------------------------------------------------- Neue Funktionen

/** Echte Stift-Eingabe (PointerEvent.pointerType === 'pen') über das Chrome DevTools Protocol – wie ein HP-Stift. */
async function pen(c: Ctx, type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number, pressed: boolean, button: 'left' | 'right' = 'left') {
  const dbg = c.wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  await dbg.sendCommand('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: type === 'mouseMoved' && !pressed ? 'none' : button,
    buttons: pressed ? (button === 'left' ? 1 : 2) : 0,
    clickCount: type === 'mouseMoved' ? 0 : 1,
    pointerType: 'pen',
    force: pressed ? 0.6 : 0,
  });
}

async function penDrag(c: Ctx, pts: [number, number][], during?: (i: number) => Promise<void>) {
  await pen(c, 'mouseMoved', pts[0][0], pts[0][1], false);
  await pen(c, 'mousePressed', pts[0][0], pts[0][1], true);
  for (let i = 1; i < pts.length; i++) {
    await pen(c, 'mouseMoved', pts[i][0], pts[i][1], true);
    if (during) await during(i);
    await sleep(8);
  }
  const last = pts[pts.length - 1];
  await pen(c, 'mouseReleased', last[0], last[1], false);
  await sleep(150);
}

async function touch(c: Ctx, type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number, radius = 18) {
  const dbg = c.wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  await dbg.sendCommand('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7, radiusX: radius, radiusY: radius }] });
}

/**
 * Animiertes GIF (S×S px, 2 Bilder: rot / blau, je 100 ms, Endlosschleife) – von Hand kodiert.
 * LZW ohne Kompression: nach je 2 Pixeln ein Clear-Code, damit die Codebreite konstant 3 Bit bleibt.
 */
function makeAnimatedGif(S = 32): Buffer {
  const lzwFill = (index: number): number[] => {
    const codes: number[] = [];
    for (let i = 0; i < S * S; i += 2) codes.push(4, index, ...(i + 1 < S * S ? [index] : []));
    codes.push(5);
    const bytes: number[] = [];
    let acc = 0;
    let bits = 0;
    for (const c of codes) {
      acc |= c << bits;
      bits += 3;
      while (bits >= 8) {
        bytes.push(acc & 0xff);
        acc >>= 8;
        bits -= 8;
      }
    }
    if (bits) bytes.push(acc & 0xff);
    const blocks: number[] = [];
    for (let i = 0; i < bytes.length; i += 255) {
      const chunk = bytes.slice(i, i + 255);
      blocks.push(chunk.length, ...chunk);
    }
    return [0x02, ...blocks, 0x00];
  };
  const frame = (index: number) => [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x2c, 0, 0, 0, 0, S, 0, S, 0, 0x00, ...lzwFill(index)];
  return Buffer.from([
    ...Buffer.from('GIF89a', 'ascii'), S, 0, S, 0, 0x80, 0, 0,
    0xff, 0x00, 0x00, 0x00, 0x00, 0xff,
    0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'ascii'), 0x03, 0x01, 0x00, 0x00, 0x00,
    ...frame(0),
    ...frame(1),
    0x3b,
  ]);
}

const pageRect = (c: Ctx, i = 0) =>
  js<{ x: number; y: number; w: number; h: number }>(
    c,
    `(() => { const r = document.querySelector('[data-page="${i}"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`,
  );

const features: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Funktionstest', 'ruled', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(900); // Start-Zoom (Seitenbreite) abwarten
  await js(c, `window.__ptr = []; document.addEventListener('pointerdown', (e) => window.__ptr.push(e.pointerType + ':' + e.button), true)`);
  let r = await pageRect(c);
  // alle Testpunkte im sichtbaren Bereich (Fenster 1280×800)
  const vis = (y: number) => Math.min(y, 760 - r.y);
  const wave = (y: number): [number, number][] => Array.from({ length: 50 }, (_, i) => [r.x + 80 + i * 6, Math.round(r.y + y + Math.sin(i / 5) * 14)]);

  // 1) Zwei Striche
  await key(c, 'p'); // (Klick auf den schon aktiven Stift würde dessen Optionen öffnen)
  await drag(c, wave(60));
  await drag(c, wave(230));
  assert((await strokeCount(c)) === 2, '2 Striche gezeichnet');

  // 2) Auswahlmodus (oberer Knopf) + HP-Stift: Antippen wählt den Strich
  await click(c, '[data-testid=tool-select]');
  assert((await js<string>(c, `document.querySelector('[data-testid=editor]').dataset.tool`)) === 'select', 'Auswahlmodus aktiv');
  const [px, py] = wave(60)[10];
  await penDrag(c, [[px, py]]);
  await waitFor(c, '[data-testid=selection-bar]');
  assert((await js<string[]>(c, 'window.__ptr')).includes('pen:0'), 'Stift-Pointer (pointerType "pen") kommt an');
  const label = await js<string>(c, `document.querySelector('[data-testid=sel-engrave]').textContent`);
  assert(label.includes('Handschrift eingravieren'), `Einbetten-Knopf: „${label}“`);
  c.steps.push('HP-Stift (pointerType pen): Strich im Auswahlmodus angetippt → ausgewählt');

  // 3) Mit dem Stift verschieben – währenddessen liegt der Handballen auf (Touch) → darf nicht scrollen
  const scroll0 = await js<number>(c, `document.querySelector('[data-testid=stage]').scrollTop`);
  const path1: [number, number][] = Array.from({ length: 16 }, (_, i) => [px, py + i * 5]);
  await penDrag(c, path1, async (i) => {
    if (i === 3) await touch(c, 'touchStart', r.x + 520, r.y + vis(520));
    if (i > 3 && i < 12) await touch(c, 'touchMove', r.x + 520, r.y + vis(520) - (i - 3) * 25);
    if (i === 12) await touch(c, 'touchEnd', 0, 0);
  });
  const scroll1 = await js<number>(c, `document.querySelector('[data-testid=stage]').scrollTop`);
  assert(scroll1 === scroll0, `Handballen während Stift-Geste scrollt nicht (${scroll0} → ${scroll1})`);
  assert((await count(c, '[data-testid=selection-bar]')) === 1, 'Auswahl bleibt nach dem Verschieben');
  c.steps.push('Stift-Verschieben ok, Handballen-Touch ignoriert');

  // 4) Handschrift eingravieren → Radierer kann sie nicht mehr löschen
  await click(c, '[data-testid=sel-engrave]');
  await waitUntil(c, `!document.querySelector('[data-testid=selection-bar]')`, 'Auswahl nach dem Eingravieren aufgehoben');
  await key(c, 'e');
  await drag(c, Array.from({ length: 30 }, (_, i) => [px, r.y + 40 + i * 5] as [number, number]));
  assert((await strokeCount(c)) === 2, 'Eingravierter Strich übersteht den Radierer');
  const [qx] = wave(230)[30];
  await drag(c, Array.from({ length: 16 }, (_, i) => [qx, r.y + 200 + i * 4] as [number, number]));
  assert((await strokeCount(c)) === 1, 'Normaler Strich wird radiert');
  // Eingraviertes ist nicht mehr auswählbar (Rahmen über den beschriebenen Bereich)
  await key(c, 'v');
  await drag(c, [[r.x + 20, r.y + 20], [r.x + 200, r.y + 150], [r.x + r.w - 20, r.y + 300]]);
  assert((await count(c, '[data-testid=selection-bar]')) === 0, 'Eingraviertes lässt sich nicht auswählen');
  c.steps.push('Eingravieren: nicht radierbar, nicht auswählbar');

  // 5) Haftnotiz
  await key(c, 'n');
  await drag(c, [[r.x + r.w - 60, r.y + vis(360)]]); // rechter Rand (das GIF landet später in der Seitenmitte)
  await waitFor(c, '[data-testid=text-editor].sticky-editor');
  await setInput(c, '[data-testid=text-editor]', 'Haftnotiz-Test');
  await js(c, `document.querySelector('[data-testid=text-editor]')?.blur()`); // Fokus verlassen beendet die Bearbeitung
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === 1`, 'Haftnotiz angelegt');
  c.steps.push('Haftnotiz angelegt und beschriftet');

  // 6) Text + „Text einbetten“
  await click(c, '[data-testid=tool-text]');
  await drag(c, [[r.x + 90, r.y + vis(400)]]);
  await waitFor(c, '[data-testid=text-editor]');
  await setInput(c, '[data-testid=text-editor]', 'Eingebetteter Text');
  await click(c, '[data-testid=text-engrave]');
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === 2`, 'Text angelegt');
  c.steps.push('Text über „Text einbetten“ eingraviert');

  // 7) Animiertes GIF als Objekt
  const gifFile = path.join(c.outDir, 'animiert.gif');
  fs.writeFileSync(gifFile, makeAnimatedGif());
  await click(c, '[data-testid=tool-image]');
  await setFile(c, '[data-testid=image-file]', gifFile);
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === 3`, 'GIF eingefügt');
  // Läuft die Animation? Pixel in der Mitte des GIFs auf der Tinten-Ebene über die Zeit abtasten (rot ↔ blau)
  await key(c, 'Escape');
  const seen = await js<string[]>(
    c,
    `(async () => {
      const z = Number(document.querySelector('.stage').dataset.zoom);
      const page = document.querySelector('[data-page="0"]').getBoundingClientRect();
      const ink = document.querySelector('[data-testid=ink]');
      const ir = ink.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const x = Math.round((page.x - ir.x + (page.width / z / 2) * z) * dpr);
      const y = Math.round((page.y - ir.y + Math.min(page.height / z / 2, 260) * z) * dpr);
      const out = new Set();
      for (let i = 0; i < 16; i++) {
        const d = ink.getContext('2d').getImageData(x, y, 1, 1).data;
        if (d[3] > 200) out.add(d[0] > 200 && d[2] < 80 ? 'rot' : d[2] > 200 && d[0] < 80 ? 'blau' : 'andere(' + d.join('/') + ')');
        await new Promise((r) => setTimeout(r, 45));
      }
      return [...out];
    })()`,
  );
  assert(seen.includes('rot') && seen.includes('blau'), `GIF animiert auf der Seite (gesehen: ${seen.join(', ') || 'nichts'})`);
  c.steps.push(`Animiertes GIF eingefügt – Animation läuft (Farben: ${seen.join(' ↔ ')})`);
  await screenshot(c, 'features-page');

  // 8) Seite drehen (oberer Knopf)
  await click(c, '[data-testid=rotate-page]');
  await waitUntil(c, `document.querySelector('[data-page="0"]').dataset.rotation === '90'`, 'Seite um 90° gedreht');
  await sleep(300);
  r = await pageRect(c);
  assert(r.w > r.h, `gedrehte Seite ist quer (${r.w}×${r.h})`);
  await screenshot(c, 'features-rotated');
  c.steps.push(`Seite gedreht (90°, ${r.w}×${r.h} px)`);

  // 9) Seite kopieren + einfügen, Vorlage der Kopie wechseln
  await contextMenu(c, '[data-testid=thumb]');
  await click(c, '[data-testid=ctx-page-copy]');
  await contextMenu(c, '[data-testid=thumb]');
  await click(c, '[data-testid=ctx-page-paste]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=page]').length === 2`, 'Kopierte Seite eingefügt');
  await contextMenu(c, '[data-testid=thumb]:nth-child(2)');
  await click(c, '[data-testid=ctx-template-squared]');
  await waitUntil(c, `document.querySelector('[data-page="1"] [data-paper]')?.getAttribute('data-paper') === 'squared'`, 'Vorlage der Kopie gewechselt');
  c.steps.push('Seite kopiert/eingefügt (inkl. Drehung) und Vorlage gewechselt');

  // 10) Export: PDF, PNG (alle Seiten), .noahpalle
  const exportDir = path.join(path.dirname(c.dataDir), 'exports');
  const doExport = async (fmt: string) => {
    await click(c, '[data-testid=export-open]');
    await waitFor(c, '[data-testid=export-dialog]');
    await click(c, `[data-testid=export-${fmt}]`);
    if (fmt === 'pdf') await screenshot(c, 'features-export-dialog');
    await click(c, '[data-testid=export-confirm]');
    await waitUntil(c, `!document.querySelector('[data-testid=export-dialog]')`, `Export ${fmt} abgeschlossen`, 30000);
  };
  await doExport('pdf');
  const pdfOut = fs.readFileSync(path.join(exportDir, 'Funktionstest.pdf'));
  assert(pdfOut.subarray(0, 5).toString('latin1') === '%PDF-' && pdfOut.length > 2000, `PDF exportiert (${pdfOut.length} Bytes)`);
  await doExport('png');
  const pngs = fs.readdirSync(exportDir).filter((f) => f.endsWith('.png'));
  assert(pngs.length === 2, `2 PNG-Seiten exportiert (${pngs.join(', ')})`);
  await doExport('noahpalle');
  const docFile = path.join(exportDir, 'Funktionstest.nnotes');
  const docBytes = fs.readFileSync(docFile);
  assert(docBytes.subarray(0, 2).toString('latin1') === 'PK' && docBytes.subarray(30, 38).toString('latin1') === 'mimetype', `.noahpalle-Container (${docBytes.length} Bytes)`);
  c.steps.push(`Export: PDF ${Math.round(pdfOut.length / 1024)} KB, ${pngs.length} PNG, .noahpalle ${Math.round(docBytes.length / 1024)} KB → ${exportDir}`);

  // 11) Gespeicherter Stand
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await sleep(600);
  const lib = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'));
  const nb = lib?.notebooks.find((n) => n.title === 'Funktionstest');
  assert(nb, 'Notizbuch in library.json');
  type P = { rotation?: number; template: string; strokes: { engraved?: boolean }[]; objects: { type: string; sticky?: boolean; engraved?: boolean; animated?: boolean; text?: string }[] };
  const content = readJsonFile<{ pages: P[] }>(path.join(c.dataDir, 'notebooks', `${nb.id}.json`));
  const p0 = content!.pages[0];
  assert(content!.pages.length === 2 && p0.rotation === 90 && content!.pages[1].rotation === 90, 'Drehung pro Seite gespeichert (auch in der Kopie)');
  assert(p0.strokes.length === 1 && p0.strokes[0].engraved === true, 'eingravierter Strich gespeichert');
  assert(p0.objects.some((o) => o.sticky && o.text === 'Haftnotiz-Test'), 'Haftnotiz gespeichert');
  assert(p0.objects.some((o) => o.type === 'text' && !o.sticky && o.engraved && o.text === 'Eingebetteter Text'), 'eingebetteter Text gespeichert');
  assert(p0.objects.some((o) => o.type === 'image' && o.animated), 'animiertes GIF gespeichert');
  assert(content!.pages[1].template === 'squared', 'Vorlage der Kopie gespeichert');
  c.steps.push('Gespeichert: Drehung, Gravuren, Haftnotiz, GIF, Vorlage');

  // 12) .noahpalle wieder öffnen (wie Doppelklick im Explorer)
  openDocumentPath(c.win, docFile);
  await waitFor(c, '[data-testid=editor]', 10000);
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.pages === '2' && document.querySelector('[data-testid=editor]').dataset.objects === '6'`, '.noahpalle geöffnet: 2 Seiten, 6 Objekte', 10000);
  await waitUntil(c, `document.querySelector('[data-page="0"]').dataset.rotation === '90'`, 'Drehung nach dem Öffnen erhalten');
  await screenshot(c, 'features-reopened');
  c.steps.push('.noahpalle per Doppelklick-Pfad geöffnet: Seiten, Drehung und Objekte vollständig');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');

  // 13) Ordnerverwaltung in der Seitenleiste
  await click(c, '[data-testid=side-new-folder]');
  await setInput(c, '[data-testid=prompt-input]', 'Projekte');
  await click(c, '[data-testid=prompt-confirm]');
  await waitFor(c, '[data-testid=side-folder]');
  await contextMenu(c, '[data-testid=side-folder]');
  await click(c, '[data-testid=ctx-side-color]');
  await click(c, '.swatch[aria-label="#9B2421"]');
  await contextMenu(c, '[data-testid=side-folder]');
  await click(c, '[data-testid=ctx-side-new-subfolder]');
  await setInput(c, '[data-testid=prompt-input]', 'Unterordner');
  await click(c, '[data-testid=prompt-confirm]');
  await sleep(600);
  const lib2 = readJsonFile<{ folders: { id: string; name: string; color: string; parentId: string | null }[] }>(path.join(c.dataDir, 'library.json'));
  const proj = lib2?.folders.find((f) => f.name === 'Projekte');
  assert(proj?.color === '#9B2421', 'Ordnerfarbe gespeichert');
  assert(lib2?.folders.some((f) => f.name === 'Unterordner' && f.parentId === proj.id), 'Unterordner angelegt');
  await screenshot(c, 'features-library');
  c.steps.push('Ordner: anlegen, Farbe, Unterordner über die Seitenleiste');
};

// ---------------------------------------------------------------- Touch-Display (IR-Multi-Touch, zwei Seiten)

type TouchPt = { id: number; x: number; y: number; r?: number };

/** Mehrere gleichzeitige Touch-Kontakte mit Kontaktgröße (radiusX/Y → PointerEvent width/height), wie ein IR-Rahmen. */
async function multiTouch(c: Ctx, type: 'touchStart' | 'touchMove' | 'touchEnd', pts: TouchPt[]) {
  const dbg = c.wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  await dbg.sendCommand('Input.dispatchTouchEvent', {
    type,
    touchPoints: pts.map((p) => ({ id: p.id, x: p.x, y: p.y, radiusX: p.r ?? 3, radiusY: p.r ?? 3, force: 0.5 })),
  });
}

/** Ein oder mehrere Finger gleichzeitig entlang ihrer Pfade bewegen. */
async function touchPaths(c: Ctx, paths: { id: number; r?: number; pts: [number, number][] }[], during?: (i: number) => Promise<void>) {
  const n = Math.max(...paths.map((p) => p.pts.length));
  const at = (i: number) => paths.map((p) => ({ id: p.id, r: p.r, x: p.pts[Math.min(i, p.pts.length - 1)][0], y: p.pts[Math.min(i, p.pts.length - 1)][1] }));
  await multiTouch(c, 'touchStart', at(0));
  for (let i = 1; i < n; i++) {
    await multiTouch(c, 'touchMove', at(i));
    if (during) await during(i);
    await sleep(10);
  }
  await multiTouch(c, 'touchEnd', []);
  await sleep(200);
}

const touchScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Touch-Display', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(900);
  await key(c, 'p');

  // Touch-Einstellungen: Finger/IR-Stift zeichnen, Zwei-Seiten-Modus, Touch-Monitor
  await click(c, '[data-testid=touch-settings]');
  await waitFor(c, '[data-testid=touch-popover]');
  await click(c, '[data-testid=touch-mode] [data-value=draw]');
  await click(c, '[data-testid=dual-toggle]');
  await click(c, '[data-testid=touch-monitor-toggle]');
  await screenshot(c, 'touch-settings');
  await key(c, 'Escape');
  await js(c, `document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); // Popover schließen
  await waitUntil(c, `!document.querySelector('[data-testid=touch-popover]')`, 'Popover geschlossen');
  assert((await js<string>(c, `document.querySelector('[data-testid=editor]').dataset.dual`)) === '1', 'Zwei-Seiten-Modus aktiv');
  await waitFor(c, '[data-testid=touch-monitor]');
  await waitFor(c, '[data-testid=dual-divider]');

  const stage = await js<{ x: number; y: number; w: number; h: number }>(
    c,
    `(() => { const r = document.querySelector('[data-testid=stage]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`,
  );
  const r = await pageRect(c);
  const midX = stage.x + stage.w / 2;
  const line = (x0: number, y: number, len = 40): [number, number][] => Array.from({ length: len }, (_, i) => [Math.round(x0 + i * 5), Math.round(y + Math.sin(i / 4) * 10)]);

  // 1) Zwei Personen gleichzeitig: links und rechts der Mitte (je eigene Voreinstellung)
  let rows: { type: string; id: string; w: string; h: string; side: string }[] = [];
  await touchPaths(
    c,
    [
      { id: 1, pts: line(Math.max(r.x + 40, midX - 330), r.y + 120) },
      { id: 2, pts: line(midX + 60, r.y + 120) },
    ],
    async (i) => {
      if (i === 20) {
        await sleep(60);
        rows = await js(
          c,
          `[...document.querySelectorAll('[data-testid=touch-monitor-rows] tr[data-pointer-id]')].map((tr) => ({ type: tr.dataset.pointerType, id: tr.dataset.pointerId, w: tr.dataset.w, h: tr.dataset.h, side: tr.dataset.side }))`,
        );
        await screenshot(c, 'touch-multitouch-monitor');
      }
    },
  );
  assert(rows.length === 2 && rows.every((x) => x.type === 'touch'), `Touch-Monitor zeigt 2 gleichzeitige Touch-Kontakte (${JSON.stringify(rows)})`);
  assert(rows.some((x) => x.side === 'left') && rows.some((x) => x.side === 'right'), 'Monitor ordnet linke/rechte Hälfte zu');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.strokes === '2'`, 'zwei gleichzeitige Striche (Multi-Touch)');
  c.steps.push(`Multi-Touch: 2 gleichzeitige Striche; Monitor: ${rows.map((x) => `#${x.id} ${x.type} ${x.w}×${x.h} ${x.side}`).join(', ')}`);

  // 2) Zwei Finger nah beieinander, gleichzeitig = Zoom (keine Striche)
  const z0 = Number(await js<string>(c, `document.querySelector('.stage').dataset.zoom`));
  await touchPaths(c, [
    { id: 3, pts: Array.from({ length: 15 }, (_, i) => [midX - 60 - i * 8, r.y + 330] as [number, number]) },
    { id: 4, pts: Array.from({ length: 15 }, (_, i) => [midX + 60 + i * 8, r.y + 330] as [number, number]) },
  ]);
  const z1 = Number(await js<string>(c, `document.querySelector('.stage').dataset.zoom`));
  assert(z1 > z0 * 1.2, `Zwei-Finger-Geste zoomt (${z0} → ${z1})`);
  assert((await strokeCount(c)) === 2, 'Zoom-Geste erzeugt keine Striche');
  c.steps.push(`Zwei-Finger-Zoom im Zeichenmodus: ${z0.toFixed(2)} → ${z1.toFixed(2)}, keine Striche`);
  await click(c, '[data-testid=zoom-fit]');
  await sleep(400);

  // 3) Spitzen-Erkennung: feine vs. dicke Spitze (über Kontaktgröße)
  await click(c, '[data-testid=touch-settings]');
  await click(c, '[data-testid=touch-tip-detect]');
  await js(c, `document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await waitUntil(c, `!document.querySelector('[data-testid=touch-popover]')`, 'Popover geschlossen');
  const r2 = await pageRect(c);
  await touchPaths(c, [{ id: 5, r: 3, pts: line(r2.x + 60, r2.y + 260, 30) }]);
  await touchPaths(c, [{ id: 6, r: 10, pts: line(r2.x + 60, r2.y + 330, 30) }]);
  assert((await strokeCount(c)) === 4, 'feiner + dicker Strich');
  await sleep(1000); // Autosave
  {
    const l = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'));
    const id = l!.notebooks.find((n) => n.title === 'Touch-Display')!.id;
    const st = readJsonFile<{ pages: { strokes: { width: number }[] }[] }>(path.join(c.dataDir, 'notebooks', `${id}.json`))!.pages[0].strokes;
    assert(st.length === 4 && Math.abs(st[2].width - 2) < 0.01 && Math.abs(st[3].width - 6) < 0.01, `fein 2 pt / dick 6 pt (3×) – gespeichert: ${st.map((x) => x.width).join(', ')}`);
    c.steps.push(`Spitzen-Erkennung: feine Spitze ${st[2].width} pt, dicke Spitze ${st[3].width} pt`);
  }

  // 4) Handfläche radiert (großer Kontakt) – über den dicken Strich wischen
  await touchPaths(c, [{ id: 7, r: 40, pts: Array.from({ length: 20 }, (_, i) => [r2.x + 120 + i * 4, r2.y + 350 + i] as [number, number]) }]);
  const afterPalm = await strokeCount(c);
  assert(afterPalm === 3, `Handfläche radiert den dicken Strich (${afterPalm} Striche übrig)`);
  c.steps.push(`Spitzen: fein/dick erkannt, Handfläche radiert (→ ${afterPalm} Striche)`);

  // 5) Kalibrierung: 5× fein, 5× dick tippen → Schwelle übernehmen
  await click(c, '[data-testid=touch-settings]');
  await click(c, '[data-testid=touch-calibrate]');
  await waitFor(c, '[data-testid=calibrate-dialog]');
  const area = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-testid=calibrate-area]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  for (const rad of [2, 2, 2, 2, 2, 9, 9, 9, 9, 9]) {
    await multiTouch(c, 'touchStart', [{ id: 9, x: area.x, y: area.y, r: rad }]);
    await multiTouch(c, 'touchEnd', []);
    await sleep(60);
  }
  await waitUntil(c, `!document.querySelector('[data-testid=calibrate-apply]').disabled`, 'Kalibrierung unterscheidet die Spitzen');
  const calText = await js<string>(c, `document.querySelector('[data-testid=calibrate-dialog] .modal-text').textContent`);
  await screenshot(c, 'touch-calibrate');
  await click(c, '[data-testid=calibrate-apply]');
  c.steps.push(`Kalibrierung: ${calText.trim()}`);

  // 6) Gespeicherte Striche: Farben je Seite, dicke Spitze breiter
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await sleep(600);
  const lib = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'));
  const nb = lib!.notebooks.find((n) => n.title === 'Touch-Display')!;
  const content = readJsonFile<{ pages: { strokes: { color: string; width: number; points: number[] }[] }[] }>(path.join(c.dataDir, 'notebooks', `${nb.id}.json`));
  const s = content!.pages[0].strokes;
  assert(s[0].color === '#12161A' && s[1].color === '#D92632', `linke/rechte Seite mit eigener Farbe (${s[0].color}, ${s[1].color})`);
  const fine = s[2];
  assert(fine && Math.abs(fine.width - 2) < 0.01, `feine Spitze = Breite der Voreinstellung (${fine?.width})`);
  c.steps.push(`Gespeichert: links ${s[0].color}, rechts ${s[1].color}, fein ${fine.width} pt (dicker Strich per Handfläche wegradiert)`);
};

// ---------------------------------------------------------------- Sprache, 10 Farben, Ellipse drehen, Menübreite

const i18nScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  const text = (sel: string) => js<string>(c, `document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);

  // 1) Sprache umschalten (Einstellungen in der Seitenleiste)
  await click(c, '[data-testid=open-settings]');
  await waitFor(c, '[data-testid=settings-dialog]');
  await click(c, '[data-testid=lang-en]');
  await waitUntil(c, `document.querySelector('[data-testid=new-menu]').textContent.includes('New')`, 'Englisch: „New“');
  assert((await text('[data-testid=nav-trash]')).includes('Trash'), 'Englisch: Papierkorb → Trash');
  assert((await js<string>(c, 'document.documentElement.lang')) === 'en', 'html lang = en');
  await screenshot(c, 'i18n-settings-en');
  await click(c, '[data-testid=lang-fr]');
  await waitUntil(c, `document.querySelector('[data-testid=new-menu]').textContent.includes('Nouveau')`, 'Französisch: „Nouveau“');
  await click(c, '[data-testid=lang-es]');
  await waitUntil(c, `document.querySelector('[data-testid=new-menu]').textContent.includes('Nuevo')`, 'Spanisch: „Nuevo“');
  await click(c, '[data-testid=lang-it]');
  await waitUntil(c, `document.querySelector('[data-testid=new-menu]').textContent.includes('Nuovo')`, 'Italienisch: „Nuovo“');
  await click(c, '[data-testid=lang-en]');
  await click(c, '[data-testid=settings-close]');
  // dauerhaft gespeichert: nach Neuladen weiter Englisch
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  assert((await text('[data-testid=new-menu]')).includes('New'), 'Sprache bleibt nach Neustart (Englisch)');
  c.steps.push('Sprache: DE → EN → FR → ES → IT → EN, nach Neustart gespeichert');

  // 2) Editor auf Englisch + 10 Stiftfarben
  await click(c, '[data-testid=new-menu]');
  await click(c, '[data-testid=ctx-new-notebook]');
  await waitFor(c, '[data-testid=new-notebook-dialog]');
  await setInput(c, '[data-testid=notebook-title]', 'Language & Shapes');
  await click(c, '[data-template=blank]');
  await click(c, '[data-testid=create-notebook]');
  await waitFor(c, '[data-page="0"]');
  await sleep(900);
  assert((await text('[data-testid=tool-select]')).includes('Select'), 'Editor englisch: „Select“');
  assert((await text('[data-testid=page-indicator]')).includes('Page 1 of 1'), `Seitenanzeige englisch (${await text('[data-testid=page-indicator]')})`);
  await key(c, 'p');
  const slots = await count(c, '[aria-label=Colors] [data-testid^=color-]');
  assert(slots === 8, `genau 8 Stiftfarben in der Werkzeugleiste oben (${slots})`);
  const TOP8 = ['#12161A', '#1D4ED8', '#D92632', '#15803D', '#6D28D9', '#D97706', '#A81B25', '#1F242A'];
  const slotColors = await js<string[]>(c, `[...document.querySelectorAll('[aria-label=Colors] [data-testid^=color-]')].map((b) => getComputedStyle(b).getPropertyValue('--slot').trim().toUpperCase())`);
  assert(!slotColors.some((x) => x === '#FFFFFF' || x === '#FFF'), `kein Weiß in der Stiftauswahl (${slotColors.join(' ')})`);
  assert(TOP8.every((k) => slotColors.includes(k)), `Werkzeugleiste = 8 Palettenfarben (${slotColors.join(' ')})`);
  await click(c, '[data-testid=color-7]');
  assert((await js<boolean>(c, `document.querySelector('[data-testid=color-7]').classList.contains('active')`)), 'Farbe 8 ist beim Klick aktiv');
  const r = await pageRect(c);
  await drag(c, Array.from({ length: 30 }, (_, i) => [r.x + 80 + i * 6, r.y + 90] as [number, number]));
  await screenshot(c, 'i18n-editor-en-colors');
  c.steps.push(`Stiftfarben oben = 8 (${slotColors.join(' ')}), Farbe 8 übernommen`);

  // 3) Formen-Werkzeug: Ellipse zeichnen → erkannt → mit der Formleiste drehen
  await key(c, 's');
  const cx = r.x + 300;
  const cy = r.y + 300;
  await drag(c, Array.from({ length: 73 }, (_, i) => [Math.round(cx + Math.cos((i / 72) * Math.PI * 2) * 130), Math.round(cy + Math.sin((i / 72) * Math.PI * 2) * 60)] as [number, number]));
  await waitFor(c, '[data-testid=shape-bar]');
  assert((await text('[data-testid=shape-bar] .float-label')) === 'Ellipse', `Ellipse erkannt (${await text('[data-testid=shape-bar] .float-label')})`);
  const a0 = parseInt(await text('[data-testid=shape-angle]'), 10);
  await click(c, '[data-testid=shape-rotate-cw]');
  await click(c, '[data-testid=shape-rotate-cw]');
  const a1 = parseInt(await text('[data-testid=shape-angle]'), 10);
  assert((a1 - a0 + 360) % 360 === 30, `Ellipse um 30° gedreht (${a0}° → ${a1}°)`);
  await screenshot(c, 'i18n-ellipse-rotated');
  c.steps.push(`Ellipse erkannt und gedreht: ${a0}° → ${a1}°`);

  // 4) Drei-Punkte-Menü: breit genug, jeder Eintrag einzeilig, keine Überlappung (auf Deutsch – längste Texte)
  await click(c, '[data-testid=shape-done]');
  await js(c, `localStorage.setItem('pw.lang', 'de')`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await click(c, '[data-testid=item-notebook] [data-testid=item-open]');
  await waitFor(c, '[data-page="0"]');
  await sleep(600);
  await click(c, '[data-testid=more-menu]');
  await waitFor(c, '.menu');
  const layout = await js<{ width: number; items: { label: string; h: number; top: number; bottom: number; lines: number }[] }>(
    c,
    `(() => { const m = document.querySelector('.menu'); return { width: m.getBoundingClientRect().width, items: [...m.querySelectorAll('.menu-item')].map((b) => { const r = b.getBoundingClientRect(); const l = b.querySelector('.menu-label'); const lh = parseFloat(getComputedStyle(l).lineHeight) || 18; return { label: l.textContent, h: r.height, top: r.top, bottom: r.bottom, lines: Math.round(l.getBoundingClientRect().height / lh) }; }) }; })()`,
  );
  await screenshot(c, 'i18n-more-menu');
  assert(layout.width >= 280, `Menü mindestens 280 px breit (${Math.round(layout.width)})`);
  const multi = layout.items.filter((i) => i.lines > 1);
  assert(multi.length === 0, `alle Einträge einzeilig (${multi.map((i) => i.label).join(', ')})`);
  for (let i = 1; i < layout.items.length; i++) assert(layout.items[i].top >= layout.items[i - 1].bottom - 0.5, `keine Überlappung: „${layout.items[i - 1].label}“ / „${layout.items[i].label}“`);
  for (const lbl of ['PDF-Seiten einfügen …', 'Exportieren (PDF, PNG, .nnotes) …', 'Kopierte Seite danach einfügen', 'Seite drehen (90° im Uhrzeigersinn)']) {
    assert(layout.items.some((i) => i.label === lbl), `Menüeintrag „${lbl}“ vorhanden`);
  }
  c.steps.push(`Drei-Punkte-Menü: ${Math.round(layout.width)} px breit, ${layout.items.length} Einträge, alle einzeilig, ohne Überlappung`);
  await key(c, 'Escape');
};

/** Nachlauf-Scrollen nach Touch-Wisch + Anzeige der Stift-Radiertaste. */
const glideScenario: Scenario = async (c) => {
  // Werkzeug-Standard (vorherige Szenarien schalten z. B. „Mit Finger zeichnen“ ein)
  await js(c, `['pw.tools.v3', 'pw.tools.v2', 'pw.tools.v1'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Nachlauf', 'ruled', false);
  await waitFor(c, '[data-page="0"]');
  for (let i = 0; i < 4; i++) await click(c, '[data-testid=toolbar-add-page]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.pages === '5'`, '5 Seiten');
  await sleep(600);
  const top = () => js<number>(c, `Math.round(document.querySelector('[data-testid=stage]').scrollTop)`);
  const toTop = async () => {
    await js(c, `document.querySelector('[data-testid=stage]').scrollTop = 0`);
    await sleep(250);
  };
  const flick = async (holdBeforeRelease = 0, radius = 18) => {
    await touch(c, 'touchStart', 640, 650, radius);
    for (let i = 1; i <= 8; i++) {
      await touch(c, 'touchMove', 640, 650 - i * 35, radius);
      await sleep(10);
    }
    if (holdBeforeRelease) await sleep(holdBeforeRelease);
    await touch(c, 'touchEnd', 0, 0);
  };

  // 0) Handschrift klebt beim Scrollen am Papier: gleiche Verschiebung schon VOR dem Neuzeichnen (gleicher Scrollbereich)
  await toTop();
  await key(c, 'p');
  await drag(c, [[560, 380], [600, 420], [660, 380], [720, 430]]);
  await sleep(500);
  const glued = await js<{ steps: number; maxShift: number; drift: number; redraws: number }>(
    c,
    `(async () => {
      const el = document.querySelector('[data-testid=stage]');
      const ink = document.querySelector('[data-testid=ink]');
      const page = document.querySelector('[data-page="0"]');
      const dpr = window.devicePixelRatio || 1;
      // oberste Tintenzeile relativ zur Seite (px)
      const inkTop = () => {
        const d = ink.getContext('2d').getImageData(0, 0, ink.width, ink.height).data;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 60) return Math.floor((i >> 2) / ink.width) / dpr + ink.getBoundingClientRect().top - page.getBoundingClientRect().top;
        return NaN;
      };
      const ref = inkTop();
      let maxShift = 0, drift = 0, redraws = 0, last = ink.style.top;
      const deltas = [7, 13, 41, 90, 33, 120, 200, -55, -280, 61, 99, -200, 37];
      for (const dy of deltas) {
        const a = [page.getBoundingClientRect().top, ink.getBoundingClientRect().top];
        el.scrollTop += dy;
        const b = [page.getBoundingClientRect().top, ink.getBoundingClientRect().top];
        maxShift = Math.max(maxShift, Math.abs(b[0] - a[0] - (b[1] - a[1])));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));
        if (ink.style.top !== last) { redraws++; last = ink.style.top; }
        drift = Math.max(drift, Math.abs(inkTop() - ref));
      }
      return { steps: deltas.length, maxShift, drift: Number.isNaN(ref) ? 999 : drift, redraws };
    })()`,
  );
  assert(glued.maxShift < 0.01 && glued.drift < 0.6 && glued.redraws > 0, `Handschrift bewegt sich exakt mit dem Papier (${JSON.stringify(glued)})`);
  c.steps.push(`Scrollen: Handschrift und Papier bewegen sich gemeinsam (${JSON.stringify(glued)})`);
  await key(c, 'z', ['control']); // Teststrich entfernen
  await sleep(300);

  await click(c, '[data-testid=zoom-fit]');
  await sleep(300);
  // Doppelklick (Maus) = Seitenbreite, ohne Punkte zu hinterlassen; Doppeltippen mit dem Finger ebenso
  {
    const strokeCount = () => js<string>(c, `document.querySelector('[data-testid=editor]').dataset.strokes`);
    const fitPct = await zoomPct(c);
    const twice = async (x: number, y: number) => {
      for (const n of [1, 2]) {
        c.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: n });
        c.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: n });
        await sleep(70);
      }
      await sleep(350);
    };
    await key(c, 'p');
    const strokes0 = await strokeCount();
    await click(c, '[data-testid=zoom-out]');
    await click(c, '[data-testid=zoom-out]');
    assert((await zoomPct(c)) < fitPct, 'verkleinert');
    await twice(700, 420);
    assert((await zoomPct(c)) === fitPct, `Doppelklick zoomt auf Seitenbreite (${await zoomPct(c)} statt ${fitPct} %)`);
    assert((await strokeCount()) === strokes0, 'Doppelklick hinterlässt keine Punkte');
    // zwei Klicks an verschiedenen Stellen bleiben normale Punkte
    await click(c, '[data-testid=zoom-out]');
    const small = await zoomPct(c);
    for (const x of [600, 700]) {
      c.wc.sendInputEvent({ type: 'mouseDown', x, y: 420, button: 'left', clickCount: 1 });
      c.wc.sendInputEvent({ type: 'mouseUp', x, y: 420, button: 'left', clickCount: 1 });
      await sleep(70);
    }
    await sleep(300);
    assert((await zoomPct(c)) === small && Number(await strokeCount()) === Number(strokes0) + 2, 'zwei einzelne Punkte zoomen nicht');
    await key(c, 'z', ['control']);
    await key(c, 'z', ['control']);
    for (let i = 0; i < 2; i++) {
      await touch(c, 'touchStart', 700, 420);
      await touch(c, 'touchEnd', 0, 0);
      await sleep(70);
    }
    await sleep(350);
    assert((await zoomPct(c)) === fitPct && (await strokeCount()) === strokes0, `Doppeltippen mit dem Finger (${await zoomPct(c)} %)`);
    // Tippen und gleich danach an derselben Stelle wischen = scrollen, nicht zoomen
    await click(c, '[data-testid=zoom-out]');
    const z = await zoomPct(c);
    await sleep(500);
    const topBefore = await top();
    await touch(c, 'touchStart', 640, 650);
    await touch(c, 'touchEnd', 0, 0);
    await flick(200);
    await sleep(200);
    assert((await zoomPct(c)) === z && (await top()) > topBefore + 100, 'Tippen + Wischen scrollt');
    await click(c, '[data-testid=zoom-fit]');
    await sleep(300);
    c.steps.push('Doppelklick/Doppeltippen zoomt auf Seitenbreite, ohne Punkte zu zeichnen');
  }

  // 1) Schneller Wisch: läuft nach dem Loslassen weiter …
  await toTop();
  await flick();
  const atRelease = await top();
  await sleep(350);
  const later = await top();
  assert(later > atRelease + 60, `Ansicht läuft nach dem Loslassen weiter (${atRelease} → ${later})`);
  // … und bremst bis zum Stillstand ab
  await sleep(2500);
  const s1 = await top();
  await sleep(300);
  const s2 = await top();
  assert(s1 === s2, `Nachlauf kommt zum Stillstand (${s1} / ${s2})`);
  c.steps.push(`Touch-Wisch: Loslassen bei ${atRelease}px, nach 350 ms ${later}px, Stillstand bei ${s2}px`);

  // 2) Finger vor dem Loslassen angehalten → kein Nachlauf
  await toTop();
  await flick(200);
  const held0 = await top();
  await sleep(400);
  assert((await top()) === held0, 'Angehalten und losgelassen → kein Nachlauf');

  // 3) Antippen während des Nachlaufs stoppt sofort
  await toTop();
  await flick();
  await sleep(80);
  await touch(c, 'touchStart', 640, 400);
  const stop0 = await top();
  await sleep(300);
  const stop1 = await top();
  await touch(c, 'touchEnd', 0, 0);
  assert(Math.abs(stop1 - stop0) <= 1, `Antippen stoppt den Nachlauf (${stop0} → ${stop1})`);
  c.steps.push('Kein Nachlauf nach Anhalten; Antippen stoppt den Nachlauf');

  // 3b) Handballen: Stift schwebt über dem Blatt, Handballen wischt → Ansicht bleibt stehen
  await toTop();
  await pen(c, 'mouseMoved', 500, 300, false);
  await sleep(60);
  await flick();
  await sleep(400);
  assert((await top()) === 0, `Handballen bei schwebendem Stift scrollt nicht (${await top()})`);
  // … große Kontaktfläche (ohne Stift) scrollt ebenfalls nicht
  await sleep(900);
  await flick(0, 32);
  await sleep(400);
  assert((await top()) === 0, `Große Kontaktfläche (Handballen) scrollt nicht (${await top()})`);
  // … kurzes Auflegen mit leichtem Zittern (unter der Totzone) verschiebt nichts
  await touch(c, 'touchStart', 640, 650);
  await touch(c, 'touchMove', 643, 645);
  await touch(c, 'touchMove', 640, 642);
  await touch(c, 'touchEnd', 0, 0);
  await sleep(300);
  assert((await top()) === 0, `Zittern unter der Totzone verschiebt nichts (${await top()})`);
  // … normaler Finger-Wisch funktioniert danach weiterhin
  await flick();
  await sleep(300);
  assert((await top()) > 150, `Finger-Wisch scrollt weiterhin (${await top()})`);
  c.steps.push('Handballen: bei schwebendem Stift / großer Fläche / Zittern kein Scrollen; Finger-Wisch ok');

  // 4) Stift-Radiertaste: Radierer wird angezeigt, solange der Knopf gedrückt ist
  await toTop();
  const r = await pageRect(c);
  await key(c, 'p');
  const line: [number, number][] = Array.from({ length: 40 }, (_, i) => [r.x + 100 + i * 8, r.y + 150]);
  await drag(c, line);
  assert((await strokeCount(c)) === 1, '1 Strich gezeichnet');
  const penEv = (type: string, x: number, y: number, button: number, buttons: number) =>
    js(
      c,
      `document.querySelector('[data-testid=stage]').dispatchEvent(new PointerEvent('${type}', { pointerType: 'pen', pointerId: 77, isPrimary: true, bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pressure: ${buttons ? 0.5 : 0} }))`,
    );
  const ed = (k: string) => js<string>(c, `document.querySelector('[data-testid=editor]').dataset.${k}`);
  const x0 = r.x + 260;
  await penEv('pointermove', x0, r.y + 90, -1, 0);
  assert((await ed('stylus')) === '', 'Ohne Knopf: keine Radierer-Anzeige');
  await penEv('pointerdown', x0, r.y + 110, 5, 32);
  await sleep(60);
  assert((await ed('stylus')) === 'eraser', 'Radiertaste gedrückt → Modus „Radierer“');
  assert((await ed('tool')) === 'pen', 'gewähltes Werkzeug bleibt der Stift');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=tool-eraser]').classList.contains('stylus-temp')`), 'Werkzeugleiste hebt den Radierer hervor');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=stylus-indicator]').classList.contains('show')`), 'Radierer-Kreis an der Stiftspitze sichtbar');
  assert((await js<string>(c, `document.querySelector('[data-testid=stage]').style.cursor`)).includes('245'), 'Cursor = Radierer-Kreis');
  for (let i = 1; i <= 8; i++) await penEv('pointermove', x0, r.y + 110 + i * 10, -1, 32);
  await sleep(60);
  await screenshot(c, 'stylus-eraser');
  await penEv('pointerup', x0, r.y + 190, 5, 0);
  await sleep(100);
  assert((await strokeCount(c)) === 0, 'Strich mit der Radiertaste gelöscht');
  await sleep(900);
  assert((await ed('stylus')) === '', 'Knopf losgelassen → Anzeige verschwindet wieder');
  assert(!(await js<boolean>(c, `document.querySelector('[data-testid=tool-eraser]').classList.contains('stylus-temp')`)), 'Werkzeugleiste zeigt wieder den Stift');
  c.steps.push('Stift-Radiertaste: Radierer-Kreis + Hervorhebung, Strich gelöscht, danach wieder Stift');
};

/** „Seite leeren“: Handschrift, Haftnotiz, Bild und Kommentar – wahlweise teilweise oder komplett entfernen. */
const clearPageScenario: Scenario = async (c) => {
  await js(c, `['pw.tools.v3', 'pw.tools.v2', 'pw.tools.v1', 'pw.clearCats'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Leeren', 'ruled', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(700);
  const r = await pageRect(c);
  const ds = () => js<{ strokes: number; objects: number; comments: number }>(c, `(() => { const d = document.querySelector('[data-testid=editor]').dataset; return { strokes: +d.strokes, objects: +d.objects, comments: +d.comments }; })()`);

  // Inhalte anlegen: Strich, Haftnotiz, Bild, Kommentar
  await key(c, 'p');
  await drag(c, Array.from({ length: 30 }, (_, i): [number, number] => [r.x + 80 + i * 8, r.y + 120]));
  await key(c, 'n');
  await drag(c, [[r.x + r.w - 140, r.y + 300]]);
  await waitFor(c, '[data-testid=text-editor].sticky-editor');
  await setInput(c, '[data-testid=text-editor]', 'Notiz');
  await js(c, `document.querySelector('[data-testid=text-editor]')?.blur()`);
  await sleep(200);
  const img = path.join(c.outDir, 'clear-test.gif');
  fs.writeFileSync(img, makeAnimatedGif());
  await click(c, '[data-testid=tool-image]');
  await setFile(c, '[data-testid=image-file]', img);
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === 2`, 'Bild eingefügt');
  await click(c, '[data-testid=tool-comment]');
  await drag(c, [[r.x + 120, r.y + 420]]);
  await waitFor(c, '[data-testid=new-comment-input]');
  await setInput(c, '[data-testid=new-comment-input]', 'Kommentar zum Leeren');
  await click(c, '[data-testid=new-comment-submit]');
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.comments) === 1`, 'Kommentar angelegt');
  let d = await ds();
  assert(d.strokes === 1 && d.objects === 2 && d.comments === 1, `Ausgangslage: ${JSON.stringify(d)}`);

  // 1) Über „Mehr“ öffnen, nur Kommentare + Bilder entfernen
  await click(c, '[data-testid=more-menu]');
  await click(c, '[data-testid=ctx-page-clear]');
  await waitFor(c, '[data-testid=clear-page-dialog]');
  const counts = await js<string[]>(c, `[...document.querySelectorAll('.clear-count')].map((e) => e.textContent)`);
  assert(counts.join(',') === '1,0,0,1,1,1,0', `Anzahlen im Dialog: ${counts.join(',')}`);
  assert((await js<string>(c, `document.querySelector('[data-testid=clear-page-confirm]').textContent`)).includes('4'), 'Standard: alle 4 Elemente');
  await screenshot(c, 'clear-page-dialog');
  await click(c, '[data-testid=clear-ink]');
  await click(c, '[data-testid=clear-stickies]');
  assert((await js<string>(c, `document.querySelector('[data-testid=clear-page-confirm]').textContent`)).includes('2'), 'Abgewählt: 2 Elemente');
  await click(c, '[data-testid=clear-page-confirm]');
  await sleep(200);
  d = await ds();
  assert(d.strokes === 1 && d.objects === 1 && d.comments === 0, `Nur Kommentare + Bilder entfernt: ${JSON.stringify(d)}`);
  c.steps.push('Seite leeren (Auswahl): Kommentar + Bild entfernt, Strich + Haftnotiz bleiben');

  // 2) Rückgängig holt alles zurück
  await key(c, 'z', ['control']);
  await sleep(200);
  d = await ds();
  assert(d.strokes === 1 && d.objects === 2 && d.comments === 1, `Rückgängig stellt alles wieder her: ${JSON.stringify(d)}`);

  // 3) Über den Radierer-Optionen öffnen; Auswahl ist gemerkt → „Alle“ → komplett leeren
  await key(c, 'e');
  await click(c, '[data-testid=tool-eraser]');
  await click(c, '[data-testid=clear-page]');
  await waitFor(c, '[data-testid=clear-page-dialog]');
  assert(!(await js<boolean>(c, `document.querySelector('[data-testid=clear-ink]').classList.contains('selected')`)), 'letzte Auswahl gemerkt');
  await click(c, '[data-testid=clear-toggle-all]');
  await click(c, '[data-testid=clear-page-confirm]');
  await sleep(200);
  d = await ds();
  assert(d.strokes === 0 && d.objects === 0 && d.comments === 0, `Seite komplett leer: ${JSON.stringify(d)}`);
  c.steps.push('Seite leeren (alles): Strich, Haftnotiz, Bild und Kommentar entfernt; Rückgängig funktioniert');
};

/** nNotes-Branding + Color Kit in Hell und Dunkel (berechnete CSS-Werte im echten Fenster). */
const brandScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  assert(c.win.getTitle() === 'nNotes', `Fenstertitel „${c.win.getTitle()}“`);
  assert((await js<string>(c, `document.querySelector('.sidebar-brand').textContent.trim()`)) === 'nNotes', 'Seitenleiste zeigt „nNotes“');
  const css = (v: string) => js<string>(c, `getComputedStyle(document.documentElement).getPropertyValue('${v}').trim().toLowerCase()`);
  const bg = (sel: string) => js<string>(c, `getComputedStyle(document.querySelector('${sel}')).backgroundColor`);
  await click(c, '[data-testid=theme-light]');
  assert((await css('--accent')) === '#d92632', `Hell: Akzent Crimson (${await css('--accent')})`);
  assert((await css('--accent-hover')) === '#a81b25', 'Hell: Hover Crimson Dark');
  assert((await bg('.sidebar')) === 'rgb(225, 228, 232)', `Hell: Sidebar Slate 200 (${await bg('.sidebar')})`);
  await screenshot(c, 'nnotes-library-light');
  await click(c, '[data-testid=theme-dark]');
  await sleep(100);
  assert((await css('--accent')) === '#d92632', 'Dunkel: Akzent Crimson');
  assert((await bg('.sidebar')) === 'rgb(31, 36, 42)', `Dunkel: Sidebar Slate 800 (${await bg('.sidebar')})`);
  assert((await css('--bg-base')) === '#12161a', 'Dunkel: App-Hintergrund Slate 900');
  assert((await css('--bg-layer')) === '#32383f', 'Dunkel: Karten Slate 700');
  await screenshot(c, 'nnotes-library-dark');
  await createNotebook(c, 'Farbtest', 'ruled', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(500);
  await screenshot(c, 'nnotes-editor-dark');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await click(c, '[data-testid=theme-light]');
  // Weiß darf nirgends als berechnete Hintergrund- oder Textfarbe der Oberfläche auftauchen
  const whites = await js<string[]>(
    c,
    `[...document.querySelectorAll('body *')].filter((e) => { const s = getComputedStyle(e); return s.backgroundColor === 'rgb(255, 255, 255)' || s.color === 'rgb(255, 255, 255)'; }).map((e) => e.className || e.tagName).slice(0, 5)`,
  );
  assert(whites.length === 0, `kein #FFFFFF in der Oberfläche (${whites.join(', ')})`);
  c.steps.push('nNotes: Titel, Branding und Color Kit (Hell/Dunkel) geprüft, kein Weiß in der Oberfläche');
};

/** Nicht ganz geschlossener Kreis/Ellipse wird vervollständigt; Halbkreis bleibt Freihand. */
const openCircleScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Offene Kreise', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(500);
  const r = await pageRect(c);
  const arcPts = (cx: number, cy: number, rx: number, ry: number, from: number, sweep: number, n = 60): [number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = ((from + (i / n) * sweep) * Math.PI) / 180;
      return [Math.round(cx + Math.cos(a) * rx + Math.sin(i * 1.3) * 1.2), Math.round(cy + Math.sin(a) * ry + Math.cos(i * 1.9) * 1.2)];
    });
  // Formobjekte aus dem gespeicherten Notizbuch lesen (unabhängig von der Darstellung)
  const saved = async () => {
    await sleep(900); // Autosave
    const lib = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'));
    const nb = lib!.notebooks.find((n) => n.title === 'Offene Kreise')!;
    const content = readJsonFile<{ pages: { strokes: unknown[]; objects: { type: string; kind?: string; points?: number[] }[] }[] }>(path.join(c.dataDir, 'notebooks', `${nb.id}.json`));
    return content!.pages[0];
  };

  // 1) Stift + Halten: Kreis nur zu ¾ gezeichnet (270°) → Kreis
  await key(c, 'p');
  const cx = r.x + 180;
  const cy = r.y + 170;
  await dragHold(c, arcPts(cx, cy, 70, 70, 30, 270), 750);
  await waitFor(c, '[data-testid=shape-bar]');
  let pg = await saved();
  const circle = pg.objects.find((o) => o.type === 'shape');
  assert(circle?.kind === 'ellipse', `¾-Kreis (Stift + Halten) → Kreis (${JSON.stringify(pg.objects.map((o) => o.kind))})`);
  const [ccx, ccy, ux, uy, vx, vy] = circle!.points!;
  const ra = Math.hypot(ux - ccx, uy - ccy);
  const rb = Math.hypot(vx - ccx, vy - ccy);
  assert(Math.abs(ra - rb) < 0.5, `als echter Kreis eingerastet (Halbachsen ${ra.toFixed(1)} / ${rb.toFixed(1)})`);
  c.steps.push(`¾-Kreis → Kreis (Radius ${ra.toFixed(0)} pt, vollständig geschlossen)`);
  await key(c, 'Escape');

  // 2) Formen-Werkzeug: Ellipse 2:1 mit Lücke (285°) → Ellipse
  await key(c, 's');
  await dragHold(c, arcPts(r.x + 470, cy, 120, 55, 120, 285, 70), 0);
  pg = await saved();
  const ell = pg.objects.filter((o) => o.type === 'shape')[1];
  assert(ell?.kind === 'ellipse', `offene Ellipse (Formen-Werkzeug) → Ellipse (${JSON.stringify(pg.objects.map((o) => o.kind))})`);
  const [ex, ey, eux, euy, evx, evy] = ell!.points!;
  const ea = Math.hypot(eux - ex, euy - ey);
  const eb = Math.hypot(evx - ex, evy - ey);
  assert(ea / eb > 1.6, `Ellipse bleibt länglich (${ea.toFixed(0)} × ${eb.toFixed(0)})`);
  c.steps.push(`offene Ellipse → Ellipse ${ea.toFixed(0)} × ${eb.toFixed(0)} pt`);

  // 3) Halbkreis mit dem Formen-Werkzeug → bleibt Freihand
  const before = pg.strokes.length;
  await dragHold(c, arcPts(cx, r.y + 400, 70, 70, 180, 180), 0);
  pg = await saved();
  assert(pg.objects.filter((o) => o.type === 'shape').length === 2 && pg.strokes.length === before + 1, 'Halbkreis bleibt Freihandstrich');
  c.steps.push('Halbkreis → Freihand (kein Kreis)');
  await screenshot(c, 'open-circles');
};
/** <select> setzen (React-kompatibel). */
async function selectValue(c: Ctx, selector: string, value: string) {
  await js(
    c,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );
}

/** Neue Papierformate (A3, US Legal) + Sync über einen Cloud-Ordner (Google Drive / iCloud / eigener Ordner). */
const cloudSyncScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  const libJson = () => readJsonFile<{ notebooks: { id: string; title: string; format: string; orientation: string }[] }>(path.join(c.dataDir, 'library.json'))!;

  // 1) Notizbücher in A3 (quer) und US Legal
  for (const [title, fmt, orient] of [['Plakat A3', 'A3', 'landscape'], ['US Legal', 'Legal', 'portrait']] as const) {
    await click(c, '[data-testid=new-menu]');
    await click(c, '[data-testid=ctx-new-notebook]');
    await waitFor(c, '[data-testid=new-notebook-dialog]');
    await setInput(c, '[data-testid=notebook-title]', title);
    const options = await js<string[]>(c, `[...document.querySelectorAll('[data-testid=format] option')].map((o) => o.value)`);
    assert(options.length === 11 && options.includes('A3') && options.includes('Tabloid'), `11 Formate zur Auswahl (${options.join(', ')})`);
    await selectValue(c, '[data-testid=format]', fmt);
    // Dialog merkt sich die letzte Ausrichtung → immer ausdrücklich wählen
    await click(c, `[data-testid=orientation] button:nth-child(${orient === 'landscape' ? 2 : 1})`);
    if (title === 'Plakat A3') await screenshot(c, 'format-a3-dialog');
    await click(c, '[data-testid=create-notebook]');
    await waitFor(c, '[data-page="0"]');
    await sleep(400);
    const ratio = await js<number>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return r.width / r.height; })()`);
    const want = fmt === 'A3' ? 420 / 297 : 8.5 / 14;
    assert(Math.abs(ratio - want) < 0.01, `${title}: Seitenverhältnis ${ratio.toFixed(3)} (erwartet ${want.toFixed(3)})`);
    await click(c, '[data-testid=editor-back]');
    await waitFor(c, '[data-testid=library]');
  }
  await sleep(500);
  const nbs = libJson().notebooks;
  assert(nbs.find((n) => n.title === 'Plakat A3')?.format === 'A3' && nbs.find((n) => n.title === 'US Legal')?.format === 'Legal', 'Format in library.json gespeichert');
  c.steps.push('Papierformate: A3 quer und US Legal angelegt, Seitenverhältnisse korrekt');

  // 2) Sync-Dialog: Anbieter „Google Drive“, Ordner = simuliertes Google-Drive-Verzeichnis
  const drive = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-gdrive-'));
  await click(c, '[data-testid=open-sync-settings]');
  await waitFor(c, '[data-testid=sync-settings]');
  for (const p of ['nextcloud', 'gdrive', 'icloud', 'folder', 'webdav']) assert((await count(c, `[data-testid=sync-provider-${p}]`)) === 1, `Anbieter ${p} wählbar`);
  await click(c, '[data-testid=sync-provider-gdrive]');
  await waitUntil(c, `!!document.querySelector('[data-testid=sync-suggestions]')`, 'Cloud-Ordner gesucht');
  await setInput(c, '[data-testid=sync-local-path]', drive);
  await click(c, '[data-testid=sync-test]');
  await waitFor(c, '[data-testid=sync-test-result].ok', 10000);
  await screenshot(c, 'sync-gdrive');
  await click(c, '[data-testid=sync-save-run]');
  const nbDir = path.join(drive, BRAND.syncFolder, 'notebooks');
  await waitUntil(c, `document.querySelector('[data-testid=sync-indicator]')?.classList.contains('sync-idle')`, 'Sync abgeschlossen', 15000);
  const files = fs.existsSync(nbDir) ? fs.readdirSync(nbDir) : [];
  // (im Gesamtlauf liegen auch Notizbücher früherer Szenarien in der Bibliothek)
  const ids = libJson().notebooks.map((n) => `${n.id}.json`);
  assert(ids.length >= 2 && ids.every((f) => files.includes(f)), `alle ${ids.length} Notizbücher im Google-Drive-Ordner (${files.length} Dateien)`);
  c.steps.push(`Google-Drive-Sync: ${files.length} Notizbücher nach ${nbDir}`);

  // 3) Anzeige nennt das Ziel; zweites „Gerät“ legt im Ordner ein Notizbuch ab → kommt beim nächsten Sync an
  await click(c, '[data-testid=sync-indicator]');
  await waitFor(c, '[data-testid=sync-target]');
  const line = await js<string>(c, `document.querySelector('[data-testid=sync-target]').textContent`);
  assert(line.includes('Google Drive') && line.includes(drive), `Statusanzeige nennt Google Drive + Pfad (${line})`);
  const other = JSON.parse(fs.readFileSync(path.join(nbDir, ids[0]), 'utf8'));
  other.meta = { ...other.meta, id: 'vomanderengeraet', title: 'Vom anderen PC' };
  other.content = { ...other.content, id: 'vomanderengeraet' };
  fs.writeFileSync(path.join(nbDir, 'vomanderengeraet.json'), JSON.stringify(other));
  await click(c, '[data-testid=sync-now]');
  await waitUntil(c, `[...document.querySelectorAll('[data-testid=item-notebook]')].some((e) => e.textContent.includes('Vom anderen PC'))`, 'Notizbuch vom anderen Gerät angekommen', 15000);
  c.steps.push('Notizbuch eines anderen Geräts aus dem Google-Drive-Ordner übernommen');
  await key(c, 'Escape');
  fs.rmSync(drive, { recursive: true, force: true });
};

/** Geöffnete Dokumente als Tabs + zuletzt angesehene Seite merken (auch nach Neustart). */
const tabsScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await js(c, `localStorage.removeItem('pw.tabs')`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  const indicator = () => js<string>(c, `document.querySelector('[data-testid=page-indicator]')?.textContent ?? ''`);
  const clickTab = (title: string, sel = '') =>
    js(c, `[...document.querySelectorAll('[data-testid=doc-tab]')].find((e) => e.textContent.includes(${JSON.stringify(title)}))${sel ? `.querySelector('${sel}')` : ''}.click()`);

  // Dokument 1 mit 4 Seiten, auf eine hintere Seite blättern
  await createNotebook(c, 'Tab Eins', 'squared', false);
  await waitFor(c, '[data-testid=editor]');
  for (let i = 0; i < 3; i++) {
    await click(c, '[data-testid=toolbar-add-page]');
    await sleep(250);
  }
  await waitUntil(c, `(document.querySelector('[data-testid=page-indicator]')?.textContent ?? '').includes('von 4')`, '4 Seiten');
  await sleep(900);
  const remembered = await indicator();
  assert(!remembered.startsWith('Seite 1 '), `hintere Seite angezeigt (${remembered})`);
  assert((await count(c, '[data-testid=doc-tab]')) === 1, 'auch bei einem Dokument steht der Tab oben (zum Schließen)');

  // Zurück: Dokument bleibt als Tab offen
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  assert((await count(c, '[data-testid=doc-tab]')) === 1, 'Bibliothek zeigt den offenen Tab');

  // Dokument 2 öffnen → zwei Tabs oben in der Leiste
  await createNotebook(c, 'Tab Zwei', 'squared', false);
  await waitFor(c, '[data-testid=editor]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=doc-tab]').length === 2`, 'zwei Tabs im Editor');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=doc-tab].active')?.textContent.includes('Tab Zwei')`), 'Tab Zwei aktiv');
  await screenshot(c, 'tabs-editor');

  // Zurück zu Dokument 1 → gleiche Seite wie vorher
  await clickTab('Tab Eins');
  await waitUntil(c, `document.querySelector('[data-testid=doc-tab].active')?.textContent.includes('Tab Eins')`, 'Tab Eins aktiv');
  await waitUntil(c, `(document.querySelector('[data-testid=page-indicator]')?.textContent ?? '') === ${JSON.stringify(remembered)}`, `Seite gemerkt (${remembered})`);
  c.steps.push(`Tabwechsel: „${remembered}“ wiederhergestellt`);

  // Aktiven Tab schließen → Nachbar wird angezeigt, Tableiste verschwindet
  await clickTab('Tab Eins', '[data-testid=doc-tab-close]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=doc-tab]').length === 1 && document.querySelector('[data-testid=doc-tab].active')?.textContent.includes('Tab Zwei')`, 'Tab geschlossen, Tab Zwei angezeigt');

  // Nach Neustart: Tab-Liste und Seite bleiben erhalten
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=doc-tab]').length === 1`, 'Tab nach Neustart noch offen');
  await js(c, `[...document.querySelectorAll('[data-testid=item-notebook]')].find((e) => e.textContent.includes('Tab Eins')).querySelector('[data-testid=item-open]').click()`);
  await waitFor(c, '[data-testid=editor]');
  await waitUntil(c, `(document.querySelector('[data-testid=page-indicator]')?.textContent ?? '') === ${JSON.stringify(remembered)}`, 'Seite nach Neustart gemerkt');
  await waitUntil(c, `document.querySelectorAll('[data-testid=doc-tab]').length === 2`, 'wieder zwei Tabs');
  c.steps.push('Tabs + zuletzt angesehene Seite überstehen Neustart');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/** Schnellstifte, frei einstellbare Stärke, Lesezeichen und Haftnotiz-Vorlagen (Ziehen auf Seite und Notiz). */
const werkzeugeScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await js(c, `['pw.tools.v3', 'pw.stickyTemplates'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Werkzeuge', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  const tools = () => js<{ tool: string; pen: { style: string; colors: string[]; colorIndex: number; widths: number[]; widthIndex: number }; highlighter: { colors: string[]; colorIndex: number; widths: number[]; widthIndex: number }; presets: { tool: string; style: string; color: string; width: number }[] }>(c, `JSON.parse(localStorage.getItem('pw.tools.v3'))`);
  const dataset = (k: string) => js<string>(c, `document.querySelector('[data-testid=editor]').dataset.${k}`);
  const nbId = (readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!.notebooks.find((n) => n.title === 'Werkzeuge'))!.id;
  const nbFile = () => readJsonFile<{ pages: { bookmark?: boolean; objects: { type: string; sticky?: boolean; text: string; background: string | null; cx: number; cy: number }[] }[] }>(path.join(c.dataDir, 'notebooks', `${nbId}.json`))!;
  const center = (sel: string) => js<[number, number]>(c, `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
  const dragFromTo = async (from: [number, number], to: [number, number]) => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) pts.push([Math.round(from[0] + ((to[0] - from[0]) * i) / 12), Math.round(from[1] + ((to[1] - from[1]) * i) / 12)]);
    await drag(c, pts);
    await sleep(200);
  };

  // ---- 8 Schnellstifte
  assert((await count(c, '[data-testid^=pen-preset-]')) === 8, '8 Schnellstifte in der Werkzeugleiste');
  await click(c, '[data-testid=pen-preset-6]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.tool === 'highlighter'`, 'Schnellstift 7 → Textmarker');
  let s = await tools();
  assert(s.highlighter.colors[s.highlighter.colorIndex] === s.presets[6].color && s.highlighter.widths[s.highlighter.widthIndex] === s.presets[6].width, 'Farbe + Stärke des Schnellstifts übernommen');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=pen-preset-6]').classList.contains('active')`), 'Schnellstift als aktiv markiert');
  await click(c, '[data-testid=pen-preset-2]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.tool === 'pen'`, 'Schnellstift 3 → Stift');
  s = await tools();
  assert(s.pen.style === 'ballpoint' && s.pen.colors[s.pen.colorIndex] === s.presets[2].color, 'Kugelschreiber rot mit einem Klick');
  c.steps.push('Schnellstifte: ein Klick wechselt Werkzeug, Stifttyp, Farbe und Stärke');

  // ---- Stärke frei einstellen (aktiven Stärke-Slot erneut klicken)
  const wi = s.pen.widthIndex;
  await click(c, `[data-testid=width-${wi}]`);
  await waitFor(c, '[data-testid=width-popover]');
  await setInput(c, '[data-testid=width-slider]', '7.5');
  await sleep(150);
  s = await tools();
  assert(s.pen.widths[wi] === 7.5, `Stärke auf 7,5 pt gesetzt (${s.pen.widths[wi]})`);
  await screenshot(c, 'werkzeuge-staerke');
  await key(c, 'Escape');
  // aktuellen Stift (7,5 pt) per Rechtsklick auf Platz 8 speichern
  await contextMenu(c, '[data-testid=pen-preset-7]');
  await sleep(150);
  s = await tools();
  assert(s.presets[7].tool === 'pen' && s.presets[7].width === 7.5, `Schnellstift 8 gespeichert (${JSON.stringify(s.presets[7])})`);
  c.steps.push('Stärke per Schieberegler (7,5 pt) und als Schnellstift 8 gespeichert');

  // ---- Lesezeichen
  await click(c, '[data-testid=toolbar-add-page]');
  await sleep(200);
  await click(c, '[data-testid=toolbar-add-page]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=thumb]').length === 3`, '3 Seiten');
  await js(c, `document.querySelectorAll('[data-testid=thumb-bookmark]')[0].click()`);
  await js(c, `document.querySelectorAll('[data-testid=thumb-bookmark]')[2].click()`);
  await waitUntil(c, `document.querySelectorAll('.thumb.bookmarked').length === 2`, '2 Lesezeichen in der Seitenleiste');
  await click(c, '[data-testid=thumbs-bookmark-filter]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=thumb]').length === 2`, 'Filter zeigt nur Seiten mit Lesezeichen');
  await screenshot(c, 'werkzeuge-lesezeichen');
  await click(c, '[data-testid=thumbs-bookmark-filter]');
  await waitUntil(c, `document.querySelectorAll('[data-testid=thumb]').length === 3`, 'Filter aus');
  await sleep(900);
  assert(nbFile().pages.map((p) => !!p.bookmark).join() === 'true,false,true', `Lesezeichen gespeichert (${nbFile().pages.map((p) => !!p.bookmark).join()})`);
  c.steps.push('Lesezeichen: Seiten 1 und 3 markiert, Filter, im Notizbuch gespeichert');
  await js(c, `document.querySelector('[data-thumb="0"] .thumb-page').click()`);
  await sleep(500);

  // ---- Haftnotiz-Vorlagen
  await click(c, '[data-testid=tool-sticky]');
  await waitFor(c, '[data-testid=sticky-templates]');
  assert((await count(c, '[data-testid=sticky-template]')) >= 8, 'Vorlagen links neben dem Papier');
  const objectsBefore = Number(await dataset('objects'));
  const page0 = await js<{ x: number; y: number; w: number; h: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const target: [number, number] = [Math.round(page0.x + page0.w * 0.55), Math.round(Math.max(page0.y, 140) + 160)];
  await dragFromTo(await center('[data-sticky-template=todo]'), target);
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === ${objectsBefore + 1}`, 'Vorlage „To-do“ auf die Seite gezogen → neue Haftnotiz');
  await screenshot(c, 'werkzeuge-vorlage-gezogen');
  // „Wichtig“ auf dieselbe Notiz ziehen → Farbe + Text übernommen, keine neue Notiz
  await dragFromTo(await center('[data-sticky-template=important]'), target);
  await sleep(900);
  assert(Number(await dataset('objects')) === objectsBefore + 1, 'auf eine Notiz gezogen: keine zusätzliche Notiz');
  const note = nbFile().pages[0].objects.find((o) => o.sticky)!;
  assert(note.background?.toUpperCase() === '#D92632' && note.text.includes('To-do') && note.text.includes('Wichtig'), `Vorlage auf Notiz angewendet (${JSON.stringify({ bg: note.background, text: note.text })})`);
  // Antippen = Notiz in der Mitte
  await click(c, '[data-sticky-template=question]');
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === ${objectsBefore + 2}`, 'Vorlage antippen → neue Notiz');
  c.steps.push('Haftnotiz-Vorlagen: auf Seite ziehen, auf Notiz ziehen (Farbe + Text), antippen');
  // eigene Vorlage aus der bearbeiteten Notiz
  c.wc.sendInputEvent({ type: 'mouseDown', x: target[0], y: target[1], button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: target[0], y: target[1], button: 'left', clickCount: 1 });
  await waitUntil(c, `!document.querySelector('[data-testid=sticky-template-save]').disabled`, 'Notiz in Bearbeitung → „Als Vorlage“ möglich');
  const nTpl = await count(c, '[data-testid=sticky-template]');
  await js(c, `document.querySelector('[data-testid=sticky-template-save]').click()`);
  await waitUntil(c, `document.querySelectorAll('[data-testid=sticky-template]').length === ${nTpl + 1}`, 'eigene Vorlage gespeichert');
  await screenshot(c, 'werkzeuge-vorlagen');
  await js(c, `document.querySelector('[data-testid=sticky-template-delete]').click()`);
  await waitUntil(c, `document.querySelectorAll('[data-testid=sticky-template]').length === ${nTpl}`, 'eigene Vorlage gelöscht');
  await key(c, 'Escape');
  c.steps.push('Eigene Vorlage aus einer Notiz gespeichert und wieder gelöscht');

  // ---- Handschrift auf der Haftnotiz (Stift), danach Farbe + Schriftart der Notiz ändern
  const stickyNote = () => nbFile().pages[0].objects.find((o) => o.sticky && o.text.includes('Wichtig')) as unknown as { ink?: unknown[]; background: string; font: string };
  const pageStrokeCount = () => readJsonFile<{ pages: { strokes: unknown[] }[] }>(path.join(c.dataDir, 'notebooks', `${nbId}.json`))!.pages[0].strokes.length;
  const strokesBefore = pageStrokeCount();
  await click(c, '[data-testid=pen-preset-0]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.tool === 'pen'`, 'Stift gewählt');
  await drag(c, [target, [target[0] + 15, target[1] + 8], [target[0] + 30, target[1] + 4], [target[0] + 45, target[1] + 12]]);
  await sleep(900);
  const pageStrokes = pageStrokeCount();
  assert(pageStrokes === strokesBefore && (stickyNote().ink?.length ?? 0) === 1, `Strich gehört zur Notiz (Seite ${pageStrokes}, Notiz ${stickyNote().ink?.length ?? 0})`);
  await screenshot(c, 'werkzeuge-notiz-handschrift');
  c.steps.push('Handschrift auf der Haftnotiz: Strich liegt auf der Notiz und gehört zu ihr');

  await click(c, '[data-testid=tool-sticky]');
  c.wc.sendInputEvent({ type: 'mouseDown', x: target[0], y: target[1] + 40, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: target[0], y: target[1] + 40, button: 'left', clickCount: 1 });
  await waitFor(c, '[data-testid=text-editor]');
  await click(c, '[data-testid=sticky-color-C5CBD3]');
  await sleep(150);
  await selectValue(c, '[data-testid=sticky-font]', 'serif');
  await sleep(900);
  // angetippt wurde die oberste Notiz an der Stelle → genau eine Notiz trägt jetzt Slate 300 + Georgia
  const styled = (nbFile().pages[0].objects as unknown as { sticky?: boolean; background: string; font: string }[]).filter((o) => o.sticky && o.background.toUpperCase() === '#C5CBD3' && o.font === 'serif');
  assert(styled.length === 1, `Farbe + Schriftart der bearbeiteten Notiz geändert (${styled.length})`);
  c.steps.push('Haftnotiz: Farbe und Schriftart (Tastatur) der bearbeiteten Notiz geändert');
  await screenshot(c, 'werkzeuge-notiz-stil');
  await key(c, 'Escape');

  // ---- Alle Seiten des Dokuments leeren (Mehr-Menü → Dialog mit Umfang „Alle Seiten“) → Rückgängig
  await click(c, '[data-testid=tool-pen]');
  await drag(c, [[target[0], target[1] + 300], [target[0] + 60, target[1] + 320], [target[0] + 120, target[1] + 310]]);
  await sleep(300);
  await click(c, '[data-testid=more-menu]');
  await click(c, '[data-testid=ctx-doc-clear]');
  await waitFor(c, '[data-testid=clear-page-dialog]');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=clear-page-dialog]').textContent.includes('Alle Seiten leeren')`), 'Dialog „Alle Seiten leeren“');
  await screenshot(c, 'werkzeuge-alle-seiten-leeren');
  await click(c, '[data-testid=clear-page-confirm]');
  await sleep(900);
  const cleared = nbFile().pages;
  assert(cleared.length === 3 && cleared.every((p) => p.objects.length === 0) && pageStrokeCount() === 0, 'alle Seiten leer, Seiten bleiben erhalten');
  assert(cleared.map((p) => !!p.bookmark).join() === 'true,false,true', 'Lesezeichen bleiben');
  await key(c, 'z', ['control']);
  await sleep(900);
  assert(nbFile().pages[0].objects.length > 0, 'Rückgängig stellt alles wieder her');
  c.steps.push('Alle Seiten leeren: 3 Seiten geleert (Lesezeichen bleiben), Rückgängig stellt wieder her');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/** Rechteck + Text gruppieren, Haftnotiz-Größe (Griff) und -Deckkraft, Vorlagenfarbe, lesbare Schnellstifte. */
const gruppenScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await js(c, `['pw.tools.v3', 'pw.stickyTemplateColors'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Gruppen', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  const nbId = (readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!.notebooks.find((n) => n.title === 'Gruppen'))!.id;
  type Obj = { id: string; type: string; sticky?: boolean; groupId?: string; w: number; h: number; opacity?: number; text?: string };
  const objs = () => readJsonFile<{ pages: { objects: Obj[] }[] }>(path.join(c.dataDir, 'notebooks', `${nbId}.json`))!.pages[0].objects;
  const r = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; })()`);
  const cx = r.x + 260;
  const cy = r.y + 260;

  // ---- Schnellstifte mit Papierfläche
  assert((await count(c, '.pen-preset-paper')) === 8, 'jeder Schnellstift hat eine Papierfläche als Hintergrund');

  // ---- Rechteck (Formen-Werkzeug) + Text darin
  await key(c, 's');
  const rect: [number, number][] = [];
  const corners: [number, number][] = [[cx - 120, cy - 60], [cx + 120, cy - 60], [cx + 120, cy + 60], [cx - 120, cy + 60], [cx - 120, cy - 60]];
  for (let s = 0; s < 4; s++) for (let i = 0; i < 20; i++) rect.push([Math.round(corners[s][0] + ((corners[s + 1][0] - corners[s][0]) * i) / 20), Math.round(corners[s][1] + ((corners[s + 1][1] - corners[s][1]) * i) / 20)]);
  rect.push(corners[0]);
  await dragHold(c, rect, 0);
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === 1`, 'Rechteck eingerastet');
  await key(c, 'Escape');
  await key(c, 't');
  c.wc.sendInputEvent({ type: 'mouseDown', x: cx - 90, y: cy - 15, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: cx - 90, y: cy - 15, button: 'left', clickCount: 1 });
  await waitFor(c, '[data-testid=text-editor]');
  await setInput(c, '[data-testid=text-editor]', 'Im Rechteck');
  await key(c, 'Escape');
  await sleep(300);
  await waitUntil(c, `Number(document.querySelector('[data-testid=editor]').dataset.objects) === 2`, 'Text im Rechteck');

  // ---- beide per Auswahlrahmen wählen → Gruppieren
  await key(c, 'v');
  await drag(c, [[cx - 160, cy - 100], [cx, cy], [cx + 160, cy + 100]]);
  await waitFor(c, '[data-testid=sel-group]');
  await click(c, '[data-testid=sel-group]');
  await sleep(900);
  const g = objs();
  assert(g.length === 2 && !!g[0].groupId && g[0].groupId === g[1].groupId, `Rechteck + Text gruppiert (${JSON.stringify(g.map((o) => o.groupId))})`);
  assert((await count(c, '[data-testid=sel-ungroup]')) === 1 && (await count(c, '[data-testid=sel-group]')) === 0, 'Leiste bietet jetzt „Gruppierung aufheben“');
  await screenshot(c, 'gruppe-ausgewaehlt');
  // Klick daneben, dann nur den Rechteckrand antippen → ganze Gruppe ausgewählt → verschieben bewegt beide
  c.wc.sendInputEvent({ type: 'mouseDown', x: cx + 230, y: cy + 230, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: cx + 230, y: cy + 230, button: 'left', clickCount: 1 });
  await sleep(200);
  await drag(c, [[cx + 120, cy], [cx + 140, cy + 20], [cx + 160, cy + 40]]);
  await sleep(900);
  await waitFor(c, '[data-testid=sel-ungroup]');
  c.steps.push('Gruppieren: Rechteck + Text, Antippen eines Teils wählt und verschiebt die ganze Gruppe');
  await click(c, '[data-testid=sel-ungroup]');
  await sleep(900);
  assert(objs().every((o) => !o.groupId), 'Gruppierung aufgehoben');
  await key(c, 'g', ['control']); // Auswahl (beide) per Strg+G wieder gruppieren
  await sleep(900);
  assert(new Set(objs().map((o) => o.groupId)).size === 1 && !!objs()[0].groupId, 'Strg+G gruppiert erneut');
  c.steps.push('Gruppierung aufheben + Strg+G');
  await key(c, 'Escape');

  // ---- Haftnotiz: Größe per Griff, Deckkraft
  await key(c, 'n');
  await waitFor(c, '[data-testid=sticky-templates]');
  c.wc.sendInputEvent({ type: 'mouseDown', x: cx + 330, y: cy - 150, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: cx + 330, y: cy - 150, button: 'left', clickCount: 1 });
  await waitFor(c, '[data-testid=sticky-resize]');
  const grip = await js<[number, number]>(c, `(() => { const r = document.querySelector('[data-testid=sticky-resize]').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
  await drag(c, [grip, [grip[0] + 40, grip[1] + 20], [grip[0] + 90, grip[1] + 50]]);
  await sleep(200);
  assert((await count(c, '[data-testid=text-editor]')) === 1, 'Notiz bleibt beim Größe-Ändern in Bearbeitung');
  await setInput(c, '[data-testid=text-editor]', 'Größer');
  await setInput(c, '[data-testid=sticky-opacity]', '40');
  await sleep(200);
  await key(c, 'Escape');
  await sleep(900);
  const note = objs().find((o) => o.sticky)!;
  const zoomNow = await js<number>(c, `parseInt(document.querySelector('[data-testid=zoom-label]').textContent, 10) / 100`);
  assert(note.w > 170 + 40 / zoomNow && note.h > 170 + 20 / zoomNow, `Notiz größer gezogen (${Math.round(note.w)} × ${Math.round(note.h)} pt)`);
  assert(Math.abs((note.opacity ?? 1) - 0.4) < 0.001 && note.text === 'Größer', `Deckkraft 40 % gespeichert (${note.opacity})`);
  await screenshot(c, 'notiz-groesse-deckkraft');
  c.steps.push(`Haftnotiz: per Griff auf ${Math.round(note.w)} × ${Math.round(note.h)} pt vergrößert, Deckkraft 40 %`);

  // ---- Handschrift auf der Notiz bleibt beim Skalieren mit „Auswählen“ gleich groß
  type Note = Obj & { cx: number; cy: number; size: number; ink?: { width: number; points: number[] }[] };
  const inkNote = () => objs().find((o) => o.sticky) as Note;
  const toScreen = (x: number, y: number): [number, number] => [Math.round(r.x + x * zoomNow), Math.round(r.y + y * zoomNow)];
  const n0 = inkNote();
  const [ix, iy] = toScreen(n0.cx - n0.w / 4, n0.cy);
  await click(c, '[data-testid=pen-preset-0]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.tool === 'pen'`, 'Stift gewählt');
  await drag(c, [[ix, iy], [ix + 15, iy + 12], [ix + 30, iy - 6], [ix + 45, iy + 10]]);
  await sleep(900);
  const before = inkNote();
  assert(before.ink?.length === 1, 'Strich gehört zur Notiz');
  await key(c, 'v');
  const [mx, my] = toScreen(before.cx, before.cy);
  c.wc.sendInputEvent({ type: 'mouseDown', x: mx, y: my, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: mx, y: my, button: 'left', clickCount: 1 });
  await sleep(500);
  const corner = toScreen(before.cx + before.w / 2, before.cy + before.h / 2);
  await drag(c, [corner, [corner[0] - 20, corner[1] - 18], [corner[0] - 45, corner[1] - 40]]);
  await sleep(900);
  const after = inkNote();
  assert(after.w < before.w - 15, `Notiz skaliert (${Math.round(before.w)} → ${Math.round(after.w)} pt)`);
  const fromCorner = (o: Note) => o.ink![0].points.map((v, i) => (i % 3 === 0 ? v + o.w / 2 : i % 3 === 1 ? v + o.h / 2 : v));
  const b = fromCorner(before);
  assert(after.ink![0].width === before.ink![0].width && fromCorner(after).every((v, i) => Math.abs(v - b[i]) < 0.01), 'Handschrift unverändert groß und an derselben Stelle');
  await screenshot(c, 'notiz-skaliert-handschrift');
  c.steps.push(`Haftnotiz skaliert (${Math.round(before.w)} → ${Math.round(after.w)} pt): Handschrift bleibt gleich groß`);
  await key(c, 'Escape');
  await key(c, 'n');
  await waitFor(c, '[data-testid=sticky-templates]');

  // ---- Vorlagenfarbe ändern
  await js(c, `document.querySelector('[data-sticky-template=todo]').parentElement.querySelector('[data-testid=sticky-template-color]').click()`);
  await waitFor(c, '[data-testid=sticky-template-color-popover]');
  await click(c, '[data-testid=sticky-template-swatch-D92632]');
  await waitUntil(c, `getComputedStyle(document.querySelector('[data-sticky-template=todo]')).backgroundColor === 'rgb(217, 38, 50)'`, 'Vorlage „To-do“ ist jetzt rot');
  assert(JSON.parse((await js<string>(c, `localStorage.getItem('pw.stickyTemplateColors')`)) || '{}').todo === '#D92632', 'Vorlagenfarbe gespeichert');
  await screenshot(c, 'vorlage-farbe');
  c.steps.push('Vorlagenfarbe per Farb-Button geändert und gespeichert');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/** Vollbild: Knopf in Bibliothek und Editor, F11, Menüpunkt; Titelleiste ohne Platz für Fensterknöpfe. */
const vollbildScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  const isFs = () => c.win.isFullScreen();
  const waitFs = async (want: boolean, what: string) => {
    for (let i = 0; i < 40 && isFs() !== want; i++) await sleep(100);
    assert(isFs() === want, what);
    await waitUntil(c, `document.documentElement.dataset.fullscreen === '${want ? '1' : '0'}'`, `${what} (Oberfläche)`);
  };
  await click(c, '[data-testid=fullscreen-toggle]');
  await waitFs(true, 'Bibliothek: Knopf schaltet Vollbild ein');
  const pad = await js<string>(c, `getComputedStyle(document.querySelector('.topbar')).paddingRight`);
  assert(parseFloat(pad) < 40, `kein Platz mehr für Fensterknöpfe reserviert (${pad})`);
  await screenshot(c, 'vollbild-bibliothek');
  await key(c, 'F11');
  await waitFs(false, 'F11 beendet Vollbild');
  // im Editor = Präsentation: nur Folie, Zeichenleiste und zwei Pfeile
  await js(c, `localStorage.removeItem('pw.tools.v3')`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Vollbild', 'blank', false);
  await waitFor(c, '[data-testid=editor]');
  for (let i = 0; i < 2; i++) await click(c, '[data-testid=toolbar-add-page]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.pages === '3'`, '3 Seiten');
  await js(c, `document.querySelector('[data-testid=stage]').scrollTop = 0`);
  await sleep(500);
  const zoomBefore = await js<string>(c, `document.querySelector('.stage').dataset.zoom`);
  assert((await count(c, '[data-testid=slide-nav]')) === 0, 'Pfeile nur im Vollbild');
  await key(c, 'F11');
  await waitFs(true, 'Editor: F11 schaltet Vollbild ein');
  await sleep(600);
  const shown = (s: string) => js<boolean>(c, `[...document.querySelectorAll(${JSON.stringify(s)})].some((e) => e.getClientRects().length > 0)`);
  for (const s of ['.editor-nav', '.editor > .toolbar', '.thumbs', '[data-testid=comments-panel]', '[data-testid=sticky-templates]']) assert(!(await shown(s)), `im Vollbild ausgeblendet: ${s}`);
  assert((await shown('[data-testid=tool-dock]')) && (await shown('[data-testid=tool-sticky]')) && (await shown('[data-testid=tool-laser]')), 'Zeichenleiste bleibt');
  const slide = () =>
    js<{ pages: string[]; fits: boolean; fills: boolean }>(
      c,
      `(() => { const p = [...document.querySelectorAll('[data-testid=page]')]; const r = p[0].getBoundingClientRect(); const w = innerWidth, h = innerHeight;
        return { pages: p.map((e) => e.dataset.page), fits: r.left >= -1 && r.top >= -1 && r.right <= w + 1 && r.bottom <= h + 1, fills: Math.abs(r.width - w) < 2 || Math.abs(r.height - h) < 2 }; })()`,
    );
  const expectSlide = async (n: number) => {
    await waitUntil(c, `document.querySelectorAll('[data-testid=page]').length === 1 && document.querySelector('[data-testid=page]').dataset.page === '${n}'`, `Folie ${n + 1}`);
    await sleep(200);
    const s = await slide();
    assert(s.fits && s.fills, `Folie ${n + 1} füllt den Bildschirm (${JSON.stringify(s)})`);
  };
  await expectSlide(0);
  assert(await js<boolean>(c, `document.querySelector('[data-testid=slide-prev]').disabled`), 'erste Folie: Zurück gesperrt');
  await click(c, '[data-testid=slide-next]');
  await expectSlide(1);
  // Zeichnen landet auf der gezeigten Folie
  await key(c, 'p');
  const mid = await js<[number, number]>(c, `[Math.round(innerWidth / 2), Math.round(innerHeight / 2)]`);
  await drag(c, [mid, [mid[0] + 40, mid[1] + 30], [mid[0] + 90, mid[1] - 20]]);
  await sleep(900);
  await screenshot(c, 'vollbild-editor');
  const fsId = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!.notebooks.find((n) => n.title === 'Vollbild')!.id;
  const strokes = readJsonFile<{ pages: { strokes: unknown[] }[] }>(path.join(c.dataDir, 'notebooks', `${fsId}.json`))!.pages.map((p) => p.strokes.length);
  assert(strokes.join() === '0,1,0', `Strich auf Folie 2 (${strokes})`);
  // Rückgängig und Auswählen in der Zeichenleiste
  const ds = (k: string) => js<string>(c, `document.querySelector('[data-testid=editor]').dataset.${k}`);
  await click(c, '[data-testid=dock-undo]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.strokes === '0'`, 'Rückgängig in der Zeichenleiste');
  await click(c, '[data-testid=dock-select]');
  assert((await ds('tool')) === 'select', 'Auswählen in der Zeichenleiste');
  await click(c, '[data-testid=dock-select]');
  assert((await ds('tool')) === 'pen', 'erneut tippen: zurück zum vorherigen Werkzeug');
  await key(c, 'Right');
  await expectSlide(2);
  assert(await js<boolean>(c, `document.querySelector('[data-testid=slide-next]').disabled`), 'letzte Folie: Weiter gesperrt');
  await key(c, 'PageUp');
  await expectSlide(1);
  await click(c, '[data-testid=slide-prev]');
  await expectSlide(0);
  await click(c, '[data-testid=slide-next]');
  await expectSlide(1);
  c.steps.push('Vollbild: eine Folie bildschirmfüllend, nur Zeichenleiste und Pfeile; Blättern per Pfeil und Tastatur');
  await click(c, '[data-testid=slide-exit]');
  await waitFs(false, 'Knopf in der Zeichenleiste beendet Vollbild');
  assert((await count(c, '[data-testid=dock-undo]')) === 0, 'Zusatzknöpfe nur im Vollbild');
  await waitUntil(c, `document.querySelector('.stage').dataset.zoom === '${zoomBefore}' && document.querySelector('[data-testid=page-indicator]').textContent.includes('2')`, 'danach: alter Zoom, zuletzt gezeigte Seite');
  assert((await shown('.editor-nav')) && (await shown('.editor > .toolbar')), 'Leisten wieder da');
  await key(c, 'F11');
  await waitFs(true, 'erneut Vollbild');
  await sleep(300);
  await key(c, 'Escape');
  await waitFs(false, 'Esc beendet Vollbild');
  c.steps.push('Vollbild beenden: Knopf, Esc, F11; Seite und Zoom bleiben');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/**
 * Scroll-Leistung (Messung, kein Funktionstest): Dokument mit 8 Seiten voller Handschrift, Haftnotizen und Text,
 * dann 180 Bildschirmframes lang scrollen. Gemessen wird der Abstand der Bildschirmframes (60 Hz = 16,7 ms).
 * Für Surface-ähnliche Bedingungen mit --force-device-scale-factor=2 starten.
 */
const scrollPerfScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Scrolltest', 'ruled');
  const lib = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!;
  const id = lib.notebooks.find((n) => n.title === 'Scrolltest')!.id;
  // 8 Seiten × 260 Striche (je ~60 Punkte, wie Handschrift) + Haftnotiz + Text
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pages = Array.from({ length: 8 }, (_, pi) => {
    const strokes = Array.from({ length: 260 }, (_, si) => {
      const x0 = 40 + (si % 13) * 40;
      const y0 = 60 + Math.floor(si / 13) * 38;
      const pts: number[] = [];
      for (let k = 0; k < 60; k++) pts.push(x0 + k * 0.55 + Math.sin(k / 3 + si) * 6, y0 + Math.cos(k / 2.5 + si) * 7 + rnd() * 2, 0.4 + rnd() * 0.4);
      return { id: `s${pi}-${si}`, tool: 'pen', penStyle: 'fountain', color: si % 5 === 0 ? '#CC0000' : '#0C0C0C', width: 1.6, points: pts };
    });
    const objects = [
      { id: `n${pi}`, type: 'text', sticky: true, cx: 420, cy: 700, w: 170, h: 170, rotation: 3, text: 'Notiz\nmit Text', font: 'hand', size: 17, color: '#0C0C0C', background: '#D9D9D9', align: 'left' },
      { id: `t${pi}`, type: 'text', cx: 200, cy: 760, w: 260, h: 60, rotation: 0, text: 'Ein längerer Text, der umbrochen werden muss, damit Layout etwas kostet.', font: 'sans', size: 14, color: '#0C0C0C', background: null, align: 'left' },
    ];
    // RP_SCROLL_EMPTY=1: gleiches Dokument ohne Inhalt (Vergleich: Kosten ohne Tinte)
    return process.env.RP_SCROLL_EMPTY ? { id: `p${pi}`, template: 'ruled', strokes: [], objects: [], comments: [] } : { id: `p${pi}`, template: 'ruled', strokes, objects, comments: [] };
  });
  fs.writeFileSync(path.join(c.dataDir, 'notebooks', `${id}.json`), JSON.stringify({ version: 1, id, pages }));
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await js(c, `[...document.querySelectorAll('[data-testid=item-notebook]')].find((e) => e.textContent.includes('Scrolltest')).querySelector('[data-testid=item-open]').click()`);
  await waitFor(c, '[data-page="7"]');
  await sleep(1500);
  // Schwächere Geräte nachstellen (z. B. Surface): RP_CPU_THROTTLE=4 → CPU ein Viertel so schnell
  const throttle = Number(process.env.RP_CPU_THROTTLE || 0);
  if (throttle > 1) {
    if (!c.wc.debugger.isAttached()) c.wc.debugger.attach('1.3');
    await c.wc.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate: throttle });
  }
  const r = await js<{ avg: number; p95: number; slow: number; dpr: number; frames: number }>(
    c,
    `(async () => {
      const el = document.querySelector('[data-testid=stage]');
      el.scrollTop = 0;
      await new Promise((r) => setTimeout(r, 400));
      const times = [];
      let last = performance.now();
      for (let i = 0; i < 180; i++) {
        el.scrollTop += 28;
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        times.push(now - last);
        last = now;
      }
      times.shift();
      const sorted = [...times].sort((a, b) => a - b);
      return { avg: times.reduce((a, b) => a + b, 0) / times.length, p95: sorted[Math.floor(sorted.length * 0.95)], slow: times.filter((t) => t > 20).length / times.length, dpr: devicePixelRatio, frames: times.length };
    })()`,
  );
  if (throttle > 1) await c.wc.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate: 1 });
  const line = `Scrollen (DPR ${r.dpr}${throttle > 1 ? `, CPU ÷${throttle}` : ''}): Ø ${r.avg.toFixed(1)} ms/Frame, 95 % ≤ ${r.p95.toFixed(1)} ms, ${Math.round(r.slow * 100)} % Frames > 20 ms`;
  c.steps.push(line);
  fs.writeFileSync(path.join(c.outDir, `scrollperf-dpr${r.dpr}.json`), JSON.stringify(r, null, 2));
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/** Whiteboard-Stift: Farben für dünne und dicke Spitze in der Leiste einstellen, dann mit echten Touch-Kontakten zeichnen. */
const whiteboardScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await js(c, `localStorage.removeItem('pw.tools.v3')`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Whiteboard', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  const nbId = (readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!.notebooks.find((n) => n.title === 'Whiteboard'))!.id;
  const strokes = () => readJsonFile<{ pages: { strokes: { color: string; width: number }[] }[] }>(path.join(c.dataDir, 'notebooks', `${nbId}.json`))!.pages[0].strokes;
  const touchCfg = () => js<{ tipDetect: boolean; thinColor: string | null; thickColor: string | null }>(c, `JSON.parse(localStorage.getItem('pw.tools.v3')).touch`);

  assert((await count(c, '[data-testid=wb-pen]')) === 1, 'Whiteboard-Spalte neben den Schnellstiften');
  // dünne Spitze: Spitzen-Erkennung einschalten + Rot 2
  await click(c, '[data-testid=wb-thin]');
  await waitFor(c, '[data-testid=wb-popover]');
  await click(c, '[data-testid=wb-tip-detect] input, [data-testid=wb-tip-detect]');
  await waitUntil(c, `JSON.parse(localStorage.getItem('pw.tools.v3')).touch.tipDetect === true`, 'Spitzen-Erkennung eingeschaltet');
  await screenshot(c, 'whiteboard-popover');
  await click(c, '[data-testid=wb-color-D92632]');
  // dicke Spitze: Gray 4
  await click(c, '[data-testid=wb-thick]');
  await waitFor(c, '[data-testid=wb-popover]');
  await click(c, '[data-testid=wb-color-6E7781]');
  const cfg = await touchCfg();
  assert(cfg.thinColor === '#D92632' && cfg.thickColor === '#6E7781', `Farben gespeichert (${JSON.stringify(cfg)})`);
  // Finger/IR-Stift zeichnet
  if (!(await js<boolean>(c, `document.querySelector('[data-testid=editor]').dataset.fingerDraws === '1'`))) await click(c, '[data-testid=finger-draws]');
  await screenshot(c, 'whiteboard-leiste');

  const r = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; })()`);
  const line = async (y: number, radius: number) => {
    await touch(c, 'touchStart', r.x + 120, r.y + y, radius);
    for (let i = 1; i <= 20; i++) await touch(c, 'touchMove', r.x + 120 + i * 12, r.y + y + (i % 2) * 3, radius);
    await touch(c, 'touchEnd', r.x + 360, r.y + y, radius);
    await sleep(200);
  };
  await line(200, 2); // dünne Spitze (Kontakt ~4 px)
  await line(300, 14); // dicke Spitze (Kontakt ~28 px)
  await sleep(900);
  const s = strokes();
  assert(s.length === 2, `zwei Striche (${s.length})`);
  assert(s[0].color.toUpperCase() === '#D92632' && s[1].color.toUpperCase() === '#6E7781' && s[1].width > s[0].width, `dünn = Rot, dick = Grau und breiter (${JSON.stringify(s.map((x) => [x.color, x.width]))})`);
  await screenshot(c, 'whiteboard-striche');
  c.steps.push('Whiteboard-Stift: dünne Spitze Rot, dicke Spitze Grau (dicker)');
  await click(c, '[data-testid=finger-draws]');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/** Eigene Farben überall (Haftnotiz, Vorlage, Whiteboard-Spitze, Auswahl). */
const farbenScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await js(c, `['pw.tools.v3', 'pw.stickyTemplateColors'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');

  /** Windows-Farbwähler „schließen“: Wert setzen und change auslösen */
  const pick = (sel: string, hex: string) =>
    js(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(hex)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const tools = () => js<{ sticky: { color: string }; touch: { thinColor: string | null; thickColor: string | null } }>(c, `JSON.parse(localStorage.getItem('pw.tools.v3'))`);

  await createNotebook(c, 'Farben', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  const nbId = (readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!.notebooks.find((n) => n.title === 'Farben'))!.id;
  const note = () => readJsonFile<{ pages: { objects: { sticky?: boolean; background: string }[] }[] }>(path.join(c.dataDir, 'notebooks', `${nbId}.json`))!.pages[0].objects.find((o) => o.sticky);

  // Haftnotiz: eigene Farbe (Blau, nicht in der Palette) → neue Notiz in dieser Farbe
  await click(c, '[data-testid=tool-sticky]');
  await pick('[data-testid=sticky-custom-color]', '#1a4fd6');
  await waitUntil(c, `JSON.parse(localStorage.getItem('pw.tools.v3')).sticky.color === '#1A4FD6'`, 'eigene Notizfarbe gesetzt');
  const r = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; })()`);
  c.wc.sendInputEvent({ type: 'mouseDown', x: r.x + 500, y: r.y + 150, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: r.x + 500, y: r.y + 150, button: 'left', clickCount: 1 });
  await waitFor(c, '[data-testid=text-editor]');
  await key(c, 'Escape');
  await sleep(900);
  assert(note()?.background.toUpperCase() === '#1A4FD6', `Notiz in eigener Farbe (${note()?.background})`);

  // Vorlage: eigene Farbe
  await js(c, `document.querySelector('[data-sticky-template=todo]').parentElement.querySelector('[data-testid=sticky-template-color]').click()`);
  await waitFor(c, '[data-testid=sticky-template-color-popover]');
  await pick('[data-testid=sticky-template-custom-color]', '#2e7d32');
  await waitUntil(c, `JSON.parse(localStorage.getItem('pw.stickyTemplateColors') || '{}').todo === '#2E7D32'`, 'eigene Vorlagenfarbe gespeichert');

  // Auswahl umfärben mit eigener Farbe
  await key(c, 'v');
  c.wc.sendInputEvent({ type: 'mouseDown', x: r.x + 500, y: r.y + 150, button: 'left', clickCount: 1 });
  c.wc.sendInputEvent({ type: 'mouseUp', x: r.x + 500, y: r.y + 150, button: 'left', clickCount: 1 });
  await waitFor(c, '[data-testid=sel-color]');
  await click(c, '[data-testid=sel-color]');
  await pick('[data-testid=sel-custom-color]', '#8e24aa');
  await sleep(900);
  assert(note()?.background.toUpperCase() === '#8E24AA', `Auswahl mit eigener Farbe umgefärbt (${note()?.background})`);
  await key(c, 'Escape');

  // Whiteboard-Spitzen: eigene Farben
  await click(c, '[data-testid=wb-thin]');
  await waitFor(c, '[data-testid=wb-popover]');
  await pick('[data-testid=wb-custom-color]', '#00897b');
  await click(c, '[data-testid=wb-thick]');
  await waitFor(c, '[data-testid=wb-popover]');
  await pick('[data-testid=wb-custom-color]', '#f57c00');
  const tc = (await tools()).touch;
  assert(tc.thinColor === '#00897B' && tc.thickColor === '#F57C00', `eigene Spitzenfarben (${JSON.stringify(tc)})`);
  await screenshot(c, 'eigene-farben');
  c.steps.push('Eigene Farben: Haftnotiz, Vorlage, Auswahl, dünne und dicke Whiteboard-Spitze');
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
};

/** Bedienungsanleitung: beim ersten Start als Favorit in der Bibliothek, bleibt bis zum Löschen, kommt danach nicht wieder. */
const anleitungScenario: Scenario = async (c) => {
  const titleSel = `[...document.querySelectorAll('[data-testid=item-notebook]')].filter((e) => e.textContent.includes('Bedienungsanleitung nNotes'))`;
  await js(c, `localStorage.setItem('pw.manualTest', 'on'); localStorage.removeItem('pw.manualSeeded')`);
  try {
    await reload(c);
    await waitFor(c, '[data-testid=library]');
    await waitUntil(c, `${titleSel}.length === 1`, 'Anleitung beim ersten Start in der Bibliothek', 10000);
    type Lib = { notebooks: { id: string; title: string; favorite: boolean; pageCount: number }[] };
    const findManual = () => readJsonFile<Lib>(path.join(c.dataDir, 'library.json'))?.notebooks.find((n) => n.title === 'Bedienungsanleitung nNotes');
    for (let i = 0; i < 50 && !findManual(); i++) await sleep(100); // Bibliothek wird verzögert gespeichert
    const m = findManual()!;
    assert(m, 'Anleitung in library.json gespeichert');
    assert(m.favorite && m.pageCount >= 4, `als Favorit mit ${m.pageCount} Seiten angelegt`);
    assert(await js<boolean>(c, `document.querySelector('[data-testid=item-notebook]').textContent.includes('Bedienungsanleitung')`), 'steht ganz oben (Neueste zuerst)');
    await screenshot(c, 'anleitung-bibliothek');
    // öffnen: Titel + Haftnotiz zum Löschen
    await js(c, `${titleSel}[0].querySelector('[data-testid=item-open]').click()`);
    await waitFor(c, '[data-page="0"]');
    await sleep(800);
    const pages = readJsonFile<{ pages: { objects: { text?: string; sticky?: boolean }[] }[] }>(path.join(c.dataDir, 'notebooks', `${m.id}.json`))!.pages;
    assert(pages[0].objects.some((o) => o.sticky && o.text?.includes('In den Papierkorb')), 'Hinweis zum Löschen auf Seite 1');
    await screenshot(c, 'anleitung-seite1');
    await click(c, '[data-testid=editor-back]');
    await waitFor(c, '[data-testid=library]');
    // Neustart: kein zweites Exemplar
    await reload(c);
    await waitFor(c, '[data-testid=library]');
    await sleep(800);
    assert((await js<number>(c, `${titleSel}.length`)) === 1, 'nach Neustart weiterhin genau ein Exemplar');
    // aktiv löschen → bleibt weg, auch nach Neustart
    await js(c, `${titleSel}[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 300 }))`);
    await click(c, '[data-testid=ctx-trash]');
    await waitUntil(c, `${titleSel}.length === 0`, 'Anleitung in den Papierkorb gelegt');
    await reload(c);
    await waitFor(c, '[data-testid=library]');
    await sleep(800);
    assert((await js<number>(c, `${titleSel}.length`)) === 0, 'nach dem Löschen nicht neu angelegt');
    c.steps.push(`Bedienungsanleitung: ${m.pageCount} Seiten, Favorit beim ersten Start, nach dem Löschen nicht wieder`);
  } finally {
    await js(c, `localStorage.removeItem('pw.manualTest'); localStorage.setItem('pw.manualSeeded', '1')`);
  }
};

/** User Guide: englische Oberfläche → englische Anleitung. */
const guideScenario: Scenario = async (c) => {
  const sel = `[...document.querySelectorAll('[data-testid=item-notebook]')].filter((e) => e.textContent.includes('nNotes User Guide'))`;
  await js(c, `localStorage.setItem('pw.lang', 'en'); localStorage.setItem('pw.manualTest', 'on'); localStorage.removeItem('pw.manualSeeded')`);
  try {
    // Eine Anleitung aus früheren Szenarien (auch im Papierkorb) gilt als vorhanden → für diesen Test endgültig entfernen
    const libFile = path.join(c.dataDir, 'library.json');
    const lib = readJsonFile<{ notebooks: { id: string }[] }>(libFile);
    if (lib) fs.writeFileSync(libFile, JSON.stringify({ ...lib, notebooks: lib.notebooks.filter((n) => n.id !== 'pnotes-bedienungsanleitung') }));
    fs.rmSync(path.join(c.dataDir, 'notebooks', 'pnotes-bedienungsanleitung.json'), { force: true });
    await reload(c);
    await waitFor(c, '[data-testid=library]');
    await waitUntil(c, `${sel}.length === 1`, 'englische Anleitung angelegt', 10000);
    await js(c, `${sel}[0].querySelector('[data-testid=item-open]').click()`);
    await waitFor(c, '[data-page="0"]');
    await sleep(800);
    await screenshot(c, 'guide-en-page1');
    await click(c, '[data-testid=editor-back]');
    await waitFor(c, '[data-testid=library]');
    await js(c, `${sel}[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 300 }))`);
    await click(c, '[data-testid=ctx-trash]');
    await waitUntil(c, `${sel}.length === 0`, 'User Guide gelöscht');
    c.steps.push('User Guide (Englisch) bei englischer Oberfläche');
  } finally {
    await js(c, `localStorage.setItem('pw.lang', 'de'); localStorage.removeItem('pw.manualTest'); localStorage.setItem('pw.manualSeeded', '1')`);
  }
};

/** Sicherheits-Härtung in der laufenden App: Berechtigungen, Fenster, Webview, Node-Zugriff, CSP, Zwischenablage. */
const sicherheitScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  const r = await js<Record<string, unknown>>(
    c,
    `(async () => {
      const out = {};
      const q = async (name) => { try { return (await navigator.permissions.query({ name })).state; } catch (e) { return 'error'; } };
      out.geolocation = await q('geolocation');
      out.camera = await q('camera');
      out.microphone = await q('microphone');
      out.notifications = await q('notifications');
      out.notificationPermission = await Notification.requestPermission();
      try { await navigator.mediaDevices.getUserMedia({ video: true }); out.getUserMedia = 'granted'; } catch (e) { out.getUserMedia = 'blocked'; }
      out.geoPosition = await new Promise((res) => navigator.geolocation.getCurrentPosition(() => res('granted'), () => res('blocked'), { timeout: 3000 }));
      out.windowOpen = window.open('https://example.com/', '_blank') === null ? 'blocked' : 'opened';
      out.nodeRequire = typeof require === 'undefined' && typeof process === 'undefined' ? 'none' : 'available';
      out.csp = !!document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      try { eval('1'); out.eval = 'allowed'; } catch (e) { out.eval = 'blocked'; }
      // Internet-Zugriff: CSP erlaubt Verbindungen nur zur App selbst (ein echter Versuch würde eine Konsolenmeldung erzeugen)
      const cspText = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '';
      out.fetchExternal = /connect-src 'self' data: blob:(;|$)/.test(cspText) && !/https?:/.test(cspText) ? 'blocked' : 'allowed';
      const wv = document.createElement('webview');
      wv.setAttribute('src', 'https://example.com/');
      document.body.appendChild(wv);
      await new Promise((res) => setTimeout(res, 300));
      out.webview = typeof wv.getURL === 'function' ? 'attached' : 'inert';
      wv.remove();
      out.clipboardWrite = await q('clipboard-write');
      return out;
    })()`,
  );
  c.steps.push(`Sicherheit: ${JSON.stringify(r)}`);
  for (const k of ['geolocation', 'camera', 'microphone', 'notifications']) assert(r[k] === 'denied', `${k} abgelehnt (${r[k]})`);
  assert(r.notificationPermission === 'denied', `Benachrichtigungen abgelehnt (${r.notificationPermission})`);
  assert(r.getUserMedia === 'blocked' && r.geoPosition === 'blocked', 'Kamera und Standort blockiert');
  assert(r.windowOpen === 'blocked', 'keine neuen Fenster');
  assert(r.nodeRequire === 'none', 'kein Node.js im Renderer');
  assert(r.csp === true && r.eval === 'blocked', 'CSP aktiv, eval blockiert');
  assert(r.fetchExternal === 'blocked', 'keine Verbindungen ins Internet aus der Oberfläche');
  assert(r.webview === 'inert', 'kein <webview>');
  assert(r.clipboardWrite === 'granted', `Zwischenablage (Schreiben) erlaubt (${r.clipboardWrite})`);
};

/** Sprungmarken: anlegen (Name, Farbe), verknüpfen, springen im Dokument und in ein nicht geöffnetes, verwalten. */
const sprungmarkenScenario: Scenario = async (c) => {
  await js(c, `['pw.tools.v3', 'pw.tabs', 'pw.clearCats'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  type Mark = { id: string; name: string; color: string; x: number; y: number; target?: { markId: string; notebookId: string } };
  type Lib = { notebooks: { id: string; title: string; marks?: { name: string; page: number }[] }[] };
  const lib = () => readJsonFile<Lib>(path.join(c.dataDir, 'library.json'))!;
  const nb = (title: string) => lib().notebooks.find((n) => n.title === title)!;
  const marks = (title: string) => readJsonFile<{ pages: { marks?: Mark[] }[] }>(path.join(c.dataDir, 'notebooks', `${nb(title).id}.json`))!.pages.flatMap((p) => p.marks ?? []);
  const sel = (name: string) => `[data-testid=jump-mark][data-mark-name=${JSON.stringify(name)}]`;
  const editorShows = (title: string) => waitUntil(c, `document.querySelector('[data-testid=editor]') && document.querySelector('.editor-nav').textContent.includes(${JSON.stringify(title)}) && Number(document.querySelector('[data-testid=editor]').dataset.pages) > 0`, `Editor zeigt ${title}`);
  const visible = (name: string) =>
    waitUntil(
      c,
      `(() => { const m = document.querySelector(${JSON.stringify(sel(name))}); if (!m) return false; const r = m.getBoundingClientRect(), s = document.querySelector('[data-testid=stage]').getBoundingClientRect(); return r.top >= s.top && r.bottom <= s.bottom; })()`,
      `„${name}“ ist im Bild`,
    );
  const tap = async (x: number, y: number) => {
    c.wc.sendInputEvent({ type: 'mouseMove', x, y });
    c.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    c.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    await sleep(120);
  };
  const tapMark = async (name: string) => {
    const [x, y] = await js<[number, number]>(c, `(() => { const r = document.querySelector(${JSON.stringify(sel(name))}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
    await tap(x, y);
  };
  const place = async (x: number, y: number, name: string, target?: string) => {
    await key(c, 'j');
    await tap(x, y);
    await waitFor(c, '[data-testid=mark-dialog]');
    await setInput(c, '[data-testid=mark-name]', name);
    if (target) await click(c, `[data-testid=mark-option][data-mark-name=${JSON.stringify(target)}]`);
  };

  // ---- Dokument A: Marke auf Seite 1 (Farbe aus den 6 Vorschlägen), zweite auf Seite 3 mit Ziel + Rücksprung
  await createNotebook(c, 'Verweis A', 'ruled', false);
  await waitFor(c, '[data-page="0"]');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=tool-sticky]').nextElementSibling === document.querySelector('[data-testid=tool-mark]')`), 'Sprungmarke steht direkt neben der Haftnotiz');
  await sleep(300);
  await click(c, '[data-testid=tool-mark]');
  assert((await count(c, '[data-testid^=mark-color-]')) === 7, '6 Vorschlagsfarben + eigene Farbe');
  await place(620, 420, 'Anfang');
  await click(c, '[data-testid=mark-dialog-color-15803D]');
  await screenshot(c, 'sprungmarke-dialog');
  await click(c, '[data-testid=mark-save]');
  await waitFor(c, sel('Anfang'));
  for (let i = 0; i < 2; i++) await click(c, '[data-testid=toolbar-add-page]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.pages === '3'`, '3 Seiten');
  await sleep(700);
  await place(640, 400, 'Details', 'Anfang');
  await js(c, `(() => { const el = document.querySelector('[data-testid=mark-dialog-color-custom]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#12ab9c'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click(c, '[data-testid=mark-save]');
  await waitFor(c, sel('Details'));
  await sleep(1000);
  let m = marks('Verweis A');
  const start = m.find((x) => x.name === 'Anfang')!;
  const details = m.find((x) => x.name === 'Details')!;
  assert(start.color === '#15803D' && details.color === '#12AB9C', `Farben gespeichert (${start.color}, ${details.color})`);
  assert(details.target?.markId === start.id && start.target?.markId === details.id, 'Verknüpfung in beide Richtungen');
  c.steps.push('Sprungmarken mit Name, Vorschlags- und eigener Farbe angelegt, beidseitig verknüpft');

  // ---- Springen im selben Dokument (mit dem Stift-Werkzeug), es entsteht dabei kein Strich
  await key(c, 'p');
  await tapMark('Details');
  await visible('Anfang');
  await sleep(700);
  await screenshot(c, 'sprungmarke-seite');
  await tapMark('Anfang');
  await visible('Details');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=editor]').dataset.strokes === '0'`), 'Antippen einer Marke zeichnet nicht');
  c.steps.push('Sprung innerhalb des Dokuments hin und zurück');

  // ---- Verschieben per Ziehen im Werkzeug
  await key(c, 'j');
  await sleep(600);
  const from = await js<[number, number]>(c, `(() => { const r = document.querySelector(${JSON.stringify(sel('Details'))}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
  await drag(c, [from, [from[0] + 20, from[1] + 15], [from[0] + 60, from[1] + 40]]);
  await sleep(1000);
  m = marks('Verweis A');
  assert(m.find((x) => x.name === 'Details')!.x > details.x + 20 && (await count(c, '[data-testid=mark-dialog]')) === 0, 'Marke verschoben, ohne den Dialog zu öffnen');

  // ---- Dokument A schließen; B verweist auf A (nicht geöffnet) → Klick öffnet A an der Marke
  await place(420, 620, 'Extern');
  await click(c, '[data-testid=mark-save]');
  await sleep(1000);
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await js(c, `localStorage.removeItem('pw.tabs')`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Verweis B', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  await place(620, 420, 'Quelle', 'Extern');
  await screenshot(c, 'sprungmarke-ziel-anderes-dokument');
  await click(c, '[data-testid=mark-save]');
  await waitFor(c, sel('Quelle'));
  await sleep(1200);
  assert(marks('Verweis A').find((x) => x.name === 'Extern')!.target?.markId === marks('Verweis B')[0].id, 'Rücksprung im nicht geöffneten Dokument eingetragen');
  await key(c, 'v');
  await tapMark('Quelle');
  await editorShows('Verweis A');
  await visible('Extern');
  await sleep(300);
  await screenshot(c, 'sprungmarke-angekommen');
  await js(c, `[...document.querySelectorAll('.toast-action')].pop().click()`); // „Zurück“
  await waitFor(c, sel('Quelle'));
  await visible('Quelle');
  c.steps.push('Sprung öffnet ein nicht geöffnetes Dokument an der Marke; „Zurück“ führt wieder zur Quelle');

  // ---- Verwalten: alle Marken der Bibliothek, umbenennen/löschen auch im anderen Dokument
  await click(c, '[data-testid=tool-mark]');
  await click(c, '[data-testid=manage-marks]');
  await waitFor(c, '[data-testid=mark-manager]');
  assert((await count(c, '[data-testid=mark-row]')) === 4, 'Übersicht zeigt alle 4 Marken beider Dokumente');
  await screenshot(c, 'sprungmarken-verwalten');
  const row = (name: string, btn: string) => `[data-testid=mark-row][data-mark-name=${JSON.stringify(name)}] [data-testid=mark-row-${btn}]`;
  await click(c, row('Details', 'edit'));
  await setInput(c, '[data-testid=mark-name]', 'Details neu');
  await click(c, '[data-testid=mark-save]');
  await waitFor(c, row('Details neu', 'delete'));
  await click(c, row('Anfang', 'delete'));
  await waitUntil(c, `document.querySelectorAll('[data-testid=mark-row]').length === 3`, 'Marke im anderen Dokument gelöscht');
  assert(marks('Verweis A').map((x) => x.name).sort().join() === 'Details neu,Extern', `Datei des anderen Dokuments geändert (${marks('Verweis A').map((x) => x.name)})`);
  await js(c, `[...document.querySelectorAll('.toast-action')].pop().click()`); // Rückgängig
  await waitUntil(c, `document.querySelectorAll('[data-testid=mark-row]').length === 4`, 'Löschen rückgängig');
  await setInput(c, '[data-testid=mark-manager-search]', 'quel');
  assert((await count(c, '[data-testid=mark-row]')) === 1, 'Suche in der Übersicht');
  await setInput(c, '[data-testid=mark-manager-search]', '');
  await click(c, row('Details neu', 'go'));
  await editorShows('Verweis A');
  await visible('Details neu');
  c.steps.push('Übersicht: suchen, umbenennen, löschen + rückgängig in nicht geöffnetem Dokument, anspringen');
};

/** Einfache Sprungmarken: nur Farbe, laufende Nummer je Farbe, Kette über Dokumente, Übersicht je Farbe. */
const einfacheMarkenScenario: Scenario = async (c) => {
  await js(c, `['pw.tools.v3', 'pw.tabs'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  type Mark = { id: string; name: string; color: string; seq?: number };
  type Lib = { notebooks: { id: string; title: string }[] };
  const nb = (title: string) => readJsonFile<Lib>(path.join(c.dataDir, 'library.json'))!.notebooks.find((n) => n.title === title)!;
  const marks = (title: string) => readJsonFile<{ pages: { marks?: Mark[] }[] }>(path.join(c.dataDir, 'notebooks', `${nb(title).id}.json`))!.pages.flatMap((p) => p.marks ?? []);
  const sel = (seq: number, color: string) => `[data-testid=jump-mark][data-mark-seq="${seq}"][style*=${JSON.stringify(color)}]`;
  const editorShows = (title: string) => waitUntil(c, `document.querySelector('[data-testid=editor]') && document.querySelector('.editor-nav').textContent.includes(${JSON.stringify(title)}) && Number(document.querySelector('[data-testid=editor]').dataset.pages) > 0`, `Editor zeigt ${title}`);
  const tap = async (x: number, y: number) => {
    c.wc.sendInputEvent({ type: 'mouseMove', x, y });
    c.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    c.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  const tapSel = async (s: string) => {
    const [x, y] = await js<[number, number]>(c, `(() => { const r = document.querySelector(${JSON.stringify(s)}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
    await tap(x, y);
  };
  const BLUE = 'rgb(29, 78, 216)';
  const GREEN = 'rgb(21, 128, 61)';

  // ---- Dokument A: Modus „Einfach“, zwei blaue Marken und eine grüne → 1, 2 (blau), 1 (grün), ohne Dialog
  await createNotebook(c, 'Kette A', 'ruled', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  await click(c, '[data-testid=tool-mark]');
  await click(c, '[data-testid=mark-mode] button:nth-child(2)');
  await click(c, '[data-testid=mark-color-1D4ED8]');
  await tap(560, 380);
  await waitFor(c, sel(1, BLUE));
  assert((await count(c, '[data-testid=mark-dialog]')) === 0, 'einfache Marke ohne Dialog gesetzt');
  await tap(700, 600);
  await waitFor(c, sel(2, BLUE));
  await click(c, '[data-testid=mark-color-15803D]');
  await sleep(300);
  await tap(420, 520);
  await sleep(500);
  await waitFor(c, sel(1, GREEN));
  await sleep(1000);
  const a = marks('Kette A');
  assert(a.map((m) => `${m.color}:${m.seq}`).join() === '#1D4ED8:1,#1D4ED8:2,#15803D:1', `Nummern je Farbe (${a.map((m) => `${m.color}:${m.seq}`)})`);
  await screenshot(c, 'einfache-marken-seite');
  c.steps.push('Einfach-Modus: Marken ohne Dialog, blau 1, 2 und grün 1');

  // ---- Dokument B: blaue Marke bekommt Nummer 3 (Zählung über Dokumente)
  await click(c, '[data-testid=editor-back]');
  await waitFor(c, '[data-testid=library]');
  await createNotebook(c, 'Kette B', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(300);
  await key(c, 'j');
  await click(c, '[data-testid=mark-color-1D4ED8]');
  assert(await js<boolean>(c, `document.querySelector('[data-testid=simple-marks-chip]').textContent.includes('3')`), 'Werkzeugleiste nennt nächste Nummer 3');
  await tap(600, 420);
  await waitFor(c, sel(3, BLUE));
  await sleep(800);
  assert(marks('Kette B')[0]?.seq === 3, 'blaue Marke in Dokument B hat Nummer 3');

  // ---- Übersicht der Farbe: in welchem Dokument liegen welche Nummern
  await click(c, '[data-testid=simple-marks-chip]');
  await waitFor(c, '[data-testid=simple-overview]');
  const ov = await js<string[]>(c, `[...document.querySelectorAll('[data-testid=simple-doc]')].map((d) => d.dataset.notebook + ':' + [...d.querySelectorAll('[data-testid=simple-num]')].map((b) => b.textContent).join('/'))`);
  assert(ov.sort().join() === 'Kette A:1/2,Kette B:3', `Übersicht je Dokument (${ov})`);
  await screenshot(c, 'einfache-marken-uebersicht');
  await key(c, 'Escape');
  c.steps.push(`Übersicht Blau: ${ov.join(' · ')}`);

  // ---- Springen: 3 (B) → 1 (A, wird geöffnet) → 2 (A) → 3 (B)
  await key(c, 'v');
  await tapSel(sel(3, BLUE));
  await editorShows('Kette A');
  await waitFor(c, `${sel(1, BLUE)}.flash`);
  await sleep(500);
  await tapSel(sel(1, BLUE));
  await waitFor(c, `${sel(2, BLUE)}.flash`);
  await sleep(500);
  await tapSel(sel(2, BLUE));
  await editorShows('Kette B');
  await waitFor(c, `${sel(3, BLUE)}.flash`);
  c.steps.push('Kette Blau: 3 (B) → 1 (A) → 2 (A) → 3 (B), Dokumente werden automatisch geöffnet');

  // ---- Grün hat eine eigene Kette (nur eine Marke → Hinweis, kein Sprung)
  await key(c, 'j');
  await click(c, '[data-testid=mark-color-15803D]');
  await sleep(300);
  await tap(600, 560);
  await waitFor(c, sel(2, GREEN));
  await sleep(800);
  assert(marks('Kette B').some((m) => m.color === '#15803D' && m.seq === 2), 'grün zählt eigenständig weiter (2)');

  // ---- Umfärben im Dialog: grüne 2 wird blau → bekommt blau 4
  await tapSel(sel(2, GREEN));
  await waitFor(c, '[data-testid=mark-dialog]');
  assert((await count(c, '[data-testid=mark-name]')) === 0, 'Dialog der einfachen Marke ohne Namensfeld');
  await click(c, '[data-testid=mark-dialog-color-1D4ED8]');
  await click(c, '[data-testid=mark-save]');
  await waitFor(c, sel(4, BLUE));
  await sleep(800);
  assert(marks('Kette B').some((m) => m.color === '#1D4ED8' && m.seq === 4), 'umgefärbt: blau 4');

  // ---- Modus zurück auf „Ausführlich“: Tippen öffnet wieder den Dialog
  await click(c, '[data-testid=mark-mode] button:nth-child(1)');
  await tap(400, 500);
  await waitFor(c, '[data-testid=mark-dialog]');
  assert((await count(c, '[data-testid=mark-name]')) === 1, 'ausführliche Marke mit Namen');
  await key(c, 'Escape');
  c.steps.push('Umfärben vergibt die nächste Nummer der neuen Farbe; „Ausführlich“ nutzt wieder den Dialog');
};

/** Rechteck und Haftnotiz mit zwei Fingern skalieren (erster Finger auf dem Objekt); daneben zoomt die Geste wie bisher. */
const pinchObjektScenario: Scenario = async (c) => {
  await js(c, `['pw.tools.v3', 'pw.tabs'].forEach((k) => localStorage.removeItem(k))`);
  await reload(c);
  await waitFor(c, '[data-testid=library]');
  type Obj = { id: string; type: string; sticky?: boolean; points?: number[]; w?: number; h?: number; size?: number; text?: string };
  const file = () => {
    const lib = readJsonFile<{ notebooks: { id: string; title: string }[] }>(path.join(c.dataDir, 'library.json'))!;
    const id = lib.notebooks.find((n) => n.title === 'Pinch-Test')!.id;
    return readJsonFile<{ pages: { objects: Obj[] }[] }>(path.join(c.dataDir, 'notebooks', `${id}.json`))!.pages[0].objects;
  };
  const rectW = () => {
    const p = file().find((o) => o.type === 'shape')!.points!;
    const xs = p.filter((_, i) => i % 2 === 0);
    return Math.max(...xs) - Math.min(...xs);
  };
  const note = () => file().find((o) => o.sticky)!;
  const zoom = async () => Number(await js<string>(c, `document.querySelector('.stage').dataset.zoom`));
  /** erster Finger bei (x, y), zweiter `gap` px rechts daneben; beide gehen je `spread` px auseinander */
  const pinch = (x: number, y: number, gap: number, spread: number) =>
    touchPaths(c, [
      { id: 21, pts: Array.from({ length: 13 }, (_, i) => [Math.round(x - (spread * i) / 12), y] as [number, number]) },
      { id: 22, pts: Array.from({ length: 13 }, (_, i) => [Math.round(x + gap + (spread * i) / 12), y] as [number, number]) },
    ]);

  await createNotebook(c, 'Pinch-Test', 'blank', false);
  await waitFor(c, '[data-page="0"]');
  await sleep(400);
  const r = await js<{ x: number; y: number }>(c, `(() => { const r = document.querySelector('[data-page="0"]').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; })()`);

  // ---- Rechteck (Formen-Werkzeug), ungefüllt
  await key(c, 's');
  const cx = r.x + 260;
  const cy = r.y + 200;
  const corners: [number, number][] = [[cx - 80, cy - 50], [cx + 80, cy - 50], [cx + 80, cy + 50], [cx - 80, cy + 50], [cx - 80, cy - 50]];
  const rect: [number, number][] = [];
  for (let s = 0; s < 4; s++) for (let i = 0; i < 20; i++) rect.push([Math.round(corners[s][0] + ((corners[s + 1][0] - corners[s][0]) * i) / 20), Math.round(corners[s][1] + ((corners[s + 1][1] - corners[s][1]) * i) / 20)]);
  rect.push(corners[0]);
  await dragHold(c, rect, 0);
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.objects === '1'`, 'Rechteck eingerastet');
  await key(c, 'p');
  await sleep(1200);
  const w0 = rectW();
  const z0 = await zoom();

  // ---- Erster Finger innen auf dem Rechteck, Finger auseinander → Rechteck wird größer, Seite zoomt nicht
  await pinch(cx - 20, cy, 40, 30);
  await sleep(1200);
  const w1 = rectW();
  const z1 = await zoom();
  assert(Math.abs(z1 - z0) < 1e-3, `Seite zoomt nicht (${z0} → ${z1})`);
  assert(w1 > w0 * 1.8 && w1 < w0 * 3, `Rechteck skaliert (${w0.toFixed(0)} → ${w1.toFixed(0)} pt)`);
  assert(await js<boolean>(c, `document.querySelector('[data-testid=editor]').dataset.strokes === '0'`), 'keine Striche durch die Geste');
  await screenshot(c, 'pinch-rechteck');
  c.steps.push(`Rechteck mit zwei Fingern: Breite ${w0.toFixed(0)} → ${w1.toFixed(0)} pt, Zoom unverändert`);

  // ---- Rückgängig = ein Schritt
  await key(c, 'z', ['control']);
  await sleep(1200);
  assert(Math.abs(rectW() - w0) < 0.5, 'Strg+Z nimmt das Skalieren in einem Schritt zurück');

  // ---- Haftnotiz mit Handschrift-freiem Text: Papier wächst, Schrift bleibt
  await key(c, 'n');
  const nx = r.x + 300;
  const ny = r.y + 480;
  await drag(c, [[nx, ny]]);
  await waitFor(c, '[data-testid=text-editor].sticky-editor');
  await setInput(c, '[data-testid=text-editor]', 'Notiz');
  await js(c, `document.querySelector('[data-testid=text-editor]')?.blur()`);
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.objects === '2'`, 'Haftnotiz angelegt');
  await key(c, 'p');
  await sleep(1200);
  const n0 = note();
  const box = await js<{ x: number; y: number; w: number; h: number }>(c, `(() => { const s = document.querySelector('.stage').getBoundingClientRect(); return { x: s.x, y: s.y, w: s.width, h: s.height }; })()`);
  const zz = await zoom();
  // Mitte der Notiz auf dem Bildschirm aus dem Dokument berechnen ist aufwendig → Finger auf die Stelle, an der sie angelegt wurde
  await pinch(nx - 10, ny, 30, 20);
  await sleep(1200);
  const n1 = note();
  assert(n1.w! > n0.w! * 1.5, `Haftnotiz größer (${n0.w} → ${n1.w?.toFixed(0)})`);
  assert(n1.size === n0.size, `Schriftgröße bleibt (${n0.size} → ${n1.size})`);
  assert(Math.abs((await zoom()) - zz) < 1e-3, 'Seite zoomt nicht');
  await screenshot(c, 'pinch-haftnotiz');
  c.steps.push(`Haftnotiz mit zwei Fingern: ${n0.w} → ${n1.w?.toFixed(0)} pt, Schrift ${n1.size} pt bleibt (Bühne ${box.w}×${box.h})`);

  // ---- Auf freier Fläche zoomt die Geste weiterhin
  await pinch(r.x + 760, r.y + 80, 60, 40);
  const z2 = await zoom();
  assert(z2 > zz * 1.2, `freie Fläche: Zwei-Finger-Zoom wie bisher (${zz} → ${z2})`);
  c.steps.push(`Freie Fläche: Zoom ${zz.toFixed(2)} → ${z2.toFixed(2)}`);
};

/** Vollbild: Blätter-Pfeile frei verschieben. */
const blaetternScenario: Scenario = async (c) => {
  await waitFor(c, '[data-testid=library]');
  await js(c, `localStorage.removeItem('pw.slideNav')`);
  await createNotebook(c, 'Blättern', 'blank', false);
  await waitFor(c, '[data-testid=editor]');
  for (let i = 0; i < 2; i++) await click(c, '[data-testid=toolbar-add-page]');
  await waitUntil(c, `document.querySelector('[data-testid=editor]').dataset.pages === '3'`, '3 Seiten');
  await js(c, `document.querySelector('[data-testid=stage]').scrollTop = 0`);
  await sleep(500);
  const fullscreen = async (on: boolean) => {
    await key(c, 'F11');
    for (let i = 0; i < 40 && c.win.isFullScreen() !== on; i++) await sleep(100);
    await waitUntil(c, `document.querySelectorAll('[data-testid=slide-nav]').length === ${on ? 1 : 0}`, `Vollbild ${on ? 'an' : 'aus'}`);
    await sleep(600);
  };
  await fullscreen(true);
  type Box = { l: number; t: number; r: number; b: number; w: number; h: number };
  const box = () => js<Box>(c, `(() => { const r = document.querySelector('[data-testid=slide-nav]').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; })()`);
  const center = (id: string) => js<[number, number]>(c, `(() => { const r = document.querySelector('[data-testid=${id}]').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  const pull = async (id: string, dx: number, dy: number) => {
    const [x, y] = await center(id);
    await drag(c, Array.from({ length: 17 }, (_, i) => [Math.round(x + (dx * i) / 16), Math.round(y + (dy * i) / 16)] as [number, number]));
    await sleep(150);
    return box();
  };
  const near = (a: Box, b: Box) => Math.abs(a.l - b.l) <= 2 && Math.abs(a.t - b.t) <= 2;
  const atHome = (b: Box) => Math.abs(b.w - 16 - b.r) <= 1 && Math.abs(b.h - 16 - b.b) <= 1;
  const onPage = (n: number, what: string) => waitUntil(c, `document.querySelector('[data-testid=page]').dataset.page === '${n}'`, what);

  const b0 = await box();
  assert(atHome(b0), `Start unten rechts (${JSON.stringify(b0)})`);
  const dx = -Math.round(b0.w / 2);
  const dy = -Math.round(b0.h / 2);
  const b1 = await pull('slide-nav-grip', dx, dy);
  assert(Math.abs(b1.l - b0.l - dx) <= 2 && Math.abs(b1.t - b0.t - dy) <= 2, `folgt dem Griff (${JSON.stringify(b1)})`);
  await screenshot(c, 'blaettern-verschoben');
  c.steps.push('Am Griff in die Bildschirmmitte gezogen');

  // Ziehen an den Pfeilen: verschiebt, blättert aber nicht – auch am gesperrten Pfeil
  const b2 = await pull('slide-next', -120, 60);
  assert(Math.abs(b2.l - b1.l + 120) <= 2 && Math.abs(b2.t - b1.t - 60) <= 2, `am Weiter-Pfeil gezogen (${JSON.stringify(b2)})`);
  await sleep(300);
  await onPage(0, 'Ziehen am Pfeil blättert nicht');
  const b3 = await pull('slide-prev', 50, -40);
  assert(Math.abs(b3.l - b2.l - 50) <= 2 && Math.abs(b3.t - b2.t + 40) <= 2, `am gesperrten Pfeil gezogen (${JSON.stringify(b3)})`);
  await click(c, '[data-testid=slide-next]');
  await onPage(1, 'Weiter an neuer Stelle');
  // echter Mausklick über die Eingabe, mit leichtem Wackeln
  const [nx, ny] = await center('slide-next');
  await drag(c, [[nx, ny], [nx + 2, ny + 1]]);
  await onPage(2, 'Klick mit leichtem Wackeln blättert');
  const [px, py] = await center('slide-prev');
  await drag(c, [[px, py], [px, py]]);
  await onPage(1, 'Zurück an neuer Stelle');
  assert(near(await box(), b3), 'Klicken verschiebt nicht');
  assert((await strokeCount(c)) === 0, 'beim Verschieben wird nichts gezeichnet');
  c.steps.push('An den Pfeilen gezogen: verschiebt ohne zu blättern; Klicks blättern an der neuen Stelle');

  await fullscreen(false);
  await fullscreen(true);
  assert(near(await box(), b3), 'Lage bleibt nach Verlassen des Vollbilds');
  await fullscreen(false);
  await reload(c);
  await waitUntil(c, `!!document.querySelector('[data-testid=editor], [data-testid=library]')`, 'neu geladen');
  await sleep(500);
  if ((await count(c, '[data-testid=editor]')) === 0) await js(c, `[...document.querySelectorAll('[data-testid=item-notebook]')].find((e) => e.textContent.includes('Blättern')).querySelector('[data-testid=item-open]').click()`);
  await waitFor(c, '[data-testid=page]');
  await fullscreen(true);
  assert(near(await box(), b3), 'Lage bleibt nach Neustart der Oberfläche');
  c.steps.push('Lage wird gemerkt');

  const b4 = await pull('slide-nav-grip', -b0.w, -b0.h);
  assert(Math.abs(b4.l - 16) <= 1 && Math.abs(b4.t - 16) <= 1, `bleibt links oben sichtbar (${JSON.stringify(b4)})`);
  const b5 = await pull('slide-nav-grip', Math.round(b0.w / 2), 0);
  const [gx, gy] = await center('slide-nav-grip');
  const onTop = await js<boolean>(c, `!!document.elementFromPoint(${gx}, ${gy})?.closest('[data-testid=slide-nav]')`);
  assert(onTop, `über der Zeichenleiste erreichbar (${JSON.stringify(b5)})`);
  for (const n of [1, 2]) {
    c.wc.sendInputEvent({ type: 'mouseDown', x: gx, y: gy, button: 'left', clickCount: n });
    c.wc.sendInputEvent({ type: 'mouseUp', x: gx, y: gy, button: 'left', clickCount: n });
  }
  await sleep(250);
  assert(atHome(await box()), 'Doppelklick auf den Griff: zurück nach unten rechts');
  c.steps.push('Bleibt immer sichtbar und greifbar; Doppelklick auf den Griff setzt zurück');
  await fullscreen(false);
};

const scenarios: Record<string, Scenario> = { library, editor, draw, shapes, pdf, langplan, dock, sso, features, touch: touchScenario, i18n: i18nScenario, glide: glideScenario, clearpage: clearPageScenario, brand: brandScenario, opencircle: openCircleScenario, cloudsync: cloudSyncScenario, tabs: tabsScenario, werkzeuge: werkzeugeScenario, gruppen: gruppenScenario, sprungmarken: sprungmarkenScenario, einfachemarken: einfacheMarkenScenario, pinchobjekt: pinchObjektScenario, vollbild: vollbildScenario, blaettern: blaetternScenario, whiteboard: whiteboardScenario, farben: farbenScenario, anleitung: anleitungScenario, guide: guideScenario, sicherheit: sicherheitScenario };
/** Nur auf Anforderung (--smoke=scrollperf), nicht im Gesamtlauf */
const extraScenarios: Record<string, Scenario> = { scrollperf: scrollPerfScenario };

export function registerScenario(name: string, fn: Scenario) {
  scenarios[name] = fn;
}

export const smokeHelpers = { js, waitFor, waitUntil, click, contextMenu, setInput, count, screenshot, reload, readJsonFile, createNotebook, assert, sleep };
export type SmokeCtx = Ctx;

export async function runSmoke(win: BrowserWindow, scenario: string, dataDir: string): Promise<number> {
  // --smoke-out=<Ordner> (z. B. für die Portable-EXE, die in einen temporären Ordner entpackt)
  const outArg = process.argv.find((a) => a.startsWith('--smoke-out='))?.slice('--smoke-out='.length);
  const outDir = path.resolve(outArg || process.env.PORTABLE_EXECUTABLE_DIR || process.cwd(), outArg ? '.' : 'smoke-output');
  fs.mkdirSync(outDir, { recursive: true });
  const c: Ctx = { win, wc: win.webContents, dataDir, outDir, steps: [] };
  const errors: string[] = [];

  c.wc.on('console-message', (...a: unknown[]) => {
    const ev = a[0] as { level?: string | number; message?: string };
    const level = ev?.level ?? a[1];
    const message = ev?.message ?? (a[2] as string);
    if (level === 'error' || level === 3) errors.push(String(message));
  });
  c.wc.on('render-process-gone', (_e, d) => errors.push(`Renderer beendet: ${d.reason}`));
  c.wc.on('preload-error', (_e, p, err) => errors.push(`Preload-Fehler ${p}: ${err.message}`));

  if (c.wc.isLoading()) await new Promise<void>((r) => c.wc.once('did-finish-load', () => r()));
  // Szenarien prüfen deutsche Texte → Sprache fest auf Deutsch (unabhängig von der Systemsprache)
  await js(c, `localStorage.setItem('pw.lang', 'de')`);

  const names = scenario === 'all' ? Object.keys(scenarios) : [scenario];
  const results: { name: string; ok: boolean; error?: string }[] = [];
  for (const name of names) {
    const fn = scenarios[name] ?? extraScenarios[name];
    if (!fn) {
      results.push({ name, ok: false, error: 'Unbekanntes Szenario' });
      continue;
    }
    try {
      await reload(c);
      await Promise.race([fn(c), sleep(90_000).then(() => Promise.reject(new Error('Szenario-Timeout')))]);
      results.push({ name, ok: true });
    } catch (err) {
      await screenshot(c, `FAILED-${name}`).catch(() => undefined);
      results.push({ name, ok: false, error: (err as Error).message });
    }
  }

  const ok = results.every((r) => r.ok) && errors.length === 0;
  const report = { ok, results, consoleErrors: errors, steps: c.steps, dataDir };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\n=== nNotes Smoke-Test: ${ok ? 'OK' : 'FEHLER'} ===`);
  for (const r of results) console.log(`${r.ok ? '✔' : '✘'} ${r.name}${r.error ? ` — ${r.error}` : ''}`);
  for (const s of c.steps) console.log(`  · ${s}`);
  if (errors.length) console.log(`Konsolenfehler:\n  ${errors.join('\n  ')}`);
  return ok ? 0 : 1;
}
