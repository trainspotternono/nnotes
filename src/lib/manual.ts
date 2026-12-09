/**
 * Bedienungsanleitung (Deutsch oder Englisch, nach Oberflächensprache) als echtes Notizbuch in der Bibliothek. Wird einmal pro Gerät angelegt (beim ersten Start
 * dieser Version), als Favorit ganz oben, und bleibt, bis man sie selbst löscht – danach kommt sie nicht wieder.
 * Feste ID, damit auch über die Ordner-Synchronisierung keine Doppelten entstehen.
 */
import type { LibraryData, NotebookContent, NotebookMeta, Page, PageObject, TextObj } from '../../shared/types';
import { measureTextHeight } from '../ink/render';
import { pageSize } from './formats';
import { PALETTE } from './palette';
import { getLang } from '../i18n';

/** alte Kennung bleibt, damit nach der Umbenennung (auch über Sync) keine zweite Anleitung entsteht */
export const MANUAL_ID = 'pnotes-bedienungsanleitung';
export const MANUAL_TITLE = 'Bedienungsanleitung nNotes';
export const MANUAL_TITLE_EN = 'nNotes User Guide';
export type ManualLang = 'de' | 'en';
/** Deutsch bei deutscher Oberfläche, sonst Englisch */
export const manualLang = (): ManualLang => (getLang() === 'de' ? 'de' : 'en');
const SEEDED_KEY = 'pw.manualSeeded';

type Block = { h1: string } | { h2: string } | { p: string } | { note: string };

