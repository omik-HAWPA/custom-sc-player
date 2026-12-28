# Custom directory page uses the Windows folder picker and NSIS path validation.
# Only the interactive installer asks. Automatic updates reuse InstallLocation.
!ifndef BUILD_UNINSTALLER
  !define MUI_BGCOLOR "121927"
  !define MUI_TEXTCOLOR "F4F7FF"
  !define MUI_CUSTOMFUNCTION_GUIINIT scWindow
  !define MUI_DIRECTORYPAGE_BGCOLOR "0E1420"
  !define MUI_DIRECTORYPAGE_TEXTCOLOR "F4F7FF"
  !define MUI_FINISHPAGE_NOREBOOTSUPPORT

  # Use an icon outside the executable so Explorer can read it during an upgrade.
  # Fresh installs only. Preserved/renamed links are updated in place by the app.
  !macro customInstall
    ${If} $keepShortcuts == "false"
    ${AndIfNot} ${isNoDesktopShortcut}
    ${AndIf} ${FileExists} "$newDesktopLink"
    ${AndIf} ${FileExists} "$INSTDIR\resources\sc-player.ico"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$INSTDIR\resources\sc-player.ico" 0 "" "" "${APP_DESCRIPTION}"
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
      System::Call 'Shell32::SHChangeNotify(i 0x2000, i 0x5, w "$newDesktopLink", p 0)'
    ${EndIf}
  !macroend

  !macro customWelcomePage
    # Replace the stock directory page with the same page and custom callbacks below.
    !ifdef allowToChangeInstallationDirectory
      !undef allowToChangeInstallationDirectory
      !define SC_PICK_DIRECTORY
    !endif
  !macroend

  !macro customInstallMode
    # Keep the existing per-user install model without an extra elevation dialog.
    StrCpy $isForceCurrentInstall "1"
  !macroend

  !macro scDarkButton control
    System::Call 'uxtheme::SetWindowTheme(p ${control}, w "DarkMode_Explorer", p 0)'
  !macroend

  !macro customPageAfterChangeDir
    !ifdef SC_PICK_DIRECTORY
      !insertmacro skipPageIfUpdated
      !define MUI_PAGE_CUSTOMFUNCTION_SHOW scDirectory
      !define MUI_PAGE_HEADER_TEXT "Custom SC Player"
      !define MUI_PAGE_HEADER_SUBTEXT "Windows x64"
      !define MUI_DIRECTORYPAGE_TEXT_TOP " "
      !define MUI_DIRECTORYPAGE_TEXT_DESTINATION " "
      !insertmacro MUI_PAGE_DIRECTORY
      !define MUI_PAGE_CUSTOMFUNCTION_PRE scCheckPath
    !endif
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW scProgress
  !macroend

  !macro customHeader
    Function scWindow
      SetCtlColors $HWNDPARENT F4F7FF 121927
      SetCtlColors $mui.Header.Text A6CFFF 121927
      SetCtlColors $mui.Header.SubText B9C8E1 121927
      ShowWindow $mui.Branding.Text ${SW_HIDE}
      ShowWindow $mui.Branding.Background ${SW_HIDE}
      GetDlgItem $0 $HWNDPARENT 1040
      ShowWindow $0 ${SW_HIDE}
      ShowWindow $mui.Line.Standard ${SW_HIDE}
      ShowWindow $mui.Line.FullWindow ${SW_HIDE}
      !insertmacro scDarkButton $mui.Button.Next
      !insertmacro scDarkButton $mui.Button.Cancel
      !insertmacro scDarkButton $mui.Button.Back
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
    FunctionEnd

    Function scDirectory
      SetCtlColors $mui.DirectoryPage F4F7FF 121927
      SetCtlColors $mui.DirectoryPage.Text B9C8E1 121927
      SetCtlColors $mui.DirectoryPage.SpaceRequired B9C8E1 121927
      SetCtlColors $mui.DirectoryPage.SpaceAvailable B9C8E1 121927
      ShowWindow $mui.DirectoryPage.DirectoryBox ${SW_HIDE}
      # Size the controls relative to the dialog instead of assuming 96 DPI.
      System::Call '*(i 0,i 0,i 0,i 0)p.r1'
      System::Call 'user32::GetClientRect(p $mui.DirectoryPage,p r1)'
      System::Call '*$1(i,i,i .r2,i .r3)'
      System::Free $1
      IntOp $4 $2 * 76
      IntOp $4 $4 / 100
      IntOp $5 $2 * 79
      IntOp $5 $5 / 100
      IntOp $6 $2 - $5
      IntOp $7 $3 * 43
      IntOp $7 $7 / 100
      IntOp $8 $3 / 8
      System::Call 'user32::MoveWindow(p $mui.DirectoryPage.Directory,i 0,i r7,i r4,i r8,i 1)'
      System::Call 'user32::MoveWindow(p $mui.DirectoryPage.BrowseButton,i r5,i r7,i r6,i r8,i 1)'
      IntOp $7 $3 * 68
      IntOp $7 $7 / 100
      System::Call 'user32::MoveWindow(p $mui.DirectoryPage.SpaceRequired,i 0,i r7,i r2,i r8,i 1)'
      IntOp $7 $7 + $8
      System::Call 'user32::MoveWindow(p $mui.DirectoryPage.SpaceAvailable,i 0,i r7,i r2,i r8,i 1)'
      GetDlgItem $1 $HWNDPARENT 1036
      ShowWindow $1 ${SW_HIDE}
      ShowWindow $mui.Button.Back ${SW_HIDE}
      !insertmacro scDarkButton $mui.DirectoryPage.BrowseButton
      CreateFont $0 "Segoe UI" 11 700
      SendMessage $mui.Header.Text ${WM_SETFONT} $0 1
      CreateFont $0 "Segoe UI" 10 400
      SendMessage $mui.DirectoryPage.Text ${WM_SETFONT} $0 1
      ${If} $LANGUAGE == 1049
        SendMessage $mui.Header.Text ${WM_SETTEXT} 0 "STR:Куда установить плеер?"
        SendMessage $mui.Header.SubText ${WM_SETTEXT} 0 "STR:Custom SC Player   /   Windows x64"
        SendMessage $mui.DirectoryPage.Text ${WM_SETTEXT} 0 "STR:Выбери папку для установки Custom SC Player.$\r$\nОбновления будут ставиться в эту же папку.$\r$\n$\r$\nПапка установки"
      ${Else}
        SendMessage $mui.Header.Text ${WM_SETTEXT} 0 "STR:Where should the player be installed?"
        SendMessage $mui.Header.SubText ${WM_SETTEXT} 0 "STR:Custom SC Player   /   Windows x64"
        SendMessage $mui.DirectoryPage.Text ${WM_SETTEXT} 0 "STR:Choose a folder or keep the suggested location.$\r$\nUpdates will use the same folder.$\r$\n$\r$\nInstallation folder"
      ${EndIf}
    FunctionEnd

    Function scCheckPath
      ${If} ${isUpdated}
        Return
      ${EndIf}
      # NSIS assigns the typed path after DirectoryLeave. Validate it just before copying.
      # Keep the program in its own folder, even when a drive root is selected.
      StrCpy $1 $INSTDIR 1 -1
      ${If} $1 == "\"
        StrCpy $INSTDIR $INSTDIR -1
      ${EndIf}
      ${GetFileName} "$INSTDIR" $0
      ${If} $0 != "${APP_FILENAME}"
      ${AndIf} $INSTDIR != $perUserInstallationFolder
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${EndIf}
    FunctionEnd

    Function scProgress
      SetCtlColors $mui.InstFilesPage F4F7FF 121927
      SetCtlColors $mui.InstFilesPage.Text B9C8E1 121927
      SetCtlColors $mui.InstFilesPage.Log F4F7FF 0E1420
    FunctionEnd
  !macroend
!endif

