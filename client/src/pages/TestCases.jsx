import { Fragment, useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, downloadUrl, fmtDate, navigate, useJob } from '../lib.js';
import { Button, Card, Donut, DonutLegend, Empty, IconTile, Loading, Num, OrgSelect, SearchBox, Tabs } from '../ui.jsx';
import ReportActions from '../components/ReportActions.jsx';
import JobPath from '../components/JobPath.jsx';

const PREVIEW = {
  id: 'preview', title: 'Pick a Jira story or paste one', status: 'idle',
  steps: [['story', 'Read the story'], ['org', 'Look at the org'], ['write', 'Write test cases with Cursor']].map(([id, label]) => ({ id, label, status: 'pending' })),
};
const TYPE_HEX = { Positive: '16A34A', Negative: 'DC2626', Boundary: 'D97706', Security: '7C3AED', Other: '64748B' };
const PRIO_HUE = { High: 'hue-rose', Medium: 'hue-amber', Low: '' };

export function JiraConnect({ onChange }) {
  const { toast } = useApp();
  const [conf, setConf] = useState(null);
  const [form, setForm] = useState({ base: '', authType: 'cloud', email: '', token: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/api/jira').then(setConf).catch(() => setConf({ connected: false })); }, []);
  useEffect(() => { if (conf && onChange) onChange(conf); }, [conf]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const connect = async () => {
    setBusy(true);
    try { const r = await api.post('/api/jira', form); setConf(r); setForm({ ...form, token: '' }); toast(`Jira connected${r.displayName ? ` as ${r.displayName}` : ''}`, 'ok'); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const disconnect = async () => { try { setConf(await api.del('/api/jira')); toast('Jira disconnected'); } catch (e) { toast(e.message, 'bad'); } };
  if (!conf) return <Card><Loading text="Checking Jira…" /></Card>;
  if (conf.connected) {
    return (
      <Card>
        <div className="row">
          <IconTile icon="grid" hue="blue" />
          <div className="grow"><b>Jira connected</b><div className="small muted">{conf.base}{conf.displayName ? ` · ${conf.displayName}` : ''} · {conf.authType === 'server' ? 'personal access token' : 'API token'}, encrypted on the server</div></div>
          <Button variant="ghost" icon="unplug" onClick={disconnect}>Disconnect</Button>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Connect Jira" subtitle="Your token is encrypted and saved only in your own Stratos workspace" actions={<Tabs value={form.authType} onChange={(v) => setForm({ ...form, authType: v })} tabs={[{ id: 'cloud', label: 'Jira Cloud' }, { id: 'server', label: 'Server / Data Center' }]} />}>
      <div className="grid g2">
        <div className="field"><label>Jira address</label><input className="input" placeholder="https://yourcompany.atlassian.net" value={form.base} onChange={set('base')} /></div>
        {form.authType === 'cloud' && <div className="field"><label>Jira email</label><input className="input" placeholder="you@company.com" value={form.email} onChange={set('email')} /></div>}
        <div className="field"><label>{form.authType === 'cloud' ? 'API token' : 'Personal access token'}</label><input className="input" type="password" autoComplete="off" value={form.token} onChange={set('token')} /></div>
      </div>
      <div className="row mt">
        <span className="small muted grow">{form.authType === 'cloud' ? 'Create an API token at id.atlassian.com, Security, API tokens.' : 'Create a personal access token from your Jira profile.'} Stratos only reads issues.</span>
        <Button variant="primary" icon="plug" loading={busy} disabled={!form.base || !form.token} onClick={connect}>Connect</Button>
      </div>
    </Card>
  );
}

export function TestCaseResults({ run }) {
  const { toast, setAiContext } = useApp();
  const s = run.summary;
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    setAiContext(`Test cases for ${run.story.key || ''} ${run.story.title}: ${s.total} cases. ${run.coverage || ''}`.slice(0, 1500));
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const rows = useMemo(() => run.testCases.filter((t) => !q || `${t.id} ${t.title} ${t.area} ${t.type}`.toLowerCase().includes(q.toLowerCase())), [run, q]);
  const segs = ['Positive', 'Negative', 'Boundary', 'Security'].map((k) => ({ label: k, value: s[k.toLowerCase()], color: TYPE_HEX[k] })).concat([{ label: 'Other', value: s.other, color: TYPE_HEX.Other }]);
  const excel = async () => { try { await downloadUrl(`/api/runs/${run.id}/export.xlsx`); toast('Excel workbook downloaded', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <Card>
        <div className="row wrap" style={{ gap: 18 }}>
          <IconTile icon="clipboard" hue="blue" size={48} />
          <div className="grow">
            <h2>{run.title}</h2>
            <div className="small muted">{fmtDate(run.createdAt)}{run.story.url ? <> · <a href={run.story.url} target="_blank" rel="noreferrer">Open in Jira</a></> : ''}{run.story.status ? ` · ${run.story.status}` : ''}</div>
          </div>
          <Button variant="primary" icon="download" onClick={excel}>Excel</Button>
          <ReportActions run={run} />
          <Button icon="userCheck" onClick={() => navigate(`/quality/validate?from=${run.id}`)}>Validate in an org</Button>
        </div>
        <div className="donut-wrap mt">
          <Donut segments={segs} value={100} label="written" size={140} />
          <DonutLegend segments={segs} />
          <div className="col" style={{ gap: 6, minWidth: 200, maxWidth: 520 }}>
            <div className="small muted">What is covered</div>
            <div className="small">{run.coverage || 'No summary.'}</div>
          </div>
        </div>
      </Card>
      <div className="grid g4">
        {[['Test cases', s.total, 'clipboard', 'blue'], ['High priority', s.high, 'flag', 'rose'], ['Negative and boundary', s.negative + s.boundary, 'alert', 'amber'], ['Security', s.security, 'lock', 'violet']].map(([l, v, ic, hue]) => (
          <div key={l} className={`kpi hue-${hue}`}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v} /></div></div>
        ))}
      </div>
      <Card title={`Test cases (${rows.length})`} actions={<SearchBox value={q} onChange={setQ} placeholder="Search test cases" width={260} shown={rows.length} total={run.testCases.length} />}>
        {!rows.length ? <Empty icon="search" title="Nothing matches" /> : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>ID</th><th>Test case</th><th>Type</th><th>Priority</th><th>Run as</th><th>Expected result</th></tr></thead>
              <tbody>
                {rows.map((t) => (
                  <Fragment key={t.id}>
                    <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(open === t.id ? null : t.id)}>
                      <td className="mono small">{t.id}</td>
                      <td><b>{t.title}</b>{t.area && <div className="faint small">{t.area}</div>}</td>
                      <td><span className="pill small" style={{ color: `#${TYPE_HEX[t.type] || TYPE_HEX.Other}` }}>{t.type}</span></td>
                      <td><span className={`pill small ${PRIO_HUE[t.priority] || ''}`}>{t.priority}</span></td>
                      <td className="small">{t.persona}</td>
                      <td className="small">{t.expected}</td>
                    </tr>
                    {open === t.id && (
                      <tr className="tc-detail"><td />
                        <td colSpan={5}>
                          {t.preconditions && <div className="small"><b>Preconditions.</b> {t.preconditions}</div>}
                          <ol className="small tc-steps">{t.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
                          <div className="small faint">Automatable: {t.automatable || 'n/a'}</div>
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

export default function TestCases() {
  const { toast } = useApp();
  const j = useJob('testcases');
  const [jira, setJira] = useState(null);
  const [mode, setMode] = useState('jira');
  const [key, setKey] = useState('');
  const [issue, setIssue] = useState(null);
  const [story, setStory] = useState({ title: '', text: '' });
  const [org, setOrg] = useState('');
  const [count, setCount] = useState(12);
  const [focus, setFocus] = useState('');
  const [busy, setBusy] = useState('');
  const [run, setRun] = useState(null);
  const [fresh, setFresh] = useState(false);
  const job = fresh ? null : j.job;

  useEffect(() => { if (jira && !jira.connected) setMode('paste'); }, [jira]);
  useEffect(() => {
    setRun(null);
    if (job && job.runId) api.get(`/api/runs/${job.runId}`).then(setRun).catch(() => setRun(null));
  }, [job && job.runId]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = async () => {
    setBusy('preview'); setIssue(null);
    try { setIssue(await api.get(`/api/jira/issue/${encodeURIComponent(key.trim())}`)); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const ready = mode === 'jira' ? /^[A-Za-z][A-Za-z0-9_]+-\d+$/.test(key.trim()) && jira && jira.connected : story.text.trim().length > 20;
  const start = async () => {
    setBusy('start');
    try {
      await j.start('/api/qa/testcases', { ...(mode === 'jira' ? { jiraKey: key.trim() } : { story }), org: org || null, count, focus });
      setFresh(false);
      toast('Cursor is writing the test cases. You can leave this page.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const act = (k, fn) => async () => { setBusy(k); try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Quality</div>
          <h1>Test cases</h1>
          <p>Give a Jira number and Cursor reads the story and its acceptance criteria, then writes structured test cases. Download them as an Excel sheet, or send them straight to Validate a feature.</p>
        </div>
      </div>

      <JobPath job={job || PREVIEW} goal="Excel ready" busy={busy}
        onCancel={job && act('cancel', j.cancel)} onRetry={job && act('retry', j.retry)} onNew={job && (() => setFresh(true))} />

      {(!job || !j.live) && (
        <>
          <div className="mt"><JiraConnect onChange={setJira} /></div>
          <div className="grid g2 mt" style={{ alignItems: 'start' }}>
            <Card title="1. The story" actions={<Tabs value={mode} onChange={setMode} tabs={[{ id: 'jira', label: 'Jira number', icon: 'grid' }, { id: 'paste', label: 'Paste story', icon: 'pencil' }]} />}>
              {mode === 'jira' ? (
                <div className="col">
                  <div className="row">
                    <input className="input grow mono" placeholder="ABC-123" value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && ready && preview()} />
                    <Button icon="eye" loading={busy === 'preview'} disabled={!ready} onClick={preview}>Preview</Button>
                  </div>
                  {jira && !jira.connected && <span className="small muted">Connect Jira above to use a Jira number, or paste the story instead.</span>}
                  {issue && (
                    <div className="tc-issue">
                      <div className="row"><b className="grow">{issue.key} · {issue.title}</b>{issue.status && <span className="pill small">{issue.status}</span>}</div>
                      <div className="small muted">{[issue.type, issue.priority, ...(issue.components || [])].filter(Boolean).join(' · ')}</div>
                      {issue.description && <p className="small">{issue.description.slice(0, 420)}{issue.description.length > 420 ? '…' : ''}</p>}
                      <div className="small">{issue.acceptance ? <><b>Acceptance criteria found.</b> {issue.acceptance.slice(0, 200)}…</> : <span className="faint">No acceptance criteria field. Cursor uses the description.</span>}</div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="col">
                  <input className="input" placeholder="Story title" value={story.title} onChange={(e) => setStory({ ...story, title: e.target.value })} />
                  <textarea className="input" rows={8} placeholder="As a ... I want ... so that ...&#10;&#10;Acceptance criteria:&#10;1. ..." value={story.text} onChange={(e) => setStory({ ...story, text: e.target.value })} />
                </div>
              )}
            </Card>
            <Card title="2. Options">
              <OrgSelect value={org} onChange={setOrg} label="Org for context (optional)" />
              <span className="small muted">With an org, Cursor sees the custom objects so test cases use the real names.</span>
              <div className="grid g2 mt">
                <div className="field"><label>How many test cases</label><input className="input" type="number" min={3} max={40} value={count} onChange={(e) => setCount(Math.max(3, Math.min(40, Number(e.target.value) || 12)))} /></div>
                <div className="field"><label>Focus (optional)</label><input className="input" placeholder="e.g. sharing, bulk loads, approvals" value={focus} onChange={(e) => setFocus(e.target.value)} /></div>
              </div>
            </Card>
          </div>
          <div className="runbar">
            <IconTile icon="sparkles" hue="blue" size={36} />
            <div className="grow small">
              <b>{mode === 'jira' ? (key ? `Story ${key}` : 'Enter a Jira number') : story.title || 'Pasted story'}</b> · {count} test cases{org ? ` · context from ${org}` : ''}
              <div className="muted">Uses your Cursor sign-in. Progress is saved on the server.</div>
            </div>
            <Button variant="primary" icon="sparkles" loading={busy === 'start'} disabled={!ready} onClick={start}>Write test cases</Button>
          </div>
        </>
      )}

      {run && run.kind === 'testcases' && <div className="mt"><TestCaseResults run={run} /></div>}
    </>
  );
}
