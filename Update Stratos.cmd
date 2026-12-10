@echo off
rem Double-click to get the latest Stratos, install what changed and start it again. Use this one file only.
rem Edits you made by hand to Stratos files are saved as a patch in data\system\hand-changes, then undone for the update.
setlocal
title Update Stratos

rem Find the Stratos folder: the folder this file is in, or else the folder the Start Stratos link was set up from.
set "ROOT=%~dp0"
if exist "%ROOT%scripts\launch.js" goto :found
for /f "usebackq delims=" %%R in (`powershell -NoProfile -Command "$v = (Get-ItemProperty -Path 'HKCU:\Software\Classes\stratos\shell\open\command' -ErrorAction SilentlyContinue).'(default)'; $vbs = $v.Split([char]34) | Where-Object { $_ -like '*launch.vbs' } | Select-Object -First 1; if ($vbs) { Split-Path (Split-Path $vbs) }"`) do set "ROOT=%%R\"
if not exist "%ROOT%scripts\launch.js" (echo Cannot find the Stratos folder. Copy this file into the Stratos project folder and double-click it there. & pause & exit /b 1)
:found
cd /d "%ROOT%"

where node >nul 2>nul || (echo Node.js is not installed. Run Stratos-Setup.cmd first. & pause & exit /b 1)
where git >nul 2>nul || (echo Git is not installed. Run Stratos-Setup.cmd first. & pause & exit /b 1)
echo Stratos folder: %ROOT%
echo.

echo Checking GitHub for the latest version...
git fetch --quiet origin main
if errorlevel 1 (echo Could not reach GitHub. Check the internet connection and try again. & pause & exit /b 1)
for /f %%h in ('git rev-parse HEAD') do set "NOW=%%h"
for /f %%h in ('git rev-parse origin/main') do set "LATEST=%%h"
set "NEEDS_UPDATE=1"
if "%NOW%"=="%LATEST%" set "NEEDS_UPDATE="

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
if not defined NEEDS_UPDATE (
  echo Stratos is already on the latest version. Starting it again.
  goto :start
)

echo Saving your hand edits, if any, so the update can go through...
powershell -NoProfile -Command "$files = @(git status --porcelain --untracked-files=no | ForEach-Object { $_.Substring(3).Trim() } | Where-Object { $_ -and $_ -notin @('package-lock.json','client/package-lock.json') }); if ($files.Count -gt 0) { $d = Join-Path (Get-Location) 'data\system\hand-changes'; New-Item -ItemType Directory -Force -Path $d | Out-Null; $f = Join-Path $d ((Get-Date -Format 'yyyy-MM-ddTHH-mm-ss') + '.patch'); $patch = (git diff -- $files | Out-String); [IO.File]::WriteAllText($f, $patch); git checkout -- $files; Write-Host ('Saved your hand edits to ' + $f + ' and undid them for the update.') }"
echo Installing the latest version. This can take a few minutes if packages changed...
node -e "require('./server/lib/update').runUpdate(process.cwd())"
if errorlevel 1 goto :update_failed
echo Updated.
goto :start

:update_failed
echo The update did not finish. Stratos was put back to the version it had. The reason is in data\system\update.log.
echo Starting Stratos on the version it had.

:start
echo.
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
echo Stratos is running on the latest version. Reload the Stratos page and sign in.
echo.
pause
exit /b 0
