'use strict';
// Builds a readiness catalog from an uploaded prerequisites document (Word, Excel, CSV or catalog JSON).
// Each prerequisite found is matched against the built-in catalog so automated checks and fixes are reused;
// anything that cannot be matched becomes a manual item the user ticks off.
const path = require('path');
const { parseFile } = require('../lib/parsers');

const norm = (s) => String(s || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const slug = (s) => norm(s).replace(/ /g, '-').slice(0, 48) || 'item';
const STOP = new Set('the a an and or of to for in on with is are be by from as at this that your all any set up setup enable enabled'.split(' '));
const tokens = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));

const COLS = {
  title: /prereq|requirement|item|title|setting|feature|task|name|configuration|check/i,
  section: /section|area|category|module|group|component|phase/i,
  summary: /desc|detail|summary|note|comment|purpose|why/i,
  setupPath: /path|navigation|location|where|menu/i,
  steps: /step|how|instruction|procedure|action/i,
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur.trim()); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); if (row.some(Boolean)) rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  row.push(cur.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function fromTable(rows, fallbackSection) {
  if (rows.length < 2) return [];
  const headerIdx = rows.slice(0, 5).findIndex((r) => r.some((c) => COLS.title.test(c)) && r.filter(Boolean).length >= 2);
  const header = headerIdx >= 0 ? rows[headerIdx] : null;
  const col = {};
  if (header) {
    for (const [key, re] of Object.entries(COLS)) {
      const i = header.findIndex((h, idx) => re.test(h) && !Object.values(col).includes(idx));
      if (i >= 0) col[key] = i;
    }
  } else {
    col.title = 0;
    col.summary = rows[0].length > 1 ? 1 : undefined;
  }
  const out = [];
  let section = fallbackSection;
  for (const r of rows.slice(headerIdx + 1)) {
    const title = (r[col.title] || '').trim();
    if (col.section != null && r[col.section]) section = r[col.section].trim();
    if (!title || title.length < 3) continue;
    const steps = col.steps != null && r[col.steps] ? r[col.steps].split(/\s*(?:\r?\n|;|\d+[.)]\s+)\s*/).filter((x) => x.length > 2) : [];
    out.push({ title: title.slice(0, 160), section: section || 'General', summary: (col.summary != null && r[col.summary]) || '', setupPath: (col.setupPath != null && r[col.setupPath]) || '', steps });
  }
  return out;
}

function fromBlocks(blocks) {
  const out = [];
  let section = 'General';
  let current = null;
  const topLevel = Math.min(9, ...blocks.filter((b) => b.type === 'heading').map((b) => b.level));
  for (const b of blocks) {
    if (b.type === 'heading') {
      if (b.level <= topLevel) { section = b.text.slice(0, 80); current = null; continue; }
      current = { title: b.text.slice(0, 160), section, summary: '', setupPath: '', steps: [] };
      out.push(current);
    } else if (b.type === 'table') {
      out.push(...fromTable(b.rows, section));
      current = null;
    } else if (b.type === 'paragraph') {
      const setup = /^(setup|path|navigate|go to)\s*[:>-]/i.test(b.text);
      if (current) {
        if (setup) current.setupPath = b.text.replace(/^[^:>-]+[:>-]\s*/, '');
        else if (b.list) current.steps.push(b.text);
        else if (!current.summary) current.summary = b.text.slice(0, 400);
        else current.steps.push(b.text);
      } else if (b.list && b.text.length < 200) {
        out.push({ title: b.text.slice(0, 160), section, summary: '', setupPath: '', steps: [] });
      }
    }
  }
  return out;
}

function extract(doc) {
  if (doc.format === 'xlsx') return doc.sheets.flatMap((s) => fromTable(s.rows, s.name));
  return fromBlocks(doc.blocks || []);
}

