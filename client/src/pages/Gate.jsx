import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, navigate, orgFacts, orgLabel, readFile, useJob } from '../lib.js';
import { Button, Card, Dropzone, Empty, Facts, Icon, IconTile, Num, OrgSelect, Tabs, ReportHero, Donut } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import ReportActions from '../components/ReportActions.jsx';
import JobPath from '../components/JobPath.jsx';

const PREVIEW = {
  id: 'preview', title: 'Ready when you are', status: 'idle', createdAt: null,
  steps: [['collect', 'Collect components'], ['validate', 'Validate in org'], ['pmd', 'PMD code scan'], ['tests', 'Run Apex tests'], ['coverage', 'Code coverage']].map(([id, label]) => ({ id, label, status: 'pending' })),
};
const STEP_TONE = { passed: 'ok', failed: 'bad', skipped: 'muted', warn: 'warn' };

export function GateResults({ run }) {
  const { setAiContext } = useApp();
  const s = run.summary;
  const cov = run.coverage;
  useEffect(() => {
    setAiContext(`Deployment gate for ${orgLabel(run.org)}: ${s.approved ? 'approved' : 'not approved'}. Coverage ${s.coverage ?? 'n/a'}% (bar ${s.threshold}%), ${s.testsRun} tests run, ${s.testsFailed} failed, ${s.componentErrors} component errors, PMD high ${s.pmdHigh ?? 'n/a'}. Reasons: ${run.reasons.join(' | ').slice(0, 900)}`);
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const fails = [...(run.validationFailures || []), ...(run.deployFailures || [])];
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <ReportHero
        title={run.title}
        actions={<ReportActions run={run} />}
        chart={s.coverage != null ? <Donut value={Math.round(s.coverage)} label="coverage" size={170} segments={[{ label: 'Covered', value: s.coverage, color: s.coverage >= s.threshold ? 'var(--ok)' : 'var(--bad)' }, { label: 'Not covered', value: Math.max(0, 100 - s.coverage), color: 'var(--track)' }]} /> : null}
        verdict={{ tone: s.approved ? 'ok' : 'bad', icon: s.approved ? 'award' : 'xCircle', text: s.approved ? 'Approved for deployment' : 'Not approved' }}
        facts={<Facts items={[
          ...orgFacts(run.org, 'Target '),
          { label: 'Package from', value: run.source },
          { label: 'Package format', value: run.format },
          { label: 'Tests run', value: run.testLevel },
          { label: 'Run on', value: fmtDate(run.createdAt) },
          { label: 'Took', value: `${(run.durationMs / 60000).toFixed(1)} min` },
        ]} />}
      >
        {run.reasons.length > 0 && <ul className="gate-reasons" style={{ gridColumn: '1 / -1' }}>{run.reasons.map((r) => <li key={r}><Icon name="alert" size={14} />{r}</li>)}</ul>}
      </ReportHero>
      <div className="grid g4">
        {[
          ['Components', s.components, 'layers', 'blue', run.format || ''],
          ['Code coverage', s.coverage ?? '-', 'gauge', s.coverage == null ? 'slate' : s.coverage >= s.threshold ? 'green' : 'rose', `bar ${s.threshold}%`],
          ['Apex tests', s.testsRun, 'flask', s.testsFailed ? 'rose' : 'green', `${s.testsFailed} failed`],
          ['PMD high', s.pmdHigh ?? '-', 'code', s.pmdHigh ? 'amber' : 'violet', s.pmdTotal == null ? 'not run' : `${s.pmdTotal} finding(s) in total`],
        ].map(([l, v, ic, hue, foot]) => (
          <div key={l} className={`kpi hue-${hue}`}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v} suffix={l === 'Code coverage' && v !== '-' ? '%' : ''} decimals={l === 'Code coverage' ? 1 : 0} /></div><div className="foot">{foot}</div></div>
        ))}
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Gate steps">
          {run.steps.map((x) => (
            <div key={x.id} className="gate-step">
              <span className={`tone-dot ${STEP_TONE[x.status] || 'muted'}`} />
              <div className="grow"><b>{x.label}</b><div className="small muted">{x.detail}</div></div>
              <span className={`pill ${x.status === 'passed' ? 'hue-green' : x.status === 'failed' ? 'hue-rose' : ''}`}>{x.status}</span>
            </div>
          ))}
          {run.pmdRunId && <Button size="sm" variant="ghost" icon="eye" className="mt" onClick={() => navigate(`/history/${run.pmdRunId}`)}>Open the PMD findings</Button>}
        </Card>
        <Card title="Coverage by class" subtitle={cov ? `${cov.overall}% overall against a ${cov.threshold}% bar` : 'No coverage was measured'}>
          {cov && cov.classes.length ? cov.classes.map((k) => (
            <div key={k.name} className={`hbar ${k.pct >= cov.threshold ? 'hue-green' : 'hue-rose'}`}>
              <span className="wrap-all mono small" title={`${k.type} ${k.name}`}>{k.name}</span>
              <span className="track cov-track" style={{ '--bar': `${cov.threshold}%` }}><i style={{ width: `${k.pct}%` }} /></span>
              <span className="n">{k.measured ? `${k.pct}%` : 'n/a'}</span>
            </div>
          )) : <Empty icon="gauge" title="Nothing to measure" text="The package has no Apex classes or triggers, or the tests did not run." />}
        </Card>
      </div>
      {fails.length > 0 && (
        <Card title={`Component errors (${fails.length})`}>
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table className="t"><thead><tr><th>Component</th><th>Line</th><th>Problem</th></tr></thead>
              <tbody>{fails.slice(0, 300).map((f, i) => <tr key={i} className="row-bad"><td className="mono small">{f.file && f.line ? <a className="code-link" href={`#/review/${run.id}/${encodeURIComponent(f.file)}/${f.line}`} title="Open the code with this line highlighted">{[f.type, f.name].filter(Boolean).join(' ')}</a> : [f.type, f.name].filter(Boolean).join(' ')}</td><td className="small">{f.file && f.line ? <a className="code-link line" href={`#/review/${run.id}/${encodeURIComponent(f.file)}/${f.line}`} title="Open the code with this line highlighted">{f.line}</a> : (f.line || '')}</td><td className="small">{f.problem}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      {run.testFailures && run.testFailures.length > 0 && (
        <Card title={`Failed tests (${run.testFailures.length})`}>
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table className="t"><thead><tr><th>Test</th><th>Message</th></tr></thead>
              <tbody>{run.testFailures.slice(0, 200).map((f, i) => <tr key={i} className="row-bad"><td className="mono small">{f.name}.{f.method}</td><td className="small">{f.message}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      <Card title={`Components (${run.components.length})`}>
        <div className="row wrap" style={{ gap: 6, maxHeight: 220, overflow: 'auto' }}>
          {run.components.slice(0, 600).map((c) => <span key={`${c.type}.${c.name}`} className="pill small" title={c.type}>{c.type} · {c.name}</span>)}
        </div>
      </Card>
    </div>
  );
}

export default function Gate() {
  const { toast } = useApp();
  const j = useJob('gate');
  const [target, setTarget] = useState('');
  const [source, setSource] = useState('zip');
  const [zip, setZip] = useState(null);
  const [sourceOrg, setSourceOrg] = useState('');
  const [manifest, setManifest] = useState(null);
  const [tests, setTests] = useState('');
  const [threshold, setThreshold] = useState(90);
  const [busy, setBusy] = useState('');
  const [run, setRun] = useState(null);
  const [fresh, setFresh] = useState(false);
  const job = fresh ? null : j.job;

  useEffect(() => {
    setRun(null);
    if (job && job.runId) api.get(`/api/runs/${job.runId}`).then(setRun).catch(() => setRun(null));
  }, [job && job.runId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = target && (source === 'zip' ? zip : sourceOrg && manifest);
  const start = async () => {
    setBusy('start');
    try {
      const body = { target, source, tests, threshold };
      if (source === 'zip') body.zip = await readFile(zip);
      else { body.sourceOrg = sourceOrg; body.manifest = await readFile(manifest); }
      await j.start('/api/gate', body);
      setFresh(false);
      toast('Deployment gate started. You can leave this page, it keeps running on the server.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const act = (k, fn) => async () => { setBusy(k); try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Deliver</div>
          <h1>Deployment gate</h1>
          <p>A go or no-go before a release. Stratos validates the package in your target org, scans the code with PMD, runs the Apex tests and checks coverage. It is approved only when every step passes. Nothing is deployed: every Salesforce call is check-only.</p>
        </div>
      </div>

      <JobPath job={job || PREVIEW} goal="Approved for deployment" busy={busy}
        onCancel={job && act('cancel', j.cancel)} onRetry={job && act('retry', j.retry)} onNew={job && (() => setFresh(true))} />

      {(!job || !j.live) && (
        <>
          <div className="grid g2 mt" style={{ alignItems: 'start' }}>
            <Card title="1. Where it will be deployed">
              <OrgSelect value={target} onChange={setTarget} label="Target org" exclude={source === 'org' ? sourceOrg : undefined} />
              <div className="field mt">
                <label>Coverage bar: {threshold}%</label>
                <input type="range" min={75} max={100} step={1} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
                <span className="small muted">Salesforce needs 75% to deploy. Stratos approves only at {threshold}% or above, measured on the classes and triggers in this package.</span>
              </div>
              <div className="field mt">
                <label>Test classes to run (optional)</label>
                <input className="input" placeholder="AccountServiceTest, CaseTriggerTest" value={tests} onChange={(e) => setTests(e.target.value)} />
                <span className="small muted">Leave empty to run the test classes found in the package, or the org's local tests when there are none.</span>
              </div>
            </Card>
            <Card title="2. What to validate" actions={<Tabs value={source} onChange={setSource} tabs={[{ id: 'zip', label: 'Upload zip', icon: 'upload' }, { id: 'org', label: 'From an org', icon: 'cloud' }]} />}>
              {source === 'zip' ? (
                <Dropzone accept=".zip" file={zip} onFile={setZip} title="Drop the package zip" hint="A Metadata API zip with package.xml, or a zip of your force-app folder" />
              ) : (
                <div className="col">
                  <OrgSelect value={sourceOrg} onChange={setSourceOrg} label="Source org" exclude={target} />
                  <Dropzone accept=".xml" file={manifest} onFile={setManifest} title="Drop the package.xml" hint="Stratos retrieves these components from the source org" />
                </div>
              )}
              <p className="small muted mt">Objects and fields in source format are not converted yet. Use a Metadata API zip or retrieve from an org for those.</p>
            </Card>
          </div>
          <div className="runbar">
            <IconTile icon="route" hue="teal" size={36} />
            <div className="grow small">
              <b>{target ? `Validate against ${target}` : 'Choose the target org'}</b> · {source === 'zip' ? (zip ? zip.name : 'no zip yet') : sourceOrg ? `from ${sourceOrg}${manifest ? ` using ${manifest.name}` : ''}` : 'no source org yet'} · coverage bar {threshold}%
              <div className="muted">Progress is saved on the server after every step. A refresh or a restart continues from where it was.</div>
            </div>
            <Button variant="primary" icon="play" loading={busy === 'start'} disabled={!ready} onClick={start}>Start gate</Button>
          </div>
        </>
      )}

      {run && run.kind === 'gate' && <Reveal className="mt" watch={run.id}><GateResults run={run} /></Reveal>}
    </>
  );
}
