; the wizard adds the launcher to the Windows autostart; uninstalling takes it out again (settings and wallpapers stay)
!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "CouchOS Launcher"
!macroend
