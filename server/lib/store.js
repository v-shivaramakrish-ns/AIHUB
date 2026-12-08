'use strict';
// File-based persistence. Every signed-in person gets a private folder, data/users/<id>/, holding their run history,
// settings, notifications, logs, caches and uploaded readiness documents. Work done with nobody signed in
// (startup, selftests) goes to data/system/. Set STRATOS_DATA_DIR to keep all of it on another disk or volume.
const fs = require('fs');
const path = require('path');
const ctx = require('./context');

const DATA = process.env.STRATOS_DATA_DIR ? path.resolve(process.env.STRATOS_DATA_DIR) : path.join(__dirname, '..', '..', 'data');
const USERS = path.join(DATA, 'users');
const SYSTEM = path.join(DATA, 'system');
const ensured = new Set();

const userRootFor = (id) => path.join(USERS, id);
/** Folder of the current user (created on first use). */
function root() {
  const u = ctx.user();
  const dir = u ? userRootFor(u.id) : SYSTEM;
  if (!ensured.has(dir)) {
    for (const d of ['runs', 'logs', 'cache']) fs.mkdirSync(path.join(dir, d), { recursive: true });
    ensured.add(dir);
  }
  return dir;
}
/** A path inside the current user's folder, e.g. userPath('cache', 'insights.json'). */
const userPath = (...p) => path.join(root(), ...p);
/** Stable id of the current user, or 'system'. */
const userId = () => { const u = ctx.user(); return u ? u.id : 'system'; };

const LEGACY_ITEMS = ['runs', 'logs', 'notifications.json', 'settings.json', 'ai-usage.json', 'catalogs', 'cache'];
/**
 * Before sign-in existed, everything lived directly in data/. The first person to sign in on a machine that still has
 * that data takes it over, so nobody loses their history. Does nothing once any user folder exists.
 */
function adoptLegacyData(id) {
  try {
    if (fs.existsSync(USERS) && fs.readdirSync(USERS).length) return false;
    const found = LEGACY_ITEMS.filter((n) => fs.existsSync(path.join(DATA, n)));
    if (!found.length) return false;
    const dest = userRootFor(id);
    fs.mkdirSync(dest, { recursive: true });
    for (const n of found) {
      const from = path.join(DATA, n);
      const to = path.join(dest, n);
      try { fs.rmdirSync(to); } catch { /* absent or not empty */ }
      try { fs.renameSync(from, to); } catch {
        fs.cpSync(from, to, { recursive: true });
        try { fs.rmSync(from, { recursive: true, force: true }); } catch { /* locked by sync software, harmless */ }
      }
    }
    return true;
  } catch { return false; }
}

function log(action, details = {}) {
  const line = JSON.stringify({ at: new Date().toISOString(), action, ...details });
  fs.appendFile(userPath('logs', 'activity.log'), line + '\n', () => {});
}

