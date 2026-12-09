import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, timeAgo, useStored } from '../lib.js';
import { Button, Card, Empty, Icon, IconTile, Loading } from '../ui.jsx';

const fmtDay = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const daysUntil = (d) => Math.round((new Date(d) - new Date()) / 864e5);

const SEASON_ICON = { Spring: 'sparkles', Summer: 'zap', Winter: 'cloud' };
const STAGE = {
  past: { label: 'Previous', icon: 'checkCircle' },
  live: { label: 'Live now', icon: null },
  preview: { label: 'Sandbox preview', icon: 'rocket' },
  upcoming: { label: 'Upcoming', icon: 'calendar' },
};

function Timeline({ items }) {
  return (
    <div className="timeline">
      {items.map((r) => {
        const days = daysUntil(r.typicalGa);
        const st = STAGE[r.stage];
        return (
          <div key={r.api} className={`tl-item ${r.stage}`}>
            <span className="node"><Icon name={st.icon || SEASON_ICON[r.season] || 'cloud'} size={r.stage === 'live' ? 19 : 16} stroke={2.2} /></span>
            <div className="stage">{r.stage === 'live' && <span className="live-dot" />}{st.label}</div>
            <div className="row" style={{ gap: 8, marginTop: 6 }}>
              <span className="nm">{r.name}</span>
              {r.stage === 'live' && <span className="pill hue-blue" style={{ height: 22, fontSize: 11 }}>CURRENT</span>}
            </div>
            <div className="small muted">API {r.version}</div>
            <div className="small" style={{ marginTop: 10 }}>
              <Icon name="calendar" size={13} style={{ verticalAlign: -2 }} /> {r.stage === 'live' ? 'Live since' : days > 0 ? 'Typically' : 'Released'} {r.gaLabel}
              {r.stage !== 'live' && days > 0 && <span className="faint"> · in ~{days} days</span>}
            </div>
            {r.stage !== 'live' && days > 0 && <div className="small faint">Sandbox preview ~{fmtDay(r.typicalPreview)}</div>}
            {r.orgs?.length > 0 && <div className="small mt" style={{ fontWeight: 600 }}><Icon name="cloud" size={13} style={{ verticalAlign: -2 }} /> {r.orgs.join(', ')}</div>}
            {/* Notes exist only once a release is live or past. Sandbox preview and upcoming releases have none yet. */}
            {(r.stage === 'past' || r.stage === 'live') && (
              <a className="small" href={r.notesUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginTop: 10, fontWeight: 600 }}>Release notes <Icon name="external" size={12} /></a>
            )}
          </div>
        );
      })}
    </div>
  );
}

const VERSION_TEXT = { current: 'on the current release', preview: 'ahead on the preview release', behind: 'still on the previous release', unknown: '' };

