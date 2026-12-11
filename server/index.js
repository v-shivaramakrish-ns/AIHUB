'use strict';
// Stratos server: zero runtime dependencies. Serves the built React UI from client/dist and a JSON API under /api.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const store = require('./lib/store');
const netca = require('./lib/netca').trustSystemCertificates(store.DATA);
const sf = require('./lib/sf');
const ctx = require('./lib/context');
const auth = require('./lib/auth');
const cursor = require('./lib/cursor');
const ai = require('./lib/ai');
const docx = require('./lib/docx');
const htmldoc = require('./lib/htmldoc');
const sharepoint = require('./lib/sharepoint');
const flows = require('./lib/flows');
const signins = require('./lib/signins');
const precheck = require('./lib/precheck');
const parsers = require('./lib/parsers');
const reports = require('./lib/reports');
const effort = require('./lib/effort');
const { connections, warm } = require('./lib/connections');
const { insights } = require('./lib/insights');
const { parseFile } = parsers;
const { registry, loadCatalog, listCatalogs, saveCatalog, setActiveCatalog, deleteCatalog } = require('./engine/catalog');
const { buildCatalog, TEMPLATE } = require('./engine/catalogBuilder');
const { validate } = require('./engine/validate');
const { applyFix } = require('./engine/fix');
const { deploy, planFor } = require('./engine/deploy');
const { compareOrgs, comparePackage, compareFiles, retrieveZip, COMMON_TYPES } = require('./engine/compare');
const pdsteps = require('./engine/pdsteps');
const { checkSteps } = pdsteps;
const { matchDocument } = require('./engine/docmatch');
const jobs = require('./lib/jobs');
const pkg = require('../package.json');

const { port: PORT, host: HOST, hosted: HOSTED } = auth.config;
const DIST = path.join(__dirname, '..', 'client', 'dist');
const STARTED_COMMIT = require('./lib/head').headCommit(path.join(__dirname, '..'));
const MAX_BODY = 120 * 1024 * 1024;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

