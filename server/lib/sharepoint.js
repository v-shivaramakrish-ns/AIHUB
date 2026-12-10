'use strict';
// SharePoint, without a sign-in. A SharePoint document library is synced to this computer by the OneDrive app, so
// Stratos reads and writes ordinary folders and OneDrive does the uploading and downloading.
//
// A person connects any number of folders, each with a purpose:
//   readiness  readiness documents (Excel, CSV, Word) that Stratos should use
//   pmd        PMD ruleset files (XML)
//   reports    Stratos copies each finished Word report here
//   suggestions  every idea shared in Stratos becomes a row in a sheet here (made on the first one, rows only after that)
//   other      anything else Stratos should be able to see
// A folder can be given as a SharePoint link (turned into the synced folder on this computer using what OneDrive
// records), as a path, or picked with the folder browser. Files are only called "ready" once they have stopped changing.
// Hosted servers cannot reach a person's OneDrive, so all of this stays off there.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const store = require('./store');
const auth = require('./auth');
const xlsx = require('./xlsx');

const PURPOSES = {
  readiness: { label: 'Readiness documents', hint: 'Excel, CSV, Word or PDF files', ext: ['.csv', '.xlsx', '.xls', '.docx', '.pdf'] },
  sizing: { label: 'Effort estimation', hint: 'Excel, CSV, Word or PDF files', ext: ['.csv', '.xlsx', '.xls', '.docx', '.pdf'] },
  pmd: { label: 'PMD rulesets', hint: 'PMD ruleset XML files', ext: ['.xml'] },
  reports: { label: 'Reports (Stratos saves here)', hint: 'Each finished report is copied here as Word', ext: null },
  suggestions: { label: 'Suggestions (Stratos saves here)', hint: 'Every idea shared in Stratos is added as a row in Stratos Suggestions.xlsx', ext: null },
  other: { label: 'Other files', hint: 'Any files you want Stratos to see', ext: null },
};
const WRITES = new Set(['reports', 'suggestions']); // folders Stratos writes into, so it must be able to write there
const SUGGESTIONS_FILE = 'Stratos Suggestions.xlsx';
const SETTLE_MS = 15 * 1000; // a file that changed more recently than this is still being saved or synced
const MAX_FILES = 300;
const TEMP_FILE = /^(~\$|\.|desktop\.ini$|thumbs\.db$)|\.(tmp|lock|part|crdownload)$/i;

const stateFile = () => store.userPath('sharepoint.json');
const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; } };
const writeState = (s) => { fs.mkdirSync(path.dirname(stateFile()), { recursive: true }); fs.writeFileSync(stateFile(), JSON.stringify(s, null, 2)); };
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Windows-safe file or folder name, kept short so the full path stays well under SharePoint's limit. */
const safeName = (s, max = 80) => String(s || 'Untitled').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, max) || 'Untitled';

/** Confirms the folder exists and, for a folder Stratos writes to, that it can write there. The probe file is removed straight away. */
function checkFolder(folder, { write = true } = {}) {
  if (!folder) return { ok: false, reason: 'No folder set yet.' };
  if (!path.isAbsolute(folder)) return { ok: false, reason: 'Use the full path, for example C:\\Users\\you\\OneDrive - PwC\\AI Hub.' };
  const p = path.resolve(folder);
  try {
    if (!fs.statSync(p).isDirectory()) return { ok: false, reason: 'That path is a file. Choose the folder instead.' };
  } catch {
    return { ok: false, reason: 'That folder is not on this computer. Check the path, and that the SharePoint library is synced in OneDrive and has finished syncing.' };
  }
  if (!write) {
    try { fs.readdirSync(p); } catch { return { ok: false, reason: 'Stratos cannot read that folder. Check the permissions.' }; }
    return { ok: true, path: p };
  }
  const probe = path.join(p, '.stratos-write-check');
  try {
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
  } catch {
    return { ok: false, reason: 'Stratos cannot write to that folder. Check the permissions, and that OneDrive is running.' };
  }
  return { ok: true, path: p };
}

// ---------- synced folders on this computer ----------

let rootsCache = null;

