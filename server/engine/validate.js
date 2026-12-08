'use strict';
const sf = require('../lib/sf');
const { runCheck } = require('./checks');
const { loadCatalog, applyInputs } = require('./catalog');
const store = require('../lib/store');

const SEVERITY = { error: 4, fail: 3, warn: 2, pass: 1, manual: 0 };

function itemStatus(checks) {
  const auto = checks.filter((c) => c.status !== 'manual');
  if (!auto.length) return 'manual';
  return auto.reduce((worst, c) => (SEVERITY[c.status] > SEVERITY[worst] ? c.status : worst), 'pass');
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

/** Expand a selection with its (transitive) dependencies, in dependency order. */
function expand(catalog, ids) {
  const byId = new Map(catalog.items.map((i) => [i.id, i]));
  const order = [];
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    byId.get(id).dependsOn.forEach(visit);
    order.push(id);
  };
  ids.forEach(visit);
  const requested = new Set(ids);
  return order.map((id) => ({ item: byId.get(id), autoAdded: !requested.has(id) }));
}

function readinessOf(r, byId) {
  if (r.status === 'manual') return 'manual';
  if (r.status === 'fail') return 'notReady';
  if (r.status === 'warn' || r.status === 'error') return 'review';
  const blockers = [];
  const walk = (id, seen = new Set()) => {
    for (const d of byId.get(id)?.dependsOn || []) {
      if (seen.has(d)) continue;
      seen.add(d);
      const dr = byId.get(d);
      if (dr && (dr.status === 'fail')) blockers.push(dr.title);
      walk(d, seen);
    }
  };
  walk(r.id);
  r.blockedBy = blockers;
  return blockers.length ? 'blocked' : 'ready';
}

function summarize(results) {
  const counts = { total: results.length, ready: 0, notReady: 0, blocked: 0, review: 0, manual: 0 };
  for (const r of results) counts[r.readiness]++;
  const evaluable = counts.total - counts.manual;
  const sections = {};
  for (const r of results) {
    const s = (sections[r.section] ||= { section: r.section, total: 0, ready: 0 });
    s.total++;
    if (r.readiness === 'ready') s.ready++;
  }
  return { ...counts, evaluable, score: evaluable ? Math.round((counts.ready / evaluable) * 100) : 0, sections: Object.values(sections) };
}

async function validate({ org, cloud, items, inputs = {}, catalogId }) {
  const catalog = loadCatalog(cloud, catalogId);
  const c = await sf.getConn(org);
  c.cache = new Map();
  const plan = expand(catalog, items);
  const started = Date.now();
  const callsBefore = c.calls || 0;

  const results = await pool(plan, 4, async ({ item, autoAdded }) => {
    const { checks, values } = applyInputs(item, inputs[item.id]);
    const checkResults = [];
    for (const ch of checks) checkResults.push(await runCheck(c, ch));
    return {
      id: item.id, title: item.title, section: item.section, validation: item.validation, optional: !!item.optional,
      autoAdded, inputs: values, dependsOn: item.dependsOn, fixable: item.fixable, setupPath: item.setupPath,
      status: itemStatus(checkResults), checks: checkResults,
    };
  });

  const byId = new Map(results.map((r) => [r.id, r]));
  for (const r of results) r.readiness = readinessOf(r, byId);

  // Checks that could not run (API error, missing object, permission) are surfaced separately.
  const errors = results.flatMap((r) => r.checks.filter((ch) => ch.status === 'error').map((ch) => ({ itemId: r.id, item: r.title, check: ch.label, message: ch.detail || 'Check failed to run' })));
  const cloudName = require('./catalog').registry().clouds.find((x) => x.id === cloud)?.name || catalog.name;
  const run = store.saveRun({
    kind: 'readiness', cloud, cloudName, catalogId: catalog.catalogId, catalogName: catalog.custom ? catalog.name : `${catalog.name} (built-in)`, catalogSource: catalog.source,
    org: sf.orgInfo(c), requested: items, inputs,
    durationMs: Date.now() - started, apiCalls: (c.calls || 0) - callsBefore, summary: { ...summarize(results), errors: errors.length }, errors, results,
  });
  for (const e of errors.slice(0, 20)) store.logError({ source: 'readiness', message: `${e.item}: ${e.message}`, detail: e.check, org: c.username, runId: run.id, level: 'warn' });
  return run;
}

module.exports = { validate, expand };