/** Sent with every response. HSTS only when the request arrived over HTTPS (directly or through the hosting proxy). */
function securityHeaders(req) {
  const h = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };
  if (/https/i.test(String(req.headers['x-forwarded-proto'] || '')) || (req.socket && req.socket.encrypted)) h['Strict-Transport-Security'] = 'max-age=15552000';
  return h;
}

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Upload too large (max 120 MB)'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Object.assign(new Error('Invalid JSON body'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const routes = [];
/** Every route needs a signed-in user unless it is registered with `{ public: true }`. */
const route = (method, pattern, handler, opts = {}) => routes.push({ method, re: new RegExp(`^${pattern.replace(/\./g, '\\.').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler, public: !!opts.public });

/** Handlers return a FileResponse to send bytes instead of JSON, or STREAMED after writing to `res` themselves. */
class FileResponse { constructor(body, type, filename, inline = false) { Object.assign(this, { body, type, filename, inline }); } }
const STREAMED = Symbol('streamed');
const slug = (s) => String(s || 'report').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'report';

// ---------- tool plugins: server/tools/<id>/index.js ----------
const tools = {};
const toolCtx = { sf, store, parsers, ai, docx };
const TOOLS_DIR = path.join(__dirname, 'tools');
for (const id of fs.existsSync(TOOLS_DIR) ? fs.readdirSync(TOOLS_DIR) : []) {
  const file = path.join(TOOLS_DIR, id, 'index.js');
  if (!fs.existsSync(file)) continue;
  try {
    const tool = require(file);
    tool.register({ route }, toolCtx);
    tools[tool.id || id] = tool;
  } catch (e) {
    console.error(`Tool "${id}" failed to load: ${e.message}`);
  }
}
const reportFor = (kind) => Object.values(tools).find((t) => (t.kinds || []).includes(kind) && t.report)?.report || reports.builders[kind];
const csvFor = (kind) => Object.values(tools).find((t) => (t.kinds || []).includes(kind) && t.csv)?.csv || reports.csvOf;
const toolFor = (kind) => Object.values(tools).find((t) => (t.kinds || []).includes(kind));
const cardFor = (run) => reports.cardOf(run, toolFor(run.kind));
/** Report builders call `lib.create(...)`; this injects the summary card (donut + stats) into every report. */
const withCard = (lib, run) => ({ create: (o) => lib.create({ ...o, card: o.card || cardFor(run) }) });
// Every finished run with a Word report is copied to the SharePoint folder, when one is set on this computer.
store.onRunSaved((run) => sharepoint.mirrorRun(run, (r) => { const build = reportFor(r.kind); return build ? build(r, withCard(docx, r)).toBuffer() : null; }));

// ---------- sign-in with Cursor ----------
const publicInfo = () => ({ name: 'Stratos', version: pkg.version, hosted: HOSTED, accessConfigured: auth.config.accessConfigured, adminLogin: auth.config.adminLogin, adminPassword: !!process.env.STRATOS_ADMIN_PASSWORD, emailDomains: auth.emailDomains() });
/** Finishes a sign-in: starts the session cookie and, on a personal computer, adopts data saved before sign-in existed. */
async function openSession(req, res, session) {
  if (!HOSTED && !session.admin && !session.guest) store.adoptLegacyData(session.id);
  // The users sheet gives the profile: Developer for everyone, Admin only where the owner changed the row by hand.
  // recordLogin never throws and gives up after a few seconds, so a broken flow cannot block sign-in. A guest is
  // recorded too, but stays a guest in the app whatever the sheet answers.
  const person = auth.publicUser(session);
  const how = session.admin ? 'Admin' : session.guest ? 'Email' : 'Cursor';
  const loginType = how === 'Email' ? 'Email' : 'Cursor';
  const when = signins.stamp();
  const sent = await flows.recordLogin(person, 'Developer', { loginType, when });
  // When the login flow gave no answer, the OneDrive copy of the sheet on this computer is read for the person's profile.
  if (sent.source !== 'sheet' && person.email) {
    const local = signins.profileOf(person.email);
    if (local) { sent.profile = /^\s*admin/i.test(local.profile) ? 'Admin' : 'Developer'; sent.source = 'sheet'; }
  }
  const login = session.guest ? { profile: 'Email', source: 'email', configured: sent.configured } : sent;
  if (!session.guest) session.profile = login.profile;
  // An email sign-in stays a guest, but a row marked Admin in the sheet still opens the Admin Console.
  else session.sheetProfile = (sent.source === 'sheet' || sent.source === 'remembered') ? sent.profile : '';
  session.profileSource = login.source; // 'sheet', 'remembered', 'email' or 'default'
  session.loginFlow = login.configured; // whether the login flow is set up at all
  // The login flow writes the shared sheet (one writer, no edit access needed by anyone else). The OneDrive copy is only
  // a fallback for when the flow is not set up or did not answer, so a sign-in is never written twice.
  if (!sent.sent) signins.record({ name: session.name, email: session.email, loginType, when, profile: session.guest ? 'Developer' : session.profile });
  ctx.run(session, () => store.log('signed-in', { via: how.toLowerCase(), email: session.email || null, profile: session.profile, profileFrom: login.source, terms: session.terms || null }));
  // The "without Stratos" times behind Effort saved come from Cursor; asked once in the background after a Cursor sign-in.
  if (!session.guest && !session.admin) ctx.run(session, () => effort.ensureCalibrated());
  // A website on another address cannot keep this server's cookie, so it is given the session to send as a bearer token.
  if (auth.corsOrigin(req)) return { ...publicInfo(), signedIn: true, user: auth.publicUser(session), token: session.sid };
  res.setHeader('Set-Cookie', auth.cookieFor(req, session.sid));
  return { ...publicInfo(), signedIn: true, user: auth.publicUser(session) };
}
route('GET', '/api/auth/session', async ({ req }) => {
  const s = auth.fromRequest(req);
  return { ...publicInfo(), signedIn: !!s, user: s ? auth.publicUser(s) : null };
}, { public: true });
// One prerequisite at a time (cursor, sfcli), so the sign-in popup can run a failed step again on its own.
route('GET', '/api/auth/checks/:id', async ({ params }) => precheck.run(params.id, { tools }), { public: true });
// The one-click fix for a missing Cursor SDK. It only runs when the SDK is really missing (see precheck.installSdk).
route('POST', '/api/auth/fix/install-sdk', async () => precheck.installSdk(), { public: true });
// The version of the terms people acknowledge before signing in. Raise it when the terms change.
const TERMS_VERSION = '2026-12-email';
// How long a guest's org login may take before it is forgotten (the browser sign-in window).
const GUEST_LOGIN_MS = 20 * 60 * 1000;
route('POST', '/api/auth/email', async ({ req, res, body }) => {
  if (!body || body.acknowledged !== true) throw Object.assign(new Error('Read the terms and tick the box to continue.'), { status: 400 });
  const session = auth.guestLogin(body.email);
  session.terms = { version: TERMS_VERSION, mode: 'email', at: new Date().toISOString() };
  return openSession(req, res, session);
}, { public: true });
route('POST', '/api/auth/login', async ({ req, res, body }) => {
  const r = await auth.startLogin();
  if (r.done) { r.session.terms = { version: TERMS_VERSION, mode: 'cursor', acknowledged: !!(body && body.acknowledged), at: new Date().toISOString() }; return openSession(req, res, r.session); }
  return { ...publicInfo(), signedIn: false, loginId: r.id, url: r.url };
}, { public: true });
route('GET', '/api/auth/login/:id', async ({ req, res, params }) => {
  const p = auth.pollLogin(params.id);
  if (p.session) return openSession(req, res, p.session);
  return { ...publicInfo(), signedIn: false, done: p.done, error: p.error || null, url: p.url || null };
}, { public: true });
route('DELETE', '/api/auth/login/:id', async ({ params }) => { auth.cancelLogin(params.id); return { cancelled: true }; }, { public: true });
route('POST', '/api/auth/admin', async ({ req, res, body }) => openSession(req, res, auth.adminLogin(body.password, req.socket.remoteAddress)), { public: true });
route('POST', '/api/auth/logout', async ({ req, res }) => {
  await auth.logout(auth.fromRequest(req));
  res.setHeader('Set-Cookie', auth.clearCookie(req));
  return { ...publicInfo(), signedIn: false, user: null };
}, { public: true });

route('GET', '/api/health', async () => {
  const s = store.getSettings();
  const u = ctx.user();
  return { ok: true, name: 'Stratos', version: pkg.version, node: process.version, hosted: HOSTED, adminConsole: !HOSTED && auth.canUseAdminConsole(u), guest: !!u.guest, profile: auth.isAdminProfile(u) ? 'Admin' : u.profile || 'Developer', profileSource: u.profileSource || 'default', loginFlow: !!u.loginFlow, user: u.name, email: u.email, preferences: s.preferences, notifications: s.notifications, aiModel: s.aiModel || ai.DEFAULT_MODEL, tools: Object.keys(tools) };
});
// ---------- ideas and feedback (everyone's go to data/system/ideas.jsonl so the owner can read them) ----------
const IDEA_CATEGORIES = ['High Value', 'Good to Have', 'Nice to Have', 'Exploratory Idea'];
route('POST', '/api/feedback', async ({ body }) => {
  const text = String(body.text || '').trim().slice(0, 3000);
  if (text.length < 5) throw Object.assign(new Error('Tell us a little more. A sentence or two is fine.'), { status: 400 });
  if (!IDEA_CATEGORIES.includes(body.category)) throw Object.assign(new Error('Choose a category.'), { status: 400 });
  const u = ctx.user();
  const entry = { at: new Date().toISOString(), userId: u.id, name: u.name, email: u.email || null, category: body.category, text };
  fs.mkdirSync(path.join(store.DATA, 'system'), { recursive: true });
  fs.appendFileSync(path.join(store.DATA, 'system', 'ideas.jsonl'), `${JSON.stringify(entry)}\n`);
  store.log('idea-submitted', { category: entry.category, preview: text.slice(0, 80) });
  // Also a row in the sheet. With STRATOS_SUGGESTION_FLOW_URL the flow adds it (no SharePoint access needed for the
  // person); otherwise it goes to every connected Suggestions folder on this computer.
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const row = {
    Date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    Name: u.name, Email: u.email || '', Category: entry.category, Suggestion: text,
    Page: body.page ? String(body.page).slice(0, 80) : undefined,
  };
  if (flows.suggestionConfigured()) {
    const sent = await flows.recordSuggestion(row);
    return { saved: true, sheet: { folders: 1, saved: sent.sent ? 1 : 0, queued: sent.sent ? 0 : 1, error: sent.error || null, via: 'flow' } };
  }
  const sheet = sharepoint.mirrorSuggestion(row);
  return { saved: true, sheet };
});
route('GET', '/api/registry', async () => registry());
route('GET', '/api/clouds/:id/catalog', async ({ params, query }) => loadCatalog(params.id, query.get('catalog') || undefined));

// ---------- readiness documents (catalog versions per cloud) ----------
route('GET', '/api/clouds/:id/catalogs', async ({ params }) => listCatalogs(params.id));
route('POST', '/api/clouds/:id/catalogs', async ({ params, body }) => {
  if (!body.fileName || !body.content) throw Object.assign(new Error('Choose a readiness document to upload'), { status: 400 });
  const { catalog, stats } = buildCatalog({ cloudId: params.id, name: path.basename(String(body.fileName)), content: body.content, base: loadCatalog(params.id, 'built-in') });
  if (body.name && String(body.name).trim()) catalog.name = String(body.name).trim().slice(0, 80);
  const id = saveCatalog(params.id, catalog);
  const list = body.activate === false ? listCatalogs(params.id) : setActiveCatalog(params.id, id);
  store.log('catalog-uploaded', { cloud: params.id, id, name: catalog.name, items: stats.found, matched: stats.matched });
  store.notify({ kind: 'catalog', title: 'Readiness document added', text: `${catalog.name}: ${stats.found} prerequisites, ${stats.matched} with automated checks`, tone: 'ok', link: '/readiness' });
  return { id, stats, catalogs: list };
});
// The newest ready file in a connected SharePoint folder becomes the readiness document in use.
route('POST', '/api/clouds/:id/catalogs/sharepoint', async ({ params, body }) => {
  const got = sharepoint.readFile(String(body.folderId || ''), body.file ? String(body.file) : undefined);
  const mark = { folderId: got.folder.id, folder: got.folder.name, file: got.file.rel, modifiedAt: got.file.modifiedAt };
  // The same file, unchanged, was read from this folder before: use that version instead of adding a copy.
  const same = listCatalogs(params.id).find((c) => c.sharepoint && c.sharepoint.folderId === mark.folderId && c.sharepoint.file === mark.file && c.sharepoint.modifiedAt === mark.modifiedAt);
  let id;
  let stats;
  if (same) {
    id = same.id;
    stats = { found: same.items, matched: same.automated || 0 };
  } else {
    const built = buildCatalog({ cloudId: params.id, name: got.file.name, content: got.buffer.toString('base64'), base: loadCatalog(params.id, 'built-in') });
    built.catalog.sharepoint = mark;
    id = saveCatalog(params.id, built.catalog);
    stats = built.stats;
  }
  const catalogs = setActiveCatalog(params.id, id);
  const name = (catalogs.find((c) => c.id === id) || {}).name || got.file.name;
  store.log('catalog-from-sharepoint', { cloud: params.id, id, folder: got.folder.name, file: got.file.name, items: stats.found, reused: !!same });
  store.notify({ kind: 'catalog', title: 'Prerequisites loaded from SharePoint', text: `${name}: ${stats.found} prerequisites from ${got.folder.name}, ${stats.matched} with automated checks`, tone: 'ok', link: '/readiness' });
  return { id, reused: !!same, stats, file: got.file, folder: got.folder.name, catalogs };
});
route('POST', '/api/clouds/:id/catalogs/active', async ({ params, body }) => setActiveCatalog(params.id, body.id));
route('DELETE', '/api/clouds/:id/catalogs/:cid', async ({ params }) => deleteCatalog(params.id, params.cid));
route('GET', '/api/catalog-template.csv', async () => new FileResponse(Buffer.from('\ufeff' + TEMPLATE, 'utf8'), 'text/csv; charset=utf-8', 'readiness-template.csv'));

// ---------- error log ----------
route('GET', '/api/errors', async () => store.listErrors());
route('DELETE', '/api/errors', async () => store.clearErrors());
route('POST', '/api/errors', async ({ body }) => {
  store.logError({ source: 'browser', level: body.level === 'warn' ? 'warn' : 'error', message: String(body.message || 'Unknown error').slice(0, 500), detail: String(body.detail || '').slice(0, 2000), route: String(body.route || '').slice(0, 200) });
  return { logged: true };
});
route('GET', '/api/errors/export.csv', async () => {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = store.listErrors();
  const csv = [['When', 'Level', 'Source', 'Where', 'Org', 'Message', 'Detail'].join(','), ...rows.map((e) => [e.at, e.level, e.source, e.route, e.org, e.message, e.detail].map(esc).join(','))].join('\r\n');
  return new FileResponse(Buffer.from('\ufeff' + csv, 'utf8'), 'text/csv; charset=utf-8', `stratos-error-log-${new Date().toISOString().slice(0, 10)}.csv`);
});

/** CLI orgs annotated with `connected` (connected to the hub, independent of the CLI login). */
const orgVisible = (o) => auth.orgVisible(o);

// Hosted: a person can only reach orgs they connected in their own workspace (and that the administrator allows).
sf.setGuard((username, key) => {
  const who = ctx.user();
  // A guest, like a hosted person, only reaches orgs they connected themselves.
  if (!who || (!HOSTED && !who.guest)) return;
  const known = (sf.cachedOrgs() || []).find((o) => o.username === username);
  const denied = !store.getSettings().connectedOrgs.includes(username) || (known && !orgVisible(known));
  if (denied) throw Object.assign(new Error(`The org "${key}" is not connected to your workspace. Connect it on the Connected orgs page first.`), { status: 403 });
});

async function orgsWithState(refresh) {
  const list = (await sf.listOrgs(refresh)).filter(orgVisible);
  const s = store.getSettings();
  const connected = new Set(s.connectedOrgs.filter((u) => list.some((o) => o.username === u)));
  const pending = s.pendingAliases.filter((a) => {
    const hit = list.find((o) => o.alias === a);
    if (hit) connected.add(hit.username);
    return !hit;
  });
  // A guest's login that has finished: the org that was not on this computer before it is the guest's org.
  const now = Date.now();
  const logins = (s.pendingLogins || []).filter((p) => now - p.at < GUEST_LOGIN_MS).filter((p) => {
    const fresh = list.filter((o) => !p.before.includes(o.username));
    fresh.forEach((o) => connected.add(o.username));
    return !fresh.length;
  });
  if (pending.length !== s.pendingAliases.length || logins.length !== (s.pendingLogins || []).length || connected.size !== s.connectedOrgs.length) {
    store.saveSettings({ connectedOrgs: [...connected], pendingAliases: pending, pendingLogins: logins });
  }
  await sf.checkStatus([...connected], refresh);
  const fresh = (await sf.listOrgs(false)).filter(orgVisible);
  const all = fresh.map((o) => ({ ...o, connected: connected.has(o.username), status: connected.has(o.username) ? o.status : 'In CLI' }));
  // A guest does not see the other logins stored on this computer, only the orgs they logged in to themselves.
  const u = ctx.user();
  return u && u.guest ? all.filter((o) => o.connected) : all;
}

route('GET', '/api/orgs', async ({ query }) => orgsWithState(query.get('refresh') === '1'));
route('POST', '/api/orgs/connect', async ({ body }) => {
  if (ctx.user() && ctx.user().guest) throw Object.assign(new Error('As a guest you log in to your own orgs on the Connections page. Other logins on this computer are not available.'), { status: 403 });
  const known = (await sf.listOrgs()).find((o) => o.username === body.username) || (await sf.listOrgs(true)).find((o) => o.username === body.username);
  if (!known || !orgVisible(known)) throw Object.assign(new Error('That org is not available on this server.'), { status: 403 });
  const s = store.getSettings();
  store.saveSettings({ connectedOrgs: [...new Set([...s.connectedOrgs, body.username])] });
  store.log('org-connected', { org: body.username });
  return orgsWithState(false);
});
route('POST', '/api/orgs/disconnect', async ({ body }) => {
  const s = store.getSettings();
  store.saveSettings({ connectedOrgs: s.connectedOrgs.filter((u) => u !== body.username) });
  // On a shared server the Salesforce login belongs to the server, so one person must not log it out for everyone.
  const logout = !!body.logout && !HOSTED;
  if (logout) { sf.forget(body.username); await sf.logout(body.username); }
  store.log('org-disconnected', { org: body.username, cliLogout: logout });
  return orgsWithState(logout);
});
/** The plan is read from the Cursor app on this computer. On a hosted server that would be the server's own account, so it is skipped. */
const cursorPlan = () => (HOSTED ? { detected: false } : cursor.detectPlan());
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
route('GET', '/api/usage', async () => {
  const runs = store.listRuns();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const month = runs.filter((r) => r.createdAt >= monthStart);
  const daily = {};
  for (const r of runs) {
    const k = dayKey(r.createdAt);
    const d = daily[k] || (daily[k] = { runs: 0, apiCalls: 0 });
    d.runs += 1;
    d.apiCalls += r.apiCalls || 0;
  }
  const aiLog = ai.readUsage();
  const tokens = (e) => (e.usage ? e.usage.totalTokens || (e.usage.inputTokens || 0) + (e.usage.outputTokens || 0) : 0);
  for (const e of aiLog) {
    const k = dayKey(e.at);
    const d = daily[k] || (daily[k] = { runs: 0, apiCalls: 0 });
    d.aiTokens = (d.aiTokens || 0) + tokens(e);
    d.aiChats = (d.aiChats || 0) + 1;
  }
  const aiMonth = aiLog.filter((e) => e.at >= monthStart);
  const s = store.getSettings();
  const byKind = {};
  for (const r of runs) {
    const sv = reports.savingsOf(r);
    if (!sv) continue;
    const k = byKind[r.kind] || (byKind[r.kind] = { kind: r.kind, runs: 0, manualMin: 0, autoMin: 0, savedMin: 0 });
    k.runs += 1; k.manualMin += (sv.manualMin[0] + sv.manualMin[1]) / 2; k.autoMin += sv.autoMin; k.savedMin += sv.savedMin;
  }
  const kinds = Object.values(byKind).map((k) => ({ ...k, manualMin: Math.round(k.manualMin), autoMin: Math.round(k.autoMin * 10) / 10, savedMin: Math.round(k.savedMin), basis: reports.SAVINGS_BASIS[k.kind] || '', pct: k.manualMin ? Math.max(0, Math.min(99, Math.round((1 - k.autoMin / k.manualMin) * 100))) : 0 }));
  const manualTotal = kinds.reduce((n, k) => n + k.manualMin, 0);
  const autoTotal = Math.round(kinds.reduce((n, k) => n + k.autoMin, 0));
  const savings = { manualMin: manualTotal, autoMin: autoTotal, savedMin: kinds.reduce((n, k) => n + k.savedMin, 0), pct: manualTotal ? Math.max(0, Math.min(99, Math.round((1 - autoTotal / manualTotal) * 100))) : 0, byKind: kinds.sort((a, b) => b.savedMin - a.savedMin) };
  return {
    savings,
    effort: effort.info(),
    cursor: { ...cursorPlan(), override: s.cursorPlan || null, email: ctx.user() ? ctx.user().email : null },
    totals: { runs: runs.length, apiCalls: runs.reduce((n, r) => n + (r.apiCalls || 0), 0), aiTokens: aiLog.reduce((n, e) => n + tokens(e), 0), aiChats: aiLog.length },
    month: { runs: month.length, apiCalls: month.reduce((n, r) => n + (r.apiCalls || 0), 0), aiTokens: aiMonth.reduce((n, e) => n + tokens(e), 0), aiChats: aiMonth.length },
    daily,
    ai: aiLog.slice(0, 50).map((e) => ({ at: e.at, model: e.model, tokens: tokens(e), usage: e.usage, durationMs: e.durationMs, preview: e.preview })),
    activities: runs.slice(0, 100).map((r) => ({ id: r.id, kind: r.kind, cloud: r.cloud, title: r.title || r.cloudName, createdAt: r.createdAt, org: r.org, target: r.target, apiCalls: r.apiCalls, durationMs: r.durationMs,
      summary: r.summary && { score: r.summary.score, total: r.summary.total ?? r.summary.count, ready: r.summary.ready, notReady: r.summary.notReady, blocked: r.summary.blocked, review: r.summary.review, manual: r.summary.manual, gate: r.summary.gate, totalPoints: r.summary.totalPoints, fail: r.summary.fail, warn: r.summary.warn, deployed: r.summary.deployed, failed: r.summary.failed, onlySource: r.summary.onlySource, onlyTarget: r.summary.onlyTarget, missingBoth: r.summary.missingBoth, evaluable: r.summary.evaluable, different: r.summary.different, mismatches: r.summary.mismatches, errors: r.summary.errors },
      savings: reports.savingsOf(r) })),
  };
});
// Asks Cursor again how long each activity takes by hand. Needs a Cursor sign-in (it uses the person's own account).
route('POST', '/api/effort/calibrate', async ({ body }) => {
  const u = ctx.user();
  if (!u || u.guest) { const e = new Error('Sign in with Cursor to ask Cursor for these times.'); e.status = 400; throw e; }
  return { effort: await effort.calibrate({ model: body && body.model }) };
});
const PREF_VALUES = { theme: ['light', 'dark', 'dim', 'system'], accent: ['blue', 'violet', 'teal', 'green', 'amber', 'rose'], density: ['comfortable', 'compact'], fontSize: ['small', 'default', 'large'] };
route('POST', '/api/settings', async ({ body }) => {
  const s = store.getSettings();
  const patch = {};
  if (typeof body.cursorPlan === 'string') patch.cursorPlan = body.cursorPlan.slice(0, 40);
  if (typeof body.aiModel === 'string' && /^[\w.\-:]{1,60}$/.test(body.aiModel)) patch.aiModel = body.aiModel;
  if (body.preferences && typeof body.preferences === 'object') {
    const p = { ...s.preferences };
    for (const [k, allowed] of Object.entries(PREF_VALUES)) if (allowed.includes(body.preferences[k])) p[k] = body.preferences[k];
    if (typeof body.preferences.reduceMotion === 'boolean') p.reduceMotion = body.preferences.reduceMotion;
    if (typeof body.preferences.tourSeen === 'boolean') p.tourSeen = body.preferences.tourSeen;
    patch.preferences = p;
  }
  if (body.notifications && typeof body.notifications === 'object') {
    const n = { ...s.notifications };
    for (const k of ['inApp', 'desktop', 'sound']) if (typeof body.notifications[k] === 'boolean') n[k] = body.notifications[k];
    patch.notifications = n;
  }
  const next = store.saveSettings(patch);
  return { user: ctx.user().name, preferences: next.preferences, notifications: next.notifications, cursorPlan: next.cursorPlan, aiModel: next.aiModel || ai.DEFAULT_MODEL };
});
route('GET', '/api/notifications', async () => store.listNotes());
route('POST', '/api/notifications/read', async ({ body }) => store.markNotesRead(Array.isArray(body.ids) ? body.ids : null));
route('POST', '/api/notifications/test', async () => { store.notify({ kind: 'test', title: 'Notifications are working', text: 'You will be told here when a check or comparison finishes.', tone: 'ok' }); return store.listNotes(); });
route('DELETE', '/api/notifications', async () => store.clearNotes());
route('GET', '/api/orgs/:org/ping', async ({ params }) => {
  const c = await sf.getConn(decodeURIComponent(params.org));
  const [[o], lim] = await Promise.all([
    sf.query(c, 'SELECT Id, Name, OrganizationType, IsSandbox FROM Organization LIMIT 1'),
    sf.limits(c).catch(() => []),
  ]);
  const api = lim.find((l) => l.key === 'DailyApiRequests');
  return { ok: true, name: o.Name, edition: o.OrganizationType, isSandbox: o.IsSandbox, apiVersion: c.apiVersion, apiRequests: api ? { used: api.used, max: api.max } : null };
});
route('POST', '/api/orgs/login', async ({ body }) => {
  if (HOSTED) throw Object.assign(new Error('Orgs cannot be logged in from the browser on a hosted server. Ask the administrator to run sf org login web on the server, then connect the org here.'), { status: 400 });
  const who = ctx.user();
  const instanceUrl = loginUrlOf(body.instanceUrl);
  // No alias is asked for. Stratos prepares the Salesforce authorization link, the person opens it in their browser,
  // signs in and allows access, and the org that comes back is connected to their workspace straight away.
  let state;
  try {
    state = await sf.beginWebLogin({
      instanceUrl,
      owner: who && who.id,
      onSaved: (info) => ctx.run(who, () => {
        const username = info.getUsername();
        const s = store.getSettings();
        store.saveSettings({ connectedOrgs: [...new Set([...s.connectedOrgs, username])] });
        store.log('org-connected', { org: username, via: 'browser' });
      }),
    });
  } catch (e) {
    if (e.code) return { started: false, fallback: true, error: e.message };
    throw e;
  }
  store.log('login-started', { instanceUrl, via: 'browser' });
  return { started: true, id: state.id, url: state.url };
});
/** Only Salesforce's own login addresses are accepted, so the link Stratos hands out always leads to Salesforce. */
function loginUrlOf(raw) {
  const text = String(raw || '').trim() || 'https://test.salesforce.com';
  let u;
  try { u = new URL(text); } catch { throw Object.assign(new Error('Enter the full address, for example https://yourcompany.my.salesforce.com'), { status: 400 }); }
  if (u.protocol !== 'https:' || u.username || u.password || !/(^|\.)(salesforce\.com|force\.com|salesforce-setup\.com)$/i.test(u.hostname)) {
    throw Object.assign(new Error('That is not a Salesforce login address. Use login.salesforce.com, test.salesforce.com or your My Domain (…my.salesforce.com).'), { status: 400 });
  }
  return u.origin;
}
route('GET', '/api/orgs/login/:id', async ({ params }) => sf.webLoginState(params.id, (ctx.user() || {}).id) || { status: 'unknown' });
route('DELETE', '/api/orgs/login', async () => { sf.stopWebLogin(); return { stopped: true }; });
// For a computer where the browser login cannot listen on port 1717 (or the CLI is too old): a small script that runs the
// CLI's own login in a window the person can see, and Stratos connects the org that appears when it finishes.
route('GET', '/api/orgs/login-script', async ({ query }) => {
  if (HOSTED) throw Object.assign(new Error('Orgs cannot be logged in from the browser on a hosted server.'), { status: 400 });
  const instanceUrl = loginUrlOf(query.get('url') || (query.get('env') === 'production' ? 'https://login.salesforce.com' : 'https://test.salesforce.com'));
  const before = (await sf.listOrgs(true)).map((o) => o.username);
  const s = store.getSettings();
  const now = Date.now();
  store.saveSettings({ pendingLogins: [...(s.pendingLogins || []).filter((p) => now - p.at < GUEST_LOGIN_MS), { before, at: now }] });
  store.log('login-script-downloaded', { instanceUrl });
  const lines = [
    '@echo off', 'title Connect a Salesforce org to Stratos', 'echo.',
    'echo   Connect a Salesforce org to Stratos', 'echo   ------------------------------------',
    'echo   1. Your browser opens the Salesforce login page.', 'echo   2. Log in, then click Allow.',
    'echo   3. When the page says Authentication Successful, come back to Stratos.', 'echo      The org is connected for you. If it is not there yet, press Refresh on Connected orgs.', 'echo.',
    'where sf >nul 2>nul', 'if errorlevel 1 (', '  echo   The Salesforce CLI is not installed on this computer.', '  echo   Install it from https://developer.salesforce.com/tools/salesforcecli and run this file again.', '  pause', '  exit /b 1', ')',
    `call sf org login web --instance-url ${instanceUrl}`, 'echo.', 'echo   Finished. You can close this window and go back to Stratos.', 'pause', '',
  ];
  return new FileResponse(Buffer.from(lines.join('\r\n'), 'utf8'), 'application/octet-stream', 'Connect-Salesforce-Org.cmd');
});
route('POST', '/api/validate', async ({ body }) => {
  if (!body.org || !body.cloud || !Array.isArray(body.items) || !body.items.length) throw Object.assign(new Error('org, cloud and items are required'), { status: 400 });
  return validate({ org: body.org, cloud: body.cloud, items: body.items, inputs: body.inputs, catalogId: body.catalogId });
});
route('POST', '/api/fix', async ({ body }) => {
  const r = await applyFix({ org: body.org, cloud: body.cloud, itemId: body.itemId, inputs: body.inputs, catalogId: body.catalogId });
  store.notify({ kind: 'fix', title: r.ok ? 'Fix applied' : 'Fix finished with errors', text: r.messages.map((m) => m.text).join('; ').slice(0, 200), tone: r.ok ? 'ok' : 'bad' });
  return r;
});
route('GET', '/api/sharepoint', async ({ query }) => sharepoint.status({ scan: query.get('scan') !== '0' }));
route('GET', '/api/sharepoint/browse', async ({ query }) => sharepoint.browse(query.get('path') || ''));
route('POST', '/api/sharepoint/check', async ({ body }) => sharepoint.check(body));
route('POST', '/api/sharepoint/folders', async ({ body }) => sharepoint.addFolder(body));
route('DELETE', '/api/sharepoint/folders/:id', async ({ params }) => sharepoint.removeFolder(params.id));
// The newest PMD ruleset in a folder connected for PMD rulesets, read for the Code review page.
route('POST', '/api/sharepoint/ruleset', async ({ body }) => {
  const f = sharepoint.listFolders().find((x) => x.id === String(body.folderId || ''));
  if (f && f.purpose !== 'pmd') throw Object.assign(new Error('Choose a SharePoint folder connected for PMD rulesets.'), { status: 400 });
  const got = sharepoint.readFile(String(body.folderId || ''));
  return { name: got.file.name, modifiedAt: got.file.modifiedAt, content: got.buffer.toString('base64') };
});
route('GET', '/api/runs', async () => store.listRuns());
route('GET', '/api/runs/:id', async ({ params }) => store.getRun(params.id));
// The code of one file of a deployment or gate run, for opening it with the failing line highlighted.
route('GET', '/api/runs/:id/source', async ({ params, query }) => require('./lib/sources').read(store, params.id, query.get('file')));
route('DELETE', '/api/runs/:id', async ({ params }) => { store.deleteRun(params.id); return { deleted: true }; });
route('GET', '/api/runs/:id/report.docx', async ({ params }) => {
  const run = store.getRun(params.id);
  const build = reportFor(run.kind);
  if (!build) throw Object.assign(new Error(`No Word report for ${run.kind} runs`), { status: 404 });
  store.log('report-downloaded', { runId: run.id, kind: run.kind, format: 'docx' });
  return new FileResponse(build(run, withCard(docx, run)).toBuffer(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', `${slug(run.title || run.kind)}.docx`);
});
// Same report as a printable page; `?print=1` opens the browser's Save as PDF dialog.
route('GET', '/api/runs/:id/report.html', async ({ params, query }) => {
  const run = store.getRun(params.id);
  const build = reportFor(run.kind);
  if (!build) throw Object.assign(new Error(`No report for ${run.kind} runs`), { status: 404 });
  store.log('report-downloaded', { runId: run.id, kind: run.kind, format: query.get('print') ? 'pdf' : 'html' });
  return new FileResponse(build(run, withCard(htmldoc, run)).toBuffer({ print: query.get('print') === '1' }), 'text/html; charset=utf-8', `${slug(run.title || run.kind)}.html`, true);
});
route('GET', '/api/runs/:id/card', async ({ params }) => {
  const run = store.getRun(params.id);
  return { id: run.id, kind: run.kind, title: run.title || run.cloudName, createdAt: run.createdAt, org: run.org && (run.org.alias || run.org.username), target: run.target && (run.target.alias || run.target.username), durationMs: run.durationMs, ...cardFor(run) };
});
route('GET', '/api/runs/:id/deploy-plan', async ({ params }) => planFor(store.getRun(params.id)));
route('POST', '/api/deploy', async ({ body }) => {
  if (!body.runId) throw Object.assign(new Error('runId is required'), { status: 400 });
  return deploy({ runId: body.runId, partial: !!body.partial });
});
route('GET', '/api/runs/:id/export.csv', async ({ params }) => {
  const run = store.getRun(params.id);
  return new FileResponse(Buffer.from('\ufeff' + csvFor(run.kind)(run), 'utf8'), 'text/csv; charset=utf-8', `${slug(run.title || run.kind)}.csv`);
});
route('GET', '/api/runs/:id/export.xlsx', async ({ params }) => {
  const run = store.getRun(params.id);
  const tool = toolFor(run.kind);
  const makeXlsx = tool && tool.xlsx ? tool.xlsx : run.kind === 'pd-steps' ? pdsteps.excel : null;
  if (!makeXlsx) throw Object.assign(new Error(`No Excel export for ${run.kind} runs`), { status: 404 });
  store.log('report-downloaded', { runId: run.id, kind: run.kind, format: 'xlsx' });
  return new FileResponse(makeXlsx(run), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${slug(run.title || run.kind)}.xlsx`);
});