/** Inhalt der Anleitung (Deutsch). */
export const MANUAL: Block[] = [
  { h1: 'nNotes – Bedienungsanleitung' },
  { p: 'Willkommen! nNotes ist deine Notiz-App für Windows: handschriftlich schreiben, PDFs kommentieren, Haftnotizen, Formen und Bilder – alles lokal auf deinem PC.' },
  { note: 'Dieses Dokument ist nur eine Anleitung. Wenn du es nicht mehr brauchst: in der Bibliothek Rechtsklick darauf → „In den Papierkorb“, danach im Papierkorb „Endgültig löschen“. Es wird nicht erneut angelegt.' },
  { h2: 'Inhalt' },
  { p: '1. Bibliothek  ·  2. Notizbuch anlegen und PDFs  ·  3. Der Editor  ·  4. Schreiben und Zeichnen  ·  5. Schnellstifte  ·  6. Auswählen und Gruppieren  ·  7. Text und Haftnotizen  ·  8. Bilder, Laserpointer, Kommentare  ·  9. Seiten und Lesezeichen  ·  10. Touch-Display und Whiteboard-Stift  ·  11. Exportieren  ·  12. Synchronisierung  ·  13. Tastenkürzel  ·  14. Tipps' },

  { h2: '1. Bibliothek' },
  { p: 'Links findest du Dokumente, Zuletzt, Favoriten, Papierkorb und deine Ordner. Oben: Suche (Strg+F), Sortierung und „Neu“ für Notizbücher, Ordner, PDF-Import und das Öffnen von .nnotes-Dokumenten.' },
  { p: 'Rechtsklick auf ein Notizbuch: Öffnen, Umbenennen, Umschlag ändern, Duplizieren, Bewegen (in einen Ordner), Als .nnotes exportieren, In den Papierkorb. Notizbücher und Ordner lassen sich auch per Ziehen in Ordner verschieben.' },
  { p: 'Geöffnete Dokumente erscheinen oben als Tabs – auch in der Bibliothek. Klick wechselt, × oder Mittelklick schließt. nNotes merkt sich pro Dokument die zuletzt angesehene Seite.' },

  { h2: '2. Notizbuch anlegen und PDFs' },
  { p: '„Neu“ → „Notizbuch“: Titel, Umschlagfarbe (auch eigene Farbe), Papiervorlage (Blanko, Liniert, Kariert, Punkte), Papierfarbe sowie Format (A3 bis A6, Letter, Legal …) und Ausrichtung wählen.' },
  { p: '„Neu“ → „PDF importieren …“ legt aus einer PDF ein Notizbuch an; einzelne Seitenbereiche sind möglich. In einem offenen Notizbuch fügt das Mehr-Menü (⋯) → „PDF-Seiten einfügen …“ weitere PDF-Seiten ein. Tipp: PowerPoint-Folien als PDF exportieren.' },

  { h2: '3. Der Editor' },
  { p: 'Titelleiste: Zurück zur Bibliothek, Seitenleiste ein/aus, Tabs, „Seite x von y“, Drehen, Lesezeichen, Exportieren, Vollbild (F11) und Kommentare. Im Editor zeigt das Vollbild nur die aktuelle Seite bildschirmfüllend und die verschiebbare Zeichenleiste. Blättern: Pfeile unten rechts (am Griff dazwischen frei verschiebbar, Doppelklick setzt sie zurück), Pfeiltasten oder Bild↑/Bild↓ (auch Presenter). Beenden: F11, Esc oder der Knopf am Ende der Zeichenleiste.' },
  { p: 'Zweite Leiste: Rückgängig/Wiederholen, „Auswählen“, die 8 Schnellstifte, der Whiteboard-Stift (Dünn/Dick), Touch-Einstellungen, Zoom, „Seite hinzufügen“ und das Mehr-Menü (⋯) mit Scrollrichtung, „Gehe zu Seite“, PDF-Seiten einfügen, Export, Einstellungen und Seitenbefehlen.' },
  { p: 'Die schwebende Zeichenleiste enthält alle Werkzeuge mit ihren Einstellungen. Am Griff ⠿ lässt sie sich verschieben; oben/unten rastet sie waagerecht, links/rechts senkrecht ein. Doppelklick auf den Griff holt sie nach oben zurück.' },

  { h2: '4. Schreiben und Zeichnen' },
  { p: 'Stift (P): Füller, Kugelschreiber oder Pinsel – erneut auf das Stift-Symbol klicken öffnet die Optionen. Farbe: Farbpunkt wählen; den aktiven Punkt erneut anklicken öffnet die Farbauswahl mit „Eigene Farbe“.' },
  { p: 'Stärke: drei Stärken; den aktiven Stärke-Punkt erneut anklicken öffnet einen Schieberegler (Stift 0,3–16 pt, Marker 3–48 pt). Linienstil: durchgezogen, gestrichelt oder gepunktet.' },
  { p: 'Textmarker (H) zeichnet halbtransparent. Formen (S): freihand zeichnen, beim Absetzen entsteht Linie, Pfeil, Kreis/Ellipse, Rechteck oder Dreieck. Mit dem Stift am Strichende kurz stillhalten macht ebenfalls eine saubere Form.' },
  { p: 'Radierer (E): „Ganzer Strich“ oder „Präzision“, drei Größen, optional nur Textmarker. Viele Stifte haben eine Radiertaste – sie radiert automatisch.' },

  { h2: '5. Schnellstifte' },
  { p: 'Rechts neben „Auswählen“ liegen 8 Schnellstifte. Ein Klick setzt Werkzeug, Stifttyp, Farbe und Stärke auf einmal – z. B. von Kugelschreiber schwarz zu Marker fett. Rechtsklick (oder lange drücken) speichert den aktuellen Stift auf diesem Platz.' },

  { h2: '6. Auswählen und Gruppieren' },
  { p: '„Auswählen“ (V): Elemente antippen oder einen Rahmen aufziehen; Umschalt/Strg fügt hinzu. Lasso (L): einkreisen. Ausgewähltes lässt sich verschieben, an den Ecken skalieren und am Griff oben drehen.' },
  { p: 'Die Auswahlleiste bietet Farbe ändern (auch eigene Farbe), Ausschneiden, Kopieren, Duplizieren, Gruppieren, Als Bild speichern, Einbetten und Löschen.' },
  { p: 'Gruppieren (Strg+G): z. B. Rechteck und Text darin zusammenfassen – danach werden beide immer gemeinsam ausgewählt und verschoben. Strg+Umschalt+G hebt die Gruppierung auf.' },

  { h2: '7. Text und Haftnotizen' },
  { p: 'Text (T): auf die Seite tippen und schreiben. Schriftart, Größe, Farbe, Hintergrund und Ausrichtung stehen in der Leiste. „Text einbetten“ macht den Text fest zum Teil der Seite.' },
  { p: 'Haftnotiz (N): auf die Seite tippen = neue Notiz. Notiz antippen = mit der Tastatur schreiben; mit Stift oder Textmarker kannst du direkt auf die Notiz schreiben – die Handschrift wandert mit der Notiz mit.' },
  { p: 'In der Haftnotiz-Leiste: Farbe (inkl. eigener Farbe über den Regenbogen-Knopf), Schriftart und Deckkraft – die Deckkraft macht nur das Papier durchsichtig, die Schrift bleibt voll lesbar. Beim Bearbeiten erscheint unten rechts ein Griff, um die Größe zu ändern. Schrift und Handschrift bleiben dabei gleich groß.' },
  { p: 'Sprungmarke (J): auf die Seite tippen, Name und Farbe wählen und unter „Springt zu“ eine andere Marke aussuchen – in diesem oder einem anderen Dokument. Danach springt ein Klick auf die Marke zum Ziel; ist das Dokument nicht geöffnet, wird es geöffnet. „Zurück“ in der Meldung unten führt wieder zur Ausgangsstelle. Bearbeiten: Rechtsklick oder mit dem Sprungmarken-Werkzeug antippen, ziehen verschiebt. „Alle Sprungmarken“ (Werkzeugleiste oder ⋯-Menü) zeigt und verwaltet die Marken aller Dokumente.' },
  { p: 'Zwei Finger auf Formen und Haftnotizen: Ersten Finger auf ein Rechteck, eine andere Form oder eine Haftnotiz legen, den zweiten dazunehmen und auseinander- bzw. zusammenziehen – das Objekt wird größer oder kleiner, statt dass die Seite zoomt. Bei Haftnotizen wächst nur das Papier, die Schrift bleibt gleich groß. Auf freier Fläche zoomt die Geste wie gewohnt.' },
  { p: 'Einfache Sprungmarken: Beim Sprungmarken-Werkzeug oben „Einfach“ wählen. Dann nur noch die Farbe aussuchen und auf die Seite tippen – die Marke bekommt automatisch die nächste Nummer dieser Farbe (1, 2, 3 …), ohne Dialog. Jede Farbe zählt für sich, über alle Dokumente hinweg. Ein Klick auf eine Marke springt zur nächsten Nummer derselben Farbe (nach der letzten wieder zur 1) und öffnet dafür auch andere Dokumente. Der Knopf neben den Farben zeigt, in welchem Dokument welche Nummern der gewählten Farbe liegen; Antippen einer Nummer springt hin. „Ausführlich“ schaltet zurück zu benannten Marken mit frei wählbarem Ziel.' },
  { p: 'Vorlagen: Links neben dem Papier liegen Vorlagen (To-do, Wichtig, Frage, Idee, Termin …). Auf die Seite ziehen = neue Notiz, auf eine Notiz ziehen = Farbe und Text übernehmen. Jede Vorlage hat einen Farb-Button; „Als Vorlage“ speichert eigene Vorlagen.' },
  { note: 'Probier es aus: Haftnotiz-Werkzeug wählen (N) und eine Vorlage hierher ziehen!' },

  { h2: '8. Bilder, Laserpointer, Kommentare' },
  { p: 'Bilder (I): Bild oder GIF einfügen, Sticker, Zuschneiden. Bilder lassen sich auch einfach ins Fenster ziehen oder einfügen (Strg+V).' },
  { p: 'Laserpointer (K): zum Zeigen bei Präsentationen – Punkt oder Spur, verblasst nach 2 s und wird nicht gespeichert.' },
  { p: 'Kommentar (C): auf die Seite tippen, Kommentar schreiben; Antworten, Erledigt-Markierung und die Liste aller Kommentare über das Sprechblasen-Symbol oben rechts.' },

  { h2: '9. Seiten und Lesezeichen' },
  { p: 'Seitenleiste links: Vorschau antippen springt zur Seite, Ziehen ordnet um, Rechtsklick oder „…“ öffnet das Seitenmenü: davor/danach einfügen, duplizieren, kopieren/einfügen, drehen, Lesezeichen, Vorlage ändern, Seite leeren, alle Seiten leeren, löschen.' },
  { p: 'Lesezeichen: Symbol an der Seitenvorschau, Knopf in der Titelleiste oder Taste B. Der Filter oben in der Seitenleiste zeigt nur Seiten mit Lesezeichen.' },
  { p: '„Seite leeren“ / „Alle Seiten leeren“ (Radierer-Leiste oder Mehr-Menü): wählen, was entfernt wird – Handschrift, Formen, Texte, Haftnotizen, Bilder, Kommentare. Strg+Z stellt alles wieder her.' },

  { h2: '10. Touch-Display und Whiteboard-Stift' },
  { p: 'Hand-Symbol: „Mit Finger zeichnen“ an/aus. Aus = Finger scrollen und zoomen (Stift und Maus zeichnen). Zwei Finger nah beieinander verschieben und zoomen immer.' },
  { p: 'Touch-Einstellungen (Präsentations-Symbol): großes Display, Spitzen-Erkennung mit Kalibrierung, Zwei-Seiten-Modus (linke und rechte Display-Hälfte mit eigenem Stift) und Handflächen-Erkennung.' },
  { p: 'Whiteboard-Stift: In der Leiste „Dünn“ und „Dick“ legst du die Farbe der dünnen und der dicken Stiftspitze fest (oder „Wie aktueller Stift“). Die Farben gelten bei eingeschalteter Spitzen-Erkennung.' },

  { h2: '11. Exportieren' },
  { p: 'Exportieren (Strg+E): PDF (mit oder ohne Haftnotizen/Kommentare), PNG je Seite oder .nnotes (das komplette Notizbuch zum Weitergeben). .nnotes-, .pnotes- und .noahpalle-Dateien öffnest du über „Neu“ → „Dokument öffnen (.nnotes) …“ oder per Doppelklick.' },

  { h2: '12. Synchronisierung' },
  { p: 'Seitenleiste der Bibliothek → „Synchronisierung“: Nextcloud (Anmeldung im Browser oder App-Passwort), Google Drive, iCloud Drive, ein eigener Ordner (OneDrive, Dropbox, NAS, USB-Stick) oder ein eigener WebDAV-Server. Cloud-Ordner werden automatisch gefunden.' },
  { p: 'Auf Wunsch wird beim Öffnen und Schließen eines Notizbuchs automatisch abgeglichen. Konflikte werden als Kopie angelegt, Löschungen nur nach Rückfrage übertragen. Passwörter werden verschlüsselt (Windows DPAPI) gespeichert.' },

  { h2: '13. Tastenkürzel' },
  { p: 'Werkzeuge: P Stift · H Textmarker · E Radierer · L Lasso · S Formen · T Text · N Haftnotiz · J Sprungmarke · I Bilder · K Laserpointer · C Kommentar · V Auswählen' },
  { p: 'Bearbeiten: Strg+Z Rückgängig · Strg+Y Wiederholen · Strg+C/X/V Kopieren/Ausschneiden/Einfügen · Strg+D Duplizieren · Strg+A Alles auswählen · Strg+G Gruppieren · Strg+Umschalt+G Gruppierung aufheben · Entf Löschen · Esc Auswahl aufheben' },
  { p: 'Ansicht und Seiten: Strg++ / Strg+− Zoom · Strg+0 oder Doppelklick auf die Seite: Seitenbreite · Bild↑/Bild↓ Seite zurück/vor · R Seite drehen · B Lesezeichen · Strg+E Exportieren · F11 Vollbild · Strg+F Suche (Bibliothek)' },

  { h2: '14. Tipps' },
  { p: 'Auf Tablets wie dem Surface läuft nNotes am flüssigsten mit Netzteil und dem Windows-Energiemodus „Beste Leistung“. PowerPoint-Folien als PDF mit „Minimale Größe“ exportieren – das rendert deutlich schneller.' },
  { p: 'Deine Daten liegen lokal unter %APPDATA%\\nNotes (Bibliothek → „Speicherort öffnen“).' },
  { note: 'Wünsche und Fehler bitte als Issue auf GitHub: github.com/trainspotternono/pnotes/issues' },
];

