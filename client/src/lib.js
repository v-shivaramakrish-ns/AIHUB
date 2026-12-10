import { useEffect, useState } from 'react';

const OFFLINE = 'Can\'t reach the Stratos server. Check that it is running and try again.';

/**
 * Where the Stratos server is. Empty means the same address as this page (Stratos opened from its own server).
 * A web page hosted elsewhere, for example on Vercel, is built with VITE_HELPER_URL=http://127.0.0.1:4317 and talks to the
 * Stratos running on the visitor's own computer. That Stratos must list this site in STRATOS_ALLOWED_ORIGINS.
 */
export const API_BASE = String(import.meta.env.VITE_HELPER_URL || '').replace(/\/+$/, '');
const TOKEN_KEY = 'hub.token';
const getToken = () => { try { return API_BASE ? localStorage.getItem(TOKEN_KEY) || '' : ''; } catch { return ''; } };
const setToken = (t) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ } };
const apiUrl = (u) => (API_BASE && u.startsWith('/api/') ? API_BASE + u : u);
const authHeaders = () => (getToken() ? { Authorization: `Bearer ${getToken()}` } : {});

/** Tells "Stratos is not running on this computer" from "it is running but does not allow this website". */
export async function probeHelper() {
  if (!API_BASE) return { running: true, allowed: true };
  try {
    await fetch(`${API_BASE}/api/auth/session`, { headers: authHeaders() });
    return { running: true, allowed: true };
  } catch { /* either not running, or the browser refused the answer */ }
  try {
    await fetch(`${API_BASE}/healthz`, { mode: 'no-cors' });
    return { running: true, allowed: false };
  } catch {
    return { running: false, allowed: false };
  }
}

/** Opens a server page (such as the printable report) in a new tab. A hosted page has to fetch it with its sign-in first. */
export async function openApiPage(path) {
  if (!API_BASE) return window.open(path, '_blank');
  const w = window.open('about:blank', '_blank');
  if (!w) return null;
  try {
    const res = await send('GET', path);
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    w.location.href = URL.createObjectURL(new Blob([await res.text()], { type: 'text/html' }));
  } catch (e) { w.close(); throw e; }
  return w;
}

// Quick reads that take this long point to a slow connection (Salesforce or internet), not to heavy work.
const SLOW_MS = 8000;
const QUICK = /^\/api\/(?!runs\/[^/]+\/retrieve\.zip)(orgs|connections|insights|registry|clouds|runs|usage|health|ai\/status|notifications|errors)/;
const slow = new Set();
const emitSlow = () => window.dispatchEvent(new CustomEvent('hub:slow', { detail: { count: slow.size } }));

