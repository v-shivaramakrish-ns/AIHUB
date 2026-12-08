import { Fragment, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, animate, motion, useInView, useMotionValueEvent, useScroll, useSpring, useTransform } from 'motion/react';
import { Icon, Logo } from '../ui.jsx';
import { Mascot } from '../components/Brand.jsx';
import SignInModal from '../components/SignInModal.jsx';
import './landing.css';

const EASE = [0.2, 0.7, 0.2, 1];
const WORDS = ['org readiness', 'deployment gates', 'test cases', 'code quality', 'post-deployment checks', 'org health'];

/* ---------- what Stratos does: each item says what you give it, what it does and what you get ---------- */

const STORY = [
  { id: 'gate', mascot: 'astro', icon: 'rocket', title: 'Deployment gate', text: 'Validate, scan and test a release before it goes anywhere, then wait for approval.',
    give: ['Your release package', 'The target org'], does: ['Validate the deployment', 'Scan the code with PMD', 'Run Apex tests against your coverage bar', 'Hold for approval'], get: ['An approved or blocked decision', 'The reason for every stage'] },
  { id: 'readiness', mascot: 'appy', icon: 'shield', title: 'Org readiness', text: 'Check an org against your prerequisites document and fix what can be fixed for you.',
    give: ['A prerequisites document', 'The org to check'], does: ['Read every requirement', 'Check each one in the org', 'Apply the automatic fixes you choose'], get: ['A readiness report', 'What still needs a person'] },
  { id: 'tests', mascot: 'einstein', icon: 'flask', title: 'Test cases from Jira', text: 'Turn a Jira story into test cases, then have Cursor check them in the org.',
    give: ['A Jira story key'], does: ['Read the story and its acceptance criteria', 'Write the test cases', 'Check each case against a real org'], get: ['An Excel test sheet', 'Evidence for every case'] },
  { id: 'postdeploy', mascot: 'appy', icon: 'checkCircle', title: 'Post-deployment check', text: 'Upload the manual post-deployment steps and confirm each one in the org.',
    give: ['Excel or Word with the manual steps', 'The target org'], does: ['Read every step', 'Look each component up in the org', 'Keep confirmed, missing and manual apart'], get: ['What was verified', 'What a person still has to do'] },
  { id: 'compare', mascot: 'astro', icon: 'compare', title: 'Org and metadata compare', text: 'Spot drift between orgs, packages and zips, down to the line.',
    give: ['Two orgs, a package.xml or two zips'], does: ['List what exists on each side', 'Compare the content of shared components', 'Retrieve a metadata zip on request'], get: ['What is missing or different', 'A shareable report'] },
  { id: 'pmd', mascot: 'codey', icon: 'code', title: 'Code scan with PMD', text: 'Security and performance rules for Apex, Visualforce and LWC, with every rule shown in full.',
    give: ['Your source or a project folder'], does: ['Scan with a recommended ruleset', 'Group findings by priority', 'Explain a rule when you ask'], get: ['Findings with the full rule name', 'A quality gate you can set'] },
  { id: 'health', mascot: 'einstein', icon: 'activity', title: 'Org health and story sizing', text: 'Keep an eye on limits, security and technical debt, and size your backlog.',
    give: ['An org', 'A set of user stories'], does: ['Check limits and settings', 'Review security posture', 'Estimate story points'], get: ['One health score', 'Points for every story'] },
];

const NAV_GROUPS = [
  ['Deliver', [['rocket', 'Deployment gate'], ['shield', 'Org readiness'], ['compare', 'Compare']]],
  ['Quality', [['flask', 'Test cases'], ['checkCircle', 'Feature validation']]],
  ['Code & health', [['code', 'PMD code scan'], ['ruler', 'Story sizing'], ['activity', 'Org health']]],
];
const TILES = [
  ['rocket', 'Deployment gate', 'Validate, scan, test, approve'],
  ['shield', 'Org readiness', 'Check an org against your document'],
  ['flask', 'Test cases', 'From a Jira story to an Excel sheet'],
  ['checkCircle', 'Post-deployment check', 'Confirm the manual steps in the org'],
  ['compare', 'Compare', 'Orgs, packages and zips'],
  ['activity', 'Org health', 'Limits, security, technical debt'],
];

