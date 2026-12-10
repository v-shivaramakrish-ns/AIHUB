import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_HUE, ACTIVITY_ICON, ACTIVITY_LABEL, JOB_LABEL, api, dayKey, jobLink, navigate, timeAgo, useRunning } from '../lib.js';
import { Button, Card, Empty, Icon, IconTile, Loading, SearchBox, Tabs, matches } from '../ui.jsx';
import { jobNow } from '../components/RunningTray.jsx';

const EVENTS = {
  'signed-in': ['Signed in', 'user', 'blue'], 'login-started': ['Started Cursor sign-in', 'shield', 'blue'],
  'ai-request': ['Asked Cursor', 'sparkles', 'rose'], request: ['Action', 'zap', 'slate'],
  'job-started': ['Started', 'play', 'teal'], 'job-finished': ['Finished', 'checkCircle', 'green'], 'job-cancelled': ['Cancelled', 'stop', 'amber'],
  'jira-connected': ['Connected Jira', 'plug', 'blue'], 'jira-disconnected': ['Disconnected Jira', 'unplug', 'slate'],
  'org-connected': ['Connected an org', 'cloud', 'teal'], 'org-disconnected': ['Disconnected an org', 'unplug', 'slate'],
  'report-downloaded': ['Downloaded a report', 'download', 'violet'], 'catalog-uploaded': ['Uploaded a catalog', 'upload', 'violet'],
  'idea-submitted': ['Shared an idea', 'star', 'amber'], 'document-parsed': ['Read a document', 'file', 'amber'], fix: ['Applied a fix', 'wrench', 'green'],
};
const GROUP = { runs: (e) => !!ACTIVITY_LABEL[e.action], ai: (e) => e.action === 'ai-request', jobs: (e) => e.action.startsWith('job-'), other: (e) => !ACTIVITY_LABEL[e.action] && e.action !== 'ai-request' && !e.action.startsWith('job-') };

function describe(e) {
  if (ACTIVITY_LABEL[e.action]) return [ACTIVITY_LABEL[e.action], ACTIVITY_ICON[e.action] || 'activity', ACTIVITY_HUE[e.action] || 'blue', [e.org, e.summary && e.summary.score != null ? `${e.summary.score}%` : null, e.summary && e.summary.total != null ? `${e.summary.total} items` : null].filter(Boolean).join(' · ')];
  const [label, icon, hue] = EVENTS[e.action] || [e.action, 'activity', 'slate'];
  let text = '';
  if (e.action === 'ai-request') text = [e.model, e.tokens ? `${e.tokens.toLocaleString()} tokens` : null, e.preview ? `"${e.preview}"` : null].filter(Boolean).join(' · ');
  else if (e.action === 'request') text = `${e.method} ${e.path}`;
  else if (e.action.startsWith('job-')) text = [ACTIVITY_LABEL[e.kind] || JOB_LABEL[e.kind] || e.kind, e.title, e.outcome].filter(Boolean).join(' · ');
  else text = [e.base, e.org, e.username, e.name, e.category, e.preview].filter(Boolean).join(' · ');
  return [label, icon, hue, text];
}

