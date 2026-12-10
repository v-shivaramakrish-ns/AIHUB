'use strict';
// The prerequisite checks the sign-in popup runs before anyone signs in, one question per step so a step that failed
// can be run again on its own. They answer only "is this computer ready", never anything about people or orgs, so
// they need no sign-in. Every answer that is not fine says what is wrong and exactly what to do about it.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const auth = require('./auth');
const ai = require('./ai');
const connections = require('./connections');
const store = require('./store');

const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const RESTART = 'Close the terminal running Stratos and start it again, so it sees what you just installed.';
const MIN_NODE = 18;

const ROOT = path.join(__dirname, '..', '..');
/** The data folder as people will find it: relative to the Stratos folder when it lives inside it. */
function shownDataDir() {
  const rel = path.relative(ROOT, store.DATA);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? `the Stratos folder, under ${rel.split(path.sep).join('/')}/users` : store.DATA;
}

/** Whether the Start Stratos link (stratos://) is registered on Windows and starts this copy of Stratos. */
function launcherRegistered() {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Classes\\stratos\\shell\\open\\command', '/ve'], { windowsHide: true, timeout: 5000 }, (err, out) => {
      if (err) return resolve(false);
      resolve(String(out).toLowerCase().includes(path.join(ROOT, 'scripts', 'launch.vbs').toLowerCase()));
    });
  });
}

const pass = (detail) => ({ ok: true, level: 'ok', detail });
const fail = (detail, fix) => ({ ok: false, level: 'fail', detail, fix });
const warn = (detail, fix) => ({ ok: false, level: 'warn', detail, fix });

const STEPS = {
  /** Stratos itself needs Node.js 18 or newer. */
  async node() {
    const major = Number(process.versions.node.split('.')[0]);
    if (major >= MIN_NODE) return pass(`Node.js ${process.version}`);
    return fail(`This computer runs Node.js ${process.version}. Stratos needs ${MIN_NODE} or newer.`, {
      steps: ['Install the current LTS version of Node.js.', 'Open a new terminal and check it with node --version.', RESTART],
      commands: [win ? 'winget install OpenJS.NodeJS.LTS' : mac ? 'brew install node' : 'sudo apt install nodejs npm', 'node --version'],
      url: 'https://nodejs.org/en/download', urlLabel: 'Download Node.js',
    });
  },

  /** Stratos keeps each person's reports and settings in a folder, which it must be allowed to write to. */
  async storage() {
    const dir = path.join(store.DATA, 'system');
    const probe = path.join(dir, `.write-test-${process.pid}`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(probe, 'ok');
      fs.rmSync(probe, { force: true });
      return pass(`Reports and settings are saved on this computer, in ${shownDataDir()}`);
    } catch (e) {
      return fail(`Stratos cannot save files to ${store.DATA} (${e.code || e.message}).`, {
        steps: ['Pick a folder you are allowed to write to, for example one in your user folder.', 'Start Stratos with that folder in the STRATOS_DATA_DIR setting.', RESTART],
        commands: [win ? '$env:STRATOS_DATA_DIR = "C:\\Users\\you\\stratos-data"; npm run serve' : 'STRATOS_DATA_DIR=$HOME/stratos-data npm run serve'],
      });
    }
  },

  /**
   * The one-click setup (Stratos-Setup.cmd) did its work on this computer: a Git copy so Stratos can update itself, the
   * packages an update needs to rebuild the page, and the Start Stratos link. Stratos still runs without them, so a gap
   * is a warning, but it says what stops working.
   */
  async setup() {
    if (auth.config.hosted) return pass('Managed by your administrator');
    const missing = [];
    const gitCopy = fs.existsSync(path.join(ROOT, '.git'));
    if (!gitCopy) missing.push('this copy was not downloaded with Git, so Stratos cannot update itself');
    else if (!fs.existsSync(path.join(ROOT, 'client', 'node_modules'))) missing.push('the page packages are not installed, so an update could not rebuild the page');
    if (win && !(await launcherRegistered())) missing.push('the Start Stratos button is not set up for this copy, so Stratos will not start from the website after a restart');
    if (!missing.length) return pass(win ? 'Set up on this computer: Start Stratos button, updates and packages are in place' : 'Set up on this computer: updates and packages are in place');
    return warn(`The one-time setup is not complete: ${missing.join('; ')}.`, {
      steps: [
        'On the Stratos home page press Download setup, then double-click Stratos-Setup.cmd once. It does all of this for you.',
        'Already have the Stratos folder from Git? Double-click Setup Stratos.cmd in it, or run the command below.',
        'Press Run again.',
      ],
      commands: win ? ['npm run setup'] : [],
    });
  },

  /** The Cursor SDK is the library inside Stratos that signs people in and runs the assistant. It ships with the app. */
  async sdk() {
    if (ai.loadSdk()) return pass('Included with Stratos. Nothing for you to install');
    return fail('The Cursor SDK, a library Stratos needs for sign-in and the assistant, is missing from the Stratos folder.', {
      steps: ['Press Install it for me. Stratos downloads it into its own folder, which takes a minute or two.', 'If that fails, open a terminal in the Stratos folder, run the command below and press Run again.'],
      commands: ['npm install'],
      action: { id: 'install-sdk', label: 'Install it for me', busy: 'Installing the Cursor SDK' },
    });
  },

  /** This computer can reach Cursor's servers (a company network is the usual reason it cannot). */
  async cursor() {
    try {
      await auth.reachCursor({ force: true });
      return pass('Cursor can be reached from this computer');
    } catch (e) {
      return fail(e.message, {
        steps: [
          'Open https://cursor.com in a browser on this computer. If that also fails, check the internet connection or VPN.',
          'On a company network, Stratos already uses the Windows certificate store. If the message above mentions a certificate, ask IT to trust api2.cursor.sh.',
          'Ask IT to allow api2.cursor.sh and cursor.com for programs, not only for the browser.',
          'Press Run again.',
        ],
        commands: ['npm run doctor'],
        url: 'https://cursor.com', urlLabel: 'Open cursor.com',
      });
    }
  },

  /** The Salesforce CLI, which Stratos uses for every org. */
  async sfcli() {
    if (auth.config.hosted) return pass('Managed by your administrator');
    const v = await connections.sfVersion();
    if (v) return pass(`Salesforce CLI ${v}`);
    return fail('The Salesforce CLI (sf) was not found on this computer.', {
      steps: ['Install the Salesforce CLI, using the installer from the link or the command below.', 'Open a new terminal and check it with sf --version.', RESTART, 'Press Run again.'],
      commands: ['npm install --global @salesforce/cli', 'sf --version'],
      url: 'https://developer.salesforce.com/tools/salesforcecli', urlLabel: 'Salesforce CLI downloads',
    });
  },

  /** Java, which runs the PMD code scan. Everything else works without it. */
  async java({ tools }) {
    const s = tools && tools.pmd ? await tools.pmd.status().catch(() => null) : null;
    if (s && s.java) return pass(`${`${s.java.vendor} ${s.java.version}`.trim()}`);
    return warn('Java 11 or newer was not found. The PMD rules of Code review and the PMD step of the Deployment gate stay off until it is installed.', {
      steps: ['Install Java 11 or newer (17 is a good choice).', 'Open a new terminal and check it with java -version. If it is installed but not found, set JAVA_HOME to its folder.', RESTART, 'Press Run again.'],
      commands: [win ? 'winget install --id Microsoft.OpenJDK.17 -e' : mac ? 'brew install openjdk@17' : 'sudo apt install openjdk-17-jre', 'java -version'],
      url: 'https://www.azul.com/downloads/?package=jdk#zulu', urlLabel: 'Download Java',
    });
  },

  /** PMD, the code analyzer behind the code scan. */
  async pmd({ tools }) {
    const s = tools && tools.pmd ? await tools.pmd.status().catch(() => null) : null;
    if (s && s.pmd) return pass(`PMD ${s.pmd.version}`);
    return warn('PMD was not found. The PMD rules of Code review and the PMD step of the Deployment gate stay off until it is installed.', {
      steps: ['Install the Salesforce Code Analyzer, which includes PMD 7.', 'Or download PMD 7, unzip it and set HUB_PMD_HOME to that folder.', RESTART, 'Press Run again.'],
      commands: ['sf plugins install @salesforce/sfdx-scanner'],
      url: 'https://github.com/pmd/pmd/releases', urlLabel: 'PMD releases',
    });
  },
};

