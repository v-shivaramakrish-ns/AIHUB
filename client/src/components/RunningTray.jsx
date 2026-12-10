import { useCallback, useRef, useState } from 'react';
import { JOB_LABEL, jobLink, navigate, timeAgo, useDismiss, useRunning } from '../lib.js';
import { Icon } from '../ui.jsx';

/** The job's current step and percentage, for a one-line status. */
export function jobNow(j) {
  const steps = j.steps || [];
  const cur = steps.find((s) => s.status === 'running') || steps.find((s) => s.status === 'pending') || steps[steps.length - 1];
  const done = steps.filter((s) => s.status !== 'pending' && s.status !== 'running').length;
  const pct = steps.length ? Math.min(99, Math.round(((done + (cur && cur.status === 'running' ? (cur.progress || 0) / 100 : 0)) / steps.length) * 100)) : 0;
  return { label: cur ? cur.label : 'Starting', detail: cur && cur.detail, pct, step: `${Math.min(done + 1, steps.length)} of ${steps.length}` };
}

/**
 * Top-bar button that shows everything still running, whichever page the person is on. Click an item to go back to it.
 * Disappears when nothing is running.
 */
export default function RunningTray() {
  const { running, pending } = useRunning();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const n = running.length + pending.length;
  if (!n) return null;
  const go = (p) => { setOpen(false); navigate(p); };
  return (
    <div className="tray-anchor" ref={ref}>
      <button className="tray-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Things still running in the background">
        <span className="spin" />{n} running
      </button>
      {open && (
        <div className="tray-pop" role="menu">
          <div className="tray-head"><span>Running now</span><a href="#/activity" onClick={() => setOpen(false)} className="small">All activity</a></div>
          {running.map((j) => {
            const now = jobNow(j);
            return (
              <button key={j.id} className="tray-item" onClick={() => go(jobLink(j))}>
                <div className="t">{j.title || JOB_LABEL[j.kind] || j.kind}</div>
                <div className="s">{JOB_LABEL[j.kind] || j.kind} · step {now.step}: {now.label}{now.detail ? ` · ${now.detail}` : ''}</div>
                <div className="bar"><i style={{ width: `${now.pct}%`, background: 'var(--accent)', transition: 'width .6s' }} /></div>
              </button>
            );
          })}
          {pending.map((p) => (
            <button key={p.id} className="tray-item" onClick={() => go(p.link)}>
              <div className="t">{p.label}</div>
              <div className="s">Started {timeAgo(new Date(p.since).toISOString())}. Keep Stratos open until it finishes.</div>
              <div className="bar"><i className="indet" style={{ width: '40%', background: 'var(--accent)' }} /></div>
            </button>
          ))}
          <div className="tray-foot muted"><Icon name="info" size={12} /> Jobs keep running on the server when you leave a page. You get a notification when each one finishes.</div>
        </div>
      )}
    </div>
  );
}
