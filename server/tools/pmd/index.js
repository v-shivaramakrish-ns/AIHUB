'use strict';
// PMD code scan. Uses the PMD 7 distribution bundled with Salesforce Code Analyzer (or HUB_PMD_HOME)
// and the local Java runtime. Sources come from uploaded files / a zip, or are pulled from an org.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { readZip } = require('../../lib/zip');

const WORK = path.join(require('../../lib/store').DATA, 'work');
const RECOMMENDED = path.join(__dirname, 'recommended.xml');
const EXT = { '.cls': 'apex', '.trigger': 'apex', '.page': 'visualforce', '.component': 'visualforce', '.js': 'javascript', '.html': 'html', '.xml': 'xml' };
const PRIORITY = { 1: 'High', 2: 'Medium high', 3: 'Medium', 4: 'Medium low', 5: 'Low' };

const CATEGORIES = [
  { id: 'recommended', label: 'Stratos recommended (security, performance, error-prone, key design rules)', ref: RECOMMENDED, language: 'Apex + Visualforce' },
  ...['bestpractices', 'codestyle', 'design', 'documentation', 'errorprone', 'performance', 'security'].map((c) => ({ id: `apex-${c}`, label: `Apex: ${c}`, ref: `category/apex/${c}.xml`, language: 'Apex' })),
  { id: 'vf-security', label: 'Visualforce: security', ref: 'category/visualforce/security.xml', language: 'Visualforce' },
  ...['bestpractices', 'codestyle', 'errorprone'].map((c) => ({ id: `js-${c}`, label: `JavaScript (LWC/Aura): ${c}`, ref: `category/ecmascript/${c}.xml`, language: 'JavaScript' })),
];

function findPmdLib() {
  const candidates = [
    process.env.HUB_PMD_HOME && path.join(process.env.HUB_PMD_HOME, 'lib'),
    process.env.HUB_PMD_HOME,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'sf', 'node_modules', '@salesforce', 'sfdx-scanner', 'dist', 'pmd7', 'lib'),
    path.join(os.homedir(), '.local', 'share', 'sf', 'node_modules', '@salesforce', 'sfdx-scanner', 'dist', 'pmd7', 'lib'),
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      const jar = fs.readdirSync(dir).find((f) => /^pmd-core-[\d.]+\.jar$/.test(f));
      if (jar) return { dir, version: jar.match(/pmd-core-([\d.]+)\.jar/)[1], source: dir.includes('sfdx-scanner') ? 'Salesforce Code Analyzer (bundled PMD)' : 'HUB_PMD_HOME' };
    } catch { /* not here */ }
  }
  return null;
}

const javaBin = () => (process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java');

let javaCache = null;
function javaVersion() {
  if (javaCache && Date.now() - javaCache.at < 10 * 60 * 1000) return Promise.resolve(javaCache.value);
  return new Promise((resolve) => {
    execFile(javaBin(), ['-version'], { windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => {
      const out = String(stderr || stdout || '');
      const m = /version "([^"]+)"/.exec(out);
      const value = err && !m ? null : { version: m ? m[1] : 'unknown', vendor: /Zulu/i.test(out) ? 'Azul Zulu' : /OpenJDK/i.test(out) ? 'OpenJDK' : /Oracle|Java\(TM\)/i.test(out) ? 'Oracle' : '' };
      javaCache = { at: Date.now(), value };
      resolve(value);
    });
  });
}

async function status() {
  const [java, pmd] = await Promise.all([javaVersion(), Promise.resolve(findPmdLib())]);
  return { java, pmd, ready: !!(java && pmd), categories: CATEGORIES.map(({ id, label, language }) => ({ id, label, language })) };
}

const safeName = (n) => String(n).replace(/\\/g, '/').split('/').map((p) => p.replace(/[^\w.@-]+/g, '_')).filter((p) => p && p !== '..').join('/');

