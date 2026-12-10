'use strict';
// Deploy to org: a real (not check-only) Metadata API deployment of files Stratos changed, for example Code review
// fixes. The request must repeat the target username as confirmation. Production always runs local tests, as
// Salesforce requires. Lightning bundles are completed from the org, because a bundle is deployed as a whole.
const fs = require('fs');
const jobs = require('../../lib/jobs');
const pkgxml = require('../../lib/pkgxml');
const { readZip, writeZip } = require('../../lib/zip');

const POLL_MS = 3000;
const MAX_WAIT_MS = 90 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const CODE = { classes: ['ApexClass', 'cls'], triggers: ['ApexTrigger', 'trigger'], pages: ['ApexPage', 'page'], components: ['ApexComponent', 'component'] };
const META = { ApexClass: 'ApexClass', ApexTrigger: 'ApexTrigger', ApexPage: 'ApexPage', ApexComponent: 'ApexComponent' };

/** What a file path deploys as: { type, member, bundle }. Only code that Stratos edits can be deployed this way. */
function componentOf(p) {
  const parts = String(p).replace(/\\/g, '/').split('/').filter(Boolean);
  const b = parts.findIndex((x, i) => (x === 'lwc' || x === 'aura') && parts.length - i >= 3 && /^\w+$/.test(parts[i + 1]));
  if (b >= 0) return { type: parts[b] === 'lwc' ? 'LightningComponentBundle' : 'AuraDefinitionBundle', member: parts[b + 1], path: parts.slice(b).join('/'), bundle: true };
  const leaf = parts[parts.length - 1] || '';
  const dir = Object.keys(CODE).find((d) => new RegExp(`^\\w+\\.${CODE[d][1]}(-meta\\.xml)?$`).test(leaf));
  return dir ? { type: CODE[dir][0], member: leaf.split('.')[0], path: `${dir}/${leaf}` } : null;
}

async function orgKind(sf, c) {
  const r = await sf.query(c, 'SELECT IsSandbox, OrganizationType, Name FROM Organization LIMIT 1');
  return { isSandbox: !!(r[0] && r[0].IsSandbox), edition: r[0] && r[0].OrganizationType, name: r[0] && r[0].Name };
}

