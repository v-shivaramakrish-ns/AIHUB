'use strict';
// Admin Console. The admin asks for a change in plain words, and a Cursor agent makes it on its own git branch in its
// own worktree of this project. The console then runs the checks (npm run check and the client build), shows the diff,
// and the admin decides: keep the branch on this computer, or publish it to main on GitHub, where everyone gets it when
// they update. Publishing needs a passing check run on exactly the same files, and it refuses when main has moved on.
// Only on the computer where Stratos runs: a hosted server never offers it.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const store = require('./store');
const ctx = require('./context');
const ai = require('./ai');
const auth = require('./auth');

const REPO = path.join(__dirname, '..', '..');
const workRoot = () => path.join(store.DATA, 'console-work');
const MAX_PATCH = 400 * 1024;
const IDLE_MS = 30 * 60 * 1000;
const MAX_TRAIL = 80;
const LINK_DIRS = ['node_modules', path.join('client', 'node_modules')];
const CHECKS = [
  { id: 'check', label: 'Self-test (npm run check)', cmd: 'npm run check' },
  { id: 'build', label: 'Client build', cmd: 'npm --prefix client run build' },
];
const FINISHED = ['published', 'discarded'];
const CLEARABLE = ['published', 'discarded', 'kept'];
const SYSTEM = [
  'You are the Stratos admin assistant. You change the Stratos project in the folder you are given: a Node.js server in server/,',
  'a React client in client/, and scripts in scripts/.',
  'Make exactly the change the admin asks for, with small edits that match the existing style, and keep the app working.',
  'Do not touch secrets, the URLs in server/flows.json, data/, node_modules, or anything outside this folder.',
  'Do not run git commit, git push, git reset, git checkout or git merge: the console commits after the admin reviews the diff.',
  'Do not start the server. When you finish, reply with a short plain summary of what you changed and anything the admin should check.',
  'Where things live: the left menu is NAV in client/src/App.jsx (groups Deliver, Quality, Code & health, Insights and Setup; an item with `needs` shows only for clouds that have that capability);',
  'the dashboard Launchpad is in client/src/pages/Dashboard.jsx; tools are in server/tools/<name>/index.js; the clouds are listed in clouds/registry.json.',
  'When you are asked to add a tool, page or feature and the request does not say where it goes (the dashboard Launchpad or a menu group), which clouds it is for (all or specific ones),',
  'who may use it, or whether it needs a connected Salesforce org, do not guess. Reply first with a short numbered list of those questions, each with the default you suggest, and wait for the answer before you change any file.',
].join(' ');

const RESEARCH = [
  'Research only for this message: do not edit, create, rename or delete any file, and do not run commands that change anything.',
  'Read the code, then answer with what you found, the file paths involved, and a short suggested plan the admin can approve as a next message.',
].join(' ');

const agents = new Map(); // request id -> { agent, model, last, turns, primed }
const busy = new Set(); // request ids with an agent turn, a check run or a git step in progress
// What is running for a request right now, so Stop can reach it: the SDK run, the check process, and a stop signal
// that every slow step races against, so a stop always lets go of the request even when the SDK does not answer.
const live = new Map(); // request id -> { stoppable, stopped, fire, stopSignal, run, child, done, finish }

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(8).toString('hex');
const tokensOf = (u) => (u ? u.totalTokens || (u.inputTokens || 0) + (u.outputTokens || 0) : 0);
const stopError = () => Object.assign(new Error('Stopped.'), { stopped: true });
const STOPPED = Symbol('stopped');

// ---------- holding a request while something runs on it ----------
/** Marks the request busy and returns its live entry. Two actions on one request never overlap. */
function begin(id, stoppable) {
  if (busy.has(id)) throw bad('This request is busy. Wait for it to finish, then try again.', 409);
  busy.add(id);
  const l = { id, stoppable, stopped: false, run: null, child: null };
  l.stopSignal = new Promise((resolve) => { l.fire = resolve; });
  l.done = new Promise((resolve) => { l.finish = resolve; });
  live.set(id, l);
  return l;
}
function end(l) {
  busy.delete(l.id);
  if (live.get(l.id) === l) live.delete(l.id);
  l.finish();
}
/** Runs `fn` while holding the request. Used for the steps that must not be cut halfway (keep, publish, discard). */
async function locked(id, fn) {
  const l = begin(id, false);
  try { return await fn(); } finally { end(l); }
}
/**
 * Waits for `p`, or throws as soon as the admin presses Stop. `late` receives what `p` gives when it arrives after the
 * stop (for example an agent that finished starting), so it can be closed instead of left running.
 */
