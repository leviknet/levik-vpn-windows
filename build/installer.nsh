; Levik's own Xray or sing-box left running after a crash keeps their files
; locked, so an update could not replace the core. Only processes next to
; this app's executable are ended; another VPN's xray.exe is left alone.
; Best effort: without administrator rights an elevated core cannot be ended,
; and the app itself stops it before it starts an update.
!macro stopLevikCores
  Push $0
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { ($$_.Name -eq 'xray.exe' -or $$_.Name -eq 'sing-box.exe') -and $$_.ExecutablePath -and (Test-Path -LiteralPath (Join-Path (Split-Path (Split-Path (Split-Path $$_.ExecutablePath))) '${APP_EXECUTABLE_FILENAME}')) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
  Pop $0
  Pop $0
!macroend

!macro customInit
  StrCpy $INSTDIR "$PROGRAMFILES64\Levik VPN"
  ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R0 != ""
  ${AndIf} $R0 != "$INSTDIR"
    MessageBox MB_OK|MB_ICONSTOP "Levik VPN: machine installation is outside the protected directory." /SD IDOK
    SetErrorLevel 21
    Quit
  ${EndIf}
  ClearErrors
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -EncodedCommand "$%LEVIK_NSIS_CHECK%"' $R0
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    MessageBox MB_OK|MB_ICONSTOP "Levik VPN: installation directory permissions could not be verified." /SD IDOK
    SetErrorLevel 22
    Quit
  ${EndIf}
  !insertmacro stopLevikCores
!macroend

!macro customUnInit
  !insertmacro stopLevikCores
!macroend

!macro customInstall
  ; Service binaries inherit restricted access from Program Files. Normalize
  ; owners for a machine installation performed with alternate credentials.
  ClearErrors
  ExecWait '"$SYSDIR\icacls.exe" "$INSTDIR" /setowner *S-1-5-32-544 /T /Q' $R0
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    SetErrorLevel 23
    Abort
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\resources\kill-switch\levik-kill-switch.exe"
    ClearErrors
    ExecWait '"$INSTDIR\resources\kill-switch\levik-kill-switch.exe" disable' $R0
    ${If} ${Errors}
      SetErrorLevel 24
      Abort
    ${EndIf}
    ${If} $R0 != 0
      SetErrorLevel 24
      Abort
    ${EndIf}
  ${EndIf}
  ClearErrors
  ExecWait '"$INSTDIR\resources\kill-switch\levik-vpn-service.exe" install' $R0
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    SetErrorLevel 25
    Abort
  ${EndIf}
!macroend

!macro customUnInstall
  ${If} ${FileExists} "$INSTDIR\resources\kill-switch\levik-vpn-service.exe"
    ClearErrors
    ExecWait '"$INSTDIR\resources\kill-switch\levik-vpn-service.exe" uninstall' $R0
    ${If} ${Errors}
    ${OrIf} $R0 != 0
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\resources\kill-switch\levik-kill-switch.exe"
    ClearErrors
    ExecWait '"$INSTDIR\resources\kill-switch\levik-kill-switch.exe" disable' $R0
    ${If} ${Errors}
      Abort
    ${EndIf}
    ${If} $R0 != 0
      Abort
    ${EndIf}
  ${EndIf}
!macroend
