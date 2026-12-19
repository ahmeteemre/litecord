@echo off
title LiteCord
cd /d "%~dp0"

echo LiteCord sunucusu baslatiliyor...
start "LiteCord Server" /min cmd /c "node server.js"

timeout /t 2 /nobreak >nul

where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app=http://localhost:3000 --window-size=1100,740
  exit /b
)

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --window-size=1100,740
  exit /b
)

if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --window-size=1100,740
  exit /b
)

start "" http://localhost:3000
