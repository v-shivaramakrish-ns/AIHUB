'use strict';
// Company networks often inspect HTTPS with their own root certificate. Browsers trust it through the operating system,
// Node does not, so calls to Cursor fail with SELF_SIGNED_CERT_IN_CHAIN even though the browser sign-in worked.
// Adding the operating system's certificates to Node's list fixes that and keeps certificate checks switched on.
const fs = require('fs');
const path = require('path');
const tls = require('tls');

let state = null;

/** Call once at startup, before any network call. Returns { system, children } describing what was set up. */
function trustSystemCertificates(dataDir) {
  if (state) return state;
  state = { system: false, children: !!process.env.NODE_EXTRA_CA_CERTS };
  if (typeof tls.getCACertificates !== 'function' || typeof tls.setDefaultCACertificates !== 'function') return state;
  try {
    const system = tls.getCACertificates('system');
    if (!system.length) return state;
    const all = [...new Set([...tls.getCACertificates('default'), ...system])];
    tls.setDefaultCACertificates(all);
    state.system = true;
    // Child processes started by Stratos (Salesforce CLI, the Cursor agent) read NODE_EXTRA_CA_CERTS when they start.
    if (!process.env.NODE_EXTRA_CA_CERTS && dataDir) {
      const file = path.join(dataDir, 'system', 'trusted-ca.pem');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, system.join('\n'));
      process.env.NODE_EXTRA_CA_CERTS = file;
      state.children = true;
    }
  } catch { /* older Node: start with --use-system-ca or set NODE_EXTRA_CA_CERTS */ }
  return state;
}

/** A plain explanation for a failed HTTPS call, or null when it was not a certificate or network problem. */
function explain(e) {
  const code = (e && e.cause && e.cause.code) || (e && e.code) || '';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/i.test(code)) {
    return 'Your network replaces the HTTPS certificate (common on company networks) and Node does not trust it. Use Node 22.19 or later, or start Stratos with: node --use-system-ca server/index.js';
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|UND_ERR/i.test(code)) {
    return `Stratos could not reach Cursor (${code}). Check the internet connection or the company proxy.`;
  }
  return null;
}

module.exports = { trustSystemCertificates, explain };
