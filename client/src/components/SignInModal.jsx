import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { API_BASE, api, probeHelper } from '../lib.js';
import { Icon, Logo } from '../ui.jsx';
import { CursorMark } from './Brand.jsx';
import Pal from './Pal.jsx';
import TermsDialog from './TermsDialog.jsx';
import './signin.css';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const WIN = /win/i.test(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent);
const SPARK = ['#fe7c39', '#e669a2', '#7c5cff'];

/**
 * What each check is called and why it matters. `busy` is what the step says while it runs. The server answers whether
 * a check passed and what to do when it did not.
 */
const META = {
  stratos: { title: 'Stratos on this computer', why: 'The small program that runs next to your browser', busy: 'Looking for Stratos. If your browser asks to allow access to devices on your network, choose Allow', icon: 'cpu' },
  website: { title: 'Browser permission', why: 'Lets this page talk to Stratos on your computer', busy: 'Checking the permission', icon: 'link' },
  node: { title: 'Node.js 18 or newer', why: 'The engine that runs Stratos', busy: 'Checking Node.js', icon: 'terminal' },
  storage: { title: 'Saving your work', why: 'Reports and settings are saved in a folder on this computer', busy: 'Checking that Stratos can save files', icon: 'db' },
  setup: { title: 'One-time setup', why: 'Start Stratos button and self-updates, from Stratos-Setup.cmd', busy: 'Checking the one-time setup', icon: 'download', optional: true },
  sdk: { title: 'Cursor SDK', why: 'A library built into Stratos. It signs you in and runs the AI assistant', busy: 'Looking for the Cursor SDK', icon: 'sparkles' },
  cursor: { title: 'Connection to Cursor', why: 'Stratos has to reach Cursor to sign you in', busy: 'Contacting Cursor', icon: 'globe' },
  sfcli: { title: 'Salesforce CLI', why: 'Connects your Salesforce orgs', busy: 'Looking for the Salesforce CLI', icon: 'cloud' },
  java: { title: 'Java 11 or newer', why: 'Runs the PMD code scan', busy: 'Looking for Java', icon: 'coffee', optional: true },
  pmd: { title: 'PMD code analyzer', why: 'Finds problems in Apex and Lightning code', busy: 'Looking for PMD', icon: 'code', optional: true },
};

/** The rows of the loading screen after Sign in. The last four are real requests that warm everything up. */
const LOAD = [
  { key: 'open', label: 'Opening Cursor', file: 'cursor.com/sign-in', icon: 'globe' },
  { key: 'approve', label: 'Your approval', file: 'waiting for you', icon: 'lock' },
  { key: 'session', label: 'Securing your session', file: 'session.token', icon: 'link' },
  { key: 'workspace', label: 'Your workspace', file: 'workspace.json', icon: 'db', url: '/api/health' },
  { key: 'orgs', label: 'Salesforce orgs', file: 'orgs.list', icon: 'cloud', url: '/api/orgs' },
  { key: 'tools', label: 'Tools and clouds', file: 'registry.json', icon: 'cpu', url: '/api/registry' },
  { key: 'assistant', label: 'AI assistant', file: 'assistant.skills', icon: 'sparkles', url: '/api/ai/status' },
];

/** A guest has no Cursor, so the Cursor rows are left out of their loading screen. */
const GUEST_LOAD = LOAD.filter((r) => !['open', 'approve', 'assistant'].includes(r.key));
/** Checks that only the Cursor sign-in needs. A guest can come in without them. */
const CURSOR_ONLY = ['sdk', 'cursor'];

/** The command that starts Stratos allowing this website, for the person's operating system. */
function startCommand() {
  const origin = window.location.origin;
  return WIN ? `$env:STRATOS_ALLOWED_ORIGINS = "${origin}"; npm run serve` : `STRATOS_ALLOWED_ORIGINS=${origin} npm run serve`;
}

