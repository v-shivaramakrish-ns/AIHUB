'use strict';
// Fast checks for the pure parts of the XML generator, Impact analysis, Code review and Know your org.
// Runs on its own (node scripts/selftest-tools.js) and as part of scripts/selftest.js.
const assert = require('assert');
const pkg = require('../server/lib/pkgxml');

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); } };
const find = (r, type) => (r.types.find((t) => t.name === type) || { members: [] }).members;

test('xml generator: builds a package.xml from a typed list, paths and grid rows', () => {
  const r = pkg.create({ text: [
    'ApexClass: AccountService, AccountSelector', 'Account.Tier__c', 'classes/InvoiceService.cls',
    'force-app/main/default/objects/Case/fields/Reason__c.field-meta.xml', 'lwc/accountSwitch/accountSwitch.js', 'Flow.Case_Router',
    'Invoice__c', 'mystery', 'AccountSwitchCtrl    ApexClass', 'labels/CustomLabels.labels-meta.xml',
  ].join('\n') });
  assert.strictEqual(r.status, 'created');
  assert.deepStrictEqual(find(r, 'ApexClass'), ['AccountSelector', 'AccountService', 'AccountSwitchCtrl', 'InvoiceService']);
  assert.deepStrictEqual(find(r, 'CustomField'), ['Account.Tier__c', 'Case.Reason__c']);
  assert.deepStrictEqual(find(r, 'LightningComponentBundle'), ['accountSwitch']);
  assert.deepStrictEqual(find(r, 'Flow'), ['Case_Router']);
  assert.deepStrictEqual(find(r, 'CustomObject'), ['Invoice__c']);
  assert.deepStrictEqual(find(r, 'CustomLabels'), ['CustomLabels']);
  assert.deepStrictEqual(r.unknown, ['mystery']);
  assert.ok(pkg.check(r.xml).ok, 'the generated XML is well formed');
});

test('xml generator: a clean package.xml comes back as all good, unchanged', () => {
  const good = pkg.build(new Map([['ApexClass', new Set(['A', 'B'])], ['CustomField', new Set(['Account.X__c'])]]), '62.0');
  const r = pkg.repair(good);
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.xml, good);
  assert.strictEqual(r.componentCount, 3);
});

test('xml generator: a broken package.xml is fixed and every fix is listed', () => {
  const broken = '<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n<types><members>A.cls</members><members>A</members><name>apexclass</name>\n<types><members>Account.Tier__c</members><name>CustomObject</name></types>\n<version>62</version>\n</Package>';
  const r = pkg.repair(broken);
  assert.strictEqual(r.status, 'fixed');
  assert.ok(r.syntaxErrors.some((e) => /declaration/.test(e)), 'missing declaration reported');
  assert.ok(r.syntaxErrors.some((e) => /never closed|closed by/.test(e)), 'unclosed <types> reported');
  assert.ok(r.changes.some((c) => /corrected to ApexClass/.test(c)));
  assert.ok(r.changes.some((c) => /moved from CustomObject to CustomField/.test(c)));
  assert.ok(r.changes.some((c) => /duplicate/.test(c)));
  assert.deepStrictEqual(find(r, 'ApexClass'), ['A']);
  assert.deepStrictEqual(find(r, 'CustomField'), ['Account.Tier__c']);
  assert.strictEqual(r.version, '62.0');
  assert.ok(pkg.check(r.xml).ok, 'the repaired XML is well formed');
});

test('xml generator: unescaped & and a missing </Package> are syntax errors', () => {
  const r = pkg.repair('<?xml version="1.0"?><Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>A_B</members><name>ApexClass</name></types><version>62.0</version>');
  assert.strictEqual(r.status, 'fixed');
  assert.ok(r.syntaxErrors.some((e) => /Package> opened/.test(e)));
  assert.ok(pkg.check('<?xml version="1.0"?><Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>A & B</members></types></Package>').errors.some((e) => /&/.test(e)));
  assert.strictEqual(pkg.repair('just words').status, 'error');
});

