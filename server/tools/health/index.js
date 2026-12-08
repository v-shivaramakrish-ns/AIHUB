'use strict';
// Org health scan: read-only architect checks across code quality, automation, security, users, limits and operations.
const SEV_WEIGHT = { high: 3, medium: 2, low: 1 };
const ID_IN_STRING = /'((?:001|003|005|006|00Q|00G|00D|00e|012|01I|500|701|00T|00U|a0[0-9A-Za-z])[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?)'/g;

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const list = (arr, n = 8) => arr.slice(0, n).join(', ') + (arr.length > n ? ` and ${arr.length - n} more` : '');

function checks(sf) {
  return [
    {
      id: 'coverage', category: 'Code quality', title: 'Org-wide Apex test coverage', severity: 'high',
      async run(c) {
        const [r] = await sf.query(c, 'SELECT PercentCovered FROM ApexOrgWideCoverage', { tooling: true });
        const v = r ? r.PercentCovered : null;
        if (v == null) return { status: 'info', value: 'No data', detail: 'Run all tests to compute coverage.' };
        return { status: v < 75 ? 'fail' : v < 85 ? 'warn' : 'ok', value: `${v}%`, detail: v === 0 ? '0% usually means tests have never been run in this org (or there are no tests). Production deploys need 75%.' : 'Production deploys need 75%; 85%+ leaves headroom.', fix: 'Run all tests (Setup > Apex Test Execution), then add meaningful tests for low-coverage classes.' };
      },
    },
    {
      id: 'class-coverage', category: 'Code quality', title: 'Classes and triggers below 75% coverage', severity: 'medium',
      async run(c) {
        const recs = await sf.query(c, 'SELECT ApexClassOrTrigger.Name, NumLinesCovered, NumLinesUncovered FROM ApexCodeCoverageAggregate', { tooling: true, max: 5000 });
        const low = recs.filter((r) => r.NumLinesCovered + r.NumLinesUncovered > 0 && pct(r.NumLinesCovered, r.NumLinesCovered + r.NumLinesUncovered) < 75)
          .sort((a, b) => a.NumLinesCovered / (a.NumLinesCovered + a.NumLinesUncovered) - b.NumLinesCovered / (b.NumLinesCovered + b.NumLinesUncovered));
        if (!recs.length) return { status: 'info', value: 'No data', detail: 'No coverage records. Run all tests first.' };
        return { status: low.length ? 'warn' : 'ok', value: `${low.length} of ${recs.length}`, detail: low.length ? `Lowest: ${list(low.map((r) => `${r.ApexClassOrTrigger ? r.ApexClassOrTrigger.Name : '?'} (${pct(r.NumLinesCovered, r.NumLinesCovered + r.NumLinesUncovered)}%)`), 6)}` : 'Every class with coverage data is at 75% or more.', fix: 'Prioritise the lowest classes that change most often.' };
      },
    },
    {
      id: 'apex-code', category: 'Code quality', title: 'Apex code: API versions, hard-coded IDs, sharing', severity: 'medium', multi: true,
      async run(c) {
        const recs = await sf.query(c, 'SELECT Name, ApiVersion, Body, LengthWithoutComments FROM ApexClass WHERE NamespacePrefix = null', { max: 4000 });
        const current = Number(c.apiVersion);
        const old = recs.filter((r) => Number(r.ApiVersion) < current - 12);
        const ids = [];
        const noSharing = [];
        let chars = 0;
        for (const r of recs) {
          chars += r.LengthWithoutComments > 0 ? r.LengthWithoutComments : 0;
          const body = r.Body && r.Body !== '(hidden)' ? r.Body : '';
          if (!body || /@istest/i.test(body)) continue;
          if (body.match(ID_IN_STRING)) ids.push(r.Name);
          if (/\bwithout\s+sharing\b/i.test(body)) noSharing.push(r.Name);
        }
        const limitPct = pct(chars, 6000000);
        return [
          { id: 'api-version', title: 'Apex classes on old API versions', severity: 'low', status: old.length ? 'warn' : 'ok', value: `${old.length} of ${recs.length}`, detail: old.length ? `Older than API ${current - 12}: ${list(old.map((r) => `${r.Name} (v${r.ApiVersion})`))}` : `All classes are within 4 years of API ${current}.`, fix: 'Upgrade API versions during regular refactoring and retest.' },
          { id: 'hardcoded-ids', title: 'Hard-coded record IDs in Apex', severity: 'high', status: ids.length ? 'fail' : 'ok', value: String(ids.length), detail: ids.length ? `Found in: ${list(ids)}` : 'No hard-coded record IDs found in non-test classes.', fix: 'Use Custom Metadata, Custom Labels or queries by DeveloperName. IDs differ between orgs.' },
          { id: 'without-sharing', title: 'Classes declared "without sharing"', severity: 'medium', status: noSharing.length > 5 ? 'warn' : noSharing.length ? 'info' : 'ok', value: String(noSharing.length), detail: noSharing.length ? `Review: ${list(noSharing)}` : 'No classes bypass sharing explicitly.', fix: 'Default to "with sharing" or "inherited sharing"; document every exception.' },
          { id: 'code-limit', title: 'Apex code size vs 6 MB org limit', severity: 'medium', status: limitPct > 90 ? 'fail' : limitPct > 75 ? 'warn' : 'ok', value: `${limitPct}%`, detail: `${(chars / 1e6).toFixed(2)} MB of 6 MB used (excluding comments and managed packages).`, fix: 'Remove dead code and move features to managed or unlocked packages.' },
        ];
      },
    },
    {
      id: 'triggers', category: 'Code quality', title: 'One trigger per object', severity: 'medium',
      async run(c) {
        const recs = await sf.query(c, "SELECT Name, TableEnumOrId FROM ApexTrigger WHERE NamespacePrefix = null AND Status = 'Active'", { max: 2000 });
        const by = {};
        for (const r of recs) (by[r.TableEnumOrId] = by[r.TableEnumOrId] || []).push(r.Name);
        const multi = Object.entries(by).filter(([, v]) => v.length > 1);
        return { status: multi.length ? 'warn' : 'ok', value: `${multi.length} object(s)`, detail: multi.length ? list(multi.map(([o, v]) => `${o}: ${v.length} triggers`)) : `${recs.length} active trigger(s), at most one per object.`, fix: 'Consolidate into one trigger per object with a handler framework so execution order is predictable.' };
      },
    },
    {
      id: 'workflow', category: 'Automation', title: 'Workflow Rules (retired, migrate to Flow)', severity: 'high',
      async run(c) {
        const n = await sf.count(c, 'SELECT COUNT() FROM WorkflowRule WHERE NamespacePrefix = null', { tooling: true });
        return { status: n ? 'fail' : 'ok', value: String(n), detail: n ? 'Workflow Rules reached end of support on 31 Dec 2025 and receive no fixes.' : 'No Workflow Rules found.', fix: 'Use the Migrate to Flow tool in Setup and consolidate per object into record-triggered flows.' };
      },
    },
    {
      id: 'process-builder', category: 'Automation', title: 'Active Process Builders (retired, migrate to Flow)', severity: 'high',
      async run(c) {
        const recs = await sf.query(c, "SELECT MasterLabel FROM Flow WHERE ProcessType = 'Workflow' AND Status = 'Active'", { tooling: true, max: 2000 });
        return { status: recs.length ? 'fail' : 'ok', value: String(recs.length), detail: recs.length ? `Active: ${list(recs.map((r) => r.MasterLabel))}` : 'No active Process Builders.', fix: 'Migrate to record-triggered flows (before-save for field updates).' };
      },
    },
    {
      id: 'flows', category: 'Automation', title: 'Active record-triggered flows per object', severity: 'low',
      async run(c) {
        const recs = await sf.query(c, "SELECT ApiName, TriggerObjectOrEventLabel FROM FlowDefinitionView WHERE IsActive = true AND ProcessType = 'AutoLaunchedFlow' AND TriggerType IN ('RecordBeforeSave','RecordAfterSave')", { max: 2000 });
        const by = {};
        for (const r of recs) by[r.TriggerObjectOrEventLabel] = (by[r.TriggerObjectOrEventLabel] || 0) + 1;
        const busy = Object.entries(by).filter(([, n]) => n > 5);
        return { status: busy.length ? 'warn' : 'ok', value: `${recs.length} flow(s)`, detail: busy.length ? `Many flows on: ${list(busy.map(([o, n]) => `${o} (${n})`))}` : 'Record-triggered automation is spread sensibly.', fix: 'Set trigger order on flows and consolidate where entry criteria overlap.' };
      },
    },
    {
      id: 'security-score', category: 'Security', title: 'Security Health Check score', severity: 'high',
      async run(c) {
        const [r] = await sf.query(c, 'SELECT Score FROM SecurityHealthCheck', { tooling: true });
        const v = r ? Number(r.Score) : null;
        if (v == null) return { status: 'info', value: 'n/a', detail: 'Health Check is not available for this user.' };
        return { status: v < 55 ? 'fail' : v < 80 ? 'warn' : 'ok', value: `${v}%`, detail: 'Compared to the Salesforce Baseline Standard.', fix: 'Open Setup > Health Check and fix high-risk settings first.' };
      },
    },
    {
      id: 'mad', category: 'Security', title: 'Users with Modify All Data', severity: 'high',
      async run(c) {
        const recs = await sf.query(c, 'SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.PermissionsModifyAllData = true AND Assignee.IsActive = true', { max: 5000 });
        const n = new Set(recs.map((r) => r.AssigneeId)).size;
        return { status: n > 15 ? 'fail' : n > 5 ? 'warn' : 'ok', value: String(n), detail: 'Includes users who get it from their profile or a permission set.', fix: 'Limit it to a small admin group and use delegated administration and narrower permission sets.' };
      },
    },
    {
      id: 'inactive-users', category: 'Users & licenses', title: 'Active users with no login in 90 days', severity: 'medium',
      async run(c) {
        const [n, total] = await Promise.all([
          sf.count(c, "SELECT COUNT() FROM User WHERE IsActive = true AND UserType = 'Standard' AND (LastLoginDate < LAST_N_DAYS:90 OR LastLoginDate = null)"),
          sf.count(c, "SELECT COUNT() FROM User WHERE IsActive = true AND UserType = 'Standard'"),
        ]);
        return { status: n > 0 ? 'warn' : 'ok', value: `${n} of ${total}`, detail: n ? 'These licenses may be reclaimable.' : 'All active users logged in within 90 days.', fix: 'Freeze or deactivate after confirming with managers, then reassign licenses.' };
      },
    },
    {
      id: 'admins', category: 'Users & licenses', title: 'Active System Administrators', severity: 'low',
      async run(c) {
        const n = await sf.count(c, "SELECT COUNT() FROM User WHERE IsActive = true AND Profile.Name = 'System Administrator'");
        return { status: n > 10 ? 'warn' : 'ok', value: String(n), detail: 'Users on the System Administrator profile.', fix: 'Keep the admin profile to a minimum and grant extra access with permission sets.' };
      },
    },
    {
      id: 'limits', category: 'Limits & storage', title: 'Storage and API usage', severity: 'medium', multi: true,
      async run(c) {
        const lim = await sf.limits(c);
        const one = (key, title, sev) => {
          const l = lim.find((x) => x.key === key);
          if (!l) return null;
          const p = pct(l.used, l.max);
          return { id: key, title, severity: sev, status: p > 95 ? 'fail' : p > 80 ? 'warn' : 'ok', value: `${p}%`, detail: `${l.used.toLocaleString()} of ${l.max.toLocaleString()}${key.endsWith('MB') ? ' MB' : ''} used.`, fix: key === 'DailyApiRequests' ? 'Find heavy integrations in Event Monitoring or API usage reports, and use Bulk API and composite requests.' : 'Archive or delete old records and files. Consider Big Objects or external storage.' };
        };
        return [one('DataStorageMB', 'Data storage', 'medium'), one('FileStorageMB', 'File storage', 'medium'), one('DailyApiRequests', 'Daily API requests', 'medium')].filter(Boolean);
      },
    },
    {
      id: 'async-failures', category: 'Operations', title: 'Failed async Apex jobs (last 7 days)', severity: 'medium',
      async run(c) {
        const recs = await sf.query(c, "SELECT ApexClass.Name, JobType FROM AsyncApexJob WHERE Status = 'Failed' AND CreatedDate = LAST_N_DAYS:7", { max: 2000 });
        const by = {};
        for (const r of recs) { const k = r.ApexClass ? r.ApexClass.Name : r.JobType; by[k] = (by[k] || 0) + 1; }
        return { status: recs.length > 50 ? 'fail' : recs.length ? 'warn' : 'ok', value: String(recs.length), detail: recs.length ? list(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`)) : 'No failed batch, queueable or future jobs.', fix: 'Add error logging and finalizers, and alert on failures.' };
      },
    },
    {
      id: 'scheduled-owners', category: 'Operations', title: 'Scheduled jobs owned by inactive users', severity: 'high',
      async run(c) {
        const jobs = await sf.query(c, "SELECT CronJobDetail.Name, OwnerId FROM CronTrigger WHERE State != 'DELETED'", { max: 2000 });
        const owners = [...new Set(jobs.map((j) => j.OwnerId))];
        if (!owners.length) return { status: 'ok', value: '0', detail: 'No scheduled jobs.' };
        const inactive = new Set((await sf.query(c, `SELECT Id FROM User WHERE IsActive = false AND Id IN (${sf.soqlList(owners.slice(0, 500))})`)).map((u) => u.Id));
        const bad = jobs.filter((j) => inactive.has(j.OwnerId));
        return { status: bad.length ? 'fail' : 'ok', value: `${bad.length} of ${jobs.length}`, detail: bad.length ? `At risk: ${list(bad.map((j) => j.CronJobDetail ? j.CronJobDetail.Name : '?'))}` : 'All scheduled jobs belong to active users.', fix: 'Reschedule under an integration or service user before owners leave.' };
      },
    },
  ];
}

async function scan({ sf, store }, body) {
  if (!body.org) throw Object.assign(new Error('Pick an org'), { status: 400 });
  const started = Date.now();
  const c = await sf.getConn(body.org);
  const before = c.calls || 0;
  const defs = checks(sf);
  const results = await Promise.all(defs.map(async (d) => {
    try {
      const r = await d.run(c);
      return [].concat(r).map((x) => ({ id: x.id || d.id, category: d.category, title: x.title || d.title, severity: x.severity || d.severity, ...x }));
    } catch (e) {
      return [{ id: d.id, category: d.category, title: d.title, severity: d.severity, status: 'error', value: '', detail: e.message.slice(0, 300) }];
    }
  }));
  const items = results.flat();
  const scored = items.filter((i) => ['ok', 'warn', 'fail'].includes(i.status));
  const weight = scored.reduce((n, i) => n + SEV_WEIGHT[i.severity], 0);
  const got = scored.reduce((n, i) => n + SEV_WEIGHT[i.severity] * (i.status === 'ok' ? 1 : i.status === 'warn' ? 0.5 : 0), 0);
  const count = (s) => items.filter((i) => i.status === s).length;
  const categories = [...new Set(items.map((i) => i.category))].map((name) => {
    const its = items.filter((i) => i.category === name);
    const sc = its.filter((i) => ['ok', 'warn', 'fail'].includes(i.status));
    const w = sc.reduce((n, i) => n + SEV_WEIGHT[i.severity], 0);
    return { name, total: its.length, fail: its.filter((i) => i.status === 'fail').length, warn: its.filter((i) => i.status === 'warn').length, score: w ? Math.round((sc.reduce((n, i) => n + SEV_WEIGHT[i.severity] * (i.status === 'ok' ? 1 : i.status === 'warn' ? 0.5 : 0), 0) / w) * 100) : null };
  });
  const org = sf.orgInfo(c);
  return store.saveRun({
    kind: 'health', title: `Org health: ${org.alias || org.username}`, org, apiVersion: c.apiVersion, durationMs: Date.now() - started, apiCalls: (c.calls || 0) - before,
    items, categories,
    summary: { score: weight ? Math.round((got / weight) * 100) : 0, total: items.length, ok: count('ok'), warn: count('warn'), fail: count('fail'), info: count('info'), error: count('error') },
  });
}

const FILL = { ok: 'DCF5E7', warn: 'FFF6D6', fail: 'FDE2E1', info: 'EEF2F7', error: 'F4F5F7' };
const LABEL = { ok: 'Healthy', warn: 'Review', fail: 'Action needed', info: 'Info', error: 'Not checked' };
function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'Org health report', subtitle: `${run.org.alias || ''} ${run.org.username} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Summary').kv([
    ['Health score', `${s.score}%`],
    ['Results', `${s.ok} healthy · ${s.warn} to review · ${s.fail} need action${s.error ? ` · ${s.error} not checked` : ''}`],
    ['Org', `${run.org.instanceUrl} (API ${run.apiVersion})`],
    ['API calls used', String(run.apiCalls)],
  ]);
  d.heading('Scorecard').table([
    { label: 'Area', width: 4000, get: (r) => r.name },
    { label: 'Score', width: 1600, get: (r) => (r.score == null ? 'n/a' : `${r.score}%`), bold: () => true },
    { label: 'Action needed', width: 1700, get: (r) => r.fail },
    { label: 'Review', width: 1700, get: (r) => r.warn },
  ], run.categories);
  const order = { fail: 0, warn: 1, error: 2, info: 3, ok: 4 };
  d.heading('Findings').table([
    { label: 'Check', width: 2600, get: (r) => r.title },
    { label: 'Status', width: 1300, get: (r) => LABEL[r.status], fill: (r) => FILL[r.status] },
    { label: 'Value', width: 1100, get: (r) => r.value },
    { label: 'Detail', width: 4000, get: (r) => r.detail },
  ], [...run.items].sort((a, b) => order[a.status] - order[b.status]));
  const todo = run.items.filter((i) => (i.status === 'fail' || i.status === 'warn') && i.fix);
  if (todo.length) d.heading('Recommendations').bullets(todo.map((i) => `${i.title}: ${i.fix}`));
  return d;
}

function card(run) {
  const s = run.summary;
  return {
    headline: `Org health · ${run.org.alias || run.org.username}`, score: s.score, scoreLabel: 'healthy (severity weighted)', color: s.score >= 80 ? '16A34A' : s.score >= 50 ? 'D97706' : 'DC2626',
    segments: [{ label: 'Healthy', value: s.ok, color: '16A34A' }, { label: 'Review', value: s.warn, color: 'D97706' }, { label: 'Action needed', value: s.fail, color: 'DC2626' }, { label: 'Info / not checked', value: (s.info || 0) + (s.error || 0), color: '64748B' }],
    stats: [['Checks', s.total], ['API calls', run.apiCalls]],
  };
}

module.exports = {
  id: 'health',
  kinds: ['health'],
  register({ route }, ctx) {
    route('POST', '/api/tools/health/run', ({ body }) => scan(ctx, body));
  },
  report,
  card,
};