// ---------- Error log (logs/errors.json, newest first, last 500) ----------
const errorsFile = () => userPath('logs', 'errors.json');
const readErrors = () => { try { return JSON.parse(fs.readFileSync(errorsFile(), 'utf8')); } catch { return []; } };
const SECRET = /(Bearer\s+)[\w.!-]+|(sessionId>)[^<]+|(access_?token["':=\s]+)[\w.!-]+/gi;
const scrub = (s) => String(s ?? '').replace(SECRET, (m, a, b, c) => `${a || b || c}[hidden]`).slice(0, 2000);

/** Records something that did not go as expected. `source` is a short area name (api, readiness, compare, pmd, client...). */
function logError({ source = 'app', message, detail, org, route, runId, level = 'error' }) {
  const entry = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: new Date().toISOString(), level, source, message: scrub(message), detail: detail ? scrub(typeof detail === 'string' ? detail : JSON.stringify(detail)) : undefined, org, route, runId };
  try { fs.writeFileSync(errorsFile(), JSON.stringify([entry, ...readErrors()].slice(0, 500), null, 1)); } catch { /* disk full or locked */ }
  return entry;
}
const listErrors = () => readErrors();
function clearErrors() { fs.writeFileSync(errorsFile(), '[]'); return []; }

function saveRun(run) {
  const createdAt = new Date().toISOString();
  const id = `${createdAt.replace(/[-:T]/g, '').slice(0, 14)}-${run.kind}-${Math.random().toString(36).slice(2, 6)}`;
  const full = { id, createdAt, ...run };
  fs.writeFileSync(path.join(userPath('runs'), `${id}.json`), JSON.stringify(full, null, 2));
  log(run.kind, { runId: id, org: run.org && run.org.username, apiCalls: run.apiCalls, summary: run.summary && { score: run.summary.score, total: run.summary.total } });
  notify(runNotice(full));
  for (const fn of savedListeners) { try { fn(full); } catch { /* a listener must never fail the run */ } }
  return full;
}

/** Other modules (for example the SharePoint folder sync) get every saved run. */
const savedListeners = [];
const onRunSaved = (fn) => { savedListeners.push(fn); };

const RUN_TITLE = {
  readiness: 'Readiness check finished', 'compare-orgs': 'Org comparison finished', 'compare-package': 'Post-deployment check finished', 'pd-steps': 'Post-deployment steps checked', 'compare-files': 'File diff finished',
  pmd: 'PMD scan finished', sizing: 'Story sizing ready', health: 'Org health scan finished', deploy: 'Deployment finished',
  gate: 'Deployment gate finished', testcases: 'Test cases ready', uat: 'Feature validation finished',
};
function runNotice(r) {
  const s = r.summary || {};
  const text = r.kind === 'readiness' ? `${r.title || r.cloudName || ''}: ${s.score}% ready, ${s.notReady || 0} not ready`
    : r.kind === 'compare-package' ? `${r.title}: ${s.score}% of components present`
    : r.kind === 'pd-steps' ? `${s.verified} of ${s.total} step(s) verified${s.failed ? `, ${s.failed} not found` : ''}${s.needsManual ? `, ${s.needsManual} to verify by hand` : ''}`
    : r.kind === 'pmd' ? `${s.total} finding(s) in ${s.filesScanned} file(s), quality gate ${s.gate}`
    : r.kind === 'sizing' ? `${s.count} stories, ${s.totalPoints} points`
    : r.kind === 'health' ? `${r.org ? r.org.alias || r.org.username : ''}: health score ${s.score}%`
    : r.kind === 'deploy' ? `${s.deployed} of ${s.total} item(s) applied${s.failed ? `, ${s.failed} failed` : ''}`
    : r.kind === 'gate' ? `${s.approved ? 'Approved for deployment' : 'Not approved'}${s.coverage != null ? ` · coverage ${s.coverage}%` : ''}`
    : r.kind === 'testcases' ? `${s.total} test case(s) written`
    : r.kind === 'uat' ? `${s.passed} of ${s.total} test case(s) passed`
    : r.kind === 'compare-orgs' ? `${r.title}: ${s.onlySource} only in source, ${s.onlyTarget} only in target${s.different != null ? `, ${s.different} with different content` : ''}`
    : r.title || '';
  const tone = r.kind === 'gate' ? (s.approved ? 'ok' : 'bad') : s.score == null ? 'info' : s.score >= 80 ? 'ok' : s.score >= 50 ? 'warn' : 'bad';
  return { kind: r.kind, title: RUN_TITLE[r.kind] || 'Activity finished', text, tone, link: `/history/${r.id}` };
}

const notesFile = () => userPath('notifications.json');
const readNotes = () => { try { return JSON.parse(fs.readFileSync(notesFile(), 'utf8')); } catch { return []; } };
const writeNotes = (list) => fs.writeFileSync(notesFile(), JSON.stringify(list.slice(0, 100), null, 2));

function notify({ kind, title, text, tone = 'info', link }) {
  const note = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), kind, title, text, tone, link, read: false };
  writeNotes([note, ...readNotes()]);
  return note;
}
const listNotes = () => readNotes();
function markNotesRead(ids) {
  writeNotes(readNotes().map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
  return readNotes();
}
function clearNotes() { writeNotes([]); return []; }

const settingsFile = () => userPath('settings.json');
const DEFAULT_PREFS = { theme: 'system', accent: 'blue', density: 'comfortable', fontSize: 'default', reduceMotion: false, tourSeen: false };
const DEFAULT_NOTIFY = { inApp: true, desktop: false, sound: false };
const DEFAULT_SETTINGS = { connectedOrgs: [], pendingAliases: [], cursorPlan: '', profileName: '', preferences: DEFAULT_PREFS, notifications: DEFAULT_NOTIFY, activeCatalogs: {}, sharepointFolder: '', sharepointFolders: [] };

function getSettings() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { /* first run */ }
  return { ...DEFAULT_SETTINGS, ...s, preferences: { ...DEFAULT_PREFS, ...s.preferences }, notifications: { ...DEFAULT_NOTIFY, ...s.notifications } };
}

function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}

function listRuns() {
  const dir = userPath('runs');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      return { id: r.id, kind: r.kind, createdAt: r.createdAt, cloud: r.cloud, cloudName: r.cloudName, catalogName: r.catalogName, org: r.org, target: r.target, title: r.title, summary: r.summary, apiCalls: r.apiCalls ?? null, durationMs: r.durationMs ?? null, sourceRunId: r.sourceRunId, deployments: r.deployments };
    } catch { return null; }
  }).filter(Boolean);
}

function getRun(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Invalid run id');
  const p = path.join(userPath('runs'), `${id}.json`);
  if (!fs.existsSync(p)) throw Object.assign(new Error('Run not found'), { status: 404 });
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function updateRun(id, patch) {
  const run = { ...getRun(id), ...patch, id, updatedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(userPath('runs'), `${id}.json`), JSON.stringify(run, null, 2));
  return run;
}

function deleteRun(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Invalid run id');
  fs.rmSync(path.join(userPath('runs'), `${id}.json`), { force: true });
}

module.exports = { log, logError, listErrors, clearErrors, DATA, userPath, userId, adoptLegacyData, saveRun, onRunSaved, listRuns, getRun, updateRun, deleteRun, getSettings, saveSettings, notify, listNotes, markNotesRead, clearNotes };