async function orStop(l, p, late) {
  const v = await Promise.race([p, l.stopSignal.then(() => STOPPED)]);
  if (v !== STOPPED) return v;
  if (late) Promise.resolve(p).then(late, () => {});
  throw stopError();
}
/** Resolves with `p`, or after `ms`, whichever comes first. */
function within(p, ms) {
  let t;
  return Promise.race([p, new Promise((resolve) => { t = setTimeout(resolve, ms); })]).finally(() => clearTimeout(t));
}

// ---------- git and commands (fixed arguments only, never a shell string built from input) ----------
function git(args, cwd = REPO) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, windowsHide: true, timeout: 180000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n').slice(-2).join(' ').slice(0, 300)));
      else resolve(String(stdout));
    });
  });
}
const gitOut = async (args, cwd) => (await git(args, cwd)).trim();

/** Ends a check command and everything it started (npm starts node, which may start more). */
function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch { /* already gone */ } }
  }
}

/**
 * Runs one of the fixed check commands in the request's folder. Returns the last part of its output. `onOutput` gets the
 * output so far, at most about once a second, and a stop on `l` ends the command and everything it started.
 */
function runCmd(cmd, cwd, { l, onOutput } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let sent = 0;
    let settled = false;
    // On Linux and macOS the command gets its own process group, so a stop can end the whole group.
    const child = spawn(cmd, { cwd, shell: true, windowsHide: true, env: process.env, detached: process.platform !== 'win32' });
    if (l) l.child = child;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      if (l && l.child === child) l.child = null;
      resolve(r);
    };
    const add = (d) => {
      out = (out + d).slice(-6000);
      if (onOutput && Date.now() - sent > 900) { sent = Date.now(); onOutput(out); }
    };
    const timer = setTimeout(() => killTree(child), 15 * 60 * 1000);
    let grace = null;
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('error', (e) => finish({ ok: false, output: String(e.message) }));
    child.on('close', (code) => finish({ ok: code === 0 && !(l && l.stopped), stopped: !!(l && l.stopped), output: out }));
    // A stop kills the command; if it does not close within a few seconds the request is let go anyway.
    if (l) {
      l.stopSignal.then(() => {
        if (settled) return;
        killTree(child);
        grace = setTimeout(() => finish({ ok: false, stopped: true, output: out }), 4000);
      });
    }
  });
}

/** A readable branch name, unique per request: admin/change-the-font-3f9a1c. */
function branchFor(title, id) {
  const slug = String(title || 'change').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'change';
  return `admin/${slug}-${id.slice(-6)}`;
}

/** Points the worktree at the project's installed packages, so the checks run without a second install. */
function linkDeps(repo, dir) {
  for (const rel of LINK_DIRS) {
    const src = path.join(repo, rel);
    const dst = path.join(dir, rel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) fs.symlinkSync(src, dst, process.platform === 'win32' ? 'junction' : 'dir');
  }
}
/** Removes only the links (never what they point to), so removing a worktree cannot delete the real packages. */
function unlinkDeps(dir) {
  for (const rel of LINK_DIRS) {
    const dst = path.join(dir, rel);
    try {
      if (!fs.lstatSync(dst).isSymbolicLink()) continue;
      if (process.platform === 'win32') fs.rmdirSync(dst); else fs.unlinkSync(dst);
    } catch { /* not linked */ }
  }
}

// ---------- workspace: one branch and one worktree per request, always based on the latest origin/main ----------
/** `step(id, label, status)` is told each stage as it starts and ends, so the page can show what is happening. */
async function openWorkspace(repo, id, title, step = () => {}) {
  step('ws-fetch', 'Fetching the latest main from GitHub', 'running');
  await git(['fetch', 'origin', 'main'], repo);
  const base = await gitOut(['rev-parse', 'origin/main'], repo);
  step('ws-fetch', `Fetched the latest main (${base.slice(0, 7)})`, 'done');
  const dir = path.join(workRoot(), id);
  const branch = branchFor(title, id);
  step('ws-branch', `Creating branch ${branch} and its own working folder`, 'running');
  fs.mkdirSync(workRoot(), { recursive: true });
  await git(['worktree', 'add', '-b', branch, dir, base], repo);
  step('ws-branch', `Created branch ${branch}`, 'done');
  step('ws-deps', 'Linking the installed packages so the checks can run', 'running');
  linkDeps(repo, dir);
  step('ws-deps', 'Linked the installed packages', 'done');
  return { dir, branch, base };
}

/** Everything the request changed compared with the base, staged so new files count. `tree` identifies these exact files. */
async function changesOf(r) {
  await git(['add', '-A'], r.dir);
  const tree = await gitOut(['write-tree'], r.dir);
  const files = (await gitOut(['diff', '--cached', '--name-only', r.base], r.dir)).split('\n').map((s) => s.trim()).filter(Boolean);
  const stat = await gitOut(['diff', '--cached', '--stat', r.base], r.dir);
  const full = await git(['diff', '--cached', r.base], r.dir);
  return { tree, files, stat, patch: full.slice(0, MAX_PATCH), truncated: full.length > MAX_PATCH };
}

