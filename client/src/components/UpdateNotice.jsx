import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, api, navigate, useRoute } from '../lib.js';
import { useApp } from '../store.jsx';
import { Icon } from '../ui.jsx';
import './update.css';

const SEEN = 'hub.updateSeen';
const WAIT_MS = 15 * 60 * 1000; // a full update, with npm and the build, can take a few minutes
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Whether the Stratos server is answering. The health page does not need a sign-in. */
async function serverUp() {
  try { const r = await fetch(`${API_BASE}/healthz`, { cache: 'no-store' }); return r.ok; } catch { return false; }
}

/**
 * The update state and the update itself, shared by the banner, the profile menu and the Updates page.
 * `refresh(true)` asks GitHub again instead of using the saved answer. `install()` stops Stratos, installs the
 * update and reloads the page once Stratos is back.
 */
export function useUpdateFlow() {
  const { toast } = useApp();
  const [info, setInfo] = useState(null);
  const [phase, setPhase] = useState('idle'); // idle | updating | restarting | stuck
  const [step, setStep] = useState('');
  const [since, setSince] = useState(0);
  const [progress, setProgress] = useState(null); // { phase, message, percent } from the update, read while it runs
  const alive = useRef(true);

  useEffect(() => () => { alive.current = false; }, []);

  const refresh = useCallback(async (fresh = false) => {
    try {
      const u = await api.get(fresh ? '/api/update?fresh=1' : '/api/update');
      if (alive.current) setInfo(u);
      return u;
    } catch { return null; }
  }, []);

  useEffect(() => { refresh(false); }, [refresh]);
  // The server looks for updates on its own; this keeps the screen in step with it without a page reload.
  useEffect(() => {
    const t = setInterval(() => refresh(false), 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [refresh]);

  /** Reads how far the update is. While Stratos is stopped the update program answers on the same address. */
  const readProgress = useCallback(async (direct) => {
    try {
      const p = direct ? await (await fetch(`${API_BASE}/api/update/progress`, { cache: 'no-store' })).json() : await api.get('/api/update/progress');
      if (alive.current && p && p.phase && p.phase !== 'idle') { setProgress(p); if (p.message) setStep(p.message); }
    } catch { /* not reachable for a moment */ }
  }, []);

  const install = useCallback(async () => {
    setSince(Date.now());
    setProgress({ phase: 'waiting', percent: 3, message: 'Stopping Stratos to install the update.' });
    setPhase('updating');
    setStep('Stopping Stratos to install the update.');
    try {
      await api.post('/api/update/start', {});
    } catch (e) {
      setPhase('idle');
      toast(e.message, 'bad');
      return;
    }
    const began = Date.now();
    let down = false;
    while (Date.now() - began < WAIT_MS) {
      await sleep(1500);
      if (await serverUp()) {
        if (!down) {
          if (Date.now() - began > 20000) { setPhase('stuck'); return; } // it never stopped
          await readProgress(false);
          continue;
        }
        window.location.reload(); // Stratos is back on the new version
        return;
      }
      if (!down) {
        down = true;
        setPhase('restarting');
        setStep('Installing the update. This can take a few minutes. This page reloads by itself when Stratos is back.');
      }
      await readProgress(true);
    }
    setPhase('stuck');
  }, [toast, readProgress]);

  return { info, refresh, phase, step, since, progress, install };
}

const STAGES = [
  { id: 'stop', label: 'Stopping Stratos', hint: 'Closes the server so its files can be replaced.' },
  { id: 'install', label: 'Installing the update', hint: 'Downloads the latest version, installs what changed and rebuilds the page.' },
  { id: 'start', label: 'Starting Stratos again', hint: 'This page reloads by itself as soon as Stratos is back.' },
];

/** Seconds since `since`, ticking once a second while the update runs. */
function useElapsed(since, on) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return since ? Math.max(0, Math.round((now - since) / 1000)) : 0;
}
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The full-screen card shown while an update runs. It lists what is happening, in order. Renders nothing when no update runs. */
export function UpdateOverlay({ phase, step, since, changes, progress }) {
  const elapsed = useElapsed(since, phase === 'updating' || phase === 'restarting');
  if (phase === 'idle') return null;
  const ph = progress && progress.phase;
  // Which of the three stages is running: stopping, installing, or starting again.
  const active = ph === 'starting' ? 2 : phase === 'updating' && (!ph || ph === 'waiting') ? 0 : 1;
  // Stays under 100 until Stratos is really back, then the page reloads.
  const pct = progress && typeof progress.percent === 'number' ? Math.min(99, Math.max(0, Math.round(progress.percent))) : null;
  return (
    <div className="upd-overlay" role="alertdialog" aria-live="polite" aria-label="Updating Stratos">
      <div className="upd-card wide">
        {phase === 'stuck' ? (
          <>
            <h3>Stratos has not come back yet</h3>
            <p>Start it again with the Start Stratos button on the website, then reload this page. The update log is in data/system/update.log.</p>
            <button type="button" className="upd-btn" onClick={() => window.location.reload()}>Reload this page</button>
          </>
        ) : (
          <>
            <div className="upd-card-head">
              <span className="upd-ic big"><Icon name="sparkles" size={18} /></span>
              <div className="grow" style={{ textAlign: 'left' }}>
                <h3>Updating Stratos</h3>
                <p>Please keep this window open. It reloads by itself when Stratos is back.</p>
              </div>
              <span className="upd-clock" aria-label="Time spent">{clock(elapsed)}</span>
            </div>
            <div className="upd-bar-wrap">
              <div className={`upd-bar ${pct === null ? 'indeterminate' : ''}`} role="progressbar" aria-label="Update progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct === null ? undefined : pct}>
                <i style={pct === null ? undefined : { width: `${pct}%` }} />
              </div>
              <div className="upd-bar-meta"><span>{step}</span><b>{pct === null ? '' : `${pct}%`}</b></div>
            </div>
            <ol className="upd-stages">
              {STAGES.map((s, i) => {
                const state = i < active ? 'done' : i === active ? 'run' : 'wait';
                return (
                  <li key={s.id} className={state}>
                    <span className="upd-dot" aria-hidden="true">{state === 'done' ? <Icon name="check" size={12} /> : state === 'run' ? <span className="upd-spin sm" /> : null}</span>
                    <div><b>{s.label}</b><small>{s.hint}</small></div>
                  </li>
                );
              })}
            </ol>
            {changes && changes.length > 0 && (
              <div className="upd-incl">
                <div className="upd-incl-h">Coming in this update</div>
                <ul className="upd-list">{changes.slice(0, 6).map((c, i) => <li key={`${i}-${c}`}>{c}</li>)}</ul>
              </div>
            )}
            <p className="upd-foot">Please do not close this window. Anything you had running was stopped, and you will sign in again afterwards.</p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The card shown when a newer version is ready. It does not install anything itself: "Review and update" opens the
 * Updates page, where the update is explained and started. "Later" hides it until the next page load.
 */
export default function UpdateNotice() {
  const { toast } = useApp();
  const { info, phase, step, since, progress } = useUpdateFlow();
  const route = useRoute();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // The outcome of an update that finished while this page was away. Shown once.
    api.get('/api/update/progress').then((p) => {
      if (!(p.phase === 'done' || p.phase === 'failed') || localStorage.getItem(SEEN) === p.at) return;
      localStorage.setItem(SEEN, p.at);
      toast(p.message || (p.phase === 'done' ? 'Stratos was updated.' : 'The update did not finish.'), p.phase === 'done' ? 'ok' : 'bad');
    }).catch(() => {});
  }, [toast]);

  if (phase !== 'idle') return <UpdateOverlay phase={phase} step={step} since={since} changes={info && info.changes} progress={progress} />;
  if (!info || !info.supported || !info.checked || !info.available || hidden || route[0] === 'updates') return null;
  const changes = info.changes || [];
  const n = info.behind || changes.length || 1;
  return (
    <div className="upd-banner" role="status">
      <div className="upd-top">
        <span className="upd-ic"><Icon name="sparkles" size={16} /></span>
        <div className="grow">
          <b>A new version of Stratos is ready</b>
          <div className="upd-sub">{n} improvement{n === 1 ? '' : 's'}. One update brings you to the latest.</div>
        </div>
        <button type="button" className="upd-x" onClick={() => setHidden(true)} aria-label="Hide until the next visit"><Icon name="x" size={14} /></button>
      </div>
      {changes.length > 0 && (
        <ul className="upd-chips">
          {changes.slice(0, 3).map((c, i) => <li key={`${i}-${c}`} title={c}>{c}</li>)}
          {changes.length > 3 && <li className="more">+{changes.length - 3} more</li>}
        </ul>
      )}
      {!info.canUpdate && <div className="upd-warn">{info.reason}</div>}
      <div className="upd-row">
        <button type="button" className="upd-btn" onClick={() => navigate('/updates')}>Review and update<Icon name="chevRight" size={14} /></button>
        <button type="button" className="upd-later" onClick={() => setHidden(true)}>Later</button>
      </div>
    </div>
  );
}