/** English version (used for every UI language except German). */
export const MANUAL_EN: Block[] = [
  { h1: 'nNotes – User Guide' },
  { p: 'Welcome! nNotes is your note-taking app for Windows: handwriting, annotating PDFs, sticky notes, shapes and images – everything stored locally on your PC.' },
  { note: 'This document is just a guide. When you no longer need it: in the library, right-click it → “Move to trash”, then “Delete permanently” in the Trash. It will not be created again.' },
  { h2: 'Contents' },
  { p: '1. Library  ·  2. Creating notebooks and PDFs  ·  3. The editor  ·  4. Writing and drawing  ·  5. Quick pens  ·  6. Selecting and grouping  ·  7. Text and sticky notes  ·  8. Images, laser pointer, comments  ·  9. Pages and bookmarks  ·  10. Touch display and whiteboard pen  ·  11. Export  ·  12. Sync  ·  13. Keyboard shortcuts  ·  14. Tips' },

  { h2: '1. Library' },
  { p: 'On the left you find Documents, Recent, Favourites, Trash and your folders. At the top: search (Ctrl+F), sorting and “New” for notebooks, folders, PDF import and opening .nnotes documents.' },
  { p: 'Right-click a notebook: Open, Rename, Change cover, Duplicate, Move (into a folder), Export as .nnotes, Move to trash. Notebooks and folders can also be dragged into folders.' },
  { p: 'Open documents appear as tabs at the top – in the library as well. Click to switch, × or middle-click to close. nNotes remembers the last page you viewed in every document.' },

  { h2: '2. Creating notebooks and PDFs' },
  { p: '“New” → “Notebook”: choose title, cover colour (including a custom colour), paper template (blank, ruled, squared, dotted), paper colour, size (A3 to A6, Letter, Legal …) and orientation.' },
  { p: '“New” → “Import PDF …” creates a notebook from a PDF; page ranges are possible. In an open notebook, the More menu (⋯) → “Insert PDF pages …” adds further PDF pages. Tip: export PowerPoint slides as PDF.' },

  { h2: '3. The editor' },
  { p: 'Title bar: back to the library, page sidebar on/off, tabs, “Page x of y”, rotate, bookmark, export, full screen (F11) and comments. In the editor, full screen shows only the current page filling the screen and the movable tool bar. Turn pages with the arrows at the bottom right (drag the grip between them to move them anywhere, double-click it to reset), the arrow keys or Page Up/Page Down (presenters work too). Exit with F11, Esc or the button at the end of the tool bar.' },
  { p: 'Second bar: undo/redo, “Select”, the 8 quick pens, the whiteboard pen (Fine/Thick), touch settings, zoom, “Add page” and the More menu (⋯) with scroll direction, “Go to page”, insert PDF pages, export, settings and page commands.' },
  { p: 'The floating drawing bar holds all tools and their settings. Drag it by the ⠿ handle: at the top/bottom it docks horizontally, at the left/right vertically. Double-click the handle to bring it back to the top.' },

  { h2: '4. Writing and drawing' },
  { p: 'Pen (P): fountain pen, ballpoint or brush – click the pen icon again to open its options. Colour: pick a colour dot; clicking the active dot again opens the colour picker with “Custom colour”.' },
  { p: 'Width: three widths; clicking the active width dot again opens a slider (pen 0.3–16 pt, highlighter 3–48 pt). Line style: solid, dashed or dotted.' },
  { p: 'Highlighter (H) draws semi-transparent strokes. Shapes (S): draw freehand – when you lift the pen it becomes a line, arrow, circle/ellipse, rectangle or triangle. Holding the pen still at the end of a stroke also creates a clean shape.' },
  { p: 'Eraser (E): “Whole stroke” or “Precision”, three sizes, optionally highlighter only. Many pens have an eraser button – it erases automatically.' },

  { h2: '5. Quick pens' },
  { p: 'Next to “Select” there are 8 quick pens. One click sets tool, pen type, colour and width at once – e.g. from black ballpoint to thick highlighter. Right-click (or long-press) saves the current pen to that slot.' },

  { h2: '6. Selecting and grouping' },
  { p: '“Select” (V): tap items or drag a frame; Shift/Ctrl adds to the selection. Lasso (L): draw around items. Selected items can be moved, resized at the corners and rotated with the handle at the top.' },
  { p: 'The selection bar offers change colour (including custom colours), cut, copy, duplicate, group, save as image, embed and delete.' },
  { p: 'Group (Ctrl+G): e.g. combine a rectangle and the text inside it – afterwards both are always selected and moved together. Ctrl+Shift+G ungroups.' },

  { h2: '7. Text and sticky notes' },
  { p: 'Text (T): tap the page and type. Font, size, colour, background and alignment are in the bar. “Embed text” makes the text a fixed part of the page.' },
  { p: 'Sticky note (N): tap the page = new note. Tap a note = type with the keyboard; with the pen or highlighter you can write directly on the note – the handwriting moves with the note.' },
  { p: 'In the sticky note bar: colour (including a custom colour via the rainbow button), font and opacity – opacity only makes the paper transparent, the writing stays fully readable. While editing, a handle at the bottom right lets you resize the note. Text and handwriting keep their size.' },
  { p: 'Jump mark (J): tap the page, choose a name and colour and pick another mark under “Jumps to” – in this or another document. After that a click on the mark jumps to the target; if the document is not open, it is opened. “Back” in the message at the bottom returns you to where you were. To edit, right-click or tap the mark with the jump mark tool; drag to move. “All jump marks” (tool bar or ⋯ menu) lists and manages the marks of all documents.' },
  { p: 'Two fingers on shapes and sticky notes: place the first finger on a rectangle, another shape or a sticky note, add the second and spread or pinch – the object grows or shrinks instead of the page zooming. For sticky notes only the paper grows; the writing keeps its size. On empty areas the gesture zooms as usual.' },
  { p: 'Simple jump marks: choose “Simple” at the top of the jump mark tool. Then just pick a colour and tap the page – the mark automatically gets the next number of that colour (1, 2, 3 …), without a dialog. Each colour counts on its own, across all documents. A click on a mark jumps to the next number of the same colour (after the last one back to 1), opening other documents as needed. The button next to the colours shows which numbers of the selected colour are in which document; tap a number to go there. “Detailed” switches back to named marks with a freely chosen target.' },
  { p: 'Templates: next to the paper there are templates (To-do, Important, Question, Idea, Appointment …). Drag onto the page = new note, drag onto a note = apply colour and text. Every template has a colour button; “As template” saves your own templates.' },
  { note: 'Try it: select the sticky note tool (N) and drag a template here!' },

  { h2: '8. Images, laser pointer, comments' },
  { p: 'Images (I): insert an image or GIF, stickers, crop. You can also drag images into the window or paste them (Ctrl+V).' },
  { p: 'Laser pointer (K): for pointing during presentations – dot or trail, fades after 2 s and is not saved.' },
  { p: 'Comment (C): tap the page and write a comment; replies, “resolved” and the list of all comments via the speech-bubble icon at the top right.' },

  { h2: '9. Pages and bookmarks' },
  { p: 'Page sidebar on the left: tap a thumbnail to jump to the page, drag to reorder, right-click or “…” opens the page menu: insert before/after, duplicate, copy/paste, rotate, bookmark, change template, clear page, clear all pages, delete.' },
  { p: 'Bookmarks: icon on the page thumbnail, button in the title bar or key B. The filter at the top of the page sidebar shows only bookmarked pages.' },
  { p: '“Clear page” / “Clear all pages” (eraser bar or More menu): choose what to remove – handwriting, shapes, text, sticky notes, images, comments. Ctrl+Z restores everything.' },

  { h2: '10. Touch display and whiteboard pen' },
  { p: 'Hand icon: “Draw with finger” on/off. Off = fingers scroll and zoom (pen and mouse draw). Two fingers close together always pan and zoom.' },
  { p: 'Touch settings (presentation icon): large display, tip detection with calibration, two-sided mode (left and right half of the display with their own pen) and palm detection.' },
  { p: 'Whiteboard pen: in the bar, “Fine” and “Thick” set the colour of the fine and the thick pen tip (or “Same as current pen”). The colours apply when tip detection is switched on.' },

  { h2: '11. Export' },
  { p: 'Export (Ctrl+E): PDF (with or without sticky notes/comments), PNG per page or .nnotes (the complete notebook for sharing). Open .nnotes, .pnotes and .noahpalle files via “New” → “Open document (.nnotes) …” or by double-clicking.' },

  { h2: '12. Sync' },
  { p: 'Library sidebar → “Sync”: Nextcloud (sign in via browser or app password), Google Drive, iCloud Drive, a custom folder (OneDrive, Dropbox, NAS, USB stick) or your own WebDAV server. Cloud folders are found automatically.' },
  { p: 'Optionally nNotes syncs automatically when a notebook is opened and closed. Conflicts are kept as a copy, deletions are only transferred after confirmation. Passwords are stored encrypted (Windows DPAPI).' },

  { h2: '13. Keyboard shortcuts' },
  { p: 'Tools: P pen · H highlighter · E eraser · L lasso · S shapes · T text · N sticky note · J jump mark · I images · K laser pointer · C comment · V select' },
  { p: 'Editing: Ctrl+Z undo · Ctrl+Y redo · Ctrl+C/X/V copy/cut/paste · Ctrl+D duplicate · Ctrl+A select all · Ctrl+G group · Ctrl+Shift+G ungroup · Del delete · Esc clear selection' },
  { p: 'View and pages: Ctrl++ / Ctrl+− zoom · Ctrl+0 or double-click the page: page width · Page Up/Page Down previous/next page · R rotate page · B bookmark · Ctrl+E export · F11 full screen · Ctrl+F search (library)' },

  { h2: '14. Tips' },
  { p: 'On tablets such as the Surface, nNotes runs most smoothly when plugged in and with the Windows power mode “Best performance”. Export PowerPoint slides as PDF with “Minimum size” – that renders much faster.' },
  { p: 'Your data is stored locally in %APPDATA%\\nNotes (Library → “Open storage location”).' },
  { note: 'Feature requests and bugs: please open an issue on GitHub: github.com/trainspotternono/pnotes/issues' },
];

