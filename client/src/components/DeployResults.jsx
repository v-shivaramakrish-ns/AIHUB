import { fmtDate, navigate, orgLabel } from '../lib.js';
import { Badge, Button, Card, Donut, DonutLegend, Icon, ScoreRing, Stat, StatusPill } from '../ui.jsx';

/** Outcome of a deployment: what was applied, what failed, what was held back and the readiness afterwards. */
export default function DeployResults({ run }) {
  const s = run.summary || {};
  const segments = [
    { label: 'Deployed', value: s.deployed || 0, color: 'var(--ok)' },
    { label: 'Failed', value: s.failed || 0, color: 'var(--bad)' },
    { label: 'Held back', value: s.skipped || 0, color: 'var(--manual)' },
  ];
  return (
    <>
      <Card className="glow">
        <div className="score-wrap" style={{ flexWrap: 'wrap' }}>
          <Donut segments={segments} value={s.total ? Math.round(((s.deployed || 0) / s.total) * 100) : 0} label="applied" size={150} />
          <div className="grow" style={{ minWidth: 260 }}>
            <div className="eyebrow">{run.partial ? 'Partial deployment' : 'Full deployment'} · {fmtDate(run.createdAt)}</div>
            <h1>{run.cloudName || 'Readiness'} setup deployed to {orgLabel(run.org)}</h1>
            <p className="muted mt" style={{ marginTop: 6 }}>Document: <b>{run.catalogName || 'built-in'}</b>. {s.nowReady != null ? `${s.nowReady} item(s) are ready after re-validation.` : ''}</p>
            <div className="mt"><DonutLegend segments={segments} /></div>
          </div>
          {s.total > 0 && s.nowReady != null && <ScoreRing value={Math.round((s.nowReady / s.total) * 100)} label="ready after" />}
        </div>
        <div className="row wrap mt">
          {run.sourceRunId && <Button icon="history" onClick={() => navigate(`/history/${run.sourceRunId}`)}>Validation it came from</Button>}
          {run.verifyRunId && <Button icon="shield" onClick={() => navigate(`/history/${run.verifyRunId}`)}>Re-validation after deploy</Button>}
        </div>
      </Card>
      <div className="grid g4 mt">
        <Stat label="Planned" value={s.total} icon="layers" />
        <Stat label="Deployed" value={s.deployed} icon="checkCircle" tone="ok" />
        <Stat label="Failed" value={s.failed} icon="xCircle" tone="bad" />
        <Stat label="Held back" value={s.skipped} icon="lock" tone="manual" />
      </div>
      <Card title="Applied changes" subtitle="Each prerequisite fix that was run against the org" className="mt">
        {(run.items || []).length ? run.items.map((i) => (
          <div key={i.id} className="check-line">
            <span style={{ color: i.ok ? 'var(--ok)' : 'var(--bad)' }}><Icon name={i.ok ? 'checkCircle' : 'xCircle'} /></span>
            <div className="grow">
              <div className="row"><b className="grow">{i.title}</b><span className="faint small">{i.section}</span>{i.after && <StatusPill status={i.after} />}</div>
              {(i.messages || []).map((m, n) => <div key={n} className="small" style={{ color: m.ok === false ? 'var(--bad)' : 'var(--muted)' }}>{m.text}</div>)}
            </div>
          </div>
        )) : <p className="muted">Nothing was deployed.</p>}
      </Card>
      {(run.skipped || []).length > 0 && (
        <Card title="Held back" subtitle="Not deployed. Fix these first or include them in a later run" className="mt">
          {run.skipped.map((i) => (
            <div key={i.id} className="check-line">
              <StatusPill status={i.readiness} />
              <div className="grow"><b>{i.title}</b><div className="small muted">{i.reason}</div></div>
              <Badge tone="manual">skipped</Badge>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
