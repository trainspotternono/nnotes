/**
 * Sicherheits-Härtung des Electron-Prozesses (zusätzlich zu contextIsolation, sandbox, CSP):
 *  - Browser-Berechtigungen: nur „In die Zwischenablage schreiben“ (für „Als Bild in die Zwischenablage“);
 *    Kamera, Mikrofon, Standort, Benachrichtigungen, Bildschirmfreigabe usw. werden immer abgelehnt.
 *  - Geräte-Zugriff (USB, HID, seriell, Bluetooth): immer abgelehnt.
 *  - Keine eingebetteten Fremdinhalte (<webview>), keine neuen Fenster, keine Navigation weg von der App.
 *  - Downloads nur für in der App erzeugte Dateien (blob:/data:, z. B. „Als Bild speichern“).
 */
import { app, session, type Session, type WebContents } from 'electron';

/** Einzige erlaubte Berechtigung */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);

export const isAllowedPermission = (permission: string) => ALLOWED_PERMISSIONS.has(permission);

/** Download nur für URLs, die die App selbst erzeugt hat */
export const isInternalDownload = (url: string) => url.startsWith('blob:') || url.startsWith('data:');

export function hardenSession(ses: Session = session.defaultSession) {
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(isAllowedPermission(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => isAllowedPermission(permission));
  ses.setDevicePermissionHandler(() => false);
  ses.on('select-hid-device', (e, _details, callback) => {
    e.preventDefault();
    callback('');
  });
  ses.on('select-serial-port', (e, _ports, _wc, callback) => {
    e.preventDefault();
    callback('');
  });
  ses.on('select-usb-device', (e, _details, callback) => {
    e.preventDefault();
    callback();
  });
  ses.on('will-download', (e, item) => {
    if (!isInternalDownload(item.getURL())) e.preventDefault();
  });
}

/** Für jedes WebContents (auch künftige): keine <webview>, keine neuen Fenster. Navigation regelt das Hauptfenster selbst. */
export function hardenAllWebContents() {
  app.on('web-contents-created', (_e, contents: WebContents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