/** Why these exact files may not be published yet, or null when they are checked and ready. */
function checksCover(r, tree) {
  if (!r.checks || r.checks.tree !== tree) return 'Run the checks on these changes first. Any change made after a check run needs the checks run again.';
  const ok = CHECKS.every((c) => r.checks.results.some((x) => x.id === c.id && x.status === 'passed'));
  return ok ? null : 'The checks did not all pass. Ask for a fix, then run the checks again.';
}

/** Commits what is staged on the request's branch. Returns the commit id (unchanged when nothing new is staged). */
async function commitPending(r, message) {
  const pending = await gitOut(['diff', '--cached', '--name-only'], r.dir);
  if (pending) await git(['commit', '-m', String(message || r.title || 'Admin Console change').slice(0, 200)], r.dir);
  return gitOut(['rev-parse', 'HEAD'], r.dir);
}

/** Keep on this computer: commit the branch, nothing is pushed. */
async function keep(r, message) {
  const c = await changesOf(r);
  if (!c.files.length) throw bad('There are no changes to keep yet.');
  r.sha = await commitPending(r, message);
  r.files = c.files;
  return c;
}

/**
 * Publish: push the request's commit to main on GitHub. Refuses when there are
 * no changes, when the checks are not for these exact files, or when main has moved on since the request started.
 */
async function publish(r, { repo = REPO, syncLocal = true } = {}) {
  if (r.status === 'published') throw bad('This was already published.');
  const c = await changesOf(r);
  if (!c.files.length) throw bad('There are no changes to publish.');
  const blocked = checksCover(r, c.tree);
  if (blocked) throw bad(blocked);
  await git(['fetch', 'origin', 'main'], r.dir);
  const onGitHub = await gitOut(['rev-parse', 'origin/main'], r.dir);
  if (onGitHub !== r.base) throw bad('main on GitHub has changed since this request started, so these changes would be out of date. Discard this request and ask again.');
  const sha = await commitPending(r, r.title);
  await git(['push', 'origin', `${sha}:refs/heads/main`], r.dir);
  r.sha = sha;
  r.files = c.files;
  r.status = 'published';
  r.publishedAt = now();
  await cleanupWorkspace(r, repo);
  if (syncLocal) await syncRepoMain(repo);
  return r;
}

/** Brings the project's own main up to date, only when it is on main and the pull is a plain fast-forward. */
async function syncRepoMain(repo) {
  try {
    if ((await gitOut(['rev-parse', '--abbrev-ref', 'HEAD'], repo)) === 'main') await git(['pull', '--ff-only', 'origin', 'main'], repo);
  } catch { /* local main has its own edits: a normal git pull brings it up to date */ }
}

/** Removes the request's worktree and its local branch. Its commits stay in the repository's history. The project's own files are not touched. */
async function cleanupWorkspace(r, repo) {
  closeAgent(r.id);
  if (r.dir && fs.existsSync(r.dir)) {
    unlinkDeps(r.dir);
    await git(['worktree', 'remove', '--force', r.dir], repo).catch(() => {});
    if (fs.existsSync(r.dir)) fs.rmSync(r.dir, { recursive: true, force: true });
  }
  await git(['worktree', 'prune'], repo).catch(() => {});
  if (r.branch) await git(['branch', '-D', r.branch], repo).catch(() => {});
}

/** Discard: nothing is pushed; the request's folder and branch are removed. */
async function discard(r, { repo = REPO } = {}) {
  await cleanupWorkspace(r, repo);
  r.status = 'discarded';
  return r;
}

/** A new request that undoes a published one: git revert on top of the latest main, to be checked and published. */
async function revertOf(parent, { repo = REPO } = {}) {
  const id = newId();
  const title = `Revert: ${parent.title}`.slice(0, 80);
  const ws = await openWorkspace(repo, id, title);
  const r = newRecord(id, title, ws);
  r.revertOf = parent.id;
  try {
    await git(['revert', '--no-edit', parent.sha], ws.dir);
  } catch {
    await git(['revert', '--abort'], ws.dir).catch(() => {});
    await discard(r, { repo });
    throw bad('This change cannot be reverted automatically, because later changes touched the same lines. Ask for the revert as a new request instead.');
  }
  r.sha = await gitOut(['rev-parse', 'HEAD'], ws.dir);
  r.status = 'ready';
  r.files = (await changesOf(r)).files;
  return r;
}

