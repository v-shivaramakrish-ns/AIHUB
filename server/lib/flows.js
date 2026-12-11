'use strict';
// Sheets in the SharePoint library, written through Power Automate flows. Each flow has its own HTTP URL in the
// environment: STRATOS_LOGIN_FLOW_URL (one row per person) and STRATOS_SUGGESTION_FLOW_URL (one row per idea).
// The flow runs under its owner's account, so people who sign in or send an idea need no SharePoint access.
// Nothing here blocks the user: a failed call is logged and the app keeps working.

const fs = require('fs');
const path = require('path');
const store = require('./store');

// The URLs ship with the project in server/flows.json, so everyone who gets the project has them without setup.
// An environment variable with the same name still overrides the file (useful for testing).
const LOGIN_URL = 'STRATOS_LOGIN_FLOW_URL';
const SUGGESTION_URL = 'STRATOS_SUGGESTION_FLOW_URL';
const CONFIG = path.join(__dirname, '..', 'flows.json');

const fileValues = () => {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')) || {}; } catch { return {}; }
};

const urlFor = (envName, key) => {
  const v = String(process.env[envName] || fileValues()[key] || '').trim();
  return /^https:\/\//i.test(v) ? v : '';
};

/** POSTs `body` as JSON to a flow. Returns { configured, sent, data?, error? }; `data` is the flow's JSON answer, if it gives one. */
function post(envName, key, body, failedEvent, timeoutMs = 15000) {
  const url = urlFor(envName, key);
  if (!url) return Promise.resolve({ configured: false, sent: false });
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
    .then(async (r) => {
      if (!r.ok) throw new Error(`The flow answered ${r.status}`);
      let data = null;
      try { data = JSON.parse(await r.text()); } catch { /* a flow without a Response step answers with nothing */ }
      return { configured: true, sent: true, data };
    })
    .catch((e) => {
      const message = String(e.message || e).slice(0, 200);
      store.log(failedEvent, { message });
      return { configured: true, sent: false, error: message };
    });
}

const loginConfigured = () => !!urlFor(LOGIN_URL, 'loginFlowUrl');
const suggestionConfigured = () => !!urlFor(SUGGESTION_URL, 'suggestionFlowUrl');

// ---------- profiles ----------
// The users sheet decides who is an Admin. Everyone who signs in is added as Developer; the owner changes a row to
// Admin by hand. The flow answers every sign-in with the person's profile as the sheet has it.
const PROFILES = ['Developer', 'Admin'];
const REMEMBER_MS = 24 * 60 * 60 * 1000; // a sheet that cannot be reached for a while keeps the last answer for a day

/** Turns the flow's answer into 'Admin', 'Developer', or null when the flow gave no profile. */
const profileFrom = (data) => {
  const v = data && typeof data === 'object' ? (data.profile ?? data.Profile) : null;
  if (v === null || v === undefined || String(v).trim() === '') return null;
  return /^\s*admin/i.test(String(v)) ? 'Admin' : 'Developer';
};

const rolesFile = () => path.join(store.DATA, 'system', 'roles.json');
const readRoles = () => { try { return JSON.parse(fs.readFileSync(rolesFile(), 'utf8')) || {}; } catch { return {}; } };
function remember(email, profile) {
  try {
    const all = readRoles();
    all[email] = { profile, at: Date.now() };
    fs.mkdirSync(path.dirname(rolesFile()), { recursive: true });
    fs.writeFileSync(rolesFile(), JSON.stringify(all));
  } catch { /* the answer still applies to this sign-in */ }
}
function remembered(email) {
  const r = readRoles()[email];
  return r && PROFILES.includes(r.profile) && Date.now() - r.at < REMEMBER_MS ? r.profile : null;
}

/**
 * One sign-in. `user` is the signed-in person (name, email). Adds or updates their row through the flow and returns
 * { configured, sent, profile, source }: the profile the sheet gives them ('Admin' or 'Developer'). When the sheet
 * cannot be reached the last answer from the past day is used, and otherwise the person is a Developer.
 * It never throws and never takes longer than a few seconds, so a broken flow cannot block sign-in.
 */
async function recordLogin(user, profileForNew = 'Developer', extra = {}) {
  const email = user && user.email ? String(user.email).trim().toLowerCase() : '';
  const out = { configured: loginConfigured(), sent: false, profile: 'Developer', source: 'default' };
  if (!email || !out.configured) return out;
  const when = extra.when || new Date().toISOString();
  const r = await post(LOGIN_URL, 'loginFlowUrl', {
    name: user.name || '',
    email,
    loginType: extra.loginType || 'Cursor',
    profile: profileForNew, // used only when the person has no row yet; the sheet keeps what it already has
    status: 'Active',
    firstLoginDateTime: when,
    lastLoginDateTime: when,
    lastLoggedIn: when,
  }, 'login-record-failed', 8000);
  out.sent = r.sent;
  if (r.error) out.error = r.error;
  const fromSheet = r.sent ? profileFrom(r.data) : null;
  if (fromSheet) {
    out.profile = fromSheet;
    out.source = 'sheet';
    remember(email, fromSheet);
  } else {
    if (r.sent) store.log('login-profile-missing', { message: 'The login flow did not answer with a profile. Add a Response step that returns {"profile": ...}.' });
    const last = remembered(email);
    if (last) { out.profile = last; out.source = 'remembered'; }
  }
  return out;
}

/** One idea. `row` has the column values: Date, Name, Email, Category, Suggestion, Page. */
function recordSuggestion(row) {
  return post(SUGGESTION_URL, 'suggestionFlowUrl', row, 'suggestion-flow-failed');
}

module.exports = { loginConfigured, suggestionConfigured, recordLogin, recordSuggestion, profileFrom };
