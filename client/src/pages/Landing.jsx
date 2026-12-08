import { Fragment, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, animate, motion, useInView, useMotionValueEvent, useScroll, useSpring, useTransform } from 'motion/react';
import { Icon, Logo } from '../ui.jsx';
import { SalesforceMark, SkyCloud } from '../components/Brand.jsx';
import { AI_BRANDS, AiCore, BrandLogo, useTyped } from '../components/AiVisuals.jsx';
import SignInModal from '../components/SignInModal.jsx';
import './landing.css';

const WORDS = ['org readiness', 'deployment gates', 'test cases', 'code quality', 'org health'];
const EASE = [0.2, 0.7, 0.2, 1];

/* ---------- the pinned product tour: the right-hand screen changes as you scroll ---------- */

const Row = ({ i = 0, children, className = '' }) => (
  <motion.div className={`sc-row ${className}`} initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.11, duration: 0.45, ease: EASE }}>{children}</motion.div>
);
const Grow = ({ to, delay = 0.4, tone = '' }) => <span className="sc-bar"><motion.i className={tone} initial={{ width: 0 }} animate={{ width: to }} transition={{ delay, duration: 0.9, ease: EASE }} /></span>;

function ScreenGate() {
  const rows = [['shield', 'Validate', '0 errors', 'ok'], ['code', 'PMD scan', '3 warnings', 'warn'], ['flask', 'Apex tests', '91% coverage', 'ok'], ['award', 'Approval', 'Ready to deploy', 'ok']];
  return (
    <div className="sc">
      <div className="sc-top"><b>Release 24.3 · feature/payments</b><span className="sc-pill ok">Approved</span></div>
      {rows.map(([icon, name, res, tone], i) => (
        <Row key={name} i={i}><span className={`sc-ic ${tone}`}><Icon name={icon} size={15} /></span><b>{name}</b><span className="grow" /><span className="sc-res">{res}</span><Icon name="check" size={15} stroke={3} /></Row>
      ))}
      <div className="sc-meter"><span>Test coverage</span><b>91%</b></div>
      <Grow to="91%" delay={0.6} /><small className="sc-note">The bar is 90%. Nothing is approved below it.</small>
    </div>
  );
}

function ScreenReadiness() {
  const items = [['Org-wide email addresses', 'Ready', 'ok'], ['Person accounts enabled', 'Ready', 'ok'], ['Health Cloud license', 'Blocked', 'bad'], ['Data residency review', 'Manual', 'warn']];
  return (
    <div className="sc">
      <div className="sc-top"><b>Life Sciences Cloud · 24 prerequisites</b></div>
      <div className="sc-score"><motion.div className="ring" initial={{ '--p': 0 }} animate={{ '--p': 92 }} transition={{ duration: 1.1, ease: EASE }}><b>92%</b><small>ready</small></motion.div>
        <div className="sc-score-txt"><b>22 ready, 1 blocked, 1 to check by hand</b><span>Anything that can be fixed automatically is marked, so you start with the real blockers.</span></div></div>
      {items.map(([n, s, t], i) => <Row key={n} i={i}><span className={`sc-dot ${t}`} /><span>{n}</span><span className="grow" /><span className={`sc-pill ${t}`}>{s}</span></Row>)}
    </div>
  );
}

function ScreenTests() {
  const rows = [['TC-01', 'Create a payment with a valid card', 'High'], ['TC-02', 'Reject a payment above the account limit', 'High'], ['TC-03', 'Refund appears on the account timeline', 'Medium']];
  return (
    <div className="sc">
      <div className="sc-top"><b>Jira story</b><span className="sc-pill info">LSC-1042</span><span className="grow" /><span className="sc-res">12 test cases ready</span></div>
      {rows.map(([id, t, p], i) => <Row key={id} i={i}><span className="sc-id">{id}</span><span>{t}</span><span className="grow" /><span className={`sc-pill ${p === 'High' ? 'bad' : 'warn'}`}>{p}</span></Row>)}
      <div className="sc-actions"><span className="sc-btn"><Icon name="download" size={14} />Download Excel</span><span className="sc-btn ghost"><Icon name="checkCircle" size={14} />Validate in org</span></div>
    </div>
  );
}

