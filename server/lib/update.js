'use strict';
// Automatic updates from the Git repository this copy was cloned from. It works only in a Git clone (a folder with .git).
// The running server never changes its own files. It stops, and scripts/update-runner.js pulls the latest code, installs
// what changed, rebuilds the page and starts Stratos again. data/ is ignored by Git, so runs, settings and sign-ins stay.
const fs = require('fs');
const path = require('path');
const { execFile, execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const BRANCH = 'main';
const CACHE_MS = 5 * 60 * 1000;
// npm install rewrites these by itself. They are never counted as edits and are put back before an update.
const LOCKFILES = ['package-lock.json', 'client/package-lock.json'];
// Where each step sits on the progress bar (0 to 100).
const PERCENT = { waiting: 5, pulling: 20, installing: 40, building: 70, undoing: 85, starting: 97, done: 100, failed: 100 };
let cached = null;

const stateFile = (root) => path.join(root, 'data', 'system', 'update.json');
const logFile = (root) => path.join(root, 'data', 'system', 'update.log');

/** Saves the last update step so the page can show it after Stratos has restarted. */
function record(root, state) {
  try {
    fs.mkdirSync(path.dirname(stateFile(root)), { recursive: true });
    // `percent` is how far along the update is, for the bar on the page. A step can set its own.
    const percent = state.percent !== undefined ? state.percent : PERCENT[state.phase];
    fs.writeFileSync(stateFile(root), JSON.stringify({ ...state, ...(percent !== undefined ? { percent } : {}), at: new Date().toISOString() }, null, 2));
    fs.appendFileSync(logFile(root), `${new Date().toISOString()} ${state.phase}: ${state.message || ''}\n`);
  } catch { /* the update itself still runs */ }
}

const lastLine = (text) => String(text || '').trim().split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300);

/** Runs git without a shell, with fixed arguments. Resolves with the trimmed output. */
function git(root, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: root, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(lastLine(stderr) || err.message));
      else resolve(String(stdout).trim());
    });
  });
}

async function isGitCopy(root) {
  try { return (await git(root, ['rev-parse', '--is-inside-work-tree'], 8000)) === 'true'; } catch { return false; }
}

const versionOf = (root) => {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; } catch { return null; }
};

/** Asks GitHub whether there is a newer version, and whether this copy can take it without losing anything. */
async function check(root) {
  const version = versionOf(root);
  if (!(await isGitCopy(root))) {
    return { supported: false, version, reason: 'This copy was not cloned from Git, so Stratos cannot update itself. Clone the repository to get updates.' };
  }
  try {
    await git(root, ['fetch', '--quiet', 'origin', BRANCH], 30000);
  } catch {
    return { supported: true, checked: false, version, reason: 'Could not reach GitHub to look for updates. Check the internet connection.' };
  }
  const current = await git(root, ['rev-parse', 'HEAD']);
  const latest = await git(root, ['rev-parse', `origin/${BRANCH}`]);
  const behind = Number(await git(root, ['rev-list', '--count', `HEAD..origin/${BRANCH}`]));
  const base = { supported: true, checked: true, version, current: current.slice(0, 7), latest: latest.slice(0, 7), behind, available: behind > 0 };
  if (!behind) return { ...base, canUpdate: false, changes: [] };

  const changes = (await git(root, ['log', '--format=%s', `HEAD..origin/${BRANCH}`, '-n', '10'])).split('\n').filter(Boolean);
  // Only tracked files the person edited block an update. New files (such as desktop.ini from OneDrive) never do, and
  // npm rewrites the lock files by itself, so those are put back before the update instead of being treated as edits.
  const dirty = (await git(root, ['status', '--porcelain', '--untracked-files=no'])).split('\n').filter(Boolean)
    .map((l) => l.replace(/^\s*\S+\s+/, '').trim()).filter((f) => !LOCKFILES.includes(f));
  let fastForward = true;
  try { await git(root, ['merge-base', '--is-ancestor', 'HEAD', `origin/${BRANCH}`]); } catch { fastForward = false; }
  // Hand edits no longer block the update: they are saved to data/system/hand-changes first, then undone for the update.
  let reason = '';
  if (!fastForward) reason = 'This copy has commits that are not in the repository, so it cannot be updated automatically.';
  return { ...base, changes, handEdits: dirty, canUpdate: !reason, reason };
}

/** The current state. Cached for a few minutes so every sign-in does not reach GitHub. */
async function status({ root = ROOT, fresh = false } = {}) {
  if (!fresh && cached && cached.root === root && Date.now() - cached.at < CACHE_MS) return cached.result;
  const result = await check(root);
  cached = { root, at: Date.now(), result };
  return result;
}