function bestMatch(entry, base) {
  const text = norm(`${entry.title} ${entry.summary}`);
  const tk = tokens(entry.title);
  let best = null;
  for (const item of base.items) {
    let score = 0;
    for (const p of [item.title, ...(item.keywords || [])].map(norm).filter((x) => x.length > 3)) if (text.includes(p)) score += p.split(' ').length + 1;
    const it = tokens(item.title);
    const inter = [...tk].filter((w) => it.has(w)).length;
    const jacc = inter / Math.max(1, new Set([...tk, ...it]).size);
    if (jacc >= 0.5) score += Math.round(jacc * 6);
    if (score >= 3 && (!best || score > best.score)) best = { item, score };
  }
  return best && best.item;
}

/** Returns { catalog, stats } built from an uploaded file. `base` is the built-in catalog (may be null). */
function buildCatalog({ cloudId, name, content, base }) {
  const buf = Buffer.from(content, 'base64');
  const ext = path.extname(name).toLowerCase();
  let entries;
  let custom = null;
  if (ext === '.json') {
    custom = JSON.parse(buf.toString('utf8'));
    if (!Array.isArray(custom.items)) throw new Error('JSON catalog must have an "items" array (see clouds/lsc/catalog.json)');
  } else if (ext === '.csv') {
    entries = fromTable(parseCsv(buf.toString('utf8')), 'General');
  } else {
    entries = extract(parseFile(name, buf));
  }
  if (custom) {
    const items = custom.items.filter((i) => i && i.title).map((i, n) => ({ ...i, id: slug(i.id || i.title) + (custom.items.findIndex((x) => slug(x.id || x.title) === slug(i.id || i.title)) < n ? `-${n}` : ''), section: i.section || 'General', checks: i.checks || [{ label: 'Confirm in Setup', type: 'manual' }] }));
    const sections = [...new Set(items.map((i) => i.section))].map((s) => ({ id: slug(s), name: s }));
    return { catalog: { id: cloudId, name: custom.name || path.basename(name, ext), source: name, version: custom.version || '1.0.0', sections, items }, stats: { found: items.length, matched: items.filter((i) => i.checks.some((c) => c.type !== 'manual')).length } };
  }
  if (!entries.length) throw new Error('No prerequisites found. Use a table with a "Prerequisite" column (and optionally Section, Description, Setup path, Steps), or headings with steps under them.');

  const used = new Set();
  const items = [];
  let matched = 0;
  for (const e of entries.slice(0, 400)) {
    const m = base ? bestMatch(e, base) : null;
    let id = m && !used.has(m.id) ? m.id : slug(e.title);
    for (let n = 2; used.has(id); n++) id = `${slug(e.title)}-${n}`;
    used.add(id);
    if (m) {
      matched += 1;
      items.push({
        id, section: e.section, title: e.title, summary: e.summary || m.summary, setupPath: e.setupPath || m.setupPath,
        steps: e.steps.length ? e.steps : m.steps, keywords: m.keywords, checks: m.checks, fix: m.fix, inputs: m.inputs, reference: m.reference,
        dependsOn: m.dependsOn || [], optional: m.optional, matchedFrom: m.id,
      });
    } else {
      items.push({ id, section: e.section, title: e.title, summary: e.summary, setupPath: e.setupPath || 'See the readiness document', steps: e.steps, keywords: [], checks: [{ label: 'Confirm this is in place', type: 'manual' }], dependsOn: [] });
    }
  }
  const ids = new Set(items.map((i) => i.id));
  for (const i of items) i.dependsOn = (i.dependsOn || []).filter((d) => ids.has(d));
  const sections = [...new Set(items.map((i) => i.section))].map((s) => ({ id: slug(s), name: s }));
  return {
    catalog: { id: cloudId, name: path.basename(name, ext).replace(/[_-]+/g, ' '), source: name, version: new Date().toISOString().slice(0, 10), sections, items },
    stats: { found: items.length, matched },
  };
}

const TEMPLATE = 'Section,Prerequisite,Description,Setup path,Steps\r\nUsers & permissions,Admin user permission sets,Assign the admin permission sets to the admin user,Setup > Users > Permission Set Assignments,Open the admin user; Edit assignments; Save\r\nOrg-wide features,Enable person accounts,Person accounts must be enabled before data load,Setup > Account Settings,Contact Salesforce support if the option is missing\r\n';

module.exports = { buildCatalog, TEMPLATE };