/** Opens the stratos:// link. A browser that knows it asks first, and that question is the "Allow" the person answers. */
function launchStratos() {
  const a = document.createElement('a');
  a.href = 'stratos://start';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 600);
}

/** Asks the Stratos launcher to restart Stratos, trusting this website. It stops the running copy first. */
function launchRestart() {
  const a = document.createElement('a');
  a.href = `stratos://restart?origin=${encodeURIComponent(window.location.origin)}`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 600);
}

/** A network error from the browser says nothing useful, so say what it usually means. */
function friendly(message) {
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message || '')) {
    return 'Could not reach Stratos on this computer. It may have stopped, or your browser blocked access to it. Check the Stratos step above.';
  }
  return message || 'Something went wrong. Try again.';
}

/** The steps, in the order they run. The first two exist only when this page is hosted away from Stratos. */
function buildSteps() {
  const ids = [...(API_BASE ? ['stratos', 'website'] : []), 'node', 'storage', 'setup', 'sdk', 'cursor', 'sfcli', 'java', 'pmd'];
  return ids.map((id) => ({ id, ...META[id] }));
}

const ok = (detail) => ({ status: 'ok', detail });
const bad = (detail, fix) => ({ status: 'bad', detail, fix });

/** Asks one question and returns { status, detail, fix }. Never throws. */
async function check(id) {
  try {
    if (id === 'stratos') {
      const r = await probeHelper();
      return r.running ? ok('Running on this computer') : bad('Stratos is not answering yet. It is either not started, or your browser blocked access to your computer.', {
        steps: [
          'Press Start Stratos. Your browser may ask to open Stratos. Choose Open.',
          'If your browser asks to allow access to devices on your network, choose Allow. Without it, this page cannot talk to Stratos.',
          'Already pressed Block once? Click the lock icon next to the address bar, open Site settings, set Local network access to Allow, then press Run again.',
          'Nothing happens when you press Start Stratos? Use Download setup on the Stratos home page, then double-click Stratos-Setup.cmd once. It sets everything up. Then press Start Stratos again.',
        ],
        commands: ['npm run setup', startCommand()],
        action: { id: 'launch', label: 'Start Stratos', busy: 'Starting Stratos' },
      });
    }
    if (id === 'website') {
      const r = await probeHelper();
      if (!r.running) return { status: 'wait', detail: 'Waiting for Stratos to start' };
      return r.allowed ? ok('This website is allowed to use Stratos') : bad('Stratos is running, but it was not told to trust this website.', {
        steps: ['Press Restart Stratos. Your browser may ask to open Stratos. Choose Open.', 'Stratos restarts, and this page reconnects by itself. Everyone signed in has to sign in again.'],
        action: { id: 'restart', label: 'Restart Stratos', busy: 'Restarting Stratos' },
      });
    }
    const r = await api.get(`/api/auth/checks/${id}`);
    if (r.ok) return ok(r.detail);
    return { status: r.level === 'warn' ? 'warn' : 'bad', detail: r.detail, fix: r.fix };
  } catch (e) {
    return bad(friendly(e.message));
  }
}

/** A check mark that draws itself. */
function Tick({ size = 18, stroke = 3 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <motion.path d="M5.5 12.8l4.2 4.2L18.5 7.8" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.42, delay: 0.14, ease: [0.65, 0, 0.35, 1] }} />
    </svg>
  );
}

