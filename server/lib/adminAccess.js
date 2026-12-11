'use strict';
// Who may use the Admin Console setup pages. Every setup route calls assertAdmin, not just the menu.

const ctx = require('./context');
const auth = require('./auth');

const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/** The Admin Console is only offered on the computer where Stratos runs. */
function assertLocal() {
  if (auth.config.hosted) throw bad('The Admin Console runs only on the computer where Stratos is installed. A hosted server does not offer it.', 403);
}

/** Who may use the console (see auth.canUseAdminConsole). */
function assertAdmin() {
  assertLocal();
  if (!auth.canUseAdminConsole(ctx.user())) throw bad('The Admin Console is for people marked Admin in the Stratos users sheet. Ask an admin to change your profile, then sign in again.', 403);
}

module.exports = { assertLocal, assertAdmin };
