'use strict';
// Everything Stratos is connected to: Salesforce CLI and orgs, Cursor (plan + AI), Java/PMD and internet feeds.
// Answers from cache straight away and re-checks in the background, so the page never waits on slow CLI calls.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { exec } = require('child_process');
const sf = require('./sf');
const store = require('./store');
const cursor = require('./cursor');
const ai = require('./ai');
const auth = require('./auth');
const sharepoint = require('./sharepoint');
const ctx = require('./context');
const { registry } = require('../engine/catalog');

// Results depend on the person (their connected orgs and Cursor account), so cache and refresh state are per user.
const cacheFile = () => store.userPath('cache', 'connections.json');
const FRESH_MS = 60 * 1000;
const caches = new Map();
const inflights = new Map();

const verCmp = (a, b) => { const pa = a.split(/[.-]/).map(Number); const pb = b.split(/[.-]/).map(Number); for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); return 0; };

/** CLI version from its install folder (instant); falls back to `sf --version`. */
function sfVersion() {
  for (const dir of [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'sf', 'client'), path.join(os.homedir(), '.local', 'share', 'sf', 'client')].filter(Boolean)) {
    try {
      const v = fs.readdirSync(dir).filter((d) => /^\d+\.\d+\.\d+/.test(d)).sort(verCmp).pop();
      if (v) return Promise.resolve(v.match(/^\d+\.\d+\.\d+/)[0]);
    } catch { /* not installed here */ }
  }
  return new Promise((resolve) => {
    exec('sf --version', { windowsHide: true, timeout: 30000 }, (err, stdout) => {
      const m = /@salesforce\/cli\/([\d.]+)/.exec(String(stdout || ''));
      resolve(err && !m ? null : m ? m[1] : String(stdout).trim().split(/\s/)[0]);
    });
  });
}

/**
 * What to do when a tool is missing on THIS computer: the problem in plain words, which features need it, the steps
 * and the commands for the operating system Stratos runs on. Shown on Connections and in the dashboard setup banner.
 */
function fixFor(id, { cli, java, sdkReason } = {}) {
  const win = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const restart = 'Close the terminal running Stratos and start it again (npm start), so it sees the new install.';
  if (id === 'sfcli') {
    return {
      problem: 'The Salesforce CLI (sf) was not found on this computer, so Stratos cannot list or use your orgs.',
      needsFor: ['Connected orgs', 'Org readiness', 'Compare', 'Deployment gate', 'Org health scan', 'Feature validation'],
      steps: ['Install the Salesforce CLI (installer link below, or the npm command).', 'Open a new terminal and check it with sf --version.', 'Log in to an org: sf org login web --alias dev.', restart, 'Press Connect on this card to look again.'],
      commands: ['npm install --global @salesforce/cli', 'sf --version', 'sf org login web --alias dev'],
      url: 'https://developer.salesforce.com/tools/salesforcecli', urlLabel: 'Salesforce CLI downloads',
    };
  }
  if (id === 'java') {
    return {
      problem: 'Java was not found, so PMD cannot run.',
      needsFor: ['The PMD rules of Code review', 'The PMD step of the Deployment gate'],
      steps: ['Install Java 11 or later (17 is a good choice).', 'Open a new terminal and check it with java -version. If it is installed but not found, set JAVA_HOME to its folder.', restart, 'Press Connect on this card to look again.'],
      commands: [win ? 'winget install --id Microsoft.OpenJDK.17 -e' : mac ? 'brew install openjdk@17' : 'sudo apt install openjdk-17-jre', 'java -version'],
      url: 'https://www.azul.com/downloads/?package=jdk#zulu', urlLabel: 'Download Java (Azul Zulu)',
    };
  }
  if (id === 'pmd') {
    const steps = [];
    if (!cli) steps.push('Install the Salesforce CLI first (see that card).');
    if (!java) steps.push('Install Java 11 or later first (see that card).');
    steps.push('Install the Salesforce Code Analyzer, which includes PMD 7.', 'Or download PMD 7 from the PMD releases page, unzip it and set the HUB_PMD_HOME environment variable to that folder.', restart, 'Press Connect on this card to look again.');
    return {
      problem: 'PMD was not found on this computer, so code scans cannot run.',
      needsFor: ['The PMD rules of Code review', 'The PMD step of the Deployment gate'],
      steps,
      commands: ['sf plugins install @salesforce/sfdx-scanner', win ? 'setx HUB_PMD_HOME "C:\\tools\\pmd-bin-7.x.x"' : 'export HUB_PMD_HOME=/opt/pmd-bin-7.x.x'],
      url: 'https://github.com/pmd/pmd/releases', urlLabel: 'PMD releases',
    };
  }
  if (id === 'ai') {
    return {
      problem: sdkReason || 'The Cursor SDK is not installed, so Cursor sign-in and the AI assistant cannot work.',
      needsFor: ['Sign-in', 'AI assistant', 'Test Case Generator', 'Validate feature'],
      steps: ['In the Stratos folder run npm install.', restart],
      commands: ['npm install'],
    };
  }
  return null;
}

