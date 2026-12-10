import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, stream, timeAgo, useStored } from '../lib.js';
import { useApp } from '../store.jsx';
import { Button, Card, Icon } from '../ui.jsx';
import Markdown from '../components/Markdown.jsx';
import MicButton from '../components/MicButton.jsx';
import { downloadSetup } from '../setupDownload.js';
import './admin-console.css';

// The Admin Console: a chat with the Cursor agent that changes this project. Each change works on its own git branch,
// is checked, and only goes to GitHub when the admin publishes it. Runs only on this computer.
const STATUS = {
  working: ['Working', 'var(--accent)'],
  ready: ['Ready to review', 'var(--warn)'],
  failed: ['Needs attention', 'var(--bad)'],
  interrupted: ['Interrupted', 'var(--warn)'],
  stopped: ['Stopped by you', 'var(--muted)'],
  kept: ['Kept on this computer', 'var(--ok)'],
  published: ['Published', 'var(--ok)'],
  discarded: ['Discarded', 'var(--muted)'],
};
const FINISHED = ['published', 'discarded'];
const CLEARABLE = ['published', 'discarded', 'kept'];
// The same checks the server runs, so the steps can be shown before they start.
const CHECK_STEPS = [
  { id: 'check', label: 'Self-test (npm run check)', cmd: 'npm run check' },
  { id: 'build', label: 'Client build', cmd: 'npm --prefix client run build' },
];
const KIND_ICON = { thinking: 'sparkles', read: 'file', edit: 'pencil', search: 'search', shell: 'terminal', tool: 'wrench' };
// What the admin can start with. Each card puts a message in the box with what to fill in marked <like this>.
const LAB = [
  {
    group: 'Build', hint: 'The agent builds it on its own branch. You review the diff, run the checks, then publish to Git.', items: [
      { icon: 'plus', title: 'Add a new automation tool', text: 'Answer a few questions: where it goes, which clouds, who uses it', mode: 'change', wizard: true, prompt: 'Add a new automation tool called <name> that <what it should do>. Build it the way the existing tools in server/tools are built: the server side, a page in the menu, and a self-test. Tell me which files you add.' },
      { icon: 'pencil', title: 'Add something to a page', text: 'A section, a setting, a button or some text', mode: 'change', prompt: 'On the <page name> page, add <what you want>. Keep the style the same as the rest of the page.' },
    ],
  },
  {
    group: 'Fix and improve', hint: 'Describe what you see. The agent finds the cause and changes only what is needed.', items: [
      { icon: 'wrench', title: 'Fix a problem', text: 'Something looks wrong or does not work', mode: 'change', prompt: 'On the <page name> page, <what goes wrong>. Find the cause and fix it.' },
      { icon: 'flask', title: 'Add tests', text: 'Cover a feature with self-tests', mode: 'change', prompt: 'Add self-tests for <feature or file> in scripts/selftest.js, in the same style as the existing tests.' },
    ],
  },
  {
    group: 'Research', hint: 'Read only. The agent looks through the code and reports. No files change.', items: [
      { icon: 'search', title: 'How does it work?', text: 'Which files are involved and where to change it', mode: 'research', prompt: 'Explain how <feature> works, which files are involved, and where I would change it.' },
      { icon: 'sparkles', title: 'Review for risks', text: 'Bugs, security and unclear wording', mode: 'research', prompt: 'Review <file or feature> for bugs, security problems or unclear text, and list what you would change first.' },
      { icon: 'message', title: 'What should I build next?', text: 'Ideas for useful tools, with the files each touches', mode: 'research', prompt: 'Look at the tools in this project and suggest three useful automation tools I could add next, with a one-line reason and the files each would touch.' },
    ],
  },
];
const MAX_FILE_LINES = 800;
const MAX_LOG = 400;

const tokensOf = (u) => (u ? u.totalTokens || (u.inputTokens || 0) + (u.outputTokens || 0) : 0);
const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n || 0));
const fmtNum = (n) => Number(n || 0).toLocaleString();
const fmtDur = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
const clock = (at) => (at ? new Date(at).toLocaleTimeString(undefined, { hour12: false }) : '--:--:--');
const span = (a) => (a.at && a.endedAt ? new Date(a.endedAt) - new Date(a.at) : 0);

/** Adds or replaces one row by id, keeping the order the rows first arrived in. */
function upsert(rows, row) {
  const i = rows.findIndex((x) => x.id === row.id);
  if (i < 0) return [...rows, row];
  const next = rows.slice();
  next[i] = { ...rows[i], ...row, at: rows[i].at || row.at };
  return next;
}

/** One plain sentence saying what the live run is doing right now. */
function stateLine(run, now) {
  if (run.stopping) return 'Stopping…';
  if (run.kind === 'checks') {
    const c = run.checks.find((x) => x.status === 'running');
    return c ? `Running checks: ${c.label}…` : 'Running checks…';
  }
  // How long since the last word from the server, so a slow step does not look like a hang.
  const quiet = now && run.lastAt && now - run.lastAt >= 10000 ? ` (no news for ${fmtDur(now - run.lastAt)}, still working)` : '';
  const cur = [...run.rows].reverse().find((x) => x.status === 'running');
  if (cur) {
    if (cur.kind === 'thinking') return `Thinking…${quiet}`;
    if (cur.kind === 'read') return `${cur.path ? `Reading ${cur.path}` : 'Reading files'}…${quiet}`;
    if (cur.kind === 'edit') return `${cur.path ? `Editing ${cur.path}` : 'Editing files'}…${quiet}`;
    if (cur.kind === 'search') return `Searching the code…${quiet}`;
    if (cur.kind === 'shell') return `Running a command…${quiet}`;
    return `${cur.label}…${quiet}`;
  }
  if (run.text) return 'Writing the reply…';
  return `Working…${quiet}`;
}

function StatusTag({ status }) {
  const [label, color] = STATUS[status] || [status, 'var(--muted)'];
  return <span className="ac-tag" style={{ '--t': color }}>{label}</span>;
}

function RowStatus({ status }) {
  if (status === 'running') return <span className="spin ac-spin" aria-label="Running" />;
  if (status === 'error') return <span className="ac-st bad"><Icon name="x" size={13} /></span>;
  if (status === 'stopped') return <span className="ac-st muted"><Icon name="stop" size={11} /></span>;
  return <span className="ac-st ok"><Icon name="check" size={13} /></span>;
}

/** A raw timeline line for the Console view: time, kind, status, label. */
const rawLine = (at, kind, text) => `${clock(at)}  ${String(kind || '').padEnd(8)} ${text}`;

