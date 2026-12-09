@echo off
rem Double-click to restart Stratos after a change. It stops the running Stratos (only a Node program on port 4317)
rem and starts it again in the background. Everyone signed in has to sign in again afterwards.
setlocal
title Restart Stratos

rem Find the Stratos folder: the folder this file is in, or else the folder the Start Stratos link was set up from.
set "ROOT=%~dp0"
if exist "%ROOT%scripts\launch.js" goto :found
for /f "usebackq delims=" %%R in (`powershell -NoProfile -Command "$v = (Get-ItemProperty -Path 'HKCU:\Software\Classes\stratos\shell\open\command' -ErrorAction SilentlyContinue).'(default)'; $vbs = $v.Split([char]34) | Where-Object { $_ -like '*launch.vbs' } | Select-Object -First 1; if ($vbs) { Split-Path (Split-Path $vbs) }"`) do set "ROOT=%%R\"
if not exist "%ROOT%scripts\launch.js" (echo Cannot find the Stratos folder. Copy this file into the Stratos project folder and double-click it there. & pause & exit /b 1)
:found
cd /d "%ROOT%"

where node >nul 2>nul || (echo Node.js is not installed. Run Setup Stratos.cmd first. & pause & exit /b 1)
echo Stratos folder: %ROOT%
echo.

echo Stopping Stratos...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }"
for /l %%i in (1,1,20) do (
  powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }" >nul 2>nul && goto :stopped
  timeout /t 1 /nobreak >nul
)
echo Stratos did not stop. Close the window that runs it, then double-click this file again.
pause
exit /b 1

:stopped
echo Starting Stratos...
node "%ROOT%scripts\launch.js"

echo Waiting for Stratos to answer...
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4317/healthz -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul && goto :running
  timeout /t 1 /nobreak >nul
)
echo Stratos did not answer. Look in "%ROOT%data\system\stratos.log" for the reason.
pause
exit /b 1

:running
echo.
echo Stratos is running again. Reload the Stratos page and sign in.
echo.
pause
exit /b 0
