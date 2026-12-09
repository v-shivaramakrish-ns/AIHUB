'use strict';
// A tiny helper that the update program starts while Stratos is stopped for an update. It answers
// /api/update/progress on the Stratos port so the page can show a progress bar and what is being installed.
// It is a separate program because the update itself blocks while it installs, so it could not answer on its own.
// /healthz answers 503 here, so the page knows Stratos itself is not back yet.
// Argument: the Stratos folder.
const fs = require('fs');
const http = require('http');
const path = require('path');

const root = process.argv[2] || path.join(__dirname, '..');
const update = require(path.join(root, 'server', 'lib', 'update.js'));
const PORT = Number(process.env.PORT) || 4317;

/** The websites that may read the progress: the ones this Stratos trusts, and pages on this computer. */
function allowedOrigins() {
  const list = (process.env.STRATOS_ALLOWED_ORIGINS || '').split(/[,\s;]+/).filter(Boolean);
  try { list.push(...(JSON.parse(fs.readFileSync(path.join(root, 'data', 'system', 'launcher.json'), 'utf8')).origins || [])); } catch { /* none saved */ }
  return list.map((s) => s.toLowerCase().replace(/\/+$/, ''));
}

const origins = allowedOrigins();
const server = http.createServer((req, res) => {
  const origin = String(req.headers.origin || '').toLowerCase();
  const ok = origin && (origins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  const head = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (ok) Object.assign(head, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' });
  if (req.method === 'OPTIONS') { res.writeHead(204, head); res.end(); return; }
  if ((req.url || '').startsWith('/api/update/progress')) {
    res.writeHead(200, head);
    res.end(JSON.stringify({ ...update.progress({ root }), updating: true }));
    return;
  }
  res.writeHead(503, head);
  res.end(JSON.stringify({ updating: true }));
});
server.on('error', () => process.exit(0)); // port busy: no progress page, the page shows a spinner instead
server.listen(PORT, '127.0.0.1');
// Never outlive the update by long, even if the update program is killed.
setTimeout(() => process.exit(0), 30 * 60 * 1000).unref();
