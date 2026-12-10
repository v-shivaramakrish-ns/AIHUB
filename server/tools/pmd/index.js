'use strict';
// Code review: PMD 7 (bundled with Salesforce Code Analyzer, or HUB_PMD_HOME, on the local Java runtime) plus the
// Stratos rules in rules.js, which need neither. Sources come from uploaded files / a zip, or are pulled from an org.
// Files with findings are kept with the run, so AI can fix them later (a job) and the fixes can be deployed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { readZip, writeZip } = require('../../lib/zip');
const jobs = require('../../lib/jobs');
const rules = require('./rules');

const WORK = path.join(require('../../lib/store').DATA, 'work');
const MAX_FIX_FILES = 30;
const RECOMMENDED = path.join(__dirname, 'recommended.xml');
const EXT = { '.cls': 'apex', '.trigger': 'apex', '.page': 'visualforce', '.component': 'visualforce', '.js': 'javascript', '.html': 'html', '.xml': 'xml' };
const PRIORITY = { 1: 'High', 2: 'Medium high', 3: 'Medium', 4: 'Medium low', 5: 'Low' };

const CATEGORIES = [
  { id: 'recommended', label: 'Stratos recommended (security, performance, error-prone, key design rules)', ref: RECOMMENDED, language: 'Apex + Visualforce' },
  ...['bestpractices', 'codestyle', 'design', 'documentation', 'errorprone', 'performance', 'security'].map((c) => ({ id: `apex-${c}`, label: `Apex: ${c}`, ref: `category/apex/${c}.xml`, language: 'Apex' })),
  { id: 'vf-security', label: 'Visualforce: security', ref: 'category/visualforce/security.xml', language: 'Visualforce' },
  ...['bestpractices', 'codestyle', 'errorprone'].map((c) => ({ id: `js-${c}`, label: `JavaScript (LWC/Aura): ${c}`, ref: `category/ecmascript/${c}.xml`, language: 'JavaScript' })),
];
const STRATOS_IDS = rules.CATEGORIES.map((c) => c.id);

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
  return {
    java, pmd, ready: !!(java && pmd),
    categories: [...rules.CATEGORIES.map(({ id, label, language }) => ({ id, label, language, stratos: true })), ...CATEGORIES.map(({ id, label, language }) => ({ id, label, language }))],
  };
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
    // Weighted findings per file, softened so a big code base does not just read 0%: 10 per file is about 37%.
    score: filesScanned ? Math.round(100 * Math.exp(-((high * 5 + byPriority[3] * 1 + (byPriority[4] + byPriority[5]) * 0.25) / filesScanned) / 10)) : 0,
  };
}

const walk = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replace(/\\/g, '/')]));
const reviewDir = (store, runId) => {
  if (!/^[\w-]+$/.test(runId)) throw Object.assign(new Error('Invalid run id'), { status: 400 });
  return path.join(store.userPath('code-review'), runId);
};

