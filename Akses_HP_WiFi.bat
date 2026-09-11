@echo off
setlocal enabledelayedexpansion
title ServiceOps - Akses WiFi HP & Laptop
color 0B

set "IP=localhost"
for /f "tokens=4" %%a in ('route print 0.0.0.0 2^>nul ^| findstr /c:" 0.0.0.0 "') do (
    set "IP=%%a"
)

:MENU
cls
echo ========================================================================
echo         SERVICEOPS - AKSES APLIKASI DARI HP / LAPTOP DI WIFI
echo ========================================================================
echo.
echo  Komputer Host ini terhubung di IP:
echo.
echo     ******************************************************
echo     *                                                    *
echo     *     ALAMAT UNTUK HP / LAPTOP LAIN:                 *
echo     *     http://!IP!:5174                               *
echo     *                                                    *
echo     ******************************************************
echo.
echo  PETUNJUK PENGGUNAAN:
echo  1. Pastikan HP atau Laptop lain terhubung ke WiFi KANTOR yang sama.
echo  2. Buka browser di HP (Google Chrome, Safari, atau Edge).
echo  3. Ketik alamat: http://!IP!:5174
echo  4. Selesai! Data yang diinput di HP langsung tersinkronisasi.
echo.
echo ========================================================================
echo  STATUS SISTEM:

netstat -ano | findstr LISTENING | findstr ":5174 " >nul
if errorlevel 1 (
    echo  [!] Server ServiceOps BELUM AKTIF.
    echo      Tekan 1 untuk memulai server sekarang.
) else (
    echo  [v] Server ServiceOps SEDANG AKTIF di Port 5174 (Siap Diakses).
)

netsh advfirewall firewall show rule name="ServiceOps Port 5174" >nul 2>&1
if errorlevel 1 (
    echo  [!] Izin Windows Firewall belum terpasang.
    echo      (Jika HP gagal membuka halaman, jalankan opsi 2 di bawah).
) else (
    echo  [v] Windows Firewall Port 5174 SUDAH DIIZINKAN.
)
echo ========================================================================
echo.
echo  PILIHAN MENU:
echo  [1] Mulai Server ServiceOps (jika belum jalan)
echo  [2] Buka Izin Firewall Port 5174 (Klik jika HP tidak bisa terhubung)
echo  [3] Buka ServiceOps di Browser Laptop ini
echo  [4] Salin Alamat URL HP ke Clipboard
echo  [5] Keluar
echo.
set /p "choice=Pilih nomor (1-5): "

if "!choice!"=="1" goto START_SERVER
if "!choice!"=="2" goto FIX_FIREWALL
if "!choice!"=="3" goto OPEN_BROWSER
if "!choice!"=="4" goto COPY_URL
if "!choice!"=="5" exit /b
goto MENU

:START_SERVER
echo.
echo [Memulai ServiceOps...]
cd /d "D:\Apps\ServiceOps"
start "ServiceOps - Port 5174" cmd /k "npm run dev"
timeout /t 3 >nul
goto MENU

:FIX_FIREWALL
echo.
echo [Membuka izin Windows Firewall...]
powershell -NoProfile -Command "Start-Process cmd -ArgumentList '/c netsh advfirewall firewall add rule name=\"ServiceOps Port 5174\" dir=in action=allow protocol=TCP localport=5174' -Verb RunAs -Wait"
echo Izin firewall selesai diproses.
timeout /t 2 >nul
goto MENU

:OPEN_BROWSER
start http://localhost:5174/
goto MENU

:COPY_URL
echo|set /p="http://!IP!:5174" | clip
echo.
echo [BERHASIL] Alamat http://!IP!:5174 telah disalin ke clipboard!
timeout /t 2 >nul
goto MENU
