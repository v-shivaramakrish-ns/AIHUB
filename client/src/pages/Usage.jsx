import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_HUE, ACTIVITY_ICON, ACTIVITY_LABEL, api, dayKey, fmtDate, fmtMin, navigate, orgLabel, timeAgo } from '../lib.js';
import { Badge, Card, Empty, Icon, Loading, ScoreRing, Tabs } from '../ui.jsx';
import { HBars } from '../components/Charts.jsx';

const PLANS = ['Hobby', 'Pro', 'Pro+', 'Ultra', 'Teams', 'Enterprise'];
const RANGES = [{ id: 7, label: '7 days' }, { id: 30, label: '30 days' }, { id: 90, label: '90 days' }];
const METRICS = [{ id: 'runs', label: 'Activities' }, { id: 'apiCalls', label: 'API calls' }, { id: 'aiTokens', label: 'AI tokens' }];
const METRIC_NOUN = { runs: 'activities', apiCalls: 'API calls', aiTokens: 'AI tokens' };
const WEEKS = 26;
const DAY = 86400000;

function days(n) {
  const out = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) out.push(new Date(today.getTime() - i * DAY));
  return out;
}

function Heatmap({ daily, metric }) {
  const cells = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const start = new Date(today.getTime() - ((WEEKS - 1) * 7 + today.getDay()) * DAY);
    const list = [];
    for (let t = start.getTime(); list.length < WEEKS * 7; t += DAY) {
      const d = new Date(t);
      list.push({ d, k: dayKey(d), future: d > today, today: d.getTime() === today.getTime() });
    }
    return list;
  }, []);
  const vals = cells.map((c) => daily[c.k]?.[metric] || 0);
  const max = Math.max(1, ...vals);
  const level = (v) => (!v ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const months = [];
  for (let w = 0; w < WEEKS; w++) {
    const first = cells[w * 7].d;
    const prev = w ? cells[(w - 1) * 7].d : null;
    months.push(!prev || prev.getMonth() !== first.getMonth() ? first.toLocaleString(undefined, { month: 'short' }) : '');
  }
  const active = vals.filter(Boolean).length;
  return (
    <>
      <div className="heat-wrap">
        <div><div style={{ height: 17 }} /><div className="heat-days">{['', 'Mon', '', 'Wed', '', 'Fri', ''].map((d, i) => <span key={i}>{d}</span>)}</div></div>
        <div style={{ overflowX: 'auto' }}>
          <div className="heat-months">{months.map((m, i) => <span key={i}>{m}</span>)}</div>
          <div className="heat">
            {cells.map((c, i) => (
              <i key={c.k} className={`l${level(vals[i])} ${c.future ? 'out' : ''} ${c.today ? 'today' : ''}`}
                title={`${c.d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: ${vals[i].toLocaleString()} ${METRIC_NOUN[metric]}`} />
            ))}
          </div>
        </div>
      </div>
      <div className="row mt small muted">
        <span className="grow">Active on {active} of the last {WEEKS * 7} days</span>
        <span className="legend">Less {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`l${l}`} style={{ background: l ? undefined : 'var(--track)' }} />)} More</span>
      </div>
    </>
  );
}

