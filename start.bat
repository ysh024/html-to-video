@echo off
title HTML to MP4 Offline Studio
cd /d "%~dp0"

echo ======================================================
echo    HTML -^> MP4 Offline Studio
echo ======================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js is not installed on this PC.
  echo     Please install the LTS version from https://nodejs.org
  echo     Then double-click start.bat again.
  echo.
  pause
  start https://nodejs.org/
  exit /b 1
)

if not exist "node_modules\puppeteer-core" (
  echo [1/2] First-time setup: installing dependencies...
  echo       This only happens once and may take a minute.
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo [!] npm install failed. Check your internet connection and retry.
    pause
    exit /b 1
  )
  echo.
)

echo Starting local Studio at http://localhost:4321 ...
echo Keep this window open while rendering videos.
echo.
start "" cmd /c "timeout /t 2 >nul & start http://localhost:4321"
node server.js
pause
