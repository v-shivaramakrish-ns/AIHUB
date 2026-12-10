import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, orgLabel, timeAgo, useStored } from '../lib.js';
import { Badge, Button, Icon, IconTile, Loading } from '../ui.jsx';
import { LoginModal } from './Orgs.jsx';
import SharePointFolders from '../components/SharePointFolders.jsx';

const STATUS_LABEL = { connected: 'Connected', partial: 'Needs attention', missing: 'Not connected', soon: 'Coming soon' };
const STATUS_TONE = { connected: 'ok', partial: 'warn', missing: 'bad', soon: 'manual' };

const PLATFORM = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

/** What is wrong on this computer, which features need it and how to fix it, with a copy button for each command. */
function FixPanel({ item, platform, result }) {
  const { toast } = useApp();
  const f = item.fix;
  const copy = (cmd) => { navigator.clipboard?.writeText(cmd).then(() => toast('Command copied', 'ok'), () => toast('Could not copy. Select the text and copy it.', 'warn')); };
  return (
    <div className="conn-fix">
      <div className={`conn-fix-msg ${result && !result.ok ? 'again' : ''}`}>
        <Icon name="alert" size={15} />
        <div>
          <b>{result && !result.ok ? 'Still not found' : 'What Stratos found'}</b>
          <div>{f.problem}</div>
        </div>
      </div>
      {f.needsFor?.length > 0 && <div className="conn-needs"><span>Needed for</span>{f.needsFor.map((n) => <i key={n}>{n}</i>)}</div>}
      <div className="conn-how">How to fix it on {PLATFORM[platform] || 'this computer'}</div>
      <ol className="conn-steps">{f.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {f.commands?.length > 0 && (
        <div className="conn-cmds">
          {f.commands.map((c) => (
            <div key={c} className="conn-cmd"><code>{c}</code><button type="button" onClick={() => copy(c)} title="Copy" aria-label={`Copy ${c}`}><Icon name="copy" size={13} /></button></div>
          ))}
        </div>
      )}
      {f.url && <a className="small conn-link" href={f.url} target="_blank" rel="noreferrer">{f.urlLabel || 'Open the download page'} <Icon name="external" size={12} /></a>}
    </div>
  );
}

export default function Connections() {
  const { toast, setAiOpen, health, connectedOrgs, refreshOrgs } = useApp();
  const [orgLogin, setOrgLogin] = useState('');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState('');
  const [results, setResults] = useState({});
  const [links, setLinks] = useStored('hub.integrationLogins', {});
  const [spOpen, setSpOpen] = useState(false);
  const spPanel = useRef(null);
  /** The folder form is hidden until the SharePoint card is clicked. */
  const toggleSp = () => {
    setSpOpen((o) => !o);
    setTimeout(() => spPanel.current && spPanel.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  };
  const load = async (refresh) => {
    setBusy(true);
    try { setData(await api.get(`/api/connections${refresh ? '?refresh=1' : ''}`)); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  useEffect(() => { load(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A cached answer is shown instantly; pick up the background re-check a few seconds later.
  useEffect(() => {
    if (!data?.stale) return undefined;
    const t = setTimeout(() => api.get('/api/connections').then((d) => setData(d.stale ? { ...d, stale: false } : d)).catch(() => {}), 6000);
    return () => clearTimeout(t);
  }, [data]);
  /** Looks for one tool on this computer again and says plainly whether it was found. */
  const check = async (i) => {
    setChecking(i.id);
    try {
      const d = await api.get('/api/connections?refresh=1');
      setData(d);
      const now = d.items.find((x) => x.id === i.id);
      const ok = !!now && now.status === 'connected';
      setResults((r) => ({ ...r, [i.id]: { ok, at: Date.now() } }));
      if (ok) toast(`${i.name} is connected`, 'ok');
      else toast(`${i.name} was not found on this computer. The card explains what to do.`, 'bad');
    } catch (e) { toast(e.message, 'bad'); } finally { setChecking(''); }
  };
  const connect = (i) => {
    const w = window.open(i.loginUrl, '_blank', 'noopener');
    setLinks((m) => ({ ...m, [i.id]: new Date().toISOString() }));
    if (w === null) toast('Allow pop-ups for this page to open the login', 'warn');
    else toast(`${i.name} login opened in a new tab`, 'ok');
  };
  if (!data) return <Loading text="Checking connections…" />;

  const live = data.items.filter((i) => i.status !== 'soon' && !['orgs', 'internet'].includes(i.id));
  const groups = [...new Set(live.map((i) => i.group))];
  const soon = data.items.filter((i) => i.status === 'soon');

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Setup</div>
          <h1>Connections</h1>
          <p>The tools and accounts Stratos uses. When something is missing, its card says what is wrong, which features need it and how to install it. Press Connect to look again. Your Salesforce orgs are managed on Connected orgs.</p>
        </div>
        <div className="row"><span className="small muted">{data.stale ? <><span className="spin" style={{ width: 11, height: 11, verticalAlign: -1 }} /> Updating · </> : null}Checked {timeAgo(data.at)}{data.tookMs ? ` in ${(data.tookMs / 1000).toFixed(1)} s` : ''}</span><Button icon="refresh" loading={busy} onClick={() => load(true)}>Re-check</Button></div>
      </div>

      <div className="conn-summary">
        {[['connected', 'Connected', 'Working and ready to use'], ['partial', 'Needs attention', 'Works in part, see the card'], ['missing', 'Not connected', 'Set up to use the related features']].map(([k, label, hint]) => {
          const n = live.filter((i) => i.status === k).length;
          return (
            <div key={k} className={`conn-sum st-${k} ${n ? '' : 'zero'}`}>
              <span className="n">{n}</span>
              <div><b>{label}</b><div className="small muted">{hint}</div></div>
            </div>
          );
        })}
      </div>

      {!health?.hosted && (
        <section className="conn-orgs" data-tour="conn-orgs">
          <IconTile icon="cloud" hue="teal" size={46} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="conn-title"><b>Salesforce orgs</b><Badge tone={connectedOrgs.length ? 'ok' : 'bad'} dot>{connectedOrgs.length ? `${connectedOrgs.length} connected` : 'None connected'}</Badge></div>
            <div className="d">
              {connectedOrgs.length ? connectedOrgs.slice(0, 6).map((o) => orgLabel(o)).join(' · ') : 'Log in to a Production or Sandbox org. The login opens in your browser, and the org is connected here when you finish.'}
              {connectedOrgs.length > 6 ? ` · and ${connectedOrgs.length - 6} more` : ''}
            </div>
            <div className="row wrap mt" style={{ gap: 8 }}>
              <Button size="sm" variant="primary" icon="link" onClick={() => setOrgLogin('prod')}>Log in to Production</Button>
              <Button size="sm" icon="link" onClick={() => setOrgLogin('sandbox')}>Log in to a Sandbox</Button>
              <Button size="sm" variant="ghost" icon="link" onClick={() => setOrgLogin('custom')}>My Domain URL</Button>
              <a className="btn sm ghost" href="#/orgs">Manage orgs <Icon name="arrowRight" size={13} /></a>
              <Button size="sm" variant="ghost" icon="refresh" onClick={() => refreshOrgs(true)}>I finished logging in</Button>
            </div>
          </div>
        </section>
      )}
      {orgLogin && <LoginModal defaultEnv={orgLogin} onClose={() => { setOrgLogin(''); refreshOrgs(true); }} />}

      <div className="conn-groups">
      {groups.map((g) => (
        <div key={g} className="conn-group">
          <div className="nav-label" style={{ padding: '6px 2px 10px' }}>{g}</div>
          <div className="conn-stack">
            {live.filter((i) => i.group === g).map((i) => {
              const inner = (
                <>
                  <IconTile icon={i.icon} hue={i.hue} size={44} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="conn-title"><b>{i.name}</b><Badge tone={STATUS_TONE[i.status]} dot>{STATUS_LABEL[i.status]}</Badge></div>
                    <div className="v" style={{ marginTop: 4, color: i.status === 'connected' ? 'var(--text)' : i.status === 'partial' ? 'var(--warn)' : 'var(--bad)' }}>{i.value}</div>
                    <div className="d">{i.detail}</div>
                    {i.id === 'ai' && i.status === 'partial' && <button className="btn sm mt" onClick={(e) => { e.preventDefault(); setAiOpen(true); }}><Icon name="sparkles" size={13} />Open assistant</button>}
                    {i.fix && <FixPanel item={i} platform={data.platform} result={results[i.id]} />}
                    {i.setup && (
                      <div className="row wrap mt" style={{ gap: 8 }}>
                        <Button size="sm" variant={i.fix ? 'primary' : ''} icon={i.fix ? 'plug' : 'refresh'} loading={checking === i.id} onClick={() => check(i)}>{i.fix ? 'Connect' : 'Check again'}</Button>
                        {i.fix && <span className="small muted">Looks for it again after you install it.</span>}
                        {!i.fix && i.link && <a className="btn sm" href={`#${i.link}`}>Open <Icon name="arrowRight" size={13} /></a>}
                      </div>
                    )}
                  </div>
                </>
              );
              if (i.id === 'sharepoint') {
                return (
                  <div key={i.id} role="button" tabIndex={0} aria-expanded={spOpen} className={`conn-card clickable st-${i.status}`} onClick={toggleSp} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSp(); } }}>
                    {inner}
                    <Icon name={spOpen ? 'chevDown' : 'chevRight'} size={16} style={{ alignSelf: 'center', color: 'var(--faint)' }} />
                  </div>
                );
              }
              return i.link && !i.fix && !i.setup ? <a key={i.id} href={`#${i.link}`} className={`conn-card st-${i.status}`}>{inner}</a> : <div key={i.id} className={`conn-card st-${i.status} ${i.fix ? 'has-fix' : ''}`}>{inner}</div>;
            })}
          </div>
        </div>
      ))}
      </div>

      {spOpen && <div ref={spPanel}><SharePointFolders onChanged={() => load(false)} onClose={() => setSpOpen(false)} /></div>}

      <div className="conn-int-head">
        <div className="nav-label">Integrations</div>
        <span className="small muted"><Icon name="lock" size={12} style={{ verticalAlign: -1 }} /> Logins open in a new browser tab and stay in this browser. Nothing is saved in the Stratos folder, so copying it to another machine carries no credentials.</span>
      </div>
      <div className="grid g3">
        {soon.map((i) => {
          const at = links[i.id];
          return (
            <div key={i.id} className={`conn-card hue-${i.hue}`}>
              <IconTile icon={i.id === 'github' ? 'github' : i.icon} hue={i.hue} size={44} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}><b>{i.name}</b><span className="faint small">{i.category}</span></div>
                <div className="d">{i.detail}</div>
                <div className="row wrap mt" style={{ gap: 8 }}>
                  {i.loginUrl && <Button size="sm" variant={at ? '' : 'primary'} icon="external" onClick={() => connect(i)}>{at ? 'Open login again' : 'Connect'}</Button>}
                  <span className={`pill ${at ? 'hue-green' : ''}`} style={{ height: 24 }}>{at ? `Login opened ${timeAgo(at)}` : 'Integration features coming soon'}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
