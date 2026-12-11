'use strict';
// Sign-in with Cursor, or as a guest. The browser sign-in is done by the Cursor SDK, the name and email shown in the app
// come from that account, and the Cursor key stays in server memory. A guest (personal computers only) has no Cursor
// account, so no AI, and sees only the Salesforce orgs they log in to themselves.
//
// Two ways to run:
//   local   (default)  127.0.0.1 only. The Cursor SDK keeps the sign-in in the user's own profile, so it survives restarts.
//   hosted  (STRATOS_HOSTED=1 or HOST set to a non-loopback address)  many people share one server. Each person signs in
//           with their own Cursor account, the key is never written to disk, and only allowed accounts get in.
const crypto = require('crypto');
const ai = require('./ai');
const netca = require('./netca');

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v || '').trim());
const isLoopback = (h) => /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i.test(String(h || '').trim());
const list = (v) => String(v || '').split(/[,\s;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** "https://Site.vercel.app/" becomes "https://site.vercel.app". Anything that is not an http(s) address is dropped. */
function originsOf(v) {
  const out = [];
  for (const s of String(v || '').split(/[,\s;]+/)) {
    if (!s) continue;
    try {
      const u = new URL(s);
      if (/^https?:$/.test(u.protocol) && !out.includes(u.origin.toLowerCase())) out.push(u.origin.toLowerCase());
    } catch { /* not an address */ }
  }
  return out;
}

function buildConfig(env = process.env) {
  const hosted = truthy(env.STRATOS_HOSTED) || (!!env.HOST && !isLoopback(env.HOST));
  const emails = list(env.STRATOS_ALLOWED_EMAILS);
  const domains = list(env.STRATOS_ALLOWED_DOMAINS).map((d) => d.replace(/^@/, ''));
  const hours = Number(env.STRATOS_SESSION_HOURS) > 0 ? Number(env.STRATOS_SESSION_HOURS) : 24;
  return {
    hosted,
    /**
     * Websites allowed to use this server from the browser (the web page is hosted elsewhere, for example on Vercel, and
     * talks to the Stratos running on this computer). Exact addresses only, such as https://stratos.vercel.app.
     * Nothing is allowed by default.
     */
    origins: originsOf(env.STRATOS_ALLOWED_ORIGINS),
    host: env.HOST || (hosted ? '0.0.0.0' : '127.0.0.1'),
    port: Number(env.PORT) || 4317,
    emails,
    domains,
    /** Optional: only these org aliases or usernames are visible to hosted users. */
    orgs: String(env.STRATOS_ORGS || '').split(',').map((s) => s.trim()).filter(Boolean),
    maxMs: hosted ? hours * 3600 * 1000 : 90 * 24 * 3600 * 1000,
    idleMs: hosted ? Math.min(8, hours) * 3600 * 1000 : 30 * 24 * 3600 * 1000,
    /** A hosted server with nobody on the allow list refuses every sign-in rather than letting any Cursor user in. */
    accessConfigured: !hosted || emails.length > 0 || domains.length > 0,
    secureCookie: truthy(env.STRATOS_COOKIE_SECURE),
    /** The login page has no admin link. The /api/auth/admin route exists only when STRATOS_ADMIN_PASSWORD is set. */
    adminLogin: !!env.STRATOS_ADMIN_PASSWORD,
  };
}
const config = buildConfig();
const adminHash = () => (process.env.STRATOS_ADMIN_PASSWORD ? crypto.createHash('sha256').update(process.env.STRATOS_ADMIN_PASSWORD).digest() : null);

function isAllowed(email, cfg = config) {
  if (!cfg.hosted) return true;
  const e = String(email || '').trim().toLowerCase();
  if (!e) return false;
  return cfg.emails.includes(e) || cfg.domains.some((d) => e.endsWith(`@${d}`));
}

/**
 * Orgs a person may use on this server. Without STRATOS_ORGS that is every org logged in to the Salesforce CLI here,
 * which on a personal computer is just your own. A hosting administrator can list the allowed aliases or usernames.
 */
const orgVisible = (o, cfg = config) => !cfg.orgs.length || cfg.orgs.includes(o.alias) || cfg.orgs.includes(o.username);

// ---------- identity ----------
/** "shiva.rama.krishnan@pwc.com" becomes "Shiva Rama Krishnan". Used only when Cursor sends no first and last name. */
function nameFromEmail(email) {
  const local = String(email || '').split('@')[0].split('+')[0];
  const words = local.split(/[._-]+/).map((w) => w.replace(/\d+$/, '')).filter(Boolean).slice(0, 4);
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}
function displayName({ first, last, email }) {
  const full = [first, last].map((s) => String(s || '').trim()).filter(Boolean).join(' ');
  return full || nameFromEmail(email) || 'Cursor user';
}
const userIdFor = (email, cursorUserId) => `u${crypto.createHash('sha256').update(String(email || `cursor-${cursorUserId || 'local'}`).toLowerCase()).digest('hex').slice(0, 20)}`;

// ---------- sessions (memory only) ----------
const COOKIE = 'stratos_sid';
const sessions = new Map();

function create(identity, apiKey, expiresAtMs) {
  const sid = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const s = {
    sid,
    id: userIdFor(identity.email, identity.cursorUserId),
    email: identity.email || null,
    name: displayName(identity),
    apiKey: apiKey || null,
    profile: 'Developer', // set at sign-in from the users sheet (see flows.recordLogin); only 'Admin' unlocks the Admin Console
    createdAt: now,
    lastSeen: now,
    expiresAt: Math.min(now + config.maxMs, expiresAtMs || Infinity),
  };
  sessions.set(sid, s);
  return s;
}

const parseCookies = (header) => Object.fromEntries(String(header || '').split(';').map((p) => { const i = p.indexOf('='); return i < 0 ? ['', ''] : [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));

function fromRequest(req) {
  // A web page hosted elsewhere cannot use this server's cookie, so it sends the session as a bearer token instead.
  const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
  const sid = bearer ? bearer[1] : parseCookies(req.headers.cookie)[COOKIE];
  const s = sid && sessions.get(sid);
  if (!s) return null;
  const now = Date.now();
  if (now > s.expiresAt || now - s.lastSeen > config.idleMs) { sessions.delete(sid); return null; }
  s.lastSeen = now;
  return s;
}

setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of sessions) if (now > s.expiresAt || now - s.lastSeen > config.idleMs) sessions.delete(sid);
  for (const [id, l] of logins) if (now - l.at > LOGIN_MS) { l.abort && l.abort.abort(); logins.delete(id); }
}, 10 * 60 * 1000).unref();

const secureReq = (req) => config.secureCookie || !!(req.socket && req.socket.encrypted) || /https/i.test(String(req.headers['x-forwarded-proto'] || ''));
const cookieFor = (req, sid) => `${COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(config.maxMs / 1000)}${secureReq(req) ? '; Secure' : ''}`;
const clearCookie = (req) => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureReq(req) ? '; Secure' : ''}`;

/** What the browser may know about a session. Never includes the key. */
const publicUser = (s) => ({ id: s.id, name: s.name, email: s.email, admin: !!s.admin, guest: !!s.guest, profile: s.guest ? 'Email' : s.profile || 'Developer' });
/** True only for people the users sheet marks Admin. The password sign-in (`admin`) is a separate thing and does not count. */
// Someone who signed in with email stays a guest in the app (no AI), but the sheet still has a row for them. When that row
// says Admin, they count as an Admin for the console (session.sheetProfile, set at sign-in).
const isAdminProfile = (s) => !!s && (s.guest ? s.sheetProfile : s.profile) === 'Admin';
/**
 * Whether this person may open the Admin Console: only when their row in the users sheet says Admin. Nobody else sees it,
 * and the password sign-in does not count. The console is never offered on a hosted server, whatever this says.
 */
const canUseAdminConsole = (s) => isAdminProfile(s);

// ---------- sign in as a guest (no Cursor) ----------
/**
 * A guest has no Cursor account: no AI, and no Salesforce logins other than the ones they add themselves. They get a
 * workspace of their own on this computer. A shared (hosted) server never offers it, because it has an allow list.
 */
/** Domains accepted for email sign-in. A server with no list of its own accepts @pwc.com. */
function emailDomains(cfg = config) {
  return cfg.domains && cfg.domains.length ? cfg.domains : ['pwc.com'];
}
function companyEmail(email, cfg = config) {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 200) return '';
  if (cfg.emails.includes(clean)) return clean;
  return emailDomains(cfg).some((d) => clean.endsWith(`@${d}`)) ? clean : '';
}
function guestLogin(email, cfg = config) {
  const clean = companyEmail(email, cfg);
  if (!clean) throw Object.assign(new Error('Use your company email address. Personal addresses cannot sign in this way.'), { status: 400 });
  // The email is this person's identity, so two people on this computer do not share a workspace. There is no Cursor
  // key, so the session stays on the no-AI path.
  const s = create({ email: clean, cursorUserId: `email:${clean}` });
  s.guest = true;
  s.profile = 'Email';
  return s;
}

// ---------- sign in as admin (no Cursor) ----------
const adminFails = new Map();
/** Opens an administrator session. Five wrong passwords from one address lock it for 10 minutes. */
function adminLogin(password, ip) {
  if (!config.adminLogin) throw Object.assign(new Error('Admin sign-in is switched off on this server.'), { status: 403 });
  const now = Date.now();
  const f = adminFails.get(ip);
  if (f && f.count >= 5 && now - f.at < 10 * 60 * 1000) throw Object.assign(new Error('Too many wrong passwords. Try again in 10 minutes.'), { status: 429 });
  const expected = adminHash();
  if (expected) {
    const given = crypto.createHash('sha256').update(String(password || '')).digest();
    if (!crypto.timingSafeEqual(given, expected)) {
      adminFails.set(ip, { count: (f && now - f.at < 10 * 60 * 1000 ? f.count : 0) + 1, at: now });
      throw Object.assign(new Error('That admin password is not right.'), { status: 401 });
    }
  }
  adminFails.delete(ip);
  const s = create({ email: null, first: 'Administrator', cursorUserId: 'admin' });
  s.admin = true;
  return s;
}

// ---------- login with Cursor ----------
const LOGIN_MS = 10 * 60 * 1000;
const logins = new Map();

async function identify(sdk, apiKey) {
  const me = await sdk.Cursor.me(apiKey ? { apiKey } : undefined);
  return { email: me.userEmail || null, first: me.userFirstName, last: me.userLastName, cursorUserId: me.userId };
}

function denyReason(identity) {
  if (!config.accessConfigured) return 'This server has no allowed users yet. The administrator must set STRATOS_ALLOWED_DOMAINS or STRATOS_ALLOWED_EMAILS.';
  if (!identity.email) return 'Cursor did not share an email for this account, so Stratos cannot check that you are allowed in. Sign in with a personal Cursor account, not a team API key.';
  if (!isAllowed(identity.email)) return `${identity.email} is not allowed on this server. Ask the administrator to add your email or company domain.`;
  return null;
}

/**
 * Starts a sign-in. Resolves to { done: true, session } when this computer is already signed in to Cursor (local use),
 * otherwise { id, url }: open `url` in the browser and poll with the id until it completes.
 */
/**
 * The browser signs in on cursor.com, but this server must reach api2.cursor.sh to collect the result. Checking first
 * means a blocked network is reported straight away instead of after the person has already signed in.
 */
let reachedAt = 0;
async function reachCursor({ force } = {}) {
  if (!force && Date.now() - reachedAt < 10 * 60 * 1000) return;
  const base = (process.env.CURSOR_BACKEND_URL || 'https://api2.cursor.sh').replace(/\/+$/, '');
  try {
    await fetch(`${base}/auth/poll`, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ uuid: crypto.randomUUID(), verifier: 'reachability' }), signal: AbortSignal.timeout(15000) });
    reachedAt = Date.now();
  } catch (e) {
    throw Object.assign(new Error(netca.explain(e) || `Stratos could not reach Cursor: ${e.message}`), { status: 502 });
  }
}

/** The SDK reports every failure to collect the sign-in with one generic sentence, this says what to do about it. */
function loginError(e) {
  if (/abort|cancel/i.test(e.message)) return 'The sign-in took too long and was cancelled. Try again.';
  const net = netca.explain(e);
  if (net) return net;
  if (/failed or timed out/i.test(e.message)) return 'Cursor did not confirm the sign-in to Stratos. If cursor.com said you are signed in, the server could not collect it, usually because a company network blocks api2.cursor.sh for programs other than the browser. Try again, and run npm run doctor on the server to check the connection.';
  return e.message;
}

async function startLogin() {
  const sdk = ai.loadSdk();
  if (!sdk) throw new Error('The Cursor SDK is not installed. In the Stratos folder run: npm install');
  if (!config.accessConfigured) throw Object.assign(new Error(denyReason({})), { status: 403 });
  await reachCursor();

  if (!config.hosted) {
    // Already signed in to Cursor on this computer (stored sign-in or CURSOR_API_KEY)? Then one click is enough.
    try {
      const identity = await identify(sdk);
      return { done: true, session: create(identity) };
    } catch { /* not signed in yet, continue with the browser flow */ }
  }

  const now = Date.now();
  for (const [id, l] of logins) if (now - l.at > LOGIN_MS) { l.abort && l.abort.abort(); logins.delete(id); }
  if (logins.size >= 100) throw Object.assign(new Error('Too many sign-ins are in progress. Try again in a minute.'), { status: 429 });

  const id = crypto.randomBytes(18).toString('base64url');
  const abort = new AbortController();
  const login = { id, url: null, done: false, error: null, session: null, at: now, abort };
  logins.set(id, login);
  let resolveUrl;
  const urlReady = new Promise((r) => { resolveUrl = r; });
  const opts = { openBrowser: false, onLoginUrl: (u) => { login.url = u; resolveUrl(u); }, apiKeyName: 'Stratos', signal: abort.signal };
  if (config.hosted) Object.assign(opts, { store: null, apiKeyTtlMs: Math.max(config.maxMs, 24 * 3600 * 1000) });

  sdk.Cursor.auth.login(opts).then(async (r) => {
    let identity = { email: r.email || null };
    try { identity = await identify(sdk, r.apiKey); if (!identity.email) identity.email = r.email || null; } catch { /* keep the email from the login */ }
    const reason = denyReason(identity);
    if (reason) throw new Error(reason);
    login.session = create(identity, config.hosted ? r.apiKey : undefined, r.apiKeyExpiresAtMs);
    login.done = true;
  }).catch((e) => {
    login.done = true;
    login.error = loginError(e);
    resolveUrl(null);
  });
  setTimeout(() => abort.abort(), LOGIN_MS).unref();

  await Promise.race([urlReady, new Promise((r) => setTimeout(r, 8000))]);
  if (!login.url && !login.done) throw new Error('Could not reach Cursor to start the sign-in. Check the internet connection.');
  if (login.error) { logins.delete(id); throw new Error(login.error); }
  return { id, url: login.url };
}

/** Progress of a sign-in started with startLogin. A finished one is returned once and then forgotten. */
function pollLogin(id) {
  const l = logins.get(id);
  if (!l) return { done: true, error: 'This sign-in expired. Start again.' };
  if (!l.done) return { done: false, url: l.url };
  logins.delete(id);
  return l.error ? { done: true, error: l.error } : { done: true, session: l.session };
}

function cancelLogin(id) {
  const l = logins.get(id);
  if (l) { l.abort.abort(); logins.delete(id); }
}

async function logout(session) {
  if (!session) return;
  sessions.delete(session.sid);
  await ai.closeAllChats(session.id).catch(() => {});
  const sdk = ai.loadSdk();
  // On a personal computer, signing out also forgets the stored Cursor sign-in, so the next visit starts from the login screen.
  if (!config.hosted && sdk && !session.admin && !session.guest) { try { await sdk.Cursor.auth.logout(); } catch { /* nothing stored */ } }
}

// ---------- request checks ----------
/** Blocks cross-site form posts: a browser-sent Origin must be this server's own address. */
function originOk(req, cfg = config) {
  const o = req.headers.origin;
  if (!o) return true;
  try {
    const h = new URL(o).host;
    return h === req.headers.host || h === req.headers['x-forwarded-host'] || cfg.origins.includes(o.toLowerCase());
  } catch { return false; }
}
/** The browser origin to answer with CORS headers: only a listed website, and never this server's own address. */
function corsOrigin(req, cfg = config) {
  const o = String(req.headers.origin || '').toLowerCase();
  if (!o || !cfg.origins.includes(o)) return null;
  try { return new URL(o).host === req.headers.host ? null : o; } catch { return null; }
}
/** Local use only answers to localhost, which stops DNS-rebinding tricks from other websites. */
function hostOk(req) {
  if (config.hosted) return true;
  const h = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  return !h || h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

module.exports = {
  config, buildConfig, isAllowed, orgVisible, nameFromEmail, displayName, userIdFor,
  create, fromRequest, publicUser, isAdminProfile, canUseAdminConsole, cookieFor, clearCookie, startLogin, pollLogin, cancelLogin, logout, adminLogin, guestLogin, emailDomains, companyEmail, originOk, corsOrigin, hostOk, reachCursor,
};
