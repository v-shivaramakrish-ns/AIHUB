'use strict';
// Deployment gate: a package is approved for deployment only when it validates in the target org, passes the PMD
// quality gate, its Apex tests pass and code coverage reaches the bar (90% by default). Every step is a
// check-only Metadata API call: nothing is ever saved in the org. Runs as a resumable job (server/lib/jobs.js).
const fs = require('fs');
const jobs = require('../../lib/jobs');
const { readZip, writeZip } = require('../../lib/zip');
const xml = require('../../lib/xml');

const POLL_MS = 3000;
const MAX_WAIT_MS = 90 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- package normalisation (Metadata API zip or source format) ----------
// Source-format folders Stratos can convert: folder => [metadata type, Metadata API file suffix (null = bundle)].
const SOURCE = {
  classes: ['ApexClass', 'cls'], triggers: ['ApexTrigger', 'trigger'], pages: ['ApexPage', 'page'], components: ['ApexComponent', 'component'],
  lwc: ['LightningComponentBundle', null], aura: ['AuraDefinitionBundle', null], flows: ['Flow', 'flow'], layouts: ['Layout', 'layout'],
  permissionsets: ['PermissionSet', 'permissionset'], profiles: ['Profile', 'profile'], customMetadata: ['CustomMetadata', 'md'], tabs: ['CustomTab', 'tab'],
  applications: ['CustomApplication', 'app'], flexipages: ['FlexiPage', 'flexipage'], labels: ['CustomLabels', 'labels'], quickActions: ['QuickAction', 'quickAction'],
  globalValueSets: ['GlobalValueSet', 'globalValueSet'], customPermissions: ['CustomPermission', 'customPermission'], remoteSiteSettings: ['RemoteSiteSetting', 'remoteSite'],
  namedCredentials: ['NamedCredential', 'namedCredential'], contentassets: ['ContentAsset', 'asset'],
};
const CODE_SUFFIX = new Set(['cls', 'trigger', 'page', 'component']);

