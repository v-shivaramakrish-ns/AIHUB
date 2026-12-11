import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, orgLabel, useJob } from '../lib.js';
import { Attention, Button, Card, Donut, DonutLegend, Empty, Facts, Icon, IconTile, Loading, Num, OrgSelect, ScoreRing, SearchBox, matches, ReportHero } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import ReportActions, { ShowResult } from '../components/ReportActions.jsx';
import JobPath from '../components/JobPath.jsx';
import './tools.css';

const COLOR = { green: 'var(--ok)', orange: 'var(--warn)', red: 'var(--bad)', info: 'var(--muted)' };
const HEX = { green: '#16A34A', orange: '#D97706', red: '#DC2626' };
const WORD = { green: 'Healthy', orange: 'Watch', red: 'At risk' };
const GROUP_ICON = { 'Data model': 'db', Code: 'code', Automation: 'zap', 'User interface': 'layers', Access: 'lock', Integration: 'link', Insights: 'chart' };
const fmt = (n) => (n == null ? 'n/a' : Number(n).toLocaleString());

function Meter({ pct, status }) {
  return <div className="bar kyo-meter"><i style={{ width: `${Math.min(100, pct || 0)}%`, background: COLOR[status] || 'var(--accent)' }} /></div>;
}

function StorageDonut({ title, x }) {
  if (!x) return <div className="kyo-storage"><b>{title}</b><div className="small muted">Not reported</div></div>;
  const free = Math.max(0, x.max - x.used);
  const segs = [{ label: 'Used', value: x.used, color: HEX[x.status] || HEX.green }, { label: 'Free', value: free, color: '#E5E7EB' }];
  return (
    <div className="kyo-storage">
      <Donut value={Math.round(x.pct)} label="used" size={120} segments={segs} />
      <div>
        <b>{title}</b>
        <div className="small">{fmt(x.used)} MB used of {fmt(x.max)} MB</div>
        <div className="small" style={{ color: 'var(--ok)' }}>{fmt(free)} MB free</div>
      </div>
    </div>
  );
}

