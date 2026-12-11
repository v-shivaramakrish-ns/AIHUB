import { useEffect, useRef, useState } from 'react';
import { JOB_LABEL, jobLink, navigate, useRunning } from '../lib.js';
import { Button, Icon } from '../ui.jsx';
import { jobNow } from './RunningTray.jsx';

const KEEP_DONE_MS = 60000;
const nameOf = (j) => j.title || JOB_LABEL[j.kind] || j.kind;

/**
 * A card for every background job, shown above the toasts on every page. While the job runs it shows its name and a
 * moving bar. When it ends the same card turns into "finished, ready for review" with a button to open the result.
 * Jobs that were already running when the page opened get their card straight away.
 */
export default function JobDock() {
  const { loaded, running, recent } = useRunning();
  const known = useRef(new Map()); // jobs seen running, by id
  const hidden = useRef(new Set()); // running cards the person closed
  const [ended, setEnded] = useState([]); // [{ job, at }]
  const [, bump] = useState(0);
  const key = `${running.map((j) => j.id).join(',')}|${recent.map((j) => `${j.id}:${j.status}`).join(',')}`;

  useEffect(() => {
    if (!loaded) return;
    const live = new Set(running.map((j) => j.id));
    const done = [];
    for (const [id, job] of known.current) {
      if (live.has(id)) continue;
      known.current.delete(id);
      const last = recent.find((r) => r.id === id) || job;
      if (last.status === 'cancelled') continue;
      done.push({ job: last, at: Date.now() });
    }
    for (const j of running) known.current.set(j.id, j);
    if (done.length) setEnded((list) => [...done, ...list.filter((x) => !done.some((d) => d.job.id === x.job.id))].slice(0, 4));
  }, [loaded, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ended.length) return undefined;
    const t = setInterval(() => setEnded((list) => list.filter((x) => Date.now() - x.at < KEEP_DONE_MS)), 5000);
    return () => clearInterval(t);
  }, [ended.length]);

  const go = (j) => navigate(jobLink(j));
  const shown = running.filter((j) => !hidden.current.has(j.id));
  if (!shown.length && !ended.length) return null;

  return (
    <>
      {ended.map(({ job }) => {
        const ok = job.status === 'done';
        return (
          <div key={`end-${job.id}`} className={`toast job-toast ${ok ? 'ok' : 'bad'}`} role="status">
            <span style={{ color: `var(--${ok ? 'ok' : 'bad'})` }}><Icon name={ok ? 'checkCircle' : 'xCircle'} /></span>
            <div className="grow">
              <div className="jt-title">{nameOf(job)} {ok ? 'finished' : 'did not finish'}</div>
              <div className="small muted">{ok ? `Ready for review.${job.outcome && job.outcome.label ? ` ${job.outcome.label}.` : ''}` : (job.outcome && job.outcome.text) || 'Open it to see what went wrong.'}</div>
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <Button size="sm" variant="primary" icon={ok ? 'eye' : 'alert'} onClick={() => { setEnded((l) => l.filter((x) => x.job.id !== job.id)); go(job); }}>{ok ? 'Open result' : 'See details'}</Button>
              </div>
            </div>
            <button className="toast-x" onClick={() => setEnded((l) => l.filter((x) => x.job.id !== job.id))} title="Dismiss" aria-label="Dismiss"><Icon name="x" size={14} stroke={2.4} /></button>
          </div>
        );
      })}
      {shown.map((j) => {
        const now = jobNow(j);
        return (
          <div key={j.id} className="toast job-toast" role="status">
            <span className="spin" style={{ marginTop: 2 }} />
            <div className="grow">
              <button type="button" className="jt-title jt-link" onClick={() => go(j)} title="Go to this job">{nameOf(j)}</button>
              <div className="small muted jt-step">{j.waiting || `${now.label}${now.detail ? ` · ${now.detail}` : ''}`}</div>
              <div className="bar"><i style={{ width: `${now.pct}%`, background: 'var(--accent)', transition: 'width .6s' }} /></div>
              <div className="small faint">{now.pct}% · step {now.step}</div>
            </div>
            <button className="toast-x" onClick={() => { hidden.current.add(j.id); bump((n) => n + 1); }} title="Hide this card. The job keeps running" aria-label="Hide"><Icon name="x" size={14} stroke={2.4} /></button>
          </div>
        );
      })}
    </>
  );
}