/** Plain text of an uploaded standards document (Word, PDF, Excel, text or markdown). */
function standardsText(parsers, file) {
  const buf = Buffer.from(file.content, 'base64');
  if (/\.(txt|md)$/i.test(file.name)) return buf.toString('utf8');
  const parsed = parsers.parseFile(file.name, buf);
  const out = [];
  const collect = (v) => { if (out.join('\n').length > 30000) return; if (typeof v === 'string') { if (v.trim()) out.push(v.trim()); } else if (Array.isArray(v)) v.forEach(collect); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!['type', 'level', 'format', 'kind', 'name', 'list'].includes(k)) collect(x); }); };
  collect(parsed.blocks || parsed.sheets || parsed.pages || parsed.text || parsed);
  return out.join('\n');
}

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** What a request asks for, and which of it can run on this computer. Throws when nothing can run. */
async function planOf(body) {
  const picked = body.categories || [];
  const stratosPicked = picked.filter((id) => STRATOS_IDS.includes(id));
  const pmdPicked = CATEGORIES.filter((c) => picked.includes(c.id));
  const wantsPmd = !!(pmdPicked.length || (body.ruleset && body.ruleset.content) || !stratosPicked.length);
  let lib = wantsPmd ? findPmdLib() : null;
  const java = wantsPmd && lib ? await javaVersion() : null;
  const skipNote = [];
  if (wantsPmd && (!lib || !java)) {
    const why = !lib ? 'PMD was not found. Install Salesforce Code Analyzer (sf plugins install @salesforce/sfdx-scanner) or set HUB_PMD_HOME.' : 'Java was not found. Install Java 11 or later, or set JAVA_HOME.';
    if (!stratosPicked.length) throw new Error(`${why} Open Settings > Connections for the steps on this computer.`);
    skipNote.push(`${why} The PMD rules were skipped; only the Stratos rules ran.`);
    lib = null;
  }
  return { stratosPicked, pmdPicked, wantsPmd, lib, skipNote, minPriority: Math.min(5, Math.max(1, Number(body.minPriority) || 5)) };
}

/** Phase 1: puts the code to review into `src` (uploaded files, a zip, or unmanaged code pulled from an org). */
async function collect(ctx, body, src) {
  const { sf } = ctx;
  fs.mkdirSync(src, { recursive: true });
  let filesScanned = 0;
  let org = null;
  let apiCalls = 0;
  const notes = [];
  if (Array.isArray(body.files) && body.files.length) filesScanned += writeSources(src, body.files);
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
  return { filesScanned, org, apiCalls, notes };
}

/** Phase 2: PMD, when it is installed and rules for it were chosen. */
async function analysePmd(body, plan, dir, src) {
  const out = { rows: [], errors: [], names: [], pmdVersion: null };
  if (!plan.lib) return out;
  const rulesets = [];
  if (body.ruleset && body.ruleset.content) {
    const rs = path.join(dir, 'ruleset.xml');
    fs.writeFileSync(rs, Buffer.from(body.ruleset.content, 'base64'));
    rulesets.push(rs);
    out.names.push(body.ruleset.name || 'Custom ruleset');
  }
  const chosen = [...plan.pmdPicked];
  rulesets.push(...chosen.map((c) => c.ref));
  if (!rulesets.length) { rulesets.push(RECOMMENDED); chosen.push(CATEGORIES[0]); }
  out.names.push(...chosen.map((c) => c.label.split(' (')[0]));
  const report = path.join(dir, 'report.json');
  const { log } = await runPmd(plan.lib.dir, src, rulesets, plan.minPriority, report);
  const json = JSON.parse(fs.readFileSync(report, 'utf8'));
  const rel = (f) => { const n = f.replace(/\\/g, '/'); const i = n.lastIndexOf('/src/'); return i >= 0 ? n.slice(i + 5) : path.basename(n); };
  for (const f of json.files || []) {
    for (const v of f.violations || []) out.rows.push({ file: rel(f.filename), line: v.beginline, endLine: v.endline, rule: v.rule, ruleset: v.ruleset, priority: v.priority, message: v.description, url: v.externalInfoUrl });
  }
  out.errors.push(...(json.processingErrors || []).map((e) => `${rel(e.filename || '')}: ${e.message}`), ...(json.configurationErrors || []).map((e) => `${e.rule || 'config'}: ${e.message}`));
  if (log && /WARN|ERROR/.test(log)) out.errors.push(...log.split(/\r?\n/).filter((l) => /\[(WARN|ERROR)\]/.test(l) || /^(WARN|ERROR)/.test(l)).slice(0, 10));
  out.pmdVersion = json.pmdVersion || plan.lib.version;
  return out;
}