function packageXml(types, apiVersion) {
  const body = Object.entries(types).sort(([a], [b]) => a.localeCompare(b)).map(([name, members]) => `  <types>\n${[...members].sort().map((m) => `    <members>${xml.escape(m)}</members>`).join('\n')}\n    <name>${xml.escape(name)}</name>\n  </types>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n${body}\n  <version>${apiVersion}</version>\n</Package>\n`;
}

/** Turns an uploaded zip into a root-level Metadata API package. Returns { files, types, format }. */
function normalise(buf, apiVersion) {
  const z = readZip(buf);
  const names = z.names().filter((n) => !n.endsWith('/') && !/(^|\/)(\.|__MACOSX)/.test(n));
  const pkg = names.filter((n) => /(^|\/)package\.xml$/i.test(n)).sort((a, b) => a.length - b.length)[0];
  if (pkg) {
    const prefix = pkg.slice(0, pkg.length - 'package.xml'.length);
    const files = names.filter((n) => n.startsWith(prefix)).map((n) => ({ name: n.slice(prefix.length), data: z.read(n) }));
    const parsed = xml.parse(files.find((f) => f.name === 'package.xml').data.toString('utf8'));
    const types = {};
    for (const t of xml.children(parsed, 'types')) {
      const name = (xml.child(t, 'name') || { text: '' }).text.trim();
      if (name) types[name] = new Set(xml.children(t, 'members').map((m) => m.text.trim()).filter(Boolean));
    }
    return { files, types, format: 'Metadata API' };
  }
  const types = {};
  const files = [];
  const unsupported = new Set();
  for (const n of names) {
    const parts = n.split('/');
    let at = parts.lastIndexOf('default');
    at = at >= 0 ? at + 1 : parts.findIndex((p) => SOURCE[p]);
    const folder = parts[at];
    if (!folder) continue;
    if (!SOURCE[folder]) { if (at >= 0 && parts.length > at + 1) unsupported.add(folder); continue; }
    const [type, suffix] = SOURCE[folder];
    const rest = parts.slice(at + 1);
    let member;
    let out;
    if (suffix === null) { member = rest[0]; out = `${folder}/${rest.join('/')}`; }
    else {
      const file = rest.join('/');
      const m = new RegExp(`^(.+)\\.${suffix}(-meta\\.xml)?$`).exec(file);
      if (!m) continue;
      member = m[1];
      out = CODE_SUFFIX.has(suffix) ? `${folder}/${file}` : `${folder}/${m[1]}.${suffix}`;
    }
    (types[type] ||= new Set()).add(member);
    files.push({ name: out, data: z.read(n) });
  }
  if (!files.length) {
    throw Object.assign(new Error(unsupported.size
      ? `This zip is in source format with ${[...unsupported].join(', ')}, which Stratos cannot convert yet. Run "sf project convert source" and upload the result, or use a Metadata API zip.`
      : 'No package.xml and no Salesforce source folders were found in the zip.'), { status: 400 });
  }
  if (unsupported.size) throw Object.assign(new Error(`These source-format folders cannot be converted yet: ${[...unsupported].join(', ')}. Run "sf project convert source" and upload the result instead.`), { status: 400 });
  files.push({ name: 'package.xml', data: Buffer.from(packageXml(types, apiVersion)) });
  return { files, types, format: 'source (converted)' };
}

const isTestClass = (body) => /@istest/i.test(body || '');

// ---------- steps ----------
async function pollDeploy(sf, c, id, h, label) {
  const until = Date.now() + MAX_WAIT_MS;
  for (;;) {
    if (h.cancelled()) throw new Error('Cancelled');
    const st = await sf.checkDeploy(c, id);
    if (st.done) return st;
    const tests = st.testsTotal ? ` · tests ${st.testsCompleted}/${st.testsTotal}` : '';
    const pct = st.testsTotal ? 50 + (st.testsCompleted / st.testsTotal) * 50 : st.componentsTotal ? (st.componentsDeployed / st.componentsTotal) * (label === 'tests' ? 50 : 100) : null;
    h.progress(pct, `${st.status || 'Queued'}${st.componentsTotal ? ` · components ${st.componentsDeployed}/${st.componentsTotal}` : ''}${tests}${st.stateDetail ? ` · ${st.stateDetail}` : ''}`);
    if (Date.now() > until) throw new Error('Salesforce is still working after 90 minutes. Check Deployment Status in Setup.');
    await sleep(POLL_MS);
  }
}

const PROD_NEEDS_TESTS = /NoTestRun|testLevel|test.*(required|must)|production organization/i;

function makeSteps(ctx) {
  const { sf } = ctx;
  return [
    {
      id: 'collect', label: 'Collect components', stopOnFail: true,
      async run(job, step, h) {
        const c = await sf.getConn(job.input.target);
        let raw;
        if (job.input.source === 'org') {
          h.progress(10, `Retrieving from ${job.input.sourceOrg}`);
          const src = await sf.getConn(job.input.sourceOrg);
          const parsed = xml.parse(fs.readFileSync(jobs.attachment(job.id, 'manifest'), 'utf8'));
          const types = xml.children(parsed, 'types').map((t) => ({ name: (xml.child(t, 'name') || { text: '' }).text.trim(), members: xml.children(t, 'members').map((m) => m.text.trim()) })).filter((t) => t.name && t.members.length);
          const r = await sf.retrieve(src, types);
          raw = writeZip([...r.files].map(([name, data]) => ({ name, data })));
        } else raw = fs.readFileSync(jobs.attachment(job.id, 'upload'));
        const pkg = normalise(raw, c.apiVersion);
        fs.writeFileSync(jobs.attachment(job.id, 'pkg.zip'), writeZip(pkg.files));
        const components = Object.entries(pkg.types).flatMap(([type, set]) => [...set].map((name) => ({ type, name })));
        const code = pkg.files.filter((f) => /^classes\/[^/]+\.cls$/.test(f.name));
        const testClasses = code.filter((f) => isTestClass(f.data.toString('utf8'))).map((f) => f.name.slice(8, -4));
        const apexClasses = code.map((f) => f.name.slice(8, -4)).filter((n) => !testClasses.includes(n));
        const triggers = pkg.files.filter((f) => /^triggers\/[^/]+\.trigger$/.test(f.name)).map((f) => f.name.slice(9, -8));
        const hasCode = pkg.files.some((f) => /\.(cls|trigger|page|component|js)$/.test(f.name));
        h.keep({ components, apexClasses, testClasses, triggers, hasCode, format: pkg.format });
        if (!components.length) return { status: 'failed', detail: 'The package lists no components.' };
        return { status: 'passed', detail: `${components.length} component(s) in ${Object.keys(pkg.types).length} type(s) · ${apexClasses.length} Apex class(es), ${triggers.length} trigger(s), ${testClasses.length} test class(es) · ${pkg.format}` };
      },
    },
    {
      id: 'validate', label: 'Validate in org',
      async run(job, step, h) {
        const c = await sf.getConn(job.input.target);
        let id = job.state.validateId;
        if (!id) {
          h.progress(5, 'Sending a check-only deployment to Salesforce');
          id = await sf.deployZip(c, fs.readFileSync(jobs.attachment(job.id, 'pkg.zip')).toString('base64'), { testLevel: 'NoTestRun' });
          h.keep({ validateId: id });
        }
        const st = await pollDeploy(sf, c, id, h, 'validate');
        h.keep({ validateResult: { status: st.status, failures: st.failures, errorMessage: st.errorMessage } });
        if (st.success) return { status: 'passed', detail: `All ${st.componentsTotal || job.state.components.length} component(s) validate in ${job.input.target}. Nothing was saved.` };
        const msg = [st.errorMessage, ...st.failures.map((f) => f.problem)].join(' ');
        if (PROD_NEEDS_TESTS.test(msg) && !st.failures.some((f) => !PROD_NEEDS_TESTS.test(f.problem || ''))) {
          h.keep({ validateWithTests: true });
          return { status: 'skipped', detail: 'This org needs tests for every deployment (production), so Salesforce validates the package together with the test run.' };
        }
        return { status: 'failed', detail: `${st.failures.length || st.componentErrors} component error(s)${st.errorMessage ? `: ${st.errorMessage}` : ''}`.slice(0, 300), data: { failures: st.failures.slice(0, 200) } };
      },
    },
    {
      id: 'pmd', label: 'PMD code scan',
      async run(job, step, h) {
        if (!job.state.hasCode) return { status: 'skipped', detail: 'No code in this package.' };
        if (job.state.pmdRunId) return { status: job.state.pmdGate === 'passed' ? 'passed' : 'failed', detail: job.state.pmdDetail };
        h.progress(20, 'Scanning with the Stratos recommended rules');
        const pmd = require('../pmd');
        const run = await pmd.scan(ctx, { files: [{ name: 'package.zip', content: fs.readFileSync(jobs.attachment(job.id, 'pkg.zip')).toString('base64') }], categories: ['recommended'] });
        const s = run.summary;
        const high = s.byPriority[1] + s.byPriority[2];
        const detail = s.gate === 'passed' ? `Quality gate passed · ${s.total} lower-priority finding(s) in ${s.filesScanned} file(s)` : `Quality gate failed · ${high} high or medium-high finding(s) of ${s.total}`;
        h.keep({ pmdRunId: run.id, pmdGate: s.gate, pmdDetail: detail, pmd: { total: s.total, high, files: s.filesScanned, score: s.score, top: s.topRules.slice(0, 8) } });
        return { status: s.gate === 'passed' ? 'passed' : 'failed', detail, data: { runId: run.id } };
      },
    },
    {
      id: 'tests', label: 'Run Apex tests',
      async run(job, step, h) {
        const st0 = job.state;
        const apex = st0.apexClasses.length + st0.triggers.length;
        const validateFailed = job.steps.find((s) => s.id === 'validate').status === 'failed';
        if (!apex && !st0.validateWithTests) return { status: 'skipped', detail: 'No Apex in this package, so Salesforce needs no tests.' };
        if (validateFailed) return { status: 'skipped', detail: 'Fix the validation errors first. Tests run on a package that validates.' };
        const c = await sf.getConn(job.input.target);
        const named = (job.input.tests || []).filter(Boolean);
        const tests = named.length ? named : st0.testClasses;
        const level = tests.length ? 'RunSpecifiedTests' : 'RunLocalTests';
        let id = st0.testId;
        if (!id) {
          h.progress(5, level === 'RunSpecifiedTests' ? `Running ${tests.length} test class(es): ${tests.slice(0, 6).join(', ')}${tests.length > 6 ? '…' : ''}` : 'No test class in the package, running all local tests in the org');
          id = await sf.deployZip(c, fs.readFileSync(jobs.attachment(job.id, 'pkg.zip')).toString('base64'), { testLevel: level, runTests: tests });
          h.keep({ testId: id, testLevel: level, testsRun: tests });
        }
        const st = await pollDeploy(sf, c, id, h, 'tests');
        h.keep({ testResult: { status: st.status, success: st.success, tests: st.tests, failures: st.failures, errorMessage: st.errorMessage } });
        if (st.tests.failed) return { status: 'failed', detail: `${st.tests.failed} of ${st.tests.run} test method(s) failed`, data: { failures: st.tests.failures.slice(0, 100) } };
        const blocking = st.failures.filter((f) => f.problemType !== 'Warning');
        if (!st.success && blocking.length) return { status: 'failed', detail: `${st.tests.run} test(s) passed, but Salesforce rejected the package: ${blocking[0].problem}`.slice(0, 300), data: { failures: blocking.slice(0, 100) } };
        if (!st.success) return { status: 'failed', detail: (st.errorMessage || st.tests.warnings.map((w) => w.message).join(' ') || 'Salesforce rejected the test run').slice(0, 300) };
        return { status: 'passed', detail: `${st.tests.run} test method(s) passed in ${Math.round(st.tests.totalTime / 1000)} s` };
      },
    },
    {
      id: 'coverage', label: 'Code coverage',
      async run(job) {
        const st = job.state;
        const threshold = Number(job.input.threshold) || 90;
        const testsStep = job.steps.find((s) => s.id === 'tests');
        if (testsStep.status === 'skipped' && !st.apexClasses.length && !st.triggers.length) return { status: 'skipped', detail: 'No Apex in this package.' };
        if (!st.testResult) return { status: 'failed', detail: 'No coverage data because the tests did not run.' };
        const cov = new Map(st.testResult.tests.coverage.map((x) => [String(x.name).toLowerCase(), x]));
        const classes = [...st.apexClasses.map((n) => ({ name: n, type: 'Class' })), ...st.triggers.map((n) => ({ name: n, type: 'Trigger' }))].map((k) => {
          const x = cov.get(k.name.toLowerCase());
          const lines = x ? x.locations : 0;
          const covered = x ? x.locations - x.notCovered : 0;
          return { ...k, lines, covered, pct: lines ? Math.round((covered / lines) * 1000) / 10 : x ? 100 : 0, measured: !!x };
        });
        const lines = classes.reduce((n, k) => n + k.lines, 0);
        const covered = classes.reduce((n, k) => n + k.covered, 0);
        const overall = lines ? Math.round((covered / lines) * 1000) / 10 : classes.every((k) => k.measured) ? 100 : 0;
        const low = classes.filter((k) => k.pct < threshold);
        const data = { overall, threshold, classes };
        job.state.coverage = data;
        const detail = `${overall}% of ${lines} line(s) covered (bar ${threshold}%)${low.length ? ` · below the bar: ${low.slice(0, 5).map((k) => `${k.name} ${k.pct}%`).join(', ')}${low.length > 5 ? '…' : ''}` : ''}`;
        return { status: overall >= threshold ? 'passed' : 'failed', detail, data };
      },
    },
  ];
}

function finish(ctx) {
  const { sf, store } = ctx;
  return async (job) => {
    const st = job.state;
    const by = Object.fromEntries(job.steps.map((s) => [s.id, s]));
    const ok = (id) => ['passed', 'skipped'].includes(by[id].status);
    const validated = by.validate.status === 'passed' || (by.validate.status === 'skipped' && st.validateWithTests && by.tests.status === 'passed');
    const approved = by.collect.status === 'passed' && validated && ok('pmd') && ok('tests') && ok('coverage');
    const reasons = job.steps.filter((s) => s.status === 'failed').map((s) => `${s.label}: ${s.detail}`);
    let org = { username: job.input.target, alias: null };
    try { org = sf.orgInfo(await sf.getConn(job.input.target)); } catch { /* keep the key */ }
    const counted = job.steps.filter((s) => s.status !== 'skipped');
    const coverage = st.coverage || by.coverage.data || null;
    // The package that was checked, kept with the run so a failed component can be opened at its line.
    let kept = [];
    try { const z = readZip(fs.readFileSync(jobs.attachment(job.id, 'pkg.zip'))); kept = z.names().map((name) => ({ name, data: z.read(name) })); } catch { /* not built */ }
    const run = store.saveRun({
      kind: 'gate', title: `Deployment gate: ${st.components ? st.components.length : 0} component(s) to ${org.alias || org.username}`, org, jobId: job.id,
      durationMs: Date.now() - new Date(job.createdAt).getTime(),
      summary: {
        approved, score: counted.length ? Math.round((counted.filter((s) => s.status === 'passed').length / counted.length) * 100) : 0,
        components: st.components ? st.components.length : 0, coverage: coverage ? coverage.overall : null, threshold: Number(job.input.threshold) || 90,
        testsRun: st.testResult ? st.testResult.tests.run : 0, testsFailed: st.testResult ? st.testResult.tests.failed : 0,
        componentErrors: ((st.validateResult && st.validateResult.failures) || []).length, pmdHigh: st.pmd ? st.pmd.high : null, pmdTotal: st.pmd ? st.pmd.total : null,
      },
      steps: job.steps.map((s) => ({ id: s.id, label: s.label, status: s.status, detail: s.detail, startedAt: s.startedAt, endedAt: s.endedAt })),
      reasons, components: st.components || [], format: st.format, source: job.input.source === 'org' ? `retrieved from ${job.input.sourceOrg}` : job.input.fileName,
      validationFailures: (st.validateResult && st.validateResult.failures) || [], testFailures: st.testResult ? st.testResult.tests.failures : [],
      deployFailures: st.testResult ? st.testResult.failures : [], coverage, pmd: st.pmd || null, pmdRunId: st.pmdRunId || null, testLevel: st.testLevel || null, testsRun: st.testsRun || [],
    });
    try { require('../../lib/sources').keep(store, run.id, kept); } catch { /* the run is saved even if the code cannot be */ }
    return { runId: run.id, outcome: approved ? { label: 'Approved for deployment', tone: 'ok', text: 'Validation, PMD, tests and coverage all passed.' } : { label: 'Not approved', tone: 'bad', text: reasons[0] || 'A step did not pass.' } };
  };
}

// ---------- report, card, csv ----------
const STEP_FILL = { passed: 'DCF5E7', failed: 'FDE2E1', skipped: 'EEF2F7', warn: 'FFF6D6' };
function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'Deployment gate report', subtitle: `${run.org.alias || run.org.username} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Decision').kv([
    ['Result', s.approved ? 'Approved for deployment' : 'Not approved'],
    ['Components', `${s.components} (${run.source || ''}${run.format ? `, ${run.format}` : ''})`],
    ['Code coverage', s.coverage == null ? 'n/a' : `${s.coverage}% (bar ${s.threshold}%)`],
    ['Apex tests', `${s.testsRun} run, ${s.testsFailed} failed`],
    ['PMD', s.pmdTotal == null ? 'n/a' : `${s.pmdHigh} high or medium-high of ${s.pmdTotal} finding(s)`],
  ]);
  d.heading('Gate steps').table([
    { label: 'Step', width: 2200, get: (x) => x.label },
    { label: 'Result', width: 1300, get: (x) => x.status, fill: (x) => STEP_FILL[x.status] },
    { label: 'Detail', width: 5500, get: (x) => x.detail },
  ], run.steps);
  if (run.reasons.length) d.heading('Why it was not approved').bullets(run.reasons);
  if (run.coverage && run.coverage.classes.length) {
    d.heading('Coverage by class').table([
      { label: 'Class or trigger', width: 4200, get: (x) => x.name },
      { label: 'Lines', width: 1400, get: (x) => x.lines },
      { label: 'Covered', width: 1400, get: (x) => x.covered },
      { label: 'Coverage', width: 2000, get: (x) => `${x.pct}%`, fill: (x) => (x.pct >= run.coverage.threshold ? 'DCF5E7' : 'FDE2E1') },
    ], run.coverage.classes);
  }
  const fails = [...run.validationFailures, ...run.deployFailures];
  if (fails.length) d.heading('Component errors').table([{ label: 'Component', width: 3200, get: (f) => `${f.type || ''} ${f.name || ''}`.trim() }, { label: 'Line', width: 800, get: (f) => f.line || '' }, { label: 'Problem', width: 5000, get: (f) => f.problem }], fails.slice(0, 300));
  if (run.testFailures.length) d.heading('Failed tests').table([{ label: 'Test', width: 3400, get: (f) => `${f.name}.${f.method}` }, { label: 'Message', width: 5600, get: (f) => f.message }], run.testFailures.slice(0, 200));
  d.heading('Components').table([{ label: 'Type', width: 3000, get: (x) => x.type }, { label: 'Name', width: 6000, get: (x) => x.name }], run.components.slice(0, 2000));
  return d;
}

function card(run) {
  const s = run.summary;
  const C = { passed: '16A34A', failed: 'DC2626', skipped: '94A3B8' };
  const count = (st) => run.steps.filter((x) => x.status === st).length;
  return {
    headline: s.approved ? 'Approved for deployment' : 'Not approved', score: s.coverage ?? s.score, scoreLabel: s.coverage != null ? 'code coverage' : 'steps passed', color: s.approved ? '16A34A' : 'DC2626',
    segments: [{ label: 'Steps passed', value: count('passed'), color: C.passed }, { label: 'Steps failed', value: count('failed'), color: C.failed }, { label: 'Not needed', value: count('skipped'), color: C.skipped }],
    stats: [['Components', s.components], ['Tests run', s.testsRun], ['Tests failed', s.testsFailed], ['Coverage bar', `${s.threshold}%`]],
  };
}

function csv(run) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Section', 'Item', 'Result', 'Detail'], ...run.steps.map((x) => ['Step', x.label, x.status, x.detail]),
    ...(run.coverage ? run.coverage.classes.map((k) => ['Coverage', k.name, `${k.pct}%`, `${k.covered}/${k.lines} lines`]) : []),
    ...run.testFailures.map((f) => ['Failed test', `${f.name}.${f.method}`, 'failed', f.message]),
    ...[...run.validationFailures, ...run.deployFailures].map((f) => ['Component error', `${f.type || ''} ${f.name || ''}`, 'error', f.problem])];
  return rows.map((r) => r.map(esc).join(',')).join('\r\n');
}

module.exports = {
  id: 'gate',
  kinds: ['gate'],
  card, report, csv, normalise,
  register({ route }, ctx) {
    jobs.register('gate', { steps: makeSteps(ctx), finish: finish(ctx) });
    route('POST', '/api/gate', async ({ body }) => {
      if (!body.target) throw Object.assign(new Error('Choose the org to validate against.'), { status: 400 });
      const files = {};
      if (body.source === 'org') {
        if (!body.sourceOrg || !body.manifest || !body.manifest.content) throw Object.assign(new Error('Choose the source org and a package.xml.'), { status: 400 });
        await ctx.sf.getConn(body.sourceOrg);
        files.manifest = Buffer.from(body.manifest.content, 'base64');
      } else {
        if (!body.zip || !body.zip.content) throw Object.assign(new Error('Upload the package zip.'), { status: 400 });
        files.upload = Buffer.from(body.zip.content, 'base64');
        normalise(files.upload, '62.0');
      }
      await ctx.sf.getConn(body.target);
      const threshold = Math.min(100, Math.max(75, Number(body.threshold) || 90));
      const tests = String(body.tests || '').split(/[\s,;]+/).map((t) => t.trim()).filter((t) => /^[\w.]+$/.test(t)).slice(0, 200);
      return jobs.create('gate', {
        title: `${body.source === 'org' ? `${body.sourceOrg} → ` : ''}${body.target}`,
        input: { target: body.target, source: body.source === 'org' ? 'org' : 'zip', sourceOrg: body.sourceOrg || null, fileName: body.zip ? body.zip.name : body.manifest && body.manifest.name, threshold, tests },
        files,
      });
    });
  },
};
