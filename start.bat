@echo off
title HTML to MP4 Offline Studio
cd /d "%~dp0"
echo Starting HTML -^> MP4 Offline Studio...
start "" cmd /c "timeout /t 2 >nul & start http://localhost:4321"
node server.js
pause
