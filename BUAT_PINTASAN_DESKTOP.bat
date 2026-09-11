@echo off
title Buat Shortcut Desktop - Plan Service
cd /d "%~dp0"

echo Membuat Shortcut di Desktop Windows...
set "DESKTOP_SCRIPT=%TEMP%\create_shortcut_%RANDOM%.vbs"
(
    echo Set oWS = WScript.CreateObject("WScript.Shell"^)
    echo sLinkFile = oWS.SpecialFolders("Desktop"^) ^& "\Plan Service - BP Palembang.lnk"
    echo Set oLink = oWS.CreateShortcut(sLinkFile^)
    echo oLink.TargetPath = "%~dp0Plan.bat"
    echo oLink.WorkingDirectory = "%~dp0"
    echo oLink.Description = "Aplikasi Plan Service - BP Palembang"
    echo oLink.IconLocation = "shell32.dll,278"
    echo oLink.Save
) > "%DESKTOP_SCRIPT%"
cscript //nologo "%DESKTOP_SCRIPT%"
del /f /q "%DESKTOP_SCRIPT%" >nul 2>&1

echo.
echo [SUKSES] Shortcut 'Plan Service - BP Palembang' berhasil dibuat di Desktop Anda!
echo.
timeout /t 3
