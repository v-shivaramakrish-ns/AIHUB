import { useEffect, useState } from 'react';
import { api, timeAgo } from '../lib.js';
import { Button, Card, Modal } from '../ui.jsx';
import Pal from '../components/Pal.jsx';
import { UpdateOverlay, useUpdateFlow } from '../components/UpdateNotice.jsx';
import '../components/update.css';

/** Where Stratos stands against the repository, and the button to install the latest version. */
export default function Updates() {
  const { info, refresh, phase, step, since, progress, install } = useUpdateFlow();
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [last, setLast] = useState(null);
  const [mountedAt] = useState(() => new Date().toISOString());
  const [checkedNow, setCheckedNow] = useState(null);

  useEffect(() => {
    api.get('/api/update/progress').then(setLast).catch(() => setLast(null));
  }, []);

  const check = async () => {
    setChecking(true);
    await refresh(true);
    setCheckedNow(new Date().toISOString());
    setChecking(false);
  };

  const start = () => { setConfirming(false); install(); };

  const ready = !!(info && info.available);
  // One plain message for the state Stratos is in: a picture, an emoji, a headline and what to do next.
  const n = info && (info.behind || (info.changes || []).length);
  let hero;
  if (!info) hero = { tone: 'wait', emoji: '🔎', pal: 'einstein', title: 'Checking for updates…', text: 'Asking GitHub for the latest version.' };
  else if (!info.supported) hero = { tone: 'info', emoji: 'ℹ️', pal: 'appy', title: 'Updates are not available for this copy', text: info.reason };
  else if (!info.checked) hero = { tone: 'warn', emoji: '📡', pal: 'appy', title: 'Could not reach GitHub', text: info.reason || 'Check the internet connection, then try again.' };
  else if (info.available) hero = { tone: 'new', emoji: '✨', pal: 'codey', title: 'A new version is ready', text: `${n} improvement${n === 1 ? '' : 's'} waiting for you. Install it with one click.` };
  else hero = { tone: 'ok', emoji: '🎉', pal: 'astro', title: "You're on the latest version", text: 'Stratos is up to date. There is nothing to install right now.' };
  const checkedAt = info ? (checkedNow || mountedAt) : null;
  // While GitHub is being asked, a spinner shows in place of the emoji so it is clear the check is running.
  const busy = !info || checking;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Updates</h1>
          <p>Stratos checks GitHub when you sign in. When a newer version is ready, install it here. One update brings in everything that is new.</p>
        </div>
        {ready && <Button icon="refresh" onClick={check} loading={checking}>Check again</Button>}
      </div>

      <section className={`upd-status ${hero.tone}`} aria-live="polite">
        <div className="upd-status-main">
          <div className="upd-emoji" aria-hidden="true">{busy ? <span className="upd-spin" /> : hero.emoji}</div>
          <h2>{hero.title}</h2>
          <p>{hero.text}</p>
          {info?.supported && info?.checked && (
            <div className="upd-facts">
              <span><small>Installed version</small><b>{info.version ? `v${info.version}` : 'Stratos'} <i className="mono">{info.current}</i></b></span>
              {info.available && <span><small>Latest version</small><b><i className="mono">{info.latest}</i></b></span>}
              <span><small>Last checked</small><b>{timeAgo(checkedAt)}</b></span>
              <span><small>Status</small><b>{info.available ? 'Update ready' : 'Up to date'}</b></span>
            </div>
          )}
          <div className="upd-status-actions">
            {ready && (
              <Button variant="primary" size="lg" icon="rocket" disabled={!info.canUpdate} title={info.canUpdate ? 'Install the latest version' : info.reason} onClick={() => setConfirming(true)}>
                Update now
              </Button>
            )}
            {info && !ready && <Button icon="refresh" onClick={check} loading={checking}>Check again</Button>}
          </div>
          {ready && !info.canUpdate && <div className="upd-warn" style={{ marginTop: 12 }}>{info.reason}</div>}
          {ready && info.canUpdate && info.handEdits?.length > 0 && <div className="small muted" style={{ marginTop: 12 }}>Your hand edits to {info.handEdits.slice(0, 3).join(', ')}{info.handEdits.length > 3 ? ` and ${info.handEdits.length - 3} more` : ''} are saved as a patch in data/system/hand-changes, then undone for the update.</div>}
          {ready && info.canUpdate && <div className="small muted" style={{ marginTop: 12 }}>Stratos restarts to install it, then this page reloads by itself. It takes a few minutes.</div>}
        </div>
        <Pal name={hero.pal} size={190} className="upd-pal" fallback={<span className="upd-pal-fb" aria-hidden="true">{hero.emoji}</span>} />
      </section>

      {ready && info.changes?.length > 0 && (
        <Card className="mt" title="What's included" subtitle={`${info.behind || info.changes.length} change${(info.behind || info.changes.length) === 1 ? '' : 's'} in this update, newest first. Installing it brings all of them in one go.`}>
          <ul className="upd-list" style={{ marginTop: 0 }}>{info.changes.map((c, i) => <li key={`${i}-${c}`}>{c}</li>)}</ul>
        </Card>
      )}

      <Card className="mt" title="Last update" subtitle="The most recent update on this computer.">
        {!last || last.phase === 'idle' ? (
          <span className="small muted">No update has run on this copy yet.</span>
        ) : (
          <div className="small">
            <div style={{ fontWeight: 550 }}>
              {last.phase === 'done' ? 'Finished' : last.phase === 'failed' ? 'Did not finish' : 'In progress'}
              {last.at && <span className="muted"> · {timeAgo(last.at)}</span>}
            </div>
            {last.message && <div className="muted" style={{ marginTop: 4 }}>{last.message}</div>}
          </div>
        )}
      </Card>

      {confirming && (
        <Modal
          title="Update Stratos now?"
          onClose={() => setConfirming(false)}
          footer={(
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>Not yet</Button>
              <Button variant="primary" icon="refresh" onClick={start}>Update and restart</Button>
            </>
          )}
        >
          <div className="upd-confirm">
            <div>Stratos has to restart to install this update. Please finish what you are doing first.</div>
            <ul>
              <li>Anything running right now, such as a scan, a comparison or an AI answer, is stopped.</li>
              <li>Everyone using this Stratos signs in again afterwards.</li>
              <li>It takes a few minutes. This page reloads by itself when Stratos is back, so you do not need to refresh it.</li>
              <li>Your reports and history are kept.</li>
            </ul>
          </div>
        </Modal>
      )}

      <UpdateOverlay phase={phase} step={step} since={since} changes={info && info.changes} progress={progress} />
    </>
  );
}