// ---------- background jobs (deployment gate, test cases, feature validation) ----------
route('GET', '/api/jobs', async ({ query }) => { jobs.resumeAll(); return jobs.list(query.get('kind') || undefined); });
route('GET', '/api/jobs/:id', async ({ params }) => jobs.get(params.id));
route('POST', '/api/jobs/:id/cancel', async ({ params }) => jobs.cancel(params.id));
route('POST', '/api/jobs/:id/retry', async ({ params }) => jobs.retry(params.id));
route('DELETE', '/api/jobs/:id', async ({ params }) => jobs.remove(params.id));

// ---------- activity log (everything a person did, newest first) ----------
route('GET', '/api/activity', async ({ query }) => {
  let text = '';
  try { text = fs.readFileSync(store.userPath('logs', 'activity.log'), 'utf8'); } catch { /* nothing yet */ }
  const limit = Math.min(1000, Number(query.get('limit')) || 300);
  return text.trim().split('\n').filter(Boolean).slice(-limit).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
});

// ---------- connections & insights ----------
route('GET', '/api/connections', async ({ query }) => connections(tools, query.get('refresh') === '1'));
route('GET', '/api/insights', async ({ query }) => insights(query.get('refresh') === '1'));

// ---------- AI assistant (Cursor SDK) ----------
route('GET', '/api/ai/status', async () => ({ ...(await ai.status()), model: store.getSettings().aiModel || ai.DEFAULT_MODEL }));
route('GET', '/api/ai/models', async () => ai.models());
route('GET', '/api/ai/skills', async () => ai.skills());
route('DELETE', '/api/ai/chat/:id', async ({ params }) => { await ai.closeChat(params.id); return { closed: true }; });
route('POST', '/api/ai/chat', async ({ body, res }) => {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  const write = (o) => res.write(`${JSON.stringify(o)}\n`);
  try {
    // "My org" is the org picked in the page; with none picked, the first org connected in this workspace.
    const org = String(body.org || '') || (store.getSettings().connectedOrgs || [])[0] || '';
    const r = await ai.chat({ conversationId: body.conversationId, message: body.message, context: body.context, model: body.model || store.getSettings().aiModel, org }, (text) => write({ type: 'text', text }), write);
    write({ type: 'done', ...r });
  } catch (e) {
    write({ type: 'error', error: e.message });
  }
  res.end();
  return STREAMED;
});
// ---------- Admin setup (only on the computer where Stratos runs, only for Admins) ----------
const adminAccess = require('./lib/adminAccess');
/** Setup routes: only people the users sheet marks Admin, on the computer that runs Stratos. */
const consoleRoute = (method, pattern, handler) => route(method, pattern, async (a) => { adminAccess.assertAdmin(); return handler(a); });
// Website, Git repository and sign-in sheet link, changed from the Admin Console (the website applies at once, the repository is the origin remote).
const hosting = require('./lib/hosting');
hosting.applyAtStartup();
consoleRoute('GET', '/api/hosting', async () => hosting.status());
consoleRoute('POST', '/api/hosting', async ({ body }) => hosting.save(body));
// The command files for new computers and for computers that already have Stratos, made for the settings saved now.
consoleRoute('POST', '/api/setup-files', async () => hosting.generateSetupFiles());
// Sign-in tracking. The login flow (server/flows.json) writes the shared sheet. This reports whether the flow is set up
// and sends the admin's own sign-in through it, so a moved sheet can be checked with one button.
consoleRoute('GET', '/api/signin-sheet', async () => ({ flowConfigured: flows.loginConfigured(), ...hosting.signInStatus() }));
consoleRoute('POST', '/api/signin-sheet/check', async () => {
  const u = ctx.user();
  if (!u.email) throw Object.assign(new Error('Your sign-in has no email, so there is no row to check with.'), { status: 400 });
  const r = await flows.recordLogin({ name: u.name, email: u.email }, 'Developer', { loginType: u.guest ? 'Email' : 'Cursor', when: signins.stamp() });
  const check = hosting.noteSignInCheck({ configured: r.configured, ok: r.sent, error: r.error || '', profile: r.profile, source: r.source });
  return { flowConfigured: r.configured, ...hosting.signInStatus(), check };
});
// ---------- automatic updates (a Git clone of this project updates itself from GitHub; see lib/update.js) ----------
const update = require('./lib/update');
route('GET', '/api/update', async ({ query }) => update.status({ fresh: query.get('fresh') === '1' }));
route('GET', '/api/update/progress', async () => update.progress());
route('POST', '/api/update/start', async () => {
  // A hosted server is shared, so only an Admin may update it. A local copy belongs to the person running it.
  if (HOSTED && !auth.isAdminProfile(ctx.user())) throw Object.assign(new Error('Only an Admin can update the shared Stratos server.'), { status: 403 });
  const started = await update.start();
  // The answer goes out first, then this process stops and the runner starts Stratos again.
  setTimeout(() => process.exit(0), 1000);
  return started;
});

