import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, navigate, orgFacts, orgLabel } from '../lib.js';
import { Button, Card, Empty, Facts, Icon, IconTile, Modal, OrgSelect, SearchBox, matches, Attention } from '../ui.jsx';
import ReportActions from './ReportActions.jsx';
import '../pages/tools.css';

/**
 * "Deploy to org" for any files Stratos changed. Asks for the org, shows exactly what will be deployed where (with the
 * username and whether it is production), and starts the deployment only after the person confirms. The deployment
 * runs on the server; a notification says when it is done.
 */
export default function DeployToOrg({ files, label, sourceRunId, size = 'sm', variant = 'primary' }) {
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [org, setOrg] = useState('');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tests, setTests] = useState(false);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const [cq, setCq] = useState('');

  useEffect(() => {
    setPreview(null);
    if (!org || !open) return;
    setLoading(true);
    api.post('/api/org-deploy/preview', { org, paths: files.map((f) => f.path) }).then(setPreview).catch((e) => toast(e.message, 'bad')).finally(() => setLoading(false));
  }, [org, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!job || !['running', 'waiting'].includes(job.status)) return undefined;
    const t = setTimeout(() => api.get(`/api/jobs/${job.id}`).then(setJob).catch(() => {}), 2500);
    return () => clearTimeout(t);
  }, [job]);

  const close = () => { setOpen(false); setJob(null); setOrg(''); setPreview(null); setTests(false); setCq(''); };
  const deploy = async () => {
    setBusy(true);
    try {
      const j = await api.post('/api/org-deploy', { org, files, confirm: preview.username, testLevel: tests ? 'RunLocalTests' : 'NoTestRun', label, sourceRunId });
      setJob(j);
      toast(`Deployment to ${preview.username} started. You will be notified once the changes are deployed.`, 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const step = job && job.steps.find((s) => s.status === 'running');
  const done = job && job.status === 'done';

  return (
    <>
      <Button size={size} variant={variant} icon="rocket" disabled={!files.length} onClick={() => setOpen(true)}>Deploy to org</Button>
      {open && (
        <Modal title={job ? 'Deployment' : 'Deploy to an org'} onClose={close} footer={job ? (
          <>{done && job.runId && <Button icon="eye" onClick={() => { close(); navigate(`/history/${job.runId}`); }}>Open the result</Button>}<Button variant="primary" onClick={close}>Close</Button></>
        ) : (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" icon="rocket" loading={busy} disabled={!preview} onClick={deploy}>{preview ? `Deploy ${preview.components.length} component(s) to ${preview.username}` : 'Deploy'}</Button>
          </>
        )}>
          {!job ? (
            <div className="col" style={{ gap: 12, minWidth: 'min(560px, 80vw)' }}>
              <OrgSelect value={org} onChange={setOrg} label="Org to deploy to" />
              {loading && <div className="small muted">Checking the org…</div>}
              {preview && (
                <>
                  <div className={`deploy-confirm ${preview.isSandbox ? '' : 'prod'}`}>
                    <Icon name={preview.isSandbox ? 'info' : 'alert'} size={18} />
                    <div>
                      <b>These components will be deployed to this org</b>
                      <div className="small">Username <span className="mono">{preview.username}</span>{preview.alias ? ` (${preview.alias})` : ''} · {preview.name} · {preview.isSandbox ? 'Sandbox' : <b>Production</b>}{preview.edition ? ` · ${preview.edition}` : ''}</div>
                    </div>
                  </div>
                  {preview.components.length > 6 && <SearchBox value={cq} onChange={setCq} placeholder="Search the components" width="100%" shown={preview.components.filter((c) => matches(cq, c.type, c.name)).length} total={preview.components.length} />}
                  <div className="table-wrap" style={{ maxHeight: 220 }}>
                    <table className="t"><thead><tr><th>Type</th><th>Component</th></tr></thead>
                      <tbody>{preview.components.filter((c) => matches(cq, c.type, c.name)).map((c) => <tr key={`${c.type}.${c.name}`}><td className="small">{c.type}</td><td className="mono small">{c.name}</td></tr>)}</tbody>
                    </table>
                  </div>
                  {preview.isSandbox ? (
                    <label className={`opt ${tests ? 'on' : ''}`}><input type="checkbox" checked={tests} onChange={(e) => setTests(e.target.checked)} /><span>Run the org&apos;s local Apex tests too<div className="faint small">Off: deploy without tests, which sandboxes allow</div></span></label>
                  ) : <p className="small"><Icon name="flask" size={13} /> Production requires tests, so all local Apex tests run. If a test fails, Salesforce rolls the whole deployment back.</p>}
                  <p className="small muted">This saves the changes in the org (it is not a validation). Salesforce rolls back everything if any component fails. You will get a notification when it finishes.</p>
                </>
              )}
            </div>
          ) : (
            <div className="col" style={{ gap: 10, minWidth: 'min(520px, 80vw)' }}>
              <div className={`deploy-confirm ${done ? (job.outcome && job.outcome.tone === 'bad' ? 'prod' : 'ok') : ''}`}>
                <Icon name={done ? (job.outcome && job.outcome.tone === 'bad' ? 'xCircle' : 'checkCircle') : 'clock'} size={18} />
                <div>
                  <b>{done ? (job.outcome ? job.outcome.label : 'Finished') : job.status === 'failed' ? 'Could not finish' : 'Deploying…'}</b>
                  <div className="small">{done ? job.outcome && job.outcome.text : step ? `${step.label}${step.detail ? `: ${step.detail}` : ''}` : 'Starting'}</div>
                </div>
              </div>
              {!done && <p className="small muted">You can close this window. The deployment keeps running and you will be notified once the changes are deployed.</p>}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

export function OrgDeployResults({ run }) {
  const s = run.summary;
  const [q, setQ] = useState('');
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <Card>
        <div className="row wrap" style={{ gap: 18 }}>
          <IconTile icon={s.success ? 'checkCircle' : 'xCircle'} hue={s.success ? 'green' : 'rose'} size={46} />
          <div className="grow">
            <h2>{run.title}</h2>
            <Facts items={[
              ...orgFacts(run.org),
              { label: 'Org type', value: run.production ? 'Production' : 'Sandbox' },
              { label: 'Tests run', value: run.testLevel },
              { label: 'Deployment ID', value: run.deployId, mono: true, copy: true, title: 'The Salesforce deployment id. Find it in Setup > Deployment Status.' },
              { label: 'Run on', value: fmtDate(run.createdAt) },
            ]} />
          </div>
          <ReportActions run={run} />
        </div>
        <p className="mt">{s.success ? `${s.components} component(s) are deployed.` : `Not deployed. ${run.errorMessage || ''} Salesforce rolled the deployment back, so nothing was changed.`}</p>
        {run.sourceRunId && <Button size="sm" variant="ghost" icon="eye" onClick={() => navigate(`/history/${run.sourceRunId}`)}>Open the review these fixes came from</Button>}
      </Card>
      <Attention okText={`Deployed. ${s.components} component(s) are now in the org.`}
        items={[
          !s.success && { tone: 'bad', text: `Not deployed. ${run.errorMessage || 'Salesforce rolled everything back, so the org is unchanged.'}` },
          run.failures.length > 0 && { tone: 'bad', text: `${run.failures.length} component error(s). The first: ${[run.failures[0].name, run.failures[0].problem].filter(Boolean).join(': ')}` },
          run.tests && run.tests.failed > 0 && { tone: 'bad', text: `${run.tests.failed} Apex test(s) failed out of ${run.tests.run}.` },
        ]} />
      <Card title={`Components (${run.components.length})`} actions={run.components.length > 8 ? <SearchBox value={q} onChange={setQ} placeholder="Search components" width={220} shown={run.components.filter((c) => matches(q, c.type, c.name)).length} total={run.components.length} /> : null}>
        {run.components.length ? <div className="row wrap" style={{ gap: 6 }}>{run.components.filter((c) => matches(q, c.type, c.name)).map((c) => <span key={`${c.type}.${c.name}`} className="pill small">{c.type} · {c.name}</span>)}</div> : <Empty icon="layers" title="No components" />}
      </Card>
      {run.failures.length > 0 && (
        <Card title={`Errors (${run.failures.length})`}>
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table className="t"><thead><tr><th>Component</th><th>Line</th><th>Problem</th></tr></thead>
              <tbody>{run.failures.map((f, i) => <tr key={i} className="row-bad"><td className="mono small">{f.file && f.line ? <a className="code-link" href={`#/review/${run.id}/${encodeURIComponent(f.file)}/${f.line}`} title="Open the code with this line highlighted">{[f.type, f.name].filter(Boolean).join(' ')}</a> : [f.type, f.name].filter(Boolean).join(' ')}</td><td className="small">{f.file && f.line ? <a className="code-link line" href={`#/review/${run.id}/${encodeURIComponent(f.file)}/${f.line}`} title="Open the code with this line highlighted">{f.line}</a> : (f.line || '')}</td><td className="small">{f.problem}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      {run.tests && run.tests.run > 0 && <Card title="Apex tests"><p className="small">{run.tests.run} test(s) ran, {run.tests.failed} failed.</p></Card>}
    </div>
  );
}
