'use strict';
// Metadata comparison: org vs org, package.xml vs org, file vs file. Uses listMetadata (names + audit dates).
const sf = require('../lib/sf');
const store = require('../lib/store');
const { parseFile, parseXml } = require('../lib/parsers');

const FOLDER_TYPES = { Report: 'ReportFolder', Dashboard: 'DashboardFolder', Document: 'DocumentFolder', EmailTemplate: 'EmailFolder' };

const COMMON_TYPES = [
  'ApexClass', 'ApexTrigger', 'ApexPage', 'ApexComponent', 'LightningComponentBundle', 'AuraDefinitionBundle', 'Flow',
  'CustomObject', 'CustomField', 'ValidationRule', 'RecordType', 'Layout', 'FlexiPage', 'CompactLayout', 'ListView',
  'PermissionSet', 'PermissionSetGroup', 'Profile', 'CustomPermission', 'CustomApplication', 'CustomTab', 'CustomLabels',
  'CustomMetadata', 'StaticResource', 'EmailTemplate', 'Report', 'Dashboard', 'Queue', 'Group', 'Role', 'SharingRules',
  'GlobalValueSet', 'StandardValueSet', 'QuickAction', 'Workflow', 'AssignmentRules', 'NamedCredential', 'RemoteSiteSetting', 'ConnectedApp',
];

const lc = (s) => String(s || '').toLowerCase();
const isManaged = (e) => /^installed/i.test(e.manageableState || '');

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

async function listType(c, type, folders) {
  const folderType = FOLDER_TYPES[type];
  if (!folderType) return sf.listMetadata(c, [{ type }]);
  let names = folders;
  if (!names) names = (await sf.listMetadata(c, [{ type: folderType }])).map((f) => f.fullName).slice(0, 100);
  const queries = names.map((folder) => ({ type, folder }));
  const items = queries.length ? await sf.listMetadata(c, queries) : [];
  return items.filter((x) => x.fullName);
}

async function inventory(c, types, includeManaged) {
  const result = {};
  await pool(types, 4, async (type) => {
    try {
      const entries = (await listType(c, type)).filter((e) => includeManaged || !isManaged(e));
      result[type] = { entries };
    } catch (e) {
      result[type] = { entries: [], error: e.message };
    }
  });
  return result;
}

const slim = (e) => e && { lastModifiedDate: e.lastModifiedDate, lastModifiedByName: e.lastModifiedByName };

// ---------- content comparison ----------
// Child metadata types live inside their parent object's file; compare only their own subtree.
const CHILD = { CustomField: 'fields', ValidationRule: 'validationRules', RecordType: 'recordTypes', ListView: 'listViews', CompactLayout: 'compactLayouts', WebLink: 'webLinks', FieldSet: 'fieldSets', BusinessProcess: 'businessProcesses' };
const NO_RETRIEVE = new Set(['Profile']); // profile retrieves depend on what else is in the package; compare by name only
const MAX_CONTENT = 2500;
const isXmlFile = (f) => /\.xml$/i.test(f) || !/\.(cls|trigger|page|component|js|html|css|svg|resource|email|txt)$/i.test(f);
const clean = (buf) => buf.toString('utf8').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();

/** Line diff (LCS on the changed middle part). Returns { added, removed, hunk[] } with at most `max` lines of hunk. */
function lineDiff(a, b, max = 60) {
  const A = a.split('\n');
  const B = b.split('\n');
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length - 1;
  let eb = B.length - 1;
  while (ea >= s && eb >= s && A[ea] === B[eb]) { ea--; eb--; }
  const a2 = A.slice(s, ea + 1);
  const b2 = B.slice(s, eb + 1);
  const hunk = [];
  let added = 0;
  let removed = 0;
  if (a2.length * b2.length > 2_000_000) {
    const setB = new Set(b2);
    const setA = new Set(a2);
    for (const l of a2) if (!setB.has(l)) { removed++; if (hunk.length < max) hunk.push({ t: '-', n: null, s: l }); }
    for (const l of b2) if (!setA.has(l)) { added++; if (hunk.length < max) hunk.push({ t: '+', n: null, s: l }); }
    return { added, removed, hunk, approx: true };
  }
  const m = a2.length;
  const n = b2.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a2[i] === b2[j]) { i++; j++; continue; }
    if (j < n && (i >= m || dp[i][j + 1] >= dp[i + 1][j])) { added++; if (hunk.length < max) hunk.push({ t: '+', n: s + j + 1, s: b2[j] }); j++; }
    else { removed++; if (hunk.length < max) hunk.push({ t: '-', n: s + i + 1, s: a2[i] }); i++; }
  }
  return { added, removed, hunk };
}