// ---------- the agent ----------
function disposeAgent(agent) {
  try { Promise.resolve(agent[Symbol.asyncDispose]()).catch(() => {}); } catch { /* already closed */ }
}
function closeAgent(id) {
  const e = agents.get(id);
  agents.delete(id);
  if (e) disposeAgent(e.agent);
}
/** Asks the SDK to cancel a run. Not every runtime supports it, so it never throws and is never waited on. */
function cancelRun(run) {
  try {
    if (typeof run.supports === 'function' && !run.supports('cancel')) return;
    if (typeof run.cancel === 'function') Promise.resolve(run.cancel()).catch(() => {});
  } catch { /* the run already ended */ }
}

const clip = (s, n = 160) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** A path the admin can read: relative to the request's folder, with forward slashes. */
function relPath(dir, p) {
  if (!p) return undefined;
  const abs = path.resolve(dir || '.', String(p));
  const rel = dir ? path.relative(dir, abs) : String(p);
  return (rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : String(p)).replace(/\\/g, '/');
}

/**
 * One timeline row for an SDK tool call: { id, kind, label, path?, status }. Tool names differ a little between SDK
 * versions, so they are matched loosely; anything unknown still shows as a plain 'tool' row.
 */
function activityOf(ev, dir) {
  const raw = String(ev.name || '');
  const n = raw.toLowerCase().replace(/[^a-z]/g, '');
  const a = ev.args && typeof ev.args === 'object' ? ev.args : {};
  const p = relPath(dir, a.path || a.filePath || a.targetFile || a.target_file || a.file || a.targetDirectory);
  const failed = ev.status === 'error' || (ev.result && typeof ev.result === 'object' && ev.result.status === 'error');
  const status = failed ? 'error' : ev.status === 'completed' ? 'done' : 'running';
  const row = (kind, label, extra = {}) => ({ id: String(ev.call_id || `${n}-${Date.now()}`), kind, label: clip(label, kind === 'shell' ? 400 : 160), ...(p ? { path: p } : {}), status, ...extra });
  if (/shell|terminal|bash|command/.test(n)) return row('shell', a.command || 'Running a command');
  if (n.includes('lint')) return row('read', 'Checked for problems');
  if (n.includes('delete')) return row('edit', `Deleted ${p || 'a file'}`, { change: 'delete' });
  if (n === 'write' || n.includes('writefile') || n.includes('create')) {
    if (n.includes('plan')) return row('tool', 'Made a plan');
    return row('edit', `Wrote ${p || 'a file'}`, { change: 'write' });
  }
  if (/edit|replace|patch/.test(n)) return row('edit', `Edited ${p || 'a file'}`, { change: 'edit' });
  if (n === 'glob' || n.includes('filesearch')) return row('search', `Found files matching ${a.globPattern || a.pattern || '…'}`);
  if (n.includes('grep')) return row('search', `Searched for "${a.pattern || a.query || '…'}"`);
  if (n.includes('search')) return row('search', `Searched the code for "${a.query || a.pattern || '…'}"`);
  if (n === 'ls' || n.includes('listdir')) return row('read', `Listed ${p || 'a folder'}`);
  if (n.includes('read')) return row('read', `Read ${p || 'a file'}`);
  if (n.includes('todo')) return row('tool', 'Updated the plan');
  if (n === 'task') return row('tool', 'Ran a helper agent');
  if (n === 'mcp') return row('tool', `Used ${a.toolName || 'a tool'}`);
  return row('tool', `Used ${raw || 'a tool'}`);
}

/**
 * Sends one message to the request's agent and streams what it does. The agent lives in the request's folder.
 * `on.text` gets reply text, `on.activity` gets timeline rows. Resolves with { text, usage, durationMs, model }.
 * Throws a stop error as soon as the admin presses Stop.
 */
