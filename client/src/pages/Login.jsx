import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib.js';
import { Icon, Logo } from '../ui.jsx';

function SalesforceMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Salesforce">
      <defs><linearGradient id="lg-sf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#35c4ff" /><stop offset="1" stopColor="#0070d2" /></linearGradient></defs>
      <rect width="64" height="64" rx="16" fill="url(#lg-sf)" />
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z" fill="#fff" transform="translate(15.5 17) scale(1.4)" />
    </svg>
  );
}

function CursorMark({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Cursor">
      <rect width="64" height="64" rx="16" fill="#0b0d12" />
      <path d="M32 12l17.3 10v20L32 52 14.7 42V22z" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinejoin="round" />
      <path d="M32 32l17.3-10M32 32v20M32 32L14.7 22" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

const WORDS = ['org readiness', 'deployment gates', 'test cases', 'code quality', 'org health'];

const FEATURES = [
  { icon: 'rocket', title: 'Deployment gate', text: 'Validate, scan and run tests with a 90% coverage bar before anything is approved.' },
  { icon: 'flask', title: 'Test Case Generator', text: 'Give a Jira key and get ready-to-run test cases as an Excel sheet.' },
  { icon: 'checkCircle', title: 'Feature validation', text: 'Upload test cases and let Cursor check each one against the org.' },
  { icon: 'compare', title: 'Org and metadata compare', text: 'Spot drift between orgs, packages and zips down to the line.' },
  { icon: 'code', title: 'PMD code scan', text: 'Security and performance rules on Apex, Visualforce and LWC.' },
  { icon: 'activity', title: 'Org health', text: 'Limits, security settings and technical debt in one score.' },
];

const STEPS = [['shield', 'Validate'], ['code', 'PMD scan'], ['flask', 'Tests 90%'], ['award', 'Approved']];

/** Rotating highlighted word in the headline. */
function Rotator() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => (n + 1) % WORDS.length), 2600); return () => clearInterval(t); }, []);
  return <span className="lg-rot" aria-live="off"><span key={i} className="lg-rot-w">{WORDS[i]}</span></span>;
}

/** A small live preview of the deployment gate, stepping through each stage. */
function GatePreview() {
  const [step, setStep] = useState(0);
  useEffect(() => { const t = setInterval(() => setStep((n) => (n + 1) % (STEPS.length + 2)), 1400); return () => clearInterval(t); }, []);
  const coverage = step >= 3 ? 93 : step === 2 ? 71 : 0;
  return (
    <div className="lg-gate" aria-hidden="true">
      <div className="lg-gate-top"><span className="dot r" /><span className="dot y" /><span className="dot g" /><b>Release 24.3 · feature/payments</b></div>
      <div className="lg-gate-path">
        {STEPS.map(([icon, label], i) => (
          <div key={label} className={`lg-gs ${step > i ? 'done' : step === i ? 'run' : ''}`}>
            <span className="lg-gs-ic"><Icon name={step > i ? 'check' : icon} size={15} stroke={2.2} /></span>
            <small>{label}</small>
            {i < STEPS.length - 1 && <i className="lg-gs-bar"><em style={{ width: step > i ? '100%' : step === i ? '55%' : 0 }} /></i>}
          </div>
        ))}
      </div>
      <div className="lg-gate-meta">
        <span>Coverage <b>{coverage}%</b></span>
        <span className={`lg-badge ${step >= STEPS.length ? 'ok' : ''}`}>{step >= STEPS.length ? 'Approved for deployment' : 'In progress'}</span>
      </div>
    </div>
  );
}

const PHASES = ['Opening cursor.com', 'Waiting for you to sign in', 'Opening your workspace'];