test('impact analysis: finds Apex, field, label and LWC references with the feature header above them', () => {
  const scan = require('../server/tools/impact/scan');
  const comps = [{ type: 'ApexClass', name: 'AccountService' }, { type: 'CustomField', name: 'Account.Tier__c' }, { type: 'CustomLabel', name: 'Switch_Msg' }, { type: 'LightningComponentBundle', name: 'accountSwitch' }];
  const m = scan.buildMatcher(comps);
  const text = [
    'public with sharing class AccountSwitchCtrl {',
    '  /* SF-323 Account Switch */',
    '  public static void run() {',
    '    AccountService.go();',
    '    Account a = [SELECT Tier__c FROM Account LIMIT 1];',
    '    String s = Label.Switch_Msg;',
    '  }',
    '}',
  ].join('\n');
  const feats = scan.featuresOf(text).features;
  assert.deepStrictEqual(feats.map((f) => [f.key, f.title]), [['SF-323', 'Account Switch']]);
  const hits = scan.search(m, comps, { type: 'ApexClass', name: 'AccountSwitchCtrl', text, base: 1 }, feats);
  const by = (i) => hits.find((h) => h.comp === i);
  assert.ok(by(0) && by(0).line === 4 && by(0).feature === 'SF-323', 'Apex class reference on line 4 under SF-323');
  assert.ok(by(1) && by(1).confidence === 'exact', 'the field is exact because Account is named');
  assert.ok(by(2), 'custom label reference');
  const other = scan.search(m, comps, { type: 'ApexClass', name: 'Other', text: 'x.Tier__c = 1;', base: 1 }, []);
  assert.strictEqual(other[0].confidence, 'possible', 'a field without its object is only possible');
  const lwc = scan.search(m, comps, { type: 'LightningComponentBundle', name: 'parent', text: '<template><c-account-switch></c-account-switch></template>', base: 1 }, []);
  assert.ok(lwc.some((h) => h.comp === 3), 'LWC used by its kebab-case tag');
  const lead = scan.search(m, comps, { type: 'CustomField', name: 'Lead.Tier__c', object: 'Lead', text: '<fullName>Tier__c</fullName>', base: 1 }, []);
  assert.ok(!lead.some((h) => h.comp === 1), 'a same-named field on another object is not a reference');
  const layout = scan.search(m, comps, { type: 'Layout', name: 'Lead-Lead Layout', text: '<field>Tier__c</field>', base: 1 }, []);
  assert.ok(!layout.some((h) => h.comp === 1), 'a layout of another object is not a reference');
  const formula = scan.search(m, comps, { type: 'CustomField', name: 'Contact.T__c', object: 'Contact', text: '<formula>Parent__r.Tier__c</formula>', base: 1 }, []);
  assert.ok(formula.some((h) => h.comp === 1 && h.confidence === 'possible'), 'a relationship path on another object stays possible');
  const self = scan.search(m, comps, { type: 'ApexClass', name: 'AccountService', text: 'public class AccountService {}', base: 1 }, []);
  assert.ok(!self.some((h) => h.comp === 0), 'a component never references itself');
});

test('code review: Stratos rules find governor limit, practice and naming issues, but not in comments', () => {
  const rules = require('../server/tools/pmd/rules');
  const src = [
    'public class acctHelper {',
    '  // for (Account a : accs) { insert a; }',
    '  public static void run(List<Account> accs) {',
    '    for (Account a : accs) {',
    '      Contact c = [SELECT Id FROM Contact WHERE AccountId = :a.Id];',
    '      update a;',
    '    }',
    "    Id x = '001000000000001AAA';",
    '    try { run(null); } catch (Exception e) {}',
    '  }',
    '}',
  ].join('\n');
  const rows = rules.check('classes/acctHelper.cls', src, ['stratos-limits', 'stratos-practices', 'stratos-naming']);
  const rule = (r) => rows.filter((x) => x.rule === r);
  assert.strictEqual(rule('SoqlInLoop').length, 1);
  assert.deepStrictEqual(rule('DmlInLoop').map((x) => x.line), [6], 'the commented-out insert is ignored');
  assert.strictEqual(rule('HardcodedId').length, 1);
  assert.strictEqual(rule('EmptyCatchBlock').length, 1);
  assert.strictEqual(rule('MissingSharing').length, 1);
  assert.ok(rule('TypeNaming').length === 1, 'class names start with a capital');
  assert.ok(rows.every((x) => x.stratos && x.ruleset.startsWith('Stratos')));
  assert.strictEqual(rules.braceBalance(src), 0);
  assert.strictEqual(rules.braceBalance('class A { void b() { }'), 1);
  assert.deepStrictEqual(rules.check('classes/A.cls', src, []), [], 'nothing runs when no category is picked');
});

