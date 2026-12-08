'use strict';
// Reads the signed-in Cursor plan from Cursor's local state database (read-only).
// Only the plan/subscription keys are selected; auth tokens in the same table are never read.
const fs = require('fs');
const path = require('path');
const os = require('os');

const KEYS = ['cursorAuth/stripeMembershipType', 'cursorAuth/stripeSubscriptionStatus'];
const NAMES = { free: 'Hobby', free_trial: 'Pro trial', pro: 'Pro', pro_plus: 'Pro+', ultra: 'Ultra', business: 'Teams', team: 'Teams', enterprise: 'Enterprise' };

function dbPath() {
  if (process.env.HUB_CURSOR_DB) return process.env.HUB_CURSOR_DB;
  const base = process.platform === 'win32' ? process.env.APPDATA
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support')
    : path.join(os.homedir(), '.config');
  return base ? path.join(base, 'Cursor', 'User', 'globalStorage', 'state.vscdb') : null;
}

let cache = null;
function detectPlan() {
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.value;
  let value = { detected: false };
  const file = dbPath();
  try {
    if (!file || !fs.existsSync(file)) throw new Error('Cursor state database not found');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = db.prepare(`SELECT key, value FROM ItemTable WHERE key IN (${KEYS.map(() => '?').join(',')})`).all(...KEYS);
      const get = (k) => { const r = rows.find((x) => x.key === k); return r ? String(r.value).replace(/^"|"$/g, '') : ''; };
      const raw = get(KEYS[0]);
      if (raw) value = { detected: true, raw, plan: NAMES[raw.toLowerCase()] || raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), status: get(KEYS[1]) || null };
    } finally { db.close(); }
  } catch (e) {
    value = { detected: false, reason: e.message };
  }
  cache = { at: Date.now(), value };
  return value;
}

module.exports = { detectPlan };
