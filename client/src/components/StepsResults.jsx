import { useState } from 'react';
import { Badge, Card, DonutLegend, Icon, ScoreRing, Stat } from '../ui.jsx';
import { fmtDate } from '../lib.js';
import ReportActions from './ReportActions.jsx';

const LOOK = {
  verified: { tone: 'ok', label: 'Verified', icon: 'checkCircle' },
  failed: { tone: 'bad', label: 'Not found', icon: 'xCircle' },
  partial: { tone: 'warn', label: 'Partly verified', icon: 'alert' },
  manual: { tone: 'manual', label: 'Verify manually', icon: 'hand' },
  error: { tone: 'warn', label: 'Could not check', icon: 'alert' },
};
const FILTERS = [['all', 'All steps'], ['verified', 'Verified'], ['failed', 'Not found'], ['manual', 'Verify manually']];
const inGroup = (r, f) => (f === 'all' ? true : f === 'manual' ? ['manual', 'partial', 'error'].includes(r.status) : r.status === f);

const mark = (t) => (t.status === 'pass' ? ['checkCircle', 'var(--ok)'] : t.status === 'fail' || t.status === 'missing' ? ['xCircle', 'var(--bad)'] : ['hand', 'var(--warn)']);

/**
 * The result of a post-deployment steps check. It keeps three things apart on purpose: what Stratos confirmed in the org,
 * what it did not find, and what it could not confirm and a person has to verify.
 */
export default function StepsResults({ run }) {
  const s = run.summary;
  const [filter, setFilter] = useState(s.failed ? 'failed' : s.needsManual ? 'manual' : 'all');
  const [q, setQ] = useState('');
  const rows = run.steps.filter((r) => inGroup(r, filter) && (!q || `${r.text} ${r.section}`.toLowerCase().includes(q.toLowerCase())));
  const segments = [
    { label: 'Verified', value: s.verified, color: '16A34A' }, { label: 'Not found', value: s.failed, color: 'DC2626' },
    { label: 'Partly verified', value: s.partial, color: 'D97706' }, { label: 'Verify manually', value: s.manual, color: '64748B' }, { label: 'Could not check', value: s.error, color: 'CA8A04' },
  ];
  return (
    <>
      <div className="card glow" style={{ padding: 24 }}>
        <div className="score-wrap" style={{ flexWrap: 'wrap' }}>
          <ScoreRing value={s.score} label="Confirmed" />
          <div className="grow" style={{ minWidth: 300 }}>
            <div className="eyebrow">Post-deployment steps</div>
            <h2>{run.title}</h2>
            <div className="small muted" style={{ marginTop: 6 }}>{fmtDate(run.createdAt)} · {s.total} step{s.total === 1 ? '' : 's'} read from {run.fileName}</div>
            <p className="mt" style={{ maxWidth: 640 }}>
              <b style={{ color: 'var(--ok)' }}>{s.verified}</b> confirmed in the org
              {s.failed > 0 && <>, <b style={{ color: 'var(--bad)' }}>{s.failed}</b> not found</>}
              {s.needsManual > 0 && <>, and <b>{s.needsManual}</b> that a person still has to verify</>}.
              A step counts as verified only when Stratos found what it describes. Nothing is assumed.
            </p>
            <div className="row wrap mt"><ReportActions run={run} /></div>
          </div>
        </div>
        <div className="mt"><DonutLegend segments={segments} /></div>
        <div className="grid g4 mt2">
          <Stat label="Steps in the document" value={s.total} icon="layers" onClick={() => setFilter('all')} active={filter === 'all'} />
          <Stat label="Verified in the org" value={s.verified} tone="ok" icon="checkCircle" onClick={() => setFilter('verified')} active={filter === 'verified'} />
          <Stat label="Not found" value={s.failed} tone="bad" icon="xCircle" onClick={() => setFilter('failed')} active={filter === 'failed'} />
          <Stat label="Verify manually" value={s.needsManual} tone="warn" icon="hand" onClick={() => setFilter('manual')} active={filter === 'manual'} />
        </div>
      </div>

      {s.needsManual > 0 && (
        <Card className="mt" title="Why some steps need a person" subtitle="Stratos can look up components, settings and assignments. It cannot judge actions, approvals, data loads or anything that has to be tried by a user.">
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li><b>Verify manually</b>: nothing in the step could be looked up, for example a sign-off, a data load or a step with no component name. The reason is shown on the row.</li>
            <li><b>Partly verified</b>: some parts were confirmed and the rest need a person. Both are listed on the row.</li>
            <li><b>Could not check</b>: the lookup itself failed, for example the org does not support it or the connection dropped.</li>
          </ul>
        </Card>
      )}

      <div className="row wrap mt2" style={{ marginBottom: 12 }}>
        <div className="chip-filter grow">{FILTERS.map(([id, label]) => <button key={id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}<span className="n">{run.steps.filter((r) => inGroup(r, id)).length}</span></button>)}</div>
        <div className="search" style={{ width: 300 }}><Icon name="search" size={16} /><input className="input" placeholder="Filter steps…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th style={{ width: 44 }}>#</th><th style={{ width: 150 }}>Result</th><th>Step</th><th>What Stratos found in the org</th><th>Verify manually</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const look = LOOK[r.status] || LOOK.manual;
              return (
                <tr key={r.n}>
                  <td className="muted small">{r.n}</td>
                  <td><Badge tone={look.tone}><Icon name={look.icon} size={12} stroke={2.2} />{look.label}</Badge></td>
                  <td className="wrap-all">{r.text}{r.section && <div className="small faint">{r.section}{r.type ? ` · ${r.type}` : ''}</div>}</td>
                  <td className="wrap-all small">
                    {r.targets.length ? r.targets.map((t, i) => { const [ic, col] = mark(t); return <div key={i} style={{ display: 'flex', gap: 7, alignItems: 'flex-start', margin: '2px 0' }}><span style={{ color: col, flex: 'none', marginTop: 1 }}><Icon name={ic} size={14} /></span><span>{t.detail}</span></div>; }) : <span className="faint">Nothing could be looked up</span>}
                  </td>
                  <td className="wrap-all small" style={{ color: r.manualNote ? 'var(--warn)' : undefined }}>{r.manualNote || <span className="faint">-</span>}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 30 }}>No steps match the current filter.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
