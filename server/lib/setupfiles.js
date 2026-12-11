'use strict';
// The command files the Admin Console hands out, made for the settings saved at that moment:
//   Stratos-Setup.cmd          a computer that does not have Stratos yet. Installs it from the Git repository, points it at
//                              the website and the OneDrive path of the sign-in sheet, and starts it.
//   Stratos-Apply-Changes.cmd  a computer that already has Stratos. Moves it to the new repository, website and sheet path,
//                              then restarts it.
// Values end up inside a Windows command file, so only plain addresses and folder names are accepted.
const fs = require('fs');
const path = require('path');

const SAFE_REPO = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)+\/?$/;
const SAFE_SITE = /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/;
const SAFE_SHEET = /^[A-Za-z0-9 _.()-]+(\\[A-Za-z0-9 _.()-]+)*\.xlsx$/i;

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const crlf = (text) => String(text).replace(/\r?\n/g, '\r\n');

/** The one-click setup the website serves too. Read from the project so it is always the shipped version. */
function setupTemplate() {
  const root = path.join(__dirname, '..', '..', 'client');
  for (const rel of ['public/Stratos-Setup.cmd', 'dist/Stratos-Setup.cmd']) {
    try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { /* try the next place */ }
  }
  throw bad('The setup file template is missing from this copy of Stratos.');
}

const APPLY = `@echo off
rem Stratos: apply changes. Double-click this on a computer that ALREADY has Stratos.
rem It moves that Stratos to the settings below, then restarts it. It changes nothing else:
rem your reports, orgs and settings stay where they are.
rem   1. Points Stratos at the Git repository below, so updates come from there.
rem   2. Gets the latest Stratos from it. When the code changed, it installs what is needed again.
rem   3. Saves the website and the OneDrive path of the sign-in sheet in Stratos.
rem   4. Restarts Stratos so the changes apply. Everyone has to sign in again.
setlocal
title Stratos - apply changes
set "REPO=__REPO__"
set "WEBSITE=__WEBSITE__"
set "SHEET=__SHEET__"

echo.
echo  Stratos - apply changes
echo.

rem Find the Stratos folder: STRATOS_HOME, the usual place, the folder this file is in, or the Start Stratos link.
set "ROOT="
if defined STRATOS_HOME if exist "%STRATOS_HOME%\\scripts\\launch.js" set "ROOT=%STRATOS_HOME%"
if not defined ROOT if exist "%USERPROFILE%\\Stratos\\scripts\\launch.js" set "ROOT=%USERPROFILE%\\Stratos"
if not defined ROOT if exist "%~dp0scripts\\launch.js" set "ROOT=%~dp0."
if not defined ROOT for /f "usebackq delims=" %%R in (\`powershell -NoProfile -Command "$v = (Get-ItemProperty -Path 'HKCU:\\Software\\Classes\\stratos\\shell\\open\\command' -ErrorAction SilentlyContinue).'(default)'; $vbs = $v.Split([char]34) | Where-Object { $_ -like '*launch.vbs' } | Select-Object -First 1; if ($vbs) { Split-Path (Split-Path $vbs) }"\`) do set "ROOT=%%R"
if not defined ROOT (
  echo Cannot find Stratos on this computer. Run Stratos-Setup.cmd instead: it installs Stratos.
  pause
  exit /b 1
)
echo Stratos folder: %ROOT%
cd /d "%ROOT%"

where git >nul 2>nul || (echo Git is not installed. Run Stratos-Setup.cmd first. & pause & exit /b 1)
where node >nul 2>nul || (echo Node.js is not installed. Run Stratos-Setup.cmd first. & pause & exit /b 1)

echo.
echo 1 of 4. Pointing Stratos at %REPO%
git remote set-url origin "%REPO%" >nul 2>nul || git remote add origin "%REPO%"
if errorlevel 1 goto :fail

echo 2 of 4. Getting the latest Stratos from it...
set "BEFORE="
for /f %%h in ('git rev-parse HEAD 2^>nul') do set "BEFORE=%%h"
git fetch origin main
if errorlevel 1 (echo Could not reach the repository. Check the address and your sign-in to it, then run this file again. & goto :fail)
git pull --ff-only origin main
if errorlevel 1 (echo This repository has a different history from the Stratos on this computer, so it cannot be merged. Rename the Stratos folder and run Stratos-Setup.cmd for a fresh install. & goto :fail)
set "AFTER="
for /f %%h in ('git rev-parse HEAD 2^>nul') do set "AFTER=%%h"
if not "%BEFORE%"=="%AFTER%" (
  echo The code changed. Installing what Stratos needs...
  call npm install --no-audit --no-fund --omit=dev
  if errorlevel 1 goto :fail
  call npm --prefix client install --no-audit --no-fund
  if errorlevel 1 goto :fail
  call npm --prefix client run build
  if errorlevel 1 goto :fail
  git checkout -- package-lock.json client/package-lock.json >nul 2>nul
)

echo 3 of 4. Saving the website and the sign-in sheet path...
node scripts\\apply-settings.js --website "%WEBSITE%" --sheet "%SHEET%"
if errorlevel 1 goto :fail

echo 4 of 4. Restarting Stratos...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }" >nul 2>nul
timeout /t 2 /nobreak >nul
node scripts\\launch.js
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4317/healthz -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul && goto :running
  timeout /t 1 /nobreak >nul
)
echo Stratos did not answer. Look in "%ROOT%\\data\\system\\stratos.log" for the reason.
goto :fail

:running
echo.
echo Done. Stratos now uses the new settings. Opening %WEBSITE%
start "" "%WEBSITE%"
pause
exit /b 0

:fail
echo.
echo The changes were not fully applied. The message above says why. Fix it, then double-click this file again.
pause
exit /b 1
`;

/**
 * Builds both files. `sheetFolder` is the OneDrive path of the workbook, for example AI Hub\Login Users\Users.xlsx.
 * Returns [{ name, text }] with Windows line endings.
 */
function build({ repo, website, sheetFolder }) {
  if (!SAFE_REPO.test(String(repo || ''))) throw bad('The repository address must be a plain https address, for example https://github.com/owner/repo.git');
  if (!SAFE_SITE.test(String(website || ''))) throw bad('Save the website address first. It must be a plain address, for example https://stratos-scc.vercel.app');
  const sheet = String(sheetFolder || '');
  if (sheet && !SAFE_SHEET.test(sheet)) throw bad('The OneDrive path of the sign-in sheet has characters a command file cannot carry. Use letters, numbers, spaces and - _ . ( ) only.');
  const fill = (text) => crlf(text.replaceAll('__REPO__', repo).replaceAll('__WEBSITE__', website).replaceAll('__SHEET__', sheet));
  return [
    { name: 'Stratos-Setup.cmd', text: fill(setupTemplate()) },
    { name: 'Stratos-Apply-Changes.cmd', text: fill(APPLY) },
  ];
}

module.exports = { build };
