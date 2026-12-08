'use strict';
// The prerequisite checks the sign-in popup runs before anyone signs in, one question per step so a step that failed
// can be run again on its own. They answer only "is this computer ready", never anything about people or orgs, so
// they need no sign-in. Every answer that is not fine says what is wrong and exactly what to do about it.
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const ai = require('./ai');
const connections = require('./connections');
const store = require('./store');

const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const RESTART = 'Close the terminal running Stratos and start it again, so it sees what you just installed.';
const MIN_NODE = 18;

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
      return pass('Your reports and settings can be saved on this computer');
    } catch (e) {
      return fail(`Stratos cannot save files to ${store.DATA} (${e.code || e.message}).`, {
        steps: ['Pick a folder you are allowed to write to, for example one in your user folder.', 'Start Stratos with that folder in the STRATOS_DATA_DIR setting.', RESTART],
        commands: [win ? '$env:STRATOS_DATA_DIR = "C:\\Users\\you\\stratos-data"; npm run serve' : 'STRATOS_DATA_DIR=$HOME/stratos-data npm run serve'],
      });
    }
  },

  /** The Cursor SDK, which signs people in and powers the assistant, is installed with Stratos. */
  async sdk() {
    try {
      ai.loadSdk();
      return pass('Installed with Stratos');
    } catch {
      return fail('The Cursor SDK is missing from the Stratos folder.', {
        steps: ['Open a terminal in the Stratos folder.', 'Install what Stratos needs.', RESTART],
        commands: ['npm install'],
      });
    }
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
    return warn('Java 11 or newer was not found. The PMD code scan and the PMD step of the Deployment gate stay off until it is installed.', {
      steps: ['Install Java 11 or newer (17 is a good choice).', 'Open a new terminal and check it with java -version. If it is installed but not found, set JAVA_HOME to its folder.', RESTART, 'Press Run again.'],
      commands: [win ? 'winget install --id Microsoft.OpenJDK.17 -e' : mac ? 'brew install openjdk@17' : 'sudo apt install openjdk-17-jre', 'java -version'],
      url: 'https://www.azul.com/downloads/?package=jdk#zulu', urlLabel: 'Download Java',
    });
  },

  /** PMD, the code analyzer behind the code scan. */
  async pmd({ tools }) {
    const s = tools && tools.pmd ? await tools.pmd.status().catch(() => null) : null;
    if (s && s.pmd) return pass(`PMD ${s.pmd.version}`);
    return warn('PMD was not found. The PMD code scan and the PMD step of the Deployment gate stay off until it is installed.', {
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

module.exports = { run, STEPS: Object.keys(STEPS) };
