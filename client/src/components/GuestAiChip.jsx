import { useCallback, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { useDismiss } from '../lib.js';
import { Icon } from '../ui.jsx';
import Pal from './Pal.jsx';

/** What needs a Cursor account, in the words shown to a guest. */
const NEEDS = [
  'Stratos AI assistant: ask questions and pull records from your org',
  'AI fixes in Code Review and AI-written test cases',
  'AI effort estimates and story drafting',
];

/**
 * Top-bar chip for guests only. Features that use AI are switched off for a guest; this explains why and offers the
 * Cursor sign-in. Signed-in Cursor users never see it.
 */
export default function GuestAiChip() {
  const { auth, signOut } = useApp();
  const guest = !!(auth && auth.user && auth.user.guest);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  if (!guest) return null;

  return (
    <div className="gai-anchor" ref={ref}>
      <button type="button" className="gai-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="AI features need a Cursor sign-in">
        <Icon name="sparkles" size={15} /><span>AI</span><span className="gai-lock"><Icon name="lock" size={10} stroke={2.4} /></span>
      </button>
      {open && (
        <div className="gai-pop" role="dialog" aria-label="Sign in with Cursor">
          <div className="gai-head">
            <Pal name="einstein" face size={42} className="gai-face" fallback={<span className="gai-ic"><Icon name="sparkles" size={18} /></span>} />
            <div><h4>Sign in with Cursor</h4><p>You are using Stratos as a guest.</p></div>
          </div>
          <p className="gai-why">The AI features run on your own Cursor account. Cursor provides the models and your plan covers the usage, so Stratos needs you to sign in before it can use them. As a guest there is nothing to sign in with, so these features stay off.</p>
          <div className="gai-list-t">Needs a Cursor sign-in</div>
          <ul className="gai-list">
            {NEEDS.map((t) => <li key={t}><Icon name="lock" size={12} />{t}</li>)}
          </ul>
          <p className="gai-ok"><Icon name="checkCircle" size={13} />Everything else, including code review with PMD and your Salesforce orgs, keeps working.</p>
          <button type="button" className="gai-go" disabled={busy} onClick={async () => { setBusy(true); await signOut(); }}>
            <Icon name="sparkles" size={15} />{busy ? 'Opening sign-in…' : 'Sign in with Cursor'}
          </button>
          <p className="gai-fine">You will return to the sign-in screen. Your guest workspace stays on this computer.</p>
        </div>
      )}
    </div>
  );
}
