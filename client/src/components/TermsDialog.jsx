import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Icon } from '../ui.jsx';
import Pal from './Pal.jsx';

/**
 * What Stratos does when someone signs in, in plain words. One list per way of signing in, so a guest is never told
 * about Cursor and a Cursor user is told about everything. Change the text here and raise TERMS_VERSION in server/index.js.
 */
const SECTIONS = {
  cursor: {
    title: 'Before you sign in with Cursor',
    lead: 'You are about to sign in with your Cursor account. This is what Stratos will connect to and use on this computer. Please read all of it.',
    items: [
      { icon: 'sparkles', head: 'Your Cursor account', text: 'The sign-in opens on cursor.com in your browser. Stratos reads your name and email from your Cursor account and never sees your Cursor password. The sign-in is kept by the Cursor SDK in your profile on this computer, and it is removed when you sign out.' },
      { icon: 'message', head: 'The AI assistant', text: 'Your questions to the assistant are sent to Cursor, together with the page summary, code or story text you choose to include. They are handled under Cursor\'s own terms and your Cursor plan. When you ask for records from your org, the read-only query result is sent to Cursor so it can answer. The assistant never writes to your org.' },
      { icon: 'cloud', head: 'Salesforce CLI and your orgs', text: 'Stratos uses the Salesforce CLI on this computer. It lists the orgs you have logged in to, and it uses those saved logins (access tokens) to read org information, metadata, limits and records. It changes an org only when you confirm a deployment or a fix. You choose which orgs Stratos may use.' },
      { icon: 'code', head: 'PMD and Java', text: 'Code reviews run PMD with Java on this computer. Your code is scanned here and is not sent anywhere. It leaves this computer only if you ask the AI for a fix, and then only the code needed for that fix is sent to Cursor.' },
      { icon: 'db', head: 'What is saved, and where', text: 'Reports, run history, settings and notifications are saved in your own workspace folder on this computer. If you connect a OneDrive or SharePoint folder, Stratos reads the files in the folders you choose and may save reports into them.' },
      { icon: 'users', head: 'Your company\'s sign-in record', text: 'Your name, email and the time you signed in are written to the shared Users workbook in SharePoint (the AI Hub / Login Users folder). Signing in with Cursor and signing in with email are recorded as two rows. A later sign-in updates the last login time.' },
      { icon: 'shield', head: 'Your responsibility', text: 'Use only orgs you are allowed to use, and check what the AI writes before you rely on it or deploy it. Findings, scores and estimates are guidance and not a substitute for your own review.' },
    ],
    glance: [
      [true, 'Stratos AI assistant: ask questions and pull records from your org, like an Agentforce agent'],
      [true, 'AI fixes in Code Review, AI-written test cases and effort estimates'],
      [true, 'Your Salesforce CLI logins, picked up automatically on this computer'],
      [true, 'PMD code review, impact analysis, deployments and reports'],
    ],
    accept: 'I have read and I acknowledge that Stratos will connect to my Cursor account, the Salesforce CLI and PMD on this computer as described above.',
    go: 'Continue to Cursor',
  },
  email: {
    title: 'Before you sign in with email',
    lead: 'You are signing in with your company email, without a Cursor account. This is what Stratos will and will not do. Please read all of it.',
    items: [
      { icon: 'lock', head: 'No Cursor, no AI', text: 'This sign-in does not use Cursor, so the AI assistant and every feature that needs it (writing test cases, AI fixes, AI estimates) stay switched off. Everything else works. You can sign out and sign in with Cursor at any time.' },
      { icon: 'cloud', head: 'Salesforce CLI and your orgs', text: 'Stratos uses the Salesforce CLI on this computer. You log in to each org yourself, a Production or a Sandbox, from the Connections page. The login opens in your browser and is saved by the CLI on this computer. With an email sign-in you do not see other Salesforce logins stored on this computer, and Stratos reads only the orgs you add. It changes an org only when you confirm a deployment.' },
      { icon: 'code', head: 'PMD and Java', text: 'Code reviews run PMD with Java on this computer. Your code is scanned here and is not sent anywhere.' },
      { icon: 'db', head: 'What is saved, and where', text: 'Only a company email address is accepted. Reports, run history and settings are saved in a workspace for that email on this computer. Your name, email and the time you signed in are written to the shared Users workbook in SharePoint, not only on this computer.' },
      { icon: 'shield', head: 'Your responsibility', text: 'Use only orgs you are allowed to use. Findings, scores and estimates are guidance and not a substitute for your own review.' },
    ],
    glance: [
      [false, 'Stratos AI assistant and pulling records by asking in plain words'],
      [false, 'AI fixes in Code Review, AI-written test cases and effort estimates'],
      [true, 'PMD code review, impact analysis, deployments and reports'],
      [true, 'Salesforce orgs that you log in to yourself from the Connections page'],
    ],
    accept: 'I have read and I acknowledge that Stratos will use the Salesforce CLI and PMD on this computer as described above, and that AI features are not available with an email sign-in.',
    go: 'Sign in with email',
  },
};

