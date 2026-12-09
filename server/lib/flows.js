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

/** POSTs `body` as JSON to a flow. Returns { configured, sent, error? }. */
function post(envName, key, body, failedEvent) {
  const url = urlFor(envName, key);
  if (!url) return Promise.resolve({ configured: false, sent: false });
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
    .then((r) => {
      if (!r.ok) throw new Error(`The flow answered ${r.status}`);
      return { configured: true, sent: true };
    })
    .catch((e) => {
      const message = String(e.message || e).slice(0, 200);
      store.log(failedEvent, { message });
      return { configured: true, sent: false, error: message };
    });
}

const loginConfigured = () => !!urlFor(LOGIN_URL, 'loginFlowUrl');
const suggestionConfigured = () => !!urlFor(SUGGESTION_URL, 'suggestionFlowUrl');

/** One sign-in. `user` is the signed-in person (name, email, admin). */
function recordLogin(user) {
  if (!user || !loginConfigured()) return Promise.resolve({ configured: false, sent: false });
  return post(LOGIN_URL, 'loginFlowUrl', {
    name: user.name || '',
    email: user.email || '',
    profile: user.admin ? 'Admin' : 'User',
    lastLoggedIn: new Date().toISOString(),
  }, 'login-record-failed');
}

/** One idea. `row` has the column values: Date, Name, Email, Category, Suggestion, Page. */
function recordSuggestion(row) {
  return post(SUGGESTION_URL, 'suggestionFlowUrl', row, 'suggestion-flow-failed');
}

module.exports = { loginConfigured, suggestionConfigured, recordLogin, recordSuggestion };