/** Runs one step. Never throws: a problem is an answer, not an error. */
async function run(id, context = {}) {
  const step = Object.prototype.hasOwnProperty.call(STEPS, id) ? STEPS[id] : null;
  if (!step) return { id, ok: false, level: 'fail', detail: 'Unknown check' };
  const started = Date.now();
  try {
    return { id, ...(await step(context)), tookMs: Date.now() - started };
  } catch (e) {
    return { id, ok: false, level: 'fail', detail: e.message || 'The check failed', tookMs: Date.now() - started };
  }
}

let installing = null;
/**
 * Installs what Stratos needs into its own folder (the same as running npm install by hand), only when the Cursor SDK
 * is really missing. It never runs on a shared server and answers with a plain message instead of throwing.
 */
function installSdk() {
  if (auth.config.hosted) return Promise.resolve({ ok: false, detail: 'This Stratos is run by your administrator. Ask them to install it.' });
  if (ai.loadSdk()) return Promise.resolve({ ok: true, detail: 'Already installed' });
  if (installing) return installing;
  installing = new Promise((resolve) => {
    let out = '';
    let child;
    try {
      child = spawn('npm', ['install', '--no-audit', '--no-fund', '--omit=dev'], { cwd: ROOT, shell: win, windowsHide: true, env: process.env });
    } catch (e) {
      return resolve({ ok: false, detail: `Could not start npm (${e.message}). Install Node.js, then try again.` });
    }
    const timer = setTimeout(() => { try { child.kill(); } catch { /* already gone */ } }, 5 * 60 * 1000);
    const keep = (b) => { out = (out + b).slice(-1500); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, detail: `Could not run npm (${e.message}). Make sure Node.js is installed, then try again.` }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      ai.resetSdk();
      if (code === 0 && ai.loadSdk()) return resolve({ ok: true, detail: 'Installed' });
      const last = out.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ');
      resolve({ ok: false, detail: `The install did not finish${last ? `: ${last}` : '.'} Check the internet connection (a company network may block npm), then try again.` });
    });
  }).finally(() => { installing = null; });
  return installing;
}

module.exports = { run, installSdk, STEPS: Object.keys(STEPS) };
