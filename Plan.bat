@echo off
title Plan Service - BP_Palembang
cd /d "%~dp0"

echo ===================================================
echo    MEMULAI PLAN SERVICE - BP_PALEMBANG
echo ===================================================
echo.
echo Direktori Kerja : %~dp0
echo Alamat Web UI   : http://localhost:5174/
echo Port Server     : 5174 (127.0.0.1)
echo.

:: 1. Cek apakah Node.js sudah terpasang
where node >nul 2>&1
if errorlevel 1 (
    echo [PERINGATAN] Node.js belum terinstall pada laptop ini!
    echo Menjalankan script instalasi otomatis...
    echo.
    call "%~dp0INSTALL_DAN_JALANKAN.bat"
    exit /b %errorlevel%
)

:: 2. Cek apakah port 5174 sudah terpakai
netstat -ano | findstr LISTENING | findstr ":5174 " >nul
if not errorlevel 1 (
    echo [INFO] Port 5174 sudah aktif. Server mungkin sudah berjalan.
    echo        Membuka http://localhost:5174/ di browser...
    echo.
    start http://localhost:5174/
    timeout /t 2 /nobreak >nul
    exit /b 0
)

:: 3. Cek apakah node_modules sudah terinstall
if not exist "node_modules\" (
    echo [INFO] Folder node_modules belum ditemukan. Menginstall dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] Gagal menginstall dependencies.
        pause
        exit /b 1
    )
)

echo Menyiapkan server dan membuka browser...
echo.

:: Buka browser secara otomatis setelah jeda 2 detik
start /b "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:5174/"

:: Jalankan Vite Dev Server
npm run dev

if errorlevel 1 (
    echo.
    echo [ERROR] Server berhenti karena terjadi kesalahan.
    pause
)