/** The circle that shows where a step stands. When it passes, the circle pops, a ring flies out and the tick draws itself. */
function Node({ status, index, icon }) {
  return (
    <span className={`su-node ${status}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={status} className="su-node-in" initial={{ scale: 0.3, opacity: 0, rotate: -40 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.3, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 20 }}>
          {status === 'run' ? <span className="su-spin" />
            : status === 'ok' ? <Tick />
              : status === 'bad' ? <Icon name="x" size={15} stroke={3} />
                : status === 'warn' ? <Icon name="alert" size={14} stroke={2.6} />
                  : status === 'wait' ? <Icon name="clock" size={14} stroke={2.4} />
                    : icon ? <Icon name={icon} size={15} stroke={2} /> : index + 1}
        </motion.span>
      </AnimatePresence>
      {status === 'ok' && (
        <span className="su-pop" aria-hidden="true">
          <motion.span className="su-pop-ring" initial={{ scale: 0.8, opacity: 0.7 }} animate={{ scale: 2.1, opacity: 0 }} transition={{ duration: 0.7, ease: 'easeOut' }} />
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2;
            return <motion.i key={i} style={{ background: SPARK[i % 3] }} initial={{ x: 0, y: 0, scale: 1, opacity: 1 }} animate={{ x: Math.cos(a) * 27, y: Math.sin(a) * 27, scale: 0, opacity: 0 }} transition={{ duration: 0.65, ease: 'easeOut', delay: 0.05 }} />;
          })}
        </span>
      )}
    </span>
  );
}

/** What to do about a check that did not pass: a button that does it when it can, the steps, and commands that copy with one click. */
function Fix({ fix, acting, message, onAction }) {
  const [copied, setCopied] = useState('');
  const copy = (text) => { navigator.clipboard?.writeText(text).then(() => { setCopied(text); setTimeout(() => setCopied(''), 1600); }, () => {}); };
  return (
    <motion.div className="su-fix" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
      <div className="su-fix-in">
        {fix.action && (
          <button type="button" className="su-act" onClick={() => onAction(fix.action)} disabled={acting}>
            {acting ? <span className="su-spin light" /> : <Icon name="play" size={14} stroke={2.4} />}
            {acting ? `${fix.action.busy || 'Working'}…` : fix.action.label}
          </button>
        )}
        {message && <div className="su-fix-msg" role="alert"><Icon name="alert" size={14} /><span>{message}</span></div>}
        <div className="su-fix-title"><Icon name="wrench" size={14} />{fix.action ? 'Or do it yourself' : 'What to do'}</div>
        <ol>{fix.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        {(fix.commands || []).map((c) => (
          <div key={c} className="su-cmd">
            <code>{c}</code>
            <button type="button" onClick={() => copy(c)} aria-label="Copy this command"><Icon name={copied === c ? 'check' : 'copy'} size={13} />{copied === c ? 'Copied' : 'Copy'}</button>
          </div>
        ))}
        {fix.url && <a className="su-ext" href={fix.url} target="_blank" rel="noreferrer"><Icon name="external" size={13} />{fix.urlLabel || 'Open the page'}</a>}
      </div>
    </motion.div>
  );
}

/** One row of the loading screen: a file name, a bar that fills while it loads and a tick when it is in. */
function LoadRow({ row, status, index }) {
  return (
    <motion.li className={`su-lrow ${status}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 * index, type: 'spring', stiffness: 300, damping: 26 }}>
      <span className="su-lico"><Icon name={row.icon} size={15} stroke={2} /></span>
      <span className="su-lbody">
        <b>{row.label}</b>
        <code>{row.file}</code>
        <i className="su-lbar"><motion.u initial={false} animate={{ width: status === 'ok' ? '100%' : status === 'run' ? '72%' : '0%' }} transition={{ duration: status === 'ok' ? 0.3 : 2.4, ease: status === 'ok' ? 'easeOut' : [0.1, 0.7, 0.2, 1] }} /></i>
      </span>
      <span className="su-lstate">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={status} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}>
            {status === 'ok' ? <Tick size={16} /> : status === 'run' ? <span className="su-spin small" /> : <em>Queued</em>}
          </motion.span>
        </AnimatePresence>
      </span>
    </motion.li>
  );
}

const R = 46;
const CIRC = 2 * Math.PI * R;