const STATEMENT = 'Every release asks the same questions. Is the org ready? Did the code pass? Did the steps get done? Stratos answers them in one place, and an assistant is there when you want to ask.';

const AI_POINTS = [
  { icon: 'message', title: 'Ask in plain words', text: 'Questions about Apex, Flow, SOQL or your release, answered right next to your work.' },
  { icon: 'eye', title: 'Knows the page you are on', text: 'Turn on page context and the assistant sees what you see, so you never have to explain it.' },
  { icon: 'cpu', title: 'Your choice of model', text: 'Pick from the models on your Cursor plan. Every reply shows the tokens it used.' },
];
const SKILLS = ['Executive summary', 'Flow or Apex?', 'Write SOQL', 'Review a story', 'Generate Apex tests', 'Explain a PMD rule'];
const PROMPTS = ['Explain this PMD rule in plain words', 'Write SOQL for accounts with no owner', 'Should this be a Flow or Apex?', 'Summarise this report for a manager', 'Draft Apex tests for this class'];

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
const INCLUDED = [
  { icon: 'grid', title: 'Workspace', items: ['Dashboard with trends and what needs attention', 'Reports and a single Logs view', 'Notifications and effort-saved tracking', 'Connected orgs, with session status'] },
  { icon: 'flask', title: 'Quality', items: ['Test cases generated from Jira stories', 'Feature validation against a real org', 'Post-deployment steps checked in the org', 'Excel and Word exports of every result'] },
  { icon: 'code', title: 'Code & health', items: ['PMD code scan with a recommended ruleset', 'Story sizing for a set of user stories', 'Org health score'] },
  { icon: 'rocket', title: 'Deliver', items: ['Deployment gate: validate, PMD, tests, approval', 'Org readiness for Life Sciences Cloud', 'Compare orgs, packages, zips and files'] },
  { icon: 'plug', title: 'Connections', items: ['Salesforce CLI and your org logins', 'Cursor for the AI assistant', 'Jira for stories', 'SharePoint folders for documents and reports'] },
  { icon: 'lock', title: 'Private by design', items: ['A separate workspace for each person', 'No passwords stored by Stratos', 'Work resumes after a restart'] },
];

/* ---------- small pieces ---------- */

/** The highlighted word in the headline rolls up like a reel. */
function Reel() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => n + 1), 2300); return () => clearInterval(t); }, []);
  const n = WORDS.length;
  const widest = WORDS.reduce((a, b) => (b.length > a.length ? b : a));
  return (
    <span className="lp-reel" aria-label={WORDS.join(', ')}>
      <span className="lp-reel-size" aria-hidden="true">{widest}</span>
      {WORDS.map((w, idx) => {
        const pos = (((idx - i) % n) + n) % n;
        const p = pos === n - 1 ? -1 : Math.min(pos, 2);
        return (
          <motion.span key={w} className="lp-reel-w" aria-hidden="true" initial={false} animate={{ y: `${p * 105}%`, opacity: p === 0 ? 1 : 0, filter: p === 0 ? 'blur(0px)' : 'blur(8px)', scale: p === 0 ? 1 : 0.94 }} transition={{ duration: 0.8, ease: [0.65, 0, 0.2, 1] }}>{w}</motion.span>
        );
      })}
    </span>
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
    <M className={className} style={style} initial={{ opacity: 0, scale: 0.94, ...start }} whileInView={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      viewport={{ root: rootRef, once: true, amount: 0.18 }} transition={{ type: 'spring', stiffness: 120, damping: 17, mass: 0.9, delay: Math.min(i, 5) * 0.07 }}>
      {children}
    </M>
  );
}

