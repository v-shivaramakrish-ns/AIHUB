@echo off
rem Stratos one-click setup. Double-click this file any time. The first time it gets Stratos, installs what it needs,
rem registers the Start Stratos button on the website and opens the website. Later it checks Stratos: if Stratos runs
rem properly it only starts it (nothing is reinstalled). If it does not, it stops Stratos, gets the latest code,
rem installs it again and starts it. After this, updates come from the browser.
setlocal
title Stratos setup
set "REPO=__REPO__"
set "WEBSITE=__WEBSITE__"
if defined STRATOS_HOME (set "HOME_DIR=%STRATOS_HOME%") else (set "HOME_DIR=%USERPROFILE%\Stratos")

echo.
echo  Stratos setup
echo  Folder: %HOME_DIR%
echo.

call :need git Git.Git Git
if errorlevel 1 goto :fail
call :need node OpenJS.NodeJS.LTS "Node.js"
if errorlevel 1 goto :fail

rem Already set up? Then only check that it runs. Nothing is reinstalled unless it does not run properly.
if not exist "%HOME_DIR%\scripts\launch.js" goto :install
if not exist "%HOME_DIR%\client\dist\index.html" goto :install
if not exist "%HOME_DIR%\node_modules" goto :install
if not exist "%HOME_DIR%\client\node_modules" goto :install
echo Stratos is already set up. Checking that it runs...
call :start_and_wait
if not errorlevel 1 goto :ready
echo Stratos is not running properly. Installing it again...
echo.

:install
call :stop
if exist "%HOME_DIR%\.git" goto :update
echo Downloading Stratos...
git clone --branch main "%REPO%" "%HOME_DIR%"
if errorlevel 1 goto :fail
goto :installing

:update
echo Getting the latest Stratos...
git -C "%HOME_DIR%" pull --ff-only origin main
if errorlevel 1 goto :fail

:installing
cd /d "%HOME_DIR%"
if errorlevel 1 goto :fail
echo Installing what Stratos needs. The first time this takes a few minutes...
call npm install --no-audit --no-fund --omit=dev
if errorlevel 1 goto :fail
call npm --prefix client install --no-audit --no-fund
if errorlevel 1 goto :fail
call npm --prefix client run build
if errorlevel 1 goto :fail
rem npm rewrites the lock files; put them back so Stratos does not see them as changes made by hand.
git checkout -- package-lock.json client/package-lock.json >nul 2>nul
echo Checking the Salesforce tools...
where sf >nul 2>nul
if errorlevel 1 (
  echo Installing the Salesforce CLI. This can take a few minutes...
  call npm install --global @salesforce/cli
  if errorlevel 1 echo The Salesforce CLI did not install. Stratos shows how to install it when you sign in.
)
call :optional java Microsoft.OpenJDK.17 "Java"
echo Registering the Start Stratos button on this computer...
node scripts\install-launcher.js --origin "%WEBSITE%"
if errorlevel 1 goto :fail
echo Starting Stratos...
call :start_and_wait
if errorlevel 1 goto :fail

:ready
echo.
echo Opening %WEBSITE%
start "" "%WEBSITE%"
echo.
echo Done. Stratos is running. Next time, double-click this file or press Start Stratos on the website.
echo.
pause
exit /b 0

:fail
echo.
echo Setup did not finish. The message above says why. Fix it, then double-click Stratos-Setup.cmd again.
pause
exit /b 1

rem Makes sure a program is installed. Usage: call :need <command> <winget id> <name>
:need
where %1 >nul 2>nul && exit /b 0
echo %~3 is not on this computer. Installing it now...
where winget >nul 2>nul || (echo winget is not available here. Install %~3 yourself, then run this file again. & exit /b 1)
winget install --id %2 -e --silent --accept-package-agreements --accept-source-agreements
call :refresh_path
where %1 >nul 2>nul && exit /b 0
echo %~3 was installed, but this window cannot see it yet. Close it and double-click Stratos-Setup.cmd again.
exit /b 1

rem Tries to install a program but never stops the setup if it cannot. Usage: call :optional <command> <winget id> <name>
:optional
where %1 >nul 2>nul && exit /b 0
where winget >nul 2>nul || (echo %~3 is not installed and winget is not available here. Stratos shows how to install it when you sign in. & exit /b 0)
echo Installing %~3...
winget install --id %2 -e --silent --accept-package-agreements --accept-source-agreements
call :refresh_path
where %1 >nul 2>nul || echo %~3 did not install. Stratos shows how to install it when you sign in.
exit /b 0

rem Stops the Stratos server (only a Node program on port 4317) so its files can be replaced.
:stop
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }" >nul 2>nul
timeout /t 2 /nobreak >nul
exit /b 0

rem Starts Stratos (it does nothing when it already runs) and waits up to 30 seconds for it to answer. Errorlevel 0 when it answers.
:start_and_wait
cd /d "%HOME_DIR%"
node scripts\launch.js
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4317/healthz -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul && exit /b 0
  timeout /t 1 /nobreak >nul
)
exit /b 1

rem Reads the PATH again so a program installed a moment ago can be found in this window.
:refresh_path
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%%P"
exit /b 0
