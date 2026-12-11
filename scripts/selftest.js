'use strict';
// Offline self-test: catalog integrity, input templating, XML/package parsing, document matching.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
// Tests that touch storage use a throw-away folder, never the real data folder.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stratos-selftest-'));
process.env.STRATOS_DATA_DIR = TMP;
const { registry, loadCatalog, applyInputs } = require('../server/engine/catalog');
const { TYPES } = require('../server/engine/checks');
const { expand } = require('../server/engine/validate');
const { parseXml, parseFile } = require('../server/lib/parsers');
const { matchDocument } = require('../server/engine/docmatch');

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); } };

const reg = registry();
for (const cloud of reg.clouds.filter((c) => c.status === 'active')) {
  const cat = loadCatalog(cloud.id);
  const ids = new Set(cat.items.map((i) => i.id));
  test(`${cloud.id}: unique item ids`, () => assert.strictEqual(ids.size, cat.items.length));
  test(`${cloud.id}: dependencies resolve`, () => cat.items.forEach((i) => i.dependsOn.forEach((d) => assert(ids.has(d), `${i.id} -> ${d}`))));
  test(`${cloud.id}: check types exist`, () => cat.items.forEach((i) => i.checks.forEach((c) => assert(TYPES[c.type], `${i.id}: ${c.type}`))));
  test(`${cloud.id}: sections declared`, () => cat.items.forEach((i) => assert(cat.sections.some((s) => s.name === i.section), `${i.id}: ${i.section}`)));
  test(`${cloud.id}: no dependency cycles`, () => cat.items.forEach((i) => assert(expand(cat, [i.id]).length <= cat.items.length, i.id)));
  test(`${cloud.id}: metadata checks name a type`, () => cat.items.forEach((i) => i.checks.filter((c) => c.type === 'metadataSetting').forEach((c) => assert(c.metadataType && c.fullName, i.id))));
}
test('lsc: dependency expansion', () => assert(expand(loadCatalog('lsc'), ['sync-processor-settings']).length > 3));

test('input templating', () => {
  const item = { inputs: [{ key: 'p', default: 'A, B' }], checks: [{ names: '$p', q: "Name IN ({{p|list}}) AND X = '{{p}}'" }] };
  const { checks } = applyInputs(item, { p: "O'Neil, C" });
  assert.deepStrictEqual(checks[0].names, ["O'Neil", 'C']);
  assert.strictEqual(checks[0].q, "Name IN ('O\\'Neil','C') AND X = 'O\\'Neil, C'");
});

test('package.xml parsing', () => {
  const p = parseXml('<?xml version="1.0"?><Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>A</members><members>B</members><name>ApexClass</name></types><version>62.0</version></Package>');
  assert.strictEqual(p.kind, 'package');
  assert.deepStrictEqual(p.types[0], { name: 'ApexClass', members: ['A', 'B'] });
});

test('metadata flatten keyed by identity', () => {
  const p = parseXml('<PermissionSet><fieldPermissions><field>Account.X__c</field><editable>true</editable></fieldPermissions><fieldPermissions><field>Account.Y__c</field><editable>false</editable></fieldPermissions><label>T</label></PermissionSet>');
  assert.strictEqual(p.entries['fieldPermissions[Account.X__c].editable'], 'true');
  assert.strictEqual(p.entries.label, 'T');
});

test('document matching', () => {
  const doc = parseFile('req.txt', Buffer.from('# Setup\nEnable Person Accounts\nTurn on Translation Workbench\n# Unrelated heading'));
  const m = matchDocument(doc, loadCatalog('lsc'));
  const ids = m.matches.map((x) => x.id);
  assert(ids.includes('person-accounts') && ids.includes('translation-workbench'), ids.join(','));
  assert(m.unmatchedHeadings.includes('Unrelated heading'));
});

// A tiny PDF writer for the reader tests: positioned text, optionally Type0 (Identity-H + ToUnicode) and deflated.
function makePdf(lines, { type0 = false, deflate = false, encrypt = false } = {}) {
  const zlib = require('zlib');
  const chars = [...new Set(lines.map((l) => l[3]).join(''))];
  const op = (t) => (type0 ? `<${[...t].map((c) => (chars.indexOf(c) + 1).toString(16).padStart(4, '0')).join('')}>` : `(${t})`);
  const content = lines.map(([x, y, size, text]) => `BT /F1 ${size} Tf ${x} ${y} Td ${op(text)} Tj ET`).join('\n');
  const cmap = `/CIDInit begincmap\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n${chars.length} beginbfchar\n${chars.map((c, i) => `<${(i + 1).toString(16).padStart(4, '0')}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar\nendcmap`;
  const stream = (dict, text) => {
    const raw = Buffer.from(text, 'latin1');
    const data = deflate ? zlib.deflateSync(raw) : raw;
    return Buffer.concat([Buffer.from(`<<${dict}${deflate ? '/Filter/FlateDecode' : ''}/Length ${data.length}>>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]);
  };
  const bodies = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>',
    stream('', content),
    type0 ? '<</Type/Font/Subtype/Type0/BaseFont/Test/Encoding/Identity-H/DescendantFonts[6 0 R]/ToUnicode 7 0 R>>' : '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    '<</Type/Font/Subtype/CIDFontType2/BaseFont/Test/DW 600>>',
    stream('', cmap),
  ];
  const parts = [Buffer.from('%PDF-1.5\n')];
  bodies.forEach((b, i) => { parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(b) ? b : Buffer.from(b), Buffer.from('\nendobj\n')); });
  parts.push(Buffer.from(`trailer\n<</Root 1 0 R${encrypt ? '/Encrypt 9 0 R' : ''}>>\n%%EOF`));
  return Buffer.concat(parts);
}
const PDF_LINES = [
  [72, 720, 24, 'Release prerequisites'], [72, 690, 12, '1. Activate the flow Case_Auto_Assign'], [72, 675, 12, '2. Assign permission set Service_Agent'],
  [72, 640, 12, 'No.'], [150, 640, 12, 'Type'], [290, 640, 12, 'Name'], [72, 610, 12, '1'], [150, 610, 12, 'Flow'], [290, 610, 12, 'Case_Auto_Assign'],
  [72, 580, 12, '2'], [150, 580, 12, 'Permission Set'], [290, 580, 12, 'Service_Agent'],
];
for (const [label, opts] of [['plain', {}], ['deflated Type0 font', { type0: true, deflate: true }]]) {
  test(`pdf: headings, steps and tables (${label})`, () => {
    const doc = parseFile('prereq.pdf', makePdf(PDF_LINES, opts));
    assert.strictEqual(doc.format, 'pdf');
    assert.deepStrictEqual(doc.blocks[0], { type: 'heading', level: 1, text: 'Release prerequisites' });
    const table = doc.blocks.find((b) => b.type === 'table');
    assert.deepStrictEqual(table.rows, [['No.', 'Type', 'Name'], ['1', 'Flow', 'Case_Auto_Assign'], ['2', 'Permission Set', 'Service_Agent']]);
    const steps = require('../server/engine/pdsteps').readSteps(doc).map((s) => s.text);
    assert(steps.includes('Activate the flow Case_Auto_Assign') && steps.includes('Assign permission set Service_Agent'), steps.join(' / '));
  });
}
test('pdf: scanned and protected files give a clear message', () => {
  assert.throws(() => parseFile('scan.pdf', makePdf([])), /scanned image/);
  assert.throws(() => parseFile('locked.pdf', makePdf(PDF_LINES, { encrypt: true })), /password protected/);
  assert.throws(() => parseFile('x.pdf', Buffer.from('not a pdf')), /not a valid PDF/);
});

test('release naming', () => {
  const { release, apiForDate } = require('../server/lib/insights');
  assert.strictEqual(release(62).name, "Winter '25");
  assert.strictEqual(release(66).name, "Spring '26");
  assert.strictEqual(release(68).name, "Winter '27");
  assert(release(68).notesUrl.includes('release=264'));
  assert.strictEqual(apiForDate(new Date(2026, 11, 4)), 68);
  assert.strictEqual(apiForDate(new Date(2027, 2, 1)), 69);
});