route('GET', '/api/metadata-types', async () => COMMON_TYPES);
route('POST', '/api/compare/orgs', async ({ body }) => {
  let manifest = null;
  if (body.manifest && body.manifest.content) {
    const pkgXml = parsers.parseXml(Buffer.from(body.manifest.content, 'base64').toString('utf8'));
    if (pkgXml.kind !== 'package') throw Object.assign(new Error(`${body.manifest.name || 'The file'} is not a package.xml`), { status: 400 });
    manifest = pkgXml.types.map((t) => ({ name: t.name, members: t.members }));
  }
  return compareOrgs({ source: body.source, target: body.target, types: body.types, includeManaged: body.includeManaged, manifest, content: body.content !== false, fileName: body.manifest && body.manifest.name });
});
route('POST', '/api/compare/package', async ({ body }) => comparePackage({ org: body.org, fileName: body.fileName, packageXml: Buffer.from(body.content, 'base64').toString('utf8') }));
route('POST', '/api/compare/steps', async ({ body }) => {
  if (!body.org) throw Object.assign(new Error('Choose the org to check against'), { status: 400 });
  if (!body.content || !body.fileName) throw Object.assign(new Error('Upload the Excel, Word or PDF document with the post-deployment steps'), { status: 400 });
  return checkSteps({ org: body.org, fileName: body.fileName, content: body.content });
});
route('POST', '/api/compare/files', async ({ body }) => compareFiles(body));
route('GET', '/api/runs/:id/retrieve.zip', async ({ params, query }) => {
  const run = store.getRun(params.id);
  const side = ['source', 'target', 'both'].includes(query.get('side')) ? query.get('side') : 'source';
  const z = await retrieveZip(run, side);
  const label = run.kind === 'compare-package' ? 'org' : side;
  return new FileResponse(z.buffer, 'application/zip', `${slug(run.title || run.kind)}-${label}.zip`);
});
route('POST', '/api/documents/parse', async ({ body }) => {
  const doc = parseFile(body.name, Buffer.from(body.content, 'base64'));
  let match = null;
  if (doc.kind === 'document' && body.cloud) { try { match = matchDocument(doc, loadCatalog(body.cloud)); } catch { /* no catalog */ } }
  store.log('document-parsed', { name: body.name, kind: doc.kind, matches: match ? match.matches.length : 0 });
  store.notify({ kind: 'document', title: 'Document analysed', text: match ? `${body.name}: ${match.matches.length} matching prerequisites` : `${body.name} read as ${doc.kind}`, tone: 'info', link: '/compare' });
  return { doc, match };
});

