import { useCallback, useEffect, useRef, useState } from 'react';
import { api, stream, timeAgo } from '../lib.js';
import { useApp } from '../store.jsx';
import { Button, Card, Icon } from '../ui.jsx';
import Markdown from '../components/Markdown.jsx';
import './admin-console.css';

// The Admin Console: a chat with the Cursor agent that changes this project. Each change works on its own git branch,
// is checked, and only goes to GitHub (and so to Vercel) when the admin publishes it. Runs only on this computer.
const STATUS = {
  working: ['Working', 'var(--accent)'],
  ready: ['Ready to review', 'var(--warn)'],
  failed: ['Needs attention', 'var(--bad)'],
  interrupted: ['Interrupted', 'var(--warn)'],
  kept: ['Kept on this computer', 'var(--ok)'],
  published: ['Published', 'var(--ok)'],
  discarded: ['Discarded', 'var(--muted)'],
};
const EXAMPLES = [
  'Change the dashboard heading font to a rounder typeface',
  'Make the Publish button on the deployment gate page green',
  'Add a short note about the Suggestions sheet to the Roadmap page',
];
const MAX_DIFF_LINES = 1500;

function StatusTag({ status }) {
  const [label, color] = STATUS[status] || [status, 'var(--muted)'];
  return <span className="ac-tag" style={{ '--t': color }}>{label}</span>;
}

/** Adds or replaces one check row, keeping the order the checks run in. */
function upsertCheck(rows, row) {
  const i = rows.findIndex((x) => x.id === row.id);
  if (i < 0) return [...rows, row];
  const next = rows.slice();
  next[i] = { ...rows[i], ...row };
  return next;
}

function Diff({ text }) {
  const lines = String(text || '').split('\n');
  const shown = lines.slice(0, MAX_DIFF_LINES);
  return (
    <>
      <pre className="ac-diff">
        {shown.map((l, i) => {
          const cls = l.startsWith('+++') || l.startsWith('---') ? '' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('@@') ? 'hunk' : '';
          return <div key={i} className={cls}>{l || ' '}</div>;
        })}
      </pre>
      {lines.length > MAX_DIFF_LINES && <p className="small muted">Showing the first {MAX_DIFF_LINES} lines of the diff.</p>}
    </>
  );
}