test('word report round-trip', () => {
  const { readZip } = require('../server/lib/zip');
  const buf = require('../server/lib/docx').create({ title: 'T & <x>' }).heading('H').bullets(['a']).table([{ label: 'C', get: (r) => r }], ['v']).toBuffer();
  const xml = readZip(buf).read('word/document.xml').toString('utf8');
  assert(xml.includes('T &amp; &lt;x&gt;') && xml.includes('<w:tbl>'));
});

test('story sizing', () => {
  const docx = require('../server/lib/docx');
  const sizing = require('../server/tools/sizing');
  const saved = [];
  const ctx = { parsers: require('../server/lib/parsers'), store: { saveRun: (r) => { saved.push(r); return r; } } };
  const text = [
    'US-1 As a rep I want to add a new picklist field to Account',
    'US-2 As an admin I want to integrate orders from SAP through a REST API callout with an Apex batch retry and an LWC status screen',
    'Acceptance criteria', '- Given an order When it fails Then retry', '- Errors are logged',
  ].join('\n');
  const run = sizing.analyze(ctx, { text, velocity: 20 });
  assert.strictEqual(run.stories.length, 2);
  assert(run.stories[0].points <= 2, `config story ${run.stories[0].points}`);
  assert(run.stories[1].points >= 8, `integration story ${run.stories[1].points}`);
  assert.strictEqual(run.stories[1].acceptance.length, 2);
  sizing.report({ ...run, createdAt: new Date().toISOString() }, docx).toBuffer();
});

test('report builders', () => {
  const docx = require('../server/lib/docx');
  const { builders } = require('../server/lib/reports');
  const org = { alias: 'x', username: 'u@x', instanceUrl: 'https://x' };
  builders.readiness({ cloudName: 'Sales Cloud', org, createdAt: new Date().toISOString(), apiCalls: 1, summary: { score: 50, ready: 1, notReady: 1, blocked: 0, review: 0, manual: 0, sections: [{ section: 'S', total: 2, ready: 1 }] }, results: [{ section: 'S', title: 'A', readiness: 'ready', checks: [] }, { section: 'S', title: 'B', readiness: 'notReady', setupPath: 'Setup', checks: [{ status: 'fail', detail: 'off' }] }] }, docx).toBuffer();
  require('../server/tools/health').report({ org, apiVersion: '68.0', apiCalls: 3, createdAt: new Date().toISOString(), summary: { score: 70, ok: 1, warn: 1, fail: 0, error: 0 }, categories: [{ name: 'Security', score: 70, fail: 0, warn: 1 }], items: [{ title: 'A', status: 'warn', value: '1', detail: 'd', fix: 'f' }] }, docx).toBuffer();
});

test('registry: readiness only for Life Sciences', () => {
  assert.deepStrictEqual(reg.clouds.filter((c) => c.readiness).map((c) => c.id), ['lsc']);
  assert.deepStrictEqual(reg.integrations.map((i) => i.id), ['jira', 'sharepoint', 'github']);
});

test('donut png', () => {
  const png = require('../server/lib/png').donut({ value: 75, segments: [{ value: 3, color: '16A34A' }, { value: 1, color: 'DC2626' }] });
  assert.strictEqual(png.slice(1, 4).toString(), 'PNG');
  assert(png.length > 500);
});

test('word report with summary card', () => {
  const { readZip } = require('../server/lib/zip');
  const card = { headline: 'H', score: 80, scoreLabel: 'ready', color: '16A34A', segments: [{ label: 'Ready', value: 4, color: '16A34A' }], stats: [['Checks', 5]] };
  const zip = readZip(require('../server/lib/docx').create({ title: 'T', card }).heading('X').toBuffer());
  assert(zip.read('word/media/image1.png'), 'donut image embedded');
  assert(zip.read('word/_rels/document.xml.rels').toString().includes('media/image1.png'));
  assert(zip.read('[Content_Types].xml').toString().includes('image/png'));
});

test('html / pdf report', () => {
  const html = require('../server/lib/htmldoc').create({ title: 'T <b>', card: { score: 50, segments: [] } }).heading('H').kv([['a', 'b']]).table([{ label: 'C', get: (r) => r }], ['v']).toBuffer({ print: true }).toString();
  assert(html.includes('T &lt;b&gt;') && html.includes('<svg') && html.includes('print()'));
});

test('all report builders accept a card', () => {
  const { builders, cardOf, savingsOf } = require('../server/lib/reports');
  const docx = require('../server/lib/docx');
  const htmldoc = require('../server/lib/htmldoc');
  const org = { alias: 'x', username: 'u@x', instanceUrl: 'https://x' };
  const at = new Date().toISOString();
  const runs = {
    readiness: { kind: 'readiness', cloudName: 'LSC', catalogName: 'Doc', org, createdAt: at, apiCalls: 1, durationMs: 60000, summary: { total: 2, score: 50, ready: 1, notReady: 1, blocked: 0, review: 0, manual: 0, errors: 1, sections: [{ section: 'S', total: 2, ready: 1 }] }, errors: [{ item: 'B', check: 'c', message: 'boom' }], results: [{ section: 'S', title: 'A', readiness: 'ready', checks: [] }, { section: 'S', title: 'B', readiness: 'notReady', setupPath: 'Setup', checks: [{ status: 'error', detail: 'boom' }] }] },
    deploy: { kind: 'deploy', cloudName: 'LSC', org, createdAt: at, partial: true, summary: { total: 2, deployed: 1, failed: 1, skipped: 1, nowReady: 1, score: 60 }, items: [{ id: 'a', title: 'A', section: 'S', ok: true, messages: [{ ok: true, text: 'done' }] }, { id: 'b', title: 'B', section: 'S', ok: false, messages: [{ ok: false, text: 'no' }] }], skipped: [{ id: 'c', title: 'C', readiness: 'blocked', reason: 'Blocked' }] },
    'pd-steps': { kind: 'pd-steps', title: 'steps.xlsx vs x', fileName: 'steps.xlsx', org, createdAt: at, apiCalls: 4, durationMs: 30000,
      summary: { total: 3, verified: 1, failed: 1, partial: 0, manual: 1, error: 0, needsManual: 1, score: 33, checked: 2 },
      steps: [{ n: 1, section: 'S', text: 'Activate the flow', status: 'verified', statusLabel: 'Verified', targets: [{ status: 'pass', detail: 'Flow "A" exists and is active, as the step says.' }], manualNote: '' },
        { n: 2, section: 'S', text: 'Create Account.X__c', status: 'failed', statusLabel: 'Not found', targets: [{ status: 'missing', detail: 'Field "X__c" was not found on Account.' }], manualNote: '' },
        { n: 3, section: 'S', text: 'Get sign-off', status: 'manual', statusLabel: 'Verify manually', targets: [], manualNote: 'This is an action by a person.' }] },
    'compare-orgs': { kind: 'compare-orgs', org, target: org, createdAt: at, types: ['ApexClass'], summary: { total: 3, onlyInSource: 1, onlyInTarget: 1, both: 1, missingBoth: 0, same: 0, different: 1, mismatches: 3, matchScore: 0, score: 33 }, byType: [{ type: 'ApexClass', source: 2, target: 2, onlyInSource: 1, onlyInTarget: 1, both: 1, different: 1, same: 0, missingBoth: 0 }], rows: [{ type: 'ApexClass', name: 'A', status: 'onlyInSource' }, { type: 'ApexClass', name: 'B', status: 'onlyInTarget' }, { type: 'ApexClass', name: 'C', status: 'both', content: 'different', changes: 2, files: [{ file: 'classes/C.cls', kind: 'text', added: 1, removed: 1, hunk: [{ t: '-', n: 1, s: 'a' }, { t: '+', n: 1, s: 'b' }] }] }] },
  };
  for (const [kind, run] of Object.entries(runs)) {
    const card = cardOf(run);
    assert(card && typeof card.score === 'number', `${kind} card`);
    assert(savingsOf(run).pct >= 0, `${kind} savings`);
    builders[kind](run, { create: (o) => docx.create({ ...o, card }) }).toBuffer();
    builders[kind](run, { create: (o) => htmldoc.create({ ...o, card }) }).toBuffer();
  }
});