function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST)) {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    return res.end('UI not built yet. Run: npm run build');
  }
  let file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(securityHeaders(req))) res.setHeader(k, v);
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); } catch { res.writeHead(400); return res.end(); }
  if (!auth.hostOk(req)) return send(res, 403, { error: 'Open Stratos at http://localhost:' + PORT });
  // A web page hosted elsewhere (listed in STRATOS_ALLOWED_ORIGINS) may use this server from the browser.
  const cors = auth.corsOrigin(req);
  if (cors) {
    res.setHeader('Access-Control-Allow-Origin', cors);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  }
  if (req.method === 'OPTIONS') {
    if (!cors) return send(res, 403, { error: 'This website is not allowed to use Stratos. Start Stratos with STRATOS_ALLOWED_ORIGINS set to the website address.' });
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      // Chrome asks permission before a public website may reach a program on this computer.
      'Access-Control-Allow-Private-Network': 'true',
      'Access-Control-Max-Age': '600',
    });
    return res.end();
  }
  // `commit` is the code this Stratos started with, `busy` is true while a job is running.
  if (url.pathname === '/healthz') return send(res, 200, { ok: true, commit: STARTED_COMMIT, busy: jobs.runningCount() > 0 });
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
  const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
  if (!r) return send(res, 404, { error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD' && !auth.originOk(req)) return send(res, 403, { error: 'Cross-site request blocked' });
  const session = auth.fromRequest(req);
  if (!r.public && !session) return send(res, 401, { error: 'Sign in with Cursor to continue.', code: 'auth' });
  return ctx.run(session, () => handle(req, res, url, r));
});