function ScreenCompare() {
  const rows = [['+', 'ApexClass', 'PaymentService', 'Only in Dev', 'ok'], ['~', 'Flow', 'Refund_Approval', 'Differs', 'warn'], ['-', 'CustomField', 'Account.Tier__c', 'Missing in UAT', 'bad'], ['~', 'PermissionSet', 'Payments_Admin', 'Differs', 'warn']];
  return (
    <div className="sc">
      <div className="sc-top"><b>Dev</b><Icon name="compare" size={15} /><b>UAT</b><span className="grow" /><span className="sc-res">4 differences</span></div>
      {rows.map(([m, ty, n, d, t], i) => <Row key={n} i={i}><span className={`sc-mark ${t}`}>{m}</span><span className="sc-ty">{ty}</span><b>{n}</b><span className="grow" /><span className={`sc-pill ${t}`}>{d}</span></Row>)}
    </div>
  );
}

function ScreenPmd() {
  const rows = [['ApexCRUDViolation', 'Validate CRUD permission before SOQL or DML', 'High'], ['AvoidSoqlInLoops', 'Move the query out of the loop', 'High'], ['AvoidDeeplyNestedIfStmts', 'Simplify the nested conditions', 'Medium']];
  return (
    <div className="sc">
      <div className="sc-top"><b>PMD · 38 files scanned</b><span className="grow" /><span className="sc-res">12 findings</span></div>
      {rows.map(([r, m, p], i) => <Row key={r} i={i} className="tall"><span className={`sc-pill ${p === 'High' ? 'bad' : 'warn'}`}>{p}</span><div><b>{r}</b><small>{m}</small></div></Row>)}
      <small className="sc-note">Full rule names, never cut off.</small>
    </div>
  );
}

function ScreenHealth() {
  const bars = [['Limits', 91, 'ok'], ['Security settings', 74, 'warn'], ['Technical debt', 62, 'warn']];
  return (
    <div className="sc">
      <div className="sc-top"><b>Org health</b><span className="grow" /><span className="sc-pill ok">Good</span></div>
      <div className="sc-score"><motion.div className="ring" initial={{ '--p': 0 }} animate={{ '--p': 76 }} transition={{ duration: 1.1, ease: EASE }}><b>76</b><small>of 100</small></motion.div>
        <div className="sc-score-txt"><b>Healthy, with two things to look at</b><span>Limits, security settings and technical debt in one score.</span></div></div>
      {bars.map(([n, v, t], i) => <Row key={n} i={i}><span className="sc-lbl">{n}</span><Grow to={`${v}%`} delay={0.3 + i * 0.12} tone={t} /><b>{v}</b></Row>)}
    </div>
  );
}

const STORY = [
  { id: 'gate', icon: 'rocket', title: 'Deployment gate', text: 'Validate, scan and run tests with a 90% coverage bar. A release is approved only when every stage passes.', Screen: ScreenGate },
  { id: 'readiness', icon: 'shield', title: 'Org readiness', text: 'Check an org against your prerequisites document and fix what can be fixed automatically.', Screen: ScreenReadiness },
  { id: 'tests', icon: 'flask', title: 'Test cases from Jira', text: 'Give a Jira key and get ready-to-run test cases as an Excel sheet. Then let Cursor validate them in the org.', Screen: ScreenTests },
  { id: 'compare', icon: 'compare', title: 'Org and metadata compare', text: 'Spot drift between orgs, packages and zips, down to the line.', Screen: ScreenCompare },
  { id: 'pmd', icon: 'code', title: 'Code scan with PMD', text: 'Security and performance rules for Apex, Visualforce and LWC, with every rule name shown in full.', Screen: ScreenPmd },
  { id: 'health', icon: 'activity', title: 'Org health and story sizing', text: 'One score for limits, security and technical debt, plus story points for your backlog.', Screen: ScreenHealth },
];

const FEATURES = [
  { icon: 'rocket', hue: 'blue', title: 'Deployment gate', text: 'Validate, scan and run tests with a 90% coverage bar before anything is approved.' },
  { icon: 'shield', hue: 'teal', title: 'Org readiness', text: 'Check an org against your prerequisites document and fix what can be fixed automatically.' },
  { icon: 'flask', hue: 'violet', title: 'Test cases', text: 'Give a Jira key and get ready-to-run test cases as an Excel sheet.' },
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
  { value: 0, suffix: '', label: 'AI tokens used by checks and scans' },
  { value: 90, suffix: '%', label: 'test coverage bar before a gate approves' },
  { value: 1, suffix: '', label: 'private workspace per person' },
];