test('post-deployment steps are read from Excel and turned into lookups, and the rest stay manual', () => {
  const xlsx = require('../server/lib/xlsx');
  const pd = require('../server/engine/pdsteps');
  const rows = [
    [1, 'Activate the flow after deployment', 'Flow', 'Case_Escalation_Flow'],
    [2, 'Create field Account.Tier__c and add it to the layout', '', ''],
    [3, 'Assign permission set "Payments_Admin" to jane@acme.com', '', ''],
    [4, 'Load the reference data using Data Loader', '', ''],
    [5, 'Deactivate validation rule "Block_Old_Cases"', '', ''],
  ];
  const buf = xlsx.workbook([{ name: 'Steps', columns: ['Step No', 'Description', 'Type', 'Name'].map((label, i) => ({ label, width: 20, get: (r) => r[i] })), rows }]);
  const steps = pd.readSteps(parseFile('steps.xlsx', buf));
  assert.strictEqual(steps.length, 5);
  const plans = steps.map((s) => pd.plan(s));
  assert.deepStrictEqual(plans[0].targets.map((t) => t.kind), ['flow']);
  assert(plans[0].expectActive, 'activate means the flow must be active');
  assert.deepStrictEqual(plans[1].targets.map((t) => `${t.object}.${t.field}`), ['Account.Tier__c']);
  assert(plans[2].targets.some((t) => t.kind === 'assignment' && t.email === 'jane@acme.com'), 'assignment to a person is checked too');
  assert.strictEqual(plans[3].targets.length, 0, 'a data load has nothing to look up');
  assert(plans[4].expectInactive && plans[4].targets[0].kind === 'validationrule');
});

test('readiness document upload builds a catalog', () => {
  const { buildCatalog, TEMPLATE } = require('../server/engine/catalogBuilder');
  const base = loadCatalog('lsc', 'built-in');
  const csv = `${TEMPLATE}Org-wide features,Translation Workbench,Enable it,Setup > Translation Workbench,Turn on\r\n`;
  const { catalog, stats } = buildCatalog({ cloudId: 'lsc', name: 'new-readiness.csv', content: Buffer.from(csv).toString('base64'), base });
  assert.strictEqual(stats.found, 3);
  assert(stats.matched >= 2, `matched ${stats.matched}`);
  assert(catalog.items.find((i) => i.title === 'Translation Workbench').checks.some((c) => c.type !== 'manual'));
});

test('zip vs zip comparison', () => {
  const { writeZip } = require('../server/lib/zip');
  const store = require('../server/lib/store');
  const { compareFiles } = require('../server/engine/compare');
  const cls = (body) => `public class A {\n${body}\n}\n`;
  const mk = (name, files) => ({ name, content: writeZip(files.map(([n, d]) => ({ name: n, data: d }))).toString('base64') });
  const a = mk('before.zip', [['unpackaged/classes/A.cls', cls('x = 1;')], ['unpackaged/classes/Gone.cls', 'g'], ['unpackaged/objects/O.object', '<CustomObject><label>One</label></CustomObject>'], ['unpackaged/same.txt', 's']]);
  const b = mk('after.zip', [['force-app/main/default/classes/A.cls', cls('x = 2;')], ['force-app/main/default/classes/New.cls', 'n'], ['force-app/main/default/objects/O.object', '<CustomObject><label>Two</label></CustomObject>'], ['force-app/main/default/same.txt', 's']]);
  const saved = store.saveRun;
  store.saveRun = (r) => r;
  try {
    const r = compareFiles({ a, b });
    assert.strictEqual(r.mode, 'zip');
    assert.deepStrictEqual([r.summary.same, r.summary.changed, r.summary.onlyA, r.summary.onlyB], [1, 2, 1, 1]);
    assert.strictEqual(r.rows.find((x) => x.key === 'classes/A.cls').diff.kind, 'text');
    assert.strictEqual(r.rows.find((x) => x.key === 'objects/O.object').diff.kind, 'xml');
    assert.throws(() => compareFiles({ a, b: { name: 'x.xml', content: '' } }), /zip/i);
  } finally { store.saveRun = saved; }
});

test('content line diff', () => {
  const { lineDiff } = require('../server/engine/compare');
  const d = lineDiff('a\nb\nc', 'a\nB\nc\nd');
  assert.strictEqual(d.added, 2);
  assert.strictEqual(d.removed, 1);
});

test('names come from the Cursor account', () => {
  const { nameFromEmail, displayName } = require('../server/lib/auth');
  assert.strictEqual(nameFromEmail('shiva.rama.krishnan@pwc.com'), 'Shiva Rama Krishnan');
  assert.strictEqual(nameFromEmail('snagarajan029@pwc.com'), 'Snagarajan');
  assert.strictEqual(nameFromEmail('a_b-c+tag@x.io'), 'A B C');
  assert.strictEqual(displayName({ first: 'Shiva', last: 'N', email: 'x@y.com' }), 'Shiva N');
  assert.strictEqual(displayName({ email: 'jane.doe@y.com' }), 'Jane Doe');
  assert.strictEqual(displayName({}), 'Cursor user');
});

test('hosted access rules fail closed', () => {
  const { buildConfig, isAllowed, orgVisible } = require('../server/lib/auth');
  const local = buildConfig({});
  assert.strictEqual(local.hosted, false);
  assert.strictEqual(local.host, '127.0.0.1');
  assert.strictEqual(isAllowed('anyone@x.com', local), true);
  const open = buildConfig({ STRATOS_HOSTED: '1' });
  assert.strictEqual(open.hosted, true);
  assert.strictEqual(open.host, '0.0.0.0');
  assert.strictEqual(open.accessConfigured, false);
  assert.strictEqual(isAllowed('a@pwc.com', open), false);
  assert.strictEqual(buildConfig({ HOST: '10.1.2.3' }).hosted, true);
  assert.strictEqual(buildConfig({ HOST: 'localhost' }).hosted, false);
  const team = buildConfig({ STRATOS_HOSTED: 'true', STRATOS_ALLOWED_DOMAINS: '@PwC.com', STRATOS_ALLOWED_EMAILS: 'guest@other.com', STRATOS_ORGS: 'lsc, qa@x.com' });
  assert.strictEqual(team.accessConfigured, true);
  assert.strictEqual(isAllowed('Shiva@pwc.com', team), true);
  assert.strictEqual(isAllowed('guest@other.com', team), true);
  assert.strictEqual(isAllowed('a@pwc.com.evil.com', team), false);
  assert.strictEqual(isAllowed('a@evilpwc.com', team), false);
  assert.strictEqual(isAllowed('', team), false);
  assert.strictEqual(orgVisible({ alias: 'lsc', username: 'u@x.com' }, team), true);
  assert.strictEqual(orgVisible({ alias: null, username: 'qa@x.com' }, team), true);
  assert.strictEqual(orgVisible({ alias: 'prod', username: 'p@x.com' }, team), false);
  assert.strictEqual(orgVisible({ alias: 'prod', username: 'p@x.com' }, local), true);
});

test('sessions keep the Cursor key private', () => {
  const auth = require('../server/lib/auth');
  const s = auth.create({ email: 'a@b.com', first: 'Ann', last: 'Lee' }, 'secret-key');
  assert.strictEqual(auth.fromRequest({ headers: { cookie: `x=1; stratos_sid=${s.sid}` } }).email, 'a@b.com');
  assert.strictEqual(auth.fromRequest({ headers: { cookie: 'stratos_sid=nope' } }), null);
  assert.strictEqual(auth.fromRequest({ headers: {} }), null);
  const pub = auth.publicUser(s);
  assert.strictEqual(JSON.stringify(pub).includes('secret-key'), false);
  assert.strictEqual(pub.name, 'Ann Lee');
  assert(/HttpOnly/.test(auth.cookieFor({ headers: {}, socket: {} }, s.sid)));
  assert(/Secure/.test(auth.cookieFor({ headers: { 'x-forwarded-proto': 'https' }, socket: {} }, s.sid)));
  assert.strictEqual(auth.originOk({ headers: { host: 'a.com', origin: 'https://evil.com' } }), false);
  assert.strictEqual(auth.originOk({ headers: { host: 'a.com', origin: 'https://a.com' } }), true);
  assert.strictEqual(auth.userIdFor('A@B.com'), auth.userIdFor('a@b.com'));
});