/** Changes that are already logged with more detail, or are just housekeeping. */
const TRACK_SKIP = /^\/api\/(auth\/|errors|notifications|ai\/chat)/;
async function handle(req, res, url, r) {
  const started = Date.now();
  let body = {};
  try {
    body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
    const data = await r.handler({ params: url.pathname.match(r.re).groups || {}, query: url.searchParams, body, req, res });
    if (data === STREAMED) {
      // handler already wrote the response
    } else if (data instanceof FileResponse) {
      res.writeHead(200, { 'Content-Type': data.type, 'Content-Disposition': `${data.inline ? 'inline' : 'attachment'}; filename="${data.filename}"`, 'Content-Length': data.body.length, 'Cache-Control': 'no-store' });
      res.end(data.body);
    } else send(res, 200, data);
    if (req.method !== 'GET' && ctx.user() && !TRACK_SKIP.test(url.pathname)) store.log('request', { method: req.method, path: url.pathname, ms: Date.now() - started });
    if (!url.pathname.startsWith('/api/auth/login/')) console.log(`${req.method} ${url.pathname} 200 ${Date.now() - started}ms`);
  } catch (e) {
    const status = e.status || 500;
    console.error(`${req.method} ${url.pathname} ${status}: ${e.message}`);
    if (status >= 500 || (status >= 400 && req.method !== 'GET')) {
      const org = body && (body.org || body.source || (body.target && typeof body.target === 'string' ? body.target : null));
      store.logError({ source: 'server', level: status >= 500 ? 'error' : 'warn', message: e.message, detail: e.stack && status >= 500 ? e.stack.split('\n').slice(0, 4).join('\n') : undefined, route: `${req.method} ${url.pathname}`, org: typeof org === 'string' ? org : undefined });
    }
    if (res.headersSent) res.end();
    else send(res, status, e.code === 'auth' ? { error: e.message, code: 'auth' } : { error: e.message });
  }
}

