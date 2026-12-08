import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE, api, probeHelper } from '../lib.js';
import { Icon, Logo } from '../ui.jsx';
import { CursorMark } from './Brand.jsx';

const PHASES = ['Opening cursor.com', 'Waiting for you to sign in', 'Opening your workspace'];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (detail) => ({ status: 'ok', detail });
const bad = (detail) => ({ status: 'bad', detail });

/** The steps of the path. The first two exist only when this page is hosted away from Stratos. */
function buildSteps() {
  const remote = !!API_BASE;
  return [
    ...(remote ? [
      { id: 'stratos', title: 'Stratos is running', sub: 'The Stratos program on this computer' },
      { id: 'website', title: 'Stratos accepts this website', sub: 'Your computer lets this page talk to it' },
    ] : []),
    { id: 'cursor', title: 'Cursor connection', sub: 'Stratos can reach Cursor to sign you in' },
    { id: 'sfcli', title: 'Salesforce CLI', sub: 'Used to work with your orgs', optional: true },
  ];
}

/** Asks one question and returns { status, detail }. Never throws. */
async function check(id) {
  try {
    if (id === 'stratos') {
      const r = await probeHelper();
      return r.running ? ok(`Answering at ${API_BASE}`) : bad(`Nothing is answering at ${API_BASE}`);
    }
    if (id === 'website') {
      const r = await probeHelper();
      if (!r.running) return { status: 'wait', detail: 'Waiting for the step above' };
      return r.allowed ? ok('This website is allowed') : bad('Stratos was started without this website\u2019s address');
    }
    const r = await api.get(`/api/auth/checks/${id}`);
    if (r.ok) return ok(r.detail);
    return id === 'sfcli' ? { status: 'warn', detail: r.detail } : bad(r.detail);
  } catch (e) {
    return bad(e.message || 'The check failed');
  }
}

/** The command that starts Stratos allowing this website, for the person's operating system. */
function startCommand() {
  const origin = window.location.origin;
  return /win/i.test(navigator.platform || navigator.userAgent)
    ? `$env:STRATOS_ALLOWED_ORIGINS = "${origin}"; npm run serve`
    : `STRATOS_ALLOWED_ORIGINS=${origin} npm run serve`;
}

function StepNode({ status, index }) {
  if (status === 'run') return <span className="su-node run"><span className="spin" /></span>;
  if (status === 'ok') return <span className="su-node ok"><Icon name="check" size={14} stroke={3} /></span>;
  if (status === 'bad') return <span className="su-node bad"><Icon name="x" size={14} stroke={3} /></span>;
  if (status === 'warn') return <span className="su-node warn"><Icon name="alert" size={13} stroke={2.6} /></span>;
  return <span className="su-node">{index + 1}</span>;
}

/**
 * The sign-in popup. A path of checks runs first (what has to be in place on this computer); a failed check can be run
 * again on its own. When the required ones pass, the black Cursor button signs the person in.
 */