test('a website hosted elsewhere can use this server only when its exact address is listed', () => {
  const auth = require('../server/lib/auth');
  const none = auth.buildConfig({});
  assert.deepStrictEqual(none.origins, []);
  const cfg = auth.buildConfig({ STRATOS_ALLOWED_ORIGINS: 'https://Stratos.vercel.app/, http://localhost:5173 nonsense ftp://x.com' });
  assert.deepStrictEqual(cfg.origins, ['https://stratos.vercel.app', 'http://localhost:5173']);
  const req = (origin, host = '127.0.0.1:4317') => ({ headers: { host, origin } });
  assert.strictEqual(auth.corsOrigin(req('https://stratos.vercel.app'), cfg), 'https://stratos.vercel.app');
  assert.strictEqual(auth.corsOrigin(req('https://evil.vercel.app'), cfg), null);
  assert.strictEqual(auth.corsOrigin(req('https://stratos.vercel.app.evil.com'), cfg), null);
  assert.strictEqual(auth.corsOrigin(req('https://stratos.vercel.app'), none), null);
  assert.strictEqual(auth.corsOrigin({ headers: { host: '127.0.0.1:4317' } }, cfg), null);
  assert.strictEqual(auth.originOk(req('https://stratos.vercel.app'), cfg), true);
  assert.strictEqual(auth.originOk(req('https://evil.vercel.app'), cfg), false);
  assert.strictEqual(auth.originOk(req('https://stratos.vercel.app'), none), false);
  const s = auth.create({ email: 'web@b.com', first: 'Web' });
  assert.strictEqual(auth.fromRequest({ headers: { authorization: `Bearer ${s.sid}` } }).email, 'web@b.com');
  assert.strictEqual(auth.fromRequest({ headers: { authorization: 'Bearer nope' } }), null);
});

test('each person gets a private workspace', () => {
  const ctx = require('../server/lib/context');
  const store = require('../server/lib/store');
  const a = { id: 'user-a', email: 'a@x.com', name: 'A' };
  const b = { id: 'user-b', email: 'b@x.com', name: 'B' };
  const run = ctx.run(a, () => store.saveRun({ kind: 'health', title: 'A run', summary: { score: 90 } }));
  assert.strictEqual(ctx.run(a, () => store.listRuns()).length, 1);
  assert.strictEqual(ctx.run(b, () => store.listRuns()).length, 0);
  assert.throws(() => ctx.run(b, () => store.getRun(run.id)), /not found/i);
  ctx.run(a, () => store.saveSettings({ connectedOrgs: ['a@org.com'] }));
  assert.deepStrictEqual(ctx.run(b, () => store.getSettings().connectedOrgs), []);
  assert.strictEqual(ctx.run(a, () => store.getSettings().connectedOrgs[0]), 'a@org.com');
  assert.strictEqual(ctx.run(a, () => store.userId()), 'user-a');
});

test('data saved before sign-in moves to the first user', () => {
  const store = require('../server/lib/store');
  const legacy = fs.mkdtempSync(path.join(os.tmpdir(), 'stratos-legacy-'));
  // adoptLegacyData only runs while no user folder exists, so exercise it on a fresh data dir in a child module scope.
  const code = `process.env.STRATOS_DATA_DIR=${JSON.stringify(legacy)};const fs=require('fs'),path=require('path');
    fs.mkdirSync(path.join(process.env.STRATOS_DATA_DIR,'runs'),{recursive:true});
    fs.writeFileSync(path.join(process.env.STRATOS_DATA_DIR,'runs','r1.json'),'{}');
    fs.writeFileSync(path.join(process.env.STRATOS_DATA_DIR,'settings.json'),'{"connectedOrgs":["x"]}');
    const s=require(${JSON.stringify(path.join(__dirname, '..', 'server', 'lib', 'store.js'))});
    const moved=s.adoptLegacyData('first');
    const again=s.adoptLegacyData('second');
    console.log(JSON.stringify({moved,again,run:fs.existsSync(path.join(process.env.STRATOS_DATA_DIR,'users','first','runs','r1.json')),old:fs.existsSync(path.join(process.env.STRATOS_DATA_DIR,'runs')),set:fs.existsSync(path.join(process.env.STRATOS_DATA_DIR,'users','first','settings.json'))}));`;
  const out = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }));
  fs.rmSync(legacy, { recursive: true, force: true });
  assert.deepStrictEqual(out, { moved: true, again: false, run: true, old: false, set: true });
  assert(store.DATA === TMP);
});

test('admin sign-in is off unless a password is configured', () => {
  const auth = require('../server/lib/auth');
  assert.strictEqual(auth.buildConfig({}).adminLogin, false);
  assert.strictEqual(auth.buildConfig({ STRATOS_HOSTED: '1', STRATOS_ALLOWED_DOMAINS: 'x.com' }).adminLogin, false);
  assert.strictEqual(auth.buildConfig({ STRATOS_ADMIN_PASSWORD: 'p' }).adminLogin, true);
  assert.throws(() => auth.adminLogin('', '127.0.0.1'), /switched off/);
});

test('SharePoint folder must be an existing, writable, absolute folder', () => {
  const sp = require('../server/lib/sharepoint');
  assert.strictEqual(sp.checkFolder('').ok, false);
  assert.strictEqual(sp.checkFolder('relative\\folder').ok, false);
  assert.strictEqual(sp.checkFolder(path.join(TMP, 'no-such-folder')).ok, false);
  assert.strictEqual(sp.checkFolder(TMP).ok, true);
  assert.strictEqual(fs.existsSync(path.join(TMP, '.stratos-write-check')), false, 'probe file is removed');
  assert.strictEqual(sp.safeName('Acme: Prod/Sandbox?'), 'Acme- Prod-Sandbox-');
});

test('Suggestions sheet: columns and header once, then only rows', () => {
  const sp = require('../server/lib/sharepoint');
  const dir = fs.mkdtempSync(path.join(TMP, 'sug-'));
  const rows = () => parseFile('s.xlsx', fs.readFileSync(path.join(dir, 'Stratos Suggestions.xlsx'))).sheets[0].rows;
  assert.strictEqual(sp.addToSheet(dir, [{ Date: 'd1', Name: 'Asha', Category: 'High Value', Suggestion: 'one' }]).created, true);
  assert.deepStrictEqual(rows(), [['Date', 'Name', 'Category', 'Suggestion'], ['d1', 'Asha', 'High Value', 'one']]);
  assert.strictEqual(sp.addToSheet(dir, [{ Date: 'd2', Name: 'Ben', Category: 'Nice to Have', Suggestion: 'two' }, { Date: 'd3', Name: 'Cy', Category: 'Good to Have', Suggestion: 'three' }]).created, false);
  assert.strictEqual(rows().length, 4, 'three rows under one header');
  assert.deepStrictEqual(rows()[0], ['Date', 'Name', 'Category', 'Suggestion'], 'header is not repeated');
  sp.addToSheet(dir, [{ Date: 'd4', Name: 'Di', Category: 'High Value', Suggestion: 'four', Page: '/pmd' }]); // a value with no column yet
  assert.deepStrictEqual(rows()[0], ['Date', 'Name', 'Category', 'Suggestion', 'Page']);
  assert.deepStrictEqual(rows()[4], ['d4', 'Di', 'High Value', 'four', '/pmd']);
  assert.deepStrictEqual(rows()[1], ['d1', 'Asha', 'High Value', 'one'], 'earlier rows are untouched');
  assert(sp.PURPOSES.suggestions, 'Suggestions is a choice when adding a folder');
  assert.deepStrictEqual(fs.readdirSync(dir), ['Stratos Suggestions.xlsx'], 'no temporary file is left behind');
});