async function askAgent(r, message, l, on, opts = {}) {
  if (l.stopped) throw stopError();
  const mode = opts.mode;
  const user = ctx.user();
  // The model the admin picked for this message, or the one set in Settings. A different model means a fresh agent.
  const wanted = typeof opts.model === 'string' && /^[\w.\-:]{1,60}$/.test(opts.model) ? opts.model : null;
  let e = agents.get(r.id);
  // Asking for another model than the running agent uses starts a fresh agent (it is given the earlier messages again).
  if (e && wanted && e.model !== wanted) { closeAgent(r.id); e = undefined; }
  const model = wanted || (e && e.model) || store.getSettings().aiModel || ai.DEFAULT_MODEL;
  if (!e) {
    on.activity({ id: 'agent-sdk', kind: 'tool', label: 'Loading the Cursor SDK', status: 'running' });
    const s = ai.loadSdk();
    if (!s) throw bad('The Cursor SDK is not installed. In the Stratos folder run: npm install', 500);
    on.activity({ id: 'agent-sdk', kind: 'tool', label: 'Loaded the Cursor SDK', status: 'done' });
    const earlier = (r.messages || []).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-8)
      .map((m) => `${m.role === 'user' ? 'Admin' : 'Assistant'}: ${m.text}`).join('\n').slice(-4000);
    on.activity({ id: 'agent-start', kind: 'tool', label: `Connecting to the Cursor agent (${model}) in this request's folder`, status: 'running' });
    const agent = await orStop(l, s.Agent.create({
      ...ai.keyOpt(user),
      model: { id: model },
      name: 'Stratos admin console',
      local: { cwd: r.dir, settingSources: [] },
    }), disposeAgent);
    on.activity({ id: 'agent-start', kind: 'tool', label: `Connected to the Cursor agent (${model})`, status: 'done' });
    e = { agent, model, last: Date.now(), turns: 0, primed: earlier };
    agents.set(r.id, e);
  }
  e.last = Date.now();
  const parts = [];
  if (e.turns === 0) parts.push(SYSTEM);
  if (e.turns === 0 && e.primed) parts.push(`Earlier in this request:\n${e.primed}`);
  // Research mode: the agent investigates and reports, and leaves every file as it is.
  if (mode === 'research') parts.push(RESEARCH);
  parts.push(`Admin: ${message}`);
  e.turns += 1;

  const started = Date.now();
  let text = '';
  let usage = null;
  let thinking = null;
  let thinks = 0;
  const endThinking = () => {
    if (!thinking) return;
    const secs = Math.max(1, Math.round((thinking.ms || Date.now() - thinking.at) / 1000));
    on.activity({ id: thinking.id, kind: 'thinking', label: `Thought for ${secs}s`, status: 'done' });
    thinking = null;
  };
  on.activity({ id: 'agent-send', kind: 'tool', label: 'Sent your message to the agent. Waiting for its first step', status: 'running' });
  const run = await orStop(l, e.agent.send(parts.join('\n\n')), cancelRun);
  l.run = run;
  const it = run.stream()[Symbol.asyncIterator]();
  let first = true;
  try {
    for (;;) {
      const step = await orStop(l, it.next());
      if (step.done) break;
      const ev = step.value || {};
      if (first) { first = false; on.activity({ id: 'agent-send', kind: 'tool', label: 'The agent has started working', status: 'done' }); }
      if (ev.type === 'thinking') {
        if (!thinking) {
          thinking = { id: `think-${++thinks}`, at: Date.now() };
          on.activity({ id: thinking.id, kind: 'thinking', label: 'Thinking', status: 'running' });
        }
        if (ev.thinking_duration_ms) thinking.ms = ev.thinking_duration_ms;
        continue;
      }
      endThinking();
      if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
        for (const b of ev.message.content) if (b.type === 'text' && b.text) { text += b.text; on.text(b.text); }
      } else if (ev.type === 'tool_call') {
        on.activity(activityOf(ev, r.dir));
      } else if (ev.type === 'usage' && ev.usage) {
        usage = ev.usage;
      }
    }
  } finally {
    endThinking();
    if (l.stopped) Promise.resolve().then(() => it.return && it.return()).catch(() => {});
  }
  const result = await orStop(l, run.wait());
  if (result.status === 'cancelled') throw bad('The agent run was cancelled.', 500);
  if (result.status === 'error') throw bad((result.error && result.error.message) || 'The agent run failed.', 500);
  return {
    text: result.result || text,
    usage: result.usage || usage,
    durationMs: result.durationMs || Date.now() - started,
    model: (result.model && result.model.id) || e.model,
  };
}

/** Writes one console turn into the same usage log the Usage page reads. */
function logUsage(r, { model, durationMs, usage }, preview) {
  try {
    fs.mkdirSync(path.dirname(store.userPath('ai-usage.json')), { recursive: true });
    ai.recordUsage({ at: now(), conversationId: `console-${r.id}`, model, durationMs, usage: usage || null, preview: String(preview || '').slice(0, 80) });
  } catch { /* the usage log is a nice-to-have; the change itself must not fail because of it */ }
}

// ---------- requests: records kept per user ----------
const listFile = () => store.userPath('console', 'requests.json');
function readAll() { try { return JSON.parse(fs.readFileSync(listFile(), 'utf8')); } catch { return []; } }
function writeAll(list) {
  fs.mkdirSync(path.dirname(listFile()), { recursive: true });
  fs.writeFileSync(listFile(), JSON.stringify(list.slice(0, 200), null, 2));
}
function saveReq(r) {
  const list = readAll();
  const i = list.findIndex((x) => x.id === r.id);
  r.updatedAt = now();
  if (i >= 0) list[i] = r; else list.unshift(r);
  writeAll(list);
  return r;
}
function removeReq(id) { writeAll(readAll().filter((x) => x.id !== id)); }
function getReq(id) {
  const r = readAll().find((x) => x.id === id);
  if (!r) throw bad('That request was not found.', 404);
  return r;
}
function newRecord(id, title, ws) {
  const t = now();
  return { id, title, status: 'working', branch: ws.branch, dir: ws.dir, base: ws.base, sha: null, files: [], checks: null, messages: [], error: null, createdAt: t, updatedAt: t, publishedAt: null, revertOf: null };
}