const AI_POINTS = [
  { icon: 'message', title: 'Ask in plain words', text: 'Questions about Apex, Flow, SOQL or your release get answers from Cursor, right next to your work.' },
  { icon: 'eye', title: 'Knows the page you are on', text: 'Include page context and the assistant sees the report in front of you, so you do not have to explain it.' },
  { icon: 'cpu', title: 'Your choice of model', text: 'Pick from the models on your Cursor plan, and see exactly how many tokens each reply used.' },
];

const INCLUDED = [
  { icon: 'grid', title: 'Workspace', items: ['Dashboard with trends and what needs attention', 'Reports and a single Logs view', 'Notifications and effort-saved tracking', 'Connected orgs, with session status'] },
  { icon: 'flask', title: 'Quality', items: ['Test cases generated from Jira stories', 'Feature validation against a real org', 'Excel and Word exports of every result'] },
  { icon: 'code', title: 'Code & health', items: ['PMD code scan with a recommended ruleset', 'Story sizing for a set of user stories', 'Org health score'] },
  { icon: 'rocket', title: 'Deliver', items: ['Deployment gate: validate, PMD, tests, approval', 'Org readiness for Life Sciences Cloud', 'Compare orgs, packages, zips and files', 'Post-deployment check against a package.xml'] },
  { icon: 'plug', title: 'Connections', items: ['Salesforce CLI and your org logins', 'Cursor for the AI assistant', 'Jira for stories', 'SharePoint folders for documents and reports'] },
  { icon: 'lock', title: 'Private by design', items: ['A separate workspace for each person', 'No passwords stored by Stratos', 'Work resumes after a restart'] },
];

const GATE_STEPS = [['shield', 'Validate'], ['code', 'PMD scan'], ['flask', 'Tests 90%'], ['award', 'Approved']];
const ANSWER = 'Two Apex classes are below the 90% bar: PaymentService (74%) and OrderTrigger (81%). Add tests for them and run the gate again.';

/* ---------- small pieces ---------- */

/** Rotating highlighted word in the headline. */
function Rotator() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => (n + 1) % WORDS.length), 2600); return () => clearInterval(t); }, []);
  return <span className="ld-rot" aria-live="off"><span key={i} className="ld-rot-w">{WORDS[i]}</span></span>;
}

/** A small live preview of the deployment gate, stepping through each stage. */
function GatePreview() {
  const [step, setStep] = useState(0);
  useEffect(() => { const t = setInterval(() => setStep((n) => (n + 1) % (GATE_STEPS.length + 2)), 1400); return () => clearInterval(t); }, []);
  const coverage = step >= 3 ? 93 : step === 2 ? 71 : 0;
  return (
    <div className="ld-gate" aria-hidden="true">
      <div className="ld-gate-top"><span className="r" /><span className="y" /><span className="g" /><b>Release 24.3 · feature/payments</b></div>
      <div className="ld-gate-path">
        {GATE_STEPS.map(([icon, label], i) => (
          <div key={label} className={`ld-gs ${step > i ? 'done' : step === i ? 'run' : ''}`}>
            <span className="ic"><Icon name={step > i ? 'check' : icon} size={15} stroke={2.2} /></span>
            <small>{label}</small>
            {i < GATE_STEPS.length - 1 && <i className="bar"><em style={{ width: step > i ? '100%' : step === i ? '55%' : 0 }} /></i>}
          </div>
        ))}
      </div>
      <div className="ld-gate-meta">
        <span>Coverage <b>{coverage}%</b></span>
        <span className={`ld-pill ${step >= GATE_STEPS.length ? 'ok' : ''}`}>{step >= GATE_STEPS.length ? 'Approved for deployment' : 'In progress'}</span>
      </div>
    </div>
  );
}

/** The assistant answering a question, typed out when it scrolls into view. */
function ChatPreview({ rootRef, className = '' }) {
  const ref = useRef(null);
  const seen = useInView(ref, { root: rootRef, once: true, amount: 0.5 });
  const text = useTyped(ANSWER, seen, 18);
  return (
    <div ref={ref} className={`ld-chat ${className}`} aria-hidden="true">
      <div className="top"><span className="spark"><Icon name="sparkles" size={13} stroke={2.2} /></span><b>Stratos AI</b><em>Example</em></div>
      <p className="q">Why did the gate fail?</p>
      <p className="a">{text}{text.length < ANSWER.length && <i className="caret" />}</p>
    </div>
  );
}

