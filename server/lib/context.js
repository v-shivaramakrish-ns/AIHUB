'use strict';
// Per-request user context. Everything that stores data or talks to Cursor reads the signed-in user from here,
// so no function needs a user argument and one person can never see another person's workspace.
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

module.exports = {
  /** Runs `fn` with `session` as the current user (null when nobody is signed in). */
  run: (session, fn) => als.run({ session }, fn),
  /** The current session: { id, email, name, apiKey, ... } or null. Never send this object to the browser. */
  user: () => { const s = als.getStore(); return (s && s.session) || null; },
};
