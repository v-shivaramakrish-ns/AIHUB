import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, orgFacts, orgLabel, useStored } from '../lib.js';
import { Button, Card, ConnectGate, Donut, Facts, Icon, IconTile, OrgSelect, ScoreRing, StatusPill } from '../ui.jsx';
import ReportActions, { ShowResult } from '../components/ReportActions.jsx';

const CAT = { 'Code quality': ['code', 'violet'], Automation: ['zap', 'amber'], Security: ['lock', 'rose'], 'Users & licenses': ['users', 'blue'], 'Limits & storage': ['db', 'teal'], Operations: ['activity', 'green'] };
const ORDER = { fail: 0, warn: 1, error: 2, info: 3, ok: 4 };

export function HealthResults({ run }) {
  const { setAiContext, askAi } = useApp();
  const s = run.summary;
  const [show, setShow] = useState('issues');
  useEffect(() => {
    setAiContext(`Org health scan of ${orgLabel(run.org)}: score ${s.score}%. Findings: ${run.items.filter((i) => i.status === 'fail' || i.status === 'warn').map((i) => `${i.title}: ${i.value} (${i.status})`).join('; ')}`);
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const items = run.items.filter((i) => show === 'all' || i.status === 'fail' || i.status === 'warn' || i.status === 'error');

  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <Card>
        <div className="row wrap" style={{ gap: 22 }}>
          <Donut value={s.score} label="healthy" size={140} segments={[{ label: 'Healthy', value: s.ok, color: 'var(--ok)' }, { label: 'Review', value: s.warn, color: 'var(--warn)' }, { label: 'Action needed', value: s.fail, color: 'var(--bad)' }, { label: 'Info / not checked', value: (s.info || 0) + (s.error || 0), color: 'var(--manual)' }]} />
          <div className="grow">
            <h2>{run.title}</h2>
            <Facts items={[
              ...orgFacts(run.org),
              { label: 'API version', value: run.apiVersion },
              { label: 'Salesforce calls made', value: run.apiCalls },
              { label: 'Run on', value: fmtDate(run.createdAt) },
              { label: 'Took', value: `${(run.durationMs / 1000).toFixed(1)} s` },
            ]} />
            <div className="row wrap mt">
              <span className="pill hue-green"><Icon name="checkCircle" size={13} />{s.ok} healthy</span>
              <span className="pill hue-amber"><Icon name="alert" size={13} />{s.warn} to review</span>
              <span className="pill hue-rose"><Icon name="xCircle" size={13} />{s.fail} need action</span>
              {s.error > 0 && <span className="pill"><Icon name="info" size={13} />{s.error} not checked</span>}
            </div>
          </div>
          <ReportActions run={run} />
        </div>
      </Card>
      <div className="grid g3">
        {run.categories.map((c) => {
          const [icon, hue] = CAT[c.name] || ['layers', 'blue'];
          return (
            <div key={c.name} className={`kpi hue-${hue}`}>
              <div className="top"><IconTile icon={icon} hue={hue} size={34} /><span className="lbl grow">{c.name}</span>{c.score == null ? <b className="muted">n/a</b> : <ScoreRing value={c.score} size={46} stroke={5} label="" />}</div>
              <div className="foot">{c.fail ? `${c.fail} need action · ` : ''}{c.warn ? `${c.warn} to review · ` : ''}{c.total} checks</div>
            </div>
          );
        })}
      </div>
      <Card title="Findings" actions={<div className="seg">{[['issues', 'Issues'], ['all', 'All checks']].map(([id, l]) => <button key={id} className={show === id ? 'on' : ''} onClick={() => setShow(id)}>{l}</button>)}</div>} className="list-card">
        <div>
          {[...items].sort((a, b) => ORDER[a.status] - ORDER[b.status]).map((i) => (
            <div key={i.id} className="health-item">
              <IconTile icon={(CAT[i.category] || ['layers'])[0]} hue={i.status === 'fail' ? 'rose' : i.status === 'warn' ? 'amber' : i.status === 'ok' ? 'green' : 'slate'} size={36} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 8 }}><b>{i.title}</b><StatusPill status={i.status === 'ok' ? 'pass' : i.status === 'info' ? 'manual' : i.status} /><span className="faint small">{i.category} · {i.severity} impact</span></div>
                <div className="small muted" style={{ marginTop: 3 }}>{i.detail}</div>
                {i.fix && i.status !== 'ok' && <div className="small" style={{ marginTop: 5 }}><Icon name="wrench" size={12} /> {i.fix}</div>}
              </div>
              <div className="col" style={{ alignItems: 'flex-end', gap: 6 }}>
                <span className="val">{i.value}</span>
                {(i.status === 'fail' || i.status === 'warn') && <button className="btn ghost sm" onClick={() => askAi(`Our Salesforce org health scan flagged "${i.title}": ${i.value}. ${i.detail} Give a short remediation plan with effort and risks.`)}><Icon name="sparkles" size={13} />Ask AI</button>}
              </div>
            </div>
          ))}
          {!items.length && <div className="health-item"><IconTile icon="checkCircle" hue="green" size={36} /><div><b>No issues found</b><div className="small muted">Switch to “All checks” to see every result.</div></div></div>}
        </div>
      </Card>
    </div>
  );
}

export default function OrgHealth() {
  const { org: defaultOrg, toast, connectedOrgs, orgsLoading } = useApp();
  const [org, setOrg] = useState(defaultOrg || '');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(null);
  const [lastId, setLastId] = useStored('hub.lastHealth', '');
  const start = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/tools/health/run', { org });
      setRun(r);
      setLastId(r.id);
      toast(`Health score ${r.summary.score}%`, r.summary.score >= 80 ? 'ok' : 'warn');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>Org health</h1>
          <p>An architect's review in one click. It scores test coverage, hard-coded IDs, legacy Workflow and Process Builder, trigger patterns, Security Health Check, admin access, idle licenses, storage and failing jobs. It only reads from the org and uses about 20 API calls.</p>
        </div>
        {lastId && <ShowResult runId={run ? run.id : lastId} label={run ? 'Show result' : 'Show last result'} />}
      </div>
      {!orgsLoading && !connectedOrgs.length && <div style={{ marginBottom: 'var(--gap)' }}><ConnectGate kind="orgs" /></div>}
      <Card>
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <OrgSelect value={org} onChange={setOrg} />
          <div className="grow" />
          <Button variant="primary" icon="activity" loading={busy} disabled={!org} onClick={start}>Run health scan</Button>
        </div>
        <div className="row wrap mt">{Object.entries(CAT).map(([n, [ic, hue]]) => <span key={n} className={`pill hue-${hue}`}><Icon name={ic} size={13} />{n}</span>)}</div>
      </Card>
      {run && <div className="mt"><HealthResults run={run} /></div>}
    </>
  );
}
