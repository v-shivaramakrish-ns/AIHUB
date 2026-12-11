'use strict';
// Salesforce connector. Authentication is delegated to the Salesforce CLI (`sf`):
// the hub never sees passwords, it only borrows the access token of orgs the user
// has already logged into with `sf org login web`.
const { exec, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const xml = require('./xml');

const DEFAULT_API = '62.0';
const SF_ENV = { ...process.env, SF_DISABLE_COLORS: 'true', SF_AUTOUPDATE_DISABLE: 'true', SF_SKIP_NEW_VERSION_CHECK: 'true' };

const safeArg = (s) => {
  const v = String(s || '').trim();
  if (!/^[\w.@+:\/-]+$/.test(v)) throw new Error(`Invalid org identifier: ${v}`);
  return v;
};

function runSf(args, { timeout = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    exec(`sf ${args} --json`, { maxBuffer: 64 * 1024 * 1024, timeout, windowsHide: true, env: SF_ENV }, (err, stdout, stderr) => {
      let json = null;
      const start = stdout ? stdout.indexOf('{') : -1;
      if (start >= 0) { try { json = JSON.parse(stdout.slice(start)); } catch { /* fall through */ } }
      if (json && json.status === 0) return resolve(json.result);
      const msg = (json && (json.message || json.name)) || String(stderr || (err && err.message) || 'Salesforce CLI command failed').trim();
      reject(new Error(msg));
    });
  });
}

// ---------- Orgs ----------
// The org list is read in-process from the CLI's auth files (about 1 s) instead of `sf org list`,
// which pings every org and can take 30 s or more. Connection status is checked only for the orgs
// connected to Stratos, in parallel, and cached for a few minutes.
let orgCache = { at: 0, data: null };
const statusCache = new Map();
const STATUS_TTL = 5 * 60 * 1000;

async function listFromCore() {
  const core = await loadCore();
  const auths = await core.AuthInfo.listAllAuthorizations();
  return auths.map((a) => ({
    alias: (a.aliases && a.aliases[0]) || null,
    username: a.username,
    orgId: a.orgId,
    instanceUrl: a.instanceUrl,
    isSandbox: !!a.isSandbox,
    isScratch: !!a.isScratchOrg,
    isDevHub: !!a.isDevHub,
    authError: a.error || null,
  }));
}

async function listFromCli() {
  const r = await runSf('org list --skip-connection-status');
  const all = [].concat(r.nonScratchOrgs || [], r.scratchOrgs || [], r.sandboxes || [], r.devHubs || [], r.other || []);
  return all.map((o) => ({ alias: o.alias || null, username: o.username, orgId: o.orgId, instanceUrl: o.instanceUrl, isSandbox: !!o.isSandbox, isScratch: !!o.isScratch || !!o.expirationDate, isDevHub: !!o.isDevHub }));
}

async function listOrgs(refresh = false) {
  if (!refresh && orgCache.data && Date.now() - orgCache.at < 60000) return orgCache.data;
  let list;
  try { list = await listFromCore(); } catch { list = await listFromCli(); }
  const seen = new Map();
  for (const o of list) if (o.username && !seen.has(o.username)) seen.set(o.username, { ...o, status: statusOf(o.username) });
  orgCache = { at: Date.now(), data: [...seen.values()] };
  return orgCache.data;
}

/** The last org list read from the CLI (no refresh), or null before the first read. */
const cachedOrgs = () => orgCache.data;

function statusOf(username) {
  const s = statusCache.get(username);
  return s && Date.now() - s.at < STATUS_TTL ? s.status : 'Unknown';
}