/** A request that was working when Stratos stopped is shown as interrupted. One the admin stopped is saved as 'stopped'. */
const shownStatus = (r) => (r.status === 'working' && !busy.has(r.id) ? 'interrupted' : r.status);
const requestTokens = (r) => (r.messages || []).reduce((n, m) => n + tokensOf(m.usage), 0);

/** The request in the list: no messages, so the list stays small however long the chats are. */
function brief(r) {
  return {
    id: r.id, title: r.title, status: shownStatus(r), branch: r.branch, files: (r.files || []).length,
    createdAt: r.createdAt, updatedAt: r.updatedAt, publishedAt: r.publishedAt, revertOf: r.revertOf || null, tokens: requestTokens(r),
  };
}

/** The request as the chat shows it. */
function summary(r) {
  return {
    id: r.id, title: r.title, status: shownStatus(r), branch: r.branch, sha: r.sha, files: r.files || [],
    createdAt: r.createdAt, updatedAt: r.updatedAt, publishedAt: r.publishedAt, revertOf: r.revertOf || null, error: r.error,
    messages: (r.messages || []).slice(-80), tokens: requestTokens(r), busy: busy.has(r.id),
    checks: r.checks ? { tree: r.checks.tree, at: r.checks.at, results: r.checks.results } : null,
  };
}

/** Tokens in this month's usage log: everything, and the Admin Console's share. */
function monthUsage() {
  const d = new Date();
  const same = (at) => { const x = new Date(at); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth(); };
  const out = { tokens: 0, consoleTokens: 0, turns: 0, consoleTurns: 0 };
  for (const e of ai.readUsage()) {
    if (!e || !same(e.at)) continue;
    const t = tokensOf(e.usage);
    const mine = String(e.conversationId || '').startsWith('console-');
    out.tokens += t;
    out.turns += 1;
    if (mine) { out.consoleTokens += t; out.consoleTurns += 1; }
  }
  return out;
}

/** Admin Console is only offered on the computer where Stratos runs. */
function assertLocal() {
  if (auth.config.hosted) throw bad('The Admin Console runs only on the computer where Stratos is installed. A hosted server does not offer it.', 403);
}

/** Who may use the console (see auth.canUseAdminConsole). Every console route calls this, not just the menu. */
function assertAdmin() {
  assertLocal();
  if (!auth.canUseAdminConsole(ctx.user())) throw bad('The Admin Console is for people marked Admin in the Stratos users sheet. Ask an admin to change your profile, then sign in again.', 403);
}

async function status() {
  const hosted = auth.config.hosted;
  let repo = null;
  const warnings = [];
  try {
    repo = { branch: await gitOut(['rev-parse', '--abbrev-ref', 'HEAD']), remote: await gitOut(['remote', 'get-url', 'origin']).catch(() => null) };
    if (!repo.remote) warnings.push('This project has no GitHub remote (origin), so changes can be kept but not published.');
  } catch { warnings.push('Git is not available for this project. Install Git, then reopen Stratos.'); }
  if (!ai.loadSdk()) warnings.push('The Cursor SDK is not installed. In the Stratos folder run: npm install');
  return {
    available: !hosted, hosted, repo, warnings,
    model: store.getSettings().aiModel || ai.DEFAULT_MODEL,
    usage: monthUsage(),
    requests: readAll().map(brief),
  };
}

