'use strict';
// Where this Stratos is used: the website allowed to talk to it, and the Git repository it updates from.
// The Admin Console changes both. The website takes effect at once. The repository is the Git remote named origin.
// Both are saved under data/ (never in Git), so a change survives a restart.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const store = require('./store');
const auth = require('./auth');
const signins = require('./signins');
const setupfiles = require('./setupfiles');

const ROOT = path.join(__dirname, '..', '..');
const SETTINGS = () => path.join(store.DATA, 'system', 'hosting.json');
const LAUNCHER = () => path.join(store.DATA, 'system', 'launcher.json'); // read by scripts/launch.js when Start Stratos is pressed

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const read = () => { try { return JSON.parse(fs.readFileSync(SETTINGS(), 'utf8')) || {}; } catch { return {}; } };
const write = (data) => {
  fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true });
  fs.writeFileSync(SETTINGS(), JSON.stringify(data, null, 2));
};

/** A website address: https, or http for this computer only. Stored as its origin (no path), lower case. */
function websiteOf(text) {
  let u;
  try { u = new URL(String(text || '').trim()); } catch { throw bad('Enter the website address, for example https://stratos-scc.vercel.app'); }
  const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local))) throw bad('The website address must start with https://');
  return u.origin.toLowerCase();
}

/** A repository address. https only, and no username or password inside it, so no secret is saved in the project. */
function repoOf(text) {
  const t = String(text || '').trim();
  let u;
  try { u = new URL(t); } catch { throw bad('The repository address must start with https://, for example https://github.com/owner/repo.git'); }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) {
    throw bad('The repository address must start with https:// and must not contain a username or password. Git will ask you to sign in.');
  }
  return t.replace(/\/+$/, '');
}

/** Runs git with fixed arguments. Resolves with the trimmed output, or rejects with git's last message line. */
function git(cwd, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || '').trim().split('\n').filter(Boolean).pop() || err.message));
      else resolve(String(stdout).trim());
    });
  });
}

async function currentRepo(root = ROOT) {
  return git(root, ['remote', 'get-url', 'origin'], 8000).catch(() => null);
}

/** Points the Git remote `origin` at the repository. `verify` checks first that it is reachable and has main. */
async function setRepo(text, { root = ROOT, verify = true } = {}) {
  const url = repoOf(text);
  if (verify) {
    let heads = '';
    try { heads = await git(root, ['ls-remote', '--heads', url, 'main'], 25000); }
    catch (e) { throw bad(`Could not reach that repository: ${e.message}`); }
    if (!/refs\/heads\/main/.test(heads)) throw bad('That repository has no main branch. Stratos updates from main, so it cannot use this repository.');
  }
  const had = await currentRepo(root);
  await git(root, had === null ? ['remote', 'add', 'origin', url] : ['remote', 'set-url', 'origin', url]);
  return url;
}

/**
 * The sign-in sheet's address, shown in the Admin Console so the admin can open it. Https only, no username or password.
 * Empty clears it. It is not a secret: the write goes through the login flow (server/flows.json), not this link.
 */
function sheetOf(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  let u;
  try { u = new URL(t); } catch { throw bad('The sign-in sheet address must start with https://, for example https://pwc.sharepoint.com/...'); }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) throw bad('The sign-in sheet address must start with https:// and must not contain a username or password.');
  return t;
}

/**
 * Where OneDrive keeps the sign-in workbook on each computer, relative to the OneDrive folder, for example
 * AI Hub\Login Users\Users.xlsx. It goes into the generated setup files, so only plain folder names are accepted.
 * Empty means "use the paths shipped in server/signin-sheet.json".
 */