/** Checks the CLI session of each org (refreshing tokens), in parallel with a timeout. */
async function checkStatus(usernames, refresh = false) {
  await Promise.all(usernames.map(async (u) => {
    const cached = statusCache.get(u);
    if (!refresh && cached && Date.now() - cached.at < STATUS_TTL) return;
    let status;
    try {
      await Promise.race([getConn(u, refresh), new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out after 15 s (slow network?)')), 15000))]);
      status = 'Connected';
    } catch (e) {
      status = /not.?found|no auth/i.test(e.message) ? 'Not found in CLI' : /timed out/i.test(e.message) ? 'Timed out' : 'Session expired';
    }
    statusCache.set(u, { at: Date.now(), status });
  }));
  if (orgCache.data) orgCache.data = orgCache.data.map((o) => ({ ...o, status: statusOf(o.username) }));
}

function startLogin({ alias, instanceUrl }) {
  const args = ['org', 'login', 'web'];
  if (alias) args.push('--alias', safeArg(alias));
  if (instanceUrl) args.push('--instance-url', safeArg(instanceUrl));
  const child = spawn('sf', args, { shell: true, detached: true, stdio: 'ignore', windowsHide: true, env: SF_ENV });
  child.unref();
  orgCache.at = 0;
}

// ---------- Browser login without a console window ----------
// Stratos runs Salesforce's own web login inside this process. It prepares the authorization link and listens on
// localhost:1717 (the address the Salesforce CLI app is registered for) for the answer. The person opens the link in
// their own browser, signs in and allows access, and the org is saved in the CLI's login store exactly as
// `sf org login web` would save it. No terminal window is opened and no alias has to be typed.
const LOGIN_MS = 10 * 60 * 1000;
let webLogin = null; // { server, state }
const finished = new Map(); // logins that ended, kept a while so the page can read the result
const remember = (s) => { finished.set(s.id, s); setTimeout(() => finished.delete(s.id), 10 * 60 * 1000).unref(); };

function stopWebLogin() {
  if (!webLogin) return;
  const w = webLogin;
  webLogin = null;
  if (w.state.status === 'waiting') { w.state.status = 'cancelled'; remember(w.state); }
  try { w.server.webServer.close(); } catch { /* it had already closed */ }
}

/**
 * Starts the login and returns { id, url, status }. `onSaved(info)` runs once the org has been saved. Throws an error with
 * `code` 'NO_WEB_LOGIN' (this CLI cannot do it) or 'PORT_BUSY' (something else is using port 1717) so the page can
 * offer the script instead.
 */
async function beginWebLogin({ instanceUrl, owner, onSaved }) {
  const core = await loadCore();
  if (!core || !core.WebOAuthServer) throw Object.assign(new Error('This Salesforce CLI cannot sign in from Stratos.'), { code: 'NO_WEB_LOGIN' });
  stopWebLogin();
  if (!process.env.SF_WEB_OAUTH_SERVER_TIMEOUT) process.env.SF_WEB_OAUTH_SERVER_TIMEOUT = String(LOGIN_MS);
  const server = await core.WebOAuthServer.create({ oauthConfig: { loginUrl: instanceUrl || 'https://test.salesforce.com' } });
  try {
    await server.start();
  } catch (e) {
    throw Object.assign(new Error('Port 1717 is busy, so the Salesforce login cannot listen for your answer. Close any other Salesforce login or the CLI login window, then try again.'), { code: 'PORT_BUSY' });
  }
  const state = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, owner, status: 'waiting', url: server.getAuthorizationUrl(), username: '', error: '', startedAt: Date.now() };
  webLogin = { server, state };
  server.authorizeAndSave().then(async (info) => {
    if (!webLogin || webLogin.state !== state) return;
    state.username = info.getUsername();
    orgCache.at = 0;
    try { if (onSaved) await onSaved(info, state); } catch (e) { state.error = e.message; }
    state.status = 'done';
    webLogin = null;
    remember(state);
  }).catch((e) => {
    if (!webLogin || webLogin.state !== state) return;
    state.status = 'failed';
    state.error = /timed out/i.test(e.message) ? 'The login was not finished in 10 minutes. Start it again.' : e.message;
    try { webLogin.server.webServer.close(); } catch { /* closed */ }
    webLogin = null;
    remember(state);
  });
  return state;
}

/** The login a person started, while it is waiting and for a short time after it ends. */
function webLoginState(id, owner) {
  const live = webLogin && webLogin.state.id === id ? webLogin.state : null;
  const s = live || finished.get(id) || null;
  if (!s || (owner && s.owner !== owner)) return null;
  return { id: s.id, status: s.status, username: s.username, error: s.error };
}

// ---------- Connections ----------
// Sessions come from the CLI's own auth library (@salesforce/core), which decrypts the
// stored credentials and refreshes expired access tokens.
const compareVersions = (a, b) => {
  const pa = a.split(/[.-]/).map(Number);
  const pb = b.split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

let corePromise = null;
function loadCore() {
  corePromise ||= (async () => {
    const candidates = [];
    if (process.env.HUB_SF_CORE) candidates.push(process.env.HUB_SF_CORE);
    const clientDirs = [
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'sf', 'client'),
      path.join(os.homedir(), '.local', 'share', 'sf', 'client'),
    ].filter((d) => d && fs.existsSync(d));
    for (const dir of clientDirs) {
      fs.readdirSync(dir).filter((d) => /^\d/.test(d)).sort(compareVersions).reverse()
        .forEach((d) => candidates.push(path.join(dir, d, 'node_modules', '@salesforce', 'core')));
    }
    const sfBin = await new Promise((resolve) => exec(process.platform === 'win32' ? 'where sf' : 'which sf', { windowsHide: true }, (e, out) => resolve(e ? '' : String(out).split(/\r?\n/)[0].trim())));
    if (sfBin) {
      const root = path.dirname(path.dirname(fs.realpathSync(sfBin)));
      candidates.push(path.join(root, 'client', 'node_modules', '@salesforce', 'core'), path.join(root, 'node_modules', '@salesforce', 'core'));
    }
    if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@salesforce', 'cli', 'node_modules', '@salesforce', 'core'));
    candidates.push('@salesforce/core');
    for (const p of candidates) {
      try { return require(p); } catch { /* try next */ }
    }
    throw new Error('Could not load @salesforce/core from the Salesforce CLI installation. Set HUB_SF_CORE to its folder (see README).');
  })();
  corePromise.catch(() => { corePromise = null; });
  return corePromise;
}

async function resolveUsername(core, key) {
  if (key.includes('@')) return key;
  try {
    const sa = await core.StateAggregator.getInstance();
    const u = sa.aliases.resolveUsername(key);
    if (u) return u;
  } catch { /* fall back to org list */ }
  const hit = (await listOrgs()).find((o) => o.alias === key);
  if (!hit) throw new Error(`Unknown org alias "${key}"`);
  return hit.username;
}

const conns = new Map();
const pending = new Map();

// A hosting setup can restrict which orgs the current person may use. Called with (username, key), throws to refuse.
let guard = null;
const setGuard = (fn) => { guard = fn; };
const allow = (username, key) => { if (guard) guard(username, key); };

async function getConn(org, force = false) {
  const key = safeArg(org);
  if (!force && conns.has(key)) { allow(conns.get(key).username, key); return conns.get(key); }
  if (pending.has(key)) { const shared = await pending.get(key); allow(shared.username, key); return shared; }
  const p = (async () => {
    const core = await loadCore();
    const username = await resolveUsername(core, key);
    allow(username, key);
    let connection;
    try {
      const authInfo = await core.AuthInfo.create({ username });
      connection = await core.Connection.create({ authInfo });
      await connection.refreshAuth();
    } catch (e) {
      throw new Error(`Cannot connect to ${key}: ${e.message}. Re-authenticate with: sf org login web --alias ${key}`);
    }
    const c = conns.get(key) || { org: key, cache: new Map() };
    const fields = connection.getAuthInfoFields ? connection.getAuthInfoFields() : {};
    const listed = (orgCache.data || []).find((o) => o.username === username) || {};
    Object.assign(c, {
      username,
      alias: listed.alias || (key.includes('@') ? null : key),
      orgId: fields.orgId || listed.orgId || null,
      instanceUrl: String(connection.instanceUrl).replace(/\/$/, ''),
      apiVersion: connection.getApiVersion() || DEFAULT_API,
      accessToken: connection.accessToken,
    });
    conns.set(key, c);
    return c;
  })();
  pending.set(key, p);
  try { return await p; } finally { pending.delete(key); }
}

const orgInfo = (c) => ({ alias: c.alias, username: c.username, orgId: c.orgId, instanceUrl: c.instanceUrl });

async function request(c, path, opts = {}, retried = false) {
  const url = path.startsWith('http') ? path : c.instanceUrl + path;
  c.calls = (c.calls || 0) + 1;
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: {
      Authorization: `Bearer ${c.accessToken}`,
      'Content-Type': opts.contentType || 'application/json',
      Accept: opts.accept || 'application/json',
      ...(opts.headers || {}),
    },
    body: opts.body,
  });
  const text = await res.text();
  const expired = res.status === 401 || (res.status === 500 && text.includes('INVALID_SESSION_ID'));
  if (expired && !retried) { await getConn(c.org, true); return request(c, path, opts, true); }
  if (!res.ok) {
    let message = text.slice(0, 500);
    let code = String(res.status);
    try {
      const j = JSON.parse(text);
      const e = Array.isArray(j) ? j[0] : j;
      if (e && e.message) { message = e.message; code = e.errorCode || code; }
    } catch {
      const f = /<faultstring>([\s\S]*?)<\/faultstring>/.exec(text);
      if (f) message = xml.decode(f[1]);
    }
    const err = new Error(message);
    err.code = code;
    throw err;
  }
  return opts.raw ? text : text ? JSON.parse(text) : null;
}

