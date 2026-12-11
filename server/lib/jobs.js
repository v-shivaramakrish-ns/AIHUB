'use strict';
// Long-running work (deployment gate, test case writing, feature validation) runs as a job saved in the person's own
// workspace, data/users/<id>/jobs/<job>.json. Every step and its progress is written to disk as it happens, so a page
// refresh just shows the job again and a server restart continues from the step that was running.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const ctx = require('./context');

const defs = {};
const running = new Map();
/** The latest sign-in seen for each person, so a resumed job can use their Cursor key when it is still valid. */
const lastSession = new Map();

/**
 * Registers a job kind. `steps` is [{ id, label, run(job, step, h) }]. A step returns { status, detail, data } where
 * status is passed, failed, skipped or warn. `finish(job)` returns { status, summary } once every step ran.
 * `needsUser` marks kinds that call Cursor and therefore wait for the person to be signed in before resuming.
 */
function register(kind, def) { defs[kind] = def; }

const dir = () => store.userPath('jobs');
const fileOf = (id) => {
  if (!/^[\w-]+$/.test(id)) throw Object.assign(new Error('Invalid job id'), { status: 400 });
  return path.join(dir(), `${id}.json`);
};
const save = (job) => { job.updatedAt = new Date().toISOString(); fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(fileOf(job.id), JSON.stringify(job, null, 1)); return job; };
function read(id) {
  const f = fileOf(id);
  if (!fs.existsSync(f)) throw Object.assign(new Error('Job not found'), { status: 404 });
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}
/** Extra files of a job (an uploaded zip, for example) live next to it. */
const attachment = (id, name) => path.join(dir(), `${id}.${name}`);

const summaryOf = (j) => ({ id: j.id, kind: j.kind, title: j.title, status: j.status, createdAt: j.createdAt, updatedAt: j.updatedAt, runId: j.runId || null, outcome: j.outcome || null, waiting: j.waiting || null,
  steps: (Array.isArray(j.steps) ? j.steps : []).map((s) => ({ id: s.id, label: s.label, status: s.status, progress: s.progress ?? null, detail: s.detail || '' })) });

function list(kind) {
  if (!fs.existsSync(dir())) return [];
  return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')); } catch { return null; } })
    .filter((j) => j && j.id && (!kind || j.kind === kind)).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).map(summaryOf);
}

/** `files` ({ name: Buffer }) are written next to the job before it starts, so the first step can read them. */
function create(kind, { title, input, files = {} }) {
  const def = defs[kind];
  if (!def) throw new Error(`Unknown job kind ${kind}`);
  const now = new Date().toISOString();
  const job = {
    id: `${now.replace(/[-:T]/g, '').slice(0, 14)}-${kind}-${Math.random().toString(36).slice(2, 6)}`,
    kind, title, status: 'running', createdAt: now, input, state: {},
    steps: def.steps.map((s) => ({ id: s.id, label: s.label, status: 'pending', detail: '', progress: null, log: [] })),
  };
  fs.mkdirSync(dir(), { recursive: true });
  for (const [n, buf] of Object.entries(files)) if (buf) fs.writeFileSync(attachment(job.id, n), buf);
  save(job);
  store.log('job-started', { jobId: job.id, kind, title });
  kick(job.id);
  return job;
}

/** Starts (or resumes) a job in the background unless it is already running in this process. */
function kick(id) {
  const user = ctx.user();
  if (!user) return;
  if (!user.resumed) lastSession.set(user.id, user);
  const key = `${user.id}:${id}`;
  if (running.has(key)) return;
  const session = lastSession.get(user.id) || user;
  const p = ctx.run(session, () => loop(id)).catch((e) => console.error(`Job ${id}: ${e.message}`)).finally(() => running.delete(key));
  running.set(key, p);
}