/** The first page. One way in: Continue with Cursor. `info` is the answer of /api/auth/session. */
export default function Login({ info, onSignedIn }) {
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const loginId = useRef(null);
  const timer = useRef(null);
  const tab = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const closeTab = () => { try { tab.current && tab.current.close(); } catch { /* already closed */ } tab.current = null; };
  const stop = () => { clearTimeout(timer.current); timer.current = null; loginId.current = null; };
  const fail = useCallback((message) => { stop(); closeTab(); setPhase('error'); setError(message); }, []);
  const done = useCallback((session) => { stop(); closeTab(); setPhase('done'); setTimeout(() => onSignedIn(session), 450); }, [onSignedIn]);

  // Keeps asking the server until Cursor answers. A network blip is retried, only a real answer ends the wait.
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
    // The tab is opened inside the click so pop-up blockers allow it, then pointed at the Cursor sign-in page.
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
    stop();
    closeTab();
    setPhase('idle');
  };

  const busy = ['opening', 'waiting', 'done'].includes(phase);
  const blocked = info && info.accessConfigured === false;
  const stage = phase === 'opening' ? 0 : phase === 'waiting' ? 1 : phase === 'done' ? 2 : -1;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="lg-root">
      <section className="lg-show" aria-label="About Stratos">
        <div className="lg-aurora" aria-hidden="true"><i className="a1" /><i className="a2" /><i className="a3" /><span className="lg-noise" /></div>
        <header className="lg-brand"><Logo size={36} /><div><b>Stratos</b><span>Salesforce command center</span></div></header>

        <div className="lg-hero">
          <span className="lg-eyebrow"><SalesforceMark size={18} />Built for Salesforce teams<i />Powered by Cursor</span>
          <h1>One place for<br /><Rotator /></h1>
          <p>Check readiness, compare orgs, gate every deployment and turn Jira stories into tested features. Your reports stay in your own workspace.</p>
        </div>

        <GatePreview />

        <ul className="lg-feats">
          {FEATURES.map((f, i) => (
            <li key={f.title} style={{ animationDelay: `${0.15 + i * 0.07}s` }}>
              <span className="lg-feat-ic"><Icon name={f.icon} size={17} /></span>
              <div><b>{f.title}</b><p>{f.text}</p></div>
            </li>
          ))}
        </ul>

        <footer className="lg-trust"><span><Icon name="lock" size={13} />No passwords stored</span><span><Icon name="users" size={13} />Private workspace per person</span><span><Icon name="history" size={13} />Work resumes after a restart</span></footer>
      </section>

      <section className="lg-panel">
        <div className="lg-form">
          <div className="lg-mob-brand"><Logo size={34} /><b>Stratos</b></div>
          <p className="lg-greet">{greet}</p>
          <h2>Sign in to Stratos</h2>
          <p className="lg-lead">Use the Cursor account on your company email. Your name and workspace come from that account.</p>

          {blocked && <div className="lg-note warn" role="alert"><Icon name="alert" size={16} />This server is not set up for sign-ins yet. Ask the administrator to allow your company domain.</div>}

          <button className={`lg-btn ${phase === 'done' ? 'ok' : ''}`} onClick={start} disabled={busy || blocked}>
            {phase === 'done' ? <Icon name="check" size={20} stroke={2.6} /> : busy ? <span className="spin" /> : <CursorMark />}
            <span>{phase === 'done' ? 'Signed in' : phase === 'opening' ? 'Opening Cursor…' : phase === 'waiting' ? 'Waiting for Cursor…' : 'Continue with Cursor'}</span>
            {!busy && <Icon name="arrowRight" size={17} />}
          </button>

          {stage >= 0 && (
            <ol className="lg-steps" role="status">
              {PHASES.map((p, i) => <li key={p} className={i < stage ? 'done' : i === stage ? 'run' : ''}><span>{i < stage ? <Icon name="check" size={12} stroke={3} /> : i + 1}</span>{p}</li>)}
            </ol>
          )}

          {phase === 'waiting' && (
            <div className="lg-wait">
              <p>Finish the sign-in in the Cursor tab. This page keeps waiting until Cursor answers, so you can take your time.</p>
              <div className="lg-wait-act">
                {url && <a href={url} target="_blank" rel="noreferrer"><Icon name="external" size={13} />Open the sign-in page again</a>}
                <button type="button" className="lg-link" onClick={cancel}>Cancel</button>
              </div>
            </div>
          )}

          {error && <div className="lg-note bad" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}

          <div className="lg-sep"><span>secure sign-in on cursor.com</span></div>
          <ul className="lg-assure">
            <li><Icon name="shield" size={15} />Stratos never sees your Cursor password</li>
            <li><Icon name="user" size={15} />Only your account can open your reports</li>
          </ul>
        </div>
        <footer className="lg-ver">{info && info.version ? `Stratos v${info.version}` : 'Stratos'} · {info && info.hosted ? 'Hosted' : 'Running on this computer'}</footer>
      </section>
    </div>
  );
}

export function Splash() {
  return <div className="sx-splash" role="status" aria-label="Loading"><Logo size={56} /></div>;
}
