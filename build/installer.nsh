!include "$%LEVIK_NSIS_CHECK_INCLUDE%"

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
  StrCpy $R2 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
  ${If} ${FileExists} "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    StrCpy $R2 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${EndIf}
  ; Keep the child command short even if the bundled nsExec plug-in has a
  ; smaller command buffer than the installer. Overwrite both fixed values.
  System::Call 'kernel32::SetEnvironmentVariableW(w "LEVIK_PF_A", w "${LEVIK_NSIS_CHECK_HEAD}") i .r8'
  System::Call 'kernel32::SetEnvironmentVariableW(w "LEVIK_PF_B", w "${LEVIK_NSIS_CHECK_TAIL}") i .r9'
  ${If} $8 == 0
  ${OrIf} $9 == 0
    SetErrorLevel 28
    Quit
  ${EndIf}
  nsExec::ExecToStack /TIMEOUT=30000 '"$R2" -NoProfile -NonInteractive -EncodedCommand ${LEVIK_NSIS_CHECK}'
  Pop $R0
  Pop $R1
  System::Call 'kernel32::SetEnvironmentVariableW(w "LEVIK_PF_A", p 0)'
  System::Call 'kernel32::SetEnvironmentVariableW(w "LEVIK_PF_B", p 0)'
  ${If} $R0 != 0
    MessageBox MB_OK|MB_ICONSTOP "Levik VPN: installation directory permissions could not be verified." /SD IDOK
    ${If} $R0 == "error"
      SetErrorLevel 26
    ${ElseIf} $R0 == "timeout"
      SetErrorLevel 27
    ${ElseIf} $R0 == 42
      SetErrorLevel 29
    ${Else}
      SetErrorLevel 22
    ${EndIf}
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
    MessageBox MB_OK|MB_ICONSTOP "Levik VPN: не удалось настроить права на файлы. Сообщите поддержке код W23." /SD IDOK
    SetErrorLevel 23
    Abort
  ${EndIf}
  ; The service clears old filters and restores DNS before reporting Running.
  ; Do not abort before registration on a separate, duplicate cleanup attempt.
  levikInstallService:
  ClearErrors
  ExecWait '"$INSTDIR\resources\kill-switch\levik-vpn-service.exe" install' $R0
  ${If} ${Errors}
    StrCpy $R0 25
  ${ElseIf} $R0 == 0
    ; Verify independently: a helper that returned without registering the
    ; service must not leave the user with a false success screen.
    nsExec::Exec /TIMEOUT=10000 '"$SYSDIR\sc.exe" query LevikVpnNetwork'
    Pop $R1
    ${If} $R1 != 0
      StrCpy $R0 51
    ${EndIf}
  ${EndIf}
  ${If} $R0 != 0
    MessageBox MB_RETRYCANCEL|MB_ICONSTOP "Levik VPN: не удалось запустить сетевую службу (W$R0).$\r$\nПовторить установку службы без переустановки приложения?$\r$\nЕсли ошибка повторится, сообщите поддержке код W$R0." /SD IDCANCEL IDRETRY levikInstallService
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
