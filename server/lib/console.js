'use strict';
// Admin Console. The admin asks for a change in plain words, and a Cursor agent makes it on its own git branch in its
// own worktree of this project. The console then runs the checks (npm run check and the client build), shows the diff,
// and the admin decides: keep the branch on this computer, or publish it to main on GitHub, which deploys the web page
// to Vercel. Publishing needs a passing check run on exactly the same files, and it refuses when main has moved on.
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
const LINK_DIRS = ['node_modules', path.join('client', 'node_modules')];
const CHECKS = [
  { id: 'check', label: 'Self-test (npm run check)', cmd: 'npm run check' },
  { id: 'build', label: 'Client build', cmd: 'npm --prefix client run build' },
];
const SYSTEM = [
  'You are the Stratos admin assistant. You change the Stratos project in the folder you are given: a Node.js server in server/,',
  'a React client in client/, and scripts in scripts/.',
  'Make exactly the change the admin asks for, with small edits that match the existing style, and keep the app working.',
  'Do not touch secrets, the URLs in server/flows.json, data/, node_modules, or anything outside this folder.',
  'Do not run git commit, git push, git reset, git checkout or git merge: the console commits after the admin reviews the diff.',
  'Do not start the server. When you finish, reply with a short plain summary of what you changed and anything the admin should check.',
].join(' ');

const agents = new Map(); // request id -> { agent, last, turns, primed }
const busy = new Set(); // request ids with an agent turn or a check run in progress

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(8).toString('hex');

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

