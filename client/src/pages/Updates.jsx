import { useEffect, useState } from 'react';
import { api, timeAgo } from '../lib.js';
import { Badge, Button, Card, Modal } from '../ui.jsx';
import { UpdateOverlay, useUpdateFlow } from '../components/UpdateNotice.jsx';
import '../components/update.css';

/** Where Stratos stands against the repository, and the button to install the latest version. */
export default function Updates() {
  const { info, refresh, phase, step, since, progress, install } = useUpdateFlow();
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [last, setLast] = useState(null);

  useEffect(() => {
    api.get('/api/update/progress').then(setLast).catch(() => setLast(null));
  }, []);

  const check = async () => {
    setChecking(true);
    await refresh(true);
    setChecking(false);
  };

  const start = () => { setConfirming(false); install(); };

  let state;
  if (!info) state = <span className="small muted">Checking for updates…</span>;
  else if (!info.supported) state = <Badge>Not a Git copy</Badge>;
  else if (!info.checked) state = <Badge tone="warn" dot>Could not reach GitHub</Badge>;
  else if (info.available) state = <Badge tone="warn" dot>Update available</Badge>;
  else state = <Badge tone="ok" dot>Up to date</Badge>;

  const ready = !!(info && info.available);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Updates</h1>
          <p>Stratos checks GitHub when you sign in. When a newer version is ready, install it here. One update brings in everything that is new.</p>
        </div>
        <Button icon="refresh" onClick={check} loading={checking}>Check again</Button>
      </div>

      <Card title="Status" subtitle={info?.supported ? 'Compared with the latest version in the Stratos repository.' : undefined}>
        <div className="upd-hero">
          <div className="grow">
            <div style={{ fontSize: 16, fontWeight: 600 }}>{state}</div>
            {info?.supported && info?.checked && (
              <div className="small muted" style={{ marginTop: 6 }}>
                Installed: <b>{info.current}</b>
                {info.available && <> · Latest: <b>{info.latest}</b></>}
              </div>
            )}
            {info && !info.supported && <div className="small muted" style={{ marginTop: 6 }}>{info.reason}</div>}
            {info?.supported && !info.checked && <div className="small muted" style={{ marginTop: 6 }}>{info.reason}</div>}
          </div>
          {ready && (
            <Button variant="primary" icon="refresh" disabled={!info.canUpdate} title={info.canUpdate ? 'Install the latest version' : info.reason} onClick={() => setConfirming(true)}>
              Update now
            </Button>
          )}
        </div>
        {ready && !info.canUpdate && <div className="upd-warn" style={{ marginTop: 12 }}>{info.reason}</div>}
        {ready && info.canUpdate && info.handEdits?.length > 0 && <div className="small muted" style={{ marginTop: 12 }}>Your hand edits to {info.handEdits.slice(0, 3).join(', ')}{info.handEdits.length > 3 ? ` and ${info.handEdits.length - 3} more` : ''} are saved as a patch in data/system/hand-changes, then undone for the update.</div>}
        {ready && info.canUpdate && <div className="small muted" style={{ marginTop: 12 }}>Stratos restarts to install it, then this page reloads by itself. It takes a few minutes.</div>}
      </Card>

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
