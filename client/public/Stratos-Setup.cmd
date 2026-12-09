@echo off
rem Stratos one-click setup. Double-click this file once. It gets Stratos, installs what it needs, registers the
rem Start Stratos button on the website, and opens the website. After this, updates come from the browser.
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
node scripts\launch.js
echo Opening %WEBSITE%
start "" "%WEBSITE%"
echo.
echo Done. Stratos is set up on this computer. Next time, press Start Stratos on the website.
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

rem Reads the PATH again so a program installed a moment ago can be found in this window.
:refresh_path
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%%P"
exit /b 0
