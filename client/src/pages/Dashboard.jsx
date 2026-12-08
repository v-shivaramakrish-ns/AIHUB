import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_HUE, ACTIVITY_ICON, ACTIVITY_LABEL, OUTCOME, api, fmtMin, orgLabel, runHeadline, runOutcome, timeAgo, useStored } from '../lib.js';
import { Badge, Card, ConnectGate, Donut, Icon, IconTile, Loading, Num, ScoreRing } from '../ui.jsx';
import { HBars, Legend, LineChart, StackedBars } from '../components/Charts.jsx';

const DAY = 86400000;
const RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days']];
const JOB_ROUTE = { gate: '/gate', testcases: '/quality/testcases', uat: '/quality/validate' };
const OUT_COLOR = { passed: 'var(--ok)', warn: 'var(--warn)', failed: 'var(--bad)' };
const TREND = [
  { kind: 'health', name: 'Org health', color: '#10b981', pick: (s) => s.score },
  { kind: 'readiness', name: 'Org readiness', color: '#6366f1', pick: (s) => s.score },
  { kind: 'uat', name: 'Feature validation', color: '#f59e0b', pick: (s) => s.score },
  { kind: 'gate', name: 'Gate test coverage', color: '#06b6d4', pick: (s) => s.coverage },
];
const WORKFLOWS = [
  { route: '/gate', icon: 'route', hue: 'teal', title: 'Deployment gate', text: 'Validate, PMD, tests and the 90% coverage bar' },
  { route: '/readiness', icon: 'shield', hue: 'blue', title: 'Org readiness', text: 'Check an org against the readiness document', readiness: true },
  { route: '/compare/orgs', icon: 'compare', hue: 'violet', title: 'Compare orgs', text: 'Missing components and content differences' },
  { route: '/compare/package', icon: 'checkCircle', hue: 'amber', title: 'Post-deployment check', text: 'Confirm a package.xml landed in the org' },
];

