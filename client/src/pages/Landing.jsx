import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Icon, Logo } from '../ui.jsx';
import { Cloudy, SalesforceMark, SkyCloud } from '../components/Brand.jsx';
import SignInModal from '../components/SignInModal.jsx';

const WORDS = ['org readiness', 'deployment gates', 'test cases', 'code quality', 'org health'];

const FEATURES = [
  { icon: 'rocket', hue: 'blue', title: 'Deployment gate', text: 'Validate, scan and run tests with a 90% coverage bar before anything is approved.' },
  { icon: 'shield', hue: 'teal', title: 'Org readiness', text: 'Check an org against your prerequisites document and fix what can be fixed automatically.' },
  { icon: 'flask', hue: 'violet', title: 'Test Case Generator', text: 'Give a Jira key and get ready-to-run test cases as an Excel sheet.' },
  { icon: 'checkCircle', hue: 'green', title: 'Feature validation', text: 'Upload test cases and let Cursor check each one against the org.' },
  { icon: 'compare', hue: 'amber', title: 'Org and metadata compare', text: 'Spot drift between orgs, packages and zips down to the line.' },
  { icon: 'code', hue: 'rose', title: 'PMD code scan', text: 'Security and performance rules on Apex, Visualforce and LWC.' },
  { icon: 'ruler', hue: 'blue', title: 'Story sizing', text: 'Estimate story points for your user stories and see the total at a glance.' },
  { icon: 'activity', hue: 'teal', title: 'Org health', text: 'Limits, security settings and technical debt in one score.' },
];

const HOW = [
  { icon: 'userCheck', title: 'Sign in with Cursor', text: 'Use the Cursor account on your company email. Stratos checks your computer first and never stores a password.' },
  { icon: 'cloud', title: 'Connect your orgs', text: 'Stratos uses your Salesforce CLI logins. You choose which orgs it may work with.' },
  { icon: 'file', title: 'Run a workflow, share the result', text: 'Reports download as Word, Excel or CSV, or print to PDF, and can be saved to a SharePoint folder.' },
];

const STATS = [
  { value: '0', label: 'AI tokens used by checks and scans' },
  { value: '90%', label: 'test coverage bar before a gate approves' },
  { value: '1', label: 'private workspace per person' },
];

const INCLUDED = [
  { icon: 'grid', title: 'Workspace', items: ['Dashboard with trends and what needs attention', 'Reports and a single Logs view', 'Notifications and effort-saved tracking', 'Connected orgs, with session status'] },
  { icon: 'flask', title: 'Quality', items: ['Test Case Generator from Jira stories', 'Feature validation against a real org', 'Excel and Word exports of every result'] },
  { icon: 'code', title: 'Best practices', items: ['PMD code scan with a recommended ruleset', 'Story sizing for a set of user stories', 'Org health score'] },
  { icon: 'rocket', title: 'Delivery', items: ['Deployment gate: validate, PMD, tests, approval', 'Org readiness for Life Sciences Cloud', 'Compare orgs, packages, zips and files', 'Post-deployment check against a package.xml'] },
  { icon: 'plug', title: 'Connections', items: ['Salesforce CLI and your org logins', 'Cursor for the AI assistant', 'Jira for stories', 'SharePoint folders for documents and reports'] },
  { icon: 'lock', title: 'Private by design', items: ['A separate workspace for each person', 'No passwords stored by Stratos', 'Work resumes after a restart'] },
];

const STEPS = [['shield', 'Validate'], ['code', 'PMD scan'], ['flask', 'Tests 90%'], ['award', 'Approved']];

/** Rotating highlighted word in the headline. */
function Rotator() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => (n + 1) % WORDS.length), 2600); return () => clearInterval(t); }, []);
  return <span className="ld-rot" aria-live="off"><span key={i} className="ld-rot-w">{WORDS[i]}</span></span>;
}

/** A small live preview of the deployment gate, stepping through each stage. */
function GatePreview() {
  const [step, setStep] = useState(0);
  useEffect(() => { const t = setInterval(() => setStep((n) => (n + 1) % (STEPS.length + 2)), 1400); return () => clearInterval(t); }, []);
  const coverage = step >= 3 ? 93 : step === 2 ? 71 : 0;
  return (
    <div className="ld-gate" aria-hidden="true">
      <div className="ld-gate-top"><span className="r" /><span className="y" /><span className="g" /><b>Release 24.3 · feature/payments</b></div>
      <div className="ld-gate-path">
        {STEPS.map(([icon, label], i) => (
          <div key={label} className={`ld-gs ${step > i ? 'done' : step === i ? 'run' : ''}`}>
            <span className="ic"><Icon name={step > i ? 'check' : icon} size={15} stroke={2.2} /></span>
            <small>{label}</small>
            {i < STEPS.length - 1 && <i className="bar"><em style={{ width: step > i ? '100%' : step === i ? '55%' : 0 }} /></i>}
          </div>
        ))}
      </div>
      <div className="ld-gate-meta">
        <span>Coverage <b>{coverage}%</b></span>
        <span className={`ld-pill ${step >= STEPS.length ? 'ok' : ''}`}>{step >= STEPS.length ? 'Approved for deployment' : 'In progress'}</span>
      </div>
    </div>
  );
}

/** Fades sections in as they scroll into view. */
function useReveal(root) {
  useEffect(() => {
    const els = root.current ? root.current.querySelectorAll('.ld-rv') : [];
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return undefined; }
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: 0.12 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [root]);
}

/**
 * The public home page: what Stratos does, scrolling through its features, how it works and what it includes.
 * "Sign in" (top right and in the page) opens the popup that checks this computer and signs in with Cursor.
 */