async function loop(id) {
  let job = read(id);
  const def = defs[job.kind];
  if (!def || job.status !== 'running') return;
  if (def.needsUser && ctx.user().resumed) { job.waiting = 'Waiting for you to open Stratos so it can use your Cursor sign-in.'; save(job); return; }
  if (job.waiting) { job.waiting = null; save(job); }
  for (let i = 0; i < def.steps.length; i++) {
    job = read(id);
    if (job.status !== 'running') return;
    const step = job.steps[i];
    if (['passed', 'failed', 'skipped', 'warn'].includes(step.status)) continue;
    step.status = 'running';
    step.startedAt = step.startedAt || new Date().toISOString();
    save(job);
    const cancelled = () => { try { return read(id).status === 'cancelled'; } catch { return true; } };
    // A cancel written by another request must not be overwritten by a progress update.
    const persist = () => { if (!cancelled()) save(job); };
    const h = {
      /** Saves progress (0-100) and a short status line for the step. */
      progress(pct, detail) { step.progress = pct == null ? null : Math.max(0, Math.min(100, Math.round(pct))); if (detail != null) step.detail = String(detail).slice(0, 300); persist(); },
      log(text) { step.log = [...(step.log || []), { at: new Date().toISOString(), text: String(text).slice(0, 500) }].slice(-60); persist(); },
      /** Persists step state so a resumed step can pick up where it stopped (an async Salesforce id, finished batches...). */
      keep(patch) { Object.assign(job.state, patch); persist(); },
      cancelled,
    };
    let out;
    try {
      out = await def.steps[i].run(job, step, h);
    } catch (e) {
      out = { status: 'failed', detail: e.message };
      store.logError({ source: job.kind, message: `${step.label}: ${e.message}`, detail: e.stack && e.stack.split('\n').slice(0, 3).join('\n') });
    }
    const latest = read(id);
    if (latest.status === 'cancelled') return;
    job = latest;
    const s = job.steps[i];
    s.status = (out && out.status) || 'passed';
    s.detail = (out && out.detail) || s.detail;
    if (out && out.data) s.data = out.data;
    s.progress = 100;
    s.endedAt = new Date().toISOString();
    save(job);
    if (s.status === 'failed' && def.steps[i].stopOnFail) {
      for (const rest of job.steps.slice(i + 1)) if (rest.status === 'pending') { rest.status = 'skipped'; rest.detail = `Not run because "${s.label}" failed.`; }
      save(job);
      break;
    }
  }
  job = read(id);
  if (job.status !== 'running') return;
  try {
    const done = (await def.finish(job)) || {};
    job.status = 'done';
    job.outcome = done.outcome || null;
    job.runId = done.runId || null;
  } catch (e) {
    job.status = 'failed';
    job.outcome = { label: 'Could not finish', text: e.message };
    try { store.notify({ kind: job.kind === 'code-review' ? 'pmd' : job.kind, title: `${job.title || job.kind} did not finish`, text: String(e.message).slice(0, 200), tone: 'bad', link: '/activity' }); } catch { /* a notice must never hide the failure */ }
  }
  save(job);
  store.log('job-finished', { jobId: job.id, kind: job.kind, outcome: job.outcome && job.outcome.label, runId: job.runId });
}

function get(id) {
  const job = read(id);
  if (job.status === 'running') kick(id);
  return { ...job, steps: (Array.isArray(job.steps) ? job.steps : []).map((s) => ({ ...s, log: (s.log || []).slice(-20) })) };
}
function resumeAll() {
  for (const j of list()) if (j.status === 'running') kick(j.id);
}
function cancel(id) {
  const job = read(id);
  if (job.status === 'running') {
    job.status = 'cancelled';
    for (const s of job.steps) if (s.status === 'running' || s.status === 'pending') { s.status = 'skipped'; s.detail = 'Cancelled'; }
    save(job);
    store.log('job-cancelled', { jobId: id, kind: job.kind });
  }
  return get(id);
}
/** Starts the same job again from the first step, with the same input and uploaded files. */
function retry(id) {
  const old = read(id);
  const files = {};
  for (const n of fs.readdirSync(dir())) if (n.startsWith(`${id}.`) && !n.endsWith('.json')) files[n.slice(id.length + 1)] = fs.readFileSync(path.join(dir(), n));
  return create(old.kind, { title: old.title, input: old.input, files });
}

function remove(id) {
  const f = fileOf(id);
  for (const n of fs.existsSync(dir()) ? fs.readdirSync(dir()) : []) if (n.startsWith(`${id}.`)) fs.rmSync(path.join(dir(), n), { force: true });
  fs.rmSync(f, { force: true });
  return { deleted: true };
}

/** After a restart: continue every unfinished job of every person. Jobs that call Cursor wait until that person is back. */
function resumeAtStartup() {
  const users = store.USERS;
  if (!fs.existsSync(users)) return 0;
  let n = 0;
  for (const uid of fs.readdirSync(users)) {
    const jd = path.join(users, uid, 'jobs');
    if (!fs.existsSync(jd)) continue;
    for (const f of fs.readdirSync(jd).filter((x) => x.endsWith('.json'))) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(jd, f), 'utf8'));
        if (j.status !== 'running') continue;
        ctx.run({ id: uid, name: '', email: null, resumed: true }, () => kick(j.id));
        n += 1;
      } catch { /* unreadable job file */ }
    }
  }
  return n;
}

const runningCount = () => running.size;

module.exports = { runningCount, register, create, get, list, cancel, retry, remove, kick, resumeAll, resumeAtStartup, attachment, defs };
