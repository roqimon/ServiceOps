@echo off
setlocal enabledelayedexpansion
title Setup & Install - Plan Service BP Palembang
cd /d "%~dp0"

echo =======================================================
echo    INSTALLASI OTOMATIS: PLAN SERVICE - BP PALEMBANG
echo =======================================================
echo.
echo Direktori: %~dp0
echo.

:: 1. Cek apakah Node.js sudah terpasang
echo [1/4] Memeriksa Node.js runtime...
where node >nul 2>&1
if errorlevel 1 (
    echo [PERINGATAN] Node.js belum terinstall di laptop ini.
    echo Mengunduh dan menginstall Node.js secara otomatis...
    echo Harap tunggu beberapa saat...
    echo.
    
    :: Coba install via winget jika tersedia
    where winget >nul 2>&1
    if not errorlevel 1 (
        echo [INFO] Menginstall Node.js via Windows Package Manager...
        winget install OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements --silent
    ) else (
        echo [INFO] Mengunduh installer Node.js LTS dari nodejs.org...
        powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest -Uri 'https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi' -OutFile '%TEMP%\nodejs_installer.msi'"
        echo [INFO] Menjalankan installer Node.js...
        msiexec /i "%TEMP%\nodejs_installer.msi" /quiet /norestart
        del /f /q "%TEMP%\nodejs_installer.msi" >nul 2>&1
    )

    :: Refresh PATH environment
    set "PATH=%ProgramFiles%\nodejs;%ProgramFiles(x86)%\nodejs;%APPDATA%\npm;%PATH%"
    
    where node >nul 2>&1
    if errorlevel 1 (
        echo.
        echo [CATATAN] Jika instalasi baru saja selesai, restart Command Prompt atau laptop Anda.
        echo Atau unduh manual dari: https://nodejs.org/
        pause
        exit /b 1
    )
    echo [SUKSES] Node.js berhasil dipasang!
) else (
    for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
    echo [OK] Node.js terdeteksi: !NODE_VER!
)

:: 2. Cek dependensi modul (node_modules)
echo.
echo [2/4] Memeriksa pustaka dependensi (node_modules)...
if not exist "node_modules\" (
    echo Folder node_modules belum ada. Mengunduh dependensi (npm install)...
    call npm install
    if errorlevel 1 (
        echo [ERROR] Gagal menginstall dependencies. Pastikan laptop terhubung ke internet.
        pause
        exit /b 1
    )
    echo [OK] Dependensi berhasil diinstall.
) else (
    echo [OK] Folder node_modules sudah tersedia lengkap.
)

:: 3. Membuat Pintasan di Desktop
echo.
echo [3/4] Membuat Shortcut di Desktop Windows...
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
echo [OK] Shortcut 'Plan Service - BP Palembang' berhasil dibuat di Desktop!

:: 4. Meluncurkan Aplikasi
echo.
echo [4/4] Mempersiapkan peluncuran aplikasi...
echo =======================================================
echo    INSTALLASI SELESAI! APLIKASI SIAP DIGUNAKAN.
echo =======================================================
echo.
echo Di kemudian hari, Anda cukup klik 2x icon 
echo 'Plan Service - BP Palembang' yang ada di Desktop laptop Anda.
echo.
timeout /t 3 >nul

:: Jalankan Plan.bat
call "%~dp0Plan.bat"
