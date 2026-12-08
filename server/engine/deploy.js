'use strict';
// "Deploy" a readiness run: apply the automated fixes for items that are not ready, then re-validate them.
// Blocked while the run has open issues (items that cannot be fixed automatically, blocked items, checks
// that errored) unless the user explicitly asks for a partial deployment of what can be applied.
const store = require('../lib/store');
const sf = require('../lib/sf');
const { applyFix } = require('./fix');
const { validate } = require('./validate');

function planFor(run) {
  if (!Array.isArray(run.results)) throw Object.assign(new Error('Only readiness validation runs can be deployed'), { status: 400 });
  const deployable = [];
  const issues = [];
  for (const r of run.results) {
    if (r.readiness === 'ready' || r.readiness === 'manual') continue;
    const errored = r.checks.some((c) => c.status === 'error');
    if (r.readiness === 'notReady' && r.fixable && !errored) deployable.push(r);
    else issues.push({ id: r.id, title: r.title, readiness: r.readiness, reason: errored ? 'A check could not run, so the current state is unknown'
      : r.readiness === 'blocked' ? `Blocked by ${(r.blockedBy || []).join(', ')}`
        : r.readiness === 'review' ? 'Needs review: the result is not conclusive'
          : 'No automated fix: needs manual setup' });
  }
  return { deployable, issues };
}

async function deploy({ runId, partial = false }) {
  const run = store.getRun(runId);
  if (run.kind !== 'readiness') throw new Error('Only readiness checks can be deployed');
  const { deployable, issues } = planFor(run);
  if (!deployable.length) throw Object.assign(new Error('Nothing to deploy: no failing item has an automated fix.'), { status: 409 });
  if (issues.length && !partial) {
    throw Object.assign(new Error(`Deployment blocked: ${issues.length} issue(s) need attention. Fix them, or tick "Partial deploy" to apply only the ${deployable.length} validated item(s).`), { status: 409 });
  }
  const started = Date.now();
  const c = await sf.getConn(run.org.username);
  const before = c.calls || 0;
  const items = [];
  for (const r of deployable) {
    try {
      const res = await applyFix({ org: run.org.username, cloud: run.cloud, catalogId: run.catalogId, itemId: r.id, inputs: r.inputs });
      items.push({ id: r.id, title: r.title, section: r.section, ok: res.ok, messages: res.messages });
    } catch (e) {
      items.push({ id: r.id, title: r.title, section: r.section, ok: false, messages: [{ ok: false, text: e.message }] });
      store.logError({ source: 'deploy', message: `${r.title}: ${e.message}`, org: run.org.username, runId });
    }
  }
  let verify = null;
  try {
    verify = await validate({ org: run.org.username, cloud: run.cloud, catalogId: run.catalogId, items: deployable.map((r) => r.id), inputs: run.inputs || {} });
    for (const it of items) it.after = verify.results.find((x) => x.id === it.id)?.readiness || null;
  } catch (e) {
    store.logError({ source: 'deploy', message: `Re-validation after deploy failed: ${e.message}`, org: run.org.username, runId });
  }
  const deployed = items.filter((i) => i.ok).length;
  const out = store.saveRun({
    kind: 'deploy', title: `Deploy ${run.cloudName} readiness to ${run.org.alias || run.org.username}`, cloud: run.cloud, cloudName: run.cloudName,
    catalogName: run.catalogName, org: run.org, sourceRunId: run.id, verifyRunId: verify && verify.id, partial: !!partial && issues.length > 0,
    durationMs: Date.now() - started, apiCalls: (c.calls || 0) - before,
    summary: { total: items.length, deployed, failed: items.length - deployed, skipped: issues.length, nowReady: items.filter((i) => i.after === 'ready').length, score: Math.round((deployed / items.length) * 100) },
    items, skipped: issues,
  });
  store.updateRun(run.id, { deployments: [...(run.deployments || []), out.id] });
  return out;
}

module.exports = { deploy, planFor };