/** A faint network of connected nodes behind the hero, to set the AI tone. */
function Neural() {
  const nodes = [[8, 22], [20, 60], [32, 30], [44, 74], [58, 18], [70, 52], [84, 28], [92, 70], [14, 86], [50, 48], [76, 86], [38, 8]];
  const links = [[0, 2], [2, 4], [4, 6], [1, 3], [3, 9], [9, 5], [5, 7], [2, 9], [9, 4], [6, 5], [1, 0], [3, 8], [5, 10], [11, 4], [11, 2]];
  return (
    <svg className="ld-neural" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {links.map(([a, b], i) => <line key={i} x1={nodes[a][0]} y1={nodes[a][1]} x2={nodes[b][0]} y2={nodes[b][1]} style={{ animationDelay: `${i * 0.35}s` }} />)}
      {nodes.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="0.7" style={{ animationDelay: `${i * 0.4}s` }} />)}
    </svg>
  );
}

/** A number that counts up when it scrolls into view. */
function CountUp({ to, suffix = '', rootRef }) {
  const ref = useRef(null);
  const seen = useInView(ref, { root: rootRef, once: true, amount: 0.8 });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return undefined;
    const c = animate(0, to, { duration: 1.4, ease: EASE, onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [seen, to]);
  return <b ref={ref}>{n}{suffix}</b>;
}

/** Content that jumps in when it scrolls into view. */
function Jump({ i = 0, rootRef, as = 'div', from = 'up', className, children, style }) {
  const M = motion[as];
  const start = from === 'left' ? { x: -80 } : from === 'right' ? { x: 80 } : { y: 70 };
  return (
    <M className={className} style={style} initial={{ opacity: 0, scale: 0.93, rotate: i % 2 ? 1.6 : -1.6, ...start }} whileInView={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
      viewport={{ root: rootRef, once: true, amount: 0.18 }} transition={{ type: 'spring', stiffness: 120, damping: 16, mass: 0.9, delay: Math.min(i, 5) * 0.07 }}>
      {children}
    </M>
  );
}

/** A section heading whose words rise into place. */
function Head({ eyebrow, title, text, rootRef, light = false }) {
  const vp = { root: rootRef, once: true, amount: 0.6 };
  // The words start clipped out of view, so the heading as a whole is what is watched for scrolling into view.
  const h = useRef(null);
  const seen = useInView(h, { root: rootRef, once: true, amount: 0.8 });
  return (
    <div className={`ld-head ${light ? 'light' : ''}`}>
      <motion.span initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={vp} transition={{ duration: 0.5 }}>{eyebrow}</motion.span>
      <h2 ref={h} aria-label={title}>{title.split(' ').map((w, i) => (
        <Fragment key={i}>
          <span className="w" aria-hidden="true"><motion.span initial={false} animate={{ y: seen ? 0 : '115%' }} transition={{ duration: 0.65, ease: EASE, delay: 0.05 + i * 0.05 }}>{w}</motion.span></span>{' '}
        </Fragment>
      ))}</h2>
      {text && <motion.p initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={vp} transition={{ duration: 0.6, delay: 0.3 }}>{text}</motion.p>}
    </div>
  );
}

/** The pinned tour: the page stays put while the screen on the right and the list on the left follow your scrolling. */
function Showcase({ rootRef, head }) {
  const ref = useRef(null);
  const [idx, setIdx] = useState(0);
  const { scrollYProgress } = useScroll({ container: rootRef, target: ref, offset: ['start start', 'end end'] });
  const fill = useSpring(scrollYProgress, { stiffness: 140, damping: 30 });
  useMotionValueEvent(scrollYProgress, 'change', (p) => setIdx(Math.min(STORY.length - 1, Math.max(0, Math.floor(p * STORY.length * 0.999)))));
  const jump = (i) => {
    const sec = ref.current; const root = rootRef.current;
    if (!sec || !root) return;
    root.scrollTo({ top: sec.offsetTop + (sec.offsetHeight - root.clientHeight) * ((i + 0.5) / STORY.length), behavior: 'smooth' });
  };
  const S = STORY[idx];
  return (
    <section className="ld-story" id="features" ref={ref} style={{ '--n': STORY.length }}>
      <div className="ld-story-stick">
        {head}
        <div className="ld-story-body">
          <ol className="ld-story-list">
            {STORY.map((s, i) => (
              <li key={s.id} className={i === idx ? 'on' : i < idx ? 'past' : ''}>
                <button type="button" onClick={() => jump(i)}>
                  <span className="n"><Icon name={s.icon} size={17} /></span>
                  <span className="t"><b>{s.title}</b>
                    <AnimatePresence initial={false}>{i === idx && <motion.span className="d" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>{s.text}</motion.span>}</AnimatePresence>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="ld-story-stage">
            <div className="ld-win">
              <div className="ld-win-top"><span className="r" /><span className="y" /><span className="g" /><b>{S.title}</b></div>
              <AnimatePresence mode="wait">
                <motion.div key={S.id} className="ld-win-body" initial={{ opacity: 0, y: 34, scale: 0.97, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -26, scale: 0.98, filter: 'blur(4px)' }} transition={{ duration: 0.42, ease: EASE }}>
                  <S.Screen />
                </motion.div>
              </AnimatePresence>
            </div>
            <span className="ld-story-glow" />
          </div>
        </div>
        <div className="ld-story-track"><motion.i style={{ scaleX: fill }} /></div>
      </div>
    </section>
  );
}

/** Large words that slide sideways as you scroll past, in opposite directions. */
function Ribbon({ rootRef }) {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ container: rootRef, target: ref, offset: ['start end', 'end start'] });
  const a = useTransform(scrollYProgress, [0, 1], ['4%', '-30%']);
  const b = useTransform(scrollYProgress, [0, 1], ['-34%', '2%']);
  const words = ['Org readiness', 'Deployment gates', 'Test cases', 'Code quality', 'Org health', 'Compare', 'Reports'];
  const track = (k) => [...words, ...words].map((w, i) => <span key={`${k}${i}`}>{w}<i /></span>);
  return (
    <section className="ld-ribbon" ref={ref} aria-hidden="true">
      <motion.div className="row a" style={{ x: a }}>{track('a')}</motion.div>
      <motion.div className="row b" style={{ x: b }}>{track('b')}</motion.div>
    </section>
  );
}

/** Orbiting AI tools around the Stratos AI core. */
function Orbit() {
  return (
    <div className="ld-orbit" aria-hidden="true">
      <div className="ring one" /><div className="ring two" />
      <AiCore size={190} />
      <div className="sats">
        {AI_BRANDS.map((b, i) => (
          <div key={b.id} className="sat" style={{ '--a': `${i * (360 / AI_BRANDS.length)}deg` }}><div className="upright"><BrandLogo brand={b} size={52} label /></div></div>
        ))}
      </div>
    </div>
  );
}

/**
 * The public home page: what Stratos does, told as you scroll. "Sign in" (top right and in the page) opens the popup
 * that checks this computer and signs in with Cursor.
 */
export default function Landing({ info, onSignedIn, onReady }) {
  const [rootEl, setRootEl] = useState(null);
  const rootRef = useRef(null);
  rootRef.current = rootEl;
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!rootEl) return undefined;
    const on = () => setScrolled(rootEl.scrollTop > 24);
    rootEl.addEventListener('scroll', on, { passive: true });
    return () => rootEl.removeEventListener('scroll', on);
  }, [rootEl]);

  // On a narrow screen the pinned tour is replaced by a card grid, so "features" points at whichever one is showing.
  const go = (id) => {
    let t = document.getElementById(id);
    if (id === 'features' && (!t || !t.offsetParent)) t = document.getElementById('features-m');
    if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="ld-root" ref={setRootEl}>
        {rootEl && <Page rootRef={rootRef} scrolled={scrolled} go={go} setOpen={setOpen} />}
        <AnimatePresence>{open && <SignInModal key="signin" info={info} onClose={() => setOpen(false)} onSignedIn={onSignedIn} onReady={onReady} />}</AnimatePresence>
      </div>
    </MotionConfig>
  );
}