export const manualBlocks = (lang: ManualLang) => (lang === 'de' ? MANUAL : MANUAL_EN);

const MARGIN = 48;
const STYLE = {
  h1: { size: 28, gapBefore: 0, gapAfter: 14, color: PALETTE.crimson },
  h2: { size: 19, gapBefore: 18, gapAfter: 6, color: PALETTE.crimson },
  p: { size: 12, gapBefore: 0, gapAfter: 8, color: PALETTE.slate900 },
} as const;

let n = 0;
const id = (p: string) => `${MANUAL_ID}-${p}-${++n}`;

/** Anleitung auf A4-Seiten verteilen (Texte als Textfelder, Hinweise als Haftnotizen). */
export function buildManualPages(measure: (t: Pick<TextObj, 'text' | 'font' | 'size' | 'w' | 'sticky'>) => number = measureTextHeight, lang: ManualLang = 'de'): Page[] {
  n = 0;
  const { w: pw, h: ph } = pageSize('A4', 'portrait');
  const width = pw - 2 * MARGIN;
  const pages: Page[] = [];
  let objects: PageObject[] = [];
  let y = MARGIN;
  const flush = () => {
    pages.push({ id: id('page'), template: 'blank', strokes: [], objects, comments: [] });
    objects = [];
    y = MARGIN;
  };
  for (const b of manualBlocks(lang)) {
    if ('note' in b) {
      const size = 14;
      const w = Math.min(260, width);
      const h = Math.max(110, measure({ text: b.note, font: 'hand', size, w, sticky: true }));
      if (y + h > ph - MARGIN && objects.length) flush();
      objects.push({ id: id('note'), type: 'text', sticky: true, cx: pw - MARGIN - w / 2, cy: y + h / 2, w, h, rotation: 0, text: b.note, font: 'hand', size, color: PALETTE.slate900, background: PALETTE.slate200, align: 'left' });
      y += h + 14;
      continue;
    }
    const kind = 'h1' in b ? 'h1' : 'h2' in b ? 'h2' : 'p';
    const text = 'h1' in b ? b.h1 : 'h2' in b ? b.h2 : b.p;
    const st = STYLE[kind];
    const h = measure({ text, font: 'sans', size: st.size, w: width, sticky: false });
    // Überschrift nie allein unten auf einer Seite
    const need = st.gapBefore + h + (kind === 'h2' ? 60 : 0);
    if (y + need > ph - MARGIN && objects.length) flush();
    else y += objects.length ? st.gapBefore : 0;
    objects.push({ id: id(kind), type: 'text', cx: MARGIN + width / 2, cy: y + h / 2, w: width, h, rotation: 0, text, font: 'sans', size: st.size, color: st.color, background: null, align: 'left' });
    y += h + st.gapAfter;
  }
  if (objects.length) flush();
  return pages;
}