/** Folders the OneDrive app keeps in sync here, each with the web address it mirrors when OneDrive reports one. */
function syncRoots(force = false) {
  if (!force && rootsCache && Date.now() - rootsCache.at < 30 * 1000) return rootsCache.roots;
  const found = new Map();
  const add = (p, url = '') => {
    if (!p) return;
    let ok = false;
    try { ok = fs.statSync(p).isDirectory(); } catch { /* not here */ }
    if (!ok) return;
    const key = path.resolve(p).toLowerCase();
    const prev = found.get(key);
    found.set(key, { name: path.basename(p), path: path.resolve(p), url: url || (prev && prev.url) || '' });
  };
  if (process.platform === 'win32') {
    try {
      // OneDrive records, for every synced library, the local folder (MountPoint) and the web address it mirrors (UrlNamespace).
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\SyncEngines\\Providers\\OneDrive', '/s'], { encoding: 'utf8', timeout: 8000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      for (const block of out.split(/\r?\n\s*\r?\n/)) {
        const mp = /MountPoint\s+REG_SZ\s+(.+)/.exec(block);
        const url = /UrlNamespace\s+REG_SZ\s+(.+)/.exec(block);
        if (mp) add(mp[1].trim(), url ? url[1].trim() : '');
      }
    } catch { /* OneDrive not installed or not signed in */ }
  }
  for (const p of [process.env.OneDriveCommercial, process.env.OneDrive, process.env.OneDriveConsumer]) add(p);
  try {
    const cloud = path.join(os.homedir(), 'Library', 'CloudStorage');
    for (const d of fs.readdirSync(cloud)) if (/^(OneDrive|SharePoint)/i.test(d)) add(path.join(cloud, d));
  } catch { /* not a Mac */ }
  try {
    for (const d of fs.readdirSync(os.homedir())) if (/^OneDrive/i.test(d)) add(path.join(os.homedir(), d));
  } catch { /* no home folder to read */ }
  const roots = [...found.values()];
  rootsCache = { at: Date.now(), roots };
  return roots;
}

const norm = (p) => { let r = path.resolve(p); try { r = fs.realpathSync(r); } catch { /* not there yet */ } return process.platform === 'win32' ? r.toLowerCase() : r; };
const inside = (root, p) => { const a = norm(root); const b = norm(p); return b === a || b.startsWith(a.endsWith(path.sep) ? a : a + path.sep); };

/**
 * Turns a SharePoint link into the matching folder on this computer, using the synced libraries OneDrive reports.
 * Accepts the address from the browser bar, including the long ".../Forms/AllItems.aspx?id=/sites/..." form.
 */
function linkToLocal(link, roots = syncRoots()) {
  let u;
  try { u = new URL(String(link).trim()); } catch { return { ok: false, reason: 'That is not a valid link.' }; }
  if (/^\/:[a-z]:\//i.test(u.pathname)) {
    return { ok: false, reason: 'This is a sharing link, which hides the folder path. Open the folder in SharePoint and copy the address from the browser address bar instead, or use Browse.' };
  }
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  let p = dec(u.searchParams.get('id') || u.pathname).replace(/\/+$/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  const full = `${u.protocol}//${u.host}${p}`;
  const lower = full.toLowerCase();
  let best = null;
  for (const r of roots) {
    if (!r.url) continue;
    const ns = dec(r.url).replace(/\/+$/, '');
    const nsLower = ns.toLowerCase();
    if ((lower === nsLower || lower.startsWith(`${nsLower}/`)) && (!best || ns.length > best.ns.length)) best = { r, ns };
  }
  if (!best) {
    return {
      ok: false,
      reason: roots.some((r) => r.url)
        ? 'That link is not inside any library synced to this computer. In SharePoint open the folder and press Sync (or Add shortcut to OneDrive). When OneDrive shows it in File Explorer, try again.'
        : 'OneDrive does not report any synced SharePoint libraries on this computer. Sign in to the OneDrive app and sync the library, then try again.',
    };
  }
  const rest = full.slice(best.ns.length).split('/').filter(Boolean);
  if (rest.some((s) => s === '..' || s === '.')) return { ok: false, reason: 'That link is not valid.' };
  return { ok: true, path: path.join(best.r.path, ...rest) };
}

/** A link, a path or a path in quotes, to a local folder path. */
function resolveInput(input) {
  const raw = String(input || '').trim().replace(/^"(.*)"$/, '$1');
  if (!raw) throw fail('Paste a SharePoint link or a folder path, or use Browse.');
  if (/^https?:\/\//i.test(raw)) {
    const r = linkToLocal(raw);
    if (!r.ok) throw fail(r.reason);
    return { path: r.path, link: raw };
  }
  return { path: raw, link: '' };
}

// ---------- looking inside a folder ----------

/**
 * Lists the files in a connected folder (and one level of subfolders) and says which Stratos can use now.
 * ready: supported and stable. syncing: empty or changed in the last few seconds. skipped: not a supported or real file.
 */
function scanFolder(dir, purpose, now = Date.now()) {
  const exts = (PURPOSES[purpose] || {}).ext;
  const files = [];
  const walk = (d, depth) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= MAX_FILES) return;
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 1 && !e.name.startsWith('.') && !(depth === 0 && e.name === 'Stratos')) walk(full, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      const ext = path.extname(e.name).toLowerCase();
      const base = { name: e.name, rel: path.relative(dir, full), size: st.size, modifiedAt: st.mtime.toISOString() };
      if (TEMP_FILE.test(e.name)) files.push({ ...base, state: 'skipped', reason: 'A temporary or hidden file.' });
      else if (exts && !exts.includes(ext)) files.push({ ...base, state: 'skipped', reason: `Not used here. This folder reads ${exts.join(', ')} files.` });
      else if (st.size === 0 || now - st.mtimeMs < SETTLE_MS) files.push({ ...base, state: 'syncing', reason: 'Still being saved or synced. Stratos waits until the file stops changing.' });
      else files.push({ ...base, state: 'ready', reason: '' });
    }
  };
  walk(dir, 0);
  files.sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt)));
  const count = (s) => files.filter((f) => f.state === s).length;
  return { total: files.length, ready: count('ready'), syncing: count('syncing'), skipped: count('skipped'), latest: files.find((f) => f.state === 'ready') || null, files: files.slice(0, 60), truncated: files.length >= MAX_FILES };
}

