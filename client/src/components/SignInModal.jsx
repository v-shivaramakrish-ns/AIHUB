import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { API_BASE, api, probeHelper } from '../lib.js';
import { Icon, Logo } from '../ui.jsx';
import { CursorMark } from './Brand.jsx';
import './signin.css';

const PHASES = ['Opening cursor.com', 'Waiting for you to sign in', 'Opening your workspace'];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const WIN = /win/i.test(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent);

/** What each check is called and why it matters. The server answers whether it passed and what to do when it did not. */
const META = {
  stratos: { title: 'Stratos is running', why: 'The Stratos program on this computer', icon: 'cpu' },
  website: { title: 'Stratos accepts this website', why: 'Your computer lets this page talk to Stratos', icon: 'link' },
  node: { title: 'Node.js 18 or newer', why: 'Runs Stratos on this computer', icon: 'terminal' },
  storage: { title: 'A place to save your work', why: 'Reports and settings are kept in a folder on this computer', icon: 'db' },
  sdk: { title: 'Cursor SDK', why: 'Signs you in and powers the AI assistant', icon: 'sparkles' },
  cursor: { title: 'Connection to Cursor', why: 'Stratos reaches Cursor to sign you in', icon: 'globe' },
  sfcli: { title: 'Salesforce CLI', why: 'Connects your Salesforce orgs', icon: 'cloud' },
  java: { title: 'Java 11 or newer', why: 'Runs the PMD code scan', icon: 'coffee', optional: true },
  pmd: { title: 'PMD code analyzer', why: 'Finds problems in Apex and Lightning code', icon: 'code', optional: true },
};

/** The command that starts Stratos allowing this website, for the person's operating system. */
function startCommand() {
  const origin = window.location.origin;
  return WIN ? `$env:STRATOS_ALLOWED_ORIGINS = "${origin}"; npm run serve` : `STRATOS_ALLOWED_ORIGINS=${origin} npm run serve`;
}

/** The steps, in the order they run. The first two exist only when this page is hosted away from Stratos. */
function buildSteps() {
  const ids = [...(API_BASE ? ['stratos', 'website'] : []), 'node', 'storage', 'sdk', 'cursor', 'sfcli', 'java', 'pmd'];
  return ids.map((id) => ({ id, ...META[id] }));
}

const ok = (detail) => ({ status: 'ok', detail });
const bad = (detail, fix) => ({ status: 'bad', detail, fix });

/** Asks one question and returns { status, detail, fix }. Never throws. */
async function check(id) {
  try {
    if (id === 'stratos') {
      const r = await probeHelper();
      return r.running ? ok(`Answering at ${API_BASE}`) : bad(`Nothing is answering at ${API_BASE}.`, {
        steps: ['Open a terminal in the Stratos folder on this computer.', 'Start Stratos so it allows this website. This page notices on its own once it is running.'],
        commands: [startCommand()],
      });
    }
    if (id === 'website') {
      const r = await probeHelper();
      if (!r.running) return { status: 'wait', detail: 'Waiting for Stratos to start' };
      return r.allowed ? ok('This website is allowed') : bad('Stratos is running but was not told to allow this website.', {
        steps: ['Stop Stratos (press Ctrl+C in its terminal).', 'Start it again with the command below, which allows this website.'],
        commands: [startCommand()],
      });
    }
    const r = await api.get(`/api/auth/checks/${id}`);
    if (r.ok) return ok(r.detail);
    return { status: r.level === 'warn' ? 'warn' : 'bad', detail: r.detail, fix: r.fix };
  } catch (e) {
    return bad(e.message || 'The check could not finish.');
  }
}