const cached = (c, key, fn) => {
  if (!c.cache.has(key)) c.cache.set(key, fn().catch((e) => { c.cache.delete(key); throw e; }));
  return c.cache.get(key);
};

// ---------- REST / Tooling ----------
const dataPath = (c, tooling) => `/services/data/v${c.apiVersion}${tooling ? '/tooling' : ''}`;

async function query(c, soql, { tooling = false, max = 10000 } = {}) {
  let r = await request(c, `${dataPath(c, tooling)}/query?q=${encodeURIComponent(soql)}`);
  const records = [...r.records];
  while (!r.done && r.nextRecordsUrl && records.length < max) {
    r = await request(c, r.nextRecordsUrl);
    records.push(...r.records);
  }
  return records;
}

async function count(c, soql, { tooling = false } = {}) {
  const r = await request(c, `${dataPath(c, tooling)}/query?q=${encodeURIComponent(soql)}`);
  return r.totalSize;
}

const describeGlobal = (c) => cached(c, 'describeGlobal', async () => (await request(c, `${dataPath(c)}/sobjects`)).sobjects.map((s) => ({ name: s.name, label: s.label, custom: s.custom })));

const describe = (c, obj) => cached(c, `describe:${obj}`, () => request(c, `${dataPath(c)}/sobjects/${encodeURIComponent(obj)}/describe`));