export function manualMeta(pageCount: number, now: number, lang: ManualLang = 'de'): NotebookMeta {
  return {
    id: MANUAL_ID,
    title: lang === 'de' ? MANUAL_TITLE : MANUAL_TITLE_EN,
    folderId: null,
    coverColor: PALETTE.crimson,
    template: 'blank',
    paperColor: 'white',
    format: 'A4',
    orientation: 'portrait',
    favorite: true,
    pageCount,
    createdAt: now,
    updatedAt: now,
    openedAt: null,
    trashedAt: null,
  };
}

/** Schon einmal angelegt (auf diesem Gerät)? */
export function manualSeeded(): boolean {
  try {
    return localStorage.getItem(SEEDED_KEY) === '1';
  } catch {
    return true;
  }
}

export function markManualSeeded(): void {
  try {
    localStorage.setItem(SEEDED_KEY, '1');
  } catch {
    /* optional */
  }
}

export const hasManual = (lib: LibraryData) => lib.notebooks.some((x) => x.id === MANUAL_ID);

/**
 * Anleitung anlegen (Notizbuch speichern + in die Bibliothek eintragen). Das „schon angelegt“-Flag setzt der Aufrufer
 * erst, wenn die Anleitung tatsächlich in der Bibliothek steht – so geht sie nicht verloren, falls die Bibliothek
 * genau in diesem Moment neu geladen wird.
 */
export async function seedManual(
  lib: LibraryData,
  save: (c: NotebookContent) => Promise<void>,
  update: (fn: (l: LibraryData) => LibraryData) => void,
  now = Date.now(),
): Promise<boolean> {
  if (manualSeeded() || hasManual(lib)) return false;
  const lang = manualLang();
  const pages = buildManualPages(measureTextHeight, lang);
  await save({ version: 1, id: MANUAL_ID, pages });
  update((l) => (l.notebooks.some((x) => x.id === MANUAL_ID) ? l : { ...l, notebooks: [manualMeta(pages.length, now, lang), ...l.notebooks] }));
  return true;
}
