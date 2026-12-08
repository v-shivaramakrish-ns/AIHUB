'use strict';
// Encrypts saved integration tokens (Jira) so they are never stored as plain text in a workspace.
// The key is STRATOS_SECRET when set, otherwise a random key created once in data/system/secret.key.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA } = require('./store');

let key = null;
function getKey() {
  if (key) return key;
  if (process.env.STRATOS_SECRET) { key = crypto.createHash('sha256').update(process.env.STRATOS_SECRET).digest(); return key; }
  const file = path.join(DATA, 'system', 'secret.key');
  try { key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64'); } catch { /* first use */ }
  if (!key || key.length !== 32) {
    key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, key.toString('base64'), { mode: 0o600 });
  }
  return key;
}

function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
}

function open(sealed) {
  if (!sealed || !String(sealed).startsWith('v1:')) return null;
  try {
    const raw = Buffer.from(String(sealed).slice(3), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

module.exports = { seal, open };