/** Phase 3: the built-in Stratos rules. */
function analyseStratos(plan, src) {
  const out = { rows: [], names: [] };
  if (!plan.stratosPicked.length) return out;
  out.names.push(...rules.CATEGORIES.filter((c) => plan.stratosPicked.includes(c.id)).map((c) => `Stratos ${c.label.split(' (')[0].toLowerCase()}`));
  for (const f of walk(src)) out.rows.push(...rules.check(f, fs.readFileSync(path.join(src, f), 'utf8'), plan.stratosPicked).filter((r) => r.priority <= plan.minPriority));
  return out;
}

/** Last phase: merges the findings, saves the run and keeps the files that have findings so they can be opened and fixed. */
function conclude(ctx, body, plan, { collected, pmd, stratos }, src, started) {
  const { store } = ctx;
  const rows = [...pmd.rows, ...stratos.rows].sort((a, b) => a.priority - b.priority || a.file.localeCompare(b.file) || a.line - b.line);
  const names = [...pmd.names, ...stratos.names];
  const errors = [...plan.skipNote, ...collected.notes, ...pmd.errors];
  let standards = null;
  if (body.standards && body.standards.content) {
    try { const text = standardsText(ctx.parsers, body.standards); standards = { name: body.standards.name, chars: text.length, text: text.slice(0, 20000) }; } catch (e) { errors.push(`Project standards ${body.standards.name}: ${e.message}`); }
  }
  const { org } = collected;
  const summary = summarize(rows, collected.filesScanned);
  const sourceLabel = [body.files && body.files.length ? `${body.files.length} uploaded file(s)` : null, org ? `org ${org.alias || org.username}${body.manifest && body.manifest.name ? ` (${body.manifest.name})` : ''}` : null].filter(Boolean).join(' + ');
  const run = store.saveRun({
    kind: 'pmd', title: `Code review: ${sourceLabel}`, org, source: sourceLabel, ruleset: names.join(' + '), pmdVersion: pmd.pmdVersion,
    minPriority: plan.minPriority, durationMs: Date.now() - started, apiCalls: collected.apiCalls, summary, errors: errors.slice(0, 60), rows: rows.slice(0, 20000), truncated: rows.length > 20000,
    standards: standards && { name: standards.name, chars: standards.chars }, fixable: true,
  });
  const keep = reviewDir(store, run.id);
  const withFindings = new Set(rows.map((r) => r.file));
  for (const f of walk(src)) if (withFindings.has(f)) { fs.mkdirSync(path.dirname(path.join(keep, 'src', f)), { recursive: true }); fs.copyFileSync(path.join(src, f), path.join(keep, 'src', f)); }
  if (standards) { fs.mkdirSync(keep, { recursive: true }); fs.writeFileSync(path.join(keep, 'standards.txt'), standards.text); }
  return run;
}