export default function Usage() {
  const { toast } = useApp();
  const [usage, setUsage] = useState(null);
  const [range, setRange] = useState(30);
  const [metric, setMetric] = useState('runs');
  const [asking, setAsking] = useState(false);
  const load = () => api.get('/api/usage').then(setUsage).catch((e) => toast(e.message, 'bad'));
  useEffect(() => { load(); }, [toast]); // eslint-disable-line react-hooks/exhaustive-deps
  const askCursor = async () => {
    setAsking(true);
    try { await api.post('/api/effort/calibrate', {}); await load(); toast('Cursor updated the time estimates', 'ok'); }
    catch (e) { toast(e.message, 'bad'); }
    setAsking(false);
  };

  const series = useMemo(() => (usage ? days(range).map((d) => ({ d, runs: 0, apiCalls: 0, aiTokens: 0, aiChats: 0, ...(usage.daily[dayKey(d)] || {}) })) : []), [usage, range]);
  const inRange = useMemo(() => {
    if (!usage) return [];
    const from = Date.now() - range * DAY;
    return usage.activities.filter((a) => new Date(a.createdAt).getTime() >= from);
  }, [usage, range]);

  if (!usage) return <Loading />;
  const savePlan = async (p) => {
    try { await api.post('/api/settings', { cursorPlan: p }); setUsage((u) => ({ ...u, cursor: { ...u.cursor, override: p || null } })); toast(p ? `Plan set to ${p}` : 'Using the detected plan', 'ok'); }
    catch (e) { toast(e.message, 'bad'); }
  };

  const c = usage.cursor;
  const plan = c.override || (c.detected ? c.plan : null);
  const totalRuns = series.reduce((n, s) => n + s.runs, 0);
  const totalCalls = series.reduce((n, s) => n + s.apiCalls, 0);
  const totalTokens = series.reduce((n, s) => n + s.aiTokens, 0);
  const totalChats = series.reduce((n, s) => n + s.aiChats, 0);
  const peak = Math.max(1, ...series.map((s) => s[metric]));
  const byKind = Object.entries(inRange.reduce((m, a) => { m[a.kind] = (m[a.kind] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const hasData = usage.activities.length > 0;
  const savedMin = inRange.reduce((n, a) => n + (a.savings ? a.savings.savedMin : 0), 0);
  // Which activities spend the most Salesforce API calls, so a heavy one is easy to spot.
  const callsByKind = Object.entries(inRange.reduce((m, a) => { m[a.kind] = (m[a.kind] || 0) + (a.apiCalls || 0); return m; }, {})).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
    .map(([k, n]) => ({ label: ACTIVITY_LABEL[k] || k, value: n, text: n.toLocaleString(), color: `var(--${({ blue: 'info', teal: 'ok', violet: 'accent', amber: 'warn', green: 'ok', rose: 'bad' })[ACTIVITY_HUE[k]] || 'accent'})` }));

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Setup</div>
          <h1>Plan &amp; usage</h1>
          <p>What your work costs and what it saves. Checks, scans and estimates are rule-based, so they use <b style={{ color: 'var(--ok)' }}>0 AI tokens</b> and only spend Salesforce API calls. Tokens are spent only when you use the AI assistant.</p>
        </div>
        <Tabs tabs={RANGES} value={range} onChange={setRange} />
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,2fr)' }}>
        <div className={`plan-card ${/enterprise/i.test(plan || '') ? 'lux' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <div className="row" style={{ position: 'relative', zIndex: 1 }}>
            <span className="hue-tile hue-violet"><Icon name={/enterprise/i.test(plan || '') ? 'crown' : 'sparkles'} size={18} /></span>
            <div className="grow">
              <div className="small muted">Cursor plan</div>
              <div className="tier">{plan || 'Unknown'}</div>
            </div>
            {c.detected && !c.override && <Badge tone="ok" dot>Auto-detected</Badge>}
            {c.override && <Badge tone="accent">Set manually</Badge>}
          </div>
          <div className="small muted">
            {c.email ? `Signed in as ${c.email}. ` : ''}{c.detected ? 'Plan read from the Cursor app on this computer.' : 'Choose your plan below, since it cannot be read automatically here.'} Cursor tokens are only spent by the AI assistant, never by checks or scans.
          </div>
          <div className="row wrap">
            <a className="btn sm" href="https://cursor.com/dashboard?tab=usage" target="_blank" rel="noreferrer"><Icon name="external" size={14} />Token usage dashboard</a>
            {(!c.detected || c.override) && (
              <select className="select" style={{ height: 28 }} aria-label="Cursor plan" value={c.override || ''} onChange={(e) => savePlan(e.target.value)}>
                <option value="">{c.detected ? `Auto-detect (${c.plan})` : 'Choose your plan'}</option>
                {PLANS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="grid g4">
          <div className="kpi hue-blue"><div className="top"><span className="hue-tile"><Icon name="activity" size={17} /></span><span className="lbl">Activities</span></div><div className="val">{totalRuns}</div><div className="foot">last {range} days</div></div>
          <div className="kpi hue-teal"><div className="top"><span className="hue-tile"><Icon name="db" size={17} /></span><span className="lbl">API calls</span></div><div className="val">{totalCalls.toLocaleString()}</div><div className="foot">{totalRuns ? `${Math.round(totalCalls / totalRuns)} per activity` : 'no activity'}</div></div>
          <div className="kpi hue-rose"><div className="top"><span className="hue-tile"><Icon name="sparkles" size={17} /></span><span className="lbl">AI tokens</span></div><div className="val">{totalTokens.toLocaleString()}</div><div className="foot">{totalChats ? `${totalChats} AI replies · ~${Math.round(totalTokens / totalChats).toLocaleString()} each` : 'checks and scans use none'}</div></div>
          <div className="kpi hue-green"><div className="top"><span className="hue-tile"><Icon name="clock" size={17} /></span><span className="lbl">Time saved</span></div><div className="val" style={{ fontSize: 24 }}>{savedMin ? fmtMin(savedMin) : '0'}</div><div className="foot">{savedMin ? 'against doing it with Cursor and Setup' : 'run a check to start saving'}</div></div>
        </div>
      </div>

      {!hasData && (
        <Card className="mt" title="No usage yet" subtitle="This page fills in as you work">
          <Empty icon="gauge" title="Nothing has run yet" text="Run a check, a comparison or a scan. Each one shows its Salesforce API calls, how long it took and the time it saved you, right here." action={<a className="btn primary" href="#/gate"><Icon name="rocket" size={15} />Open the deployment gate</a>} />
        </Card>
      )}

      {hasData && <div className="grid mt" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' }}>
        <Card title="Daily usage" subtitle={`${METRICS.find((m) => m.id === metric).label} per day, last ${range} days`} actions={<Tabs tabs={METRICS} value={metric} onChange={setMetric} />}>
          <div className="bars">
            {series.map((s) => (
              <div key={s.d.getTime()} className="b">
                <i className={s[metric] ? '' : 'zero'} style={{ height: `${Math.max(2, (s[metric] / peak) * 100)}%` }} />
                <span className="tip">{s.d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: {s[metric].toLocaleString()}</span>
              </div>
            ))}
          </div>
          <div className="bar-axis"><span>{series[0]?.d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span><span>Peak {peak === 1 && !series.some((s) => s[metric]) ? 0 : peak}</span><span>Today</span></div>
        </Card>
        <Card title="By activity" subtitle={`Last ${range} days`}>
          {!byKind.length ? <p className="muted small">No activity in this range.</p> : (
            <div className="col">
              {byKind.map(([k, n]) => (
                <div key={k} className={`meter hue-${ACTIVITY_HUE[k] || 'blue'}`}>
                  <div className="row small"><span className="hue-tile" style={{ width: 26, height: 26, borderRadius: 7 }}><Icon name={ACTIVITY_ICON[k] || 'activity'} size={13} /></span><span className="grow">{ACTIVITY_LABEL[k] || k}</span><b>{n}</b></div>
                  <div className="bar"><i style={{ width: `${(n / inRange.length) * 100}%`, background: 'var(--hue)' }} /></div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>}

      {hasData && callsByKind.length > 0 && (
        <Card className="mt" title="Where your Salesforce API calls go" subtitle={`Calls spent by each kind of work in the last ${range} days. Org limits count these, so a heavy one is easy to spot.`}>
          <HBars rows={callsByKind} />
        </Card>
      )}

      {usage.savings && usage.savings.byKind.length > 0 && (
        <Card className="mt" title="Effort saved by activity" subtitle="Approximate: what a developer with Cursor and Setup would spend on the same work, compared with the time Stratos took plus a short review. One piece of work is capped at a working day."
          actions={<button className="btn sm" disabled={asking} onClick={askCursor}><Icon name="refresh" size={14} />{asking ? 'Asking Cursor...' : 'Ask Cursor again'}</button>}>
          <p className="small muted" style={{ marginTop: 0 }}>
            {usage.effort && usage.effort.source === 'cursor'
              ? `The "without Stratos" times were estimated by Cursor${usage.effort.model ? ` (${usage.effort.model})` : ''} on ${fmtDate(usage.effort.at)}.`
              : `These "without Stratos" times are built-in estimates. Cursor has not been asked yet${usage.effort && usage.effort.error ? ` (${usage.effort.error})` : ''}. Use "Ask Cursor again" while signed in with Cursor.`}
          </p>
          <div className="grid g4">
            {usage.savings.byKind.map((k) => (
              <div key={k.kind} className={`stat hue-${ACTIVITY_HUE[k.kind] || 'blue'}`} style={{ alignItems: 'center', textAlign: 'center' }}>
                <ScoreRing value={k.pct} size={92} stroke={7} label="saved" color="var(--hue)" />
                <b>{ACTIVITY_LABEL[k.kind] || k.kind}</b>
                <span className="small muted">{k.runs} run{k.runs === 1 ? '' : 's'} · {fmtMin(k.manualMin)} without Stratos → {fmtMin(k.autoMin)}</span>
                {k.basis && <span className="small faint" style={{ maxWidth: 220 }}>{k.basis}</span>}
                <span className="small" style={{ color: 'var(--ok)', fontWeight: 700 }}>{fmtMin(k.savedMin)} saved</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {hasData && (
        <Card className="mt" title="Activity heat map" subtitle="Last 6 months. Darker squares mean a busier day." actions={<Tabs tabs={METRICS} value={metric} onChange={setMetric} />}>
          <Heatmap daily={usage.daily} metric={metric} />
        </Card>
      )}

      {usage.ai && usage.ai.length > 0 && (
        <Card className="mt list-card" title="AI assistant usage" subtitle="Recent replies from Cursor and the tokens each one used">
          <div className="table-wrap" style={{ border: 0, borderRadius: 0, maxHeight: 360 }}>
            <table className="t">
              <thead><tr><th>When</th><th>Prompt</th><th>Model</th><th>Input</th><th>Output</th><th>Cached</th><th>Total</th><th>Time</th></tr></thead>
              <tbody>
                {usage.ai.map((a, i) => (
                  <tr key={i}>
                    <td className="muted" title={fmtDate(a.at)} style={{ whiteSpace: 'nowrap' }}>{timeAgo(a.at)}</td>
                    <td className="small wrap-all" style={{ maxWidth: 320 }}>{a.preview}</td>
                    <td className="small">{a.model}</td>
                    <td className="small">{(a.usage?.inputTokens || 0).toLocaleString()}</td>
                    <td className="small">{(a.usage?.outputTokens || 0).toLocaleString()}</td>
                    <td className="small muted">{(a.usage?.cacheReadTokens || 0).toLocaleString()}</td>
                    <td><b>{a.tokens.toLocaleString()}</b></td>
                    <td className="small muted">{a.durationMs ? `${(a.durationMs / 1000).toFixed(1)} s` : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {hasData && <Card className="mt list-card" title="Activity log" subtitle="Every run with its cost. Click a row to open the report.">
        {(
          <div className="table-wrap" style={{ border: 0, borderRadius: 0, maxHeight: 520 }}>
            <table className="t">
              <thead><tr><th>When</th><th>Activity</th><th>Subject</th><th>Org</th><th>Duration</th><th>Salesforce API calls</th><th>AI tokens</th></tr></thead>
              <tbody>
                {usage.activities.map((a) => (
                  <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/history/${a.id}`)}>
                    <td className="muted" title={fmtDate(a.createdAt)} style={{ whiteSpace: 'nowrap' }}>{timeAgo(a.createdAt)}</td>
                    <td><Badge tone="accent">{ACTIVITY_LABEL[a.kind] || a.kind}</Badge></td>
                    <td>{a.title}</td>
                    <td className="small">{orgLabel(a.org)}{a.target ? ` → ${orgLabel(a.target)}` : ''}</td>
                    <td className="small muted">{a.durationMs != null ? `${(a.durationMs / 1000).toFixed(1)} s` : '-'}</td>
                    <td>{a.apiCalls ?? <span className="faint">not tracked</span>}</td>
                    <td style={{ color: 'var(--ok)', fontWeight: 600 }}>0</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>}
    </>
  );
}
