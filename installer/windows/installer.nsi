; SparxSolver NSIS installer
; Build with installer/build.mjs. Everything is installed inside $INSTDIR.

!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "2.0.0"
!endif
!ifndef STAGE
  !error "STAGE define is required (path to staged payload)"
!endif
!ifndef OUTFILE
  !error "OUTFILE define is required"
!endif

Unicode true
Name "SparxSolver"
Caption "SparxSolver Installer"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\SparxSolver"
InstallDirRegKey HKCU "Software\SparxSolver" "InstallDir"
RequestExecutionLevel user
Icon "${STAGE}\SparxSolver.ico"
UninstallIcon "${STAGE}\SparxSolver.ico"
BrandingText "SparxSolver"

VIProductVersion "2.0.0.0"
VIAddVersionKey "ProductName" "SparxSolver"
VIAddVersionKey "FileDescription" "SparxSolver Installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Sparx Liberation Front"

!define MUI_ABORTWARNING
!define MUI_ICON "${STAGE}\SparxSolver.ico"
!define MUI_UNICON "${STAGE}\SparxSolver.ico"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_RUN "$INSTDIR\runtime\node\node.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS '$\"$INSTDIR\app\dist_server\index.js$\"'
!define MUI_FINISHPAGE_RUN_TEXT "Start SparxSolver now"
!define MUI_FINISHPAGE_LINK "SparxSolver on GitHub"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/Sparx-Liberation-Front/SparxSolver"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ; Close an older running instance before replacing files.
  FindWindow $0 "" "SparxSolver"
  StrCmp $0 0 done
  MessageBox MB_OK|MB_ICONINFORMATION "SparxSolver is running. Close it before installing." /SD IDOK
done:
FunctionEnd

Section "SparxSolver" SecMain
  SetOutPath "$INSTDIR"
  File /r "${STAGE}\*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\SparxSolver"
  CreateShortCut "$SMPROGRAMS\SparxSolver\SparxSolver.lnk" "$INSTDIR\runtime\node\node.exe" '"$INSTDIR\app\dist_server\index.js"' "$INSTDIR\SparxSolver.ico" 0 SW_SHOWNORMAL "" "SparxSolver"
  CreateShortCut "$SMPROGRAMS\SparxSolver\Uninstall SparxSolver.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\SparxSolver.ico" 0
  CreateShortCut "$DESKTOP\SparxSolver.lnk" "$INSTDIR\runtime\node\node.exe" '"$INSTDIR\app\dist_server\index.js"' "$INSTDIR\SparxSolver.ico" 0 SW_SHOWNORMAL "" "SparxSolver"

  WriteRegStr HKCU "Software\SparxSolver" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "DisplayName" "SparxSolver"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "Publisher" "Sparx Liberation Front"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "DisplayIcon" "$INSTDIR\SparxSolver.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  ; Stop any running SparxSolver app or browser from this install folder so nothing stays locked.
  DetailPrint "Closing running SparxSolver processes..."
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $$_.CommandLine -like $\"*$INSTDIR*$\" -and $$_.Name -ne $\"powershell.exe$\" -and $$_.Name -ne $\"Un_A.exe$\" -and $$_.Name -ne $\"Au_.exe$\" } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  Sleep 2000
  Delete "$DESKTOP\SparxSolver.lnk"
  RMDir /r "$SMPROGRAMS\SparxSolver"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SparxSolver"
  DeleteRegKey HKCU "Software\SparxSolver"
  RMDir /r "$APPDATA\SparxSolver"
  RMDir /r "$INSTDIR"
  ; Retry with PowerShell in case the app was just closing and left locked files.
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "1..3 | ForEach-Object { Remove-Item -LiteralPath $\"$APPDATA\SparxSolver$\" -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $\"$INSTDIR$\" -Recurse -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 700 }"'
  RMDir /r "$APPDATA\SparxSolver"
  RMDir /r "$INSTDIR"
SectionEnd