function ActivityRow({ a, dev }) {
  if (dev) return <div className="ac-raw">{rawLine(a.at, a.kind, `${String(a.status || '').padEnd(7)} ${a.label}`)}</div>;
  const verb = a.path && (a.kind === 'read' || a.kind === 'edit') ? a.label.replace(a.path, '').trim() : null;
  return (
    <div className={`ac-act ${a.status}`}>
      <span className="ac-act-ico"><Icon name={KIND_ICON[a.kind] || 'wrench'} size={14} /></span>
      {a.kind === 'shell' ? <code className="ac-act-cmd" title={a.label}>{a.label}</code>
        : verb ? <span className="ac-act-label">{verb} <span className="ac-chip mono" title={a.path}>{a.path}</span></span>
          : <span className="ac-act-label">{a.label}</span>}
      <span className="ac-act-end">{a.status !== 'running' && span(a) >= 1000 ? <small>{fmtDur(span(a))}</small> : null}<RowStatus status={a.status} /></span>
    </div>
  );
}

/** The collapsible 'Working' block: what the agent read, searched, ran and edited, with an elapsed timer while live. */
function WorkBlock({ rows, live, startedAt, durationMs, state, dev, now }) {
  const [open, setOpen] = useState(!!live);
  useEffect(() => { if (live) setOpen(true); }, [live]);
  const files = [...new Set(rows.filter((r) => r.kind === 'edit' && r.path).map((r) => r.path))];
  const steps = rows.filter((r) => r.kind !== 'thinking').length;
  const elapsed = live ? (now || Date.now()) - startedAt : durationMs || 0;
  return (
    <div className={`ac-work ${live ? 'live' : ''}`}>
      <button type="button" className="ac-work-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className={`ac-chev ${open ? 'open' : ''}`}><Icon name="chevRight" size={14} /></span>
        {live ? <><span className="spin ac-spin" /><span className="ac-work-state">{state}</span></>
          : <span className="ac-work-state">Worked{elapsed ? ` for ${fmtDur(elapsed)}` : ''}{steps ? ` · ${steps} step${steps === 1 ? '' : 's'}` : ''}{files.length ? ` · ${files.length} file${files.length === 1 ? '' : 's'} edited` : ''}</span>}
        {live && <span className="ac-work-time mono">{fmtDur(elapsed)}</span>}
      </button>
      {files.length > 0 && (
        <div className="ac-chips">
          {files.map((f) => <span key={f} className="ac-chip file mono" title={f}><Icon name="pencil" size={11} />{f}</span>)}
        </div>
      )}
      {open && (
        <div className={`ac-work-rows ${dev ? 'raw' : ''}`}>
          {rows.length === 0 ? <div className="ac-act muted"><span className="ac-act-label">Sending your request to Stratos…</span></div>
            : rows.map((a) => <ActivityRow key={a.id} a={a} dev={dev} />)}
        </div>
      )}
    </div>
  );
}

/** Model, tokens and time of one agent turn, like a dev console footer. */
function UsageLine({ model, usage, durationMs }) {
  const total = tokensOf(usage);
  return (
    <div className="ac-usage mono">
      <span title="Model"><Icon name="cpu" size={12} />{model || 'agent'}</span>
      {usage ? (
        <>
          <span title="Input tokens">in {fmtNum(usage.inputTokens)}</span>
          <span title="Output tokens">out {fmtNum(usage.outputTokens)}</span>
          {usage.cacheReadTokens ? <span title="Tokens read from the cache">cache {fmtNum(usage.cacheReadTokens)}</span> : null}
          <span title="Total tokens for this turn"><b>{fmtNum(total)}</b> total</span>
        </>
      ) : <span>tokens not reported</span>}
      {durationMs ? <span title="How long the turn took">{fmtDur(durationMs)}</span> : null}
    </div>
  );
}