// ---------- connected folders ----------

/** The connected folders. A folder set by an earlier version (reports only) is shown as a reports folder. */
function listFolders() {
  const s = store.getSettings();
  const list = Array.isArray(s.sharepointFolders) ? s.sharepointFolders.slice() : [];
  if (s.sharepointFolder && !list.some((f) => f.id === 'legacy')) list.push({ id: 'legacy', name: 'Reports', purpose: 'reports', path: s.sharepointFolder, link: '' });
  return list;
}

function describe(f, withScan) {
  const c = checkFolder(f.path, { write: WRITES.has(f.purpose) });
  return {
    ...f, purposeLabel: (PURPOSES[f.purpose] || PURPOSES.other).label, ok: c.ok, reason: c.ok ? '' : c.reason,
    scan: c.ok && withScan && !WRITES.has(f.purpose) ? scanFolder(c.path, f.purpose) : null,
  };
}

function status({ scan = true } = {}) {
  if (auth.config.hosted) {
    return { available: false, folders: [], roots: [], reason: 'SharePoint folders work on a computer that runs Stratos and has the library synced. A hosted server cannot reach your OneDrive.' };
  }
  if ((readState().pendingSuggestions || []).length) mirrorSuggestion(null); // retry ideas that could not be written earlier
  const st = readState();
  return {
    available: true, platform: process.platform,
    purposes: Object.entries(PURPOSES).map(([id, p]) => ({ id, label: p.label, hint: p.hint })),
    roots: syncRoots().map((r) => ({ name: r.name, path: r.path, url: r.url })),
    folders: listFolders().map((f) => describe(f, scan)),
    savedCount: st.savedCount || 0, lastSavedAt: st.lastSavedAt || null, lastError: st.lastError || null,
    suggestionCount: st.suggestionCount || 0, lastSuggestionAt: st.lastSuggestionAt || null, lastSuggestionError: st.lastSuggestionError || null, pendingSuggestions: (st.pendingSuggestions || []).length,
  };
}

/** Tries a link or path without saving it, so the person sees what Stratos found before connecting. Never throws. */
function check({ input, purpose } = {}) {
  if (auth.config.hosted) return { ok: false, reason: 'SharePoint folders are not available on a hosted server.' };
  try {
    const r = resolveInput(input);
    const p = PURPOSES[purpose] ? purpose : 'other';
    const c = checkFolder(r.path, { write: WRITES.has(p) });
    if (!c.ok) return { ok: false, reason: c.reason, path: r.path };
    return { ok: true, path: c.path, viaLink: !!r.link, scan: WRITES.has(p) ? null : scanFolder(c.path, p) };
  } catch (e) { return { ok: false, reason: e.message }; }
}

function addFolder({ name, purpose, input } = {}) {
  if (auth.config.hosted) throw fail('SharePoint folders are not available on a hosted server.');
  if (!PURPOSES[purpose]) throw fail('Choose what this folder is for.');
  const r = resolveInput(input);
  const c = checkFolder(r.path, { write: WRITES.has(purpose) });
  if (!c.ok) throw fail(c.reason);
  const list = listFolders();
  if (list.some((f) => f.purpose === purpose && norm(f.path) === norm(c.path))) throw fail('That folder is already connected for this purpose.');
  const entry = { id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: safeName(name || PURPOSES[purpose].label, 60), purpose, path: c.path, link: r.link };
  store.saveSettings({ sharepointFolders: [...list.filter((f) => f.id !== 'legacy'), entry] });
  store.log('sharepoint-folder', { added: true, purpose });
  return status();
}

