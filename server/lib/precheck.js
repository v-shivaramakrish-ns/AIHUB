'use strict';
// Quick checks the sign-in popup runs before anyone signs in, one question per step so a failed step can be run again alone.
// They answer only "is this computer ready", never anything about people or orgs, so they need no sign-in.
const auth = require('./auth');
const ai = require('./ai');
const connections = require('./connections');

const STEPS = {
  /** The Cursor SDK is installed in the Stratos folder, and this computer can reach Cursor's servers. */
  async cursor() {
    try { ai.loadSdk(); } catch { return { ok: false, detail: 'The Cursor SDK is missing from the Stratos folder. Run npm install in it.' }; }
    try {
      await auth.reachCursor({ force: true });
      return { ok: true, detail: 'Cursor can be reached from this computer' };
    } catch (e) { return { ok: false, detail: e.message }; }
  },
  /** The Salesforce CLI, which Stratos uses for every org. Sign-in works without it, org features do not. */
  async sfcli() {
    if (auth.config.hosted) return { ok: true, detail: 'Managed by your administrator' };
    const v = await connections.sfVersion();
    return v ? { ok: true, detail: `Salesforce CLI ${v}` } : { ok: false, detail: 'Not found on this computer. Org features stay off until it is installed.' };
  },
};

/** Runs one step. Never throws: a problem is an answer, not an error. */
async function run(id) {
  const step = STEPS[id];
  if (!step) return { id, ok: false, detail: 'Unknown check' };
  const started = Date.now();
  try {
    return { id, ...(await step()), tookMs: Date.now() - started };
  } catch (e) {
    return { id, ok: false, detail: e.message || 'The check failed', tookMs: Date.now() - started };
  }
}

module.exports = { run, STEPS: Object.keys(STEPS) };