test('SharePoint links map to synced folders, and a file is ready only once it has settled', () => {
  const sp = require('../server/lib/sharepoint');
  const root = path.join(TMP, 'OneDrive - Test');
  const pmd = path.join(root, 'AI Hub', 'PMD');
  const readiness = path.join(root, 'AI Hub', 'Readiness');
  fs.mkdirSync(pmd, { recursive: true });
  fs.mkdirSync(readiness, { recursive: true });
  const roots = [{ name: 'OneDrive - Test', path: root, url: 'https://t-my.sharepoint.com/personal/me_t_com/Documents/' }];

  // a plain address-bar link, and the long form that carries the folder in ?id=
  const plain = sp.linkToLocal('https://t-my.sharepoint.com/personal/me_t_com/Documents/AI%20Hub/PMD', roots);
  assert(plain.ok && plain.path === pmd, 'plain link');
  const long = sp.linkToLocal('https://t-my.sharepoint.com/personal/me_t_com/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fme_t_com%2FDocuments%2FAI%20Hub%2FPMD&view=0', roots);
  assert(long.ok && long.path === pmd, 'link with id');
  assert(!sp.linkToLocal('https://t-my.sharepoint.com/:f:/g/personal/me_t_com/abc123', roots).ok, 'sharing links hide the path');
  assert(/not inside any library synced/.test(sp.linkToLocal('https://other.sharepoint.com/sites/x/Shared Documents/a', roots).reason), 'unsynced library');
  assert(!sp.linkToLocal('https://t-my.sharepoint.com/personal/me_t_com/Documents/../elsewhere', roots).ok, 'no way out of the library');
  assert(!sp.linkToLocal('not a link', roots).ok);

  // which files Stratos may use
  const old = new Date(Date.now() - 120000);
  const put = (name, body, when) => { const f = path.join(readiness, name); fs.writeFileSync(f, body); if (when) fs.utimesSync(f, when, when); };
  put('LSC readiness.xlsx', 'data', old);
  put('notes.csv', 'a,b', old);
  put('~$LSC readiness.xlsx', 'lock', old);
  put('readme.txt', 'text', old);
  put('draft.docx', 'being saved');
  put('empty.csv', '', old);
  const s = sp.scanFolder(readiness, 'readiness');
  const by = (n) => s.files.find((f) => f.name === n).state;
  assert.strictEqual(by('LSC readiness.xlsx'), 'ready');
  assert.strictEqual(by('notes.csv'), 'ready');
  assert.strictEqual(by('~$LSC readiness.xlsx'), 'skipped');
  assert.strictEqual(by('readme.txt'), 'skipped');
  assert.strictEqual(by('draft.docx'), 'syncing');
  assert.strictEqual(by('empty.csv'), 'syncing');
  assert.strictEqual(s.ready, 2);
  assert.strictEqual(sp.scanFolder(readiness, 'pmd').ready, 0, 'a PMD folder only reads XML rulesets');

  // story sizing is a purpose of its own, and reading from a folder that is not connected says so
  assert.strictEqual(sp.scanFolder(readiness, 'sizing').ready, 2, 'story sizing reads the same document types');
  assert.throws(() => sp.readFile('not-connected'), /no longer connected/);

  // the folder picker never leaves the synced folders
  assert.throws(() => sp.browse(path.parse(process.cwd()).root), /only inside/i);
});

test('a missing tool says what is wrong, what needs it and how to install it', () => {
  const { fixFor } = require('../server/lib/connections');
  for (const id of ['sfcli', 'java', 'pmd', 'ai']) {
    const f = fixFor(id, { cli: null, java: null });
    assert(f.problem && f.problem.length > 20, `${id} problem`);
    assert(f.needsFor.length > 0, `${id} needsFor`);
    assert(f.steps.length >= 2, `${id} steps`);
    assert(f.commands.length >= 1, `${id} commands`);
  }
  // PMD tells the person what must come first.
  assert(fixFor('pmd', { cli: null, java: null }).steps.some((s) => /Salesforce CLI first/.test(s)));
  assert(fixFor('pmd', { cli: null, java: null }).steps.some((s) => /Java 11 or later first/.test(s)));
  assert(!fixFor('pmd', { cli: '2.0.0', java: { version: '17' } }).steps.some((s) => /first/.test(s)));
  assert.strictEqual(fixFor('unknown'), null);
});

test('company network certificate errors are explained', () => {
  const { explain } = require('../server/lib/netca');
  assert(/certificate/i.test(explain({ cause: { code: 'SELF_SIGNED_CERT_IN_CHAIN' } })));
  assert(/ENOTFOUND/.test(explain({ cause: { code: 'ENOTFOUND' } })));
  assert.strictEqual(explain(new Error('other')), null);
});

test('saved tokens are encrypted', () => {
  const secret = require('../server/lib/secret');
  const sealed = secret.seal('jira-token-123');
  assert(!sealed.includes('jira-token-123'));
  assert.strictEqual(secret.open(sealed), 'jira-token-123');
  assert.strictEqual(secret.open('v1:broken'), null);
});

test('test cases round-trip through Excel and CSV', () => {
  const qa = require('../server/tools/qa');
  const run = { kind: 'testcases', story: { key: 'ABC-1', title: 'Story', description: 'd' }, coverage: 'c', testCases: [qa.cleanCase({ id: 'TC-001', title: 'Create a case', type: 'positive', priority: 'high', steps: ['Open', 'Save'], expected: 'Saved' }, 0)] };
  const buf = qa.xlsx(run);
  const back = parseFile('t.xlsx', buf);
  assert.deepStrictEqual(back.sheets.map((s) => s.name), ['Test cases', 'Story']);
  const cases = qa.readCases({ parseFile }, 't.xlsx', buf);
  assert.strictEqual(cases.length, 1);
  assert.strictEqual(cases[0].title, 'Create a case');
  assert.strictEqual(cases[0].steps.length, 2);
  assert.strictEqual(cases[0].type, 'Positive');
  const csv = qa.readCases({ parseFile }, 'c.csv', Buffer.from('ID,Title,Steps,Expected result\nTC-1,"Login, then save",Open page,Works\n'));
  assert.strictEqual(csv[0].title, 'Login, then save');
  assert.deepStrictEqual(qa.parseJson('Sure:\n```json\n{"a":[1]}\n```'), { a: [1] });
});

test('deployment gate converts source format and refuses what it cannot convert', () => {
  const gate = require('../server/tools/gate');
  const { writeZip } = require('../server/lib/zip');
  const n = gate.normalise(writeZip([
    { name: 'force-app/main/default/classes/A.cls', data: 'public class A {}' }, { name: 'force-app/main/default/classes/A.cls-meta.xml', data: '<x/>' },
    { name: 'force-app/main/default/flows/F.flow-meta.xml', data: '<Flow/>' }, { name: 'force-app/main/default/lwc/c/c.js', data: 'x' },
  ]), '62.0');
  assert.deepStrictEqual(n.files.map((f) => f.name).sort(), ['classes/A.cls', 'classes/A.cls-meta.xml', 'flows/F.flow', 'lwc/c/c.js', 'package.xml']);
  assert.deepStrictEqual([...n.types.ApexClass], ['A']);
  const md = gate.normalise(writeZip([{ name: 'unpackaged/package.xml', data: '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>A</members><name>ApexClass</name></types><version>62.0</version></Package>' }, { name: 'unpackaged/classes/A.cls', data: 'x' }]), '62.0');
  assert.deepStrictEqual(md.files.map((f) => f.name).sort(), ['classes/A.cls', 'package.xml']);
  assert.throws(() => gate.normalise(writeZip([{ name: 'force-app/main/default/objects/Account/fields/X__c.field-meta.xml', data: '<x/>' }]), '62.0'), /convert/);
});