function removeFolder(id) {
  if (auth.config.hosted) throw fail('SharePoint folders are not available on a hosted server.');
  const s = store.getSettings();
  if (id === 'legacy') store.saveSettings({ sharepointFolder: '' });
  else store.saveSettings({ sharepointFolders: (s.sharepointFolders || []).filter((f) => f.id !== id) });
  store.log('sharepoint-folder', { removed: true });
  return status();
}

const MAX_READ = 100 * 1024 * 1024; // a file bigger than this is refused; the whole file is read into memory to read its text

/**
 * Reads one file from a connected folder into memory for a feature to use: the file named by `rel`, or the newest file that
 * has finished syncing. Says plainly why when there is nothing usable yet.
 */
function readFile(folderId, rel) {
  if (auth.config.hosted) throw fail('SharePoint folders are not available on a hosted server.');
  const f = listFolders().find((x) => x.id === folderId);
  if (!f) throw fail('That SharePoint folder is no longer connected. Connect it again under Settings > Connections.', 404);
  const c = checkFolder(f.path, { write: false });
  if (!c.ok) throw fail(`${f.name}: ${c.reason}`);
  // The folder's own purpose decides which file types count (readiness documents, or PMD ruleset XML).
  const kind = PURPOSES[f.purpose] && PURPOSES[f.purpose].ext ? f.purpose : 'readiness';
  const scan = scanFolder(c.path, kind);
  const ready = scan.files.filter((x) => x.state === 'ready');
  const pick = rel ? ready.find((x) => x.rel === rel) : ready[0];
  if (!pick) {
    const want = (PURPOSES[kind] && PURPOSES[kind].hint) || 'file Stratos can read';
    if (scan.syncing) throw fail(`The files in "${f.name}" are still syncing. Wait for OneDrive to finish, then try again.`);
    if (!scan.total) throw fail(`The folder "${f.name}" is empty. Add the file (${want.toLowerCase()}) in SharePoint, let it sync, then try again.`);
    throw fail(`"${f.name}" has no file Stratos can read here (${want.toLowerCase()}).`);
  }
  if (pick.size > MAX_READ) throw fail(`${pick.name} is larger than ${MAX_READ / (1024 * 1024)} MB, which is too big to read here.`);
  let buffer;
  try { buffer = fs.readFileSync(path.join(c.path, pick.rel)); } catch { throw fail(`Stratos could not open ${pick.name}. If OneDrive shows it as online-only, open the folder in File Explorer so it downloads, then try again.`); }
  return { folder: { id: f.id, name: f.name }, file: { name: pick.name, rel: pick.rel, size: pick.size, modifiedAt: pick.modifiedAt }, buffer };
}

/** The folder picker: only folders inside the OneDrive and SharePoint folders synced to this computer can be browsed. */
function browse(dir) {
  if (auth.config.hosted) throw fail('SharePoint folders are not available on a hosted server.');
  const roots = syncRoots(true);
  if (!dir) return { path: '', parent: null, dirs: roots.map((r) => ({ name: r.name, path: r.path, hint: r.url })), roots: true };
  const p = path.resolve(String(dir));
  const root = roots.find((r) => inside(r.path, p));
  if (!root) throw fail('Browse works only inside your synced OneDrive and SharePoint folders.', 403);
  let entries;
  try { entries = fs.readdirSync(p, { withFileTypes: true }); } catch { throw fail('Stratos cannot open that folder.'); }
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => ({ name: e.name, path: path.join(p, e.name) })).sort((a, b) => a.name.localeCompare(b.name));
  return { path: p, root: root.path, parent: norm(p) === norm(root.path) ? '' : path.dirname(p), dirs, fileCount: entries.filter((e) => e.isFile() && !TEMP_FILE.test(e.name)).length };
}

/**
 * Called after every saved run. Writes the Word report to
 * <folder>/Stratos/<org>/<kind>/<date>-<title>-<id>.docx in each reports folder. Never throws, so a failed copy cannot fail the run.
 */
