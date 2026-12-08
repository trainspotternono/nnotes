; nNotes – Ergänzungen zum electron-builder-NSIS-Installer
!include "LogicLib.nsh"

; Deinstallation: Dateizuordnung .nnotes sauber entfernen (electron-builder lässt sie stehen).
; SHCTX = HKCU bei „Nur für mich“, HKLM bei „Für alle Benutzer“.
; Die Endung wird nur gelöscht, wenn sie noch auf nNotes zeigt (keine fremde Zuordnung zerstören).
; Notizen (%APPDATA%\nNotes bzw. \pNotes) bleiben bewusst erhalten.
!macro customUnInstall
  ReadRegStr $0 SHCTX "Software\Classes\.nnotes" ""
  ${If} $0 == "nNotes.Dokument"
    DeleteRegKey SHCTX "Software\Classes\.nnotes"
  ${Else}
    DeleteRegValue SHCTX "Software\Classes\.nnotes\OpenWithProgids" "nNotes.Dokument"
  ${EndIf}
  ; .pnotes (früherer Name) zeigt ebenfalls auf nNotes
  ReadRegStr $0 SHCTX "Software\Classes\.pnotes" ""
  ${If} $0 == "nNotes.Dokument"
    DeleteRegKey SHCTX "Software\Classes\.pnotes"
  ${Else}
    DeleteRegValue SHCTX "Software\Classes\.pnotes\OpenWithProgids" "nNotes.Dokument"
  ${EndIf}
  DeleteRegKey SHCTX "Software\Classes\nNotes.Dokument"
  ; Explorer über die geänderte Zuordnung informieren (SHCNE_ASSOCCHANGED)
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