export function OrgProfileResults({ run }) {
  const { setAiContext } = useApp();
  const s = run.summary;
  const p = run.profile;
  const [q, setQ] = useState('');
  const [allLimits, setAllLimits] = useState(false);
  useEffect(() => {
    setAiContext(`Know your org for ${p.name} (${p.edition}${p.sandbox ? ', sandbox' : ''}): headroom ${s.score}% (${s.color}). Cautions: ${run.cautions.slice(0, 10).map((c) => c.title).join('; ') || 'none'}. Clouds: ${run.clouds.map((c) => c.name).join(', ') || 'core platform'}.`);
    return () => setAiContext(null);
  }, [run, s, p, setAiContext]);
  const [cq, setCq] = useState('');
  const [mq, setMq] = useState('');
  const [lq, setLq] = useState('');
  const [pq, setPq] = useState('');
  const groups = useMemo(() => {
    const m = new Map();
    for (const x of run.metadata) { if (!matches(mq, x.label, x.group, x.note)) continue; if (!m.has(x.group)) m.set(x.group, []); m.get(x.group).push(x); }
    return [...m];
  }, [run, mq]);
  const cautions = run.cautions.filter((c) => matches(cq, c.title, c.text, c.level));
  const licList = [...run.licenses.permissionSet, ...run.licenses.package.map((l) => ({ ...l, name: `${l.namespace} (package)` }))].filter((l) => matches(lq, l.name, l.namespace));
  const pkgs = run.packages.filter((x) => matches(pq, x.name, x.namespace, x.version));
  const limits = run.limits.filter((l) => matches(q, l.label, l.key));
  const shownLimits = allLimits || q ? limits : limits.slice(0, 15);
  const maxRec = Math.max(1, ...run.records.map((r) => r.count));
  const counts = { green: 0, orange: 0, red: 0 };
  for (const x of [...run.limits, ...run.metadata]) if (counts[x.status] != null) counts[x.status] += 1;

  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <ReportHero
        title={p.name || run.org.username}
        actions={<ReportActions run={run} />}
        chart={<ScoreRing value={s.score} size={150} label="headroom" color={COLOR[s.color]} />}
        verdict={{ tone: s.color === 'red' ? 'bad' : s.color === 'orange' ? 'warn' : 'ok', icon: s.color === 'green' ? 'checkCircle' : 'alert', text: `${WORD[s.color]} · ${s.score}%` }}
        facts={<Facts items={[
          { label: 'Org ID', value: run.org.orgId, mono: true, copy: true, title: 'The 18-character Salesforce org id. Click to copy.' },
          { label: 'Login username', value: run.org.username },
          { label: 'Edition', value: p.edition },
          { label: 'Org type', value: p.sandbox ? 'Sandbox' : 'Production' },
          { label: 'Salesforce server', value: p.instance, mono: true, title: 'The Salesforce server (instance) this org runs on' },
          { label: 'Created on', value: String(p.created || '').slice(0, 10) },
          { label: 'API version', value: p.apiVersion },
          { label: 'Language', value: p.locale },
          { label: 'Time zone', value: p.timezone },
          { label: 'Namespace', value: p.namespace },
          { label: 'Read on', value: fmtDate(run.createdAt) },
        ]} />}
      >
        <div className="row wrap" style={{ gap: 6, gridColumn: '1 / -1' }}>
          <span className="pill hue-rose"><Icon name="alert" size={13} />{s.red} red</span>
          <span className="pill hue-amber"><Icon name="alert" size={13} />{s.orange} orange</span>
          <span className="pill hue-green"><Icon name="checkCircle" size={13} />{counts.green} with plenty of room</span>
        </div>
      </ReportHero>

      <Attention okText="No cautions. Every measured limit and allowance has room to spare."
        items={[
          ...run.cautions.filter((c) => c.level === 'red').slice(0, 5).map((c) => ({ tone: 'bad', text: `${c.title}. ${c.text}` })),
          run.cautions.filter((c) => c.level === 'red').length > 5 && { tone: 'bad', text: `${run.cautions.filter((c) => c.level === 'red').length - 5} more at-risk item(s) in the list below.` },
          s.orange > 0 && { tone: 'warn', text: `${s.orange} item(s) are filling up (75% or more). Plan ahead.`, action: { label: 'See all cautions', onClick: () => document.getElementById('kyo-cautions')?.scrollIntoView({ behavior: 'smooth' }) } },
          run.notes.length > 0 && { tone: 'warn', text: `${run.notes.length} part(s) could not be read, usually a missing permission, so the picture may be incomplete.` },
        ]} />

      <div className="grid g4">
        {[['Active users', run.users.active, 'users', 'blue', `${fmt(run.users.standard)} internal · ${fmt(run.users.inactive)} inactive`],
          ['Clouds and features', run.clouds.length, 'cloud', 'violet', run.clouds.slice(0, 3).map((c) => c.name).join(', ') || 'Core platform'],
          ['Installed packages', run.packages.length, 'layers', 'teal', `${run.objects.managed} packaged objects`],
          ['Cautions', s.risks, 'alert', s.red ? 'rose' : s.orange ? 'amber' : 'green', s.risks ? 'see below' : 'nothing to worry about']].map(([l, v, ic, hue, foot]) => (
          <div key={l} className={`kpi hue-${hue}`}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v || 0} /></div><div className="foot">{foot}</div></div>
        ))}
      </div>

      <div id="kyo-cautions" style={{ scrollMarginTop: 80 }} />
      <Card title={run.cautions.length ? `Cautions (${run.cautions.length})` : 'Cautions'} subtitle="Limits close to full, retired automation, expiring licenses and other risks"
        actions={run.cautions.length > 3 ? <SearchBox value={cq} onChange={setCq} placeholder="Search cautions" width={220} shown={cautions.length} total={run.cautions.length} /> : null}>
        {run.cautions.length ? (
          <div className="kyo-cautions">
            {!cautions.length && <Empty icon="search" title="No caution matches" />}
            {cautions.map((c, i) => (
              <div key={i} className={`kyo-caution ${c.level}`}>
                <Icon name={c.level === 'red' ? 'xCircle' : 'alert'} size={18} />
                <div><b>{c.title}</b><div className="small">{c.text}</div></div>
              </div>
            ))}
          </div>
        ) : <Empty icon="checkCircle" title="No cautions" text="Every measured limit and allowance has room to spare." />}
      </Card>

      <div className="grid g2">
        <Card title="Storage" subtitle="Used and free">
          <div className="row wrap" style={{ gap: 28 }}>
            <StorageDonut title="Data storage" x={run.storage.data} />
            <StorageDonut title="File storage" x={run.storage.file} />
          </div>
        </Card>
        <Card title="Limits at a glance" subtitle="All limits and allowances measured">
          <div className="donut-wrap">
            <Donut value={s.score} label="headroom" size={130} segments={[{ label: 'Plenty of room', value: counts.green, color: HEX.green }, { label: 'Watch (75%+)', value: counts.orange, color: HEX.orange }, { label: 'At risk (90%+)', value: counts.red, color: HEX.red }]} />
            <DonutLegend segments={[{ label: 'Plenty of room', value: counts.green, color: HEX.green }, { label: 'Watch (75%+)', value: counts.orange, color: HEX.orange }, { label: 'At risk (90%+)', value: counts.red, color: HEX.red }]} />
          </div>
        </Card>
      </div>

      <Card title="Clouds and features" subtitle="Detected from licenses, packages, users and data">
        {run.clouds.length ? (
          <div className="kyo-clouds">{run.clouds.map((c) => <div key={c.name} className="kyo-cloud"><Icon name="cloud" size={16} /><div><b>{c.name}</b><div className="small muted">{c.evidence}</div></div></div>)}</div>
        ) : <p className="small muted">Only the core Salesforce platform was detected.</p>}
      </Card>

      <Card title="Metadata and room left" subtitle="What has been built, and the allowance where Salesforce sets one"
        actions={<SearchBox value={mq} onChange={setMq} placeholder="Search objects, fields, flows, Apex…" width={260} />}>
        {mq && !groups.length && <Empty icon="search" title="Nothing matches" />}
        <div className="kyo-groups">
          {groups.map(([g, items]) => (
            <div key={g} className="kyo-group">
              <div className="kyo-group-head"><Icon name={GROUP_ICON[g] || 'layers'} size={15} />{g}</div>
              {items.map((m) => (
                <div key={m.label} className={`kyo-item ${m.status === 'red' ? 'hot' : m.status === 'orange' ? 'warm' : ''}`} title={m.note || undefined}>
                  <div className="row"><span className="grow small">{m.label}</span><b className="small">{fmt(m.count)}{m.max ? <span className="muted"> / {fmt(m.max)}</span> : null}</b></div>
                  {m.max ? <><Meter pct={m.pct} status={m.status} /><div className="faint small">{fmt(Math.max(0, m.max - (m.count || 0)))} more allowed{m.note && !/allows/.test(m.note) ? ` · ${m.note}` : ''}</div></> : m.note ? <div className="faint small">{m.note}</div> : null}
                </div>
              ))}
            </div>
          ))}
        </div>
        {run.topFields.length > 0 && (
          <div className="mt">
            <div className="small muted" style={{ marginBottom: 6 }}>Custom fields per object (most first)</div>
            {run.topFields.map((f) => (
              <div key={f.name} className={`hbar hue-${f.pct >= 90 ? 'rose' : f.pct >= 75 ? 'amber' : 'green'}`}>
                <span className="mono small">{f.name}</span><span className="track"><i style={{ width: `${Math.min(100, f.pct)}%` }} /></span><span className="n">{f.count} / {f.max}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Limits (${run.limits.length})`} subtitle="Every limit Salesforce reports for this org, fullest first" actions={<SearchBox value={q} onChange={setQ} placeholder="Search limits" width={240} shown={limits.length} total={run.limits.length} />}>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Limit</th><th>Used</th><th>Max</th><th>Remaining</th><th style={{ width: 200 }}>Used %</th></tr></thead>
            <tbody>
              {shownLimits.map((l) => (
                <tr key={l.key} className={l.status === 'red' ? 'row-bad' : l.status === 'orange' ? 'row-warn' : ''}>
                  <td className="small">{l.label}<div className="faint">{l.key}</div></td>
                  <td className="small">{fmt(l.used)}</td><td className="small">{fmt(l.max)}</td><td className="small">{fmt(l.remaining)}</td>
                  <td>{l.pct == null ? <span className="faint small">not used</span> : <div className="row" style={{ gap: 8 }}><Meter pct={l.pct} status={l.status} /><span className="small" style={{ color: COLOR[l.status], minWidth: 44 }}>{l.pct}%</span></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!q && limits.length > 15 && <div className="row mt" style={{ justifyContent: 'center' }}><Button size="sm" onClick={() => setAllLimits(!allLimits)}>{allLimits ? 'Show the fullest 15' : `Show all ${limits.length} limits`}</Button></div>}
      </Card>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="User licenses" subtitle="Used against purchased">
          {run.licenses.user.length ? run.licenses.user.map((l) => (
            <div key={l.name} className={`hbar hue-${l.pct >= 100 ? 'amber' : 'blue'}`}><span className="small">{l.name}</span><span className="track"><i style={{ width: `${Math.min(100, l.pct)}%` }} /></span><span className="n">{fmt(l.used)} / {fmt(l.total)}</span></div>
          )) : <p className="small muted">None reported.</p>}
        </Card>
        <Card title="Permission set and package licenses" actions={run.licenses.permissionSet.length + run.licenses.package.length > 5 ? <SearchBox value={lq} onChange={setLq} placeholder="Search licenses" width={200} /> : null}>
          {run.licenses.permissionSet.length + run.licenses.package.length ? (
            <div className="table-wrap" style={{ maxHeight: 360 }}>
              <table className="t">
                <thead><tr><th>License</th><th>Used</th><th>Total</th><th>Expires</th></tr></thead>
                <tbody>
                  {licList.map((l, i) => (
                    <tr key={i}>
                      <td className="small">{l.name}</td><td className="small">{fmt(l.used)}</td><td className="small">{l.total < 0 ? 'Site-wide' : fmt(l.total)}</td>
                      <td className="small" style={{ color: l.days != null && l.days <= 60 ? (l.days < 0 ? 'var(--bad)' : 'var(--warn)') : undefined }}>{l.expires ? String(l.expires).slice(0, 10) : 'Never'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="small muted">None reported.</p>}
        </Card>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title={`Installed packages (${run.packages.length})`} actions={run.packages.length > 5 ? <SearchBox value={pq} onChange={setPq} placeholder="Search packages" width={200} shown={pkgs.length} total={run.packages.length} /> : null}>
          {run.packages.length ? (
            <div className="table-wrap" style={{ maxHeight: 360 }}>
              <table className="t"><thead><tr><th>Package</th><th>Namespace</th><th>Version</th></tr></thead>
                <tbody>{pkgs.map((x, i) => <tr key={i}><td className="small">{x.name}</td><td className="mono small">{x.namespace || ''}</td><td className="small">{x.version}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <p className="small muted">No packages installed.</p>}
        </Card>
        <Card title="Largest objects by records" subtitle="Data volume, which drives storage and query speed">
          {run.records.length ? run.records.slice(0, 12).map((r) => (
            <div key={r.name} className="hbar hue-teal"><span className="mono small">{r.name}</span><span className="track"><i style={{ width: `${(r.count / maxRec) * 100}%` }} /></span><span className="n">{fmt(r.count)}</span></div>
          )) : <p className="small muted">Not reported.</p>}
        </Card>
      </div>

      {run.notes.length > 0 && <Card title="Could not be read" subtitle="Usually a permission the signed-in user does not have"><ul className="steps">{run.notes.map((n, i) => <li key={i} className="small">{n}</li>)}</ul></Card>}
    </div>
  );
}

const PREVIEW = {
  id: 'preview', title: 'Ready when you are', status: 'idle', createdAt: null,
  steps: [{ id: 'read', label: 'Read limits, licenses and metadata', status: 'pending' }],
};

export default function KnowYourOrg() {
  const { toast } = useApp();
  const [org, setOrg] = useState('');
  const [busy, setBusy] = useState('');
  const [run, setRun] = useState(null);
  const [fresh, setFresh] = useState(false);
  const j = useJob('org-profile');
  const job = fresh ? null : j.job;
  // The read runs on the server, so leaving this page does not stop it, and the finished profile is here when you return.
  useEffect(() => {
    setRun(null);
    if (job && job.runId) api.get(`/api/runs/${job.runId}`).then(setRun).catch(() => setRun(null));
  }, [job && job.runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const showForm = !job || (!j.live && !run && job.status !== 'done');

  const start = async () => {
    setBusy('start');
    try {
      await j.start('/api/tools/kyo/run', { org });
      setFresh(false);
      toast('Reading the org. It keeps going if you open another page, and you get a notification when it is done.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const act = (k, fn) => async () => { setBusy(k); try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>Know your org</h1>
          <p>Everything about an org and how much room it has left: edition, clouds and features, licenses, installed packages, data and file storage, every Salesforce limit, and how many objects, fields, labels, Apex, flows, Aura and LWC components are built against their allowances. Risks are raised as cautions, with an overall headroom rating in green, orange or red. Read only.</p>
        </div>
        <div className="row">{run && <ShowResult runId={run.id} label="Summary" />}</div>
      </div>
      <JobPath job={job || PREVIEW} goal="Org profile ready" busy={busy}
        onCancel={job && act('cancel', j.cancel)} onRetry={job && act('retry', j.retry)} onNew={job && (() => { setFresh(true); setRun(null); })} />
      {showForm && (
        <div className="runbar">
          <IconTile icon="globe" hue="teal" size={36} />
          <div className="grow"><OrgSelect value={org} onChange={setOrg} label="Org" /></div>
          <span className="small muted">About a minute. It runs on the server.</span>
          <Button variant="primary" icon="play" loading={busy === 'start'} disabled={!org} onClick={start}>Get to know this org</Button>
        </div>
      )}
      {job && job.status === 'done' && job.runId && !run && <Loading text="Opening the profile…" />}
      {run && <Reveal className="mt" watch={run.id}><OrgProfileResults run={run} /></Reveal>}
    </>
  );
}
