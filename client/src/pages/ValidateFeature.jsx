import { Fragment, useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, downloadUrl, fmtDate, orgFacts, orgLabel, readFile, useJob } from '../lib.js';
import { Button, Card, Donut, DonutLegend, Dropzone, Empty, Facts, Icon, IconTile, Num, OrgSelect, SearchBox, Tabs, matches } from '../ui.jsx';
import { Attention } from '../ui.jsx';
import ReportActions from '../components/ReportActions.jsx';
import JobPath from '../components/JobPath.jsx';

const PREVIEW = {
  id: 'preview', title: 'Choose an org and the test cases', status: 'idle',
  steps: [['read', 'Read test cases'], ['context', 'Connect as the user'], ['plan', 'Plan checks with Cursor'], ['run', 'Run checks in the org'], ['judge', 'Judge results with Cursor'], ['advise', 'AI recommendations']].map(([id, label]) => ({ id, label, status: 'pending' })),
};
const VERDICT = { passed: { label: 'Passed', hue: 'hue-green', icon: 'checkCircle' }, failed: { label: 'Failed', hue: 'hue-rose', icon: 'xCircle' }, blocked: { label: 'Needs manual run', hue: 'hue-amber', icon: 'hand' } };
const PRIO_HUE = { High: 'rose', Medium: 'amber', Low: 'blue' };
const fromParam = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('from') || '';

