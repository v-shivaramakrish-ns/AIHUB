import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, navigate, orgFacts, orgLabel } from '../lib.js';
import { Badge, Button, Card, Facts, Icon, Modal, ScoreRing, Stat, StatusIcon, StatusPill, ValidationBadge } from '../ui.jsx';
import ReportActions from './ReportActions.jsx';
import DeployResults from './DeployResults.jsx';

/** Checks that could not run (permissions, API errors, timeouts), shown so the result is never silently partial. */
export function ErrorsPanel({ errors, title = 'Some checks could not run' }) {
  if (!errors || !errors.length) return null;
  return (
    <div className="err-panel mt">
      <div className="row" style={{ marginBottom: 6 }}>
        <span style={{ color: 'var(--bad)' }}><Icon name="alert" /></span>
        <b className="grow">{title} ({errors.length})</b>
        <a href="#/logs" className="small">Logs</a>
      </div>
      <p className="small muted" style={{ marginBottom: 6 }}>These items are marked "Needs review" because their state is unknown. They are listed in every export too.</p>
      {errors.slice(0, 50).map((e, i) => (
        <div key={i} className="li">
          <Icon name="xCircle" size={15} style={{ color: 'var(--bad)', marginTop: 2 }} />
          <div className="grow"><b>{e.item || e.itemId}</b>{e.check ? <span className="muted"> · {e.check}</span> : null}<div className="small" style={{ color: 'var(--bad)' }}>{e.message}</div></div>
        </div>
      ))}
    </div>
  );
}