async function detail(id) {
  const r = getReq(id);
  const out = summary(r);
  const finished = FINISHED.includes(r.status);
  if (!finished && !busy.has(id) && r.dir && fs.existsSync(r.dir)) {
    const c = await changesOf(r);
    out.files = c.files;
    out.stat = c.stat;
    out.patch = c.patch;
    out.truncated = c.truncated;
    out.coverReason = checksCover(r, c.tree);
    out.canPublish = !out.coverReason && c.files.length > 0 && !!r.base;
    out.serverChanged = c.files.some((f) => /^(server|scripts)\//.test(f));
  }
  return out;
}

/**
 * Starts a request from a plain-words message. `onEvent` receives { type: 'request' | 'activity' | 'text' | 'usage' }
 * while the agent works. The request is held from the first step, so a Stop sent while the branch is being prepared
 * still reaches it.
 */
async function createRequest({ message, title, mode, model }, onEvent, { repo = REPO } = {}) {
  assertLocal();
  const text = String(message || '').trim();
  if (text.length < 3) throw bad('Describe the change in a sentence or two.');
  const label = String(title || text).replace(/\s+/g, ' ').slice(0, 80);
  const id = newId();
  const l = begin(id, true);
  try {
    const stage = (sid, text, status) => { try { onEvent({ type: 'activity', id: sid, kind: 'tool', label: text, status, at: now() }); } catch { /* a closed page must not stop the work */ } };
    const ws = await openWorkspace(repo, id, label, stage);
    const r = newRecord(id, label, ws);
    r.messages.push({ role: 'user', text, at: now() });
    saveReq(r);
    onEvent({ type: 'request', id });
    await turn(r, text, l, onEvent, { mode, model });
    return r;
  } finally {
    end(l);
  }
}

async function sendMessage(id, message, onEvent, { mode, model } = {}) {
  assertLocal();
  const text = String(message || '').trim();
  const first = getReq(id);
  if (FINISHED.includes(first.status)) throw bad('This request is finished. Start a new request for another change.');
  if (text.length < 2) throw bad('Write what should change.');
  const l = begin(id, true);
  try {
    const r = getReq(id);
    r.messages.push({ role: 'user', text, at: now() });
    return await turn(r, text, l, onEvent, { mode, model });
  } finally {
    end(l);
  }
}

/**
 * One round with the agent, while the request is held by `l`. Every timeline row is streamed and a compact copy is
 * kept on the reply, with the tokens it used, so the chat looks the same after a reload. Afterwards the changed files
 * are refreshed for review.
 */
async function turn(r, text, l, onEvent, opts = {}) {
  const emit = (ev) => { if (onEvent) { try { onEvent(ev); } catch { /* a closed page must not end the turn */ } } };
  r.status = 'working';
  r.error = null;
  saveReq(r);
  const started = Date.now();
  const trail = [];
  const track = (a) => {
    const at = now();
    const i = trail.findIndex((x) => x.id === a.id);
    const row = i >= 0 ? { ...trail[i], ...a, at: trail[i].at } : { ...a, at };
    if (a.status !== 'running') row.endedAt = at;
    if (i >= 0) trail[i] = row; else if (trail.length < MAX_TRAIL) trail.push(row);
    emit({ type: 'activity', ...row });
  };
  const settle = () => trail.map((x) => (x.status === 'running' ? { ...x, status: l.stopped ? 'stopped' : 'error' } : x));
  try {
    const out = await askAgent(r, text, l, { text: (t) => emit({ type: 'text', text: t }), activity: track }, opts);
    const use = { model: out.model, durationMs: out.durationMs, usage: out.usage || null };
    logUsage(r, use, text);
    emit({ type: 'usage', ...use, at: now() });
    r.messages.push({ role: 'assistant', text: out.text || 'Done.', at: now(), ...use, activity: settle() });
    r.status = 'ready';
  } catch (e) {
    const durationMs = Date.now() - started;
    const used = l.run && l.run.usage ? l.run.usage : null;
    const model = (agents.get(r.id) || {}).model || store.getSettings().aiModel || ai.DEFAULT_MODEL;
    if (l.run) logUsage(r, { model, durationMs, usage: used }, text);
    if (l.stopped) {
      // The run may still be winding down inside the SDK, so the next message starts a fresh agent.
      closeAgent(r.id);
      r.status = 'stopped';
      r.messages.push({ role: 'assistant', text: 'Stopped.', stopped: true, at: now(), model, durationMs, usage: used, activity: settle() });
    } else {
      r.error = e.message;
      r.status = 'failed';
      r.messages.push({ role: 'assistant', text: `I could not finish that: ${e.message}`, at: now(), model, durationMs, usage: used, activity: settle() });
    }
  }
  try { r.files = (await changesOf(r)).files; } catch { /* folder missing: nothing to refresh */ }
  saveReq(r);
  return r;
}

/**
 * Runs the checks on the current files. Streams one event per check as it starts, its output while it runs, and its
 * result, then the request is saved with the results. `list` is for the self-test; routes always use CHECKS.
 */
async function checks(id, onEvent, { list = CHECKS } = {}) {
  assertLocal();
  if (FINISHED.includes(getReq(id).status)) throw bad('This request is finished.');
  const l = begin(id, true);
  try {
    const r = getReq(id);
    const c = await changesOf(r);
    const results = [];
    for (const item of list) {
      if (l.stopped) break;
      const t0 = Date.now();
      onEvent({ type: 'check', id: item.id, label: item.label, cmd: item.cmd, status: 'running', at: now() });
      const res = await runCmd(item.cmd, r.dir, { l, onOutput: (o) => onEvent({ type: 'check', id: item.id, label: item.label, status: 'running', output: o.slice(-3000) }) });
      const status = res.stopped || l.stopped ? 'stopped' : res.ok ? 'passed' : 'failed';
      const row = { id: item.id, label: item.label, cmd: item.cmd, status, output: res.output.slice(-3000), durationMs: Date.now() - t0 };
      results.push(row);
      onEvent({ type: 'check', ...row });
      if (status !== 'passed') break;
    }
    r.checks = { tree: c.tree, at: now(), results };
    r.files = c.files;
    r.messages = r.messages || [];
    r.messages.push({ role: 'system', kind: 'checks', at: now(), results: results.map(({ id: cid, label, status, durationMs }) => ({ id: cid, label, status, durationMs })) });
    if (l.stopped) {
      r.status = 'stopped';
      r.messages.push({ role: 'assistant', text: 'Stopped.', stopped: true, at: now() });
    }
    saveReq(r);
    return r;
  } finally {
    end(l);
  }
}

/**
 * Stop: cancels the agent run (or kills the running check), lets go of the request and saves it as 'stopped' with the
 * note 'Stopped.'. Resolves once the request is free again, or after 15 seconds at the latest.
 */
async function stopRequest(id) {
  assertLocal();
  const l = live.get(id);
  if (!l) {
    const r = getReq(id);
    if (r.status === 'working') { r.status = 'stopped'; saveReq(r); }
    return r;
  }
  if (!l.stoppable) throw bad('This step cannot be stopped halfway. It finishes in a moment.', 409);
  // Everything up to fire() happens at once, so a stop sent while the branch is still being prepared is not missed.
  if (!l.stopped) {
    l.stopped = true;
    l.fire();
    if (l.run) cancelRun(l.run);
    if (l.child) killTree(l.child);
  }
  await within(l.done, 15000);
  return getReq(id);
}

/**
 * Delete: stops the request when it is running, removes its folder and branch unless it was published (a published
 * change is never reverted by this), and takes it off the list.
 */
async function deleteRequest(id, { repo = REPO } = {}) {
  assertLocal();
  getReq(id);
  if (live.has(id)) await stopRequest(id);
  await locked(id, async () => {
    const r = getReq(id);
    if (r.status === 'published') closeAgent(id);
    else await cleanupWorkspace(r, repo);
    removeReq(id);
  });
  return { deleted: true, id };
}

/** Clear finished: deletes every published, discarded and kept request that is not busy. */
async function clearFinished({ repo = REPO } = {}) {
  assertLocal();
  let removed = 0;
  for (const r of readAll()) {
    if (!CLEARABLE.includes(r.status) || busy.has(r.id)) continue;
    await deleteRequest(r.id, { repo });
    removed += 1;
  }
  return { removed };
}

async function keepRequest(id, message) {
  assertLocal();
  if (FINISHED.includes(getReq(id).status)) throw bad('This request is finished.');
  return locked(id, async () => {
    const r = getReq(id);
    await keep(r, message || r.title);
    r.status = 'kept';
    saveReq(r);
    return r;
  });
}

async function publishRequest(id) {
  assertLocal();
  getReq(id);
  return locked(id, async () => {
    const r = getReq(id);
    await publish(r);
    closeAgent(id);
    saveReq(r);
    return r;
  });
}

async function discardRequest(id) {
  assertLocal();
  if (getReq(id).status === 'published') throw bad('A published change cannot be discarded. Use Revert to undo it.');
  return locked(id, async () => {
    const r = getReq(id);
    await discard(r);
    saveReq(r);
    return r;
  });
}

async function revertRequest(id) {
  assertLocal();
  const parent = getReq(id);
  if (parent.status !== 'published' || !parent.sha) throw bad('Only a published change can be reverted.');
  const r = await revertOf(parent);
  saveReq(r);
  return r;
}

// Agents that have been idle for a while are closed, so nothing is kept running for nobody.
setInterval(() => {
  for (const [id, e] of [...agents]) if (Date.now() - e.last > IDLE_MS && !busy.has(id)) closeAgent(id);
}, 5 * 60 * 1000).unref();

module.exports = {
  busyCount: () => busy.size,
  // requests
  status, detail, createRequest, sendMessage, checks, keepRequest, publishRequest, discardRequest, revertRequest, stopRequest, deleteRequest, clearFinished,
  assertLocal, assertAdmin,
  // git-level steps (also used by the self-test with a throw-away repository)
  CHECKS, branchFor, openWorkspace, changesOf, checksCover, keep, publish, discard, revertOf, activityOf, SYSTEM,
  // for the self-test only: lets it put a stand-in agent in place of the Cursor SDK and seed request records
  _test: { agents, saveReq, readAll, busy, live },
};