/** The screen shown from the moment Sign in is pressed: an orb that fills as everything loads, and the files it loads. */
function Stage({ phase, rows, url, popupBlocked, onCancel, list = LOAD }) {
  const done = list.filter((r) => rows[r.key] === 'ok').length;
  const pct = Math.round((done / list.length) * 100);
  const copy = {
    opening: ['Opening Cursor', 'A small window is opening so you can sign in with your Cursor account.'],
    waiting: ['Approve the sign-in', 'Finish in the Cursor window. It closes by itself and brings you back here.'],
    loading: ['Getting your workspace ready', 'Stratos is loading your orgs, tools and assistant so everything is quick when you arrive.'],
    done: ['You are in', 'Taking you to your workspace.'],
  }[phase] || ['One moment', ''];
  return (
    <motion.div className="su-stage" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3 }}>
      <div className={`su-orb ${phase}`}>
        <svg viewBox="0 0 110 110" aria-hidden="true">
          <defs><linearGradient id="su-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fe7c39" /><stop offset="0.5" stopColor="#e669a2" /><stop offset="1" stopColor="#7c5cff" /></linearGradient></defs>
          <circle className="su-orb-track" cx="55" cy="55" r={R} />
          <motion.circle className="su-orb-fill" cx="55" cy="55" r={R} strokeDasharray={CIRC} initial={false} animate={{ strokeDashoffset: CIRC * (1 - Math.max(0.04, pct / 100)) }} transition={{ type: 'spring', stiffness: 90, damping: 18 }} />
        </svg>
        <i className="su-orb-halo" />
        <span className="su-orb-core">{phase === 'done' ? <Tick size={34} stroke={2.6} /> : <Pal name="astro" face size={64} fallback={<CursorMark />} />}</span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={phase} className="su-stage-copy" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
          <h3>{copy[0]}</h3>
          <p>{copy[1]}</p>
        </motion.div>
      </AnimatePresence>
      <ul className="su-lrows" aria-label="Loading steps">
        {list.map((r, i) => <LoadRow key={r.key} row={r} status={rows[r.key] || 'idle'} index={i} />)}
      </ul>
      {phase === 'waiting' && (
        <div className="su-wait">
          {popupBlocked && <p className="su-wait-warn"><Icon name="alert" size={14} />Your browser may have blocked the sign-in window. Press the button to open it, and choose Allow if your browser asks about pop-ups.</p>}
          <div>
            {url && <a className="su-open" href={url} target="_blank" rel="noreferrer"><Icon name="external" size={14} />{popupBlocked ? 'Open the Cursor sign-in' : 'Open the sign-in page again'}</a>}
            <button type="button" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      )}
    </motion.div>
  );
}

/**
 * The sign-in popup. Validate checks this computer one step at a time, drawn as one path. A step that fails says what to
 * do, can often fix itself with a button, and can be run again on its own. When every required step has passed the path
 * ends at the Cursor button. Pressing it opens a loading screen that signs in and warms everything up.
 */