/**
 * The terms shown before either way of signing in. The tick box stays locked until the text has been read to the end
 * (scrolled down), and Continue stays locked until the box is ticked.
 */
export default function TermsDialog({ mode, onAccept, onCancel }) {
  const t = SECTIONS[mode] || SECTIONS.cursor;
  const body = useRef(null);
  const [read, setRead] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const check = useCallback(() => {
    const el = body.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 12) setRead(true);
  }, []);
  useEffect(() => { check(); }, [check]);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onCancel]);

  return (
    <motion.div className="tm-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <motion.div className="tm-card" role="dialog" aria-modal="true" aria-labelledby="tm-title" initial={{ opacity: 0, y: 22, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
        <header className="tm-head">
          <div className="tm-head-copy">
            <div className="tm-kicker">{mode === 'email' ? 'Email sign-in' : 'Cursor sign-in'}</div>
            <h3 id="tm-title">{t.title}</h3>
            <p>{t.lead}</p>
          </div>
          <Pal name={mode === 'email' ? 'astro' : 'einstein'} size={108} className="tm-pal" />
        </header>
        <div className="tm-body" ref={body} onScroll={check} tabIndex={0}>
          <div className="tm-glance">
            <div className="tm-glance-t">{mode === 'email' ? 'What you get with email' : 'What you get with Cursor'}</div>
            {t.glance.map(([yes, text]) => (
              <div key={text} className={`tm-gl ${yes ? 'on' : 'off'}`}>
                <span className="tm-gi"><Icon name={yes ? 'check' : 'x'} size={12} stroke={2.6} /></span>
                <span>{text}{!yes && <em> Not available</em>}</span>
              </div>
            ))}
          </div>
          {t.items.map((it, i) => (
            <section key={it.head} className="tm-item">
              <span className="tm-n"><Icon name={it.icon} size={15} /></span>
              <div><h4>{i + 1}. {it.head}</h4><p>{it.text}</p></div>
            </section>
          ))}
          <p className="tm-end">That is everything. Thank you for reading.</p>
        </div>
        <footer className="tm-foot">
          {!read && <div className="tm-hint"><Icon name="chevDown" size={14} />Scroll to the end to continue</div>}
          <label className={`tm-check ${read ? '' : 'off'}`}>
            <input type="checkbox" checked={agreed} disabled={!read} onChange={(e) => setAgreed(e.target.checked)} />
            <span>{t.accept}</span>
          </label>
          <div className="tm-actions">
            <button type="button" className="tm-btn" onClick={onCancel}>Back</button>
            <button type="button" className="tm-btn go" disabled={!agreed} onClick={() => onAccept()}>{t.go}<Icon name="arrowRight" size={16} /></button>
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
}