/** A section heading whose words rise into place. */
function Head({ eyebrow, title, text, rootRef, light = false }) {
  const h = useRef(null);
  const seen = useInView(h, { root: rootRef, once: true, amount: 0.8 });
  return (
    <div className={`lp-head ${light ? 'light' : ''}`}>
      <motion.em initial={{ opacity: 0, y: 10 }} animate={{ opacity: seen ? 1 : 0, y: seen ? 0 : 10 }} transition={{ duration: 0.5 }}>{eyebrow}</motion.em>
      <h2 ref={h} aria-label={title}>{title.split(' ').map((w, i) => (
        <Fragment key={i}>
          <span className="w" aria-hidden="true"><motion.span initial={false} animate={{ y: seen ? 0 : '115%' }} transition={{ duration: 0.65, ease: EASE, delay: 0.05 + i * 0.05 }}>{w}</motion.span></span>{' '}
        </Fragment>
      ))}</h2>
      {text && <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: seen ? 1 : 0, y: seen ? 0 : 14 }} transition={{ duration: 0.6, delay: 0.3 }}>{text}</motion.p>}
    </div>
  );
}

/** One word of the statement: it lights up as you scroll past it. */
function ScrubWord({ word, p, i, n }) {
  const o = useTransform(p, [Math.max(0, (i - 1) / n), (i + 2) / n], [0.14, 1]);
  return <><motion.span style={{ opacity: o }}>{word}</motion.span>{' '}</>;
}
function Statement({ rootRef }) {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ container: rootRef, target: ref, offset: ['start 0.9', 'end 0.45'] });
  const words = STATEMENT.split(' ');
  return (
    <section className="lp-statement" ref={ref}>
      <p>{words.map((w, i) => <ScrubWord key={i} word={w} p={scrollYProgress} i={i} n={words.length} />)}</p>
    </section>
  );
}

/** The product window in the hero. It tilts up into place as you scroll and walks through the tools. */
function Canvas({ rootRef }) {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ container: rootRef, target: ref, offset: ['start end', 'start 0.3'] });
  const rotate = useTransform(scrollYProgress, [0, 1], [18, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);
  const lift = useTransform(scrollYProgress, [0, 1], [60, 0]);
  const [on, setOn] = useState(0);
  useEffect(() => { const t = setInterval(() => setOn((n) => (n + 1) % TILES.length), 2200); return () => clearInterval(t); }, []);
  const activeName = TILES[on][1];
  return (
    <div className="lp-canvas-wrap" ref={ref}>
      <motion.div className="lp-canvas" style={{ rotateX: rotate, scale, y: lift }}>
        <div className="lp-win-top"><span className="r" /><span className="y" /><span className="g" /><b>Stratos</b></div>
        <div className="lp-app">
          <aside>
            {NAV_GROUPS.map(([g, items]) => (
              <div key={g}>
                <small>{g}</small>
                {items.map(([ic, n]) => <span key={n} className={activeName.startsWith(n.split(' ')[0]) ? 'on' : ''}><Icon name={ic} size={14} />{n}</span>)}
              </div>
            ))}
          </aside>
          <div className="lp-tiles">
            {TILES.map(([ic, t, d], i) => (
              <div key={t} className={`lp-tile ${i === on ? 'on' : ''}`}>
                <span className="ic"><Icon name={ic} size={18} /></span>
                <b>{t}</b><small>{d}</small>
              </div>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

const Row = ({ i = 0, children, className = '' }) => (
  <motion.li className={className} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.12 + i * 0.1, duration: 0.45, ease: EASE }}>{children}</motion.li>
);
/** A tool, drawn as what you give it, what it does and what you get. */
function FlowScreen({ s }) {
  return (
    <div className="lp-flow">
      <div className="col">
        <small>You give it</small>
        <ul>{s.give.map((t, i) => <Row key={t} i={i}><Icon name="arrowRight" size={13} stroke={2.4} />{t}</Row>)}</ul>
      </div>
      <motion.i className="link" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.2, duration: 0.5, ease: EASE }} />
      <div className="col mid">
        <small>Stratos does</small>
        <ul>{s.does.map((t, i) => <Row key={t} i={i + 1} className="step"><span className="n">{i + 1}</span>{t}</Row>)}</ul>
      </div>
      <motion.i className="link" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.5, duration: 0.5, ease: EASE }} />
      <div className="col">
        <small>You get</small>
        <ul>{s.get.map((t, i) => <Row key={t} i={i + 3} className="out"><Icon name="check" size={13} stroke={3} />{t}</Row>)}</ul>
      </div>
    </div>
  );
}