function writeSources(dir, files) {
  let count = 0;
  const put = (name, data) => {
    const ext = path.extname(name).toLowerCase();
    if (!EXT[ext] || /-meta\.xml$/i.test(name)) return;
    if (ext === '.xml' && !/\.(flow|object|permissionset|profile)/i.test(name)) return;
    const target = path.join(dir, safeName(name));
    if (!target.startsWith(dir)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    count += 1;
  };
  for (const f of files) {
    const buf = Buffer.from(f.content, 'base64');
    if (/\.zip$/i.test(f.name)) {
      const z = readZip(buf);
      for (const n of z.names()) if (!n.endsWith('/')) put(n, z.read(n));
    } else put(f.name, buf);
  }
  return count;
}

/**
 * Reads unmanaged code from the org. With a package.xml `scope` ({ ApexClass: Set|null, ... }), only the listed
 * members are read (a null set means "*"); types not in the manifest are skipped.
 */
async function pullFromOrg(sf, c, dir, opt, scope) {
  let count = 0;
  const save = (rel, body) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body || ''); count += 1; };
  const isTest = (b) => /@istest/i.test(b || '');
  const want = (type, enabled) => (scope ? type in scope : enabled);
  const inScope = (type, name) => !scope || !scope[type] || scope[type].has(String(name).toLowerCase());
  const missing = [];
  const found = new Set();
  if (want('ApexClass', opt.classes !== false)) {
    const recs = await sf.query(c, "SELECT Name, Body FROM ApexClass WHERE NamespacePrefix = null AND Status = 'Active' ORDER BY Name", { max: 5000 });
    for (const r of recs) if (inScope('ApexClass', r.Name) && r.Body && r.Body !== '(hidden)' && (scope || opt.includeTests || !isTest(r.Body))) { save(`classes/${r.Name}.cls`, r.Body); found.add(`ApexClass:${r.Name.toLowerCase()}`); }
  }
  if (want('ApexTrigger', opt.triggers !== false)) {
    const recs = await sf.query(c, "SELECT Name, Body FROM ApexTrigger WHERE NamespacePrefix = null AND Status = 'Active' ORDER BY Name", { max: 5000 });
    for (const r of recs) if (inScope('ApexTrigger', r.Name) && r.Body) { save(`triggers/${r.Name}.trigger`, r.Body); found.add(`ApexTrigger:${r.Name.toLowerCase()}`); }
  }
  if (want('ApexPage', opt.pages)) {
    const recs = await sf.query(c, 'SELECT Name, Markup FROM ApexPage WHERE NamespacePrefix = null ORDER BY Name', { max: 2000 });
    for (const r of recs) if (inScope('ApexPage', r.Name) && r.Markup) { save(`pages/${r.Name}.page`, r.Markup); found.add(`ApexPage:${r.Name.toLowerCase()}`); }
  }
  if (want('LightningComponentBundle', opt.lwc)) {
    const recs = await sf.query(c, "SELECT FilePath, Source, LightningComponentBundle.DeveloperName FROM LightningComponentResource WHERE Format = 'js' AND LightningComponentBundle.NamespacePrefix = null", { tooling: true, max: 5000 });
    for (const r of recs) {
      const bundle = (r.LightningComponentBundle && r.LightningComponentBundle.DeveloperName) || r.FilePath.split('/')[1];
      if (r.Source && inScope('LightningComponentBundle', bundle)) { save(r.FilePath, r.Source); found.add(`LightningComponentBundle:${String(bundle).toLowerCase()}`); }
    }
  }
  if (scope) for (const [type, set] of Object.entries(scope)) if (set) for (const m of set) if (!found.has(`${type}:${m}`)) missing.push(`${type}: ${m}`);
  return { count, missing };
}

const CODE_TYPES = ['ApexClass', 'ApexTrigger', 'ApexPage', 'LightningComponentBundle'];
function scopeFromManifest(parsers, manifest) {
  const pkg = parsers.parseXml(Buffer.from(manifest.content, 'base64').toString('utf8'));
  if (pkg.kind !== 'package') throw new Error(`${manifest.name} is not a package.xml (root element must be <Package>)`);
  const scope = {};
  for (const t of pkg.types) if (CODE_TYPES.includes(t.name)) scope[t.name] = t.members.includes('*') ? null : new Set(t.members.map((m) => m.toLowerCase()));
  if (!Object.keys(scope).length) throw new Error(`${manifest.name} lists no code (ApexClass, ApexTrigger, ApexPage or LightningComponentBundle)`);
  return scope;
}