/** The check steps with live status and output that opens on demand (open by itself when a step failed). */
function CheckSteps({ rows, live, showOutput }) {
  const byId = Object.fromEntries((rows || []).map((r) => [r.id, r]));
  const list = [...CHECK_STEPS, ...(rows || []).filter((r) => !CHECK_STEPS.some((s) => s.id === r.id))].map((s) => {
    const r = byId[s.id];
    return { ...s, ...(r || {}), status: r ? r.status : live ? 'pending' : 'skipped' };
  });
  const word = { running: 'running', passed: 'passed', failed: 'failed', stopped: 'stopped', pending: 'waiting', skipped: 'not run' };
  return (
    <div className="ac-steps">
      {list.map((c, i) => (
        <div key={c.id} className={`ac-step ${c.status}`}>
          <span className="ac-step-n">
            {c.status === 'running' ? <span className="spin ac-spin" /> : c.status === 'passed' ? <Icon name="check" size={13} />
              : c.status === 'failed' ? <Icon name="x" size={13} /> : c.status === 'stopped' ? <Icon name="stop" size={10} /> : i + 1}
          </span>
          <div className="ac-step-body">
            <div className="ac-step-t">
              <b>{c.label}</b>
              <span className="ac-step-s">{word[c.status] || c.status}</span>
              {c.durationMs ? <span className="ac-step-s mono">{fmtDur(c.durationMs)}</span> : null}
            </div>
            {c.cmd && <code className="ac-step-cmd">{c.cmd}</code>}
            {showOutput && c.output && (
              <details className="ac-out-wrap" open={c.status === 'failed'}>
                <summary>{c.status === 'running' ? 'Show live output' : 'Show output'}</summary>
                <pre className="ac-out">{c.output}</pre>
              </details>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** One entry of the transcript: the admin, the agent (with its work and usage), or a check run. */
function Message({ m, dev }) {
  if (m.role === 'user') {
    return (
      <div className="ac-turn user">
        <div className="ac-who"><Icon name="user" size={13} />You{m.at && <time>{clock(m.at)}</time>}</div>
        <div className="ac-user-text">{m.text}</div>
      </div>
    );
  }
  if (m.role === 'system' && m.kind === 'checks') {
    return (
      <div className="ac-turn sys">
        <div className="ac-who"><Icon name="flask" size={13} />Checks{m.at && <time>{clock(m.at)}</time>}</div>
        <CheckSteps rows={m.results} />
      </div>
    );
  }
  return (
    <div className={`ac-turn assistant ${m.stopped ? 'stopped' : ''}`}>
      <div className="ac-who"><span className="ac-dot" />Agent{m.at && <time>{clock(m.at)}</time>}</div>
      {(m.activity || []).length > 0 && <WorkBlock rows={m.activity} durationMs={m.durationMs} dev={dev} />}
      {m.stopped ? <p className="ac-stopped"><Icon name="stop" size={11} />Stopped by you.</p> : <Markdown text={m.text} />}
      {(m.usage || m.model) && <UsageLine model={m.model} usage={m.usage} durationMs={m.durationMs} />}
    </div>
  );
}

/** Splits a git diff into one entry per file, with added and removed line counts. */
function splitDiff(text) {
  const files = [];
  let cur = null;
  for (const line of String(text || '').split('\n')) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (m) { cur = { path: m[2], lines: [], add: 0, del: 0 }; files.push(cur); continue; }
    if (!cur) continue;
    if (/^new file mode/.test(line)) { cur.isNew = true; continue; }
    if (/^deleted file mode/.test(line)) { cur.isDeleted = true; continue; }
    if (/^(index |similarity |rename |old mode|new mode|\+\+\+ |--- )/.test(line)) continue;
    if (line.startsWith('+')) cur.add += 1;
    else if (line.startsWith('-')) cur.del += 1;
    cur.lines.push(line);
  }
  return files;
}

function DiffFile({ f, open, onToggle }) {
  let oldNo = 0;
  let newNo = 0;
  const shown = f.lines.slice(0, MAX_FILE_LINES);
  return (
    <div className={`ac-dfile ${open ? 'open' : ''}`}>
      <button type="button" className="ac-dfile-head" onClick={onToggle} aria-expanded={open}>
        <span className={`ac-chev ${open ? 'open' : ''}`}><Icon name="chevRight" size={13} /></span>
        <span className="ac-dfile-path mono" title={f.path}>{f.path}</span>
        {f.isNew && <span className="ac-badge ok">new</span>}
        {f.isDeleted && <span className="ac-badge bad">deleted</span>}
        <span className="ac-dfile-n mono"><span className="add">+{f.add}</span> <span className="del">-{f.del}</span></span>
      </button>
      {open && (
        <div className="ac-diff">
          {shown.map((l, i) => {
            const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
            if (h) { oldNo = Number(h[1]); newNo = Number(h[2]); return <div key={i} className="hunk"><span className="ln" /><span className="ln" /><span className="tx">{l}</span></div>; }
            const add = l.startsWith('+');
            const del = l.startsWith('-');
            const a = del ? oldNo++ : add ? '' : oldNo++;
            const b = add ? newNo++ : del ? '' : newNo++;
            return <div key={i} className={add ? 'add' : del ? 'del' : ''}><span className="ln">{a}</span><span className="ln">{b}</span><span className="tx">{l || ' '}</span></div>;
          })}
          {f.lines.length > MAX_FILE_LINES && <div className="hunk"><span className="ln" /><span className="ln" /><span className="tx">Showing the first {MAX_FILE_LINES} lines of this file.</span></div>}
        </div>
      )}
    </div>
  );
}

function Diff({ text }) {
  const files = useMemo(() => splitDiff(text), [text]);
  const [open, setOpen] = useState(() => new Set(files.length <= 3 ? files.map((f) => f.path) : []));
  const toggle = (p) => setOpen((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  const all = files.length > 0 && open.size === files.length;
  return (
    <div className="ac-difflist">
      {files.length > 1 && (
        <button type="button" className="ac-link small" onClick={() => setOpen(all ? new Set() : new Set(files.map((f) => f.path)))}>{all ? 'Collapse all files' : 'Expand all files'}</button>
      )}
      {files.map((f) => <DiffFile key={f.path} f={f} open={open.has(f.path)} onToggle={() => toggle(f.path)} />)}
    </div>
  );
}

function Review({ d, checkRows, busy, onCheck, onKeep, onPublish, onDiscard, onRevert, open, onFold }) {
  const live = !!checkRows;
  const checks = checkRows || (d.checks && d.checks.results) || [];
  const finished = FINISHED.includes(d.status);
  const canChange = !finished && !busy;
  const files = d.files || [];
  const canPublish = canChange && !d.coverReason && files.length > 0;
  if (!open) {
    return (
      <aside className="ac-review rail" aria-label="Review this change">
        <button type="button" className="ac-rail-btn" onClick={onFold} title="Show the review" aria-expanded="false">
          <Icon name="chevRight" size={14} /><span>Review{files.length ? ` (${files.length} file${files.length === 1 ? '' : 's'})` : ''}</span>
        </button>
      </aside>
    );
  }
  return (
    <aside className="ac-review" aria-label="Review this change">
      <div className="ac-pane-head">
        <button type="button" className="ac-fold" onClick={onFold} title="Fold the review away" aria-expanded="true" aria-label="Fold the review away"><Icon name="chevDown" size={14} /></button>
        <b>Review</b>
        <span className="grow" />
        <StatusTag status={d.status} />
      </div>
      <div className="ac-review-body">
        <section className="ac-section">
          {d.branch && <span className="ac-chip mono" title="The branch this change lives on"><Icon name="gitBranch" size={12} />{d.branch}</span>}
          {d.publishedAt && <p className="ac-note">Published {timeAgo(d.publishedAt)}. It is on main in Git now, and people get it when they update Stratos.</p>}
          {d.error && <p className="ac-note bad">{d.error}</p>}
        </section>

        <section className="ac-section">
          <h4>Changed files <span className="ac-count">{files.length}</span></h4>
          {files.length === 0 ? <p className="ac-note">No changes yet. They show up here as soon as the agent edits something.</p> : (
            <div className="ac-chips">{files.map((f) => <span key={f} className="ac-chip file mono" title={f}>{f}</span>)}</div>
          )}
          {d.serverChanged && <p className="ac-note">This changes the server or scripts. People get those only when they update Stratos on their computer.</p>}
        </section>

        <section className="ac-section">
          <div className="ac-section-row">
            <h4>Checks{live && <span className="ac-count">step {Math.max(1, checks.length)} of {CHECK_STEPS.length}</span>}</h4>
            <Button size="sm" icon="play" disabled={!canChange || !files.length} onClick={onCheck}>Run checks</Button>
          </div>
          {checks.length === 0 && !live ? <p className="ac-note">Run the checks before you publish. Publishing needs them to pass on the files exactly as they are now.</p>
            : <CheckSteps rows={checks} live={live} showOutput />}
          {d.coverReason && checks.length > 0 && !busy && <p className="ac-note">{d.coverReason}</p>}
        </section>

        <section className="ac-section">
          <h4>Diff</h4>
          {d.patch ? <Diff key={d.id + (d.checks ? d.checks.tree : '') + files.length} text={d.patch} />
            : <p className="ac-note">{finished ? 'The branch is no longer in this folder.' : busy ? 'The diff appears when the agent is done.' : 'The diff appears when the change is ready.'}</p>}
          {d.truncated && <p className="ac-note">The diff is long, so only the start is shown here. Open the branch in Git to see all of it.</p>}
        </section>
      </div>

      <div className="ac-review-foot">
        {d.status === 'published' ? (
          <div className="ac-actions">
            <Button size="sm" variant="ghost" icon="refresh" disabled={!!busy} onClick={onRevert}>Revert this change</Button>
          </div>
        ) : (
          <>
            <div className="ac-actions">
              <Button size="sm" variant="primary" icon="rocket" disabled={!canPublish} title={d.coverReason || 'Push this change to main on GitHub'} onClick={onPublish}>Publish to Git</Button>
              <Button size="sm" icon="file" disabled={!canChange || !files.length} onClick={onKeep}>Keep on this computer</Button>
              {d.status !== 'discarded' && <Button size="sm" variant="ghost" icon="trash" disabled={!!busy} onClick={onDiscard}>Discard</Button>}
            </div>
            {!finished && <p className="ac-note">Keep saves the change on a branch on this computer only. Publish sends it to main on GitHub.</p>}
          </>
        )}
      </div>
    </aside>
  );
}

/**
 * The website that may use this Stratos, and the Git repository it updates from. Both can change later on: the website
 * applies at once, and the repository becomes the Git remote origin that updates and publishing use. The setup file
 * offered here is filled in with the repository shown, so new computers install from the same place.
 */
function HostingSettings() {
  const { toast } = useApp();
  const [info, setInfo] = useState(null);
  const [site, setSite] = useState('');
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState('');
  const [savedRepo, setSavedRepo] = useState(false);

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
      return true;
    } catch (e) {
      toast(e.message, 'bad');
      return false;
    } finally {
      setBusy('');
    }
  };

  const getSetup = async () => {
    setBusy('setup');
    try {
      await downloadSetup({ repo: info.repo, website: info.websites[0] || window.location.origin });
      toast('Setup file downloaded. Double-click it on the new computer to install Stratos.', 'ok');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy('');
    }
  };

  return (
    <details className="ac-hosting">
      <summary><Icon name="globe" size={15} />Website and Git repository{info && info.repo && <span className="ac-hosting-sum mono">{info.repo}</span>}</summary>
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
                onClick={async () => { if (await save('repo', { repo }, 'Repository saved. Stratos will update from it.')) setSavedRepo(true); }}>Save repository</Button>
            </div>
            <span className="small muted">Current: {info.repo || 'not set'}. Checked before saving, so an unreachable repository is refused.</span>
          </div>
          {savedRepo && info.repo && (
            <div className="ac-callout">
              <Icon name="checkCircle" size={16} />
              <div className="grow"><b>Repository saved.</b> New computers can now install Stratos from it with the setup file.</div>
              <Button size="sm" variant="primary" icon="download" loading={busy === 'setup'} disabled={!!busy} onClick={getSetup}>Download setup file for this repository</Button>
            </div>
          )}
          <div className="ac-hosting-row">
            <b>One-click setup file</b>
            <span className="small muted">The setup file you download here pulls from the repository shown{info.repo ? <> (<span className="mono">{info.repo}</span>)</> : ''} and opens the website above. Give it to anyone who should get this Stratos on a new computer.</span>
            <div className="row">
              <Button size="sm" icon="download" loading={busy === 'setup' && !savedRepo} disabled={!!busy || !info.repo} title={info.repo ? '' : 'Save a Git repository first'} onClick={getSetup}>Download setup file for this repository</Button>
            </div>
          </div>
        </div>
      )}
    </details>
  );
}

/**
 * Questions about where a new tool goes, so the agent does not have to guess. Fills in the message for the agent from the
 * answers: menu group, dashboard Launchpad, which clouds, who may use it, org and AI needs.
 */
const MENU_GROUPS = ['Deliver', 'Quality', 'Code & health', 'Insights', 'Setup'];
function PlacementWizard({ clouds, onSend, onFill, onSkip, onCancel }) {
  const [f, setF] = useState({ name: '', what: '', menu: 'suggest', launchpad: 'suggest', scope: 'all', picked: [], org: 'suggest', ai: 'suggest', who: 'everyone' });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const togglePick = (id) => set('picked', f.picked.includes(id) ? f.picked.filter((x) => x !== id) : [...f.picked, id]);
  const ok = f.name.trim() && f.what.trim() && (f.scope === 'all' || f.picked.length);
  const yn = (v, yes, no, ask) => (v === 'yes' ? yes : v === 'no' ? no : ask);
  const text = () => {
    const names = clouds.filter((c) => f.picked.includes(c.id)).map((c) => c.name);
    return [
      `Add a new automation tool called "${f.name.trim()}". What it does: ${f.what.trim()}`,
      `Menu: ${f.menu === 'none' ? 'no menu item' : f.menu === 'suggest' ? 'choose the best menu group and tell me which you chose' : `put it in the ${f.menu} group of the left menu`}.`,
      `Dashboard: ${yn(f.launchpad, 'show it on the dashboard Launchpad', 'do not show it on the dashboard', 'decide whether it belongs on the dashboard Launchpad and tell me')}.`,
      `Clouds: ${f.scope === 'all' ? 'it works for all clouds' : `only for ${names.join(', ')}; hide it for the other clouds`}.`,
      `Salesforce org: ${yn(f.org, 'it needs a connected org', 'it does not need an org', 'say whether it needs a connected org')}.`,
      `AI: ${yn(f.ai, 'it uses the Cursor agent', 'it does not use AI', 'say whether AI helps here')}.`,
      `Who can use it: ${f.who === 'everyone' ? 'everyone who signs in' : 'admins only'}.`,
      'Build it the way the existing tools in server/tools are built: the server side, the page, the menu entry and a self-test. Tell me which files you add.',
    ].join('\n');
  };
  const choice = (key, options) => (
    <div className="ac-wz-opts" role="radiogroup">
      {options.map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={f[key] === v} className={`ac-wz-opt ${f[key] === v ? 'on' : ''}`} onClick={() => set(key, v)}>{label}</button>)}
    </div>
  );
  return (
    <div className="ac-wizard">
      <div className="ac-wz-head">
        <div><h3>Add a new automation tool</h3><p>Answer these so the agent puts the tool in the right place. Anything you leave on “You decide” is chosen by the agent, who tells you what it picked.</p></div>
        <button type="button" className="ac-mini" onClick={onCancel} aria-label="Close"><Icon name="x" size={13} /></button>
      </div>
      <div className="ac-wz-grid">
        <label className="ac-wz-f wide"><b>Name</b><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="For example: Permission set checker" /></label>
        <label className="ac-wz-f wide"><b>What does it do?</b><textarea className="input" rows={3} value={f.what} onChange={(e) => set('what', e.target.value)} placeholder="One or two sentences. What goes in, what comes out." /></label>
        <div className="ac-wz-f"><b>Where in the menu?</b>
          <select className="input" value={f.menu} onChange={(e) => set('menu', e.target.value)}>
            <option value="suggest">You decide</option>
            {MENU_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            <option value="none">No menu item</option>
          </select>
        </div>
        <div className="ac-wz-f"><b>On the dashboard Launchpad?</b>{choice('launchpad', [['yes', 'Yes'], ['no', 'No'], ['suggest', 'You decide']])}</div>
        <div className="ac-wz-f wide"><b>Which clouds?</b>
          {choice('scope', [['all', 'All clouds'], ['some', 'Only some clouds']])}
          {f.scope === 'some' && (
            <div className="ac-wz-opts">
              {clouds.map((c) => <button key={c.id} type="button" aria-pressed={f.picked.includes(c.id)} className={`ac-wz-opt ${f.picked.includes(c.id) ? 'on' : ''}`} onClick={() => togglePick(c.id)}>{c.name}</button>)}
            </div>
          )}
        </div>
        <div className="ac-wz-f"><b>Needs a connected Salesforce org?</b>{choice('org', [['yes', 'Yes'], ['no', 'No'], ['suggest', 'You decide']])}</div>
        <div className="ac-wz-f"><b>Uses AI?</b>{choice('ai', [['yes', 'Yes'], ['no', 'No'], ['suggest', 'You decide']])}</div>
        <div className="ac-wz-f"><b>Who can use it?</b>{choice('who', [['everyone', 'Everyone'], ['admins', 'Admins only']])}</div>
      </div>
      <div className="ac-wz-foot">
        <Button size="sm" variant="primary" icon="send" disabled={!ok} title={ok ? '' : 'Give it a name, say what it does, and pick the clouds'} onClick={() => onSend(text())}>Send to the agent</Button>
        <Button size="sm" icon="pencil" disabled={!ok} onClick={() => onFill(text())}>Put it in the message box to edit</Button>
        <button type="button" className="ac-link small" onClick={onSkip}>Skip. Let the agent ask me instead</button>
      </div>
    </div>
  );
}

export default function AdminConsole({ full = false }) {
  const { health, toast, registry } = useApp();
  const [status, setStatus] = useState(null);
  // The model for this chat: empty means the one chosen in Settings. The list is what the Cursor sign-in offers.
  const [pickedModel, setPickedModel] = useStored('ac.model', '');
  const [models, setModels] = useState([]);
  const [wizard, setWizard] = useState(false);
  // The two side panes fold away to a thin rail, so the chat can have the whole width.
  const [listOpen, setListOpen] = useStored('ac.listOpen', true);
  const [reviewOpen, setReviewOpen] = useStored('ac.reviewOpen', true);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState('');
  // The action streaming in this tab: { kind: 'agent' | 'checks', id, startedAt, rows, text, checks, usage, log, stopping }.
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [dev, setDev] = useStored('ac.devView', false);
  // 'change': the agent edits files on its own branch. 'research': it only reads and reports.
  const [mode, setMode] = useStored('ac.mode', 'change');
  const boxRef = useRef(null);
  const [now, setNow] = useState(() => Date.now());
  const threadRef = useRef(null);
  const ctrlRef = useRef(null);

  const loadStatus = useCallback(() => api.get('/api/console').then(setStatus).catch((e) => setError(e.message)), []);
  const loadDetail = useCallback((id) => api.get(`/api/console/requests/${id}`).then(setDetail).catch((e) => setError(e.message)), []);

  const allowed = !!(health && health.adminConsole);
  useEffect(() => { if (allowed) loadStatus(); }, [allowed, loadStatus]);
  useEffect(() => { if (allowed) api.get('/api/ai/models').then((l) => setModels(Array.isArray(l) ? l : [])).catch(() => {}); }, [allowed]);
  useEffect(() => { if (selected) loadDetail(selected); else setDetail(null); }, [selected, loadDetail]);

  // The elapsed timers tick once a second while something runs.
  const running = !!run;
  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  // A request that runs from another tab (or survived a reload) is followed until it is free again.
  const remoteBusy = !run && !!(detail && detail.busy);
  useEffect(() => {
    if (!remoteBusy || !selected) return undefined;
    const t = setInterval(() => { loadDetail(selected); loadStatus(); }, 3000);
    return () => clearInterval(t);
  }, [remoteBusy, selected, loadDetail, loadStatus]);

  // Follows the newest output, unless the admin scrolled up to read something.
  const tail = `${(detail && detail.messages && detail.messages.length) || 0}:${run ? run.rows.length + run.text.length + run.checks.length : 0}`;
  useEffect(() => {
    const el = threadRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [tail]);

  const log = (r, kind, text, at = new Date().toISOString()) => ({ ...r, log: [...r.log, { at, kind, text }].slice(-MAX_LOG) });

  /** Applies one event from the server while an action streams. */
  const handle = (ev) => {
    // Every event shows the run is alive; the page says how long it has been quiet.
    setRun((r) => (r ? { ...r, lastAt: Date.now() } : r));
    if (ev.type === 'request') {
      setSelected(ev.id);
      setRun((r) => r && log({ ...r, id: ev.id }, 'request', `started ${ev.id}`));
      loadStatus();
    } else if (ev.type === 'activity') {
      setRun((r) => r && log({ ...r, rows: upsert(r.rows, ev) }, ev.kind, `${String(ev.status).padEnd(7)} ${ev.label}`, ev.at));
    } else if (ev.type === 'text') {
      setRun((r) => {
        if (!r) return r;
        const last = r.log[r.log.length - 1];
        const chars = (last && last.kind === 'text' ? last.chars : 0) + ev.text.length;
        const line = { at: new Date().toISOString(), kind: 'text', chars, text: `reply   ${chars} characters` };
        return { ...r, text: r.text + ev.text, log: last && last.kind === 'text' ? [...r.log.slice(0, -1), { ...line, at: last.at }] : [...r.log, line].slice(-MAX_LOG) };
      });
    } else if (ev.type === 'usage') {
      setRun((r) => r && log({ ...r, usage: ev }, 'usage', `${ev.model || 'agent'}  in ${fmtNum(ev.usage && ev.usage.inputTokens)}  out ${fmtNum(ev.usage && ev.usage.outputTokens)}  total ${fmtNum(tokensOf(ev.usage))}  ${fmtDur(ev.durationMs)}`, ev.at));
    } else if (ev.type === 'check') {
      setRun((r) => {
        if (!r) return r;
        const before = r.checks.find((x) => x.id === ev.id);
        const next = { ...r, checks: upsert(r.checks, ev) };
        return before && before.status === ev.status ? next : log(next, 'check', `${String(ev.status).padEnd(7)} ${ev.label}`, ev.at);
      });
    } else if (ev.type === 'done') {
      setDetail(ev.request);
      setSelected(ev.request.id);
      loadStatus();
    } else if (ev.type === 'error') {
      setError(ev.error);
      setRun((r) => r && log(r, 'error', ev.error));
    }
  };

  const streamAction = async (kind, url, body, id) => {
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setError('');
    setRun({ kind, id, startedAt: Date.now(), lastAt: Date.now(), rows: [], text: '', checks: [], usage: null, log: [], stopping: false });
    try {
      await stream(url, body, handle, ctrl.signal);
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      if (ctrlRef.current === ctrl) ctrlRef.current = null;
      setRun(null);
    }
  };

  const send = (e) => { e?.preventDefault?.(); sendText(draft.trim()); };
  const model = pickedModel && (!models.length || models.some((m) => m.id === pickedModel)) ? pickedModel : '';

  const sendText = (text) => {
    if (!text || run || busy) return;
    setDraft('');
    setWizard(false);
    // The message shows at once; the server keeps the saved version.
    setDetail((d) => ({ ...(d || { id: selected, title: text, messages: [], files: [], status: 'working' }), status: 'working', messages: [...((d && d.messages) || []), { role: 'user', text, at: new Date().toISOString() }] }));
    const chosen = model || (status && status.model) || '';
    const body = { message: text, mode, ...(chosen ? { model: chosen } : {}) };
    if (selected) streamAction('agent', `/api/console/requests/${selected}/message`, body, selected);
    else streamAction('agent', '/api/console/requests', body, null);
  };

  const checks = () => streamAction('checks', `/api/console/requests/${selected}/checks`, {}, selected);

  /**
   * Stop: asks the server to stop the request (it cancels the agent run or kills the check and lets go of the
   * request), then closes this tab's stream. A new request that has no id yet is stopped by closing the stream: the
   * server stops it as soon as it exists.
   */
  const stop = async (id) => {
    const rid = id || (run && run.id) || null;
    const mine = !!run && (run.id === rid || !run.id);
    if (mine) setRun((r) => r && { ...r, stopping: true });
    if (!rid) {
      if (ctrlRef.current) ctrlRef.current.abort();
      setTimeout(loadStatus, 1500);
      return;
    }
    try {
      const d = await api.post(`/api/console/requests/${rid}/stop`);
      if (rid === selected) setDetail(d);
    } catch (e) {
      setError(e.message);
    }
    if (mine && ctrlRef.current) ctrlRef.current.abort();
    loadStatus();
  };

  /** Delete one request. A running one is stopped first; a published change stays on GitHub. */
  const remove = async (r) => {
    const sure = r.status === 'published'
      ? `Remove "${r.title}" from the list? The published change stays on GitHub and is not undone.`
      : r.status === 'working'
        ? `"${r.title}" is still running. Stop it and delete it? Its branch and folder on this computer are removed. Nothing is published.`
        : `Delete "${r.title}"? Its branch and folder on this computer are removed${r.status === 'kept' ? ', including the kept commit' : ''}. Nothing is published.`;
    if (!window.confirm(sure)) return;
    // This tab's stream for it is closed first, so its end is not shown as an error.
    if (run && run.id === r.id && ctrlRef.current) ctrlRef.current.abort();
    try {
      await api.del(`/api/console/requests/${r.id}`);
      if (selected === r.id) { setSelected(null); setDetail(null); }
      toast('Request deleted.', 'ok');
    } catch (e) {
      setError(e.message);
    }
    loadStatus();
  };

  const clearFinished = async () => {
    const n = ((status && status.requests) || []).filter((r) => CLEARABLE.includes(r.status)).length;
    if (!window.confirm(`Remove ${n} finished request${n === 1 ? '' : 's'} (published, discarded or kept)? Kept changes lose their branch on this computer. Published changes stay on GitHub.`)) return;
    try {
      const out = await api.post('/api/console/clear-finished');
      toast(`${out.removed} request${out.removed === 1 ? '' : 's'} removed.`, 'ok');
      const left = await api.get('/api/console');
      setStatus(left);
      if (selected && !left.requests.some((r) => r.id === selected)) { setSelected(null); setDetail(null); }
    } catch (e) {
      setError(e.message);
      loadStatus();
    }
  };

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
    const server = d.serverChanged ? ' It also changes the server, so people need to restart Stratos after they update.' : '';
    return act('Publishing to main…', `/api/console/requests/${selected}/publish`,
      `Publish "${d.title}" to Git (main on GitHub)? Everyone gets this change the next time they update Stratos.${server}`);
  };
  const discard = () => act('Discarding…', `/api/console/requests/${selected}/discard`,
    'Discard this request? Its branch and folder are removed. Nothing has been published.');
  const revert = async () => {
    const r = await act('Preparing the revert…', `/api/console/requests/${selected}/revert`,
      'Prepare a revert of this change? It becomes a new request, which you still check and publish.');
    if (r && r.id) setSelected(r.id);
  };
  const newRequest = () => { setSelected(null); setDetail(null); setDraft(''); setError(''); };

  /** Puts a suggested message in the box, switches to its mode, and selects the first <blank> so it can be typed over. */
  const pickIdea = (it) => {
    setMode(it.mode || 'change');
    if (it.wizard) { setWizard(true); return; }
    setDraft(it.prompt);
    setTimeout(() => {
      const el = boxRef.current;
      if (!el) return;
      el.focus();
      const i = it.prompt.indexOf('<');
      const j = it.prompt.indexOf('>', i);
      if (i >= 0 && j > i) el.setSelectionRange(i, j + 1);
    }, 0);
  };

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
  const showReview = !!(detail && detail.id);
  const liveHere = run && (run.id === selected || (!run.id && !selected));
  const liveStatus = liveHere ? 'working' : detail && detail.status;
  const finished = detail && FINISHED.includes(detail.status);
  const canStop = liveHere || remoteBusy;
  const reqTokens = ((detail && detail.tokens) || 0) + (liveHere && run.usage ? tokensOf(run.usage.usage) : 0);
  const month = (status && status.usage) || { tokens: 0, consoleTokens: 0 };
  const clearable = reqs.filter((r) => CLEARABLE.includes(r.status)).length;
  const lastActivity = [...messages].reverse().find((m) => m.activity && m.activity.length);
  const consoleLines = liveHere ? run.log
    : lastActivity ? lastActivity.activity.map((a) => ({ at: a.at, kind: a.kind, text: `${String(a.status).padEnd(7)} ${a.label}` })) : [];

  // What to do next, as clickable suggestions above the box: run something now, or put a ready message in the box.
  const nextSteps = (() => {
    if (!detail || !detail.id || finished || liveHere || remoteBusy || busy) return [];
    const files = detail.files || [];
    const steps = [];
    if (files.length && detail.coverReason) steps.push({ label: 'Run the checks', icon: 'play', run: checks, help: 'Runs the self-test and the client build on these exact files' });
    if (files.length && !detail.coverReason) steps.push({ label: 'Publish to Git', icon: 'rocket', run: publish, help: 'The checks passed. Pushes this change to main on GitHub', primary: true });
    if (files.length) {
      steps.push({ label: 'Explain what you changed', icon: 'message', prompt: 'Explain what you changed in plain words and what I should check.', mode: 'research' });
      steps.push({ label: 'Add tests for it', icon: 'flask', prompt: 'Add self-tests for what you changed in scripts/selftest.js.', mode: 'change' });
      steps.push({ label: 'What could go wrong?', icon: 'search', prompt: 'What could go wrong with this change? List the risks and how to check each one.', mode: 'research' });
    } else {
      const lastReply = [...((detail && detail.messages) || [])].reverse().find((m) => m.role === 'assistant');
      if (lastReply && /\?/.test(lastReply.text || '')) steps.push({ label: 'Use your suggested defaults', icon: 'check', prompt: 'Use the defaults you suggested for all of your questions, and go ahead.', mode: 'change', primary: true });
      steps.push({ label: 'Go ahead and make that change', icon: 'pencil', prompt: 'Go ahead and make the change you described.', mode: 'change' });
      steps.push({ label: 'Suggest another approach', icon: 'sparkles', prompt: 'Suggest another approach and the trade-offs.', mode: 'research' });
    }
    return steps;
  })();

  return (
    <>
      <HostingSettings />
      <div className={`ac ${full ? 'full' : ''} ${showReview ? '' : 'no-review'} ${listOpen ? '' : 'l-rail'} ${showReview && !reviewOpen ? 'r-rail' : ''}`}>
        <aside className={`ac-list ${listOpen ? '' : 'rail'}`} aria-label="Requests">
          {!listOpen ? (
            <button type="button" className="ac-rail-btn" onClick={() => setListOpen(true)} title="Show the requests" aria-expanded="false">
              <Icon name="chevRight" size={14} /><span>Requests{reqs.length ? ` (${reqs.length})` : ''}</span>
            </button>
          ) : (
            <div className="ac-pane-head">
              <button type="button" className="ac-fold" onClick={() => setListOpen(false)} title="Fold the requests away" aria-expanded="true" aria-label="Fold the requests away"><Icon name="chevDown" size={14} /></button>
              <b>Requests</b>
              <span className="grow" />
              <Button size="sm" icon="plus" onClick={newRequest} disabled={!!liveHere && !selected}>New</Button>
            </div>
          )}
          {listOpen && <div className="ac-list-body">
            {reqs.length === 0 && (
              <div className="ac-empty small">
                <Icon name="message" size={20} />
                <b>No requests yet</b>
                <span>Describe a change in the chat to start one. Each request gets its own branch.</span>
              </div>
            )}
            {reqs.map((r) => {
              const isRunning = r.status === 'working' || (run && run.id === r.id);
              return (
                <div key={r.id} className={`ac-item ${selected === r.id ? 'on' : ''} ${isRunning ? 'running' : ''}`}>
                  <button type="button" className="ac-item-main" onClick={() => setSelected(r.id)}>
                    <span className="ac-item-t">{r.title}</span>
                    <span className="ac-item-meta">
                      <StatusTag status={isRunning ? 'working' : r.status} />
                      <small>{timeAgo(r.updatedAt)}</small>
                      {r.tokens ? <small className="mono" title={`${fmtNum(r.tokens)} tokens`}>{fmtTokens(r.tokens)} tok</small> : null}
                    </span>
                  </button>
                  <div className="ac-item-acts">
                    {isRunning && (
                      <button type="button" className="ac-mini stop" title="Stop this request" onClick={() => stop(r.id)} disabled={!!(run && run.stopping && run.id === r.id)}>
                        <Icon name="stop" size={10} />Stop
                      </button>
                    )}
                    <button type="button" className="ac-mini del" title={r.status === 'published' ? 'Remove from the list' : 'Delete this request'} aria-label={`Delete ${r.title}`} onClick={() => remove(r)}>
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>}
          {listOpen && clearable > 0 && (
            <div className="ac-list-foot">
              <button type="button" className="ac-link small" onClick={clearFinished}><Icon name="trash" size={12} />Clear finished ({clearable})</button>
            </div>
          )}
        </aside>

        <section className="ac-chat" aria-label="Chat with the agent">
          <div className="ac-head">
            <div className="ac-head-main">
              <h2 title={detail && detail.title}>{detail && detail.id ? detail.title : 'New request'}</h2>
              <div className="ac-head-meta">
                <span className="ac-powered" title="Requests are done by the Cursor agent, using your Cursor sign-in"><Icon name="sparkles" size={11} />Cursor agent</span>
                {liveStatus && <StatusTag status={liveStatus} />}
                {status && status.repo && !detail && <span className="small muted">Starts from the latest main on GitHub</span>}
              </div>
            </div>
            <div className="ac-meter mono" title={`Tokens used. This request: ${fmtNum(reqTokens)}. This month: ${fmtNum(month.tokens)} in all, ${fmtNum(month.consoleTokens)} in the Admin Console.`}>
              <span className="ac-meter-h">Tokens</span>
              {detail && detail.id && <span>request <b>{fmtTokens(reqTokens)}</b></span>}
              <span>console <b>{fmtTokens(month.consoleTokens)}</b></span>
              <span>month <b>{fmtTokens(month.tokens)}</b></span>
            </div>
            <button type="button" className={`ac-toggle ${dev ? 'on' : ''}`} aria-pressed={!!dev} title="Show the raw timeline lines" onClick={() => setDev(!dev)}>
              <Icon name="terminal" size={13} />Console
            </button>
            {!full && (
              <a className="ac-toggle" href="#/admin-console/full" target="_blank" rel="noopener noreferrer" title="Open the Admin Console in its own browser tab, with the whole window to work in">
                <Icon name="external" size={13} />New tab
              </a>
            )}
          </div>
          {status && (status.warnings || []).map((w) => <div key={w} className="ac-warn">{w}</div>)}
          {error && <div className="ac-error" role="alert"><span className="grow">{error}</span><button type="button" className="ac-mini" onClick={() => setError('')} aria-label="Dismiss"><Icon name="x" size={12} /></button></div>}

          <div className="ac-thread" ref={threadRef}>
            {messages.length === 0 && !run && wizard && (
              <PlacementWizard
                clouds={(registry && registry.clouds) || []}
                onCancel={() => setWizard(false)}
                onSend={(t) => sendText(t)}
                onFill={(t) => { setDraft(t); setWizard(false); setTimeout(() => boxRef.current && boxRef.current.focus(), 0); }}
                onSkip={() => { setWizard(false); const it = LAB[0].items[0]; setDraft(it.prompt); setTimeout(() => boxRef.current && boxRef.current.focus(), 0); }}
              />
            )}
            {messages.length === 0 && !run && !wizard && (
              <div className="ac-lab">
                <div className="ac-lab-head">
                  <span className="ac-welcome-ico"><Icon name="sparkles" size={22} /></span>
                  <div>
                    <h3>Stratos Lab</h3>
                    <p>Work with the Cursor agent on this project: build a tool, fix something, or investigate first. Each job gets its own branch, and nothing reaches Git until you publish it.</p>
                  </div>
                </div>
                {LAB.map((g) => (
                  <section key={g.group} className="ac-lab-group">
                    <h4>{g.group}</h4>
                    <p className="ac-lab-hint">{g.hint}</p>
                    <div className="ac-lab-cards">
                      {g.items.map((it) => (
                        <button key={it.title} type="button" className="ac-lab-card" onClick={() => pickIdea(it)}>
                          <span className="ac-lab-ico"><Icon name={it.icon} size={16} /></span>
                          <span className="ac-lab-t"><b>{it.title}</b><small>{it.text}</small></span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
                <p className="ac-lab-foot">Or type your own request below. Not sure how to word it? Pick a card, then change the parts in &lt;angle brackets&gt;.</p>
              </div>
            )}
            {messages.map((m, i) => <Message key={`${i}-${m.at || ''}`} m={m} dev={dev} />)}
            {liveHere && run.kind === 'agent' && (
              <div className="ac-turn assistant live">
                <div className="ac-who"><span className="ac-dot live" />Agent</div>
                <WorkBlock rows={run.rows} live startedAt={run.startedAt} state={stateLine(run, now)} dev={dev} now={now} />
                <div className="ac-live-text">{run.text ? <Markdown text={run.text} /> : <span className="ac-caret" />}</div>
                {run.usage && <UsageLine model={run.usage.model} usage={run.usage.usage} durationMs={run.usage.durationMs} />}
              </div>
            )}
            {liveHere && run.kind === 'checks' && (
              <div className="ac-turn sys live">
                <div className="ac-who"><span className="spin ac-spin" />{stateLine(run, now)}<span className="ac-work-time mono">{fmtDur(now - run.startedAt)}</span></div>
                <CheckSteps rows={run.checks} live showOutput />
              </div>
            )}
            {busy && <div className="ac-state"><span className="spin ac-spin" />{busy}</div>}
          </div>

          {dev && (
            <div className="ac-console" aria-label="Console">
              <div className="ac-console-head mono"><span>console</span><span>{consoleLines.length} lines</span></div>
              <div className="ac-console-body">
                {consoleLines.length === 0 ? <div className="ac-raw muted">Nothing yet. Lines appear here while the agent works.</div>
                  : consoleLines.map((l, i) => <div key={i} className={`ac-raw k-${l.kind}`}>{rawLine(l.at, l.kind, l.text)}</div>)}
              </div>
            </div>
          )}

          <form className="ac-composer" onSubmit={send}>
            {nextSteps.length > 0 && (
              <div className="ac-next" aria-label="Suggested next steps">
                <span className="ac-next-l">Suggested next</span>
                {nextSteps.map((s) => (
                  <button key={s.label} type="button" className={`ac-next-chip ${s.primary ? 'primary' : ''}`} title={s.help || 'Puts this message in the box. Press Enter to send it.'}
                    onClick={() => (s.run ? s.run() : pickIdea(s))}>
                    <Icon name={s.icon} size={13} />{s.label}
                  </button>
                ))}
              </div>
            )}
            <div className={`ac-box ${liveHere ? 'busy' : ''} ${mode === 'research' ? 'research' : ''}`}>
              <textarea
                ref={boxRef}
                value={draft}
                rows={2}
                placeholder={finished ? 'This request is finished. Start a new request for another change.'
                  : mode === 'research' ? 'Ask a question about the project. The agent only reads and reports…'
                    : selected ? 'Ask for the next change, or ask for a fix…' : 'Describe what to build or change…'}
                disabled={!!(status && !status.available) || !!finished}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              />
              <div className="ac-box-foot">
                {models.length > 0 ? (
                  <label className="ac-model" title="The model the agent uses for your next message. Leave it on Settings default to use the one chosen in Settings.">
                    <Icon name="cpu" size={12} />
                    <select aria-label="Model" value={model} disabled={!!run} onChange={(e) => setPickedModel(e.target.value)}>
                      <option value="">{`Settings default${status && status.model ? ` (${(models.find((m) => m.id === status.model) || { name: status.model }).name})` : ''}`}</option>
                      {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <span className="ac-model mono" title="The model the agent uses (change it in Settings)"><Icon name="cpu" size={12} />{(status && status.model) || 'agent'}</span>
                )}
                <div className="ac-seg" role="group" aria-label="What the agent may do">
                  <button type="button" className={mode === 'change' ? 'on' : ''} aria-pressed={mode === 'change'} onClick={() => setMode('change')} title="The agent may edit files on this request's own branch">Change</button>
                  <button type="button" className={mode === 'research' ? 'on' : ''} aria-pressed={mode === 'research'} onClick={() => setMode('research')} title="The agent only reads the code and reports. No files change">Research</button>
                </div>
                <span className="grow" />
                <MicButton small get={() => draft} set={setDraft} disabled={!!run || !!busy || !!finished || !!(status && !status.available)} />
                {canStop ? (
                  <Button type="button" size="sm" variant="danger" icon="stop" loading={!!(run && run.stopping)} onClick={() => stop(liveHere ? run.id : selected)}>Stop</Button>
                ) : (
                  <Button size="sm" variant="primary" icon="send" disabled={!draft.trim() || !!busy || !!run || !!finished}>Send</Button>
                )}
                <span className="ac-hint">{mode === 'research' ? 'Research: reads and reports, changes no files.' : 'Change: edits files on its own branch.'} Enter to send, Shift+Enter for a new line.</span>
              </div>
            </div>
          </form>
        </section>

        {showReview && (
          <Review
            d={{ ...detail, status: liveStatus || detail.status }}
            checkRows={liveHere && run.kind === 'checks' ? run.checks : null}
            busy={busy || liveHere || remoteBusy}
            open={reviewOpen} onFold={() => setReviewOpen(!reviewOpen)}
            onCheck={checks} onKeep={keep} onPublish={publish} onDiscard={discard} onRevert={revert}
          />
        )}
      </div>
    </>
  );
}