export default function Activity() {
  const { toast } = useApp();
  const [items, setItems] = useState(null);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [jq, setJq] = useState('');
  const [jobsAll, setJobsAll] = useState(false);
  const { running, recent, pending } = useRunning();
  const jobsShown = recent.filter((j) => matches(jq, j.title, JOB_LABEL[j.kind], j.kind, j.status, j.outcome && j.outcome.label));
  const load = () => api.get('/api/activity?limit=600').then(setItems).catch((e) => { toast(e.message, 'bad'); setItems([]); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (items || []).filter((e) => (tab === 'all' || GROUP[tab](e)) && (!q || JSON.stringify(e).toLowerCase().includes(q.toLowerCase()))), [items, tab, q]);
  const days = useMemo(() => {
    const m = new Map();
    for (const e of shown) { const k = dayKey(e.at); if (!m.has(k)) m.set(k, []); m.get(k).push(e); }
    return [...m.entries()];
  }, [shown]);
  const count = (g) => (items || []).filter(GROUP[g]).length;
  const dayLabel = (k) => { const today = dayKey(new Date()); const y = dayKey(Date.now() - 86400000); return k === today ? 'Today' : k === y ? 'Yesterday' : new Date(`${k}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Insights</div>
          <h1>Activity</h1>
          <p>Everything you did in Stratos, newest first: sign-ins, scans, jobs, Cursor requests and changes. Only you can see your own activity.</p>
        </div>
        <Button icon="refresh" onClick={load}>Refresh</Button>
      </div>
      {(running.length > 0 || pending.length > 0) && (
        <Card title={`Running now (${running.length + pending.length})`} subtitle="These keep going when you open another page. Click one to go back to it" className="mb">
          {running.map((j) => {
            const now = jobNow(j);
            return (
              <div key={j.id} className="running-card">
                <div className="row" style={{ gap: 12 }}>
                  <span className="spin" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b>{j.title || JOB_LABEL[j.kind] || j.kind}</b>
                    <div className="small muted wrap-all">{JOB_LABEL[j.kind] || j.kind} · step {now.step}: {now.label}{now.detail ? ` · ${now.detail}` : ''} · started {timeAgo(j.createdAt)}</div>
                  </div>
                  <Button size="sm" icon="eye" onClick={() => navigate(jobLink(j))}>Open</Button>
                  <Button size="sm" variant="ghost" icon="stop" onClick={() => api.post(`/api/jobs/${j.id}/cancel`).then(load)}>Stop</Button>
                </div>
                <div className="bar"><i style={{ width: `${now.pct}%`, background: 'var(--accent)', transition: 'width .6s' }} /></div>
              </div>
            );
          })}
          {pending.map((p) => (
            <div key={p.id} className="running-card">
              <div className="row" style={{ gap: 12 }}>
                <span className="spin" />
                <div className="grow"><b>{p.label}</b><div className="small muted">Started {timeAgo(new Date(p.since).toISOString())}. Keep Stratos open until it finishes.</div></div>
                <Button size="sm" icon="eye" onClick={() => navigate(p.link)}>Open</Button>
              </div>
              <div className="bar"><i className="indet" style={{ width: '40%', background: 'var(--accent)' }} /></div>
            </div>
          ))}
        </Card>
      )}
      {recent.length > 0 && (
        <Card title="Recent background jobs" subtitle="Click one to open its page or result" className="mb"
          actions={<SearchBox value={jq} onChange={setJq} placeholder="Search jobs" width={220} shown={jobsShown.length} total={recent.length} />}>
          {!jobsShown.length ? <Empty icon="search" title="No job matches" /> : jobsShown.slice(0, jobsAll || jq ? 200 : 6).map((j) => (
            <div key={j.id} className="act-row click" onClick={() => navigate(jobLink(j))}>
              <span className="act-time">{timeAgo(j.updatedAt || j.createdAt)}</span>
              <IconTile icon={j.status === 'done' ? 'checkCircle' : j.status === 'cancelled' ? 'stop' : 'xCircle'} hue={j.status === 'done' ? (j.outcome && j.outcome.tone === 'warn' ? 'amber' : 'green') : j.status === 'cancelled' ? 'slate' : 'rose'} size={28} />
              <div className="grow" style={{ minWidth: 0 }}><b>{j.title || JOB_LABEL[j.kind] || j.kind}</b><div className="small muted wrap-all">{JOB_LABEL[j.kind] || j.kind} · {j.status}{j.outcome ? ` · ${j.outcome.label}` : ''}</div></div>
              <Icon name="chevRight" size={15} />
            </div>
          ))}
          {!jq && jobsShown.length > 6 && <div className="row mt" style={{ justifyContent: 'center' }}><Button size="sm" onClick={() => setJobsAll(!jobsAll)}>{jobsAll ? 'Show fewer' : `Show all ${jobsShown.length}`}</Button></div>}
        </Card>
      )}
      <Card actions={<SearchBox value={q} onChange={setQ} placeholder="Search activity" width={240} shown={shown.length} total={(items || []).length} />}
        title={<Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'All', count: (items || []).length }, { id: 'runs', label: 'Results', count: count('runs') }, { id: 'jobs', label: 'Jobs', count: count('jobs') }, { id: 'ai', label: 'Cursor', count: count('ai') }, { id: 'other', label: 'Other', count: count('other') }]} />}>
        {!items ? <Loading text="Reading your activity…" /> : !shown.length ? <Empty icon="history" title="No activity yet" text="Run a scan, start a job or ask Cursor something and it shows up here." /> : days.map(([k, list]) => (
          <div key={k} className="act-day">
            <div className="act-date">{dayLabel(k)}</div>
            {list.map((e, i) => {
              const [label, icon, hue, text] = describe(e);
              const link = e.runId ? `/history/${e.runId}` : null;
              return (
                <div key={`${e.at}-${i}`} className={`act-row ${link ? 'click' : ''}`} onClick={link ? () => navigate(link) : undefined}>
                  <span className="act-time">{new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                  <IconTile icon={icon} hue={hue} size={28} />
                  <div className="grow" style={{ minWidth: 0 }}><b>{label}</b>{text && <div className="small muted wrap-all">{text}</div>}</div>
                  {link && <Icon name="chevRight" size={15} />}
                </div>
              );
            })}
          </div>
        ))}
      </Card>
    </>
  );
}