// A failed background task must never take a shared server down.
process.on('unhandledRejection', (e) => console.error(`Unhandled rejection: ${e && e.message ? e.message : e}`));
process.on('uncaughtException', (e) => console.error(`Uncaught exception: ${e && e.message ? e.message : e}`));

server.listen(PORT, HOST, () => {
  const link = `http://localhost:${PORT}`;
  warm(tools);
  update.startWatch(); // looks for a new version on its own, so the menu can show it
  const resumed = jobs.resumeAtStartup();
  if (resumed) console.log(`  Resuming ${resumed} unfinished job(s) from before the restart.`);
  const c = auth.config;
  console.log(`\n  Stratos v${pkg.version} running at ${link}\n  Mode: ${c.hosted ? `hosted (listening on ${HOST}:${PORT})` : 'local (this computer only)'}\n  Tools: ${Object.keys(tools).join(', ') || 'none'}\n  Data: ${store.DATA}\n  Certificates: ${netca.system ? 'Node + this computer\'s trusted certificates' : 'Node built-in only (on a company network start with node --use-system-ca)'}\n`);
  if (c.origins.length) console.log(`  Websites allowed to use this Stratos: ${c.origins.join(', ')}\n`);
  if (c.hosted && !c.accessConfigured) console.warn('  WARNING: hosted mode has no allowed users. Set STRATOS_ALLOWED_DOMAINS (for example pwc.com) or STRATOS_ALLOWED_EMAILS, or nobody can sign in.\n');
  if (c.hosted) console.log(`  Allowed: ${[...c.domains.map((d) => `*@${d}`), ...c.emails].join(', ') || 'nobody'}\n  Salesforce orgs: ${c.orgs.length ? c.orgs.join(', ') : 'every org logged in to the Salesforce CLI on this server'}\n`);
  if (process.argv.includes('--open') && !c.hosted) exec(process.platform === 'win32' ? `start "" "${link}"` : process.platform === 'darwin' ? `open ${link}` : `xdg-open ${link}`);
});
