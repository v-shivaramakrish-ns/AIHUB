import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, api } from '../lib.js';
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

  const install = useCallback(async () => {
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
          try { const p = await api.get('/api/update/progress'); if (p.message && alive.current) setStep(p.message); } catch { /* stopping */ }
          continue;
        }
        window.location.reload(); // Stratos is back on the new version
        return;
      }
      if (!down) {
        down = true;
        setPhase('restarting');
        setStep('Installing the update. This can take a few minutes. This page reloads when Stratos is back.');
      }
    }
    setPhase('stuck');
  }, [toast]);

  return { info, refresh, phase, step, install };
}

/** The full-screen card shown while an update runs. Renders nothing when no update is running. */
export function UpdateOverlay({ phase, step }) {
  if (phase === 'idle') return null;
  return (
    <div className="upd-overlay" role="alertdialog" aria-live="polite" aria-label="Updating Stratos">
      <div className="upd-card">
        {phase === 'stuck' ? (
          <>
            <h3>Stratos has not come back yet</h3>
            <p>Start it again with the Start Stratos button, then reload this page. The update log is in data/system/update.log.</p>
            <button type="button" className="upd-btn" onClick={() => window.location.reload()}>Reload this page</button>
          </>
        ) : (
          <>
            <span className="upd-spin" aria-hidden="true" />
            <h3>Updating Stratos</h3>
            <p>{step}</p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The banner shown at the top of the app when a newer version is ready. "Later" hides it until the next page load.
 * The Updates page in the profile menu stays available at any time.
 */
export default function UpdateNotice() {
  const { toast } = useApp();
  const { info, phase, step, install } = useUpdateFlow();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // The outcome of an update that finished while this page was away. Shown once.
    api.get('/api/update/progress').then((p) => {
      if (!(p.phase === 'done' || p.phase === 'failed') || localStorage.getItem(SEEN) === p.at) return;
      localStorage.setItem(SEEN, p.at);
      toast(p.message || (p.phase === 'done' ? 'Stratos was updated.' : 'The update did not finish.'), p.phase === 'done' ? 'ok' : 'bad');
    }).catch(() => {});
  }, [toast]);

  if (phase !== 'idle') return <UpdateOverlay phase={phase} step={step} />;
  if (!info || !info.supported || !info.checked || !info.available || hidden) return null;
  const changes = info.changes || [];
  return (
    <div className="upd-banner" role="status">
      <span className="upd-ic"><Icon name="refresh" size={16} /></span>
      <div className="grow">
        <b>Update available</b>
        {/* One update: installing it brings Stratos to the latest version, with every included change. */}
        <div className="upd-sub">Stratos {info.latest} is ready. Installing it updates everything at once.</div>
        {changes.length > 0 && (
          <details className="upd-included">
            <summary>What's included ({changes.length})</summary>
            <ul className="upd-list">{changes.map((c, i) => <li key={`${i}-${c}`}>{c}</li>)}</ul>
          </details>
        )}
        {!info.canUpdate && <div className="upd-warn">{info.reason}</div>}
      </div>
      <div className="upd-actions">
        {info.canUpdate && <button type="button" className="upd-btn" onClick={install}>Update now</button>}
        <button type="button" className="upd-later" onClick={() => setHidden(true)}>Later</button>
      </div>
    </div>
  );
}