(async () => {
  const atest = async (name, fn) => { try { await fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); } };

  await atest('effort times come from Cursor, with built-in values as the fallback', async () => {
    const effort = require('../server/lib/effort');
    const ai = require('../server/lib/ai');
    const { savingsOf } = require('../server/lib/reports');
    const run = { kind: 'readiness', summary: { total: 20, review: 2 }, durationMs: 60000 };
    assert.strictEqual(effort.info().source, 'defaults');
    assert.strictEqual(effort.params('readiness').fromCursor, false);
    const before = savingsOf(run);
    assert(before.manualMin[1] <= 480, 'one piece of work is capped at a working day');
    // unusable values are dropped, valid ones kept
    const clean = effort.sanitize({ readiness: { perItem: [3, 6], fixed: [10, 20], knee: 40, tail: 0.3, note: 'x' }, health: { perItem: [999, 1] }, nonsense: { perItem: [1, 2] } });
    assert(clean.readiness && !clean.health && !clean.nonsense);
    // a nonsense answer is refused and the defaults stay
    const realAsk = ai.ask;
    try {
      ai.ask = async () => ({ text: 'I cannot help with that', model: 'm' });
      await assert.rejects(() => effort.calibrate(), /usable numbers/);
      assert.strictEqual(effort.info().source, 'defaults');
      await effort.ensureCalibrated(); // tried a moment ago: stays quiet and never throws
      // a good answer is saved and used
      ai.ask = async () => ({ text: 'Here you go:\n```json\n' + JSON.stringify({ readiness: { perItem: [6, 12], fixed: [20, 30], knee: 40, tail: 0.3, note: 'slow checks' } }) + '\n```', model: 'test-model' });
      const info = await effort.calibrate();
      assert.strictEqual(info.source, 'cursor');
      assert.strictEqual(info.model, 'test-model');
      assert.strictEqual(effort.params('readiness').fromCursor, true);
      assert.deepStrictEqual(effort.params('readiness').per, [6, 12]);
      const after = savingsOf(run);
      assert(after.manualMin[0] > before.manualMin[0], 'Cursor said it takes longer, so the saving grows');
      assert(/Cursor/.test(after.basis || ''), 'basis says Cursor estimated it');
    } finally { ai.ask = realAsk; }
  });

  await atest('email sign-in: company address, own workspace, no AI, no admin console', async () => {
    const auth = require('../server/lib/auth');
    const ai = require('../server/lib/ai');
    const ctx = require('../server/lib/context');
    assert.throws(() => auth.guestLogin('', auth.buildConfig({})), /company email/);
    assert.throws(() => auth.guestLogin('person@gmail.com', auth.buildConfig({})), /company email/);
    const g = auth.guestLogin('guest.one@pwc.com', auth.buildConfig({}));
    assert.strictEqual(g.guest, true);
    assert.strictEqual(g.email, 'guest.one@pwc.com');
    assert.strictEqual(g.apiKey, null);
    assert.strictEqual(auth.publicUser(g).guest, true);
    assert.strictEqual(auth.publicUser(g).profile, 'Email');
    assert.strictEqual(auth.canUseAdminConsole(g), false);
    assert.notStrictEqual(g.id, auth.guestLogin('guest.two@pwc.com', auth.buildConfig({})).id);
    assert.throws(() => auth.guestLogin('person@gmail.com', auth.buildConfig({ STRATOS_HOSTED: '1', STRATOS_ALLOWED_DOMAINS: 'pwc.com' })), /company email/);
    assert.strictEqual(auth.guestLogin('guest.one@pwc.com', auth.buildConfig({ STRATOS_HOSTED: '1', STRATOS_ALLOWED_DOMAINS: 'pwc.com' })).email, 'guest.one@pwc.com');
    assert.notStrictEqual(g.id, auth.create({ email: 'someone@x.com' }).id);
    const signins = require('../server/lib/signins');
    const xlsx = require('../server/lib/xlsx');
    const parsers = require('../server/lib/parsers');
    const header = { 'S.No': 1, Name: 'Shiva', Email: 'shiva@pwc.com', 'LoginType (Cursor or Email)': 'Cursor', FirstLoginDateTime: '', LastLoginDateTime: '', Profile: 'Admin', Status: 'Active' };
    let book = xlsx.createSheet([header], 'Users');
    book = signins.upsertWorkbook(book, { name: 'Shiva', email: 'Shiva@pwc.com', loginType: 'Cursor', profile: 'Developer', when: '2026-12-11 12:00:00' });
    book = signins.upsertWorkbook(book, { name: 'Shiva', email: 'shiva@pwc.com', loginType: 'Email', profile: 'Developer', when: '2026-12-11 12:05:00' });
    const rows = parsers.parseFile('Users.xlsx', book).sheets[0].rows;
    assert.strictEqual(rows.length, 3);
    assert.strictEqual(rows[1][5], '2026-12-11 12:00:00');
    assert.strictEqual(rows[1][6], 'Admin');
    assert.strictEqual(rows[2][2], 'shiva@pwc.com');
    assert.strictEqual(rows[2][3], 'Email');
    // The profile comes straight from the sheet row (used when the login flow gives no answer).
    assert.strictEqual(signins.profileIn(book, 'Shiva@PwC.com'), 'Admin');
    assert.strictEqual(signins.profileIn(book, 'someone.else@pwc.com'), '');
    // The assistant says what to do instead of using whatever Cursor sign-in this computer has.
    const st = await ctx.run(g, () => ai.status());
    assert.strictEqual(st.connected, false);
    assert.strictEqual(st.guest, true);
    await assert.rejects(ctx.run(g, () => ai.chat({ message: 'hi' }, () => {})), (e) => e.code === 'cursor' && /Sign in with Cursor/.test(e.message));
    assert.deepStrictEqual(await ctx.run(g, () => ai.models()), []);
  });

  await atest('assistant reads org data through a read-only marker', async () => {
    const sf = require('../server/lib/sf');
    const ai = require('../server/lib/ai');
    const was = { getConn: sf.getConn, query: sf.query, describe: sf.describe };
    let ran = '';
    sf.getConn = async () => ({ alias: 'dev', username: 'u@x' });
    sf.query = async (c, q) => { ran = q; return [{ attributes: { type: 'Opportunity' }, Id: '006', Name: 'Big deal', StageName: 'Closed Won' }]; };
    sf.describe = async () => ({ name: 'Opportunity', fields: [{ name: 'StageName', type: 'picklist' }, { name: 'AccountId', type: 'reference', referenceTo: ['Account'] }] });
    try {
      let shown = '';
      const hold = ai.holdTools((t) => { shown += t; });
      ['Let me look. [[so', 'ql: SELECT Id FROM Opportunity WHERE StageName = \'Closed Won\']] ', 'Done [[next: a | b]]'].forEach((p) => hold.push(p));
      hold.flush();
      assert.strictEqual(shown, 'Let me look.  Done [[next: a | b]]');
      const r = await ai.runTool('dev', 'soql', "SELECT Id, Name FROM Opportunity WHERE StageName = 'Closed Won'");
      assert.ok(/LIMIT 50/.test(ran) && /Big deal/.test(r) && !/attributes/.test(r));
      assert.ok(/Only a single read-only/.test(await ai.runTool('dev', 'soql', 'DELETE FROM Opportunity')));
      assert.ok(/Only a single/.test(await ai.runTool('dev', 'soql', 'SELECT Id FROM Account; SELECT Id FROM User')));
      assert.ok(/AccountId \(reference to Account\)/.test(await ai.runTool('dev', 'describe', 'Opportunity')));
      assert.ok(/connect an org/.test(await ai.runTool('', 'soql', 'SELECT Id FROM Account')));
    } finally { Object.assign(sf, was); }
  });

  await atest('sign-in prerequisite checks answer instead of throwing', async () => {
    const precheck = require('../server/lib/precheck');
    assert.deepStrictEqual([...precheck.STEPS].sort(), ['cursor', 'java', 'node', 'pmd', 'sdk', 'setup', 'sfcli', 'storage']);
    const unknown = await precheck.run('nope');
    assert.strictEqual(unknown.ok, false);
    assert.strictEqual((await precheck.run('constructor')).ok, false, 'inherited names are not checks');
    const node = await precheck.run('node');
    assert.strictEqual(node.ok, true);
    assert.strictEqual(node.level, 'ok');
    assert((await precheck.run('storage')).ok, 'the data folder can be written to');
    for (const id of precheck.STEPS) {
      const r = await precheck.run(id, { tools: {} });
      assert.strictEqual(r.id, id);
      assert(['ok', 'warn', 'fail'].includes(r.level), `${id} has a level`);
      assert(r.detail && r.detail.length > 3, `${id} says what it found`);
      if (!r.ok) assert(r.fix && r.fix.steps && r.fix.steps.length, `${id} says what to do when it is not fine`);
    }
    // Java and PMD are recommended: missing is a warning, never a failure.
    assert.strictEqual((await precheck.run('java', { tools: {} })).level, 'warn');
  });
  await atest('jobs save every step and stay private', async () => {
    const jobs = require('../server/lib/jobs');
    const ctx = require('../server/lib/context');
    const store = require('../server/lib/store');
    jobs.register('demo', {
      steps: [
        { id: 'one', label: 'One', run: async (job, step, h) => { h.progress(50, 'half'); h.keep({ seen: true }); return { status: 'passed', detail: 'done one' }; } },
        { id: 'two', label: 'Two', stopOnFail: true, run: async () => ({ status: 'failed', detail: 'boom' }) },
        { id: 'three', label: 'Three', run: async () => ({ status: 'passed' }) },
      ],
      finish: async (job) => ({ runId: store.saveRun({ kind: 'demo', title: 'demo', summary: { seen: job.state.seen } }).id, outcome: { label: 'ok' } }),
    });
    const a = { id: 'job-user-a', name: 'A' };
    const job = ctx.run(a, () => jobs.create('demo', { title: 'Demo', input: { x: 1 }, files: { upload: Buffer.from('zip') } }));
    let j;
    for (let i = 0; i < 50; i++) { j = ctx.run(a, () => jobs.get(job.id)); if (j.status !== 'running') break; await new Promise((r) => setTimeout(r, 20)); }
    assert.strictEqual(j.status, 'done');
    assert.deepStrictEqual(j.steps.map((s) => s.status), ['passed', 'failed', 'skipped']);
    assert.strictEqual(j.state.seen, true);
    assert(j.runId);
    assert.throws(() => ctx.run({ id: 'job-user-b' }, () => jobs.get(job.id)), /not found/i);
    assert.strictEqual(ctx.run({ id: 'job-user-b' }, () => jobs.list()).length, 0);
    assert(fs.existsSync(ctx.run(a, () => jobs.attachment(job.id, 'upload'))));
    // Helper files that sit next to a job (fix results, odd records) must not break the job list.
    fs.writeFileSync(ctx.run(a, () => jobs.attachment(job.id, 'fix0.json')), JSON.stringify({ file: 'A.cls', status: 'fixed' }));
    fs.writeFileSync(ctx.run(a, () => jobs.attachment('odd', 'json')), JSON.stringify({ id: 'odd', kind: 'demo', status: 'done' }));
    const listed = ctx.run(a, () => { jobs.resumeAll(); return jobs.list(); });
    assert(listed.some((x) => x.id === job.id) && listed.every((x) => Array.isArray(x.steps)), 'job list survives records without steps');
    assert.deepStrictEqual(ctx.run(a, () => jobs.get('odd')).steps, []);
  });
  await atest('profiles: the users sheet decides Admin, everyone else is Developer, and only Admin reaches the Admin Console', async () => {
    const flows = require('../server/lib/flows');
    const auth = require('../server/lib/auth');
    const cons = require('../server/lib/adminAccess');
    const ctx = require('../server/lib/context');
    assert.strictEqual(flows.profileFrom({ profile: 'Admin' }), 'Admin');
    assert.strictEqual(flows.profileFrom({ Profile: ' admin ' }), 'Admin');
    assert.strictEqual(flows.profileFrom({ profile: 'Developer' }), 'Developer');
    assert.strictEqual(flows.profileFrom({ profile: 'User' }), 'Developer');
    assert.strictEqual(flows.profileFrom({}), null);
    assert.strictEqual(flows.profileFrom(null), null);

    // The flow is faked here: no request leaves this computer and no sheet is touched.
    const realFetch = global.fetch;
    process.env.STRATOS_LOGIN_FLOW_URL = 'https://flow.invalid/login';
    const calls = [];
    const reply = (obj) => ({ ok: true, status: 200, text: async () => (obj === null ? '' : JSON.stringify(obj)) });
    let answer = reply({ profile: 'Admin' });
    global.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); if (answer instanceof Error) throw answer; return answer; };
    try {
      const ann = await flows.recordLogin({ name: 'Ann', email: 'Ann@Example.com' });
      assert.strictEqual(ann.profile, 'Admin');
      assert.strictEqual(ann.source, 'sheet');
      assert.strictEqual(calls[0].url, 'https://flow.invalid/login');
      assert.strictEqual(calls[0].body.email, 'ann@example.com', 'the email is sent in lower case so the sheet lookup matches');
      assert.strictEqual(calls[0].body.profile, 'Developer', 'a person with no row yet is added as Developer');

      answer = reply({ profile: 'Developer' });
      assert.strictEqual((await flows.recordLogin({ name: 'Bob', email: 'bob@example.com' })).profile, 'Developer');

      answer = new Error('network down'); // the sheet cannot be reached
      const again = await flows.recordLogin({ email: 'ann@example.com' });
      assert.strictEqual(again.profile, 'Admin', 'the last answer from the sheet is kept for a day');
      assert.strictEqual(again.source, 'remembered');
      const stranger = await flows.recordLogin({ email: 'new@example.com' });
      assert.strictEqual(stranger.profile, 'Developer');
      assert.strictEqual(stranger.source, 'default');

      answer = reply(null); // a flow without a Response step answers with nothing
      assert.strictEqual((await flows.recordLogin({ email: 'ann@example.com' })).profile, 'Admin');

      answer = reply({ profile: 'Developer' }); // the owner changes Ann back to Developer in the sheet
      assert.strictEqual((await flows.recordLogin({ email: 'ann@example.com' })).profile, 'Developer');
      answer = new Error('network down');
      assert.strictEqual((await flows.recordLogin({ email: 'ann@example.com' })).profile, 'Developer', 'the demotion is what gets remembered');

      const before = calls.length;
      assert.strictEqual((await flows.recordLogin({ name: 'No email' })).profile, 'Developer');
      assert.strictEqual(calls.length, before, 'nothing is sent for a person without an email');
    } finally {
      global.fetch = realFetch;
      delete process.env.STRATOS_LOGIN_FLOW_URL;
    }

    assert.strictEqual(auth.publicUser({ id: 'u', profile: 'Admin' }).profile, 'Admin');
    assert.strictEqual(auth.publicUser({ id: 'u' }).profile, 'Developer');
    const refused = (user) => assert.throws(() => ctx.run(user, () => cons.assertAdmin()), (e) => e.status === 403 && /marked Admin/.test(e.message));
    // Only people whose row in the users sheet says Admin may open the console. Nobody else, not even without the old switch.
    delete process.env.STRATOS_ADMIN_GATE;
    refused({ id: 'x', profile: 'Developer' });
    refused({ id: 'x' });
    refused({ id: 'x', admin: true }); // the password sign-in is not a profile
    refused({ id: 'x', guest: true, profile: 'Email' }); // an email sign-in with no Admin row
    refused({ id: 'x', guest: true, sheetProfile: 'Developer' });
    refused(null);
    ctx.run({ id: 'x', profile: 'Admin' }, () => cons.assertAdmin());
    ctx.run({ id: 'x', guest: true, profile: 'Email', sheetProfile: 'Admin' }, () => cons.assertAdmin()); // email sign-in, row says Admin
    assert.strictEqual(auth.canUseAdminConsole({ id: 'x', profile: 'Developer' }), false);
    assert.strictEqual(auth.canUseAdminConsole({ id: 'x', profile: 'Admin' }), true);
  });
  await atest('automatic updates: a Git copy sees a newer version, keeps hand edits as a patch, and pulls the update', async () => {
    const upd = require('../server/lib/update');
    const { execFileSync } = require('child_process');
    const g = (args, cwd) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
    const root = fs.mkdtempSync(path.join(TMP, 'update-'));
    const bare = path.join(root, 'origin.git');
    const work = path.join(root, 'work');
    const copy = path.join(root, 'copy');
    g(['init', '--bare', '-b', 'main', bare]);
    g(['init', '-b', 'main', work]);
    g(['config', 'user.email', 'test@example.com'], work);
    g(['config', 'user.name', 'Test'], work);
    fs.writeFileSync(path.join(work, 'README.md'), 'one\n');
    g(['add', '-A'], work);
    g(['commit', '-m', 'first'], work);
    g(['remote', 'add', 'origin', bare], work);
    g(['push', '-u', 'origin', 'main'], work);
    g(['clone', '-q', bare, copy]);

    fs.writeFileSync(path.join(work, 'README.md'), 'two\n');
    g(['commit', '-am', 'second change'], work);
    g(['push', 'origin', 'main'], work);

    let s = await upd.status({ root: copy, fresh: true });
    assert.strictEqual(s.supported, true);
    assert.strictEqual(s.checked, true);
    assert.strictEqual(s.behind, 1);
    assert.strictEqual(s.canUpdate, true);
    assert.deepStrictEqual(s.changes, ['second change']);

    fs.writeFileSync(path.join(copy, 'README.md'), 'edited by hand\n');
    s = await upd.status({ root: copy, fresh: true });
    // Hand edits do not block the update: they are listed, saved as a patch, undone, and the update goes through.
    assert.strictEqual(s.canUpdate, true);
    assert.deepStrictEqual(s.handEdits, ['README.md']);

    const r = upd.runUpdate(copy);
    assert.strictEqual(g(['rev-parse', 'HEAD'], copy), g(['rev-parse', 'main'], bare));
    // Git on Windows may write CRLF line endings, so compare the text without them.
    assert.strictEqual(fs.readFileSync(path.join(copy, 'README.md'), 'utf8').replace(/\r\n/g, '\n'), 'two\n');
    assert.strictEqual(r.changed, 1);
    const saved = fs.readdirSync(path.join(copy, 'data', 'system', 'hand-changes'));
    assert.strictEqual(saved.length, 1, 'the hand edit is kept as a patch');
    assert.match(fs.readFileSync(path.join(copy, 'data', 'system', 'hand-changes', saved[0]), 'utf8'), /edited by hand/);
    s = await upd.status({ root: copy, fresh: true });
    assert.strictEqual(s.available, false);

    const plain = path.join(root, 'plain');
    fs.mkdirSync(plain);
    const notGit = await upd.status({ root: plain, fresh: true });
    assert.strictEqual(notGit.supported, false);
  });
  await atest('one-time setup check: a hosted server needs none, and a local copy says what is missing', async () => {
    const precheck = require('../server/lib/precheck');
    const auth = require('../server/lib/auth');
    assert.ok(precheck.STEPS.includes('setup'));
    const was = auth.config.hosted;
    auth.config.hosted = true;
    try {
      const r = await precheck.run('setup');
      assert.strictEqual(r.ok, true);
      assert.match(r.detail, /administrator/);
    } finally { auth.config.hosted = was; }
    const local = await precheck.run('setup');
    assert.strictEqual(local.id, 'setup');
    assert.ok(local.level === 'ok' || (local.level === 'warn' && local.fix && local.fix.steps.length > 0));
  });
  await atest('website and repository settings: addresses are checked, the website applies at once and survives a restart', async () => {
    const hosting = require('../server/lib/hosting');
    const auth = require('../server/lib/auth');
    const { execFileSync } = require('child_process');
    const before = auth.config.origins;
    assert.strictEqual(hosting.websiteOf('https://Stratos-SCC.vercel.app/some/page?x=1'), 'https://stratos-scc.vercel.app');
    assert.strictEqual(hosting.websiteOf('http://localhost:5173'), 'http://localhost:5173');
    assert.throws(() => hosting.websiteOf('http://example.com'), /must start with https/);
    assert.throws(() => hosting.websiteOf('not a site'), /Enter the website/);
    assert.strictEqual(hosting.repoOf('https://github.com/o/r.git/'), 'https://github.com/o/r.git');
    assert.throws(() => hosting.repoOf('https://user:pass@github.com/o/r.git'), /must not contain a username/);
    assert.throws(() => hosting.repoOf('git@github.com:o/r.git'), /must start with https/);

    const s = await hosting.save({ website: 'https://new-host.example.com/' }, { verify: false });
    assert.deepStrictEqual(s.websites, ['https://new-host.example.com']);
    assert.strictEqual(auth.config.origins[0], 'https://new-host.example.com');
    auth.config.origins = ['https://old-host.example.com']; // as if the server had just started with the old setting
    hosting.applyAtStartup();
    // The saved website is added to the trusted list; the one it was started with stays trusted too.
    assert.deepStrictEqual(auth.config.origins, ['https://new-host.example.com', 'https://old-host.example.com']);

    const repoDir = fs.mkdtempSync(path.join(TMP, 'hosting-'));
    execFileSync('git', ['init', '-q', repoDir]);
    await hosting.setRepo('https://example.com/o/r.git', { root: repoDir, verify: false });
    await hosting.setRepo('https://example.com/o/second.git', { root: repoDir, verify: false });
    assert.strictEqual(execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: repoDir }).toString().trim(), 'https://example.com/o/second.git');
    auth.config.origins = before;
  });
  await atest('setup files: made from the saved repository, website and sheet path, and out of date once one of them changes', async () => {
    const hosting = require('../server/lib/hosting');
    const auth = require('../server/lib/auth');
    const { execFileSync } = require('child_process');
    const before = auth.config.origins;
    assert.strictEqual(hosting.sheetFolderOf('AI Hub/Login Users/Users.xlsx'), 'AI Hub\\Login Users\\Users.xlsx');
    assert.strictEqual(hosting.sheetFolderOf(''), '');
    assert.throws(() => hosting.sheetFolderOf('..\\secret\\Users.xlsx'), /Use only letters/);
    assert.throws(() => hosting.sheetFolderOf('Login Users\\a&b\\Users.xlsx'), /Use only letters/);
    assert.throws(() => hosting.sheetFolderOf('Login Users\\Users.txt'), /must end with the workbook name/);

    const dir = fs.mkdtempSync(path.join(TMP, 'setupfiles-'));
    execFileSync('git', ['init', '-q', dir]);
    await hosting.save({ website: 'https://files-host.example.com', sheetFolder: 'Team Hub\\Logins\\Users.xlsx' }, { root: dir, verify: false });
    await assert.rejects(hosting.generateSetupFiles({ root: dir }), /Save a Git repository first/);
    await hosting.setRepo('https://example.com/o/stratos.git', { root: dir, verify: false });
    const r = await hosting.generateSetupFiles({ root: dir });
    assert.deepStrictEqual(r.files.map((f) => f.name), ['Stratos-Setup.cmd', 'Stratos-Apply-Changes.cmd']);
    for (const f of r.files) {
      assert.ok(f.text.includes('https://example.com/o/stratos.git'), `${f.name} has the repository`);
      assert.ok(f.text.includes('https://files-host.example.com'), `${f.name} has the website`);
      assert.ok(f.text.includes('Team Hub\\Logins\\Users.xlsx'), `${f.name} has the OneDrive path`);
      assert.ok(!/__(REPO|WEBSITE|SHEET)__/.test(f.text), `${f.name} has nothing left to fill in`);
      assert.ok(!/(^|[^\r])\n/.test(f.text), `${f.name} uses Windows line endings`);
    }
    assert.match(r.files[1].text, /git remote set-url origin/);
    assert.match(r.files[1].text, /scripts\\apply-settings\.js/);
    let st = await hosting.status(dir);
    assert.strictEqual(st.setupFiles.stale, false);
    assert.strictEqual(st.setupFiles.never, false);
    await hosting.save({ sheetFolder: 'Team Hub\\Moved\\Users.xlsx' }, { root: dir, verify: false });
    st = await hosting.status(dir);
    assert.strictEqual(st.setupFiles.stale, true, 'a new sheet path makes the files out of date');
    await hosting.generateSetupFiles({ root: dir });
    st = await hosting.status(dir);
    assert.strictEqual(st.setupFiles.stale, false);
    await hosting.save({ signInSheet: 'https://example.sharepoint.com/sites/x/Users.xlsx' }, { root: dir, verify: false });
    assert.strictEqual((await hosting.status(dir)).setupFiles.stale, true, 'a new sheet link makes the files out of date');
    assert.ok(require('../server/lib/signins').workbookPaths, 'the saved path is read by the sign-in writer');
    await hosting.save({ sheetFolder: '', signInSheet: '' }, { root: dir, verify: false });
    auth.config.origins = before;
  });
  const tools = require('./selftest-tools');
  await tools.done();
  failures += tools.failures();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(failures ? `\n${failures} test(s) failed` : '\nAll tests passed');
  process.exit(failures ? 1 : 0);
})();