function xmlEntries(buf, child) {
  const parsed = parseXml(buf.toString('utf8'));
  const entries = parsed.entries || {};
  if (!child) return entries;
  const prefix = `${CHILD[child.type]}[${child.name}]`;
  return Object.fromEntries(Object.entries(entries).filter(([k]) => k === prefix || k.startsWith(`${prefix}.`)));
}

/** Files that make up a component in a retrieve result. */
function filesOf(files, prop) {
  const out = [];
  if (files.has(prop.fileName)) out.push(prop.fileName);
  if (files.has(`${prop.fileName}-meta.xml`)) out.push(`${prop.fileName}-meta.xml`);
  if (!out.length) for (const k of files.keys()) if (k.startsWith(`${prop.fileName}/`)) out.push(k);
  return out.sort();
}

function compareComponent(type, fullName, ra, rb) {
  const child = CHILD[type] ? { type, name: fullName.split('.').slice(1).join('.') } : null;
  const guess = (files) => {
    const want = lc(fullName.split('.')[0]);
    const hits = [...files.keys()].filter((k) => { const p = k.split('/'); return lc(p[1] || '') === want || lc((p[1] || '').replace(/\..*$/, '')) === want; });
    return hits.length ? hits.sort() : null;
  };
  const fa = ra.index.get(`${type}:${lc(fullName)}`) || guess(ra.files);
  const fb = rb.index.get(`${type}:${lc(fullName)}`) || guess(rb.files);
  if (!fa || !fb) return { content: 'unavailable' };
  const names = [...new Set([...fa.map((f) => f.replace(/^[^/]+\//, '')), ...fb.map((f) => f.replace(/^[^/]+\//, ''))])];
  const pathA = new Map(fa.map((f) => [f.replace(/^[^/]+\//, ''), f]));
  const pathB = new Map(fb.map((f) => [f.replace(/^[^/]+\//, ''), f]));
  let changes = 0;
  const files = [];
  for (const n of names) {
    const a = pathA.get(n) && ra.files.get(pathA.get(n));
    const b = pathB.get(n) && rb.files.get(pathB.get(n));
    if (!a || !b) { changes++; files.push({ file: n, kind: 'file', status: a ? 'onlySource' : 'onlyTarget' }); continue; }
    if (clean(a) === clean(b)) continue;
    if (isXmlFile(n)) {
      const { rows } = diffMaps(xmlEntries(a, child), xmlEntries(b, child));
      if (!rows.length) continue;
      changes += rows.length;
      files.push({ file: n, kind: 'xml', changes: rows.length, sample: rows.slice(0, 40).map((r) => ({ key: r.key, status: r.status, a: r.a, b: r.b })) });
    } else {
      const d = lineDiff(clean(a), clean(b));
      if (!d.added && !d.removed) continue;
      changes += d.added + d.removed;
      files.push({ file: n, kind: 'text', added: d.added, removed: d.removed, hunk: d.hunk, approx: d.approx });
    }
  }
  return changes ? { content: 'different', changes, files } : { content: 'same' };
}

async function retrieveAll(c, byType) {
  const types = Object.entries(byType).map(([name, members]) => ({ name, members }));
  const files = new Map();
  const index = new Map();
  const messages = [];
  // Chunk so one retrieve stays well under the 10,000-file / 39 MB limits.
  const chunks = [];
  let cur = [];
  let size = 0;
  for (const t of types) {
    for (let i = 0; i < t.members.length; i += 400) {
      const part = { name: t.name, members: t.members.slice(i, i + 400) };
      if (size + part.members.length > 800 && cur.length) { chunks.push(cur); cur = []; size = 0; }
      cur.push(part); size += part.members.length;
    }
  }
  if (cur.length) chunks.push(cur);
  for (const ch of chunks) {
    const r = await sf.retrieve(c, ch);
    for (const [k, v] of r.files) files.set(k, v);
    for (const p of r.props) if (p.type && p.fullName && p.fileName) index.set(`${p.type}:${lc(p.fullName)}`, filesOf(r.files, p));
    messages.push(...r.messages);
  }
  return { files, index, messages };
}

async function compareContent(cs, ct, rows) {
  const both = rows.filter((r) => r.status === 'both' && !NO_RETRIEVE.has(r.type));
  const picked = both.slice(0, MAX_CONTENT);
  const byType = {};
  for (const r of picked) (byType[r.type] ||= []).push(r.fullName);
  const [ra, rb] = await Promise.all([retrieveAll(cs, byType), retrieveAll(ct, byType)]);
  for (const r of picked) Object.assign(r, compareComponent(r.type, r.fullName, ra, rb));
  return { compared: picked.length, skipped: both.length - picked.length, messages: [...new Set([...ra.messages, ...rb.messages])].slice(0, 30) };
}

async function compareOrgs({ source, target, types, includeManaged = false, manifest, content = true, fileName }) {
  const explicit = new Map();
  for (const t of manifest || []) if (t.members && !t.members.includes('*')) explicit.set(t.name, new Set(t.members.map(lc)));
  const typeList = [...new Set([...(types && types.length ? types : manifest && manifest.length ? manifest.map((t) => t.name) : COMMON_TYPES)])].filter(Boolean);
  const [cs, ct] = await Promise.all([sf.getConn(source), sf.getConn(target)]);
  const started = Date.now();
  const before = (cs.calls || 0) + (cs === ct ? 0 : ct.calls || 0);
  const [inv1, inv2] = await Promise.all([inventory(cs, typeList, includeManaged), inventory(ct, typeList, includeManaged)]);
  const rows = [];
  const byType = [];
  for (const type of typeList) {
    const only = explicit.get(type);
    const keep = (e) => !only || only.has(lc(e.fullName));
    const a = new Map(inv1[type].entries.filter(keep).map((e) => [lc(e.fullName), e]));
    const b = new Map(inv2[type].entries.filter(keep).map((e) => [lc(e.fullName), e]));
    const t = { type, onlySource: 0, onlyTarget: 0, both: 0, missingBoth: 0, different: 0, same: 0, error: inv1[type].error || inv2[type].error || null };
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const ea = a.get(key);
      const eb = b.get(key);
      const status = ea && eb ? 'both' : ea ? 'onlySource' : 'onlyTarget';
      t[status]++;
      const newer = ea && eb && ea.lastModifiedDate && eb.lastModifiedDate
        ? (ea.lastModifiedDate > eb.lastModifiedDate ? 'source' : ea.lastModifiedDate < eb.lastModifiedDate ? 'target' : 'same') : null;
      rows.push({ type, fullName: (ea || eb).fullName, status, newer, source: slim(ea), target: slim(eb) });
    }
    if (only) {
      const original = (manifest.find((m) => m.name === type) || { members: [] }).members;
      for (const m of original) if (!a.has(lc(m)) && !b.has(lc(m))) { t.missingBoth++; rows.push({ type, fullName: m, status: 'missingBoth' }); }
    }
    byType.push(t);
  }
  let contentInfo = null;
  if (content) {
    try {
      contentInfo = await compareContent(cs, ct, rows);
    } catch (e) {
      contentInfo = { error: e.message };
      store.logError({ source: 'compare', message: `Content comparison failed: ${e.message}`, org: `${cs.username} vs ${ct.username}` });
    }
    for (const t of byType) {
      t.different = rows.filter((r) => r.type === t.type && r.content === 'different').length;
      t.same = rows.filter((r) => r.type === t.type && r.content === 'same').length;
    }
  }
  rows.sort((x, y) => x.type.localeCompare(y.type) || x.fullName.localeCompare(y.fullName));
  for (const t of byType.filter((x) => x.error)) store.logError({ source: 'compare', level: 'warn', message: `${t.type}: ${t.error}`, org: `${cs.username} vs ${ct.username}` });
  const count = (f) => rows.filter(f).length;
  const summary = {
    total: rows.length,
    onlySource: count((r) => r.status === 'onlySource'),
    onlyTarget: count((r) => r.status === 'onlyTarget'),
    both: count((r) => r.status === 'both'),
    missingBoth: count((r) => r.status === 'missingBoth'),
    errors: byType.filter((t) => t.error).length,
  };
  if (content && !contentInfo.error) {
    summary.same = count((r) => r.content === 'same');
    summary.different = count((r) => r.content === 'different');
    summary.mismatches = rows.reduce((n, r) => n + (r.changes || 0), 0);
  }
  summary.matchScore = summary.total ? Math.round(((summary.same ?? summary.both) / summary.total) * 100) : 0;
  summary.score = summary.matchScore;
  const apiCalls = (cs.calls || 0) + (cs === ct ? 0 : ct.calls || 0) - before;
  return store.saveRun({
    kind: 'compare-orgs', title: `${cs.alias || cs.username} vs ${ct.alias || ct.username}`, org: sf.orgInfo(cs), target: sf.orgInfo(ct), includeManaged, fileName,
    content: content ? contentInfo : null, durationMs: Date.now() - started, apiCalls, summary, byType, rows,
    errors: [...byType.filter((t) => t.error).map((t) => ({ item: t.type, message: t.error })), ...(contentInfo && contentInfo.error ? [{ item: 'Content comparison', message: contentInfo.error }] : [])],
  });
}

async function comparePackage({ org, packageXml, fileName }) {
  const pkg = parseXml(packageXml);
  if (pkg.kind !== 'package') throw new Error('The uploaded file is not a package.xml (root element must be <Package>)');
  const c = await sf.getConn(org);
  const started = Date.now();
  const before = c.calls || 0;
  const rows = [];
  const byType = [];
  await pool(pkg.types, 4, async (t) => {
    const stat = { type: t.name, present: 0, missing: 0, wildcard: t.members.includes('*'), error: null };
    try {
      const folders = FOLDER_TYPES[t.name] ? [...new Set(t.members.filter((m) => m.includes('/')).map((m) => m.split('/')[0]))] : null;
      const entries = await listType(c, t.name, stat.wildcard ? null : folders);
      const found = new Map(entries.map((e) => [lc(e.fullName), e]));
      if (FOLDER_TYPES[t.name]) {
        const folderEntries = await sf.listMetadata(c, [{ type: FOLDER_TYPES[t.name] }]);
        for (const f of folderEntries) if (f.fullName) found.set(lc(f.fullName), f);
      }
      if (stat.wildcard) {
        stat.present = entries.length;
        rows.push({ type: t.name, member: '*', status: 'present', note: `${entries.length} component(s) of this type in org` });
      }
      for (const m of t.members.filter((x) => x !== '*')) {
        const e = found.get(lc(m));
        stat[e ? 'present' : 'missing']++;
        rows.push({ type: t.name, member: m, status: e ? 'present' : 'missing', ...slim(e) });
      }
    } catch (e) {
      stat.error = e.message;
      for (const m of t.members) rows.push({ type: t.name, member: m, status: 'error', note: e.message });
    }
    byType.push(stat);
  });
  rows.sort((x, y) => x.type.localeCompare(y.type) || x.member.localeCompare(y.member));
  byType.sort((x, y) => x.type.localeCompare(y.type));
  const explicit = rows.filter((r) => r.member !== '*');
  const present = explicit.filter((r) => r.status === 'present').length;
  const summary = {
    total: explicit.length, present, missing: explicit.filter((r) => r.status === 'missing').length,
    errors: explicit.filter((r) => r.status === 'error').length,
    score: explicit.length ? Math.round((present / explicit.length) * 100) : 0,
  };
  return store.saveRun({ kind: 'compare-package', title: `${fileName || 'package.xml'} vs ${c.alias || c.username}`, org: sf.orgInfo(c), fileName, version: pkg.version, durationMs: Date.now() - started, apiCalls: (c.calls || 0) - before, summary, byType, rows });
}

function diffMaps(a, b) {
  const rows = [];
  let same = 0;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(key in b)) rows.push({ key, status: 'onlyA', a: a[key] });
    else if (!(key in a)) rows.push({ key, status: 'onlyB', b: b[key] });
    else if (a[key] !== b[key]) rows.push({ key, status: 'changed', a: a[key], b: b[key] });
    else same++;
  }
  rows.sort((x, y) => x.key.localeCompare(y.key));
  return { rows, same };
}

function toMap(parsed) {
  if (parsed.kind === 'package') {
    const m = {};
    for (const t of parsed.types) for (const mem of t.members) m[`${t.name}: ${mem}`] = 'included';
    return m;
  }
  if (parsed.kind === 'metadata') return parsed.entries;
  const m = {};
  (parsed.blocks || []).forEach((b) => {
    const text = b.type === 'table' ? b.rows.map((r) => r.join(' | ')).join(' / ') : b.text;
    m[text.slice(0, 160)] = text;
  });
  return m;
}

// ---------- zip vs zip ----------
const BINARY_EXT = /\.(png|jpe?g|gif|ico|woff2?|ttf|eot|pdf|zip|jar|bin|resource)$/i;
const looksBinary = (buf) => buf.subarray(0, 8000).includes(0);
const MAX_ZIP_ROWS = 5000;

/** Reads an uploaded zip into Map(path => entry). Drops one shared top folder and an sfdx "main/default" prefix so layouts line up. */
function zipEntries(item) {
  const { readZip } = require('../lib/zip');
  const z = readZip(Buffer.from(item.content, 'base64'));
  const names = z.names().filter((n) => !n.endsWith('/') && !n.startsWith('__MACOSX/') && !/(^|\/)\.DS_Store$/.test(n));
  if (!names.length) throw new Error(`${item.name} is empty`);
  if (names.length > 20000) throw new Error(`${item.name} has ${names.length} files. The limit is 20,000.`);
  let paths = names.map((n) => [n, n]);
  if (!names.some((n) => !n.includes('/')) && new Set(names.map((n) => n.split('/')[0])).size === 1) paths = names.map((n) => [n, n.slice(n.indexOf('/') + 1)]);
  if (paths.every(([, p]) => /(^|\/)main\/default\//.test(p) || p === 'package.xml')) paths = paths.map(([n, p]) => [n, p.replace(/^(?:[^/]+\/)*?main\/default\//, '')]);
  return { z, map: new Map(paths.map(([n, p]) => [p, n])) };
}

function diffFile(path, a, b) {
  if (BINARY_EXT.test(path) || looksBinary(a) || looksBinary(b)) return { file: path, kind: 'binary', changes: 1, sizeA: a.length, sizeB: b.length };
  if (isXmlFile(path)) {
    try {
      const { rows } = diffMaps(xmlEntries(a), xmlEntries(b));
      if (rows.length) return { file: path, kind: 'xml', changes: rows.length, sample: rows.slice(0, 40).map((r) => ({ key: r.key, status: r.status, a: r.a, b: r.b })) };
      return null;
    } catch { /* not well-formed XML: fall back to a line diff */ }
  }
  const d = lineDiff(clean(a), clean(b));
  if (!d.added && !d.removed) return null;
  return { file: path, kind: 'text', changes: d.added + d.removed, added: d.added, removed: d.removed, hunk: d.hunk, approx: d.approx };
}

function compareZips({ a, b }) {
  const started = Date.now();
  const A = zipEntries(a);
  const B = zipEntries(b);
  const rows = [];
  let same = 0;
  let onlyA = 0;
  let onlyB = 0;
  let changed = 0;
  let mismatches = 0;
  for (const p of [...new Set([...A.map.keys(), ...B.map.keys()])].sort()) {
    const na = A.map.get(p);
    const nb = B.map.get(p);
    if (!nb) { onlyA++; rows.push({ key: p, status: 'onlyA', detail: `Only in ${a.name}` }); continue; }
    if (!na) { onlyB++; rows.push({ key: p, status: 'onlyB', detail: `Only in ${b.name}` }); continue; }
    const fa = A.z.read(na);
    const fb = B.z.read(nb);
    if (fa.equals(fb)) { same++; continue; }
    const diff = diffFile(p, fa, fb);
    if (!diff) { same++; continue; }
    changed++;
    mismatches += diff.changes;
    rows.push({ key: p, status: 'changed', changes: diff.changes, detail: diff.kind === 'text' ? `+${diff.added} / -${diff.removed} lines` : diff.kind === 'xml' ? `${diff.changes} setting(s) differ` : 'Binary file differs', diff });
  }
  const summary = { total: same + rows.length, same, changed, onlyA, onlyB, mismatches };
  return store.saveRun({
    kind: 'compare-files', mode: 'zip', title: `${a.name} vs ${b.name}`, truncated: rows.length > MAX_ZIP_ROWS,
    files: { a: { name: a.name, kind: 'zip', entries: A.map.size }, b: { name: b.name, kind: 'zip', entries: B.map.size } },
    apiCalls: 0, durationMs: Date.now() - started, summary, rows: rows.slice(0, MAX_ZIP_ROWS),
  });
}

// ---------- retrieve zip (what Workbench gives you) ----------
const MAX_RETRIEVE = 5000;
const xe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const safeDir = (s) => String(s || 'org').replace(/[^\w.@-]+/g, '_');

async function retrieveSide(username, byType, notes, label) {
  const c = await sf.getConn(username);
  const { files, messages } = await retrieveAll(c, byType);
  const out = [];
  for (const [k, v] of files) if (k !== 'package.xml') out.push({ name: k, data: v });
  const types = Object.entries(byType).sort(([x], [y]) => x.localeCompare(y));
  const pkgXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n${types.map(([n, m]) => `    <types>\n${[...m].sort().map((x) => `        <members>${xe(x)}</members>\n`).join('')}        <name>${xe(n)}</name>\n    </types>\n`).join('')}    <version>${c.apiVersion}</version>\n</Package>\n`;
  out.push({ name: 'package.xml', data: pkgXml });
  for (const m of messages) notes.push(`${label}: ${m}`);
  return out;
}

/** Retrieves the components a comparison found, as a zip laid out like a Workbench / `sf project retrieve` result. */
async function retrieveZip(run, side = 'source') {
  const { writeZip } = require('../lib/zip');
  const notes = [];
  const pick = (rows, test, name) => {
    const byType = {};
    let n = 0;
    for (const r of rows) {
      if (!test(r)) continue;
      if (n >= MAX_RETRIEVE) { notes.push(`${name}: only the first ${MAX_RETRIEVE} components were retrieved.`); break; }
      (byType[r.type] ||= []).push(r.fullName ?? r.member);
      n++;
    }
    return { byType, n };
  };
  const jobs = [];
  if (run.kind === 'compare-package') {
    jobs.push({ org: run.org, prefix: 'unpackaged', ...pick(run.rows, (r) => r.status === 'present', 'Org') });
  } else if (run.kind === 'compare-orgs') {
    const s = pick(run.rows, (r) => r.status === 'onlySource' || r.status === 'both', 'Source');
    const t = pick(run.rows, (r) => r.status === 'onlyTarget' || r.status === 'both', 'Target');
    const label = (o) => safeDir(o.alias || o.username);
    const same = label(run.org) === label(run.target);
    if (side === 'source' || side === 'both') jobs.push({ org: run.org, prefix: side === 'both' ? `${label(run.org)}${same ? '-source' : ''}` : 'unpackaged', ...s });
    if (side === 'target' || side === 'both') jobs.push({ org: run.target, prefix: side === 'both' ? `${label(run.target)}${same ? '-target' : ''}` : 'unpackaged', ...t });
  } else throw Object.assign(new Error('Only org comparisons and post-deployment checks can be retrieved'), { status: 400 });
  const out = [];
  for (const j of jobs) {
    if (!j.n) { notes.push(`${j.org.alias || j.org.username}: no components to retrieve.`); continue; }
    for (const f of await retrieveSide(j.org.username, j.byType, notes, j.org.alias || j.org.username)) out.push({ name: `${j.prefix}/${f.name}`, data: f.data });
  }
  if (!out.length) throw Object.assign(new Error('Nothing to retrieve. No matching components were found.'), { status: 404 });
  if (notes.length) out.push({ name: 'RETRIEVE-NOTES.txt', data: `${notes.join('\n')}\n` });
  return { buffer: writeZip(out), files: out.length, notes };
}

function compareFiles({ a, b }) {
  const isZip = (f) => /\.zip$/i.test(f.name);
  if (isZip(a) || isZip(b)) {
    if (!(isZip(a) && isZip(b))) throw Object.assign(new Error('Upload two zip files, or two non-zip files. Mixing a zip with another file type is not supported.'), { status: 400 });
    return compareZips({ a, b });
  }
  const started = Date.now();
  const pa = parseFile(a.name, Buffer.from(a.content, 'base64'));
  const pb = parseFile(b.name, Buffer.from(b.content, 'base64'));
  const { rows, same } = diffMaps(toMap(pa), toMap(pb));
  const summary = {
    total: rows.length + same, same, changed: rows.filter((r) => r.status === 'changed').length,
    onlyA: rows.filter((r) => r.status === 'onlyA').length, onlyB: rows.filter((r) => r.status === 'onlyB').length,
  };
  return store.saveRun({ kind: 'compare-files', title: `${a.name} vs ${b.name}`, files: { a: { name: a.name, kind: pa.kind, root: pa.rootName }, b: { name: b.name, kind: pb.kind, root: pb.rootName } }, apiCalls: 0, durationMs: Date.now() - started, summary, rows });
}

module.exports = { compareOrgs, comparePackage, compareFiles, compareZips, retrieveZip, lineDiff, COMMON_TYPES };
