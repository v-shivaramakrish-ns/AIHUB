import { useEffect, useState } from 'react';
import { api, timeAgo } from '../lib.js';
import { Badge, Button, Card, Icon } from '../ui.jsx';
import { UpdateOverlay, useUpdateFlow } from '../components/UpdateNotice.jsx';

/** Where Stratos stands against the repository, and the button to install the latest version. */
export default function Updates() {
  const { info, refresh, phase, step, install } = useUpdateFlow();
  const [checking, setChecking] = useState(false);
  const [last, setLast] = useState(null);

  useEffect(() => {
    api.get('/api/update/progress').then(setLast).catch(() => setLast(null));
  }, []);

  const check = async () => {
    setChecking(true);
    await refresh(true);
    setChecking(false);
  };

  let state;
  if (!info) state = <span className="small muted">Checking for updates…</span>;
  else if (!info.supported) state = <Badge>Not a Git copy</Badge>;
  else if (!info.checked) state = <Badge tone="warn" dot>Could not reach GitHub</Badge>;
  else if (info.available) state = <Badge tone="warn" dot>Update available</Badge>;
  else state = <Badge tone="ok" dot>Up to date</Badge>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Updates</h1>
          <p>Stratos checks GitHub when you sign in and shows a banner when a newer version is ready. You can also check and install from here.</p>
        </div>
        <Button icon="refresh" onClick={check} loading={checking}>Check again</Button>
      </div>

      <Card title="Status" subtitle={info?.supported ? 'Compared with the latest version in the Stratos repository.' : undefined}>
        <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <div className="grow">
            <div style={{ fontSize: 16, fontWeight: 600 }}>{state}</div>
            {info?.supported && info?.checked && (
              <div className="small muted" style={{ marginTop: 6 }}>
                Installed: <b>{info.current}</b>
                {info.available && <> · Latest: <b>{info.latest}</b> · one update brings everything to the latest version</>}
              </div>
            )}
            {info && !info.supported && <div className="small muted" style={{ marginTop: 6 }}>{info.reason}</div>}
            {info?.supported && !info.checked && <div className="small muted" style={{ marginTop: 6 }}>{info.reason}</div>}
          </div>
          {info?.canUpdate && info.available && <Button variant="primary" icon="refresh" onClick={install}>Update now</Button>}
        </div>
        {info?.available && !info.canUpdate && (
          <div className="upd-warn" style={{ marginTop: 12 }}>{info.reason}</div>
        )}
      </Card>

      {info?.available && info.changes?.length > 0 && (
        <Card className="mt" title="What's included" subtitle={`${info.changes.length} change${info.changes.length === 1 ? '' : 's'} in this update, newest first. Installing it brings all of them in one go.`}>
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

      <UpdateOverlay phase={phase} step={step} />
    </>
  );
}