test('deploy to org: source paths map to the right metadata components', () => {
  const { componentOf } = require('../server/tools/orgdeploy');
  assert.deepStrictEqual(componentOf('classes/AccountService.cls'), { type: 'ApexClass', member: 'AccountService', path: 'classes/AccountService.cls' });
  assert.strictEqual(componentOf('force-app/main/default/lwc/accountSwitch/accountSwitch.js').type, 'LightningComponentBundle');
  assert.strictEqual(componentOf('force-app/main/default/lwc/accountSwitch/accountSwitch.js').member, 'accountSwitch');
  assert.strictEqual(componentOf('triggers/AccountTrigger.trigger').type, 'ApexTrigger');
  assert.strictEqual(componentOf('AccountService.cls').path, 'classes/AccountService.cls', 'a lone uploaded class still deploys');
  assert.strictEqual(componentOf('upload/src/AccountTrigger.trigger').type, 'ApexTrigger');
});

const pending = [];
// One after another: the job tests swap the shared jobs module for a stub and put it back afterwards.
let chain = Promise.resolve();
const testAsync = (name, fn) => pending.push(chain = chain.then(() => fn()).then(() => console.log(`  ok   ${name}`), (e) => { failures++; console.log(`  FAIL ${name}\n       ${e.stack || e.message}`); }));