/** The pinned tour: the page stays put while the window and the list follow your scrolling. */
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
    <section className="lp-story" id="features" ref={ref} style={{ '--n': STORY.length }}>
      <div className="lp-story-stick">
        {head}
        <div className="lp-story-body">
          <ol className="lp-story-list">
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
          <div className="lp-story-stage">
            <div className="lp-win">
              <div className="lp-win-top"><span className="r" /><span className="y" /><span className="g" /><b>{S.title}</b></div>
              <AnimatePresence mode="wait">
                <motion.div key={S.id} className="lp-win-body" initial={{ opacity: 0, y: 34, scale: 0.97, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -26, scale: 0.98, filter: 'blur(4px)' }} transition={{ duration: 0.42, ease: EASE }}>
                  <FlowScreen s={S} />
                </motion.div>
              </AnimatePresence>
            </div>
            <span className="lp-story-glow" />
            <AnimatePresence mode="wait">
              <motion.span key={S.id} className="lp-story-pal" aria-hidden="true" initial={{ opacity: 0, y: 40, rotate: -6 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ type: 'spring', stiffness: 160, damping: 16 }}>
                <Mascot name={S.mascot} size={142} />
              </motion.span>
            </AnimatePresence>
          </div>
        </div>
        <div className="lp-story-track"><motion.i style={{ scaleX: fill }} /></div>
      </div>
    </section>
  );
}

/** The assistant, shown by what it can do: skills, a prompt being typed and the switches that shape its answers. */
function AssistantPanel({ rootRef }) {
  const ref = useRef(null);
  const seen = useInView(ref, { root: rootRef, amount: 0.4 });
  const [k, setK] = useState(0);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setN(PROMPTS[k].length); return undefined; }
    setN(0);
    let c = 0;
    const type = setInterval(() => { c += 1; setN(c); if (c >= PROMPTS[k].length) clearInterval(type); }, 34);
    const next = setTimeout(() => setK((x) => (x + 1) % PROMPTS.length), PROMPTS[k].length * 34 + 1700);
    return () => { clearInterval(type); clearTimeout(next); };
  }, [seen, k]);
  return (
    <div className="lp-assist" ref={ref}>
      <div className="top"><span className="spark"><Icon name="sparkles" size={14} stroke={2.2} /></span><b>Stratos AI</b><em>on Cursor</em></div>
      <div className="skills"><small>Skills</small><div>{SKILLS.map((s, i) => <motion.span key={s} initial={{ opacity: 0, y: 8 }} animate={seen ? { opacity: 1, y: 0 } : {}} transition={{ delay: 0.1 + i * 0.07 }}>{s}</motion.span>)}</div></div>
      <div className="ask"><Icon name="message" size={15} /><span>{PROMPTS[k].slice(0, n)}<i className="caret" /></span><button type="button" tabIndex={-1} aria-hidden="true"><Icon name="arrowRight" size={15} stroke={2.4} /></button></div>
      <div className="opts">
        <span><Icon name="eye" size={13} />Page context</span>
        <span><Icon name="cpu" size={13} />Model of your choice</span>
        <span><Icon name="check" size={13} stroke={3} />Token use shown</span>
      </div>
    </div>
  );
}

