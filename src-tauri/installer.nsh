; the wizard adds the launcher to the Windows autostart; uninstalling takes it out again (settings and wallpapers stay)
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "CouchOS Launcher"
  ${EndIf}
!macroend
