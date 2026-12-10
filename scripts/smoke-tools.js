'use strict';
// Read-only smoke tests against a real org, so a bad query shows up at once:
//   node scripts/smoke-tools.js <org> [kyo|impact|deploy]
// kyo: Know your org summary, cautions and anything that could not be read.
// impact: Impact analysis on a few real classes, fields, labels and LWC from the org (no AI, nothing is changed).
const fs = require('fs');
const os = require('os');
const path = require('path');
const sf = require('../server/lib/sf');
const pkgxml = require('../server/lib/pkgxml');

async function kyo(org) {
  const tool = require('../server/tools/kyo');
  const routes = {};
  tool.register({ route: (m, p, fn) => { routes[p] = fn; } }, { sf, store: { saveRun: (r) => r } });
  const started = Date.now();
  const run = await routes['/api/tools/kyo/run']({ body: { org } });
  console.log(`${run.profile.name} · ${run.profile.edition} · sandbox ${run.profile.sandbox} · ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log('summary', JSON.stringify(run.summary));
  console.log('clouds', run.clouds.map((c) => `${c.name} (${c.evidence})`).join('; ') || 'none');
  console.log('storage', run.storage.data && `${run.storage.data.pct}% data`, run.storage.file && `${run.storage.file.pct}% file`);
  console.log('limits', run.limits.length, 'packages', run.packages.length, 'user licenses', run.licenses.user.length, 'PSLs', run.licenses.permissionSet.length);
  for (const m of run.metadata) console.log(`  ${m.group.padEnd(15)} ${m.label.padEnd(40)} ${String(m.count).padStart(9)}${m.max ? ` / ${m.max} (${m.pct}%)` : ''}`);
  console.log('cautions'); for (const c of run.cautions) console.log(`  [${c.level}] ${c.title}: ${c.text}`);
  console.log('notes'); for (const n of run.notes) console.log(`  ${n}`);
}

async function impact(org) {
  const jobs = require('../server/lib/jobs');
  const tool = require('../server/tools/impact');
  const c = await sf.getConn(org);
  const pick = async (soql, tooling) => (await sf.query(c, soql, { tooling }).catch(() => []));
  const classes = await pick('SELECT Name FROM ApexClass WHERE NamespacePrefix = null ORDER BY LastModifiedDate DESC LIMIT 4');
  const fields = await pick("SELECT DeveloperName, TableEnumOrId FROM CustomField WHERE NamespacePrefix = null AND TableEnumOrId IN ('Account', 'Contact', 'Case', 'Opportunity', 'Lead') LIMIT 3", true);
  const labels = await pick('SELECT Name FROM ExternalString WHERE NamespacePrefix = null LIMIT 2', true);
  const lwc = await pick('SELECT DeveloperName FROM LightningComponentBundle WHERE NamespacePrefix = null LIMIT 2', true);
  const types = new Map();
  const add = (t, m) => { if (!types.has(t)) types.set(t, new Set()); types.get(t).add(m); };
  classes.forEach((r) => add('ApexClass', r.Name));
  fields.forEach((r) => add('CustomField', `${r.TableEnumOrId}.${r.DeveloperName}__c`));
  labels.forEach((r) => add('CustomLabel', r.Name));
  lwc.forEach((r) => add('LightningComponentBundle', r.DeveloperName));
  add('ApexClass', 'Stratos_Not_In_Org_Smoke');
  const xml = pkgxml.build(types, c.apiVersion);
  console.log(xml);

  let def;
  const register = jobs.register;
  jobs.register = (kind, d) => { if (kind === 'impact') def = d; };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stratos-impact-'));
  jobs.attachment = (id, name) => path.join(tmp, name);
  let saved;
  tool.register({ route: () => {} }, { sf, ai: { ask: async () => { throw new Error('AI is off in the smoke test'); } }, store: { saveRun: (r) => { saved = { id: 'smoke', createdAt: new Date().toISOString(), ...r }; return saved; }, notify: () => {} } });
  jobs.register = register;
  fs.writeFileSync(path.join(tmp, 'package.xml'), xml);
  const job = { id: 'smoke', kind: 'impact', input: { org, ai: false, reports: true }, state: {}, steps: def.steps.map((s) => ({ id: s.id, label: s.label })) };
  const h = { progress: (p, d) => process.stdout.write(`\r  ${p}% ${String(d || '').slice(0, 90).padEnd(90)}`), log: () => {}, keep: (patch) => Object.assign(job.state, patch), cancelled: () => false };
  for (const s of def.steps) {
    const t = Date.now();
    const r = await s.run(job, job.steps.find((x) => x.id === s.id), h);
    console.log(`\n${s.label}: ${r.status} in ${((Date.now() - t) / 1000).toFixed(1)} s · ${r.detail || ''}`);
    if (r.status === 'failed' && s.stopOnFail) break;
  }
  const out = await def.finish(job);
  console.log('outcome', JSON.stringify(out.outcome));
  const run = saved;
  console.log('summary', JSON.stringify(run.summary));
  for (const comp of run.components) console.log(`  ${comp.type} ${comp.name}: exists ${comp.exists} · refs ${comp.refs} · ${comp.level}`);
  for (const r of run.references.slice(0, 15)) console.log(`    ${run.components[r.comp].name} <- ${r.refType} ${r.refName} [${r.category}/${r.level}/${r.confidence}/${r.via.join('+')}]${r.feature ? ` ${r.feature}` : ''}`);
  console.log('coverage', JSON.stringify(run.coverage).slice(0, 1500));
  fs.rmSync(tmp, { recursive: true, force: true });
}

// deploy: the confirmation preview and the package for one real class and one LWC file. The deploy step is not run.
async function deployPackage(org) {
  const jobs = require('../server/lib/jobs');
  const { readZip } = require('../server/lib/zip');
  const tool = require('../server/tools/orgdeploy');
  const c = await sf.getConn(org);
  const [cls] = await sf.query(c, 'SELECT Name, Body FROM ApexClass WHERE NamespacePrefix = null AND Status = \'Active\' ORDER BY LastModifiedDate DESC LIMIT 1');
  const [lwc] = await sf.query(c, 'SELECT DeveloperName FROM LightningComponentBundle WHERE NamespacePrefix = null LIMIT 1', { tooling: true }).catch(() => []);
  const files = [{ path: `classes/${cls.Name}.cls`, content: cls.Body }];
  if (lwc) files.push({ path: `lwc/${lwc.DeveloperName}/${lwc.DeveloperName}.js`, content: '// smoke\n' });
  let def;
  const register = jobs.register;
  jobs.register = (kind, d) => { if (kind === 'org-deploy') def = d; };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stratos-deploy-'));
  jobs.attachment = (id, name) => path.join(tmp, name);
  const routes = {};
  tool.register({ route: (m, p, fn) => { routes[p] = fn; } }, { sf, store: { saveRun: (r) => r, notify: () => {} } });
  jobs.register = register;
  console.log('preview', JSON.stringify(await routes['/api/org-deploy/preview']({ body: { org, paths: files.map((f) => f.path) } })));
  fs.writeFileSync(path.join(tmp, 'files.json'), JSON.stringify(files));
  const job = { id: 'smoke', input: { org }, state: {} };
  const r = await def.steps[0].run(job, {}, { progress: () => {}, log: () => {}, keep: (p) => Object.assign(job.state, p), cancelled: () => false });
  console.log('package step', JSON.stringify(r));
  if (fs.existsSync(path.join(tmp, 'pkg.zip'))) {
    const z = readZip(fs.readFileSync(path.join(tmp, 'pkg.zip')));
    console.log('zip', z.names().join(', '));
    console.log(z.text('package.xml'));
    console.log(z.text(`classes/${cls.Name}.cls-meta.xml`));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

(async () => {
  const [org, mode = 'kyo'] = process.argv.slice(2);
  if (!org) { console.log('Usage: node scripts/smoke-tools.js <org> [kyo|impact|deploy]'); process.exit(2); }
  await (mode === 'impact' ? impact(org) : mode === 'deploy' ? deployPackage(org) : kyo(org));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
