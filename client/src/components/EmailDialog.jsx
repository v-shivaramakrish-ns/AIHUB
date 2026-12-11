import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Icon } from '../ui.jsx';
import Pal from './Pal.jsx';

/**
 * First popup of the email sign-in: asks for the company email. Continue opens the terms popup, and accepting
 * those signs the person in. Enter continues once the address is accepted.
 */
export default function EmailDialog({ value, onChange, domains, ok, onCancel, onContinue }) {
  const input = useRef(null);
  const shown = value.trim().length > 0;
  useEffect(() => { if (input.current) input.current.focus(); }, []);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onCancel]);
  const submit = (e) => { e.preventDefault(); if (ok) onContinue(); };

  return (
    <motion.div className="tm-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <motion.form className="tm-card em-card" role="dialog" aria-modal="true" aria-labelledby="em-title" onSubmit={submit}
        initial={{ opacity: 0, y: 22, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
        <header className="tm-head">
          <div className="tm-head-copy">
            <div className="tm-kicker">Email sign-in</div>
            <h3 id="em-title">What is your company email?</h3>
            <p>Only an @{domains[0]} address can sign in. Next you read and accept the terms, then you are in.</p>
          </div>
          <Pal name="astro" size={96} className="tm-pal" />
        </header>
        <div className="em-body">
          <label className="su-guest-email">
            <span>Company email</span>
            <input ref={input} type="email" autoComplete="email" placeholder={`you@${domains[0]}`} value={value} onChange={(e) => onChange(e.target.value)} />
          </label>
          <div className={`em-hint ${shown && !ok ? 'bad' : ''}`}>
            {shown && !ok ? <><Icon name="alert" size={13} />Use an @{domains[0]} address.</> : shown ? <><Icon name="checkCircle" size={13} />That address can sign in.</> : <>&nbsp;</>}
          </div>
        </div>
        <footer className="tm-foot">
          <div className="tm-actions" style={{ marginTop: 0 }}>
            <button type="button" className="tm-btn" onClick={onCancel}>Back</button>
            <button type="submit" className="tm-btn go" disabled={!ok}>Continue<Icon name="arrowRight" size={16} /></button>
          </div>
        </footer>
      </motion.form>
    </motion.div>
  );
}