function runPmd(lib, src, rulesets, minPriority, out) {
  return new Promise((resolve, reject) => {
    const args = ['-cp', `${lib}${path.sep}*`, 'net.sourceforge.pmd.cli.PmdCli', 'check', '-d', src, '-R', rulesets.join(','), '-f', 'json', '-r', out, '--no-cache', '--no-progress', '--minimum-priority', String(minPriority)];
    const p = spawn(javaBin(), args, { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => p.kill(), 15 * 60 * 1000);
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start Java: ${e.message}`)); });
    p.on('close', (code) => {
      clearTimeout(timer);
      // PMD exit codes: 0 clean, 4 violations found, 5 recoverable errors; others are failures.
      if ([0, 4, 5].includes(code) && fs.existsSync(out)) return resolve({ code, log: err });
      reject(new Error((err.split(/\r?\n/).find((l) => /error|exception/i.test(l)) || err.trim().split(/\r?\n/).pop() || `PMD exited with code ${code}`).slice(0, 500)));
    });
  });
}

function summarize(rows, filesScanned) {
  const byPriority = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const rules = new Map();
  const files = new Map();
  const cats = new Map();
  for (const r of rows) {
    byPriority[r.priority] = (byPriority[r.priority] || 0) + 1;
    const rk = rules.get(r.rule) || { rule: r.rule, ruleset: r.ruleset, priority: r.priority, count: 0, url: r.url };
    rk.count += 1; rules.set(r.rule, rk);
    const fk = files.get(r.file) || { file: r.file, count: 0, high: 0 };
    fk.count += 1; if (r.priority <= 2) fk.high += 1; files.set(r.file, fk);
    cats.set(r.ruleset, (cats.get(r.ruleset) || 0) + 1);
  }
  const high = byPriority[1] + byPriority[2];
  return {
    filesScanned, filesWithIssues: files.size, total: rows.length, byPriority,
    byCategory: [...cats].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    topRules: [...rules.values()].sort((a, b) => a.priority - b.priority || b.count - a.count).slice(0, 25),
    topFiles: [...files.values()].sort((a, b) => b.high - a.high || b.count - a.count).slice(0, 25),
    gate: high === 0 ? 'passed' : 'failed',
    score: filesScanned ? Math.max(0, Math.round(100 - (high * 5 + byPriority[3] * 1 + (byPriority[4] + byPriority[5]) * 0.25) / Math.max(1, filesScanned) * 10)) : 0,
  };
}

async function scan(ctx, body) {
  const { sf, store } = ctx;
  const lib = findPmdLib();
  if (!lib) throw new Error('PMD was not found. Install Salesforce Code Analyzer (sf plugins install @salesforce/sfdx-scanner) or set HUB_PMD_HOME. Open Settings > Connections for the steps on this computer.');
  if (!(await javaVersion())) throw new Error('Java was not found. Install Java 11 or later, or set JAVA_HOME. Open Settings > Connections for the steps on this computer.');
  const started = Date.now();
  const id = `pmd-${Date.now().toString(36)}`;
  const dir = path.join(WORK, id);
  const src = path.join(dir, 'src');
  fs.mkdirSync(src, { recursive: true });
  try {
    let filesScanned = 0;
    let org = null;
    let apiCalls = 0;
    if (Array.isArray(body.files) && body.files.length) filesScanned += writeSources(src, body.files);
    const notes = [];
    if (body.org) {
      const c = await sf.getConn(body.org);
      const before = c.calls || 0;
      const scope = body.manifest && body.manifest.content ? scopeFromManifest(ctx.parsers, body.manifest) : null;
      const pulled = await pullFromOrg(sf, c, src, body.fromOrg || {}, scope);
      filesScanned += pulled.count;
      if (pulled.missing.length) notes.push(`${pulled.missing.length} component(s) in ${body.manifest.name} were not found in the org: ${pulled.missing.slice(0, 20).join(', ')}${pulled.missing.length > 20 ? '…' : ''}`);
      apiCalls = (c.calls || 0) - before;
      org = sf.orgInfo(c);
    }
    if (!filesScanned) throw new Error('No scannable files. Upload .cls, .trigger, .page, .component or .js files (or a zip), or pick an org.');

    const rulesets = [];
    let rulesetName = '';
    if (body.ruleset && body.ruleset.content) {
      const rs = path.join(dir, 'ruleset.xml');
      fs.writeFileSync(rs, Buffer.from(body.ruleset.content, 'base64'));
      rulesets.push(rs);
      rulesetName = body.ruleset.name || 'Custom ruleset';
    }
    const picked = CATEGORIES.filter((c) => (body.categories || []).includes(c.id));
    rulesets.push(...picked.map((c) => c.ref));
    if (!rulesets.length) { rulesets.push(RECOMMENDED); picked.push(CATEGORIES[0]); }
    rulesetName = [rulesetName, ...picked.map((c) => c.label.split(' (')[0])].filter(Boolean).join(' + ');

    const out = path.join(dir, 'report.json');
    const minPriority = Math.min(5, Math.max(1, Number(body.minPriority) || 5));
    const { log } = await runPmd(lib.dir, src, rulesets, minPriority, out);
    const json = JSON.parse(fs.readFileSync(out, 'utf8'));
    const rel = (f) => { const n = f.replace(/\\/g, '/'); const i = n.lastIndexOf('/src/'); return i >= 0 ? n.slice(i + 5) : path.basename(n); };
    const rows = [];
    for (const f of json.files || []) {
      for (const v of f.violations || []) {
        rows.push({ file: rel(f.filename), line: v.beginline, endLine: v.endline, rule: v.rule, ruleset: v.ruleset, priority: v.priority, message: v.description, url: v.externalInfoUrl });
      }
    }
    rows.sort((a, b) => a.priority - b.priority || a.file.localeCompare(b.file) || a.line - b.line);
    const errors = [...notes, ...(json.processingErrors || []).map((e) => `${rel(e.filename || '')}: ${e.message}`), ...(json.configurationErrors || []).map((e) => `${e.rule || 'config'}: ${e.message}`)].slice(0, 50);
    if (log && /WARN|ERROR/.test(log)) errors.push(...log.split(/\r?\n/).filter((l) => /\[(WARN|ERROR)\]/.test(l) || /^(WARN|ERROR)/.test(l)).slice(0, 10));
    const summary = summarize(rows, filesScanned);
    const sourceLabel = [body.files && body.files.length ? `${body.files.length} uploaded file(s)` : null, org ? `org ${org.alias || org.username}${body.manifest && body.manifest.name ? ` (${body.manifest.name})` : ''}` : null].filter(Boolean).join(' + ');
    return store.saveRun({
      kind: 'pmd', title: `PMD scan: ${sourceLabel}`, org, source: sourceLabel, ruleset: rulesetName, pmdVersion: json.pmdVersion || lib.version,
      minPriority, durationMs: Date.now() - started, apiCalls, summary, errors, rows: rows.slice(0, 20000), truncated: rows.length > 20000,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const P_FILL = { 1: 'FDE2E1', 2: 'FDEBD8', 3: 'FFF6D6', 4: 'EEF2F7', 5: 'F4F5F7' };
function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'PMD code scan report', subtitle: `${run.source} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Summary').kv([
    ['Quality gate', s.gate === 'passed' ? 'Passed: no high or medium-high findings' : `Failed: ${s.byPriority[1] + s.byPriority[2]} high / medium-high finding(s)`],
    ['Files scanned', `${s.filesScanned} (${s.filesWithIssues} with findings)`],
    ['Findings', String(s.total)],
    ['By priority', Object.entries(s.byPriority).map(([p, n]) => `${PRIORITY[p]}: ${n}`).join(' · ')],
    ['Ruleset', run.ruleset],
    ['PMD version', run.pmdVersion],
    ['Org', run.org ? `${run.org.alias || ''} ${run.org.username}`.trim() : 'n/a (uploaded files)'],
  ]);
  d.heading('Findings by category').table([{ label: 'Category', width: 6000, get: (r) => r.name }, { label: 'Findings', width: 3000, get: (r) => r.count }], s.byCategory);
  d.heading('Top rules').table([
    { label: 'Rule', width: 3200, get: (r) => r.rule },
    { label: 'Category', width: 2000, get: (r) => r.ruleset },
    { label: 'Priority', width: 1800, get: (r) => PRIORITY[r.priority], fill: (r) => P_FILL[r.priority] },
    { label: 'Count', width: 2000, get: (r) => r.count },
  ], s.topRules);
  d.heading('Files needing most attention').table([
    { label: 'File', width: 5400, get: (r) => r.file },
    { label: 'High / medium-high', width: 1800, get: (r) => r.high },
    { label: 'All findings', width: 1800, get: (r) => r.count },
  ], s.topFiles);
  d.heading('All findings');
  const rows = run.rows.slice(0, 3000);
  d.table([
    { label: 'File', width: 2400, get: (r) => r.file },
    { label: 'Line', width: 700, get: (r) => r.line },
    { label: 'Priority', width: 1300, get: (r) => PRIORITY[r.priority], fill: (r) => P_FILL[r.priority] },
    { label: 'Rule', width: 1900, get: (r) => r.rule },
    { label: 'Message', width: 2700, get: (r) => r.message },
  ], rows);
  if (run.rows.length > rows.length) d.paragraph({ text: `${run.rows.length - rows.length} more findings are in the CSV export.`, italic: true, color: '5B6475' });
  if (run.errors && run.errors.length) d.heading('Processing notes').bullets(run.errors);
  return d;
}

function card(run) {
  const s = run.summary;
  const P = { 1: 'DC2626', 2: 'EA580C', 3: 'CA8A04', 4: '4F6BED', 5: '868E96' };
  return {
    headline: `Quality gate ${s.gate} · ${s.total} finding(s)`, score: s.score, scoreLabel: 'code health', color: s.score >= 80 ? '16A34A' : s.score >= 50 ? 'D97706' : 'DC2626',
    segments: [1, 2, 3, 4, 5].map((p) => ({ label: `P${p} ${PRIORITY[p]}`, value: s.byPriority[p], color: P[p] })),
    stats: [['Files scanned', s.filesScanned], ['Files with findings', s.filesWithIssues], ['Clean files', `${Math.max(0, s.filesScanned - s.filesWithIssues)}`]],
  };
}

module.exports = {
  id: 'pmd',
  kinds: ['pmd'],
  card,
  register({ route }, ctx) {
    route('GET', '/api/tools/pmd/status', () => status());
    route('POST', '/api/tools/pmd/run', ({ body }) => scan(ctx, body));
  },
  report,
  status,
  scan,
};