export default function SignInModal({ info, onClose, onSignedIn, onReady }) {
  const steps = useMemo(buildSteps, []);
  const [res, setRes] = useState(() => Object.fromEntries(steps.map((s) => [s.id, { status: 'idle', detail: '' }])));
  const [copied, setCopied] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const token = useRef(0);
  const readySent = useRef(false);
  const loginId = useRef(null);
  const timer = useRef(null);
  const tab = useRef(null);
  const dialog = useRef(null);

  const set = useCallback((id, v) => setRes((m) => ({ ...m, [id]: v })), []);

  /**
   * Runs step `from`, then the steps after it while nothing required has failed. With `again`, a step that is still not
   * fine ends the run there, so a person re-running one step does not touch the others until it passes.
   */
  const run = useCallback(async (from, { silent = false, again = false } = {}) => {
    const mine = ++token.current;
    let blocked = false;
    for (let i = from; i < steps.length; i++) {
      if (token.current !== mine) return;
      const s = steps[i];
      if (blocked) { set(s.id, { status: 'wait', detail: 'Waiting for the steps above' }); continue; }
      if (!silent) set(s.id, { status: 'run', detail: '' });
      const [r] = await Promise.all([check(s.id), silent ? null : pause(380)]);
      if (token.current !== mine) return;
      set(s.id, r);
      if (r.status === 'bad' || r.status === 'wait') blocked = true;
      if (again && i === from && r.status !== 'ok') return;
    }
  }, [steps, set]);

  useEffect(() => { run(0); return () => { token.current += 1; }; }, [run]);

  // While Stratos is not answering, look again every few seconds without flicker, so fixing it needs no click.
  useEffect(() => {
    const down = steps.some((s) => (s.id === 'stratos' || s.id === 'website') && res[s.id].status === 'bad');
    if (!down) return undefined;
    const t = setInterval(() => run(0, { silent: true }), 4000);
    return () => clearInterval(t);
  }, [res, steps, run]);

  const required = steps.filter((s) => !s.optional);
  const ready = required.every((s) => res[s.id].status === 'ok');
  const running = steps.some((s) => res[s.id].status === 'run');

  // Once this hosted page can talk to Stratos, let the page load the session so sign-in can start.
  useEffect(() => {
    if (!API_BASE || readySent.current || !info || !info.helper) return;
    if (res.stratos?.status === 'ok' && res.website?.status === 'ok') { readySent.current = true; if (onReady) onReady(); }
  }, [res, info, onReady]);

  const rerun = (i) => run(i, { again: true });
  const copy = () => { navigator.clipboard?.writeText(startCommand()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => {}); };

  // ---- the Cursor sign-in itself ----
  const closeTab = () => { try { tab.current && tab.current.close(); } catch { /* already closed */ } tab.current = null; };
  const stop = () => { clearTimeout(timer.current); timer.current = null; loginId.current = null; };
  const fail = useCallback((message) => { stop(); closeTab(); setPhase('error'); setError(message); }, []);
  const done = useCallback((session) => { stop(); closeTab(); setPhase('done'); setTimeout(() => onSignedIn(session), 500); }, [onSignedIn]);

  const poll = useCallback(() => {
    timer.current = setTimeout(async () => {
      const id = loginId.current;
      if (!id) return;
      try {
        const p = await api.get(`/api/auth/login/${id}`);
        if (p.signedIn) return done(p);
        if (p.done) return fail(p.error || 'The sign-in did not finish. Try again.');
      } catch { /* the server blinked, keep waiting */ }
      if (loginId.current === id) poll();
    }, 1500);
  }, [done, fail]);

  const start = async () => {
    setError('');
    setPhase('opening');
    try { tab.current = window.open('about:blank', '_blank'); if (tab.current) tab.current.opener = null; } catch { tab.current = null; }
    try {
      const r = await api.post('/api/auth/login');
      if (r.signedIn) return done(r);
      loginId.current = r.loginId;
      setUrl(r.url || '');
      if (tab.current && r.url) tab.current.location.href = r.url;
      setPhase('waiting');
      poll();
    } catch (e) {
      fail(e.message);
    }
    return undefined;
  };
  const cancel = () => {
    if (loginId.current) api.del(`/api/auth/login/${loginId.current}`).catch(() => {});
    stop(); closeTab(); setPhase('idle');
  };
  useEffect(() => () => { clearTimeout(timer.current); }, []);

  const close = () => { if (loginId.current) cancel(); onClose(); };
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    if (dialog.current) dialog.current.focus();
    return () => window.removeEventListener('keydown', key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = ['opening', 'waiting', 'done'].includes(phase);
  const blocked = info && info.accessConfigured === false;
  const stage = phase === 'opening' ? 0 : phase === 'waiting' ? 1 : phase === 'done' ? 2 : -1;
  const failedStratos = steps.some((s) => (s.id === 'stratos' || s.id === 'website') && res[s.id].status === 'bad');

  return (
    <div className="su-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="su-modal" role="dialog" aria-modal="true" aria-labelledby="su-title" tabIndex={-1} ref={dialog}>
        <button type="button" className="su-x" aria-label="Close" onClick={close}><Icon name="x" size={18} /></button>

        <header className="su-head">
          <Logo size={40} />
          <div>
            <h2 id="su-title">Sign in to Stratos</h2>
            <p>First we check that this computer is ready.</p>
          </div>
        </header>

        <ol className="su-path" aria-label="Prerequisites">
          {steps.map((s, i) => {
            const r = res[s.id];
            return (
              <li key={s.id} className={`su-step ${r.status}`}>
                <StepNode status={r.status} index={i} />
                <div className="su-step-body">
                  <b>{s.title}{s.optional && <em>recommended</em>}</b>
                  <span>{r.detail || s.sub}</span>
                </div>
                {(r.status === 'bad' || r.status === 'warn') && !busy && (
                  <button type="button" className="su-rerun" onClick={() => rerun(i)} aria-label={`Run ${s.title} again`}><Icon name="refresh" size={13} />Run again</button>
                )}
              </li>
            );
          })}
        </ol>

        {failedStratos && (
          <button type="button" className="su-copy" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Command copied' : 'Copy the command that starts Stratos'}</button>
        )}

        <div className={`su-state ${ready ? 'ok' : ''}`} role="status">
          {running ? 'Checking this computer…' : ready ? 'Your computer is ready.' : 'Fix the step marked in red, then run it again.'}
        </div>

        {blocked && <div className="su-note warn" role="alert"><Icon name="alert" size={16} />This server is not set up for sign-ins yet. Ask the administrator to allow your company domain.</div>}

        <button type="button" className={`su-btn ${phase === 'done' ? 'ok' : ''}`} onClick={start} disabled={!ready || busy || blocked}>
          {phase === 'done' ? <Icon name="check" size={20} stroke={2.6} /> : busy ? <span className="spin" /> : <CursorMark />}
          <span>{phase === 'done' ? 'Signed in' : phase === 'opening' ? 'Opening Cursor…' : phase === 'waiting' ? 'Waiting for Cursor…' : 'Sign in with Cursor'}</span>
          {!busy && <Icon name="arrowRight" size={17} />}
        </button>

        {stage >= 0 && (
          <ol className="su-phases" role="status">
            {PHASES.map((p, i) => <li key={p} className={i < stage ? 'done' : i === stage ? 'run' : ''}><span>{i < stage ? <Icon name="check" size={12} stroke={3} /> : i + 1}</span>{p}</li>)}
          </ol>
        )}
        {phase === 'waiting' && (
          <div className="su-wait">
            <p>Finish the sign-in in the Cursor tab. This page keeps waiting, so take your time.</p>
            <div>
              {url && <a href={url} target="_blank" rel="noreferrer"><Icon name="external" size={13} />Open the sign-in page again</a>}
              <button type="button" onClick={cancel}>Cancel</button>
            </div>
          </div>
        )}
        {error && <div className="su-note bad" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}

        <p className="su-foot"><Icon name="lock" size={13} />Stratos never sees your Cursor password. Only your account can open your reports.</p>
      </div>
    </div>
  );
}
