import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_HUE, ACTIVITY_ICON, ACTIVITY_LABEL, api, dayKey, navigate } from '../lib.js';
import { Button, Card, Empty, Icon, IconTile, Loading, Tabs } from '../ui.jsx';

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
  else if (e.action.startsWith('job-')) text = [ACTIVITY_LABEL[e.kind] || e.kind, e.title, e.outcome].filter(Boolean).join(' · ');
  else text = [e.base, e.org, e.username, e.name, e.category, e.preview].filter(Boolean).join(' · ');
  return [label, icon, hue, text];
}

export default function Activity() {
  const { toast } = useApp();
  const [items, setItems] = useState(null);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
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
      <Card actions={<input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />}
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