const isLive = (o) => /^connected$/i.test(o.status);
const involves = (r, u) => r.org?.username === u || r.target?.username === u;
const stamp = (r) => new Date(r.createdAt).getTime();

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Buckets of whole days ending today. 90 days is shown by week so the chart stays readable. */
function buckets(range) {
  const weekly = range === 90;
  const n = weekly ? 13 : range;
  const size = weekly ? 7 : 1;
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const endMs = end.getTime() + DAY;
  return Array.from({ length: n }, (_, i) => {
    const from = endMs - (n - i) * size * DAY;
    const d = new Date(from);
    const label = weekly || range > 7 ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : d.toLocaleDateString(undefined, { weekday: 'short' });
    return { key: from, from, to: from + size * DAY, label, title: weekly ? `Week of ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }) };
  });
}

function Delta({ cur, prev, unit = '', good = 'up', pp }) {
  if (prev == null || (prev === 0 && cur === 0)) return <span className="db-delta flat">No change</span>;
  const diff = pp ? Math.round(cur - prev) : prev ? Math.round(((cur - prev) / prev) * 100) : 100;
  if (diff === 0) return <span className="db-delta flat">No change</span>;
  const up = diff > 0;
  const ok = (up && good === 'up') || (!up && good === 'down');
  return <span className={`db-delta ${good === 'none' ? 'flat' : ok ? 'ok' : 'bad'}`}><Icon name={up ? 'trending' : 'arrowRight'} size={12} stroke={2.4} style={up ? undefined : { transform: 'rotate(45deg)' }} />{up ? '+' : ''}{diff}{pp ? ' pts' : '%'}{unit} vs previous</span>;
}

function Kpi({ icon, hue, label, value, suffix, children, href }) {
  const body = (
    <>
      <div className="db-kpi-top"><span className="hue-tile"><Icon name={icon} size={16} /></span><span className="lbl">{label}</span>{href && <span className="db-kpi-go" aria-hidden="true"><Icon name="arrowRight" size={14} /></span>}</div>
      <div className="db-kpi-val">{typeof value === 'number' ? <Num value={value} suffix={suffix} /> : value}</div>
      <div className="db-kpi-foot">{children}</div>
    </>
  );
  return href ? <a href={href} className={`db-kpi hue-${hue}`}>{body}</a> : <div className={`db-kpi hue-${hue}`}>{body}</div>;
}

function Attention({ items }) {
  if (!items.length) {
    return (
      <div className="db-ok"><IconTile icon="checkCircle" hue="green" size={40} /><div><b>All clear</b><div className="small muted">Nothing needs attention right now.</div></div></div>
    );
  }
  return (
    <div className="mini-list" style={{ maxHeight: 'none' }}>
      {items.map((x) => (
        <a key={x.key} href={`#${x.link}`} className="li" style={{ alignItems: 'center' }}>
          <span className={`hue-tile hue-${x.tone === 'bad' ? 'rose' : 'amber'}`} style={{ width: 32, height: 32, borderRadius: 9 }}><Icon name={x.icon} size={15} /></span>
          <span className="grow" style={{ minWidth: 0 }}>
            <div className="ellipsis" style={{ fontWeight: 600 }}>{x.title}</div>
            <div className="small muted ellipsis">{x.detail}</div>
          </span>
          {x.at && <span className="faint small" style={{ whiteSpace: 'nowrap' }}>{timeAgo(x.at)}</span>}
          <Icon name="chevRight" size={15} style={{ color: 'var(--faint)' }} />
        </a>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { cloudInfo, connectedOrgs, orgsLoading, health } = useApp();
  const [runs, setRuns] = useState(null);
  const [errors, setErrors] = useState([]);
  const [usage, setUsage] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [conn, setConn] = useState(null);
  const [pulse, setPulse] = useState(null);
  const [range, setRange] = useStored('hub.dashRange', 30);
  const [dashOrg, setDashOrg] = useStored('hub.dashOrg', '');

  useEffect(() => {
    api.get('/api/runs').then((r) => setRuns(Array.isArray(r) ? r : [])).catch(() => setRuns([]));
    api.get('/api/errors').then((r) => setErrors(Array.isArray(r) ? r : [])).catch(() => {});
    api.get('/api/usage').then(setUsage).catch(() => setUsage({ activities: [], month: {}, savings: { byKind: [], savedMin: 0 } }));
    api.get('/api/jobs').then((r) => setJobs(Array.isArray(r) ? r : [])).catch(() => {});
    api.get('/api/connections').then(setConn).catch(() => {});
    api.get('/api/insights').then(setPulse).catch(() => {});
  }, []);
  useEffect(() => { if (dashOrg && connectedOrgs.length && !connectedOrgs.some((o) => o.username === dashOrg)) setDashOrg(''); }, [connectedOrgs, dashOrg, setDashOrg]);

  const model = useMemo(() => {
    if (!runs || !usage) return null;
    const now = Date.now();
    const scope = dashOrg ? runs.filter((r) => involves(r, dashOrg)) : runs;
    const inRange = scope.filter((r) => now - stamp(r) < range * DAY);
    const before = scope.filter((r) => now - stamp(r) >= range * DAY && now - stamp(r) < 2 * range * DAY);
    const count = (list, o) => list.filter((r) => runOutcome(r) === o).length;
    const rate = (list) => (list.length ? Math.round((count(list, 'passed') / list.length) * 100) : null);
    const savedById = new Map((usage.activities || []).map((a) => [a.id, a.savings ? a.savings.savedMin : 0]));
    const saved = (list) => list.reduce((n, r) => n + (savedById.get(r.id) || 0), 0);
    const bk = buckets(range);
    const perBucket = bk.map((b) => {
      const list = scope.filter((r) => stamp(r) >= b.from && stamp(r) < b.to);
      return { ...b, passed: count(list, 'passed'), warn: count(list, 'warn'), failed: count(list, 'failed'), saved: saved(list) };
    });

    // Latest result per kind and org: what is true right now.
    const seen = new Map();
    for (const r of scope) { const k = `${r.kind}|${r.org?.username || r.title}`; if (!seen.has(k)) seen.set(k, r); }
    const latest = [...seen.values()];

    const attention = [];
    for (const r of latest) {
      const o = runOutcome(r);
      if (o === 'passed' || now - stamp(r) > 30 * DAY || r.kind === 'sizing' || r.kind === 'testcases') continue;
      const where = r.org ? orgLabel(r.org) : r.title || '';
      attention.push({ key: r.id, tone: o === 'failed' ? 'bad' : 'warn', icon: ACTIVITY_ICON[r.kind] || 'activity', title: `${ACTIVITY_LABEL[r.kind] || r.kind}${where ? ` on ${where}` : ''}`, detail: runHeadline(r), link: `/history/${r.id}`, at: r.createdAt });
    }
    if (!dashOrg) {
      for (const o of connectedOrgs.filter((x) => !isLive(x) && x.status !== 'Unknown')) attention.push({ key: `s-${o.username}`, tone: 'warn', icon: 'link', title: `${orgLabel(o)} session ${String(o.status).toLowerCase()}`, detail: 'Reconnect the org to keep using it.', link: '/orgs' });
      const weekErr = errors.filter((e) => e.level === 'error' && now - new Date(e.at).getTime() < 7 * DAY).length;
      if (weekErr) attention.push({ key: 'errs', tone: 'bad', icon: 'bug', title: `${weekErr} error${weekErr === 1 ? '' : 's'} logged this week`, detail: 'Open the logs to see what failed.', link: '/logs' });
      for (const m of conn?.missing || []) attention.push({ key: `m-${m.id}`, tone: 'warn', icon: 'plug', title: `${m.name} is not set up`, detail: m.problem, link: '/connections' });
    }
    attention.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'bad' ? -1 : 1));

    // Quality trends from the scores each run already holds.
    const from = now - range * DAY;
    const series = TREND.map((t) => ({
      name: t.name, color: t.color,
      points: inRange.filter((r) => r.kind === t.kind && r.summary && t.pick(r.summary) != null).map((r) => ({ t: stamp(r), y: Math.round(t.pick(r.summary)), label: timeAgo(r.createdAt) })),
    })).filter((s) => s.points.length);

    const gates = scope.filter((r) => r.kind === 'gate');
    const orgRows = (dashOrg ? connectedOrgs.filter((o) => o.username === dashOrg) : connectedOrgs).map((o) => {
      const mine = runs.filter((r) => involves(r, o.username));
      const last = (k) => mine.find((r) => r.kind === k);
      return { org: o, health: last('health'), gate: last('gate'), uat: last('uat'), at: mine[0]?.createdAt };
    });

    return {
      scope, inRange, perBucket, attention, series, gates, orgRows,
      passed: count(inRange, 'passed'), warn: count(inRange, 'warn'), failed: count(inRange, 'failed'),
      rate: rate(inRange), prevRate: rate(before), prevCount: before.length,
      saved: saved(inRange), prevSaved: saved(before),
      recent: scope.slice(0, 8), from,
    };
  }, [runs, usage, errors, conn, dashOrg, range, connectedOrgs]);

  if (!model) return <Loading />;
  const { inRange, perBucket, attention, series, gates, orgRows } = model;
  const name = (health?.user || '').split(/[\s._-]/)[0];
  const live = connectedOrgs.filter(isLive).length;
  const running = jobs.filter((j) => j.status === 'running');
  const sel = connectedOrgs.find((o) => o.username === dashOrg) || null;
  const rangeLabel = RANGES.find(([n]) => n === range)?.[1] || `${range} days`;
  const lastGate = gates[0];
  const gateOk = gates.slice(0, 12).filter((g) => runOutcome(g) === 'passed').length;
  const segs = [{ label: 'Passed', value: model.passed, color: OUT_COLOR.passed }, { label: 'Needs a look', value: model.warn, color: OUT_COLOR.warn }, { label: 'Failed', value: model.failed, color: OUT_COLOR.failed }];
  const savedRows = (usage.savings?.byKind || []).slice(0, 5).map((k) => ({ label: ACTIVITY_LABEL[k.kind] || k.kind, value: k.savedMin, text: fmtMin(k.savedMin), color: `var(--${({ blue: 'info', teal: 'ok', violet: 'accent', amber: 'warn', green: 'ok', rose: 'bad' })[ACTIVITY_HUE[k.kind]] || 'accent'})`, sub: k.basis }));
  const next = pulse?.upcoming?.[0];
  const daysTo = next ? Math.round((new Date(next.typicalGa) - new Date()) / DAY) : null;
  const flows = WORKFLOWS.filter((w) => !w.readiness || cloudInfo?.readiness);
  const empty = !runs.length;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1>{greeting()}{name ? `, ${name}` : ''}</h1>
          <p>How your Salesforce delivery is going{sel ? ` on ${orgLabel(sel)}` : ' across your orgs'} over the last {rangeLabel}: what ran, what passed, what needs a look and where the time went.</p>
        </div>
        <div className="row wrap db-controls" style={{ gap: 10 }}>
          <select className="select" style={{ width: 230 }} value={dashOrg} onChange={(e) => setDashOrg(e.target.value)} aria-label="Org">
            <option value="">{orgsLoading ? 'Loading orgs…' : 'All orgs'}</option>
            {connectedOrgs.map((o) => <option key={o.username} value={o.username}>{orgLabel(o)}{o.isSandbox ? ' (sandbox)' : ''}</option>)}
          </select>
          <div className="seg">{RANGES.map(([n, l]) => <button key={n} className={range === n ? 'on' : ''} onClick={() => setRange(n)}>{l}</button>)}</div>
        </div>
      </div>

      {conn?.missing?.length > 0 && (
        <a href="#/connections" className="db-setup">
          <IconTile icon="plug" hue="amber" size={38} />
          <div className="grow">
            <b>{conn.missing.length === 1 ? 'One tool is missing on this computer' : `${conn.missing.length} tools are missing on this computer`}</b>
            <div className="small muted">{conn.missing.map((m) => m.name).join(', ')}. Some features stay off until they are set up. Open Connections to see exactly what to install.</div>
          </div>
          <span className="btn sm">Fix in Connections <Icon name="arrowRight" size={13} /></span>
        </a>
      )}
      {!orgsLoading && !connectedOrgs.length && <div style={{ marginBottom: 'var(--gap)' }}><ConnectGate kind="orgs" /></div>}

      {running.length > 0 && (
        <div className="running-strip">
          {running.map((j) => {
            const done = j.steps.filter((s) => !['pending', 'running'].includes(s.status)).length;
            const now = j.steps.find((s) => s.status === 'running');
            return (
              <a key={j.id} href={`#${JOB_ROUTE[j.kind] || '/'}`} className={`run-chip hue-${ACTIVITY_HUE[j.kind] || 'blue'}`}>
                <span className="spin" />
                <span className="grow" style={{ minWidth: 0 }}><b className="ellipsis">{ACTIVITY_LABEL[j.kind] || j.kind} · {j.title}</b><span className="small muted ellipsis">{j.waiting || (now ? `${now.label}${now.progress ? ` ${now.progress}%` : ''}` : 'Starting')}</span></span>
                <span className="small">{done}/{j.steps.length}</span>
              </a>
            );
          })}
        </div>
      )}

      <div className="db-kpis">
        <Kpi icon="activity" hue="blue" label="Runs" value={inRange.length} href="#/history">
          <Delta cur={inRange.length} prev={model.prevCount} good="none" />
        </Kpi>
        <Kpi icon="checkCircle" hue={model.rate == null ? 'slate' : model.rate >= 80 ? 'green' : model.rate >= 50 ? 'amber' : 'rose'} label="Pass rate" value={model.rate == null ? '-' : model.rate} suffix="%" href="#/logs">
          {model.rate == null ? <span className="db-delta flat">No runs in this period</span> : <Delta cur={model.rate} prev={model.prevRate} pp />}
        </Kpi>
        <Kpi icon="alert" hue={attention.some((a) => a.tone === 'bad') ? 'rose' : attention.length ? 'amber' : 'green'} label="Needs attention" value={attention.length} href="#/logs">
          <span className="db-delta flat">{attention.length ? `${attention.filter((a) => a.tone === 'bad').length} high · ${attention.filter((a) => a.tone !== 'bad').length} to review` : 'Nothing outstanding'}</span>
        </Kpi>
        <Kpi icon="clock" hue="violet" label="Time saved" value={model.saved ? fmtMin(model.saved) : '0'} href="#/usage">
          <Delta cur={model.saved} prev={model.prevSaved} />
        </Kpi>
        <Kpi icon="db" hue="teal" label="Orgs live" value={`${live}/${connectedOrgs.length}`} href="#/orgs">
          <span className="db-delta flat">{connectedOrgs.length - live > 0 ? `${connectedOrgs.length - live} need a reconnect` : connectedOrgs.length ? 'All sessions active' : 'Connect an org'}</span>
        </Kpi>
      </div>

      <div className="db-row r21">
        <Card title="Run activity" subtitle={`Runs per ${range === 90 ? 'week' : 'day'}, by result`} actions={<Legend items={[{ label: 'Passed', color: OUT_COLOR.passed }, { label: 'Needs a look', color: OUT_COLOR.warn }, { label: 'Failed', color: OUT_COLOR.failed }]} />}>
          {inRange.length ? <StackedBars days={perBucket} /> : <div className="db-none"><Icon name="chart" size={20} /><span>{empty ? 'Run a gate, comparison or scan and your activity shows up here.' : `No runs in the last ${rangeLabel}.`}</span></div>}
        </Card>
        <Card title="Outcomes" subtitle={`Last ${rangeLabel}`}>
          {inRange.length ? (
            <div className="db-donut">
              <Donut segments={segs} value={model.rate ?? 0} label="passed" size={150} stroke={18} />
              <div className="db-split">
                {segs.map((s) => <div key={s.label}><i style={{ background: s.color }} /><span>{s.label}</span><b><Num value={s.value} /></b></div>)}
              </div>
            </div>
          ) : <div className="db-none"><Icon name="chart" size={20} /><span>No results yet for this period.</span></div>}
        </Card>
      </div>

      <section className="db-start">
        <div className="db-start-head">
          <div>
            <h2>Launchpad</h2>
            <p>Pick a workflow and take off</p>
          </div>
        </div>
        <div className="db-flows">
          {flows.map((w) => (
            <a key={w.route} href={`#${w.route}`} className={`hue-${w.hue}`}>
              <span className="hue-tile"><Icon name={w.icon} size={18} /></span>
              <span className="grow"><b>{w.title}</b><small>{w.text}</small></span>
              <span className="go"><Icon name="arrowRight" size={15} /></span>
            </a>
          ))}
        </div>
      </section>

      <div className="db-row r11">
        <Card title="Needs attention" subtitle="The latest result of each check that did not pass" actions={<a href="#/logs" className="small">All logs</a>}>
          <Attention items={attention.slice(0, 7)} />
        </Card>
        <div className="col" style={{ gap: 'var(--gap)' }}>
          <Card title="Where time was saved" subtitle="Estimate against doing the same work by hand" actions={<span className="db-big">{usage.savings?.savedMin ? fmtMin(usage.savings.savedMin) : '0'}</span>}>
            {savedRows.length ? <HBars rows={savedRows} /> : <div className="db-none"><Icon name="clock" size={20} /><span>Run a check, comparison or scan to see the time saved.</span></div>}
            <div className="db-foot small muted"><Icon name="sparkles" size={13} />{(usage.month?.aiTokens || 0).toLocaleString()} AI tokens this month</div>
          </Card>
          {next && (
            <a href="#/insights" className="db-release">
              <IconTile icon="cloud" hue="blue" size={40} />
              <div className="grow">
                <div className="small muted">Salesforce release</div>
                <b>{pulse.current?.name || 'Current release'} is live</b>
                <div className="small muted">{next.name} typically arrives {next.gaLabel}{daysTo > 0 ? `, in about ${daysTo} days` : ''}</div>
              </div>
              <Icon name="chevRight" size={16} style={{ color: 'var(--faint)' }} />
            </a>
          )}
        </div>
      </div>

      <Card title="Orgs at a glance" subtitle="The latest health, gate and validation result for each connected org" actions={<a href="#/orgs" className="small">Connected orgs</a>} className="db-orgs">
        {!orgRows.length ? <p className="muted">No connected orgs yet.</p> : (
          <div className="table-wrap" style={{ maxHeight: 'none', border: 0, overflow: 'visible' }}>
            <table className="t">
              <thead><tr><th>Org</th><th>Session</th><th>Health</th><th>Last gate</th><th>Last validation</th><th>Last activity</th></tr></thead>
              <tbody>
                {orgRows.map(({ org, health: h, gate, uat, at }) => (
                  <tr key={org.username} onClick={() => setDashOrg(dashOrg === org.username ? '' : org.username)} style={{ cursor: 'pointer' }}>
                    <td><b>{orgLabel(org)}</b><div className="faint small">{org.isSandbox ? 'Sandbox' : org.isScratch ? 'Scratch org' : 'Production / developer'}</div></td>
                    <td><Badge tone={isLive(org) ? 'ok' : 'warn'} dot>{isLive(org) ? 'Active' : org.status}</Badge></td>
                    <td>{h ? <a href={`#/history/${h.id}`} onClick={(e) => e.stopPropagation()} className="db-score"><i style={{ width: `${h.summary?.score ?? 0}%`, background: h.summary?.score >= 80 ? 'var(--ok)' : h.summary?.score >= 50 ? 'var(--warn)' : 'var(--bad)' }} /><b>{h.summary?.score ?? 0}%</b></a> : <span className="faint">Not scanned</span>}</td>
                    <td>{gate ? <a href={`#/history/${gate.id}`} onClick={(e) => e.stopPropagation()}><Badge tone={OUTCOME[runOutcome(gate)].tone}>{gate.summary?.approved ? 'Approved' : 'Not approved'}</Badge></a> : <span className="faint">None</span>}</td>
                    <td>{uat ? <a href={`#/history/${uat.id}`} onClick={(e) => e.stopPropagation()}><Badge tone={OUTCOME[runOutcome(uat)].tone}>{uat.summary?.passed ?? 0}/{uat.summary?.total ?? 0} passed</Badge></a> : <span className="faint">None</span>}</td>
                    <td className="small muted">{at ? timeAgo(at) : 'No activity'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent activity" actions={<a href="#/history" className="small">All reports</a>} className="db-recent">
          {!model.recent.length ? <div className="db-none"><Icon name="clock" size={20} /><span>Nothing yet. Your runs will appear here.</span></div> : (
            <div className="mini-list" style={{ maxHeight: 'none' }}>
              {model.recent.map((r) => {
                const o = OUTCOME[runOutcome(r)];
                return (
                  <a key={r.id} href={`#/history/${r.id}`} className="li" style={{ alignItems: 'center' }}>
                    <span className={`hue-tile hue-${ACTIVITY_HUE[r.kind] || 'blue'}`} style={{ width: 32, height: 32, borderRadius: 9 }}><Icon name={ACTIVITY_ICON[r.kind] || 'activity'} size={15} /></span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <div className="ellipsis" style={{ fontWeight: 550 }}>{ACTIVITY_LABEL[r.kind] || r.kind}</div>
                      <div className="small muted ellipsis">{r.title || (r.org ? orgLabel(r.org) : '')} · {runHeadline(r)}</div>
                    </span>
                    <Badge tone={o.tone}>{o.label}</Badge>
                    <span className="faint small" style={{ width: 74, textAlign: 'right' }}>{timeAgo(r.createdAt)}</span>
                  </a>
                );
              })}
            </div>
          )}
      </Card>

      <div className="db-row r21">
        <Card title="Quality trend" subtitle="Scores from your health scans, readiness checks, validations and gate coverage" actions={series.length > 0 && <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />}>
          {series.length ? <LineChart series={series} from={model.from} to={Date.now()} /> : <div className="db-none"><Icon name="trending" size={20} /><span>Run an org health scan, a validation or the deployment gate to start a trend.</span></div>}
        </Card>
        <Card title="Deployment gate" subtitle={gates.length ? `${gates.length} gate${gates.length === 1 ? '' : 's'} run in total` : 'Go or no-go before a release'} actions={<a href="#/gate" className="btn sm"><Icon name="route" size={13} />Run the gate</a>}>
          {lastGate ? (
            <>
              <a href={`#/history/${lastGate.id}`} className={`db-gate ${runOutcome(lastGate)}`}>
                <ScoreRing value={Math.round(lastGate.summary?.coverage ?? 0)} size={74} stroke={7} label="" color={OUT_COLOR[runOutcome(lastGate)]} />
                <div>
                  <b>{lastGate.summary?.approved ? 'Approved for deployment' : 'Not approved'}</b>
                  <div className="small muted">{lastGate.summary?.coverage != null ? `${lastGate.summary.coverage}% test coverage · ` : ''}{lastGate.summary?.components ?? 0} components</div>
                  <div className="small faint">{lastGate.org ? `${orgLabel(lastGate.org)} · ` : ''}{timeAgo(lastGate.createdAt)}</div>
                </div>
              </a>
              <div className="db-gate-hist">
                <div className="small muted">Last {Math.min(12, gates.length)} gates · {gateOk} approved</div>
                <div className="dots">{gates.slice(0, 12).reverse().map((g) => <a key={g.id} href={`#/history/${g.id}`} className={runOutcome(g)} title={`${runOutcome(g) === 'passed' ? 'Approved' : 'Not approved'} · ${timeAgo(g.createdAt)}`} />)}</div>
              </div>
            </>
          ) : <div className="db-none"><Icon name="route" size={20} /><span>No gate run yet. Run one before your next release.</span></div>}
        </Card>
      </div>
    </>
  );
}