function Review({ d, checkRows, busy, onCheck, onKeep, onPublish, onDiscard, onRevert }) {
  const checks = checkRows.length ? checkRows : (d.checks && d.checks.results) || [];
  const finished = d.status === 'published' || d.status === 'discarded';
  const canChange = !finished && !busy;
  const canPublish = canChange && !d.coverReason && (d.files || []).length > 0;
  return (
    <aside className="ac-review" aria-label="Review this change">
      <div className="ac-section">
        <h3>Review</h3>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <StatusTag status={d.status} />
          <span className="pill mono">{d.branch}</span>
        </div>
        {d.publishedAt && <p className="ac-note">Published {timeAgo(d.publishedAt)}. Vercel updates the web page a minute or two later.</p>}
        {d.error && <p className="ac-note" style={{ color: 'var(--bad)' }}>{d.error}</p>}
      </div>

      <div className="ac-section">
        <b className="small">Changed files ({(d.files || []).length})</b>
        {(d.files || []).length === 0 && <p className="ac-note">No changes yet.</p>}
        {(d.files || []).length > 0 && <ul className="ac-files">{d.files.map((f) => <li key={f}>{f}</li>)}</ul>}
        {d.serverChanged && <p className="ac-note">This changes the server or scripts. Those reach people only when they pull the project, not from Vercel.</p>}
      </div>

      <div className="ac-section">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <b className="small">Checks</b>
          <Button size="sm" icon="play" disabled={!canChange || !(d.files || []).length} onClick={onCheck}>Run checks</Button>
        </div>
        {checks.length === 0 && <p className="ac-note">Run the checks before you publish. Publishing needs them to pass on the files as they are now.</p>}
        {checks.map((c) => (
          <div key={c.id} className="ac-check">
            <Icon name={c.status === 'passed' ? 'check' : c.status === 'failed' ? 'alert' : 'refresh'} size={15} />
            <div className="grow">
              <div>{c.label}: <b>{c.status === 'running' ? 'running' : c.status}</b></div>
              {c.status === 'failed' && c.output && <details><summary className="small">Show output</summary><pre className="ac-diff" style={{ maxHeight: 200 }}>{c.output}</pre></details>}
            </div>
          </div>
        ))}
        {d.coverReason && checks.length > 0 && !busy && <p className="ac-note">{d.coverReason}</p>}
      </div>

      <div className="ac-section">
        <b className="small">Diff</b>
        {d.patch ? <Diff text={d.patch} /> : <p className="ac-note">{finished ? 'The branch is no longer in this folder.' : 'The diff appears when the change is ready.'}</p>}
        {d.truncated && <p className="ac-note">The diff is long, so only the start is kept here. Open the branch in Git to see all of it.</p>}
      </div>

      <div className="ac-section">
        {d.status === 'published' ? (
          <div className="ac-actions">
            <Button size="sm" variant="ghost" icon="refresh" disabled={!!busy} onClick={onRevert}>Revert this change</Button>
          </div>
        ) : (
          <div className="ac-actions">
            <Button size="sm" variant="ghost" icon="file" disabled={!canChange || !(d.files || []).length} onClick={onKeep}>Keep on this computer</Button>
            <Button size="sm" variant="primary" icon="rocket" disabled={!canPublish} title={d.coverReason || 'Publish to main on GitHub; Vercel then deploys the web page'} onClick={onPublish}>Publish to Vercel</Button>
            {d.status !== 'discarded' && <Button size="sm" variant="ghost" icon="trash" disabled={!!busy} onClick={onDiscard}>Discard</Button>}
          </div>
        )}
        {d.status !== 'published' && d.status !== 'discarded' && <p className="ac-note">Keep saves the change on a branch on this computer only. Publish sends it to main on GitHub.</p>}
      </div>
    </aside>
  );
}

/**
 * The website that may use this Stratos, and the Git repository it updates from. Both can change later on: the website
 * applies at once, and the repository becomes the Git remote origin that updates and publishing use.
 */
function HostingSettings() {
  const { toast } = useApp();
  const [info, setInfo] = useState(null);
  const [site, setSite] = useState('');
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => api.get('/api/hosting').then((d) => {
    setInfo(d);
    setSite(d.websites[0] || '');
    setRepo(d.repo || '');
  }).catch((e) => toast(e.message, 'bad')), [toast]);
  useEffect(() => { load(); }, [load]);

  const save = async (label, body, done) => {
    setBusy(label);
    try {
      setInfo(await api.post('/api/hosting', body));
      toast(done, 'ok');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy('');
    }
  };

  return (
    <details className="ac-hosting">
      <summary>Website and Git repository</summary>
      {!info ? <p className="small muted">Loading…</p> : (
        <div className="ac-hosting-body">
          <div className="ac-hosting-row">
            <label htmlFor="ac-site"><b>Website that may use this Stratos</b><span className="small muted">Where the page is hosted, for example https://stratos-scc.vercel.app. Takes effect at once.</span></label>
            <div className="row">
              <input id="ac-site" className="input" value={site} onChange={(e) => setSite(e.target.value)} />
              <Button size="sm" variant="primary" icon="check" loading={busy === 'site'} disabled={!!busy || site.trim() === info.websites[0]}
                onClick={() => save('site', { website: site }, 'Website saved. Stratos now accepts that website.')}>Save website</Button>
            </div>
          </div>
          <div className="ac-hosting-row">
            <label htmlFor="ac-repo"><b>Git repository for updates</b><span className="small muted">Stratos checks this repository for new versions and publishes to its main branch. Use an https address.</span></label>
            <div className="row">
              <input id="ac-repo" className="input" value={repo} onChange={(e) => setRepo(e.target.value)} />
              <Button size="sm" variant="primary" icon="check" loading={busy === 'repo'} disabled={!!busy || repo.trim() === (info.repo || '')}
                onClick={() => save('repo', { repo }, 'Repository saved. Stratos will update from it.')}>Save repository</Button>
            </div>
            <span className="small muted">Current: {info.repo || 'not set'}. Checked before saving, so an unreachable repository is refused.</span>
          </div>
          <p className="small muted">New copies of the one-click setup download from the repository the website was built with (set in the Vercel environment as VITE_REPO_URL). Change it there and redeploy.</p>
        </div>
      )}
    </details>
  );
}