const currentUserId = (c) => cached(c, 'userId', async () => {
  const r = await query(c, `SELECT Id FROM User WHERE Username = '${soqlEscape(c.username)}' LIMIT 1`);
  if (!r.length) throw new Error(`Cannot find user ${c.username}`);
  return r[0].Id;
});

const createRecord = (c, sobject, data) => request(c, `${dataPath(c)}/sobjects/${sobject}`, { method: 'POST', body: JSON.stringify(data) });

// ---------- Metadata API (SOAP) ----------
async function soap(c, inner) {
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<env:Header><SessionHeader xmlns="http://soap.sforce.com/2006/04/metadata"><sessionId>${xml.escape(c.accessToken)}</sessionId></SessionHeader></env:Header>
<env:Body>${inner}</env:Body></env:Envelope>`;
  const text = await request(c, `/services/Soap/m/${c.apiVersion}`, {
    method: 'POST', contentType: 'text/xml; charset=utf-8', accept: 'text/xml', headers: { SOAPAction: '""' }, body: envelope, raw: true,
  });
  const doc = xml.parse(text);
  const body = xml.child(doc, 'Body');
  const resp = body && body.children[0];
  return resp ? xml.children(resp, 'result').map(xml.toObject) : [];
}

const MD_NS = 'http://soap.sforce.com/2006/04/metadata';

async function readMetadata(c, type, fullNames) {
  const names = [].concat(fullNames);
  const out = [];
  for (let i = 0; i < names.length; i += 10) {
    const chunk = names.slice(i, i + 10);
    const res = await soap(c, `<readMetadata xmlns="${MD_NS}"><type>${xml.escape(type)}</type>${chunk.map((n) => `<fullNames>${xml.escape(n)}</fullNames>`).join('')}</readMetadata>`);
    for (const r of res) out.push(...[].concat(r.records || []).filter((x) => x && typeof x === 'object' && x.fullName));
  }
  return out;
}

async function listMetadata(c, queries) {
  const out = [];
  for (let i = 0; i < queries.length; i += 3) {
    const chunk = queries.slice(i, i + 3);
    const inner = chunk.map((q) => `<queries><type>${xml.escape(q.type)}</type>${q.folder ? `<folder>${xml.escape(q.folder)}</folder>` : ''}</queries>`).join('');
    const res = await soap(c, `<listMetadata xmlns="${MD_NS}">${inner}<asOfVersion>${c.apiVersion}</asOfVersion></listMetadata>`);
    out.push(...res);
  }
  return out;
}

function toXmlFields(obj) {
  return Object.entries(obj).map(([k, v]) => {
    if (Array.isArray(v)) return v.map((x) => toXmlFields({ [k]: x })).join('');
    if (v && typeof v === 'object') return `<${k}>${toXmlFields(v)}</${k}>`;
    return `<${k}>${xml.escape(v)}</${k}>`;
  }).join('');
}

async function updateMetadata(c, type, records) {
  const inner = [].concat(records).map((r) => `<metadata xsi:type="${xml.escape(type)}">${toXmlFields(r)}</metadata>`).join('');
  return soap(c, `<updateMetadata xmlns="${MD_NS}">${inner}</updateMetadata>`);
}

/**
 * Metadata API retrieve of `[{ name, members }]`. Resolves to { files: Map(path => Buffer), props: fileProperties[], messages }.
 * Polls checkRetrieveStatus every 2 s, up to `timeoutMs`.
 */
async function retrieve(c, types, { timeoutMs = 6 * 60 * 1000 } = {}) {
  const { readZip } = require('./zip');
  const typesXml = types.filter((t) => t.members.length).map((t) => `<types>${t.members.map((m) => `<members>${xml.escape(m)}</members>`).join('')}<name>${xml.escape(t.name)}</name></types>`).join('');
  const [start] = await soap(c, `<retrieve xmlns="${MD_NS}"><retrieveRequest><apiVersion>${c.apiVersion}</apiVersion><singlePackage>true</singlePackage><unpackaged>${typesXml}<version>${c.apiVersion}</version></unpackaged></retrieveRequest></retrieve>`);
  if (!start || !start.id) throw new Error('Retrieve did not start');
  const until = Date.now() + timeoutMs;
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const [st] = await soap(c, `<checkRetrieveStatus xmlns="${MD_NS}"><asyncProcessId>${xml.escape(start.id)}</asyncProcessId><includeZip>true</includeZip></checkRetrieveStatus>`);
    if (st && st.done === 'true') {
      if (st.status !== 'Succeeded') throw new Error(`Retrieve ${st.status || 'failed'}: ${st.errorMessage || ''}`.trim());
      const files = new Map();
      if (st.zipFile) {
        const z = readZip(Buffer.from(st.zipFile, 'base64'));
        for (const n of z.names()) if (!n.endsWith('/')) files.set(n, z.read(n));
      }
      const messages = [].concat(st.messages || []).filter((m) => m && typeof m === 'object').map((m) => `${m.fileName}: ${m.problem}`);
      return { files, props: [].concat(st.fileProperties || []).filter((p) => p && typeof p === 'object'), messages };
    }
    if (Date.now() > until) throw new Error('Retrieve timed out. Try fewer metadata types.');
  }
}

/**
 * Metadata API deploy of a zip. Check-only (validation, nothing saved) unless `checkOnly: false`, which only the
 * Deploy to org tool passes, after the person confirmed the target username. Returns the async id, poll it with checkDeploy.
 */
async function deployZip(c, zipBase64, { checkOnly = true, singlePackage = true, testLevel = 'NoTestRun', runTests = [] } = {}) {
  const tests = testLevel === 'RunSpecifiedTests' ? runTests.map((t) => `<runTests>${xml.escape(t)}</runTests>`).join('') : '';
  const opts = `<allowMissingFiles>false</allowMissingFiles><autoUpdatePackage>false</autoUpdatePackage><checkOnly>${checkOnly}</checkOnly><ignoreWarnings>false</ignoreWarnings><performRetrieve>false</performRetrieve><rollbackOnError>true</rollbackOnError>${tests}<singlePackage>${singlePackage}</singlePackage><testLevel>${xml.escape(testLevel)}</testLevel>`;
  const [r] = await soap(c, `<deploy xmlns="${MD_NS}"><ZipFile>${zipBase64}</ZipFile><DeployOptions>${opts}</DeployOptions></deploy>`);
  if (!r || !r.id) throw new Error(checkOnly ? 'The validation did not start' : 'The deployment did not start');
  return r.id;
}

/** Status of a deploy started with deployZip, with component failures and test results normalised to arrays. */
async function checkDeploy(c, id) {
  const [r] = await soap(c, `<checkDeployStatus xmlns="${MD_NS}"><asyncProcessId>${xml.escape(id)}</asyncProcessId><includeDetails>true</includeDetails></checkDeployStatus>`);
  if (!r) throw new Error('No deploy status returned');
  const arr = (v) => [].concat(v || []).filter((x) => x && typeof x === 'object');
  const d = r.details && typeof r.details === 'object' ? r.details : {};
  const t = d.runTestResult && typeof d.runTestResult === 'object' ? d.runTestResult : {};
  return {
    id, done: r.done === 'true', status: r.status, success: r.success === 'true', stateDetail: r.stateDetail || '', errorMessage: r.errorMessage || '',
    componentsTotal: Number(r.numberComponentsTotal) || 0, componentsDeployed: Number(r.numberComponentsDeployed) || 0, componentErrors: Number(r.numberComponentErrors) || 0,
    testsTotal: Number(r.numberTestsTotal) || 0, testsCompleted: Number(r.numberTestsCompleted) || 0, testErrors: Number(r.numberTestErrors) || 0,
    failures: arr(d.componentFailures).map((f) => ({ type: f.componentType, name: f.fullName, file: f.fileName, line: f.lineNumber ? Number(f.lineNumber) : null, problem: f.problem, problemType: f.problemType })),
    tests: {
      run: Number(t.numTestsRun) || 0, failed: Number(t.numFailures) || 0, totalTime: Number(t.totalTime) || 0,
      failures: arr(t.failures).map((f) => ({ name: f.name, method: f.methodName, message: f.message, stack: f.stackTrace })),
      coverage: arr(t.codeCoverage).map((x) => ({ name: x.name, type: x.type, locations: Number(x.numLocations) || 0, notCovered: Number(x.numLocationsNotCovered) || 0 })),
      warnings: arr(t.codeCoverageWarnings).map((w) => ({ name: typeof w.name === 'string' ? w.name : '', message: w.message })),
    },
  };
}

const LIMIT_KEYS = ['DailyApiRequests', 'DataStorageMB', 'FileStorageMB', 'DailyAsyncApexExecutions', 'DailyBulkV2QueryJobs', 'SingleEmail'];

async function limits(c) {
  const r = await request(c, `/services/data/v${c.apiVersion}/limits`);
  return LIMIT_KEYS.filter((k) => r[k]).map((k) => ({ key: k, max: r[k].Max, remaining: r[k].Remaining, used: r[k].Max - r[k].Remaining }));
}

function forget(username) {
  for (const [k, c] of conns) if (k === username || c.username === username) conns.delete(k);
  statusCache.delete(username);
}

async function logout(username) {
  await runSf(`org logout --target-org ${safeArg(username)} --no-prompt`);
  forget(username);
  orgCache.at = 0;
}

function soqlEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
const soqlList = (arr) => arr.map((v) => `'${soqlEscape(v)}'`).join(',');

module.exports = {
  runSf, loadCore, listOrgs, cachedOrgs, setGuard, checkStatus, startLogin, beginWebLogin, stopWebLogin, webLoginState, getConn, retrieve, deployZip, checkDeploy, orgInfo, request, query, count, describeGlobal, describe,
  currentUserId, createRecord, readMetadata, listMetadata, updateMetadata, soqlEscape, soqlList, limits, forget, logout,
};