function OrgTrust({ data }) {
  const [pick, setPick] = useStored('hub.pulseOrg', '');
  const orgs = data.orgs || [];
  const o = orgs.find((x) => x.username === pick);
  const same = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();
  const instances = o ? data.instances.filter((i) => same(i.key, o.instance)) : data.instances;
  const maint = instances.flatMap((i) => (i.maintenances || []).map((m) => ({ ...m, instance: i.key }))).sort((a, b) => a.start.localeCompare(b.start)).slice(0, o ? 6 : 8);

  return (
    <Card title="Your orgs on Trust" subtitle="Instance status and planned maintenance" actions={orgs.length > 0 && (
      <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} style={{ height: 32, maxWidth: 220 }} aria-label="Org">
        <option value="">All orgs</option>
        {orgs.map((x) => <option key={x.username} value={x.username}>{x.alias || x.username}</option>)}
      </select>
    )}>
      {!data.instances.length ? <Empty pal="appy" icon="cloud" title="No connected orgs" text="Connect an org to see its instance, release version and maintenance windows." /> : (
        <>
          {o && (
            <div className="row" style={{ gap: 10, marginBottom: 10 }}>
              <span className={`risk ${o.risk || 'unknown'}`}>{o.headline || 'Unknown'}</span>
              <span className="small muted grow">{o.error ? 'Could not reach this org.' : `${o.release || o.label} (API ${o.api}), ${VERSION_TEXT[o.versionState] || ''}${o.isSandbox ? ' · sandbox' : ''}${o.edition ? ` · ${o.edition}` : ''}`}</span>
            </div>
          )}
          {o && o.notes?.length > 1 && <ul className="small muted" style={{ margin: '0 0 10px', paddingLeft: 18 }}>{o.notes.slice(1).map((n) => <li key={n}>{n}</li>)}</ul>}
          <div className="col" style={{ gap: 8 }}>
            {instances.map((i) => {
              const names = orgs.filter((x) => same(x.instance, i.key)).map((x) => x.alias || x.username);
              return (
                <a key={i.key} href={i.url} target="_blank" rel="noreferrer" className="event-card">
                  <IconTile icon="globe" hue={i.ok && i.status === 'OK' ? 'green' : i.ok ? 'amber' : 'slate'} size={36} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}><b>{i.key}</b><span className={`conn-dot ${i.ok && i.status === 'OK' ? 'connected' : i.ok ? 'partial' : 'soon'}`} /><span className="small muted">{i.ok ? (i.status === 'OK' ? 'Available' : i.status) : 'Status unavailable'}</span></div>
                    <div className="small muted ellipsis">{names.join(', ')}{i.releaseVersion ? ` · ${i.releaseVersion}` : ''}{i.location ? ` · ${i.location}` : ''}</div>
                  </div>
                  {i.incidents > 0 && <span className="pill hue-rose">{i.incidents} incident(s)</span>}
                </a>
              );
            })}
            {o && !instances.length && <p className="small muted">Trust status for {o.alias || o.username} is unavailable right now.</p>}
          </div>
          <div className="nav-label" style={{ padding: '16px 0 6px' }}>Upcoming maintenance</div>
          {!maint.length ? <p className="small muted">No planned maintenance published for {o ? 'this org' : 'your instances'}.</p> : maint.map((m) => (
            <div key={`${m.instance}-${m.id}`} className="maint">
              <div className="when"><span>{new Date(m.start).toLocaleString(undefined, { month: 'short' })}</span><b>{new Date(m.start).getDate()}</b></div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }} className="ellipsis">{m.name}</div>
                <div className="small muted">{m.instance} · {new Date(m.start).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })} – {new Date(m.end).toLocaleString(undefined, { hour: '2-digit', minute: '2-digit' })}{m.availability ? ` · ${m.availability}` : ''}</div>
              </div>
              {m.type && <span className="pill">{m.type}</span>}
            </div>
          ))}
        </>
      )}
    </Card>
  );
}

