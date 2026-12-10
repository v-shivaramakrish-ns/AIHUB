'use strict';
// Starts Stratos quietly in the background, with no terminal window. The "Start Stratos" button on the sign-in popup
// reaches this through the stratos:// link that scripts/install-launcher.js registered once on this computer.
// It does nothing when Stratos is already running, so pressing the button twice is harmless.
// A stratos://restart?origin=<website> link (from the sign-in popup) stops the running Stratos first, trusts that website
// and starts Stratos again, so the page can reconnect by itself.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 4317;
// The same data folder the server uses (STRATOS_DATA_DIR when it is set, otherwise data/).
const DATA = process.env.STRATOS_DATA_DIR ? path.resolve(process.env.STRATOS_DATA_DIR) : path.join(ROOT, 'data');
const CONFIG = path.join(DATA, 'system', 'launcher.json');
const LINK = process.argv[2] || '';
const RESTART = /^stratos:\/\/restart\b/i.test(LINK);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function running() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/healthz', timeout: 1200 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

/** What the running Stratos says about itself ({ commit, busy }), or null when it does not answer. */
function health() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/healthz', timeout: 1500 }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => { try { resolve(JSON.parse(raw)); } catch { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

/** The website saved for this computer (written by the setup and by the Admin Console). */
function savedOrigins() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')).origins || []; } catch { return []; }
}

/** The website named in the restart link, if it is a website Stratos may trust: https, or http on this computer. */
function askedOrigin() {
  try {
    const u = new URL(new URL(LINK).searchParams.get('origin') || '');
    const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) return u.origin.toLowerCase();
  } catch { /* no website named */ }
  return null;
}

/** Stops the node program listening on the Stratos port (the same thing Restart Stratos.cmd does). */
function stopRunning() {
  return new Promise((resolve) => {
    const script = `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }`;
    execFile('powershell', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 20000 }, () => resolve());
  });
}

(async () => {
  const website = RESTART ? askedOrigin() : null;
  if (RESTART) {
    await stopRunning();
    for (let i = 0; i < 50 && (await running()); i++) await sleep(300);
  } else if (await running()) {
    // Newer code on disk than the running Stratos has in memory (after an update): restart it, but never while it is busy.
    const live = await health();
    const onDisk = require('../server/lib/head').headCommit(ROOT);
    if (!(live && live.commit && onDisk && live.commit !== onDisk && live.busy === false)) return;
    await stopRunning();
    for (let i = 0; i < 50 && (await running()); i++) await sleep(300);
  }
  const fromEnv = (process.env.STRATOS_ALLOWED_ORIGINS || '').split(/[,\s;]+/).filter(Boolean);
  let origins = fromEnv.length ? fromEnv : savedOrigins();
  if (website) {
    // The website that asked is trusted from now on, and on every later start.
    origins = [...new Set([...origins, website])];
    fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
    fs.writeFileSync(CONFIG, JSON.stringify({ origins: [...new Set([...savedOrigins(), website])] }, null, 2));
  }
  fs.mkdirSync(path.join(ROOT, 'data', 'system'), { recursive: true });
  const log = fs.openSync(path.join(ROOT, 'data', 'system', 'stratos.log'), 'a');
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, STRATOS_ALLOWED_ORIGINS: origins.join(','), NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA || '1' },
  });
  child.unref();
})();