// Stratos looks for an update on its own: once shortly after it starts, then every half hour. It only reports the
// update (the menu shows a badge); installing still waits for the person to press Update now.
const WATCH_MS = 30 * 60 * 1000;
function startWatch() {
  const run = () => status({ fresh: true }).catch(() => { /* offline or GitHub unreachable: try again next time */ });
  setTimeout(run, 20 * 1000).unref();
  setInterval(run, WATCH_MS).unref();
}

/** The last update step, for the page after a restart. */
function progress({ root = ROOT } = {}) {
  try { return JSON.parse(fs.readFileSync(stateFile(root), 'utf8')); } catch { return { phase: 'idle' }; }
}

/**
 * Starts the update: the runner waits until this server has stopped, then does the work. The caller stops the server
 * after it has answered the request.
 */
async function start({ root = ROOT } = {}) {
  const s = await status({ root, fresh: true });
  if (!s.canUpdate) throw Object.assign(new Error(s.reason || 'There is no update to install.'), { status: 409 });
  const { spawn } = require('child_process');
  record(root, { phase: 'waiting', from: s.current, to: s.latest, message: 'Stopping Stratos to install the update.' });
  const child = spawn(process.execPath, [path.join(root, 'scripts', 'update-runner.js'), String(process.pid), root], {
    cwd: root, detached: true, windowsHide: true, stdio: 'ignore',
  });
  child.unref();
  return { started: true, from: s.current, to: s.latest };
}

// ---------- used by scripts/update-runner.js (no server running) ----------
const gitSync = (root, args) => execFileSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function npm(root, args) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    cwd: root, shell: process.platform === 'win32', windowsHide: true, encoding: 'utf8', timeout: 15 * 60 * 1000,
  });
  if (r.status !== 0) throw new Error(`npm ${args.join(' ')} failed: ${lastLine(r.stderr || r.stdout)}`);
}

/**
 * Pulls the latest code, installs what changed and rebuilds the page. If anything after the pull fails, the copy is put
 * back to the version it had before, so the next start works. Throws when the update did not happen.
 */
function runUpdate(root = ROOT) {
  const before = gitSync(root, ['rev-parse', 'HEAD']);
  record(root, { phase: 'pulling', from: before.slice(0, 7), message: 'Downloading the latest version.' });
  for (const f of LOCKFILES) { try { gitSync(root, ['checkout', '--', f]); } catch { /* not changed, or not in this copy */ } }
  // Edits made by hand to tracked files are saved as a patch, then undone so the pull can go through.
  const edited = gitSync(root, ['status', '--porcelain', '--untracked-files=no']).split('\n').filter(Boolean)
    .map((l) => l.replace(/^\s*\S+\s+/, '').trim()).filter((f) => f && !LOCKFILES.includes(f));
  if (edited.length) {
    const patch = gitSync(root, ['diff', '--', ...edited]);
    const dir = path.join(root, 'data', 'system', 'hand-changes');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.patch`);
    fs.writeFileSync(file, `${patch}\n`);
    record(root, { phase: 'pulling', message: `Saved your hand edits to ${path.relative(root, file)}, then undid them for the update.` });
    gitSync(root, ['checkout', '--', ...edited]);
  }
  gitSync(root, ['pull', '--ff-only', 'origin', BRANCH]);
  const after = gitSync(root, ['rev-parse', 'HEAD']);
  const changed = before === after ? [] : gitSync(root, ['diff', '--name-only', before, after]).split('\n').filter(Boolean);
  try {
    if (changed.some((f) => /^package(-lock)?\.json$/.test(f))) {
      record(root, { phase: 'installing', message: 'Installing the packages that changed.' });
      npm(root, ['install', '--no-audit', '--no-fund', '--omit=dev']);
    }
    if (changed.some((f) => f.startsWith('client/'))) {
      if (changed.some((f) => /^client\/package(-lock)?\.json$/.test(f))) {
        record(root, { phase: 'installing', percent: 55, message: 'Installing the page packages that changed.' });
        npm(root, ['--prefix', 'client', 'install', '--no-audit', '--no-fund']);
      }
      record(root, { phase: 'building', message: 'Rebuilding the page.' });
      npm(root, ['--prefix', 'client', 'run', 'build']);
    }
  } catch (e) {
    record(root, { phase: 'undoing', message: e.message });
    gitSync(root, ['reset', '--hard', before]);
    throw e;
  }
  return { from: before.slice(0, 7), to: after.slice(0, 7), changed: changed.length };
}

module.exports = { status, progress, start, runUpdate, record, check, startWatch, ROOT };
