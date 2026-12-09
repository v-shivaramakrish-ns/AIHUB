'use strict';
// Starts Stratos quietly in the background, with no terminal window. The "Start Stratos" button on the sign-in popup
// reaches this through the stratos:// link that scripts/install-launcher.js registered once on this computer.
// It does nothing when Stratos is already running, so pressing the button twice is harmless.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 4317;
// The same data folder the server uses (STRATOS_DATA_DIR when it is set, otherwise data/).
const DATA = process.env.STRATOS_DATA_DIR ? path.resolve(process.env.STRATOS_DATA_DIR) : path.join(ROOT, 'data');
const CONFIG = path.join(DATA, 'system', 'launcher.json');

function running() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/healthz', timeout: 1200 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

(async () => {
  if (await running()) return;
  let origins = process.env.STRATOS_ALLOWED_ORIGINS || '';
  try { origins = origins || JSON.parse(fs.readFileSync(CONFIG, 'utf8')).origins.join(','); } catch { /* no saved settings: local use only */ }
  fs.mkdirSync(path.join(ROOT, 'data', 'system'), { recursive: true });
  const log = fs.openSync(path.join(ROOT, 'data', 'system', 'stratos.log'), 'a');
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, STRATOS_ALLOWED_ORIGINS: origins, NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA || '1' },
  });
  child.unref();
})();
