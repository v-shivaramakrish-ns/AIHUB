'use strict';
// Environment check: Node, Salesforce CLI, Java + PMD, the Cursor SDK (needed for sign-in), hosting settings and internet access.
const store = require('../server/lib/store');
const netca = require('../server/lib/netca');
const trust = netca.trustSystemCertificates(store.DATA);
const { connections } = require('../server/lib/connections');
const ai = require('../server/lib/ai');
const auth = require('../server/lib/auth');
const { config } = auth;
const pmd = require('../server/tools/pmd');

const MARK = { connected: '\u2714', partial: '!', missing: '\u2716' };

(async () => {
  console.log(`\n  Stratos doctor (Node ${process.version})\n`);
  const sdk = await ai.status();
  console.log(`  ${sdk.sdk ? MARK.connected : MARK.missing} ${'Cursor SDK (sign-in)'.padEnd(28)} ${sdk.sdk ? `v${sdk.version}` : 'Not installed'}`);
  if (!sdk.sdk) console.log('      Sign-in needs the Cursor SDK. In the Stratos folder run: npm install');
  console.log(`  ${trust.system ? MARK.connected : MARK.partial} ${'Company certificates'.padEnd(28)} ${trust.system ? 'Node trusts this computer\'s certificates' : 'Node certificates only'}`);
  try {
    await auth.reachCursor();
    console.log(`  ${MARK.connected} ${'Cursor sign-in server'.padEnd(28)} reachable`);
  } catch (e) {
    console.log(`  ${MARK.missing} ${'Cursor sign-in server'.padEnd(28)} not reachable\n      ${e.message}`);
  }
  console.log(`  ${config.hosted && !config.accessConfigured ? MARK.missing : MARK.connected} ${'Mode'.padEnd(28)} ${config.hosted ? `hosted on ${config.host}:${config.port}` : 'local, this computer only'}`);
  if (config.hosted) console.log(`      ${config.accessConfigured ? `Allowed: ${[...config.domains.map((d) => `*@${d}`), ...config.emails].join(', ')}` : 'No allowed users. Set STRATOS_ALLOWED_DOMAINS or STRATOS_ALLOWED_EMAILS or nobody can sign in.'}`);
  // Cursor account items depend on who is signed in, so they are not checked here.
  const r = await connections({ pmd }, true);
  const items = r.items.filter((x) => x.status !== 'soon' && !['cursor', 'ai'].includes(x.id));
  for (const i of items) {
    console.log(`  ${MARK[i.status] || '?'} ${i.name.padEnd(28)} ${i.value}`);
    if (i.status !== 'connected') console.log(`      ${i.detail}`);
  }
  console.log(`\n  ${items.filter((i) => i.status === 'connected').length} of ${items.length} ready.\n`);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