function makeSteps(ctx) {
  const { sf } = ctx;
  return [
    {
      id: 'package', label: 'Build the deployment package', stopOnFail: true,
      async run(job, step, h) {
        if (job.state.packaged) return { status: 'passed', detail: job.state.packageDetail };
        const c = await sf.getConn(job.input.org);
        const files = JSON.parse(fs.readFileSync(jobs.attachment(job.id, 'files.json'), 'utf8'));
        const out = new Map();
        const types = new Map();
        const add = (t, m) => { if (!types.has(t)) types.set(t, new Set()); types.get(t).add(m); };
        const bundles = { LightningComponentBundle: new Set(), AuraDefinitionBundle: new Set() };
        for (const f of files) {
          const comp = componentOf(f.path);
          out.set(comp.path, Buffer.from(f.content, 'utf8'));
          add(comp.type, comp.member);
          if (comp.bundle) bundles[comp.type].add(comp.member);
        }
        // Apex and Visualforce need their -meta.xml: keep the API version and status the org already has.
        for (const [type, set] of types) {
          if (!META[type]) continue;
          const obj = type;
          const recs = await sf.query(c, `SELECT Name, ApiVersion${type === 'ApexClass' || type === 'ApexTrigger' ? ', Status' : ''} FROM ${obj} WHERE Name IN (${sf.soqlList([...set])}) AND NamespacePrefix = null`).catch(() => []);
          for (const m of set) {
            const folder = Object.keys(CODE).find((k) => CODE[k][0] === type);
            const metaPath = `${folder}/${m}.${CODE[folder][1]}-meta.xml`;
            if (out.has(metaPath)) continue;
            const r = recs.find((x) => x.Name.toLowerCase() === m.toLowerCase());
            const api = r && r.ApiVersion ? Number(r.ApiVersion).toFixed(1) : c.apiVersion;
            const status = type === 'ApexClass' || type === 'ApexTrigger' ? `\n    <status>${(r && r.Status) || 'Active'}</status>` : '';
            const label = type === 'ApexPage' || type === 'ApexComponent' ? `\n    <label>${m}</label>` : '';
            out.set(metaPath, Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<${type} xmlns="http://soap.sforce.com/2006/04/metadata">\n    <apiVersion>${api}</apiVersion>${label}${status}\n</${type}>\n`));
          }
        }
        // A Lightning bundle is replaced as a whole, so the files Stratos did not change come from the org.
        const fromOrg = Object.entries(bundles).filter(([, s]) => s.size).map(([name, s]) => ({ name, members: [...s] }));
        if (fromOrg.length) {
          h.progress(40, 'Reading the rest of the Lightning bundles from the org');
          const r = await sf.retrieve(c, fromOrg);
          for (const [name, data] of r.files) if (/^(lwc|aura)\//.test(name) && !out.has(name)) out.set(name, data);
          for (const { name, members } of fromOrg) for (const m of members) {
            const folder = name === 'LightningComponentBundle' ? 'lwc' : 'aura';
            if (![...out.keys()].some((k) => k.startsWith(`${folder}/${m}/`) && k.endsWith('-meta.xml'))) return { status: 'failed', detail: `${folder}/${m} is not in ${c.username} and its -meta.xml file was not given, so the bundle cannot be deployed.` };
          }
        }
        out.set('package.xml', Buffer.from(pkgxml.build(types, c.apiVersion)));
        fs.writeFileSync(jobs.attachment(job.id, 'pkg.zip'), writeZip([...out].map(([name, data]) => ({ name, data }))));
        const components = [...types].flatMap(([type, s]) => [...s].map((name) => ({ type, name })));
        const detail = `${components.length} component(s): ${components.slice(0, 6).map((x) => x.name).join(', ')}${components.length > 6 ? '…' : ''}`;
        h.keep({ packaged: true, packageDetail: detail, components });
        return { status: 'passed', detail };
      },
    },
    {
      id: 'deploy', label: 'Deploy to the org', stopOnFail: true,
      async run(job, step, h) {
        const c = await sf.getConn(job.input.org);
        let id = job.state.deployId;
        if (!id) {
          h.progress(5, `Sending the deployment to ${c.username} (${job.input.testLevel})`);
          id = await sf.deployZip(c, fs.readFileSync(jobs.attachment(job.id, 'pkg.zip')).toString('base64'), { checkOnly: false, testLevel: job.input.testLevel });
          h.keep({ deployId: id });
        }
        const until = Date.now() + MAX_WAIT_MS;
        let st;
        for (;;) {
          st = await sf.checkDeploy(c, id);
          if (st.done) break;
          const tests = st.testsTotal ? ` · tests ${st.testsCompleted}/${st.testsTotal}` : '';
          h.progress(st.testsTotal ? 50 + (st.testsCompleted / st.testsTotal) * 50 : st.componentsTotal ? (st.componentsDeployed / st.componentsTotal) * 50 : null, `${st.status || 'Queued'}${st.componentsTotal ? ` · components ${st.componentsDeployed}/${st.componentsTotal}` : ''}${tests}`);
          if (Date.now() > until) throw new Error('Salesforce is still working after 90 minutes. Check Deployment Status in Setup.');
          await sleep(POLL_MS);
        }
        h.keep({ result: { success: st.success, status: st.status, failures: st.failures.slice(0, 200), tests: st.tests, errorMessage: st.errorMessage, componentsDeployed: st.componentsDeployed, componentsTotal: st.componentsTotal } });
        if (!st.success) return { status: 'failed', detail: `${st.status}: ${st.failures.length ? `${st.failures.length} component error(s), first: ${st.failures[0].problem}` : st.errorMessage || (st.tests && st.tests.failed ? `${st.tests.failed} test(s) failed` : 'see the report')}` };
        return { status: 'passed', detail: `Deployed ${st.componentsDeployed} component(s)${st.tests && st.tests.run ? ` · ${st.tests.run} test(s) ran` : ''} · deployment id ${id}` };
      },
    },
  ];
}

const finish = (ctx) => async (job) => {
  const c = await ctx.sf.getConn(job.input.org);
  const r = job.state.result || { success: false, failures: [], errorMessage: (job.steps.find((s) => s.status === 'failed') || {}).detail || 'Not deployed' };
  const components = job.state.components || [];
  // The code that was sent, kept with the run so a failed component can be opened at its line.
  let kept = [];
  try { const z = readZip(fs.readFileSync(jobs.attachment(job.id, 'pkg.zip'))); kept = z.names().map((name) => ({ name, data: z.read(name) })); } catch { /* not built */ }
  fs.rmSync(jobs.attachment(job.id, 'pkg.zip'), { force: true });
  const run = ctx.store.saveRun({
    kind: 'org-deploy', title: `Deploy to ${c.alias || c.username}: ${job.input.label}`, org: ctx.sf.orgInfo(c), source: job.input.label, sourceRunId: job.input.sourceRunId || null,
    testLevel: job.input.testLevel, production: !job.input.isSandbox, deployId: job.state.deployId || null, components, files: job.input.paths,
    failures: r.failures || [], tests: r.tests || null, errorMessage: r.errorMessage || '', durationMs: Date.now() - new Date(job.createdAt).getTime(),
    summary: { success: !!r.success, components: components.length, failed: (r.failures || []).length, score: r.success ? 100 : 0 },
  });
  try { require('../../lib/sources').keep(ctx.store, run.id, kept); } catch { /* the run is saved even if the code cannot be */ }
  return { runId: run.id, outcome: { label: r.success ? 'Deployed' : 'Not deployed', tone: r.success ? 'ok' : 'bad', text: r.success ? `${components.length} component(s) are live in ${c.username}` : 'Nothing was changed: Salesforce rolls back a failed deployment.' } };
};

function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'Deployment to org', subtitle: `${run.org.alias || run.org.username} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Result').kv([
    ['Result', s.success ? 'Deployed' : 'Not deployed (rolled back)'],
    ['Org', `${run.org.username}${run.production ? ' (production)' : ' (sandbox)'}`],
    ['From', run.source],
    ['Tests', `${run.testLevel}${run.tests && run.tests.run ? `: ${run.tests.run} run, ${run.tests.failed} failed` : ''}`],
    ['Deployment id', run.deployId || 'n/a'],
  ]);
  d.heading('Components').table([{ label: 'Type', width: 3000, get: (x) => x.type }, { label: 'Name', width: 6000, get: (x) => x.name }], run.components);
  if (run.failures.length) d.heading('Errors').table([{ label: 'Component', width: 3200, get: (f) => `${f.type || ''} ${f.name || ''}`.trim() }, { label: 'Line', width: 800, get: (f) => f.line || '' }, { label: 'Problem', width: 5000, get: (f) => f.problem }], run.failures);
  return d;
}

function card(run) {
  const s = run.summary;
  return {
    headline: s.success ? 'Deployed' : 'Not deployed', score: s.score, scoreLabel: 'deployed', color: s.success ? '16A34A' : 'DC2626',
    segments: [{ label: 'Deployed', value: s.success ? s.components : 0, color: '16A34A' }, { label: 'Errors', value: s.failed, color: 'DC2626' }],
    stats: [['Components', s.components], ['Tests', run.testLevel], ['Org', run.production ? 'Production' : 'Sandbox']],
  };
}

module.exports = {
  id: 'orgdeploy',
  kinds: ['org-deploy'],
  card, report, componentOf,
  register({ route }, ctx) {
    jobs.register('org-deploy', { steps: makeSteps(ctx), finish: finish(ctx) });
    /** What a deployment would do, for the confirmation: the org, its kind and the components. */
    route('POST', '/api/org-deploy/preview', async ({ body }) => {
      if (!body.org) throw bad('Choose the org to deploy to.');
      const c = await ctx.sf.getConn(body.org);
      const kind = await orgKind(ctx.sf, c);
      const comps = (body.paths || []).map(componentOf);
      if (comps.some((x) => !x)) throw bad(`These files cannot be deployed from Stratos: ${(body.paths || []).filter((p) => !componentOf(p)).join(', ')}`);
      return { username: c.username, alias: c.alias || null, instanceUrl: c.instanceUrl, ...kind, testLevel: kind.isSandbox ? 'NoTestRun' : 'RunLocalTests', components: [...new Map(comps.map((x) => [`${x.type}:${x.member}`, { type: x.type, name: x.member }])).values()] };
    });
    route('POST', '/api/org-deploy', async ({ body }) => {
      if (!body.org) throw bad('Choose the org to deploy to.');
      const files = Array.isArray(body.files) ? body.files : [];
      if (!files.length || files.length > 200) throw bad('Send between 1 and 200 files.');
      for (const f of files) if (!componentOf(f.path) || typeof f.content !== 'string') throw bad(`${f.path} cannot be deployed from Stratos.`);
      const c = await ctx.sf.getConn(body.org);
      if (String(body.confirm || '').toLowerCase() !== String(c.username).toLowerCase()) throw bad(`Confirm the deployment to ${c.username} first.`);
      const kind = await orgKind(ctx.sf, c);
      const testLevel = !kind.isSandbox ? 'RunLocalTests' : body.testLevel === 'RunLocalTests' ? 'RunLocalTests' : 'NoTestRun';
      const label = String(body.label || `${files.length} file(s)`).slice(0, 120);
      return jobs.create('org-deploy', {
        title: `${label} → ${c.alias || c.username}`,
        input: { org: body.org, testLevel, isSandbox: kind.isSandbox, label, sourceRunId: body.sourceRunId || null, paths: files.map((f) => f.path) },
        files: { 'files.json': Buffer.from(JSON.stringify(files.map((f) => ({ path: componentOf(f.path).path, content: f.content })))) },
      });
    });
  },
};