function Page({ rootRef, scrolled, go, setOpen }) {
  const { scrollY, scrollYProgress } = useScroll({ container: rootRef });
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 28 });
  const copyY = useTransform(scrollY, [0, 520], [0, 70]);
  const copyO = useTransform(scrollY, [0, 460], [1, 0.15]);
  const artY = useTransform(scrollY, [0, 520], [0, -70]);
  const skyY = useTransform(scrollY, [0, 700], [0, 140]);
  const howRef = useRef(null);
  const { scrollYProgress: howP } = useScroll({ container: rootRef, target: howRef, offset: ['start 80%', 'end 60%'] });
  const howLine = useSpring(howP, { stiffness: 120, damping: 26 });
  const vp = { root: rootRef, once: true, amount: 0.3 };

  return (
    <>
      <motion.i className="ld-progress" style={{ scaleX: progress }} aria-hidden="true" />
      <header className={`ld-nav ${scrolled ? 'solid' : ''}`}>
        <a className="ld-brand" href="#top" onClick={(e) => { e.preventDefault(); rootRef.current && rootRef.current.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <Logo size={34} /><b>Stratos</b>
        </a>
        <nav className="ld-links" aria-label="Sections">
          <button type="button" onClick={() => go('features')}>Features</button>
          <button type="button" onClick={() => go('ai')}>AI</button>
          <button type="button" onClick={() => go('how')}>How it works</button>
          <button type="button" onClick={() => go('included')}>What&rsquo;s included</button>
        </nav>
        <button type="button" className="ld-signin" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={15} /></button>
      </header>

      <section className="ld-hero" id="top">
        <motion.div className="ld-sky" style={{ y: skyY }} aria-hidden="true">
          <i className="orb o1" /><i className="orb o2" /><i className="orb o3" />
          <span className="stars" /><Neural />
          <SkyCloud className="c1" /><SkyCloud className="c2" /><SkyCloud className="c3" /><SkyCloud className="c4" />
        </motion.div>
        <div className="ld-hero-in">
          <motion.div className="ld-hero-copy" style={{ y: copyY, opacity: copyO }}>
            <motion.div initial="hide" animate="show" transition={{ staggerChildren: 0.09, delayChildren: 0.1 }}>
              <motion.span variants={{ hide: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }} className="ld-eyebrow"><SalesforceMark size={18} />Built for Salesforce teams<i />Powered by Cursor</motion.span>
              <motion.h1 variants={{ hide: { opacity: 0, y: 26 }, show: { opacity: 1, y: 0 } }}>One command center for <Rotator /></motion.h1>
              <motion.p variants={{ hide: { opacity: 0, y: 22 }, show: { opacity: 1, y: 0 } }}>Check org readiness, compare orgs, gate every deployment and turn Jira stories into tested features, with an AI assistant that works alongside you. Your reports stay in your own workspace.</motion.p>
              <motion.div variants={{ hide: { opacity: 0, y: 22 }, show: { opacity: 1, y: 0 } }} className="ld-cta">
                <button type="button" className="ld-btn primary" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={17} /></button>
                <button type="button" className="ld-btn ghost" onClick={() => go('features')}>See what it does<Icon name="chevDown" size={17} /></button>
              </motion.div>
            </motion.div>
          </motion.div>
          <motion.div className="ld-hero-art" style={{ y: artY }} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.9, ease: EASE, delay: 0.25 }}>
            <GatePreview />
            <div className="ld-chip c1"><Icon name="shield" size={15} />Readiness <b>92%</b></div>
            <ChatPreview rootRef={rootRef} className="float" />
            <AiCore size={150} className="float-core" />
          </motion.div>
        </div>
        <button type="button" className="ld-scroll" onClick={() => go('features')} aria-label="Scroll to features"><Icon name="chevDown" size={20} /></button>
        <svg className="ld-wave" viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40c240 60 480 60 720 20s480-50 720 10v20H0z" /></svg>
      </section>

      <Ribbon rootRef={rootRef} />

      <Showcase rootRef={rootRef} head={<Head eyebrow="Features" title="Everything a Salesforce release needs" text="Scroll to see each tool at work. They share one workspace, one set of orgs and one place for every report." rootRef={rootRef} />} />

      <section className="ld-sec ld-mobile-features" id="features-m">
        <Head eyebrow="Features" title="Everything a Salesforce release needs" text="Eight tools that share one workspace, one set of orgs and one place for every report." rootRef={rootRef} />
        <div className="ld-grid">
          {FEATURES.map((f, i) => (
            <Jump key={f.title} as="article" i={i % 4} rootRef={rootRef} className={`ld-card hue-${f.hue}`}>
              <span className="ld-ic"><Icon name={f.icon} size={20} /></span><h3>{f.title}</h3><p>{f.text}</p>
            </Jump>
          ))}
        </div>
      </section>

      <section className="ld-ai" id="ai">
        <div className="ld-ai-bg" aria-hidden="true"><span className="stars" /><i className="orb o1" /><i className="orb o2" /></div>
        <div className="ld-ai-in">
          <div className="ld-ai-copy">
            <Head eyebrow="Stratos AI" title="An assistant that knows your release" text="Ask a question and get an answer in the context of the work in front of you. Built on Cursor, made for the way Salesforce teams work with Agentforce, Einstein, Claude and ChatGPT today." rootRef={rootRef} light />
            <ul className="ld-ai-points">
              {AI_POINTS.map((p, i) => (
                <Jump key={p.title} as="li" i={i} from="left" rootRef={rootRef}><span className="ic"><Icon name={p.icon} size={18} /></span><div><b>{p.title}</b><span>{p.text}</span></div></Jump>
              ))}
            </ul>
            <Jump rootRef={rootRef} i={3}><ChatPreview rootRef={rootRef} /></Jump>
          </div>
          <motion.div className="ld-ai-art" initial={{ opacity: 0, scale: 0.8, rotate: -8 }} whileInView={{ opacity: 1, scale: 1, rotate: 0 }} viewport={vp} transition={{ duration: 1, ease: EASE }}>
            <Orbit />
          </motion.div>
        </div>
      </section>

      <section className="ld-sec alt" id="how">
        <Head eyebrow="How it works" title="From sign-in to a finished report in three steps" rootRef={rootRef} />
        <div className="ld-how-wrap" ref={howRef}>
          <div className="ld-how-line" aria-hidden="true"><motion.i style={{ scaleX: howLine }} /></div>
          <ol className="ld-how">
            {HOW.map((h, i) => (
              <Jump key={h.title} as="li" i={i} rootRef={rootRef}>
                <span className="n">{i + 1}</span>
                <span className="ic"><Icon name={h.icon} size={22} /></span>
                <h3>{h.title}</h3>
                <p>{h.text}</p>
              </Jump>
            ))}
          </ol>
        </div>
        <div className="ld-stats">
          {STATS.map((s, i) => (
            <Jump key={s.label} i={i} from="right" rootRef={rootRef}><CountUp to={s.value} suffix={s.suffix} rootRef={rootRef} /><span>{s.label}</span></Jump>
          ))}
        </div>
      </section>

      <section className="ld-sec" id="included">
        <Head eyebrow="What's included" title="A whole delivery toolkit in one app" text="Open the menu after you sign in and everything below is already there." rootRef={rootRef} />
        <div className="ld-inc">
          {INCLUDED.map((g, i) => (
            <Jump key={g.title} as="article" i={i} from={i % 3 === 0 ? 'left' : i % 3 === 2 ? 'right' : 'up'} rootRef={rootRef} className="ld-inc-card">
              <header><span className="ld-ic"><Icon name={g.icon} size={18} /></span><h3>{g.title}</h3></header>
              <ul>{g.items.map((t) => <li key={t}><Icon name="check" size={14} stroke={3} />{t}</li>)}</ul>
            </Jump>
          ))}
        </div>
      </section>

      <section className="ld-end">
        <div className="ld-ai-bg" aria-hidden="true"><span className="stars" /><i className="orb o1" /><i className="orb o2" /></div>
        <Jump className="ld-end-in" rootRef={rootRef}>
          <AiCore size={170} />
          <div>
            <h2>Ready to get started?</h2>
            <p>Sign in with Cursor. Stratos checks your computer first, so you know everything is in place.</p>
            <button type="button" className="ld-btn primary" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={17} /></button>
          </div>
        </Jump>
      </section>

      <footer className="ld-foot">
        <span className="ld-brand"><Logo size={26} /><b>Stratos</b></span>
        <span>The Salesforce command center</span>
        <span>Your reports stay in your own workspace.</span>
      </footer>
    </>
  );
}