function Node({ status, index }) {
  return (
    <span className={`su-node ${status}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={status} className="su-node-in" initial={{ scale: 0.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 22 }}>
          {status === 'run' ? <span className="spin" />
            : status === 'ok' ? <Icon name="check" size={15} stroke={3} />
              : status === 'bad' ? <Icon name="x" size={15} stroke={3} />
                : status === 'warn' ? <Icon name="alert" size={14} stroke={2.6} />
                  : status === 'wait' ? <Icon name="clock" size={14} stroke={2.4} />
                    : index + 1}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** What to do about a check that did not pass: the steps, commands that copy with one click and a download link. */
function Fix({ fix }) {
  const [copied, setCopied] = useState('');
  const copy = (text) => { navigator.clipboard?.writeText(text).then(() => { setCopied(text); setTimeout(() => setCopied(''), 1600); }, () => {}); };
  return (
    <motion.div className="su-fix" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
      <div className="su-fix-in">
        <div className="su-fix-title"><Icon name="wrench" size={14} />What to do</div>
        <ol>{fix.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        {(fix.commands || []).map((c) => (
          <div key={c} className="su-cmd">
            <code>{c}</code>
            <button type="button" onClick={() => copy(c)} aria-label="Copy this command"><Icon name={copied === c ? 'check' : 'copy'} size={13} />{copied === c ? 'Copied' : 'Copy'}</button>
          </div>
        ))}
        {fix.url && <a className="su-link" href={fix.url} target="_blank" rel="noreferrer"><Icon name="external" size={13} />{fix.urlLabel || 'Open the page'}</a>}
      </div>
    </motion.div>
  );
}

/**
 * The sign-in popup. Pressing Validate checks this computer one step at a time. A step that fails says what to do and can
 * be run again on its own; running it again carries on from there. Once everything required passes, the black
 * Cursor button signs the person in.
 */
export default function SignInModal({ info, onClose, onSignedIn, onReady }) {
  const steps = useMemo(buildSteps, []);
  const [res, setRes] = useState(() => Object.fromEntries(steps.map((s) => [s.id, { status: 'idle', detail: '' }])));
  const [opened, setOpened] = useState({});
  const [started, setStarted] = useState(false);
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
   * Runs step `from` and the steps after it. When Stratos itself is not answering nothing after it can be checked, so
   * those steps wait; every other step is checked even if one before it failed, so the person sees the whole picture.
   */
  const run = useCallback(async (from, { silent = false } = {}) => {
    const mine = ++token.current;
    setStarted(true);
    let down = false;
    for (let i = from; i < steps.length; i++) {
      if (token.current !== mine) return;
      const s = steps[i];
      if (down) { set(s.id, { status: 'wait', detail: 'Waiting for Stratos to start' }); continue; }
      if (!silent) set(s.id, { status: 'run', detail: '' });
      const [r] = await Promise.all([check(s.id), silent ? null : pause(420)]);
      if (token.current !== mine) return;
      set(s.id, r);
      if ((s.id === 'stratos' || s.id === 'website') && r.status !== 'ok') down = true;
    }
  }, [steps, set]);

  useEffect(() => () => { token.current += 1; }, []);

  // While Stratos is not answering, look again every few seconds without flicker, so starting it needs no click.
  useEffect(() => {
    const away = steps.some((s) => (s.id === 'stratos' || s.id === 'website') && res[s.id].status === 'bad');
    if (!away) return undefined;
    const t = setInterval(() => run(0, { silent: true }), 4000);
    return () => clearInterval(t);
  }, [res, steps, run]);

  const required = steps.filter((s) => !s.optional);
  const passed = steps.filter((s) => res[s.id].status === 'ok').length;
  const ready = started && required.every((s) => res[s.id].status === 'ok');
  const running = steps.some((s) => res[s.id].status === 'run');
  const failed = required.filter((s) => res[s.id].status === 'bad');
  const optionalMissing = steps.filter((s) => s.optional && res[s.id].status === 'warn');
  const firstFail = steps.findIndex((s) => res[s.id].status === 'bad');

  // Once this hosted page can talk to Stratos, let the page load the session so sign-in can start.
  useEffect(() => {
    if (!API_BASE || readySent.current || !info || !info.helper) return;
    if (res.stratos?.status === 'ok' && res.website?.status === 'ok') { readySent.current = true; if (onReady) onReady(); }
  }, [res, info, onReady]);

  // ---- the Cursor sign-in itself ----
  const closeTab = () => { try { tab.current && tab.current.close(); } catch { /* already closed */ } tab.current = null; };
  const stop = () => { clearTimeout(timer.current); timer.current = null; loginId.current = null; };
  const fail = useCallback((message) => { stop(); closeTab(); setPhase('error'); setError(message); }, []);
  const done = useCallback((session) => { stop(); closeTab(); setPhase('done'); setTimeout(() => onSignedIn(session), 700); }, [onSignedIn]);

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
  const pct = Math.round((passed / steps.length) * 100);

  let headline = 'We check this computer first';
  let sub = `${steps.length} quick checks. Press Validate and each one runs in turn.`;
  let tone = 'idle';
  if (running) { headline = 'Checking this computer'; sub = `Step ${Math.min(steps.length, steps.findIndex((s) => res[s.id].status === 'run') + 1)} of ${steps.length}`; tone = 'run'; }
  else if (started && failed.length) { headline = failed.length === 1 ? '1 thing needs your attention' : `${failed.length} things need your attention`; sub = 'Follow the steps under the check marked in red, then press Run again on it. Checks that already passed are not repeated.'; tone = 'bad'; }
  else if (ready) { headline = 'Your computer is ready'; sub = optionalMissing.length ? `${optionalMissing.length} optional tool${optionalMissing.length === 1 ? ' is' : 's are'} missing. They only switch off the PMD code scan.` : 'Everything Stratos needs is in place.'; tone = 'ok'; }

  return (
    <MotionConfig reducedMotion="user">
      <motion.div className="su-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <motion.div className="su-modal" role="dialog" aria-modal="true" aria-labelledby="su-title" tabIndex={-1} ref={dialog}
          initial={{ opacity: 0, y: 28, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
          <button type="button" className="su-x" aria-label="Close" onClick={close}><Icon name="x" size={18} /></button>
          <div className="su-sky" aria-hidden="true"><i /><i /><i /></div>

          <header className="su-head">
            <Logo size={44} />
            <div>
              <h2 id="su-title">Sign in to Stratos</h2>
              <p>Make sure this computer has everything it needs, then sign in with Cursor.</p>
            </div>
          </header>

          <section className={`su-sum ${tone}`} aria-live="polite">
            <div className="su-sum-top">
              <div>
                <b>{headline}</b>
                <span>{sub}</span>
              </div>
              <button type="button" className="su-validate" onClick={() => run(0)} disabled={running || busy}>
                <Icon name={started ? 'refresh' : 'play'} size={14} stroke={started ? 2 : 2.4} />{running ? 'Validating…' : started ? 'Validate again' : 'Validate'}
              </button>
            </div>
            <div className="su-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Checks passed">
              <motion.i animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 160, damping: 24 }} />
            </div>
            <div className="su-count">{passed} of {steps.length} passed</div>
          </section>

          <ol className="su-path" aria-label="Prerequisites">
            {steps.map((s, i) => {
              const r = res[s.id];
              const hasFix = r.fix && (r.status === 'bad' || r.status === 'warn');
              const show = hasFix && (opened[s.id] ?? r.status === 'bad');
              return (
                <motion.li key={s.id} layout="position" className={`su-step ${r.status} ${show ? 'open' : ''}`}
                  initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.12 + i * 0.045, duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}>
                  <div className="su-step-row">
                    <Node status={r.status} index={i} />
                    <div className="su-step-body">
                      <b>{s.title}{s.optional && <em>optional</em>}</b>
                      <span>{r.detail || s.why}</span>
                    </div>
                    {hasFix && <button type="button" className="su-ghost" onClick={() => setOpened((o) => ({ ...o, [s.id]: !show }))} aria-expanded={show}>{show ? 'Hide steps' : r.status === 'warn' ? 'How to add it' : 'How to fix'}<Icon name="chevDown" size={13} style={{ transform: show ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} /></button>}
                    {(r.status === 'bad' || r.status === 'warn') && !busy && !running && (
                      <button type="button" className="su-rerun" onClick={() => run(i)} aria-label={`Run ${s.title} again`}><Icon name="refresh" size={13} />Run again</button>
                    )}
                  </div>
                  <AnimatePresence initial={false}>{show && <Fix key="fix" fix={r.fix} />}</AnimatePresence>
                </motion.li>
              );
            })}
          </ol>

          {blocked && <div className="su-note warn" role="alert"><Icon name="alert" size={16} />This server is not set up for sign-ins yet. Ask the administrator to allow your company domain.</div>}

          <motion.button type="button" className={`su-btn ${phase === 'done' ? 'ok' : ''} ${ready && !busy ? 'go' : ''}`} onClick={start} disabled={!ready || busy || blocked} whileTap={ready && !busy ? { scale: 0.985 } : undefined}>
            {phase === 'done' ? <Icon name="check" size={20} stroke={2.6} /> : busy ? <span className="spin" /> : <CursorMark />}
            <span>{phase === 'done' ? 'Signed in' : phase === 'opening' ? 'Opening Cursor…' : phase === 'waiting' ? 'Waiting for Cursor…' : 'Sign in with Cursor'}</span>
            {!busy && <Icon name="arrowRight" size={17} />}
          </motion.button>
          {!ready && !busy && <p className="su-hint">{started && firstFail >= 0 ? `Fix "${steps[firstFail].title}" to continue.` : 'Sign in unlocks once every required check passes.'}</p>}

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
        </motion.div>
      </motion.div>
    </MotionConfig>
  );
}