/**
 * The public home page: what Stratos can do, told as you scroll. "Sign in" (top right and in the page) opens the popup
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
      <div className="lp-root" ref={setRootEl}>
        {rootEl && <Page rootRef={rootRef} scrolled={scrolled} go={go} setOpen={setOpen} />}
        <AnimatePresence>{open && <SignInModal key="signin" info={info} onClose={() => setOpen(false)} onSignedIn={onSignedIn} onReady={onReady} />}</AnimatePresence>
      </div>
    </MotionConfig>
  );
}

function Page({ rootRef, scrolled, go, setOpen }) {
  const { scrollY, scrollYProgress } = useScroll({ container: rootRef });
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 28 });
  const copyY = useTransform(scrollY, [0, 600], [0, 90]);
  const copyO = useTransform(scrollY, [0, 520], [1, 0.1]);
  const auraY = useTransform(scrollY, [0, 800], [0, 220]);
  const chipA = useTransform(scrollY, [0, 800], [0, -120]);
  const chipB = useTransform(scrollY, [0, 800], [0, -50]);
  const howRef = useRef(null);
  const { scrollYProgress: howP } = useScroll({ container: rootRef, target: howRef, offset: ['start 80%', 'end 60%'] });
  const howLine = useSpring(howP, { stiffness: 120, damping: 26 });
  const vp = { root: rootRef, once: true, amount: 0.3 };
  const lift = { hide: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0 } };

  return (
    <>
      <motion.i className="lp-progress" style={{ scaleX: progress }} aria-hidden="true" />
      <header className={`lp-nav ${scrolled ? 'solid' : ''}`}>
        <a className="lp-brand" href="#top" onClick={(e) => { e.preventDefault(); rootRef.current && rootRef.current.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <Logo size={32} /><b>Stratos</b>
        </a>
        <nav className="lp-links" aria-label="Sections">
          <button type="button" onClick={() => go('features')}>What it does</button>
          <button type="button" onClick={() => go('ai')}>AI</button>
          <button type="button" onClick={() => go('how')}>How it works</button>
          <button type="button" onClick={() => go('included')}>What&rsquo;s included</button>
        </nav>
        <button type="button" className="lp-signin" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={15} /></button>
      </header>

      <section className="lp-hero" id="top">
        <motion.div className="lp-aura" style={{ y: auraY }} aria-hidden="true"><i className="a1" /><i className="a2" /><i className="a3" /><span className="grid" /></motion.div>
        <motion.div className="lp-hero-copy" style={{ y: copyY, opacity: copyO }}>
          <motion.div initial="hide" animate="show" transition={{ staggerChildren: 0.1, delayChildren: 0.1 }}>
            <motion.span variants={lift} className="lp-eyebrow"><Icon name="sparkles" size={14} stroke={2.2} />Built for Salesforce teams<i />Powered by Cursor</motion.span>
            <motion.h1 variants={lift}>One command center for<br /><Reel /></motion.h1>
            <motion.p variants={lift}>Gate deployments, check org readiness, turn Jira stories into tested features, confirm post-deployment steps and ask an assistant that knows your release. All in one workspace.</motion.p>
            <motion.div variants={lift} className="lp-cta">
              <button type="button" className="lp-btn primary" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={17} /></button>
              <button type="button" className="lp-btn ghost" onClick={() => go('features')}>See what it does<Icon name="chevDown" size={17} /></button>
            </motion.div>
          </motion.div>
        </motion.div>
        <div className="lp-hero-stage">
          <Canvas rootRef={rootRef} />
          <motion.div className="lp-pal left" aria-hidden="true" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7, duration: 0.9, ease: EASE }}><Mascot name="einstein" size={176} /></motion.div>
          <motion.div className="lp-pal right" aria-hidden="true" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.9, ease: EASE }}><Mascot name="astro" size={176} /></motion.div>
          <motion.div className="lp-chip c1" style={{ y: chipA }}><Icon name="sparkles" size={15} />Ask the assistant anything</motion.div>
          <motion.div className="lp-chip c2" style={{ y: chipB }}><Icon name="file" size={15} />Word, Excel and PDF reports</motion.div>
        </div>
      </section>

      <Statement rootRef={rootRef} />

      <Showcase rootRef={rootRef} head={<Head eyebrow="What it does" title="Everything a Salesforce release needs" text="Scroll through the tools. Each one takes what you already have and hands back something you can act on." rootRef={rootRef} light />} />

      <section className="lp-sec lp-mobile-features" id="features-m">
        <Head eyebrow="What it does" title="Everything a Salesforce release needs" text="Tools that share one workspace, one set of orgs and one place for every report." rootRef={rootRef} />
        <div className="lp-grid">
          {STORY.map((f, i) => (
            <Jump key={f.id} as="article" i={i % 4} rootRef={rootRef} className="lp-card">
              <span className="ic"><Icon name={f.icon} size={20} /></span><h3>{f.title}</h3><p>{f.text}</p>
            </Jump>
          ))}
        </div>
      </section>

      <section className="lp-ai" id="ai">
        <div className="lp-aura" aria-hidden="true"><i className="a1" /><i className="a2" /></div>
        <div className="lp-ai-in">
          <div className="lp-ai-copy">
            <Head eyebrow="Stratos AI" title="Ask, don't search" text="An assistant built on Cursor that works in the context of your release. It writes, explains and sizes. You decide." rootRef={rootRef} light />
            <ul className="lp-ai-points">
              {AI_POINTS.map((p, i) => (
                <Jump key={p.title} as="li" i={i} from="left" rootRef={rootRef}><span className="ic"><Icon name={p.icon} size={18} /></span><div><b>{p.title}</b><span>{p.text}</span></div></Jump>
              ))}
            </ul>
          </div>
          <motion.div className="lp-ai-art" initial={{ opacity: 0, y: 60, scale: 0.92 }} whileInView={{ opacity: 1, y: 0, scale: 1 }} viewport={vp} transition={{ duration: 0.9, ease: EASE }}>
            <span className="lp-ai-core" aria-hidden="true"><Mascot name="einstein" size={176} /></span>
            <AssistantPanel rootRef={rootRef} />
          </motion.div>
        </div>
      </section>

      <section className="lp-sec light" id="how">
        <Head eyebrow="How it works" title="From sign-in to a finished report in three steps" rootRef={rootRef} />
        <div className="lp-how-wrap" ref={howRef}>
          <div className="lp-how-line" aria-hidden="true"><motion.i style={{ scaleX: howLine }} /></div>
          <ol className="lp-how">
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
        <div className="lp-stats">
          {STATS.map((s, i) => (
            <Jump key={s.label} i={i} from="right" rootRef={rootRef}><CountUp to={s.value} suffix={s.suffix} rootRef={rootRef} /><span>{s.label}</span></Jump>
          ))}
        </div>
      </section>

      <section className="lp-sec light alt" id="included">
        <Head eyebrow="What's included" title="A whole delivery toolkit in one app" text="Open the menu after you sign in and everything below is already there." rootRef={rootRef} />
        <div className="lp-inc">
          {INCLUDED.map((g, i) => (
            <Jump key={g.title} as="article" i={i} from={i % 3 === 0 ? 'left' : i % 3 === 2 ? 'right' : 'up'} rootRef={rootRef} className="lp-inc-card">
              <header><span className="ic"><Icon name={g.icon} size={18} /></span><h3>{g.title}</h3></header>
              <ul>{g.items.map((t) => <li key={t}><Icon name="check" size={14} stroke={3} />{t}</li>)}</ul>
            </Jump>
          ))}
        </div>
      </section>

      <section className="lp-end">
        <div className="lp-aura" aria-hidden="true"><i className="a1" /><i className="a2" /></div>
        <Jump className="lp-end-in" rootRef={rootRef}>
          <div className="lp-crew" aria-hidden="true">
            {['codey', 'appy', 'astro', 'einstein'].map((m, i) => <Mascot key={m} name={m} size={i % 2 ? 190 : 170} />)}
          </div>
          <div>
            <h2>Ready to get started?</h2>
            <p>Sign in with Cursor. Stratos checks your computer first, so you know everything is in place.</p>
            <button type="button" className="lp-btn primary" onClick={() => setOpen(true)}>Sign in<Icon name="arrowRight" size={17} /></button>
          </div>
        </Jump>
      </section>

      <footer className="lp-foot">
        <span className="lp-brand"><Logo size={26} /><b>Stratos</b></span>
        <span>The Salesforce command center</span>
        <span>Your reports stay in your own workspace.</span>
      </footer>
    </>
  );
}
