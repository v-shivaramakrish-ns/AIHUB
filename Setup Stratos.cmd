@echo off
rem Double-click this once. It lets the Start Stratos button on the website open Stratos on this computer.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist node_modules (echo Installing what Stratos needs, one moment... & call npm install --no-audit --no-fund --omit=dev)
node scripts\install-launcher.js %*
echo.
pause
