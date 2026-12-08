'use strict';
const fs = require('fs');
const path = require('path');
const sf = require('../lib/sf');

const CLOUDS_DIR = path.join(__dirname, '..', '..', 'clouds');
/** Readiness documents uploaded by the current user. */
const customRoot = () => require('../lib/store').userPath('catalogs');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const BUILT_IN = 'built-in';

function registry() {
  return readJson(path.join(CLOUDS_DIR, 'registry.json'));
}

function validationLevel(item) {
  const kinds = (item.checks || []).map((c) => (c.type === 'manual' ? 'manual' : c.kind || 'auto'));
  if (!kinds.length || kinds.every((k) => k === 'manual')) return 'manual';
  if (kinds.every((k) => k === 'auto')) return 'automated';
  return 'partial';
}

const safeId = (s, what) => {
  if (!/^[a-z0-9-]+$/.test(s || '')) throw new Error(`Invalid ${what}`);
  return s;
};

function normalise(cat) {
  cat.items = cat.items.map((it) => ({
    dependsOn: [], inputs: [], steps: [], keywords: [], ...it,
    validation: validationLevel(it),
    fixable: !!it.fix,
  }));
  return cat;
}

function builtInPath(cloudId) {
  return path.join(CLOUDS_DIR, safeId(cloudId, 'cloud id'), 'catalog.json');
}
const customDir = (cloudId) => path.join(customRoot(), safeId(cloudId, 'cloud id'));

function activeCatalogId(cloudId) {
  const store = require('../lib/store');
  return (store.getSettings().activeCatalogs || {})[cloudId] || BUILT_IN;
}

/** Loads a cloud's readiness catalog: the active one, or a specific version by id. */
function loadCatalog(cloudId, catalogId) {
  const id = catalogId || activeCatalogId(cloudId);
  if (id !== BUILT_IN) {
    const file = path.join(customDir(cloudId), `${safeId(id, 'catalog id')}.json`);
    if (fs.existsSync(file)) return normalise({ ...readJson(file), catalogId: id, custom: true });
    if (catalogId) throw new Error('That readiness document version no longer exists');
  }
  const file = builtInPath(cloudId);
  if (!fs.existsSync(file)) throw new Error(`No readiness catalog available for "${cloudId}" yet`);
  return normalise({ ...readJson(file), catalogId: BUILT_IN, custom: false });
}

/** All readiness document versions for a cloud (built-in first). */
function listCatalogs(cloudId) {
  const active = activeCatalogId(cloudId);
  const out = [];
  const bi = builtInPath(cloudId);
  if (fs.existsSync(bi)) {
    const c = readJson(bi);
    out.push({ id: BUILT_IN, name: `${c.name} (built-in)`, source: c.source, version: c.version, items: c.items.length, sections: c.sections.length, custom: false });
  }
  const dir = customDir(cloudId);
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort().reverse()) {
      try {
        const c = readJson(path.join(dir, f));
        const automated = c.items.filter((i) => (i.checks || []).some((ch) => ch.type !== 'manual')).length;
        out.push({ id: f.replace(/\.json$/, ''), name: c.name, source: c.source, version: c.version, items: c.items.length, sections: c.sections.length, automated, createdAt: c.createdAt, sharepoint: c.sharepoint || null, custom: true });
      } catch { /* skip broken file */ }
    }
  }
  return out.map((c) => ({ ...c, active: c.id === active || (!out.some((x) => x.id === active) && c.id === BUILT_IN) }));
}

function saveCatalog(cloudId, catalog) {
  const dir = customDir(cloudId);
  fs.mkdirSync(dir, { recursive: true });
  const id = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...catalog, createdAt: new Date().toISOString() }, null, 2));
  return id;
}

function setActiveCatalog(cloudId, catalogId) {
  const store = require('../lib/store');
  if (catalogId !== BUILT_IN) loadCatalog(cloudId, catalogId);
  const s = store.getSettings();
  store.saveSettings({ activeCatalogs: { ...(s.activeCatalogs || {}), [safeId(cloudId, 'cloud id')]: catalogId } });
  return listCatalogs(cloudId);
}

function deleteCatalog(cloudId, catalogId) {
  if (catalogId === BUILT_IN) throw new Error('The built-in catalog cannot be deleted');
  fs.rmSync(path.join(customDir(cloudId), `${safeId(catalogId, 'catalog id')}.json`), { force: true });
  if (activeCatalogId(cloudId) === catalogId) setActiveCatalog(cloudId, BUILT_IN);
  return listCatalogs(cloudId);
}

const toArray = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean);

/** Resolve `$key` (array), `{{key}}` (SOQL-escaped string) and `{{key|list}}` (SOQL IN list) placeholders. */
function applyInputs(item, overrides = {}) {
  const values = {};
  for (const inp of item.inputs || []) values[inp.key] = overrides[inp.key] ?? inp.default;
  const sub = (v) => {
    if (typeof v === 'string') {
      if (/^\$\w+$/.test(v) && v.slice(1) in values) return toArray(values[v.slice(1)]);
      return v.replace(/\{\{(\w+)(\|list)?\}\}/g, (m, k, list) => {
        if (!(k in values)) return m;
        return list ? sf.soqlList(toArray(values[k])) : sf.soqlEscape(toArray(values[k]).join(', '));
      });
    }
    if (Array.isArray(v)) return v.map(sub);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sub(x)]));
    return v;
  };
  return { checks: sub(item.checks || []), fix: item.fix ? sub(item.fix) : null, values };
}

module.exports = { registry, loadCatalog, listCatalogs, saveCatalog, setActiveCatalog, deleteCatalog, applyInputs, toArray, BUILT_IN };