/** Deploy the validated setup to the org. Blocked while issues remain unless "Partial deploy" is ticked. */
function DeployPanel({ run, onDeployed }) {
  const { toast } = useApp();
  const [plan, setPlan] = useState(null);
  const [partial, setPartial] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => { api.get(`/api/runs/${run.id}/deploy-plan`).then(setPlan).catch(() => setPlan({ deployable: [], issues: [] })); }, [run.id]);
  if (!plan) return null;
  const n = plan.deployable.length;
  const blocked = plan.issues.length > 0 && !partial;
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/deploy', { runId: run.id, partial });
      setResult(r); setConfirm(false); onDeployed?.(r);
      toast(`${r.summary.deployed} of ${r.summary.total} item(s) deployed`, r.summary.failed ? 'warn' : 'ok');
    } catch (e) { toast(e.message, 'bad'); setConfirm(false); } finally { setBusy(false); }
  };
  if (result) return <div className="mt"><div className="row" style={{ marginBottom: 10 }}><h2 className="grow">Deployment result</h2><ReportActions run={result} /></div><DeployResults run={result} /></div>;
  return (
    <div className="deploy-panel mt">
      <div className="row wrap" style={{ alignItems: 'flex-start', gap: 14 }}>
        <span className="hue-tile hue-rose" style={{ width: 44, height: 44 }}><Icon name="rocket" size={20} /></span>
        <div className="grow" style={{ minWidth: 260 }}>
          <h3>Deploy to {orgLabel(run.org)}</h3>
          <p className="small muted" style={{ marginTop: 2 }}>
            {run.summary.score === 100 ? 'Everything validated. ' : ''}
            {n ? `${n} failing item(s) can be set up automatically.` : 'Nothing to deploy: no failing item has an automated fix.'}
            {plan.issues.length ? ` ${plan.issues.length} issue(s) still need attention, so deployment is blocked until they are fixed or you choose a partial deploy.` : ''}
          </p>
          {plan.issues.length > 0 && (
            <div className="mini-list mt" style={{ maxHeight: 180 }}>
              {plan.issues.map((i) => <div key={i.id} className="li"><StatusIcon status={i.readiness} /><div className="grow"><div>{i.title}</div><div className="small faint">{i.reason}</div></div></div>)}
            </div>
          )}
          {(run.deployments || []).length > 0 && <div className="small mt">Earlier deployments: {run.deployments.map((d, k) => <a key={d} href={`#/history/${d}`} style={{ marginRight: 8 }}>#{k + 1}</a>)}</div>}
        </div>
        <div className="col" style={{ alignItems: 'flex-end', gap: 8 }}>
          {plan.issues.length > 0 && n > 0 && (
            <label className="row small" style={{ cursor: 'pointer', gap: 8 }}>
              <input type="checkbox" className="check" checked={partial} onChange={(e) => setPartial(e.target.checked)} />
              <span><b>Partial deploy</b> · deploy only what was validated ({n})</span>
            </label>
          )}
          <div className="row">
            <Button icon="history" onClick={() => navigate('/history')}>History</Button>
            <Button variant="primary" icon={blocked ? 'lock' : 'rocket'} disabled={!n || blocked} onClick={() => setConfirm(true)}>{blocked ? 'Deploy blocked' : partial ? `Partial deploy (${n})` : `Deploy (${n})`}</Button>
          </div>
        </div>
      </div>
      {confirm && (
        <Modal title={`Deploy to ${orgLabel(run.org)}?`} onClose={() => setConfirm(false)} footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" icon="rocket" loading={busy} onClick={go}>Deploy now</Button></>}>
          <p>This applies {n} automated setup change(s) directly to <b>{run.org.username}</b>{partial ? ' and skips the items with open issues' : ''}. The items are re-validated afterwards and everything is saved as a deployment report.</p>
          <div className="mini-list mt" style={{ maxHeight: 200 }}>{plan.deployable.map((d) => <div key={d.id} className="li"><Icon name="wrench" size={15} style={{ color: 'var(--accent)' }} /><span>{d.title}</span></div>)}</div>
          <p className="small muted mt">Review before deploying to production orgs.</p>
        </Modal>
      )}
    </div>
  );
}

const FILTERS = [
  { id: 'all', label: 'All', icon: 'grid' },
  { id: 'ready', label: 'Ready', tone: 'ok', icon: 'checkCircle' },
  { id: 'notReady', label: 'Not ready', tone: 'bad', icon: 'xCircle' },
  { id: 'blocked', label: 'Blocked', tone: 'block', icon: 'lock' },
  { id: 'review', label: 'Needs review', tone: 'warn', icon: 'alert' },
  { id: 'manual', label: 'Manual', tone: 'manual', icon: 'hand' },
];

export default function ReadinessResults({ run, catalog, live, onBack, onRerun, rerunning }) {
  const { toast } = useApp();
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(() => new Set());
  const [fixing, setFixing] = useState(null);
  const [fixResult, setFixResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(() => new Set());
  const s = run.summary;
  const cat = useMemo(() => new Map((catalog?.items || []).map((i) => [i.id, i])), [catalog]);
  const list = run.results.filter((r) => filter === 'all' || r.readiness === filter);
  const ready = run.results.filter((r) => r.readiness === 'ready');
  const notOk = run.results.filter((r) => ['notReady', 'blocked', 'review'].includes(r.readiness));
  const manualTasks = run.results.flatMap((r) => r.checks.filter((c) => c.status === 'manual').map((c, i) => ({ key: `${r.id}:${i}`, item: r, check: c })));

  const toggleOpen = (id) => setOpen((cur) => { const n = new Set(cur); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const doFix = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/fix', { org: run.org.username, cloud: run.cloud, itemId: fixing.id, inputs: fixing.inputs, catalogId: run.catalogId });
      setFixResult(r);
      toast(r.ok ? 'Fix applied. Re-run validation to confirm.' : 'Fix finished with errors', r.ok ? 'ok' : 'bad');
    } catch (e) {
      setFixResult({ ok: false, messages: [{ ok: false, text: e.message }] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card" style={{ padding: 24 }}>
        <div className="score-wrap" style={{ flexWrap: 'wrap' }}>
          <ScoreRing value={s.score} label="Ready" />
          <div className="grow" style={{ minWidth: 300 }}>
            <div className="eyebrow">{run.cloudName} readiness{run.catalogName ? ` · ${run.catalogName}` : ''}</div>
            <h2>{orgLabel(run.org)}</h2>
            <Facts items={[
              ...orgFacts(run.org),
              { label: 'Run on', value: fmtDate(run.createdAt) },
              { label: 'Took', value: `${(run.durationMs / 1000).toFixed(1)} s` },
            ]} />
            <p className="mt">
              <b style={{ color: 'var(--ok)' }}>{s.ready}</b> of <b>{s.evaluable}</b> verifiable prerequisites are ready.
              {s.manual ? <> {s.manual} need manual confirmation.</> : null}
              {s.blocked ? <> {s.blocked} pass on their own but are blocked by a failing dependency.</> : null}
            </p>
            <div className="row wrap mt">
              {onBack && <Button icon="arrowLeft" onClick={onBack}>Change selection</Button>}
              {live && onRerun && <Button icon="refresh" loading={rerunning} onClick={onRerun}>Re-run</Button>}
              {live && <ReportActions run={run} />}
            </div>
          </div>
        </div>
        <div className="grid g5 mt2">
          {FILTERS.slice(1).map((f) => <Stat key={f.id} label={f.label} value={s[f.id]} tone={f.tone} icon={f.icon} active={filter === f.id} onClick={() => setFilter(filter === f.id ? 'all' : f.id)} />)}
        </div>
        <ErrorsPanel errors={run.errors} />
      </div>

      <DeployPanel run={run} />

      <div className="grid g3 mt">
        <Card title="Ready to build on" subtitle="Validated, with all dependencies satisfied.">
          <div className="mini-list">
            {ready.length ? ready.map((r) => <div className="li" key={r.id}><StatusIcon status="ready" /><span>{r.title}</span></div>) : <span className="muted small">Nothing is fully ready yet.</span>}
          </div>
        </Card>
        <Card title="Blocking go-live" subtitle="Fix these before building on them.">
          <div className="mini-list">
            {notOk.length ? notOk.map((r) => (
              <div className="li" key={r.id}><StatusIcon status={r.readiness} /><div className="grow"><div>{r.title}</div>
                <div className="small faint">{r.readiness === 'blocked' ? `Blocked by ${r.blockedBy.join(', ')}` : r.checks.find((c) => ['fail', 'warn', 'error'].includes(c.status))?.detail}</div></div></div>
            )) : <span className="muted small">No blockers.</span>}
          </div>
        </Card>
        <Card title="Manual actions" subtitle="Not verifiable through the API. Tick them off as you confirm.">
          <div className="mini-list">
            {manualTasks.length ? manualTasks.map((t) => (
              <label className="li" key={t.key} style={{ cursor: 'pointer' }}>
                <input type="checkbox" className="check" checked={done.has(t.key)} onChange={() => setDone((cur) => { const n = new Set(cur); n.has(t.key) ? n.delete(t.key) : n.add(t.key); return n; })} />
                <div className="grow" style={{ opacity: done.has(t.key) ? 0.6 : 1 }}><div>{t.item.title}</div><div className="small faint">{t.check.label}</div></div>
              </label>
            )) : <span className="muted small">No manual steps.</span>}
          </div>
        </Card>
      </div>

      <Card className="mt" title="Section breakdown">
        <div className="grid g4">
          {s.sections.map((x) => (
            <div key={x.section}>
              <div className="row small"><span className="grow wrap-all">{x.section}</span><b>{x.ready}/{x.total}</b></div>
              <div className="bar mt" style={{ marginTop: 6 }}><i style={{ width: `${(x.ready / x.total) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      </Card>

      <div className="row mt2" style={{ marginBottom: 12 }}>
        <h2 className="grow">Detailed results</h2>
        <div className="chip-filter">
          {FILTERS.map((f) => <button key={f.id} className={`chip ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>{f.label}<span className="n">{f.id === 'all' ? s.total : s[f.id]}</span></button>)}
        </div>
      </div>

      {list.map((r) => {
        const item = cat.get(r.id);
        const isOpen = open.has(r.id);
        return (
          <div className="res-item" key={r.id}>
            <div className="head" onClick={() => toggleOpen(r.id)}>
              <Icon name={isOpen ? 'chevDown' : 'chevRight'} size={16} style={{ color: 'var(--faint)' }} />
              <StatusPill status={r.readiness} />
              <div className="grow"><b style={{ fontWeight: 500 }}>{r.title}</b> <span className="faint small">· {r.section}</span></div>
              {r.autoAdded && <Badge tone="info">Dependency</Badge>}
              <ValidationBadge level={r.validation} />
              {live && r.fixable && r.readiness !== 'ready' && <Button size="sm" icon="wrench" onClick={(e) => { e.stopPropagation(); setFixResult(null); setFixing(r); }}>Fix</Button>}
            </div>
            {isOpen && (
              <div className="body">
                {r.checks.map((c, i) => (
                  <div className="check-line" key={i}>
                    <StatusIcon status={c.status} />
                    <div className="grow"><div>{c.label} {c.kind === 'heuristic' && <Badge>Heuristic</Badge>}</div><div className="small muted">{c.detail}</div>
                      {c.evidence?.rows && (
                        <table className="t mt" style={{ maxWidth: 520 }}><thead><tr><th>Object</th><th>Internal</th><th>External</th></tr></thead>
                          <tbody>{c.evidence.rows.map((x) => <tr key={x.object}><td>{x.object}</td><td>{x.found === false ? 'not found' : x.internal}</td><td>{x.external || ''}</td></tr>)}</tbody></table>
                      )}
                    </div>
                  </div>
                ))}
                {!!r.blockedBy?.length && <p className="small mt" style={{ color: 'var(--block)' }}><Icon name="lock" size={13} style={{ verticalAlign: -2 }} /> Blocked by: {r.blockedBy.join(', ')}</p>}
                <dl className="kv mt"><dt>Setup path</dt><dd className="mono">{r.setupPath}</dd></dl>
                {item && r.readiness !== 'ready' && <><div className="small muted mt">How to fix</div><ol className="steps">{item.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></>}
              </div>
            )}
          </div>
        );
      })}

      {fixing && (
        <Modal title={`Fix: ${fixing.title}`} onClose={() => setFixing(null)}
          footer={fixResult ? <><Button onClick={() => setFixing(null)}>Close</Button>{onRerun && <Button variant="primary" icon="refresh" onClick={() => { setFixing(null); onRerun(); }}>Re-run validation</Button>}</> : <><Button onClick={() => setFixing(null)}>Cancel</Button><Button variant="primary" icon="wrench" loading={busy} onClick={doFix}>Apply to {orgLabel(run.org)}</Button></>}>
          {!fixResult ? (
            <>
              <p>{cat.get(fixing.id)?.fix?.description || 'Apply the automated fix for this prerequisite.'}</p>
              <p className="small muted mt">This changes <b>{run.org.username}</b> directly and is recorded in the activity log. Review before applying to production orgs.</p>
            </>
          ) : (
            <div className="mini-list">{fixResult.messages.map((m, i) => <div className="li" key={i}><StatusIcon status={m.ok ? 'pass' : 'fail'} /><span>{m.text}</span></div>)}</div>
          )}
        </Modal>
      )}
    </>
  );
}