export default function Pulse() {
  const { toast, setAiContext } = useApp();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feed, setFeed] = useState('all');

  const load = async (refresh) => {
    setBusy(true);
    try { setData(await api.get(`/api/insights${refresh ? '?refresh=1' : ''}`)); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  useEffect(() => { load(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data) return undefined;
    setAiContext(`Salesforce current release ${data.current.name} (API ${data.current.version}); next ${data.upcoming.map((u) => `${u.name} ~${u.gaLabel}`).join(', ')}. Latest posts: ${data.feeds.flatMap((f) => f.items.slice(0, 3).map((i) => i.title)).slice(0, 10).join('; ')}`);
    return () => setAiContext(null);
  }, [data, setAiContext]);

  if (!data) return <Loading text="Gathering Salesforce news, releases and maintenance windows…" />;
  const offline = data.feeds.length && data.feeds.every((f) => !f.ok);
  const items = data.feeds.filter((f) => feed === 'all' || f.id === feed).flatMap((f) => f.items.map((i) => ({ ...i, source: f.name, hue: f.hue, icon: f.icon })))
    .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, feed === 'all' ? 18 : 10);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Insights</div>
          <h1>Salesforce Pulse</h1>
          <p>Releases, the health and risk of each of your orgs, maintenance windows, the latest from Salesforce blogs and upcoming learning. Refreshes on its own every few hours, at least daily.</p>
        </div>
        <div className="row">
          <span className="small muted">{data.stale ? <><span className="spin" style={{ width: 11, height: 11, verticalAlign: -1 }} /> Updating · </> : null}Updated {timeAgo(data.at)}</span>
          <Button icon="refresh" loading={busy} onClick={() => load(true)}>Refresh</Button>
        </div>
      </div>

      {offline ? (
        <Card style={{ marginBottom: 'var(--gap)', borderColor: 'color-mix(in srgb, var(--warn) 40%, var(--border))' }}>
          <div className="row"><IconTile icon="globe" hue="amber" /><div><b>Live feeds are unreachable</b><div className="small muted">Release dates below are computed from the Salesforce schedule. Behind a corporate proxy? Start Stratos with HTTPS_PROXY set and NODE_USE_ENV_PROXY=1.</div></div></div>
        </Card>
      ) : null}

      <Card title="Release timeline" subtitle={data.current.source === 'org' ? 'Current release read from your connected orgs. Future dates follow the usual Salesforce schedule' : 'Based on the usual Salesforce schedule (connect an org for exact versions)'} className="mb" style={{ marginBottom: 'var(--gap)' }}>
        <Timeline items={data.timeline || [{ ...data.previous, stage: 'past' }, { ...data.current, stage: 'live' }, ...data.upcoming.map((u) => ({ ...u, stage: data.preview?.api === u.api ? 'preview' : 'upcoming' }))]} />
      </Card>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <OrgTrust data={data} />

        <Card title="Learning & events" subtitle="Sessions to keep the team current">
          <div className="scroll-y" style={{ maxHeight: 560 }}>
          {data.learning.length > 0 && data.learning.slice(0, 4).map((i) => (
            <a key={i.link} href={i.link} target="_blank" rel="noreferrer" className="feed-item">
              <div className="row" style={{ gap: 6 }}><span className="pill hue-violet" style={{ height: 22 }}>Learning</span><span className="faint small">{i.source} · {i.date ? timeAgo(i.date) : ''}</span></div>
              <div className="ti" style={{ marginTop: 4 }}>{i.title}</div>
            </a>
          ))}
          <div className="col" style={{ gap: 8, marginTop: data.learning.length ? 12 : 0 }}>
            {data.events.map((e) => (
              <a key={e.id} href={e.url} target="_blank" rel="noreferrer" className="event-card">
                <IconTile icon={e.icon} hue={e.hue} size={36} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}><b>{e.name}</b><span className="faint small">{e.kind}</span></div>
                  <div className="small muted">{e.description}</div>
                  <div className="small" style={{ marginTop: 3, color: 'var(--hue)', fontWeight: 600 }}><Icon name="calendar" size={12} /> {e.when}</div>
                </div>
                <Icon name="external" size={14} />
              </a>
            ))}
          </div>
          </div>
        </Card>
      </div>

      <Card title="Latest from Salesforce" className="mt" actions={
        <div className="row wrap">
          <button className={`chip ${feed === 'all' ? 'on' : ''}`} onClick={() => setFeed('all')}>All</button>
          {data.feeds.map((f) => <button key={f.id} className={`chip ${feed === f.id ? 'on' : ''}`} onClick={() => setFeed(f.id)} title={f.ok ? '' : f.error}><Icon name={f.icon} size={13} />{f.name}{!f.ok && ' ⚠'}</button>)}
        </div>
      }>
        {!items.length ? <Empty icon="news" title="No posts loaded" text={data.feeds.find((f) => f.id === feed)?.error || 'Feeds could not be reached right now.'} /> : (
          <div className="grid g2" style={{ columnGap: 28, rowGap: 0 }}>
            {items.map((i) => (
              <a key={i.link} href={i.link} target="_blank" rel="noreferrer" className="feed-item">
                <div className="row" style={{ gap: 6 }}><span className={`hue-${i.hue}`} style={{ color: 'var(--hue)', display: 'inline-flex' }}><Icon name={i.icon} size={13} /></span><span className="faint small">{i.source}{i.date ? ` · ${timeAgo(i.date)}` : ''}</span>{i.learning && <span className="pill hue-violet" style={{ height: 20, fontSize: 11 }}>Learning</span>}</div>
                <div className="ti" style={{ marginTop: 3 }}>{i.title}</div>
                {i.summary && <div className="su">{i.summary}</div>}
              </a>
            ))}
          </div>
        )}
      </Card>
      <p className="small faint mt">Future release dates are typical windows based on Salesforce's usual February / June / October cadence. Confirm exact dates for your instance on Salesforce Trust. Feed sources and events can be edited in <span className="mono">insights/</span>.</p>
    </>
  );
}