/** One call, start to finish (used by the Deployment gate). The Code review page runs the same phases as a job. */
async function scan(ctx, body) {
  const plan = await planOf(body);
  const started = Date.now();
  const dir = path.join(WORK, `pmd-${Date.now().toString(36)}`);
  const src = path.join(dir, 'src');
  try {
    const collected = await collect(ctx, body, src);
    const pmd = await analysePmd(body, plan, dir, src);
    const stratos = analyseStratos(plan, src);
    return conclude(ctx, body, plan, { collected, pmd, stratos }, src, started);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- Code review as a job: collect, PMD, Stratos rules. It keeps running when the person opens another page ----------
const jobDir = (job) => path.join(WORK, `review-${job.id}`);
const bodyOf = (job) => JSON.parse(fs.readFileSync(jobs.attachment(job.id, 'body.json'), 'utf8'));
const readPart = (job, name, fallback) => { const f = jobs.attachment(job.id, name); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback; };
const writePart = (job, name, data) => fs.writeFileSync(jobs.attachment(job.id, name), JSON.stringify(data));
const REVIEW_PARTS = ['body.json', 'collected.json', 'pmd.json', 'stratos.json'];

/** Review folders older than a day belong to jobs that were cancelled or lost; remove them. */
function sweepWork() {
  try {
    for (const d of fs.readdirSync(WORK)) {
      const p = path.join(WORK, d);
      if (/^(review|pmd)-/.test(d) && Date.now() - fs.statSync(p).mtimeMs > 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch { /* nothing to sweep */ }
}

function makeReviewSteps(ctx) {
  return [
    {
      id: 'collect', label: 'Collect the code', stopOnFail: true,
      async run(job, step, h) {
        const body = bodyOf(job);
        const dir = jobDir(job);
        fs.rmSync(dir, { recursive: true, force: true });
        h.progress(15, body.org ? `Reading code from ${body.org}` : 'Reading the uploaded files');
        const c = await collect(ctx, body, path.join(dir, 'src'));
        writePart(job, 'collected.json', c);
        return { status: 'passed', detail: `${c.filesScanned} file(s)${c.org ? ` from ${c.org.alias || c.org.username}` : ''}` };
      },
    },
    {
      id: 'pmd', label: 'Check with PMD',
      async run(job, step, h) {
        const body = bodyOf(job);
        const plan = await planOf(body);
        if (!plan.lib) return { status: 'skipped', detail: plan.wantsPmd ? 'PMD is not connected on this computer' : 'No PMD rules chosen' };
        h.progress(20, 'PMD is checking the code. Large projects take a few minutes');
        const r = await analysePmd(body, plan, jobDir(job), path.join(jobDir(job), 'src'));
        writePart(job, 'pmd.json', r);
        return { status: 'passed', detail: `${r.rows.length} finding(s)` };
      },
    },
    {
      id: 'stratos', label: 'Check limits, practices, naming and spacing',
      async run(job, step, h) {
        const plan = await planOf(bodyOf(job));
        if (!plan.stratosPicked.length) return { status: 'skipped', detail: 'No Stratos rules chosen' };
        h.progress(30, 'Reading every file');
        const r = analyseStratos(plan, path.join(jobDir(job), 'src'));
        writePart(job, 'stratos.json', r);
        return { status: 'passed', detail: `${r.rows.length} finding(s)` };
      },
    },
  ];
}

const finishReview = (ctx) => async (job) => {
  const body = bodyOf(job);
  const plan = await planOf(body);
  const parts = { collected: readPart(job, 'collected.json'), pmd: readPart(job, 'pmd.json', { rows: [], errors: [], names: [], pmdVersion: null }), stratos: readPart(job, 'stratos.json', { rows: [], names: [] }) };
  try {
    const run = conclude(ctx, body, plan, parts, path.join(jobDir(job), 'src'), Date.parse(job.createdAt) || Date.now());
    const s = run.summary;
    return { runId: run.id, outcome: { label: s.total ? `${s.total} finding(s) · gate ${s.gate}` : 'No findings', tone: s.gate === 'passed' ? 'ok' : 'warn', text: `${s.filesWithIssues} of ${s.filesScanned} file(s) have findings. Click a file to see exactly where.` } };
  } finally {
    fs.rmSync(jobDir(job), { recursive: true, force: true });
    for (const n of REVIEW_PARTS) fs.rmSync(jobs.attachment(job.id, n), { force: true });
  }
};



// ---------- AI fixes (a job: one AI call per file, then a check of every fixed file) ----------
const LANG = { cls: 'apex', trigger: 'apex', js: 'javascript', html: 'html', page: 'html', component: 'html', xml: 'xml' };
const savedFiles = (store, runId) => { const dir = path.join(reviewDir(store, runId), 'src'); return fs.existsSync(dir) ? walk(dir) : []; };

function fixPrompt(file, src, findings, standards) {
  const lang = LANG[path.extname(file).slice(1).toLowerCase()] || '';
  return [
    'You are a senior Salesforce developer fixing code review findings in one file.',
    'Rules you must follow:',
    '- Do not change what the code does: same behaviour, same results, same exceptions, same public and global signatures, same class and method names.',
    '- Fix the findings listed below. Reformat only the lines you touch. Keep every other line, comment and feature header (like /* SF-323 ... */) exactly as it is.',
    '- For governor limit findings, move SOQL, DML, callouts and emails out of loops by collecting into Lists, Sets and Maps first.',
    '- If a finding cannot be fixed without changing behaviour, leave that code as it is and list it under NOT FIXED.',
    standards ? `\nProject standards to follow while fixing:\n${standards.slice(0, 8000)}\n` : '',
    `File: ${file}`,
    'Findings:',
    ...findings.slice(0, 80).map((r) => `- line ${r.line} [P${r.priority}] ${r.rule}: ${r.message}`),
    `\nCode:\n\`\`\`${lang}\n${src}\n\`\`\``,
    `\nReply with exactly three parts: the complete fixed file in one \`\`\`${lang} block, then a line "CHANGES:" with one bullet per change (mention the line), then a line "NOT FIXED:" with bullets, or "none".`,
  ].join('\n');
}

function parseFix(text) {
  const m = /```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n```/.exec(text);
  const after = text.slice(m ? m.index + m[0].length : 0);
  const section = (name) => {
    const s = new RegExp(`${name}:?\\s*\\n([\\s\\S]*?)(?=\\n[A-Z ]{4,}:|$)`, 'i').exec(after);
    return s ? s[1].split(/\r?\n/).map((l) => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim()).filter((l) => l && !/^none\.?$/i.test(l)).slice(0, 40) : [];
  };
  return { code: m ? m[1] : null, changes: section('CHANGES'), notFixed: section('NOT FIXED') };
}

function makeFixSteps(ctx) {
  const { store } = ctx;
  return [
    {
      id: 'fix', label: 'Fix the code with AI', stopOnFail: true,
      async run(job, step, h) {
        const run = store.getRun(job.input.runId);
        const dir = path.join(reviewDir(store, run.id), 'src');
        const stdFile = path.join(reviewDir(store, run.id), 'standards.txt');
        const standards = fs.existsSync(stdFile) ? fs.readFileSync(stdFile, 'utf8') : '';
        const files = job.input.files;
        let fixed = 0;
        for (const [i, file] of files.entries()) {
          if (h.cancelled()) throw new Error('Cancelled');
          const out = jobs.attachment(job.id, `fix${i}.json`);
          if (fs.existsSync(out)) { if (JSON.parse(fs.readFileSync(out, 'utf8')).status === 'fixed') fixed += 1; continue; }
          h.progress((i / files.length) * 100, `Fixing ${file} (${i + 1} of ${files.length})`);
          const before = fs.readFileSync(path.join(dir, file), 'utf8');
          const findings = run.rows.filter((r) => r.file === file && r.priority <= job.input.maxPriority);
          let item;
          try {
            const r = await ctx.ai.ask(fixPrompt(file, before, findings, standards));
            const p = parseFix(String(r.text || ''));
            if (!p.code || p.code.trim().length < before.trim().length * 0.4) item = { status: 'failed', error: 'The AI did not return the complete file, so nothing was changed.' };
            else if (p.code.replace(/\s+/g, '') === before.replace(/\s+/g, '')) item = { status: 'unchanged', after: before, changes: [], notFixed: p.notFixed };
            else item = { status: 'fixed', after: p.code.endsWith('\n') || !before.endsWith('\n') ? p.code : `${p.code}\n`, changes: p.changes, notFixed: p.notFixed, model: r.model };
          } catch (e) { item = { status: 'failed', error: e.message.slice(0, 300) }; }
          if (item.status === 'fixed') fixed += 1;
          fs.writeFileSync(out, JSON.stringify({ file, before, findings: findings.length, ...item }));
          h.log(`${file}: ${item.status}${item.error ? ` (${item.error})` : ''}`);
        }
        return { status: fixed ? 'passed' : 'failed', detail: `${fixed} of ${files.length} file(s) fixed` };
      },
    },
    {
      id: 'check', label: 'Check the fixed code',
      async run(job, step, h) {
        let broken = 0;
        let before = 0;
        let after = 0;
        const all = rules.CATEGORIES.map((c) => c.id);
        job.input.files.forEach((file, i) => {
          const f = jobs.attachment(job.id, `fix${i}.json`);
          if (!fs.existsSync(f)) return;
          const item = JSON.parse(fs.readFileSync(f, 'utf8'));
          if (item.status !== 'fixed') return;
          const b = rules.check(file, item.before, all).filter((r) => r.priority <= 3).length;
          const a = rules.check(file, item.after, all).filter((r) => r.priority <= 3).length;
          before += b; after += a;
          item.check = { before: b, after: a };
          if (/\.(cls|trigger|js)$/i.test(file) && rules.braceBalance(item.after) !== rules.braceBalance(item.before)) {
            item.status = 'failed';
            item.error = 'The fixed file has unbalanced braces, so it was rejected and the original kept.';
            broken += 1;
          }
          fs.writeFileSync(f, JSON.stringify(item));
        });
        h.progress(100);
        return { status: broken ? 'warn' : 'passed', detail: `Stratos rules (priority 1-3): ${before} before, ${after} after${broken ? ` · ${broken} fix(es) rejected` : ''}` };
      },
    },
  ];
}

const finishFix = (ctx) => async (job) => {
  const items = job.input.files.map((file, i) => { const f = jobs.attachment(job.id, `fix${i}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { file, status: 'failed', error: 'Not processed' }; });
  for (let i = 0; i < job.input.files.length; i++) fs.rmSync(jobs.attachment(job.id, `fix${i}.json`), { force: true });
  const fixed = items.filter((x) => x.status === 'fixed').length;
  ctx.store.updateRun(job.input.runId, { fixes: { at: new Date().toISOString(), jobId: job.id, files: items.map((x) => ({ ...x, after: x.status === 'fixed' ? x.after : undefined })) } });
  ctx.store.notify({ kind: 'pmd', title: 'Code fixes ready', text: `${fixed} of ${items.length} file(s) fixed. Review old against new, then copy, export or deploy.`, tone: fixed ? 'ok' : 'warn', link: `/history/${job.input.runId}` });
  return { runId: job.input.runId, outcome: { label: fixed ? `${fixed} file(s) fixed` : 'Nothing could be fixed', tone: fixed ? 'ok' : 'warn', text: 'Review the changes below.' } };
};

const P_FILL = { 1: 'FDE2E1', 2: 'FDEBD8', 3: 'FFF6D6', 4: 'EEF2F7', 5: 'F4F5F7' };
function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'Code review report', subtitle: `${run.source} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Summary').kv([
    ['Quality gate', s.gate === 'passed' ? 'Passed: no high or medium-high findings' : `Failed: ${s.byPriority[1] + s.byPriority[2]} high / medium-high finding(s)`],
    ['Files scanned', `${s.filesScanned} (${s.filesWithIssues} with findings)`],
    ['Findings', String(s.total)],
    ['By priority', Object.entries(s.byPriority).map(([p, n]) => `${PRIORITY[p]}: ${n}`).join(' · ')],
    ['Rules', run.ruleset],
    ['PMD version', run.pmdVersion || 'not used (Stratos rules only)'],
    ...(run.standards ? [['Project standards', run.standards.name]] : []),
    ...(run.fixes ? [['AI fixes', `${run.fixes.files.filter((x) => x.status === 'fixed').length} of ${run.fixes.files.length} file(s) fixed on ${new Date(run.fixes.at).toLocaleString()}`]] : []),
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
  if (run.fixes && run.fixes.files.length) {
    d.heading('AI fixes').table([
      { label: 'File', width: 2600, get: (x) => x.file },
      { label: 'Result', width: 1100, get: (x) => x.status, fill: (x) => (x.status === 'fixed' ? 'DCF5E7' : x.status === 'failed' ? 'FDE2E1' : 'EEF2F7') },
      { label: 'Changes', width: 5300, get: (x) => (x.error ? x.error : [...(x.changes || []), ...(x.notFixed || []).map((n) => `Not fixed: ${n}`)].join('\n')) },
    ], run.fixes.files);
  }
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
    jobs.register('code-fix', { steps: makeFixSteps(ctx), finish: finishFix(ctx), needsUser: true });
    route('GET', '/api/tools/pmd/status', () => status());
    jobs.register('code-review', { steps: makeReviewSteps(ctx), finish: finishReview(ctx) });
    route('POST', '/api/tools/pmd/run', async ({ body }) => {
      await planOf(body);
      if (!(Array.isArray(body.files) && body.files.length) && !body.org) throw bad('Upload the code to review, or pick an org.');
      sweepWork();
      const label = [body.files && body.files.length ? `${body.files.length} uploaded file(s)` : null, body.org ? `org ${body.org}` : null].filter(Boolean).join(' + ');
      return jobs.create('code-review', {
        title: `Code review: ${label}`,
        input: { org: body.org || null, files: (body.files || []).length, standards: body.standards ? body.standards.name : null, categories: body.categories || [] },
        files: { 'body.json': Buffer.from(JSON.stringify(body)) },
      });
    });
    route('GET', '/api/tools/pmd/source', ({ query }) => {
      const base = path.join(reviewDir(ctx.store, String(query.get('run') || '')), 'src');
      const file = String(query.get('file') || '');
      const target = path.resolve(base, file);
      if (!file || !target.startsWith(base + path.sep) || !fs.existsSync(target)) throw bad('The code of this file was not kept. Reviews made before this version, and files without findings, are not stored. Run the review again.', 404);
      return { file, content: fs.readFileSync(target, 'utf8') };
    });
    route('POST', '/api/tools/pmd/fix', ({ body }) => {
      const run = ctx.store.getRun(String(body.runId || ''));
      if (run.kind !== 'pmd') throw Object.assign(new Error('Only a code review can be fixed.'), { status: 400 });
      const maxPriority = Math.min(5, Math.max(1, Number(body.maxPriority) || 5));
      const saved = new Set(savedFiles(ctx.store, run.id));
      const withFindings = [...new Set(run.rows.filter((r) => r.priority <= maxPriority).map((r) => r.file))].filter((f) => saved.has(f) && /\.(cls|trigger|js|html|page|component)$/i.test(f));
      const wanted = Array.isArray(body.files) && body.files.length ? withFindings.filter((f) => body.files.includes(f)) : withFindings;
      if (!wanted.length) throw Object.assign(new Error(saved.size ? 'There is nothing to fix at this priority.' : 'The code of this review was not kept (it ran before fixes existed). Run the review again, then fix.'), { status: 400 });
      const files = wanted.slice(0, MAX_FIX_FILES);
      return jobs.create('code-fix', { title: `Fix ${files.length} file(s): ${run.source}`, input: { runId: run.id, files, maxPriority, more: wanted.length - files.length } });
    });
    route('GET', '/api/tools/pmd/fixes/:id/zip', ({ params }) => {
      const run = ctx.store.getRun(params.id);
      const fixed = ((run && run.fixes && run.fixes.files) || []).filter((x) => x.status === 'fixed');
      if (!fixed.length) throw Object.assign(new Error('This review has no fixed files yet.'), { status: 400 });
      const { componentOf } = require('../orgdeploy');
      const where = (f) => { const c = componentOf(f); return c ? c.path : f.replace(/\\/g, '/').replace(/^.*?\/default\//, ''); };
      return { name: `code-review-fixes-${run.id}.zip`, base64: writeZip(fixed.map((x) => ({ name: `force-app/main/default/${where(x.file)}`, data: Buffer.from(x.after, 'utf8') }))).toString('base64') };
    });
  },
  report,
  status,
  scan,
};