testAsync('know your org: limits, licenses, metadata and cautions from a simulated org', async () => {
  const kyo = require('../server/tools/kyo');
  const docx = require('../server/lib/docx');
  const data = {
    Organization: [{ Name: 'Acme', OrganizationType: 'Enterprise Edition', InstanceName: 'NA1', IsSandbox: false, CreatedDate: '2019-01-01T00:00:00Z' }],
    UserLicense: [{ MasterLabel: 'Salesforce', TotalLicenses: 100, UsedLicenses: 100 }],
    PermissionSetLicense: [{ MasterLabel: 'Field Service Standard', TotalLicenses: 10, UsedLicenses: 2, ExpirationDate: '2020-01-01' }],
    InstalledSubscriberPackage: [{ SubscriberPackage: { Name: 'Salesforce CPQ', NamespacePrefix: 'SBQQ' }, SubscriberPackageVersion: { Name: 'Spring', MajorVersion: 250, MinorVersion: 1 } }],
    ApexClass: [{ LengthWithoutComments: 5700000 }], ApexOrgWideCoverage: [{ PercentCovered: 71 }],
    FlowDefinitionView: [{ IsActive: true, ProcessType: 'Workflow' }, { IsActive: true, ProcessType: 'Flow' }],
  };
  const sf = {
    getConn: async () => ({ apiVersion: '62.0', username: 'admin@acme.com', cache: new Map() }),
    orgInfo: (c) => ({ username: c.username }),
    query: async (c, soql) => data[/ FROM (\w+)/.exec(soql)[1]] || [],
    count: async (c, soql) => (/ExternalString/.test(soql) ? 14000 : /WorkflowRule/.test(soql) ? 3 : 0),
    request: async (c, path) => (/recordCount/.test(path) ? { sObjects: [{ name: 'Opportunity', count: 5000 }] } : /limits$/.test(path)
      ? { DataStorageMB: { Max: 1000, Remaining: 50 }, FileStorageMB: { Max: 1000, Remaining: 900 }, DailyApiRequests: { Max: 100000, Remaining: 99000 } }
      : { sobjects: [{ name: 'Invoice__c', custom: true }, { name: 'SBQQ__Quote__c', custom: true }, { name: 'Opportunity', custom: false }] }),
  };
  let saved;
  const routes = {};
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const jobs = require('../server/lib/jobs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stratos-kyo-'));
  const orig = { register: jobs.register, attachment: jobs.attachment, create: jobs.create };
  let def;
  let fin;
  try {
    jobs.register = (kind, d) => { def = d; };
    jobs.attachment = (id, name) => path.join(tmp, `${id}-${name}`);
    jobs.create = (kind, j) => ({ id: 'kyo-job', kind, createdAt: new Date().toISOString(), ...j });
    kyo.register({ route: (m, p, fn) => { routes[p] = fn; } }, { sf, store: { saveRun: (r) => { saved = { id: 'x', createdAt: new Date().toISOString(), ...r }; return saved; } } });
    // Know your org is a job too, so it keeps running when the person opens another page.
    const job = await routes['/api/tools/kyo/run']({ body: { org: 'acme' } });
    assert.strictEqual(job.kind, 'org-profile');
    const state = { id: job.id, input: job.input };
    const seen = [];
    for (const s of def.steps) await s.run(state, {}, { progress: (p) => seen.push(p), log: () => {}, keep: () => {}, cancelled: () => false });
    assert.ok(seen.length >= 3, 'progress is reported while it reads');
    fin = await def.finish(state);
  } finally {
    Object.assign(jobs, orig);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const run = saved;
  assert.strictEqual(fin.runId, 'x');
  assert.ok(/headroom/.test(fin.outcome.label));
  const titles = run.cautions.map((x) => x.title).join(' | ');
  assert.strictEqual(run.storage.data.pct, 95);
  assert.strictEqual(run.storage.data.status, 'red');
  assert.ok(/Data storage/.test(titles), 'data storage at 95% is a caution');
  assert.ok(/Custom labels/.test(titles), '14,000 of 15,000 labels is a caution');
  assert.ok(/Apex code used/.test(titles), '5.7M of 6M Apex characters is a caution');
  assert.ok(/Code coverage is 71%/.test(titles));
  assert.ok(/Process Builder/.test(titles) && /workflow rule/.test(titles), 'retired automation is flagged');
  assert.ok(/Field Service Standard license expired/.test(titles));
  assert.deepStrictEqual(run.clouds.map((x) => x.name).sort(), ['Field Service', 'Sales Cloud', 'Salesforce CPQ']);
  assert.strictEqual(run.objects.custom, 1);
  assert.strictEqual(run.objects.managed, 1);
  assert.ok(run.summary.score < 80 && ['orange', 'red'].includes(run.summary.color), `rating ${run.summary.score}% ${run.summary.color}`);
  assert.ok(kyo.report(saved, docx), 'the Word report builds');
  assert.strictEqual(kyo.card(saved).segments.length, 3);
});