export function ValidationResults({ run }) {
  const { toast, setAiContext, askAi } = useApp();
  const s = run.summary;
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(null);
  useEffect(() => {
    setAiContext(`Feature validation in ${orgLabel(run.org)} as ${run.runAs ? run.runAs.Name : ''}: ${s.passed}/${s.total} passed, ${s.failed} failed, ${s.blocked} need a manual run. Failed: ${run.rows.filter((r) => r.status === 'failed').map((r) => `${r.id} ${r.title}: ${r.missing}`).join(' | ').slice(0, 1200)}`);
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const [q, setQ] = useState('');
  const rows = useMemo(() => run.rows.filter((r) => (filter === 'all' || r.status === filter) && matches(q, r.id, r.title, r.missing, r.status)), [run, filter, q]);
  const segs = [{ label: 'Passed', value: s.passed, color: '16A34A' }, { label: 'Failed', value: s.failed, color: 'DC2626' }, { label: 'Needs manual run', value: s.blocked, color: 'D97706' }];
  const failed = run.rows.filter((r) => r.status === 'failed');
  const excel = async () => { try { await downloadUrl(`/api/runs/${run.id}/export.xlsx`); toast('Excel workbook downloaded', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <Card>
        <div className="row wrap" style={{ gap: 18 }}>
          <span className={`gate-verdict ${!s.failed && !s.blocked ? 'ok' : s.failed ? 'bad' : 'warn'}`}><Icon name={!s.failed && !s.blocked ? 'award' : 'alert'} size={20} />{!s.failed && !s.blocked ? 'Feature validated' : `${s.passed} of ${s.total} passed`}</span>
          <div className="grow">
            <h2>{run.title}</h2>
            <Facts items={[
              ...orgFacts(run.org),
              { label: 'Checked as user', value: run.runAs ? `${run.runAs.Name} (${run.runAs.profile || 'no profile'})` : 'n/a' },
              { label: 'Checks made in the org', value: s.checks },
              { label: 'Run on', value: fmtDate(run.createdAt) },
            ]} />
          </div>
          <Button variant="primary" icon="download" onClick={excel}>Excel</Button>
          <ReportActions run={run} />
        </div>
        <div className="donut-wrap mt">
          <Donut segments={segs} value={s.score} label="passed" size={150} />
          <DonutLegend segments={segs} />
          {run.advice && run.advice.summary && (
            <div className="col ai-summary" style={{ gap: 6, maxWidth: 520 }}>
              <div className="small row" style={{ gap: 6 }}><Icon name="sparkles" size={14} /><b>Cursor's summary</b></div>
              <div className="small">{run.advice.summary}</div>
            </div>
          )}
        </div>
      </Card>
      <Attention okText="Every test case passed in the org."
        items={[
          s.failed > 0 && { tone: 'bad', text: `${s.failed} test case(s) failed. ${failed.slice(0, 2).map((r) => `${r.id}: ${r.missing || r.reason || r.title}`).join(' · ')}`, action: { label: 'Show failed', onClick: () => setFilter('failed') } },
          s.blocked > 0 && { tone: 'warn', text: `${s.blocked} test case(s) need a manual run. Stratos could not check them automatically.`, action: { label: 'Show them', onClick: () => setFilter('blocked') } },
        ]} />
      <div className="grid g4">
        {[['Test cases', s.total, 'clipboard', 'blue', 'all'], ['Passed', s.passed, 'checkCircle', 'green', 'passed'], ['Failed', s.failed, 'xCircle', 'rose', 'failed'], ['Needs manual run', s.blocked, 'hand', 'amber', 'blocked']].map(([l, v, ic, hue, f]) => (
          <div key={l} className={`kpi hue-${hue} click ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v} /></div><div className="foot">{f === 'all' ? `${s.score}% passed` : 'click to filter'}</div></div>
        ))}
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="What is missing" subtitle="From the failed test cases">
          {failed.length ? failed.map((r) => (
            <div key={r.id} className="gate-step">
              <span className="tone-dot bad" />
              <div className="grow"><b>{r.id} · {r.title}</b><div className="small">{r.missing || r.reason}</div>{r.fix && <div className="small muted"><b>Fix.</b> {r.fix}</div>}</div>
              <button className="btn ghost sm" title="Ask AI how to fix" onClick={() => askAi(`In Salesforce org ${orgLabel(run.org)}, test case "${r.title}" failed. Missing: ${r.missing}. Suggested fix: ${r.fix}. Give exact setup steps to fix it.`)}><Icon name="sparkles" size={13} /></button>
            </div>
          )) : <Empty icon="checkCircle" title="Nothing is missing" text="No test case failed." />}
        </Card>
        <Card title="AI recommendations" subtitle="Cursor's advice for this feature as a whole">
          {run.advice && run.advice.recommendations.length ? run.advice.recommendations.map((r, i) => (
            <div key={i} className="rec">
              <IconTile icon="sparkles" hue={PRIO_HUE[r.priority] || 'blue'} size={30} />
              <div className="grow"><div className="row" style={{ gap: 8 }}><b className="grow">{r.title}</b><span className={`pill small hue-${PRIO_HUE[r.priority] || 'blue'}`}>{r.priority}</span></div><div className="small muted">{r.detail}</div></div>
            </div>
          )) : <Empty icon="sparkles" title="No recommendations" />}
        </Card>
      </div>
      <Card title={`Results (${rows.length})`} actions={<><SearchBox value={q} onChange={setQ} placeholder="Search test cases" width={220} shown={rows.length} total={run.rows.length} /><Tabs value={filter} onChange={setFilter} tabs={[{ id: 'all', label: 'All', count: s.total }, { id: 'passed', label: 'Passed', count: s.passed }, { id: 'failed', label: 'Failed', count: s.failed }, { id: 'blocked', label: 'Manual', count: s.blocked }]} /></>}>
        {!rows.length ? <Empty icon="search" title="Nothing here" /> : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>ID</th><th>Test case</th><th>Result</th><th>Why</th><th>Evidence</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.id}>
                    <tr className={r.status === 'failed' ? 'row-bad' : r.status === 'blocked' ? 'row-warn' : ''} style={{ cursor: 'pointer' }} onClick={() => setOpen(open === r.id ? null : r.id)}>
                      <td className="mono small">{r.id}</td>
                      <td><b>{r.title}</b>{r.persona && <div className="faint small">as {r.persona}</div>}</td>
                      <td><span className={`pill small ${VERDICT[r.status].hue}`}><Icon name={VERDICT[r.status].icon} size={13} />{VERDICT[r.status].label}</span>{r.confidence && <div className="faint small">{r.confidence} confidence</div>}</td>
                      <td className="small">{r.reason}</td>
                      <td className="small">{r.checks.length ? `${r.checks.filter((c) => c.ok).length} of ${r.checks.length} confirmed` : 'no automatic check'}</td>
                    </tr>
                    {open === r.id && (
                      <tr className="tc-detail"><td />
                        <td colSpan={4}>
                          {r.why && <div className="small muted">{r.why}</div>}
                          <ul className="uat-checks">{r.checks.map((c, i) => <li key={i} className={c.ok ? 'ok' : 'bad'}><Icon name={c.ok ? 'check' : 'x'} size={13} stroke={2.6} /><b>{c.label}</b><span className="small muted">{c.result}</span></li>)}</ul>
                          {r.missing && <div className="small"><b>Missing.</b> {r.missing}</div>}
                          {r.fix && <div className="small"><b>Fix.</b> {r.fix}</div>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function ValidateFeature() {
  const { toast } = useApp();
  const j = useJob('uat');
  const [org, setOrg] = useState('');
  const [runAs, setRunAs] = useState('');
  const [mode, setMode] = useState(fromParam() ? 'run' : 'upload');
  const [file, setFile] = useState(null);
  const [fromRun, setFromRun] = useState(fromParam());
  const [runs, setRuns] = useState([]);
  const [busy, setBusy] = useState('');
  const [run, setRun] = useState(null);
  const [fresh, setFresh] = useState(!!fromParam());
  const job = fresh ? null : j.job;

  useEffect(() => { api.get('/api/runs').then((r) => setRuns(r.filter((x) => x.kind === 'testcases'))).catch(() => setRuns([])); }, []);
  useEffect(() => {
    setRun(null);
    if (job && job.runId) api.get(`/api/runs/${job.runId}`).then(setRun).catch(() => setRun(null));
  }, [job && job.runId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = org && (mode === 'upload' ? file : fromRun);
  const start = async () => {
    setBusy('start');
    try {
      const body = { org, runAs: runAs.trim() || null };
      if (mode === 'upload') body.cases = await readFile(file); else body.fromRun = fromRun;
      await j.start('/api/qa/validate', body);
      setFresh(false);
      toast('Validation started. It keeps running on the server if you leave.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const act = (k, fn) => async () => { setBusy(k); try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Quality</div>
          <h1>Validate a feature</h1>
          <p>Upload test cases and Stratos checks them in the org as a specific user. Cursor plans read-only checks for each case, Stratos runs them, then Cursor judges every case and recommends what to fix.</p>
        </div>
      </div>

      <JobPath job={job || PREVIEW} goal="Feature validated" busy={busy}
        onCancel={job && act('cancel', j.cancel)} onRetry={job && act('retry', j.retry)} onNew={job && (() => setFresh(true))} />

      {(!job || !j.live) && (
        <>
          <div className="grid g2 mt" style={{ alignItems: 'start' }}>
            <Card title="1. Org and user">
              <OrgSelect value={org} onChange={setOrg} label="Org to validate in" />
              <div className="field mt">
                <label>Run as (username, optional)</label>
                <input className="input" placeholder="qa.user@company.com.uat" value={runAs} onChange={(e) => setRunAs(e.target.value)} />
                <span className="small muted">Access checks use this user's profile, role and permission sets. Empty means the user you connected the org with.</span>
              </div>
            </Card>
            <Card title="2. Test cases" actions={<Tabs value={mode} onChange={setMode} tabs={[{ id: 'upload', label: 'Upload', icon: 'upload' }, { id: 'run', label: 'From Stratos', icon: 'clipboard', count: runs.length }]} />}>
              {mode === 'upload' ? (
                <Dropzone accept=".xlsx,.csv" file={file} onFile={setFile} title="Drop the test case sheet" hint="Excel or CSV with a header row: ID, Title, Steps, Expected result (the Test cases export works as is)" />
              ) : runs.length ? (
                <div className="field">
                  <label>Test case run</label>
                  <select className="select" value={fromRun} onChange={(e) => setFromRun(e.target.value)}>
                    <option value="">Choose test cases written by Stratos</option>
                    {runs.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.summary.total} cases · {fmtDate(r.createdAt)}</option>)}
                  </select>
                </div>
              ) : <Empty icon="clipboard" title="No test cases yet" text="Write some from a Jira story first, or upload a sheet." action={<a className="btn" href="#/quality/testcases">Test Case Generator</a>} />}
              <p className="small muted mt">Stratos reads the org but never changes it. Cases that can only be proven by clicking through the UI are marked as needing a manual run.</p>
            </Card>
          </div>
          <div className="runbar">
            <IconTile icon="userCheck" hue="green" size={36} />
            <div className="grow small">
              <b>{org ? `Validate in ${org}` : 'Choose the org'}</b> · {runAs ? `as ${runAs}` : 'as the connected user'} · {mode === 'upload' ? (file ? file.name : 'no sheet yet') : fromRun ? 'test cases from Stratos' : 'no test cases chosen'}
              <div className="muted">Uses your Cursor sign-in. Progress is saved on the server after every step.</div>
            </div>
            <Button variant="primary" icon="play" loading={busy === 'start'} disabled={!ready} onClick={start}>Validate</Button>
          </div>
        </>
      )}

      {run && run.kind === 'uat' && <div className="mt"><ValidationResults run={run} /></div>}
    </>
  );
}