export default function Landing({ info, onSignedIn, onReady }) {
  const root = useRef(null);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useReveal(root);

  useEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    const on = () => setScrolled(el.scrollTop > 24);
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, []);

  const go = (id) => { const t = document.getElementById(id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div className="ld-root" ref={root}>
      <header className={`ld-nav ${scrolled ? 'solid' : ''}`}>
        <a className="ld-brand" href="#top" onClick={(e) => { e.preventDefault(); root.current && root.current.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <Logo size={34} /><b>Stratos</b>
        </a>
        <nav className="ld-links" aria-label="Sections">
          <button type="button" onClick={() => go('features')}>Features</button>
          <button type="button" onClick={() => go('how')}>How it works</button>
          <button type="button" onClick={() => go('included')}>What&rsquo;s included</button>
        </nav>
        <button type="button" className="ld-signin" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={15} /></button>
      </header>

      <section className="ld-hero" id="top">
        <div className="ld-sky" aria-hidden="true">
          <i className="orb o1" /><i className="orb o2" /><i className="orb o3" />
          <span className="stars" />
          <SkyCloud className="c1" /><SkyCloud className="c2" /><SkyCloud className="c3" /><SkyCloud className="c4" />
        </div>
        <div className="ld-hero-in">
          <div className="ld-hero-copy">
            <span className="ld-eyebrow"><SalesforceMark size={18} />Built for Salesforce teams<i />Powered by Cursor</span>
            <h1>One command center for <Rotator /></h1>
            <p>Check org readiness, compare orgs, gate every deployment and turn Jira stories into tested features, all from one place. Your reports stay in your own workspace.</p>
            <div className="ld-cta">
              <button type="button" className="ld-btn primary" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={17} /></button>
              <button type="button" className="ld-btn ghost" onClick={() => go('features')}>See what it does<Icon name="chevDown" size={17} /></button>
            </div>
            <ul className="ld-trust"><li><Icon name="lock" size={14} />No passwords stored</li><li><Icon name="users" size={14} />A private workspace per person</li><li><Icon name="history" size={14} />Work resumes after a restart</li></ul>
          </div>
          <div className="ld-hero-art">
            <GatePreview />
            <div className="ld-chip c1"><Icon name="shield" size={15} />Readiness <b>92%</b></div>
            <div className="ld-chip c2"><Icon name="checkCircle" size={15} />42 tests passed</div>
            <Cloudy className="hero" size={230} />
          </div>
        </div>
        <button type="button" className="ld-scroll" onClick={() => go('features')} aria-label="Scroll to features"><Icon name="chevDown" size={20} /></button>
        <svg className="ld-wave" viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40c240 60 480 60 720 20s480-50 720 10v20H0z" /></svg>
      </section>

      <section className="ld-sec" id="features">
        <div className="ld-head ld-rv"><span>Features</span><h2>Everything a Salesforce release needs</h2><p>Eight tools that share one workspace, one set of orgs and one place for every report.</p></div>
        <div className="ld-grid">
          {FEATURES.map((f, i) => (
            <article key={f.title} className={`ld-card ld-rv hue-${f.hue}`} style={{ '--d': `${(i % 4) * 70}ms` }}>
              <span className="ld-ic"><Icon name={f.icon} size={20} /></span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ld-sec alt" id="how">
        <div className="ld-head ld-rv"><span>How it works</span><h2>From sign-in to a finished report in three steps</h2></div>
        <ol className="ld-how">
          {HOW.map((h, i) => (
            <li key={h.title} className="ld-rv" style={{ '--d': `${i * 110}ms` }}>
              <span className="n">{i + 1}</span>
              <span className="ic"><Icon name={h.icon} size={22} /></span>
              <h3>{h.title}</h3>
              <p>{h.text}</p>
            </li>
          ))}
        </ol>
        <div className="ld-stats ld-rv">
          {STATS.map((s) => <div key={s.label}><b>{s.value}</b><span>{s.label}</span></div>)}
        </div>
      </section>

      <section className="ld-sec" id="included">
        <div className="ld-head ld-rv"><span>What&rsquo;s included</span><h2>A whole delivery toolkit in one app</h2><p>Open the menu after you sign in and everything below is already there.</p></div>
        <div className="ld-inc">
          {INCLUDED.map((g, i) => (
            <article key={g.title} className="ld-inc-card ld-rv" style={{ '--d': `${(i % 3) * 80}ms` }}>
              <header><span className="ld-ic"><Icon name={g.icon} size={18} /></span><h3>{g.title}</h3></header>
              <ul>{g.items.map((t) => <li key={t}><Icon name="check" size={14} stroke={3} />{t}</li>)}</ul>
            </article>
          ))}
        </div>
      </section>

      <section className="ld-end">
        <div className="ld-sky" aria-hidden="true"><i className="orb o1" /><i className="orb o3" /><span className="stars" /><SkyCloud className="c2" /><SkyCloud className="c4" /></div>
        <div className="ld-end-in ld-rv">
          <Cloudy className="end" size={170} />
          <div>
            <h2>Ready to get started?</h2>
            <p>Sign in with Cursor. Stratos checks your computer first, so you know everything is in place.</p>
            <button type="button" className="ld-btn primary" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={17} /></button>
          </div>
        </div>
      </section>

      <footer className="ld-foot">
        <span className="ld-brand"><Logo size={26} /><b>Stratos</b></span>
        <span>The Salesforce command center</span>
        <span>Your reports stay in your own workspace.</span>
      </footer>

      <AnimatePresence>{open && <SignInModal key="signin" info={info} onClose={() => setOpen(false)} onSignedIn={onSignedIn} onReady={onReady} />}</AnimatePresence>
    </div>
  );
}