testAsync('code review: scan, then fix with AI, reject a fix that breaks the braces, and export the fixed files', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const jobs = require('../server/lib/jobs');
  const { readZip } = require('../server/lib/zip');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stratos-review-'));
  const orig = { register: jobs.register, attachment: jobs.attachment, create: jobs.create };
  const runs = new Map();
  const defs = {};
  try {
    jobs.register = (kind, d) => { defs[kind] = d; };
    jobs.attachment = (id, name) => path.join(tmp, `${id}-${name}`);
    jobs.create = (kind, j) => {
      const job = { id: `${kind}-job`, kind, createdAt: new Date().toISOString(), ...j };
      for (const [n, buf] of Object.entries(j.files || {})) fs.writeFileSync(jobs.attachment(job.id, n), buf);
      return job;
    };
    const store = {
      userPath: (...p) => { const d = path.join(tmp, ...p); fs.mkdirSync(d, { recursive: true }); return d; },
      saveRun: (r) => { const full = { id: `run${runs.size + 1}`, createdAt: new Date().toISOString(), ...r }; runs.set(full.id, full); return full; },
      getRun: (id) => runs.get(id), updateRun: (id, patch) => Object.assign(runs.get(id), patch), notify: () => {},
    };
    const good = 'public class AcctHelper {\n  public static void run(List<Account> accs) {\n    for (Account a : accs) {\n      update a;\n    }\n  }\n}\n';
    const second = "public with sharing class Other {\n  Id x = '001000000000001AAA';\n}\n";
    const ai = { ask: async (prompt) => (prompt.includes('File: classes/AcctHelper.cls')
      ? { text: '```apex\npublic with sharing class AcctHelper {\n  public static void run(List<Account> accs) {\n    update accs;\n  }\n}\n```\nCHANGES:\n- line 4: moved the update out of the loop\nNOT FIXED:\nnone', model: 'test' }
      : { text: "```apex\npublic with sharing class Other {\n  Id x = Label.Default_Id;\n```\nCHANGES:\n- line 2: label\nNOT FIXED:\nnone", model: 'test' }) };
    const routes = {};
    require('../server/tools/pmd').register({ route: (m, p, fn) => { routes[`${m} ${p}`] = fn; } }, { sf: {}, store, parsers: require('../server/lib/parsers'), ai });
    const b64 = (s) => Buffer.from(s).toString('base64');
    const h = { progress: () => {}, log: () => {}, keep: () => {}, cancelled: () => false };
    // The review is a job: collect, check, then finish saves the run.
    const review = await routes['POST /api/tools/pmd/run']({ body: {
      categories: ['stratos-limits', 'stratos-practices'], minPriority: 5,
      files: [{ name: 'classes/AcctHelper.cls', content: b64(good) }, { name: 'classes/Other.cls', content: b64(second) }],
      standards: { name: 'standards.md', content: b64('Always declare sharing.') },
    } });
    assert.strictEqual(review.kind, 'code-review');
    const rstate = { id: review.id, createdAt: review.createdAt, input: review.input };
    for (const s of defs['code-review'].steps) await s.run(rstate, {}, h);
    const fin = await defs['code-review'].finish(rstate);
    assert.ok(fin.runId && fin.outcome.label, 'the review finishes with a run and an outcome');
    const run = runs.get(fin.runId);
    assert.ok(run.rows.some((r) => r.rule === 'DmlInLoop'), 'the DML in a loop is found');
    assert.ok(run.fixable && run.standards.name === 'standards.md');
    assert.ok(run.summary.score >= 0 && run.summary.score <= 100);
    // The file page reads the kept code, and refuses to leave the review folder.
    const src = routes['GET /api/tools/pmd/source']({ query: new URLSearchParams({ run: run.id, file: 'classes/AcctHelper.cls' }) });
    assert.strictEqual(src.content, good);
    assert.throws(() => routes['GET /api/tools/pmd/source']({ query: new URLSearchParams({ run: run.id, file: '../../../package.json' }) }), /not kept/);
    assert.throws(() => routes['GET /api/tools/pmd/source']({ query: new URLSearchParams({ run: run.id, file: 'classes/Nope.cls' }) }), /not kept/);
    const job = await routes['POST /api/tools/pmd/fix']({ body: { runId: run.id } });
    assert.deepStrictEqual(job.input.files.sort(), ['classes/AcctHelper.cls', 'classes/Other.cls']);
    const state = { id: 'fixjob', input: job.input, state: {} };
    const def = defs['code-fix'];
    for (const s of def.steps) await s.run(state, {}, h);
    await def.finish(state);
    const fixes = runs.get(run.id).fixes.files;
    const a = fixes.find((x) => x.file === 'classes/AcctHelper.cls');
    const o = fixes.find((x) => x.file === 'classes/Other.cls');
    assert.strictEqual(a.status, 'fixed', a.error);
    assert.ok(a.before === good && /update accs;/.test(a.after) && a.changes.length === 1);
    assert.ok(a.check.after < a.check.before, 'fewer issues after the fix');
    assert.strictEqual(o.status, 'failed', 'a fix with a missing brace is rejected');
    assert.ok(/unbalanced braces/.test(o.error) && o.after === undefined);
    const zip = routes['GET /api/tools/pmd/fixes/:id/zip']({ params: { id: run.id } });
    const entries = readZip(Buffer.from(zip.base64, 'base64'));
    const names = typeof entries.names === 'function' ? entries.names() : entries.names;
    assert.deepStrictEqual([...names], ['force-app/main/default/classes/AcctHelper.cls']);
    assert.ok(/update accs;/.test(entries.text('force-app/main/default/classes/AcctHelper.cls')));
  } finally {
    Object.assign(jobs, orig);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------- localization ----------
{
  const loc = require('../server/tools/localization');
  const parsers = require('../server/lib/parsers');
  const xlsx = require('../server/lib/xlsx');
  const HEAD = ['Metadata Type', 'API Name', 'Label Type', 'Label', 'Localized Text', 'Full Key (optional)', 'Notes'];
  const book = (rows) => xlsx.workbook([{ name: 'Localization', columns: HEAD.map((label) => ({ label })), rows }]).toString('base64');
  const run = (rows, extra, ctx = { parsers }) => loc.generate(ctx, { file: { name: 'in.xlsx', content: book(rows) }, language: 'es', ...extra });

  testAsync('localization: the template has the columns and three dummy rows that work as a test input', async () => {
    const sheets = parsers.parseFile('t.xlsx', loc.templateBuffer()).sheets;
    assert.deepStrictEqual(sheets.map((s) => s.name), ['Localization', 'Guide']);
    assert.deepStrictEqual(sheets[0].rows[0], HEAD);
    const t = loc.readTable(sheets);
    assert.strictEqual(t.items.length, 3);
    assert.strictEqual(t.examples, 0);
    const r = await loc.generate({ parsers }, { file: { name: 'template.xlsx', content: loc.templateBuffer().toString('base64') }, language: 'es' });
    assert.ok(r.stf.includes('CustomField.iQuoteCustomSettings__c.ProfileName.FieldLabel\tNombre de perfil\n'));
    assert.ok(r.stf.includes('CustomLabel.Welcome_Message\tBienvenido a nuestra tienda\n'));
    assert.strictEqual(r.written, 2);
    assert.strictEqual(r.left, 1, 'the third dummy row has no translation');
    const ai = await loc.generate({ parsers, ai: { ask: async () => ({ text: '[{"i":0,"t":"Estado del pedido"}]' }) } }, { file: { name: 'template.xlsx', content: loc.templateBuffer().toString('base64') }, language: 'es', ai: true });
    assert.ok(ai.stf.includes('CustomField.Order__c.Status__c.FieldLabel\tEstado del pedido\n'));
    assert.strictEqual(ai.written, 3);
  });

  testAsync('localization: the .stf file has the Salesforce header, the language code and one line per translated key', async () => {
    const r = await run([['CustomField', 'iQuoteCustomSettings__c.ProfileName', 'FieldLabel', 'Profile Name', 'Nombre de perfil', '', ''], ['', '', '', 'Save', 'Guardar', 'CustomLabel.Save', '']]);
    const lines = r.stf.split('\n');
    assert.strictEqual(lines[0], '# Use the Source file to translate labels for the first time.');
    assert.ok(lines.includes('# Language: Spanish') && lines.includes('Language code: es') && lines.includes('Type: Source') && lines.includes('Translation type: Metadata'));
    assert.ok(lines.includes('# KEY\tLABEL'));
    assert.ok(lines.includes('CustomField.iQuoteCustomSettings__c.ProfileName.FieldLabel\tNombre de perfil'));
    assert.ok(lines.includes('CustomLabel.Save\tGuardar'));
    assert.strictEqual(r.filename, 'Translations-es.stf');
    assert.strictEqual(r.written, 2);
    assert.strictEqual(r.review, null, 'nothing to review when every row was translated by hand');
  });

  testAsync('localization: tabs and line breaks are written as \\t, \\n and \\r, and example rows are skipped', async () => {
    const r = await run([['CustomLabel', 'Two', '', 'a', 'uno\tdos\nlinea', '', ''], ['CustomLabel', 'Skip', '', 'x', 'y', '', 'Example: ignore']]);
    assert.ok(r.stf.includes('CustomLabel.Two\tuno\\tdos\\nlinea\n'));
    assert.strictEqual(loc.esc('a\r\nb'), 'a\\r\\nb');
    assert.ok(!r.stf.includes('CustomLabel.Skip'));
    assert.ok(r.warnings.some((w) => /1 example row was skipped/.test(w)));
    assert.strictEqual(loc.esc('a\tb'), 'a\\tb');
  });

  testAsync('localization: blank translations are left out, or translated by Cursor and marked for review', async () => {
    const rows = [['CustomLabel', 'A', '', 'Cancel', '', '', ''], ['CustomLabel', 'B', '', 'Save', 'Guardar', '', '']];
    const left = await run(rows, { ai: false });
    assert.strictEqual(left.written, 1);
    assert.strictEqual(left.left, 1);
    assert.ok(!left.stf.includes('CustomLabel.A\t'));
    assert.ok(left.warnings.some((w) => /left out/.test(w)) && left.review);
    let asked = null;
    const ai = { ask: async (p) => { asked = p; return { text: 'Sure:\n```json\n[{"i":0,"t":"Cancelar"}]\n```' }; } };
    const done = await run(rows, { ai: true }, { parsers, ai });
    assert.ok(done.stf.includes('CustomLabel.A\tCancelar'));
    assert.ok(/Spanish/.test(asked) && /Cancel/.test(asked) && !/Guardar/.test(asked), 'only the blank rows are sent to Cursor');
    assert.strictEqual(done.fromAi, 1);
    assert.strictEqual(done.fromExcel, 1);
    const sheet = parsers.parseFile('r.xlsx', Buffer.from(done.review.base64, 'base64')).sheets[0].rows;
    assert.ok(sheet.some((r) => r.includes('Cancelar') && r.includes('Translated by Cursor. Please review.')));
    const broken = await run(rows, { ai: true }, { parsers, ai: { ask: async () => { throw new Error('Sign in with Cursor'); } } });
    assert.strictEqual(broken.written, 1, 'when Cursor fails the hand-made translations still come out');
    assert.ok(broken.warnings.some((w) => /Sign in with Cursor/.test(w)));
  });

  testAsync('localization: bad input says what is wrong', async () => {
    await assert.rejects(() => run([['CustomLabel', 'A', '', 'x', 'y', '', '']], { language: '' }), /Choose a language/);
    await assert.rejects(() => run([['CustomLabel', 'A', '', 'x', 'y', '', '']], { language: 'German!' }), /Choose a language/);
    await assert.rejects(() => run([['CustomLabel', 'A', '', 'x', 'y', '', 'Example']]), /Only the example rows/);
    await assert.rejects(() => loc.generate({ parsers }, { language: 'de' }), /Choose the Excel file/);
    const notExcel = Buffer.from('a,b\n1,2').toString('base64');
    await assert.rejects(() => loc.generate({ parsers }, { file: { name: 'x.csv', content: notExcel }, language: 'de' }), /Excel/);
    const odd = await run([['CustomLabel', 'A', '', 'x', 'y', '', ''], ['CustomLabel', 'A', '', 'x', 'z', '', ''], ['', '', '', 'orphan', 'huérfano', '', '']], { language: 'fr_CA' });
    assert.ok(/Language code: fr_CA/.test(odd.stf) && odd.stf.includes('CustomLabel.A\tz'), 'a duplicate key keeps the last translation');
    assert.strictEqual(odd.skipped.length, 1);
    assert.ok(odd.warnings.some((w) => /more than once/.test(w)));
  });
}

module.exports = { failures: () => failures, done: () => Promise.all(pending) };
if (require.main === module) {
  Promise.all(pending).then(() => {
    console.log(failures ? `\n${failures} failure(s)` : '\nAll tool checks passed');
    process.exit(failures ? 1 : 0);
  });
}
