import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, downloadUrl, navigate, orgLabel } from '../lib.js';
import { Badge, Button, Card, Empty, Icon, Loading, Modal } from '../ui.jsx';
import Pal from '../components/Pal.jsx';

const ENVS = [
  { id: 'prod', label: 'Production / Developer Edition', url: 'https://login.salesforce.com' },
  { id: 'sandbox', label: 'Sandbox', url: 'https://test.salesforce.com' },
  { id: 'custom', label: 'My Domain URL', url: '' },
];
const isLive = (o) => /^connected$/i.test(o.status);
const envBadge = (o) => (o.isSandbox ? <Badge tone="gold">Sandbox</Badge> : o.isScratch ? <Badge tone="info">Scratch</Badge> : <Badge>Production</Badge>);

export function LoginModal({ onClose, preset, defaultEnv }) {
  const { toast, refreshOrgs } = useApp();
  const [env, setEnv] = useState(preset ? (preset.isSandbox ? 'sandbox' : 'prod') : defaultEnv || 'sandbox');
  const [customUrl, setCustomUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(null); // { id, url } while the person finishes the login in their browser
  const [problem, setProblem] = useState(''); // why the browser login could not start, or how it ended
  const [script, setScript] = useState(false); // offer the script when the browser login cannot run here
  const live = useRef(false);
  const url = env === 'custom' ? customUrl.trim() : ENVS.find((e) => e.id === env).url;

  // While the login page is open, ask the server every two seconds whether it has finished.
  useEffect(() => {
    if (!wait) return undefined;
    live.current = true;
    let off = false;
    const tick = async () => {
      try {
        const r = await api.get(`/api/orgs/login/${wait.id}`);
        if (off) return;
        if (r.status === 'done') {
          live.current = false;
          await refreshOrgs(true);
          toast(`Connected ${r.username || 'the org'}`, 'ok');
          onClose();
          return;
        }
        if (r.status === 'failed' || r.status === 'cancelled' || r.status === 'unknown') {
          live.current = false;
          setWait(null);
          setProblem(r.error || 'The login did not finish. Start it again.');
          return;
        }
      } catch { /* try again on the next tick */ }
      if (!off) setTimeout(tick, 2000);
    };
    const t = setTimeout(tick, 2000);
    return () => { off = true; clearTimeout(t); };
  }, [wait]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancel = async () => {
    if (live.current) { live.current = false; try { await api.del('/api/orgs/login'); } catch { /* it had already ended */ } }
    onClose();
  };

  const connect = async () => {
    setBusy(true); setProblem(''); setScript(false);
    // The tab is opened now, inside the click, so the browser allows it. It is pointed at Salesforce once the link is ready.
    const tab = window.open('', '_blank');
    try {
      const r = await api.post('/api/orgs/login', { instanceUrl: url });
      if (!r.started) {
        if (tab) tab.close();
        setProblem(r.error || 'The login could not be started from here.');
        setScript(true);
        return;
      }
      if (tab) { try { tab.opener = null; } catch { /* not allowed */ } tab.location.href = r.url; }
      setWait({ id: r.id, url: r.url, blocked: !tab });
    } catch (e) {
      if (tab) tab.close();
      toast(e.message, 'bad');
    } finally { setBusy(false); }
  };

  const getScript = async () => {
    try {
      await downloadUrl(`/api/orgs/login-script?url=${encodeURIComponent(url)}`);
      toast('Script downloaded. Open it from your Downloads folder.', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
  };

  const title = preset ? `Log in again: ${orgLabel(preset)}` : 'Connect a Salesforce org';
  if (wait) {
    return (
      <Modal title={title} onClose={cancel} footer={<Button onClick={cancel}>Cancel</Button>}>
        <div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 12, padding: '8px 0' }}>
          <span className="spin" style={{ width: 28, height: 28 }} />
          <b>Finish the login in your browser</b>
          <p className="small muted" style={{ margin: 0 }}>A Salesforce page opened in a new tab. Log in and click <b>Allow</b>. Stratos connects the org as soon as you do, so you can stay on this page.</p>
          <a className="small" href={wait.url} target="_blank" rel="noreferrer">{wait.blocked ? 'Your browser blocked the new tab. Open the Salesforce login page' : 'The page did not open? Open the Salesforce login page'}</a>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={title} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="link" loading={busy} disabled={env === 'custom' && !customUrl.trim()} onClick={connect}>Log in with Salesforce</Button></>}>
      <div className="col">
        <div className="field"><label>Environment</label>
          <select className="select" value={env} onChange={(e) => setEnv(e.target.value)}>{ENVS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select>
        </div>
        {env === 'custom' && <div className="field"><label>My Domain URL</label><input className="input" placeholder="https://yourcompany.my.salesforce.com" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} /></div>}
        <p className="small muted">Pick the environment, then log in with Salesforce. The login opens in your browser, and Stratos connects the org when you allow access. You do not need to name it.</p>
        {problem && <p className="small" style={{ color: 'var(--bad)', margin: 0 }}>{problem}</p>}
        {script && (
          <div className="card" style={{ padding: 14 }}>
            <b className="small">Use the script instead</b>
            <ol className="small muted" style={{ margin: '6px 0 10px', paddingLeft: 18 }}>
              <li>Download the file and open it from your Downloads folder. If Windows says it protected your PC, choose <b>More info</b>, then <b>Run anyway</b>.</li>
              <li>Your browser opens the Salesforce login. Log in and click <b>Allow</b>.</li>
              <li>Come back to Stratos. The org is connected for you. If it is not there yet, press Refresh.</li>
            </ol>
            <Button icon="download" onClick={getScript}>Download the login script</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function Orgs() {
  const { orgs, setOrgs, connectedOrgs, orgsLoading, orgsError, refreshOrgs, org, setOrg, toast, health } = useApp();
  // On a hosted server the Salesforce logins belong to the server, so browser login and CLI logout are not offered.
  const hosted = !!health?.hosted;
  const guest = !!health?.guest;
  const [tests, setTests] = useState({});
  const [login, setLogin] = useState(null);
  const [disconnecting, setDisconnecting] = useState(null);
  const [alsoLogout, setAlsoLogout] = useState(false);
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState('');
  const available = orgs.filter((o) => !o.connected && (!q || `${o.alias} ${o.username}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => isLive(b) - isLive(a) || orgLabel(a).localeCompare(orgLabel(b)));

  const test = async (u) => {
    setTests((t) => ({ ...t, [u]: { busy: true } }));
    try {
      const r = await api.get(`/api/orgs/${encodeURIComponent(u)}/ping`);
      const daily = r.apiRequests ? ` · ${r.apiRequests.used.toLocaleString()} of ${r.apiRequests.max.toLocaleString()} API requests used today` : '';
      setTests((t) => ({ ...t, [u]: { ok: true, text: `Connection valid: ${r.name} · ${r.edition}${r.isSandbox ? ' (sandbox)' : ''} · API ${r.apiVersion}${daily}` } }));
    } catch (e) { setTests((t) => ({ ...t, [u]: { ok: false, text: e.message } })); }
  };
  const connect = async (o) => {
    setBusy(o.username);
    try { setOrgs(await api.post('/api/orgs/connect', { username: o.username })); toast(`${orgLabel(o)} connected`, 'ok'); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(null); }
  };
  const disconnect = async () => {
    const o = disconnecting;
    setBusy(o.username);
    try {
      const logout = alsoLogout && !hosted;
      setOrgs(await api.post('/api/orgs/disconnect', { username: o.username, logout }));
      if (org === o.username) setOrg('');
      toast(`${orgLabel(o)} disconnected${logout ? ' and logged out of the CLI' : ''}`, 'ok');
      setDisconnecting(null);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(null); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Setup</div>
          <h1>Connected orgs</h1>
          <p>{hosted ? 'Only connected orgs appear in pickers across Stratos. Orgs are logged in on the server by the administrator, and you choose which of them to use here.' : 'Only connected orgs appear in the org pickers across Stratos. Disconnecting removes an org from Stratos; its Salesforce CLI login stays unless you choose otherwise.'}</p>
        </div>
        <div className="row">
          <Button icon="refresh" loading={orgsLoading} onClick={() => refreshOrgs(true)}>Refresh</Button>
          {!hosted && <Button variant="primary" icon="plus" onClick={() => (guest ? navigate('/connections') : setLogin({}))}>{guest ? 'Log in to an org' : 'Connect org'}</Button>}
        </div>
        <Pal name="astro" size={124} className="head-pal" />
      </div>

      <Card className="list-card" title={`Connected (${connectedOrgs.length})`} subtitle="Available for readiness checks and comparisons.">
        {orgsLoading && !orgs.length ? <Loading text="Reading Salesforce CLI…" /> : orgsError ? <Empty icon="alert" title="Could not read the Salesforce CLI" text={orgsError} />
          : !connectedOrgs.length ? <Empty pal="appy" icon="db" title="No connected orgs" text={hosted ? 'Connect one from the list below.' : 'Connect one below or log in to a new org.'} /> : connectedOrgs.map((o) => (
            <div key={o.username} className="org-row">
              <div className={`org-ic ${isLive(o) ? 'on' : ''}`}><Icon name="db" size={17} /></div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}><b style={{ fontWeight: 600 }}>{orgLabel(o)}</b>{envBadge(o)}{o.username === org && <Badge tone="accent">Default</Badge>}</div>
                <div className="small muted ellipsis">{o.username} · {o.instanceUrl}</div>
                {tests[o.username]?.text && <div className="small ellipsis" style={{ color: tests[o.username].ok ? 'var(--ok)' : 'var(--bad)' }}>{tests[o.username].text}</div>}
              </div>
              {isLive(o) ? <Badge tone="ok" dot>Connected</Badge> : <span title={o.status}><Badge tone="warn" dot>Session expired</Badge></span>}
              {!isLive(o) && !hosted && <Button size="sm" icon="link" onClick={() => setLogin(o)}>Log in again</Button>}
              <Button size="sm" variant="ghost" icon="checkCircle" loading={tests[o.username]?.busy} onClick={() => test(o.username)} title="Signs in with the CLI session and reads basic org details">Validate connection</Button>
              {o.username !== org && <Button size="sm" variant="ghost" onClick={() => setOrg(o.username)}>Make default</Button>}
              <Button size="sm" variant="danger" icon="unplug" onClick={() => { setAlsoLogout(false); setDisconnecting(o); }}>Disconnect</Button>
            </div>
          ))}
      </Card>

      {guest && <p className="small muted mt">You signed in with email, so only the orgs you log in to yourself appear here. Log in to a Production or Sandbox org on the <a href="#/connections">Connections</a> page.</p>}
      {!guest && <Card className="list-card mt" title={`Available from Salesforce CLI (${orgs.length - connectedOrgs.length})`} subtitle={hosted ? 'Orgs the administrator has logged in on the Stratos server.' : 'Orgs you have logged into with the CLI on this computer.'}
        actions={<div className="search" style={{ width: 240 }}><Icon name="search" size={15} /><input className="input" placeholder="Search orgs" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {!available.length ? <p className="muted" style={{ padding: 18 }}>No other orgs.</p> : available.map((o) => (
            <div key={o.username} className="org-row">
              <div className="org-ic"><Icon name="db" size={17} /></div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}><b style={{ fontWeight: 550 }}>{orgLabel(o)}</b>{envBadge(o)}</div>
                <div className="small muted ellipsis">{o.username}</div>
              </div>
              {!isLive(o) && <span className="small faint" title={o.status}>Session expired</span>}
              <Button size="sm" icon="plug" loading={busy === o.username} onClick={() => connect(o)}>Connect</Button>
            </div>
          ))}
        </div>
      </Card>}

      {login && <LoginModal preset={login.username ? login : null} onClose={() => setLogin(null)} />}
      {disconnecting && (
        <Modal title={`Disconnect ${orgLabel(disconnecting)}?`} onClose={() => setDisconnecting(null)}
          footer={<><Button onClick={() => setDisconnecting(null)}>Cancel</Button><Button variant="primary" icon="unplug" loading={busy === disconnecting.username} onClick={disconnect}>Disconnect</Button></>}>
          <p>The org is removed from the org pickers in Stratos. Past reports are kept.</p>
          {!hosted && (
            <label className="row mt" style={{ cursor: 'pointer', alignItems: 'flex-start' }}>
              <input type="checkbox" className="check" style={{ marginTop: 2 }} checked={alsoLogout} onChange={(e) => setAlsoLogout(e.target.checked)} />
              <span><b style={{ fontWeight: 550 }}>Also log out of the Salesforce CLI</b><br /><span className="small muted">Runs sf org logout. Other tools on this computer lose access until you log in again.</span></span>
            </label>
          )}
        </Modal>
      )}
    </>
  );
}