async function send(method, url, body, retry = method === 'GET') {
  const token = {};
  const timer = method === 'GET' && QUICK.test(url) && !/refresh=1/.test(url) ? setTimeout(() => { slow.add(token); emitSlow(); }, SLOW_MS) : null;
  try {
    return await fetch(apiUrl(url), {
      method,
      headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Network-level failure (server restarting or stopped): retry reads once after a short pause.
    if (retry) { await new Promise((r) => setTimeout(r, 1200)); return send(method, url, body, false); }
    throw new Error(OFFLINE);
  } finally {
    if (timer) clearTimeout(timer);
    if (slow.delete(token)) emitSlow();
  }
}

/** Sends unexpected browser errors to the server's error log (Reports > Logs). */
export function reportError(message, detail, level = 'error') {
  try {
    const payload = JSON.stringify({ message: String(message).slice(0, 500), detail: String(detail || '').slice(0, 2000), level, route: window.location.hash });
    if (API_BASE) fetch(`${API_BASE}/api/errors`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: payload }).catch(() => {});
    else navigator.sendBeacon?.('/api/errors', new Blob([payload], { type: 'application/json' }));
  } catch { /* logging must never throw */ }
}
if (typeof window !== 'undefined' && !window.__hubErrHooks) {
  window.__hubErrHooks = true;
  window.addEventListener('error', (e) => reportError(e.message || 'Script error', e.error && e.error.stack));
  window.addEventListener('unhandledrejection', (e) => reportError((e.reason && e.reason.message) || String(e.reason), e.reason && e.reason.stack));
}

// Long requests that run while the page waits (not server jobs). They are listed in the Running tray, so the person can
// open another page and still see that they are going.
const LONG = [
  [/^\/api\/validate/, 'Validating a deployment', '/readiness'], [/^\/api\/deploy/, 'Deploying', '/readiness'],
  [/^\/api\/compare\/orgs/, 'Comparing orgs', '/compare'], [/^\/api\/compare\/package/, 'Checking a package against an org', '/compare'],
  [/^\/api\/compare\/steps/, 'Checking post-deployment steps', '/compare'],
  [/^\/api\/tools\/health\/run/, 'Scanning org health', '/practices/health'], [/^\/api\/tools\/sizing\/analyze/, 'Estimating effort', '/practices/sizing'],
];
const pendingCalls = new Map();
let pendingSeq = 0;
export const getPending = () => [...pendingCalls.values()];
const trackStart = (method, url) => {
  if (method !== 'POST') return 0;
  const hit = LONG.find(([re]) => re.test(url));
  if (!hit) return 0;
  const id = ++pendingSeq;
  pendingCalls.set(id, { id, label: hit[1], link: hit[2], since: Date.now() });
  window.dispatchEvent(new Event('hub:pending'));
  return id;
};
const trackEnd = (id) => { if (id && pendingCalls.delete(id)) window.dispatchEvent(new Event('hub:pending')); };

async function call(method, url, body) {
  const tracked = trackStart(method, url);
  let res;
  try { res = await send(method, url, body); } catch (e) { trackEnd(tracked); throw e; }
  const data = await res.json().catch(() => ({}));
  trackEnd(tracked);
  if (!res.ok) {
    // The server forgot this sign-in (restart, expiry or sign-out in another tab): go back to the login screen.
    if (res.status === 401 && data.code === 'auth') { setToken(''); window.dispatchEvent(new Event('hub:signedout')); }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  // A sign-in from a hosted page returns its session as a token; signing out or an expired session forgets it.
  if (API_BASE && url.startsWith('/api/auth/')) { if (data.token) setToken(data.token); else if (data.signedIn === false && !data.done) setToken(''); }
  if (method !== 'GET' && !url.startsWith('/api/notifications')) window.dispatchEvent(new Event('hub:activity'));
  return data;
}

export const api = {
  get: (u) => call('GET', u),
  post: (u, b) => call('POST', u, b || {}),
  del: (u) => call('DELETE', u),
};

/** Downloads a server-generated file (Word / CSV) without leaving the page. */
export async function downloadUrl(url) {
  const res = await send('GET', url);
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    if (res.status === 401 && d.code === 'auth') window.dispatchEvent(new Event('hub:signedout'));
    throw new Error(d.error || `Download failed (${res.status})`);
  }
  const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'report';
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: blobUrl, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

/**
 * POSTs and reads an NDJSON stream, calling onEvent for each line. `signal` (an AbortController's signal) stops reading
 * and closes the connection, which the server takes as "stop"; the promise then rejects with an AbortError.
 */
export async function stream(url, body, onEvent, signal) {
  let res;
  if (signal) {
    try {
      res = await fetch(apiUrl(url), { method: 'POST', signal, headers: { ...authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw new Error(OFFLINE);
    }
  } else {
    res = await send('POST', url, body);
  }
  if (!res.ok || !res.body) {
    const d = await res.json().catch(() => ({}));
    if (res.status === 401 && d.code === 'auth') window.dispatchEvent(new Event('hub:signedout'));
    throw new Error(d.error || `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buf.trim()) onEvent(JSON.parse(buf));
}

export function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, size: file.size, content: String(r.result).split(',')[1] || '' });
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function useRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const f = () => setHash(window.location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  const path = hash.replace(/^#/, '').split('?')[0] || '/';
  return path.split('/').filter(Boolean);
}

export const navigate = (p) => { window.location.hash = p; };

/** Closes a popover on outside click or Escape. */
export function useDismiss(ref, open, close) {
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    const esc = (e) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', esc); };
  }, [ref, open, close]);
}

export function useStored(key, initial) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s == null ? initial : JSON.parse(s); } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* quota */ } }, [key, v]);
  return [v, setV];
}

export const fmtDate = (s) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const orgLabel = (o) => (o ? o.alias || o.username : '');
/** Labelled facts about an org for a report header: name, id, user and server. Empty ones are left out by <Facts>. */
export function orgFacts(org, prefix = '') {
  if (!org) return [];
  let server = '';
  try { server = new URL(org.instanceUrl).host; } catch { server = org.instanceUrl || ''; }
  return [
    { label: `${prefix}Org`, value: org.alias || org.username },
    { label: `${prefix}Org ID`, value: org.orgId, mono: true, copy: true, title: 'The 18-character Salesforce org id. Click to copy.' },
    { label: `${prefix}Username`, value: org.alias ? org.username : '', title: 'The user Stratos signed in as' },
    { label: `${prefix}Server`, value: server, mono: true, title: 'The address of the Salesforce server this org runs on' },
  ];
}
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export function download(filename, content, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(c.get(r))).join(','))].join('\n');
}

export const JOB_LABEL = { 'code-review': 'Code review', 'code-fix': 'Code fixes', impact: 'Impact analysis', 'org-profile': 'Know your org', 'org-deploy': 'Deploy to org', gate: 'Deployment gate', testcases: 'Test cases', uat: 'Feature validation' };
export const ACTIVITY_LABEL = { readiness: 'Readiness check', deploy: 'Deployment', 'compare-orgs': 'Org comparison', 'compare-package': 'Post-deployment check', 'pd-steps': 'Post-deployment steps', 'compare-files': 'File diff', pmd: 'Code review', sizing: 'Effort estimation', health: 'Org health scan', gate: 'Deployment gate', testcases: 'Test cases', uat: 'Feature validation', impact: 'Impact analysis', 'org-profile': 'Know your org', 'org-deploy': 'Deploy to org' };
export const ACTIVITY_ICON = { readiness: 'shield', deploy: 'rocket', 'compare-orgs': 'compare', 'compare-package': 'checkCircle', 'pd-steps': 'checkCircle', 'compare-files': 'file', document: 'file', catalog: 'file', fix: 'wrench', test: 'bell', pmd: 'code', sizing: 'ruler', health: 'activity', gate: 'checkCircle', testcases: 'file', uat: 'shield', impact: 'target', 'org-profile': 'globe', 'org-deploy': 'rocket' };
export const ACTIVITY_HUE = { readiness: 'blue', deploy: 'rose', 'compare-orgs': 'violet', 'compare-package': 'teal', 'pd-steps': 'teal', 'compare-files': 'amber', document: 'amber', catalog: 'violet', fix: 'green', test: 'rose', pmd: 'violet', sizing: 'amber', health: 'green', gate: 'teal', testcases: 'blue', uat: 'green', impact: 'rose', 'org-profile': 'teal', 'org-deploy': 'blue' };

/**
 * Follows a server-side job. The job lives on the server, so a refresh or restart picks up where it was.
 * Returns the newest job of `kind` (or the one started here), and helpers to start, cancel and retry it.
 */
export function useJob(kind, ms = 2000) {
  const [job, setJob] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const id = job && job.id;
  const live = job && (job.status === 'running' || job.status === 'waiting');
  useEffect(() => {
    let off = false;
    api.get(`/api/jobs?kind=${encodeURIComponent(kind)}`)
      .then((r) => { if (!off) setJob((Array.isArray(r) ? r : [])[0] || null); })
      .catch((e) => !off && setError(e.message))
      .finally(() => !off && setLoaded(true));
    return () => { off = true; };
  }, [kind]);
  useEffect(() => {
    if (!id || !live) return undefined;
    let off = false;
    let t;
    const tick = () => api.get(`/api/jobs/${id}`)
      .then((r) => { if (!off) setJob(r); })
      .catch(() => { /* keep polling through blips */ })
      .finally(() => { if (!off) t = setTimeout(tick, ms); });
    t = setTimeout(tick, ms);
    return () => { off = true; clearTimeout(t); };
  }, [id, live, ms]);
  const act = (p) => p.then((r) => { setError(''); if (r && r.id && r.steps) setJob(r); return r; }).catch((e) => { setError(e.message); throw e; });
  return {
    job, loaded, error, live: !!live,
    start: (url, body) => act(api.post(url, body)),
    cancel: () => id && act(api.post(`/api/jobs/${id}/cancel`)),
    retry: () => id && act(api.post(`/api/jobs/${id}/retry`)),
    clear: () => setJob(null),
    setError,
  };
}

/** Where a job's page is, so the tray and Activity can take the person back to it. */
export function jobLink(j) {
  const own = { impact: '/practices/impact', 'code-review': '/practices/pmd', 'org-profile': '/practices/org', gate: '/gate', testcases: '/quality/testcases', uat: '/quality/validate' }[j.kind];
  if (j.status === 'running' || j.status === 'waiting') return own || (j.runId ? `/history/${j.runId}` : '/activity');
  if (j.runId) return j.kind === 'code-review' ? `/practices/pmd` : `/history/${j.runId}`;
  return own || '/activity';
}

/**
 * Everything running in the background: server jobs (polled) plus long requests this tab is waiting on.
 * Refreshes quickly while something runs and slowly otherwise. `recent` holds the latest finished jobs.
 */
export function useRunning() {
  const [jobs, setJobs] = useState(null);
  const [pending, setPending] = useState(getPending());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const f = () => setPending(getPending());
    const g = () => setTick((n) => n + 1);
    window.addEventListener('hub:pending', f);
    window.addEventListener('hub:activity', g);
    return () => { window.removeEventListener('hub:pending', f); window.removeEventListener('hub:activity', g); };
  }, []);
  const live = !!jobs && jobs.some((j) => j.status === 'running' || j.status === 'waiting');
  useEffect(() => {
    let off = false;
    let t;
    const run = () => api.get('/api/jobs').then((r) => { if (!off) setJobs(Array.isArray(r) ? r : []); }).catch(() => { if (!off) setJobs((x) => x || []); })
      .finally(() => { if (!off) t = setTimeout(run, live ? 2500 : 12000); });
    run();
    return () => { off = true; clearTimeout(t); };
  }, [live, tick]);
  const list = jobs || [];
  return {
    loaded: jobs != null,
    running: list.filter((j) => j.status === 'running' || j.status === 'waiting'),
    recent: list.filter((j) => j.status !== 'running' && j.status !== 'waiting'),
    pending,
  };
}

/** One-line result for any run kind, used in lists. */
export function runHeadline(r) {
  const s = r.summary || {};
  if (r.kind === 'deploy') return `${s.deployed ?? 0} deployed · ${s.failed ?? 0} failed · ${s.score ?? 0}% ready after`;
  if (r.kind === 'compare-orgs') return `${s.score ?? 0}% match · ${s.onlySource ?? 0} only in source · ${s.onlyTarget ?? 0} only in target${s.different ? ` · ${s.different} different` : ''}${s.missingBoth ? ` · ${s.missingBoth} in neither` : ''}`;
  if (r.kind === 'pd-steps') return `${s.verified ?? 0}/${s.total ?? 0} steps verified${s.failed ? ` · ${s.failed} not found` : ''}${s.needsManual ? ` · ${s.needsManual} to verify by hand` : ''}`;
  if (r.kind === 'pmd') return `${s.total ?? 0} findings · gate ${s.gate || '-'}`;
  if (r.kind === 'sizing') return `${s.count ?? s.total ?? 0} stories · ${s.totalPoints ?? 0} pts`;
  if (r.kind === 'health') return `${s.score ?? 0}% healthy · ${s.fail ?? 0} need action`;
  if (r.kind === 'gate') return `${s.approved ? 'Approved' : 'Not approved'} · ${s.coverage ?? '-'}% coverage · ${s.components ?? 0} components`;
  if (r.kind === 'testcases') return `${s.total ?? 0} test cases${s.jiraKey ? ` · ${s.jiraKey}` : ''}`;
  if (r.kind === 'uat') return `${s.passed ?? 0}/${s.total ?? 0} passed · ${s.failed ?? 0} failed${s.blocked ? ` · ${s.blocked} blocked` : ''}`;
  if (r.kind === 'impact') return `${s.references ?? 0} references · ${s.referencedBy ?? 0} components · ${s.high ?? 0} high impact`;
  if (r.kind === 'org-profile') return `${s.score ?? 0}% headroom · ${s.risks ?? 0} caution(s)`;
  if (r.kind === 'org-deploy') return `${s.success ? 'Deployed' : 'Not deployed'} · ${s.components ?? 0} component(s)`;
  if (s.score != null) return `${s.score}%`;
  return s.total != null ? `${s.total} items` : '';
}

/**
 * Did this run go well? 'passed', 'failed' or 'warn' (finished, but something needs a look).
 * Used by the dashboard and the logs so both agree.
 */
export function runOutcome(r) {
  const s = r.summary || {};
  switch (r.kind) {
    case 'gate': return s.approved ? 'passed' : 'failed';
    case 'uat': return (s.failed || 0) > 0 ? 'failed' : (s.blocked || 0) > 0 ? 'warn' : 'passed';
    case 'readiness': return (s.notReady || 0) > 0 || (s.errors || 0) > 0 ? 'failed' : (s.review || 0) > 0 ? 'warn' : 'passed';
    case 'deploy': return (s.failed || 0) > 0 ? 'failed' : 'passed';
    case 'compare-orgs': return (s.onlySource || 0) + (s.onlyTarget || 0) + (s.different || 0) + (s.missingBoth || 0) > 0 ? 'warn' : 'passed';
    case 'compare-package': return (s.missing || 0) > 0 ? 'failed' : 'passed';
    case 'pd-steps': return (s.failed || 0) > 0 ? 'failed' : (s.needsManual || 0) > 0 ? 'warn' : 'passed';
    case 'pmd': return s.gate === 'failed' ? 'failed' : 'passed';
    case 'health': return (s.fail || 0) > 0 ? 'failed' : (s.warn || 0) > 0 ? 'warn' : 'passed';
    case 'impact': return (s.high || 0) > 0 ? 'warn' : 'passed';
    case 'org-profile': return (s.red || 0) > 0 ? 'failed' : (s.orange || 0) > 0 ? 'warn' : 'passed';
    case 'org-deploy': return s.success ? 'passed' : 'failed';
    default: return 'passed';
  }
}
export const OUTCOME = { passed: { label: 'Passed', tone: 'ok', icon: 'checkCircle' }, failed: { label: 'Failed', tone: 'bad', icon: 'xCircle' }, warn: { label: 'Warning', tone: 'warn', icon: 'alert' } };

export const initials = (name) => {
  const parts = String(name || '').replace(/[^\p{L}\s._-]/gu, ' ').split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return 'U';
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
};

export const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

export function timeAgo(s) {
  const sec = Math.max(0, (Date.now() - new Date(s).getTime()) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
  return `${Math.floor(sec / 86400)} d ago`;
}

export const slug = (s) => String(s || 'report').replace(/[^\w.-]+/g, '_').slice(0, 80);

export const fmtMin = (m) => (m == null ? '-' : m > 0 && m < 1 ? '<1 min' : m >= 90 ? `${(m / 60).toFixed(m >= 600 ? 0 : 1)} h` : `${Math.round(m)} min`);

/** Animates a number from 0 (or its previous value) to `target`. */
export function useCountUp(target, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const to = Number(target) || 0;
    if (document.documentElement.dataset.motion === 'reduce') { setV(to); return undefined; }
    let raf;
    const from = 0;
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - (1 - k) ** 3;
      setV(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