async function collect(tools, refresh) {
  const started = Date.now();
  // Orgs live on the Connected orgs page, so this page only checks tools and accounts.
  const [cli, aiStatus, pmd] = await Promise.all([
    sfVersion(),
    ai.status().catch((e) => ({ sdk: false, reason: e.message })),
    tools.pmd ? tools.pmd.status().catch(() => null) : null,
  ]);
  const plan = auth.config.hosted ? { detected: false } : cursor.detectPlan();
  const me = ctx.user();
  const items = [
    {
      id: 'sfcli', group: 'Salesforce', name: 'Salesforce CLI', icon: 'terminal', hue: 'blue',
      status: cli ? 'connected' : 'missing', value: cli ? `v${cli}` : 'Not installed',
      detail: cli ? 'Used for org logins. Stratos borrows its sessions and never sees passwords.' : 'Install the Salesforce CLI to connect orgs.',
      setup: true, fix: cli ? undefined : fixFor('sfcli'),
    },
    {
      id: 'cursor', group: 'Cursor', name: 'Cursor account', icon: 'cpu', hue: 'violet',
      status: me ? 'connected' : 'partial', value: plan.detected ? `${plan.plan} plan` : me ? 'Signed in' : 'Not signed in',
      detail: `${me && me.email ? `Signed in as ${me.email}. ` : ''}${plan.detected ? `Subscription ${plan.status || 'active'}, read from the Cursor app on this computer (plan keys only).` : 'Choose your plan under Plan and usage.'}`,
      link: '/usage',
    },
    {
      id: 'ai', group: 'Cursor', name: 'AI assistant (Cursor SDK)', icon: 'sparkles', hue: 'rose',
      status: aiStatus.connected ? 'connected' : aiStatus.sdk ? 'partial' : 'missing',
      value: aiStatus.connected ? 'Ready' : aiStatus.sdk ? 'Sign-in needed' : 'SDK not installed',
      detail: aiStatus.connected ? `SDK v${aiStatus.version}. Uses your Cursor sign-in. Text-only, no tools, tokens tracked.` : aiStatus.sdk ? 'Sign in with Cursor to use the assistant.' : aiStatus.reason,
      setup: !aiStatus.sdk, fix: aiStatus.sdk ? undefined : fixFor('ai', { sdkReason: aiStatus.reason }),
    },
    {
      id: 'java', group: 'Code quality', name: 'Java runtime', icon: 'coffee', hue: 'amber',
      status: pmd && pmd.java ? 'connected' : 'missing', value: pmd && pmd.java ? `${pmd.java.vendor} ${pmd.java.version}`.trim() : 'Not found',
      detail: pmd && pmd.java ? 'Runs PMD locally.' : 'Install Java 11+ (or set JAVA_HOME) to enable PMD scans.',
      setup: true, fix: pmd && pmd.java ? undefined : fixFor('java'),
    },
    {
      id: 'pmd', group: 'Code quality', name: 'PMD code analyzer', icon: 'code', hue: 'green',
      status: pmd && pmd.pmd ? 'connected' : 'missing', value: pmd && pmd.pmd ? `Found v${pmd.pmd.version}` : 'Not found',
      detail: pmd && pmd.pmd ? `Stratos runs its own copy from ${pmd.pmd.source}. It does not use Cursor.` : 'Install Salesforce Code Analyzer: sf plugins install @salesforce/sfdx-scanner (or set HUB_PMD_HOME).',
      link: '/practices/pmd',
      setup: true, fix: pmd && pmd.pmd ? undefined : fixFor('pmd', { cli, java: pmd && pmd.java }),
    },
    ...(registry().integrations || []).map((i) => {
      const base = { id: i.id, group: 'Integrations', name: i.name, icon: i.icon || 'plug', hue: i.hue || 'slate', category: i.category, loginUrl: i.loginUrl };
      if (i.id === 'sharepoint') {
        const sp = sharepoint.status({ scan: false });
        const n = sp.folders.length;
        const okN = sp.folders.filter((f) => f.ok).length;
        const bad = sp.folders.find((f) => !f.ok);
        return {
          ...base, loginUrl: undefined,
          status: !sp.available || !n ? 'missing' : okN === n ? 'connected' : 'partial',
          value: !sp.available ? 'Not available here' : !n ? 'No folder connected' : `${okN} of ${n} folder${n === 1 ? '' : 's'} ready`,
          detail: !sp.available ? sp.reason : !n ? 'Connect the SharePoint folders Stratos should read and write, using a link, a path or Browse.' : bad ? `${bad.name}: ${bad.reason}` : `${sp.folders.map((f) => f.purposeLabel).join(', ')}.`,
        };
      }
      if (i.id === 'jira') {
        const j = store.getSettings().jira;
        return { ...base, status: j && j.base ? 'connected' : 'missing', value: j && j.base ? `${j.displayName || j.email || 'Connected'} · ${new URL(j.base).host}` : 'Not connected', detail: j && j.base ? 'Turns Jira stories into test cases.' : 'Connect Jira on the Test cases page to write test cases from a story.', link: '/quality/testcases' };
      }
      return { ...base, status: 'soon', value: 'Coming soon', detail: i.description };
    }),
  ];
  const missing = items.filter((i) => i.setup && i.fix).map((i) => ({ id: i.id, name: i.name, problem: i.fix.problem }));
  return { at: new Date().toISOString(), tookMs: Date.now() - started, platform: process.platform, missing, items, counts: { connected: items.filter((i) => i.status === 'connected').length, total: items.filter((i) => i.status !== 'soon').length } };
}

function refreshInBackground(tools, force) {
  const uid = store.userId();
  if (!inflights.has(uid)) {
    const file = cacheFile();
    inflights.set(uid, collect(tools, force).then((data) => {
      caches.set(uid, { at: Date.now(), data });
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); } catch { /* read-only folder */ }
      return data;
    }).finally(() => { inflights.delete(uid); }));
  }
  return inflights.get(uid);
}

async function connections(tools, refresh = false) {
  if (refresh) return refreshInBackground(tools, true);
  const uid = store.userId();
  let cache = caches.get(uid);
  if (!cache) {
    try { const d = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')); cache = { at: new Date(d.at).getTime(), data: d }; caches.set(uid, cache); } catch { /* first run */ }
  }
  if (cache) {
    if (Date.now() - cache.at > FRESH_MS) refreshInBackground(tools, false).catch(() => {});
    return { ...cache.data, stale: Date.now() - cache.at > FRESH_MS };
  }
  return refreshInBackground(tools, false);
}

/** Wakes the Salesforce org list at startup so the first page load is quick. The rest is per person, so it waits for sign-in. */
module.exports = { connections, fixFor, sfVersion, warm: () => { sf.listOrgs().catch(() => {}); } };