export default function SignInModal({ info, onClose, onSignedIn, onReady }) {
  const steps = useMemo(buildSteps, []);
  const [res, setRes] = useState(() => Object.fromEntries(steps.map((s) => [s.id, { status: 'idle', detail: '' }])));
  const [detail, setDetail] = useState(null);
  const [started, setStarted] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [rows, setRows] = useState({});
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [terms, setTerms] = useState(null); // 'cursor' or 'email' while the terms popup is open
  const [guestEmail, setGuestEmail] = useState('');
  const [mode, setMode] = useState('cursor'); // which way is being signed in
  const [acting, setActing] = useState('');
  const [actMsg, setActMsg] = useState({});
  const token = useRef(0);
  const readySent = useRef(false);
  const loginId = useRef(null);
  const timer = useRef(null);
  const tab = useRef(null);
  const dialog = useRef(null);
  const alive = useRef(true);

  const set = useCallback((id, v) => setRes((m) => ({ ...m, [id]: v })), []);
  const mark = useCallback((key, status) => setRows((m) => ({ ...m, [key]: status })), []);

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
      if (!silent) set(s.id, { status: 'run', detail: s.busy });
      const [r] = await Promise.all([check(s.id), silent ? null : pause(480)]);
      if (token.current !== mine) return;
      set(s.id, r);
      if ((s.id === 'stratos' || s.id === 'website') && r.status !== 'ok') down = true;
    }
  }, [steps, set]);

  useEffect(() => () => { alive.current = false; token.current += 1; }, []);

  // While Stratos is not answering, look again every few seconds without flicker, so starting it needs no click.
  useEffect(() => {
    const away = steps.some((s) => (s.id === 'stratos' || s.id === 'website') && res[s.id].status === 'bad');
    if (!away || acting) return undefined;
    const t = setInterval(() => run(0, { silent: true }), 3000);
    return () => clearInterval(t);
  }, [res, steps, run, acting]);

  const required = steps.filter((s) => !s.optional);
  const passed = steps.filter((s) => res[s.id].status === 'ok').length;
  const ready = started && required.every((s) => res[s.id].status === 'ok');
  // An email sign-in does not need Cursor, so only the Cursor checks may be missing.
  const guestReady = started && required.filter((s) => !CURSOR_ONLY.includes(s.id)).every((s) => res[s.id].status === 'ok');
  const emailDomains = (info && info.emailDomains && info.emailDomains.length) ? info.emailDomains : ['pwc.com'];
  const guestEmailOk = emailDomains.some((d) => guestEmail.trim().toLowerCase().endsWith(`@${d}`));
  const running = steps.some((s) => res[s.id].status === 'run');
  const failed = required.filter((s) => res[s.id].status === 'bad');
  const optionalMissing = steps.filter((s) => s.optional && res[s.id].status === 'warn');

  // Once this hosted page can talk to Stratos, let the page load the session so sign-in can start.
  useEffect(() => {
    if (!API_BASE || readySent.current || !info || !info.helper) return;
    if (res.stratos?.status === 'ok' && res.website?.status === 'ok') { readySent.current = true; if (onReady) onReady(); }
  }, [res, info, onReady]);

  /** The button inside a failed step: starts Stratos through its launcher, or installs what is missing. */
  const doAction = async (stepIndex, action) => {
    const step = steps[stepIndex];
    setActing(step.id);
    setActMsg((m) => ({ ...m, [step.id]: '' }));
    try {
      if (action.id === 'launch') {
        launchStratos();
        const until = Date.now() + 30000;
        while (alive.current && Date.now() < until) {
          await pause(1500);
          const r = await check('stratos');
          if (r.status === 'ok') { await run(0); return; }
        }
        if (alive.current) setActMsg((m) => ({ ...m, [step.id]: 'Stratos did not start. If your browser asked nothing, the one-time setup has not been done on this computer yet. Do step 4 below, then press Start Stratos again.' }));
        return;
      }
      if (action.id === 'restart') {
        // The launcher stops Stratos and starts it again trusting this website. Wait here until it answers.
        launchRestart();
        const until = Date.now() + 60000;
        while (alive.current && Date.now() < until) {
          await pause(1500);
          const r = await check('website');
          if (r.status === 'ok') { await run(stepIndex); return; }
        }
        if (alive.current) setActMsg((m) => ({ ...m, [step.id]: 'Stratos did not restart. Press Restart Stratos again and choose Open when your browser asks.' }));
        return;
      }
      const r = await api.post(`/api/auth/fix/${action.id}`);
      if (!r.ok) { setActMsg((m) => ({ ...m, [step.id]: r.detail || 'That did not work. Try the steps below.' })); return; }
      await run(stepIndex);
    } catch (e) {
      setActMsg((m) => ({ ...m, [step.id]: friendly(e.message) }));
    } finally {
      if (alive.current) setActing('');
    }
  };

  // ---- the Cursor sign-in itself ----
  // The Cursor window closes itself when sign-in is done, which hands focus straight back to this page.
  const closeTab = () => { try { tab.current && tab.current.close(); } catch { /* already closed */ } tab.current = null; try { window.focus(); } catch { /* the browser decides */ } };
  const stop = () => { clearTimeout(timer.current); timer.current = null; loginId.current = null; };
  const fail = useCallback((message) => { stop(); closeTab(); setPhase('error'); setError(friendly(message)); }, []);

  /** Signed in: load what the workspace needs while the person watches, so it is all ready when they arrive. */
  const done = useCallback(async (session, list = LOAD) => {
    stop(); closeTab();
    setPhase('loading');
    mark('approve', 'ok');
    mark('session', 'run');
    await pause(650);
    mark('session', 'ok');
    const warm = list.filter((r) => r.url);
    warm.forEach((r) => mark(r.key, 'run'));
    await Promise.all(warm.map((r, i) => Promise.all([
      Promise.race([api.get(r.url).catch(() => null), pause(12000)]),
      pause(700 + i * 380),
    ]).then(() => mark(r.key, 'ok'))));
    if (!alive.current) return;
    setPhase('done');
    await pause(900);
    if (alive.current) onSignedIn(session);
  }, [mark, onSignedIn]);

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

  /** Email: no Cursor window. The terms were acknowledged, so the server opens a workspace for that company email. */
  const startGuest = async () => {
    setError('');
    setMode('email');
    setRows({});
    setPhase('loading');
    try {
      const r = await api.post('/api/auth/email', { acknowledged: true, email: guestEmail.trim() });
      if (!r.signedIn) throw new Error('The email sign-in did not start. Try again.');
      await done(r, GUEST_LOAD);
    } catch (e) {
      fail(e.message);
    }
  };

  const start = async () => {
    setError('');
    setMode('cursor');
    setRows({ open: 'run' });
    setPhase('opening');
    setPopupBlocked(false);
    try {
      const w = 520; const h = 720;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
      tab.current = window.open('about:blank', 'stratos-cursor-signin', `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
    } catch { tab.current = null; }
    if (!tab.current) setPopupBlocked(true);
    try {
      const r = await api.post('/api/auth/login', { acknowledged: true });
      if (r.signedIn) { mark('open', 'ok'); return done(r); }
      loginId.current = r.loginId;
      setUrl(r.url || '');
      if (tab.current && r.url) tab.current.location.href = r.url;
      await pause(500);
      mark('open', 'ok');
      mark('approve', 'run');
      setPhase('waiting');
      poll();
    } catch (e) {
      fail(e.message);
    }
    return undefined;
  };
  const cancel = () => {
    if (loginId.current) api.del(`/api/auth/login/${loginId.current}`).catch(() => {});
    stop(); closeTab(); setPhase('idle'); setRows({});
  };
  useEffect(() => () => { clearTimeout(timer.current); }, []);

  const close = () => { if (loginId.current) cancel(); onClose(); };
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    if (dialog.current) dialog.current.focus();
    return () => window.removeEventListener('keydown', key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const signing = ['opening', 'waiting', 'loading', 'done'].includes(phase);
  const blocked = info && info.accessConfigured === false;
  const pct = Math.round((passed / steps.length) * 100);

  let headline = 'We check this computer first';
  let sub = `${steps.length} quick checks, one after the other. Press Validate to begin.`;
  let tone = 'idle';
  if (running) { headline = 'Checking this computer'; sub = `Step ${Math.min(steps.length, steps.findIndex((s) => res[s.id].status === 'run') + 1)} of ${steps.length}`; tone = 'run'; }
  else if (started && failed.length) { headline = failed.length === 1 ? '1 thing needs your attention' : `${failed.length} things need your attention`; sub = 'Open How to fix on the check marked in red. Checks that passed are not repeated.'; tone = 'bad'; }
  else if (ready) { headline = 'Your computer is ready'; sub = optionalMissing.length ? `${optionalMissing.length} optional tool${optionalMissing.length === 1 ? ' is' : 's are'} missing. They only switch off the PMD code scan.` : 'Everything Stratos needs is in place.'; tone = 'ok'; }

  const dv = detail ? steps.find((s) => s.id === detail && res[s.id].fix && res[s.id].status !== 'ok') || null : null;

  return (
    <MotionConfig reducedMotion="user">
      <motion.div className="su-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onMouseDown={(e) => { if (e.target === e.currentTarget && !signing) close(); }}>
        <motion.div className="su-modal" role="dialog" aria-modal="true" aria-labelledby="su-title" tabIndex={-1} ref={dialog}
          initial={{ opacity: 0, y: 28, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
          <button type="button" className="su-x" aria-label="Close" onClick={close}><Icon name="x" size={18} /></button>
          <div className="su-sky" aria-hidden="true"><i /><i /><i /></div>

          <AnimatePresence mode="wait" initial={false}>
            {signing ? (
              <motion.div key="stage" className="su-single" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.25 }}>
                <header className="su-head">
                  <Logo size={44} />
                  <div>
                    <h2 id="su-title">Signing you in</h2>
                    <p>This takes a few seconds. You do not need to do anything else.</p>
                  </div>
                </header>
                <Stage phase={phase} rows={rows} url={url} popupBlocked={popupBlocked} onCancel={cancel} list={mode === 'email' ? GUEST_LOAD : LOAD} />
                <p className="su-foot"><Icon name="lock" size={13} />{mode === 'email' ? 'You add your own Salesforce orgs. Nothing is sent to Cursor.' : 'Stratos never sees your Cursor password. Only your account can open your reports.'}</p>
              </motion.div>
            ) : (
              <motion.div key="checks" className="su-split" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.25 }}>
                <aside className="su-side">
                  <header className="su-head">
                    <Logo size={44} />
                    <div>
                      <h2 id="su-title">Sign in to Stratos</h2>
                      <p>Make sure this computer has everything it needs, then sign in with Cursor.</p>
                    </div>
                  </header>

                  <section className={`su-sum ${tone}`} aria-live="polite">
                    <b>{headline}</b>
                    <span>{sub}</span>
                    <div className="su-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Checks passed">
                      <motion.i animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 160, damping: 24 }} />
                    </div>
                    <div className="su-count">{passed} of {steps.length} passed</div>
                    <div className="su-actions">
                      {ready || guestReady ? (
                        <>
                          <motion.button type="button" className="su-btn go" onClick={() => setTerms('cursor')} disabled={blocked || !ready} title={ready ? undefined : 'The Cursor checks have not passed yet. Fix them, or sign in with your company email.'} whileTap={{ scale: 0.985 }}>
                            <CursorMark />
                            <span>Sign in with Cursor</span>
                            <Icon name="arrowRight" size={17} />
                          </motion.button>
                          {guestReady && (
                            <>
                              <div className="su-or"><span>or</span></div>
                              <label className="su-guest-email">
                                <span>Company email</span>
                                <input type="email" autoComplete="email" placeholder={`you@${emailDomains[0]}`} value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} />
                              </label>
                              <motion.button type="button" className="su-btn alt" onClick={() => setTerms('email')} disabled={!guestEmailOk} title={guestEmailOk ? undefined : `Use an @${emailDomains[0]} address`} whileTap={{ scale: 0.985 }}>
                                <Icon name="user" size={17} />
                                <span>Sign in with email</span>
                              </motion.button>
                              <p className="su-guest-note">Only an @{emailDomains[0]} address is accepted. AI stays off until you sign in with Cursor.</p>
                            </>
                          )}
                          <button type="button" className="su-link" onClick={() => run(0)} disabled={running || !!acting}><Icon name="refresh" size={13} />Validate again</button>
                        </>
                      ) : (
                        <button type="button" className="su-validate" onClick={() => run(0)} disabled={running || !!acting}>
                          <Icon name={started ? 'refresh' : 'play'} size={14} stroke={started ? 2 : 2.4} />{running ? 'Validating…' : started ? 'Validate again' : 'Validate'}
                        </button>
                      )}
                    </div>
                  </section>

                  {blocked && <div className="su-note warn" role="alert"><Icon name="alert" size={16} /><span>This server is not set up for sign-ins yet. Ask the administrator to allow your company domain.</span></div>}
                  {error && (
                    <div className="su-note bad" role="alert">
                      <Icon name="alert" size={16} />
                      <span><b>The sign-in did not finish.</b> {error}</span>
                      <button type="button" onClick={mode === 'email' ? startGuest : start}>Try again</button>
                    </div>
                  )}

                  <div className="su-side-end">
                    <p className="su-foot"><Icon name="lock" size={13} />Stratos never sees your Cursor password. Only your account can open your reports.</p>
                  </div>
                </aside>

                <div className="su-main">
                  <AnimatePresence mode="wait" initial={false}>
                    {dv ? (
                      <motion.div key="detail" className="su-dv" initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 18 }} transition={{ duration: 0.2 }}>
                        <button type="button" className="su-back" onClick={() => setDetail(null)}><Icon name="arrowLeft" size={14} stroke={2.4} />All checks</button>
                        <div className="su-dv-head">
                          <Node status={res[dv.id].status} index={steps.indexOf(dv)} icon={dv.icon} />
                          <div><b>{dv.title}</b><span>{res[dv.id].detail}</span></div>
                        </div>
                        <div className="su-dv-body">
                          <Fix fix={res[dv.id].fix} acting={acting === dv.id} message={actMsg[dv.id]} onAction={(a) => doAction(steps.indexOf(dv), a)} />
                        </div>
                        <button type="button" className="su-rerun solid" onClick={() => run(steps.indexOf(dv))} disabled={running || !!acting}><Icon name="refresh" size={13} />Check this again</button>
                      </motion.div>
                    ) : (
                      <motion.div key="grid" className="su-gridview" initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: 0.2 }}>
                        <div className="su-main-head"><b>Checks on this computer</b><span>{passed} of {steps.length} passed</span></div>
                        <ol className="su-path" aria-label="Prerequisites">
                          {steps.map((s, i) => {
                            const r = res[s.id];
                            const hasFix = r.fix && (r.status === 'bad' || r.status === 'warn');
                            return (
                              <motion.li key={s.id} className={`su-step ${r.status} ${i % 2 ? 'right' : 'left'} ${i === steps.length - 1 ? 'last' : ''}`}
                                initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 + i * 0.04, duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
                                <div className="su-card">
                                  <Node status={r.status} index={i} icon={s.icon} />
                                  <div className="su-txt">
                                    <b>{s.title}{s.optional && <em>optional</em>}</b>
                                    <span className="su-detail" title={r.detail || s.why}>{r.detail || s.why}</span>
                                  </div>
                                  {hasFix && <button type="button" className="su-ghost" onClick={() => setDetail(s.id)} title={r.status === 'warn' ? 'How to add it' : 'How to fix it'} aria-label={`${r.status === 'warn' ? 'How to add' : 'How to fix'} ${s.title}`}>{r.status === 'warn' ? 'Add' : 'Fix'}<Icon name="chevRight" size={13} /></button>}
                                </div>
                                <span className="su-line" aria-hidden="true"><motion.i initial={false} animate={{ scaleX: r.status === 'ok' ? 1 : 0 }} transition={{ duration: 0.5, ease: [0.4, 0, 0.2, 1], delay: r.status === 'ok' ? 0.35 : 0 }} /></span>
                              </motion.li>
                            );
                          })}
                        </ol>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
        <AnimatePresence>
          {terms && <TermsDialog key={terms} mode={terms} onCancel={() => setTerms(null)} onAccept={() => { const m = terms; setTerms(null); if (m === 'email') startGuest(); else start(); }} />}
        </AnimatePresence>
      </motion.div>
    </MotionConfig>
  );
}