export default function AdminConsole() {
  const { health } = useApp();
  const [status, setStatus] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState('');
  const [live, setLive] = useState('');
  const [checkRows, setCheckRows] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const threadRef = useRef(null);

  const loadStatus = useCallback(() => api.get('/api/console').then(setStatus).catch((e) => setError(e.message)), []);
  const loadDetail = useCallback((id) => api.get(`/api/console/requests/${id}`).then(setDetail).catch((e) => setError(e.message)), []);

  const allowed = !!(health && health.adminConsole);
  useEffect(() => { if (allowed) loadStatus(); }, [allowed, loadStatus]);
  useEffect(() => { if (selected) loadDetail(selected); else setDetail(null); }, [selected, loadDetail]);
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [detail?.messages?.length, live]);

  /** Applies one event from the server while an action streams. */
  const handle = (ev) => {
    if (ev.type === 'request') setSelected(ev.id);
    else if (ev.type === 'text') setLive((t) => t + ev.text);
    else if (ev.type === 'check') setCheckRows((rows) => upsertCheck(rows, ev));
    else if (ev.type === 'done') { setDetail(ev.request); setSelected(ev.request.id); setLive(''); setCheckRows([]); loadStatus(); }
    else if (ev.type === 'error') setError(ev.error);
  };

  const streamAction = async (label, url, body) => {
    setBusy(label);
    setError('');
    setLive('');
    try { await stream(url, body, handle); }
    catch (e) { setError(e.message); }
    finally { setBusy(''); setLive(''); setCheckRows([]); }
  };

  const send = (e) => {
    e?.preventDefault?.();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    // The message shows at once; the server keeps the saved version.
    setDetail((d) => ({ ...(d || { id: selected, messages: [], files: [], status: 'working' }), messages: [...((d && d.messages) || []), { role: 'user', text }] }));
    if (selected) streamAction('The agent is working on it…', `/api/console/requests/${selected}/message`, { message: text });
    else streamAction('The agent is working on it…', '/api/console/requests', { message: text });
  };

  const checks = () => { setCheckRows([]); streamAction('Running the checks…', `/api/console/requests/${selected}/checks`, {}); };

  /** A one-off action on the request (keep, publish, discard, revert). Asks first when it changes GitHub or deletes work. */
  const act = async (label, url, confirmText, body) => {
    if (confirmText && !window.confirm(confirmText)) return null;
    setBusy(label);
    setError('');
    try {
      const r = await api.post(url, body || {});
      setDetail(r);
      loadStatus();
      return r;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy('');
    }
  };

  const keep = () => act('Keeping the change on this computer…', `/api/console/requests/${selected}/keep`, null, {});
  const publish = () => {
    const d = detail;
    const server = d.serverChanged ? ' It also changes the server, which reaches people only when they pull the project.' : '';
    return act('Publishing to main…', `/api/console/requests/${selected}/publish`,
      `Publish "${d.title}" to main on GitHub? Vercel then deploys the web page, so everyone who opens the site gets this change a minute or two later.${server}`);
  };
  const discard = () => act('Discarding…', `/api/console/requests/${selected}/discard`,
    'Discard this request? Its branch and folder are removed. Nothing has been published.');
  const revert = async () => {
    const r = await act('Preparing the revert…', `/api/console/requests/${selected}/revert`,
      'Prepare a revert of this change? It becomes a new request, which you still check and publish.');
    if (r && r.id) setSelected(r.id);
  };
  const newRequest = () => { setSelected(null); setDetail(null); setDraft(''); setError(''); };

  if (health && !health.adminConsole) {
    return health.hosted ? (
      <Card title="Admin Console" subtitle="Only on the computer where Stratos runs">
        <p className="muted">A hosted Stratos does not offer the Admin Console. Open Stratos on the computer that runs it to change the application.</p>
      </Card>
    ) : (
      <Card title="Admin Console" subtitle="For admins only">
        {health.loginFlow === false ? (
          <p className="muted">Stratos is not connected to the users sheet yet, so everyone is a Developer, including you. The login flow has to be set up first, and Stratos needs its address in the setting STRATOS_LOGIN_FLOW_URL. After that, mark your row Admin in the sheet, then sign out and sign in again.</p>
        ) : health.profileSource !== 'sheet' ? (
          <p className="muted">Stratos could not read your profile from the users sheet when you signed in, so you are a Developer for now. Check that the login flow is running and answers with a profile, then sign out and sign in again.</p>
        ) : (
          <p className="muted">Your profile is {health.profile || 'Developer'}. The Admin Console is only for people marked Admin in the Stratos users sheet. Ask an admin to change your profile, then sign out and sign in again.</p>
        )}
      </Card>
    );
  }

  const reqs = (status && status.requests) || [];
  const messages = (detail && detail.messages) || [];
  const showReview = !!detail;

  return (
    <>
    <HostingSettings />
    <div className={`ac ${showReview ? '' : 'no-review'}`}>
      <aside className="ac-list" aria-label="Requests">
        <div className="ac-list-head">
          <b>Requests</b>
          <Button size="sm" icon="plus" onClick={newRequest}>New</Button>
        </div>
        {reqs.length === 0 && <p className="small muted">Your changes appear here.</p>}
        {reqs.map((r) => (
          <button key={r.id} type="button" className={`ac-item ${selected === r.id ? 'on' : ''}`} onClick={() => setSelected(r.id)}>
            <span className="ac-item-t">{r.title}</span>
            <StatusTag status={r.status} />
            <small className="muted">{timeAgo(r.updatedAt)}</small>
          </button>
        ))}
      </aside>

      <section className="ac-chat" aria-label="Chat with the agent">
        <div className="ac-head">
          <div>
            <h2>Admin Console</h2>
            <p className="small muted">Ask for a change in plain words. Each change gets its own branch, is checked, and goes live only when you publish it.</p>
          </div>
          {status && status.repo && <span className="pill" title="Each change starts from the latest main on GitHub">Starts from latest main</span>}
        </div>
        {status && (status.warnings || []).map((w) => <div key={w} className="ac-warn">{w}</div>)}
        {error && <div className="ac-error" role="alert">{error}</div>}

        <div className="ac-thread" ref={threadRef}>
          {messages.length === 0 && !live && (
            <div className="ac-examples">
              <p className="muted">Try one of these, or describe your own change:</p>
              {EXAMPLES.map((ex) => <button key={ex} type="button" className="ac-example" onClick={() => setDraft(ex)}>{ex}</button>)}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`ac-msg ${m.role === 'user' ? 'user' : 'assistant'}`}>
              {m.role === 'user' ? m.text : <Markdown text={m.text} />}
            </div>
          ))}
          {live && <div className="ac-msg assistant"><Markdown text={live} /></div>}
          {busy && <div className="ac-busy small muted">{busy}</div>}
        </div>

        <form className="ac-composer" onSubmit={send}>
          <textarea
            value={draft}
            rows={2}
            placeholder={selected ? 'Ask for the next change, or ask for a fix…' : 'Describe the change you want…'}
            disabled={!!busy || !!(status && !status.available)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <Button variant="primary" icon="send" disabled={!draft.trim() || !!busy}>Send</Button>
        </form>
      </section>

      {showReview && (
        <Review d={detail} checkRows={checkRows} busy={busy} onCheck={checks} onKeep={keep} onPublish={publish} onDiscard={discard} onRevert={revert} />
      )}
    </div>
    </>
  );
}
