@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

echo.
echo ========================================================
echo   karantina-03 - Yerel Oyuncu Testi Baslaticisi
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi.
  echo Lutfen Node.js LTS kurun ve bu dosyayi tekrar calistirin.
  echo.
  pause
  exit /b 1
)

if not exist "%~dp0package.json" (
  echo [HATA] package.json bulunamadi. Bu dosya karantina-03 proje kokunde calismalidir.
  echo.
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\vite\bin\vite.js" (
  echo [HATA] Proje bagimliliklari node_modules eksik.
  echo Cozum: Bu klasorde bir terminal acip npm install komutunu calistirin.
  echo Ardindan bu dosyaya tekrar cift tiklayin.
  echo.
  pause
  exit /b 1
)

node "%~dp0tools\launch-playtest.mjs" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo [HATA] Baslatici hata ile sonlandi. Kod: %RC%
  pause
  exit /b %RC%
)
exit /b 0