/** Runs one of the fixed check commands in the request's folder. Returns the last part of its output. */
function runCmd(cmd, cwd) {
  return new Promise((resolve) => {
    let out = '';
    const add = (d) => { out = (out + d).slice(-6000); };
    const child = spawn(cmd, { cwd, shell: true, windowsHide: true, env: process.env });
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, output: String(e.message) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, output: out }); });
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
async function openWorkspace(repo, id, title) {
  await git(['fetch', 'origin', 'main'], repo);
  const base = await gitOut(['rev-parse', 'origin/main'], repo);
  const dir = path.join(workRoot(), id);
  const branch = branchFor(title, id);
  fs.mkdirSync(workRoot(), { recursive: true });
  await git(['worktree', 'add', '-b', branch, dir, base], repo);
  linkDeps(repo, dir);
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
 * Publish: push the request's commit to main on GitHub. Vercel deploys the web page from main. Refuses when there are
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
function closeAgent(id) {
  const e = agents.get(id);
  agents.delete(id);
  if (!e) return;
  try { Promise.resolve(e.agent[Symbol.asyncDispose]()).catch(() => {}); } catch { /* already closed */ }
}

/** Sends one message to the request's agent and streams its text. The agent lives in the request's folder. */
async function askAgent(r, message, onText) {
  const s = ai.loadSdk();
  if (!s) throw bad('The Cursor SDK is not installed. In the Stratos folder run: npm install', 500);
  const user = ctx.user();
  let e = agents.get(r.id);
  if (!e) {
    const earlier = (r.messages || []).slice(-8).map((m) => `${m.role === 'user' ? 'Admin' : 'Assistant'}: ${m.text}`).join('\n').slice(-4000);
    const agent = await s.Agent.create({
      ...ai.keyOpt(user),
      model: { id: store.getSettings().aiModel || ai.DEFAULT_MODEL },
      name: 'Stratos admin console',
      local: { cwd: r.dir, settingSources: [] },
    });
    e = { agent, last: Date.now(), turns: 0, primed: earlier };
    agents.set(r.id, e);
  }
  e.last = Date.now();
  const parts = [];
  if (e.turns === 0) parts.push(SYSTEM);
  if (e.turns === 0 && e.primed) parts.push(`Earlier in this request:\n${e.primed}`);
  parts.push(`Admin: ${message}`);
  e.turns += 1;
  let text = '';
  const run = await e.agent.send(parts.join('\n\n'));
  for await (const ev of run.stream()) {
    if (ev.type !== 'assistant') continue;
    for (const b of ev.message.content) if (b.type === 'text' && b.text) { text += b.text; onText(b.text); }
  }
  const result = await run.wait();
  if (result.status === 'error') throw bad((result.error && result.error.message) || 'The agent run failed.', 500);
  return result.result || text;
}

// ---------- requests: records kept per user ----------
const listFile = () => store.userPath('console', 'requests.json');
function readAll() { try { return JSON.parse(fs.readFileSync(listFile(), 'utf8')); } catch { return []; } }
function saveReq(r) {
  const list = readAll();
  const i = list.findIndex((x) => x.id === r.id);
  r.updatedAt = now();
  if (i >= 0) list[i] = r; else list.unshift(r);
  fs.mkdirSync(path.dirname(listFile()), { recursive: true });
  fs.writeFileSync(listFile(), JSON.stringify(list.slice(0, 200), null, 2));
  return r;
}
function getReq(id) {
  const r = readAll().find((x) => x.id === id);
  if (!r) throw bad('That request was not found.', 404);
  return r;
}
function newRecord(id, title, ws) {
  const t = now();
  return { id, title, status: 'working', branch: ws.branch, dir: ws.dir, base: ws.base, sha: null, files: [], checks: null, messages: [], error: null, createdAt: t, updatedAt: t, publishedAt: null, revertOf: null };
}

/** The request as the page shows it. A request that was working when Stratos stopped is shown as interrupted. */
function summary(r) {
  let status = r.status;
  if (status === 'working' && !busy.has(r.id)) status = 'interrupted';
  return {
    id: r.id, title: r.title, status, branch: r.branch, sha: r.sha, files: r.files || [],
    createdAt: r.createdAt, updatedAt: r.updatedAt, publishedAt: r.publishedAt, revertOf: r.revertOf || null, error: r.error,
    messages: (r.messages || []).slice(-80),
    checks: r.checks ? { tree: r.checks.tree, at: r.checks.at, results: r.checks.results } : null,
  };
}

/** Admin Console is only offered on the computer where Stratos runs. */
function assertLocal() {
  if (auth.config.hosted) throw bad('The Admin Console runs only on the computer where Stratos is installed. A hosted server does not offer it.', 403);
}

/** Only people the users sheet marks Admin may use the console. Every console route calls this, not just the menu. */
function assertAdmin() {
  assertLocal();
  if (!auth.isAdminProfile(ctx.user())) throw bad('The Admin Console is for people marked Admin in the Stratos users sheet. Ask an admin to change your profile, then sign in again.', 403);
}

/** Runs `fn` while holding the request, so two actions on one request never overlap. */
async function locked(id, fn) {
  if (busy.has(id)) throw bad('This request is busy. Wait for it to finish, then try again.', 409);
  busy.add(id);
  try { return await fn(); } finally { busy.delete(id); }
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
  return { available: !hosted, hosted, repo, warnings, requests: readAll().map(summary) };
}

async function detail(id) {
  const r = getReq(id);
  const out = summary(r);
  const finished = r.status === 'published' || r.status === 'discarded';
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

/** Starts a request from a plain-words message. `onEvent` receives { type: 'request' | 'text' } while the agent works. */
async function createRequest({ message, title }, onEvent) {
  assertLocal();
  const text = String(message || '').trim();
  if (text.length < 3) throw bad('Describe the change in a sentence or two.');
  const label = String(title || text).replace(/\s+/g, ' ').slice(0, 80);
  const id = newId();
  const ws = await openWorkspace(REPO, id, label);
  const r = newRecord(id, label, ws);
  r.messages.push({ role: 'user', text, at: now() });
  saveReq(r);
  onEvent({ type: 'request', id });
  await turn(r, text, onEvent);
  return r;
}

async function sendMessage(id, message, onEvent) {
  assertLocal();
  const r = getReq(id);
  if (r.status === 'published' || r.status === 'discarded') throw bad('This request is finished. Start a new request for another change.');
  const text = String(message || '').trim();
  if (text.length < 2) throw bad('Write what should change.');
  return locked(id, async () => {
    r.messages.push({ role: 'user', text, at: now() });
    return turn(r, text, onEvent);
  });
}

/** One round with the agent. Afterwards the changed files are refreshed for review. */
async function turn(r, text, onEvent) {
  busy.add(r.id);
  r.status = 'working';
  r.error = null;
  saveReq(r);
  try {
    const reply = await askAgent(r, text, (t) => onEvent && onEvent({ type: 'text', text: t }));
    r.messages.push({ role: 'assistant', text: reply || 'Done.', at: now() });
    r.status = 'ready';
  } catch (e) {
    r.error = e.message;
    r.status = 'failed';
    r.messages.push({ role: 'assistant', text: `I could not finish that: ${e.message}`, at: now() });
  } finally {
    busy.delete(r.id);
  }
  try { r.files = (await changesOf(r)).files; } catch { /* folder missing: nothing to refresh */ }
  saveReq(r);
  return r;
}

/** Runs the checks on the current files. Streams one event per check, then the request is saved with the results. */
async function checks(id, onEvent) {
  assertLocal();
  const r = getReq(id);
  if (r.status === 'published' || r.status === 'discarded') throw bad('This request is finished.');
  return locked(id, async () => {
    const c = await changesOf(r);
    const results = [];
    for (const item of CHECKS) {
      onEvent({ type: 'check', id: item.id, label: item.label, status: 'running' });
      const res = await runCmd(item.cmd, r.dir);
      const row = { id: item.id, label: item.label, status: res.ok ? 'passed' : 'failed', output: res.output.slice(-3000) };
      results.push(row);
      onEvent({ type: 'check', ...row });
      if (!res.ok) break;
    }
    r.checks = { tree: c.tree, at: now(), results };
    r.files = c.files;
    saveReq(r);
    return r;
  });
}

async function keepRequest(id, message) {
  assertLocal();
  const r = getReq(id);
  if (r.status === 'published' || r.status === 'discarded') throw bad('This request is finished.');
  return locked(id, async () => {
    await keep(r, message || r.title);
    r.status = 'kept';
    saveReq(r);
    return r;
  });
}

async function publishRequest(id) {
  assertLocal();
  const r = getReq(id);
  return locked(id, async () => {
    await publish(r);
    closeAgent(id);
    saveReq(r);
    return r;
  });
}

async function discardRequest(id) {
  assertLocal();
  const r = getReq(id);
  if (r.status === 'published') throw bad('A published change cannot be discarded. Use Revert to undo it.');
  return locked(id, async () => {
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
  // requests
  status, detail, createRequest, sendMessage, checks, keepRequest, publishRequest, discardRequest, revertRequest, assertLocal, assertAdmin,
  // git-level steps (also used by the self-test with a throw-away repository)
  CHECKS, branchFor, openWorkspace, changesOf, checksCover, keep, publish, discard, revertOf, SYSTEM,
};