function mirrorRun(run, render) {
  if (auth.config.hosted) return;
  const targets = listFolders().filter((f) => f.purpose === 'reports');
  if (!targets.length) return;
  const st = readState();
  let saved = 0;
  let lastError = null;
  let buf = null;
  try { buf = render(run); } catch (e) { lastError = e.message; }
  if (buf) {
    for (const t of targets) {
      try {
        const c = checkFolder(t.path);
        if (!c.ok) throw new Error(c.reason);
        const org = run.org ? safeName(run.org.alias || run.org.username) : 'General';
        const dir = path.join(c.path, 'Stratos', org, safeName(run.kind, 40));
        fs.mkdirSync(dir, { recursive: true });
        const day = new Date(run.createdAt || Date.now()).toISOString().slice(0, 10);
        fs.writeFileSync(path.join(dir, `${day} ${safeName(run.title || run.kind, 60)} ${String(run.id).slice(-4)}.docx`), buf);
        saved += 1;
      } catch (e) {
        lastError = e.message;
        store.log('sharepoint-save-failed', { runId: run.id, reason: e.message });
      }
    }
  }
  if (saved || lastError) {
    writeState({ ...st, savedCount: (st.savedCount || 0) + saved, lastSavedAt: saved ? new Date().toISOString() : st.lastSavedAt, lastError, ...(lastError ? { lastErrorAt: new Date().toISOString() } : {}) });
  }
}

/**
 * Adds `records` to the suggestions sheet in `dir`. The first time, the sheet is made with one column per value given;
 * after that only rows are added (and a column only when a value has none yet). The header is never repeated.
 * Written to a temporary file and moved into place, so OneDrive never syncs a half-written sheet.
 */
function addToSheet(dir, records, file = SUGGESTIONS_FILE) {
  const full = path.join(dir, file);
  const existed = fs.existsSync(full);
  let buf;
  try {
    buf = existed ? xlsx.appendRecords(fs.readFileSync(full), records) : xlsx.createSheet(records);
  } catch (e) {
    if (!existed) throw e;
    throw Object.assign(new Error(`${file} could not be read (${e.message}). If it is still syncing, wait a moment. If it was damaged, rename it and the next idea starts a new one.`), { code: 'UNREADABLE' });
  }
  const tmp = `${full}.stratos-tmp`;
  try {
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, full);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* nothing to clean */ }
    throw e;
  }
  return { created: !existed, rows: records.length, file: full };
}

const lockedMessage = (e) => (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)
  ? `The suggestions sheet is open in Excel or being synced. Close it: the idea is kept and is added with the next one (or when you open Settings > Connections).`
  : e.message);

/**
 * Writes the waiting suggestions, and `record` if given, into every suggestions folder. What cannot be written
 * (the sheet is open in Excel, OneDrive is busy) is kept and tried again next time. Never throws.
 */
function writeSuggestions(record) {
  const out = { folders: 0, saved: 0, queued: 0, error: null };
  if (auth.config.hosted) return out;
  const targets = listFolders().filter((f) => f.purpose === 'suggestions');
  const st = readState();
  const waiting = Array.isArray(st.pendingSuggestions) ? st.pendingSuggestions : [];
  if (!targets.length) return out;
  out.folders = targets.length;
  const stillWaiting = [];
  let wrote = false;
  for (const t of targets) {
    const mine = [...waiting.filter((w) => w.folderId === t.id).map((w) => w.record), ...(record ? [record] : [])];
    if (!mine.length) continue;
    try {
      const c = checkFolder(t.path);
      if (!c.ok) throw new Error(c.reason);
      addToSheet(c.path, mine);
      out.saved += 1;
      wrote = true;
    } catch (e) {
      out.error = lockedMessage(e);
      out.queued += 1;
      stillWaiting.push(...mine.map((r) => ({ folderId: t.id, record: r })));
      store.log('sharepoint-save-failed', { kind: 'suggestion', reason: e.message });
    }
  }
  const next = { ...st, pendingSuggestions: stillWaiting.slice(-200) };
  if (record && wrote) { next.suggestionCount = (st.suggestionCount || 0) + 1; next.lastSuggestionAt = new Date().toISOString(); }
  next.lastSuggestionError = out.error;
  try { writeState(next); } catch { /* the state file is only a convenience */ }
  return out;
}

/** An idea was shared: add it as a row to the sheet in each connected Suggestions folder. */
function mirrorSuggestion(record) {
  try { return writeSuggestions(record); } catch (e) { return { folders: 0, saved: 0, queued: 0, error: e.message }; }
}

module.exports = { PURPOSES, addToSheet, mirrorSuggestion, checkFolder, status, check, addFolder, removeFolder, browse, readFile, scanFolder, linkToLocal, syncRoots, listFolders, mirrorRun, safeName };