function sheetFolderOf(text) {
  const t = String(text || '').trim().replace(/\//g, '\\').replace(/^\\+|\\+$/g, '');
  if (!t) return '';
  const parts = t.split('\\');
  const plain = /^[A-Za-z0-9 _.()-]+$/;
  if (parts.length > 8 || !parts.every((p) => plain.test(p) && !/^\.+$/.test(p) && p === p.trim())) {
    throw bad('Use only letters, numbers, spaces and - _ . ( ) in the OneDrive path, for example AI Hub\\Login Users\\Users.xlsx');
  }
  if (!/\.xlsx$/i.test(parts[parts.length - 1])) throw bad('The OneDrive path must end with the workbook name, for example AI Hub\\Login Users\\Users.xlsx');
  return parts.join('\\');
}

/** The OneDrive paths the sheet was shipped with, used when none was saved. */
const defaultSheetFolder = () => (signins.relativePaths()[0] || []).join('\\');

/** Saves the sign-in sheet link under data/ (never in Git). */
function setSignInSheet(link) {
  const data = read();
  data.signInSheet = link;
  data.changed = new Date().toISOString();
  write(data);
}

/** Remembers the last "check the sign-in sheet" result so the Admin Console can show it later. */
function noteSignInCheck({ configured, ok, error, profile, source }) {
  const check = { at: new Date().toISOString(), configured: !!configured, ok: !!ok, error: String(error || '').slice(0, 200), profile: profile || '', source: source || '' };
  const data = read();
  data.signInCheck = check;
  write(data);
  return check;
}

/** The saved sheet link and the last check, for the Sign-in tracking step. */
function signInStatus() {
  const data = read();
  return { signInSheet: data.signInSheet || '', signInCheck: data.signInCheck || null };
}

/** Saves the website: the page allowed to talk to this Stratos now, and for every later start. */
function setWebsite(origin) {
  const data = read();
  data.website = origin;
  data.changed = new Date().toISOString();
  write(data);
  fs.mkdirSync(path.dirname(LAUNCHER()), { recursive: true });
  fs.writeFileSync(LAUNCHER(), JSON.stringify({ origins: [origin] }, null, 2));
  auth.config.origins = [origin];
}

/** Called once at start: a website saved from the Admin Console is trusted too (a restart from the sign-in page can add one). */
function applyAtStartup() {
  const saved = read().website;
  if (saved) auth.config.origins = [...new Set([saved, ...auth.config.origins])];
}

/** Saves where OneDrive keeps the workbook on each computer. Empty goes back to the shipped paths. */
function setSheetFolder(value) {
  const data = read();
  if (value) data.sheetFolder = value; else delete data.sheetFolder;
  data.changed = new Date().toISOString();
  write(data);
}
const sheetFolderSaved = () => read().sheetFolder || '';

/**
 * The generated setup files are tied to the settings they were made from. When the Git repository, the website, the
 * sign-in sheet link or its OneDrive path changes afterwards, the files are out of date and have to be generated again.
 */
const settingsKey = ({ repo, websites, signInSheet, sheetFolder }) => JSON.stringify([repo || '', (websites || [])[0] || '', signInSheet || '', sheetFolder || '']);

function filesState(st) {
  const made = read().setupFiles || null;
  if (!made) return { at: null, stale: false, never: true };
  return { at: made.at, stale: made.key !== settingsKey(st), never: false };
}

async function status(root = ROOT) {
  const sheetFolder = read().sheetFolder || '';
  const base = {
    websites: auth.config.origins,
    websiteSaved: !!read().website,
    signInSheet: read().signInSheet || '',
    signInCheck: read().signInCheck || null,
    sheetFolder,
    sheetFolderDefault: defaultSheetFolder(),
    repo: await currentRepo(root),
    branch: 'main',
  };
  return { ...base, setupFiles: filesState(base) };
}

/**
 * Makes the setup files for the settings saved now: one for a new computer and one for computers that already have
 * Stratos. Remembers which settings they were made from, so the Admin Console can say when they are out of date.
 */
async function generateSetupFiles({ root = ROOT } = {}) {
  const st = await status(root);
  if (!st.repo) throw bad('Save a Git repository first. The setup files install Stratos from it.');
  const files = setupfiles.build({ repo: st.repo, website: st.websites[0] || '', sheetFolder: st.sheetFolder || st.sheetFolderDefault });
  const data = read();
  data.setupFiles = { at: new Date().toISOString(), key: settingsKey(st) };
  write(data);
  return { files, setupFiles: filesState(st) , at: data.setupFiles.at };
}

/**
 * Saves what the Admin Console sent: `website` and/or `repo`. Both are checked before anything changes, so a bad
 * repository does not leave the website half changed.
 */
async function save(body = {}, { root = ROOT, verify = true } = {}) {
  const b = body || {};
  const website = b.website !== undefined ? websiteOf(b.website) : null;
  const repo = b.repo !== undefined ? repoOf(b.repo) : null;
  const sheet = b.signInSheet !== undefined ? sheetOf(b.signInSheet) : null;
  const folder = b.sheetFolder !== undefined ? sheetFolderOf(b.sheetFolder) : null;
  if (repo) await setRepo(repo, { root, verify });
  if (website) setWebsite(website);
  if (sheet !== null) setSignInSheet(sheet);
  if (folder !== null) setSheetFolder(folder);
  return status(root);
}

module.exports = { status, save, applyAtStartup, websiteOf, repoOf, sheetOf, sheetFolderOf, sheetFolderSaved, setRepo, currentRepo, noteSignInCheck, signInStatus, generateSetupFiles };
