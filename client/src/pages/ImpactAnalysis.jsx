import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, navigate, orgFacts, orgLabel, useJob } from '../lib.js';
import { Button, Card, Donut, DonutLegend, Dropzone, Empty, Facts, Icon, IconTile, Num, OrgSelect, SearchBox, matches, Attention, ReportHero } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import ReportActions from '../components/ReportActions.jsx';
import JobPath from '../components/JobPath.jsx';
import { IMPACT_HANDOFF } from './XmlGenerator.jsx';
import './tools.css';

const PREVIEW = {
  id: 'preview', title: 'Ready when you are', status: 'idle', createdAt: null,
  steps: [['read', 'Read package and find components'], ['deps', 'Salesforce dependency API'], ['scan', 'Search the whole org'], ['explain', 'Explain the impact with AI']].map(([id, label]) => ({ id, label, status: 'pending' })),
};
const CAT_COLOR = { Logic: 'DC2626', 'User interface': '7C3AED', Access: '0EA5E9', 'Data model': 'D97706', Reports: '16A34A', Configuration: '64748B', Tests: '94A3B8', Other: 'CBD5E1' };
const LEVEL_HUE = { High: 'rose', Medium: 'amber', Low: 'blue', New: 'green', None: 'slate' };
export const LevelPill = ({ level }) => <span className={`pill small hue-${LEVEL_HUE[level] || 'slate'}`}>{level === 'None' ? 'Not used' : level === 'New' ? 'New' : level}</span>;

// Apex code and Visualforce can be opened with the line highlighted (the code is read from the org).
const OPENABLE = ['ApexClass', 'ApexTrigger', 'ApexPage', 'ApexComponent'];
const openable = (r) => OPENABLE.includes(r.refType) && /^[A-Za-z0-9_]+$/.test(r.refName);
const codeHref = (run, r, line) => `#/review/${run.id}/${encodeURIComponent(`${r.refType}:${r.refName}`)}/${line}`;

export function ImpactResults({ run }) {
  const { setAiContext } = useApp();
  const s = run.summary;
  const [comp, setComp] = useState(-1);
  const [cat, setCat] = useState('');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');
  const [cq, setCq] = useState('');
  const [fq, setFq] = useState('');
  const [limit, setLimit] = useState(300);
  const segs = Object.entries(run.byCategory).filter(([, v]) => v).map(([label, value]) => ({ label, value, color: CAT_COLOR[label] }));
  useEffect(() => {
    setAiContext(`Impact analysis of ${run.source} in ${orgLabel(run.org)}: ${s.references} references in ${s.referencedBy} places for ${s.components} components (${s.high} high, ${s.medium} medium, ${s.low} low). Components: ${run.components.slice(0, 30).map((c) => `${c.type} ${c.name} (${c.refs}, ${c.level})`).join('; ')}. Features: ${run.features.slice(0, 15).map((f) => f.key).join(', ')}`);
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const refs = useMemo(() => run.references.filter((r) => (comp < 0 || r.comp === comp) && (!cat || r.category === cat) && (!level || r.level === level)
    && matches(q, r.refType, r.refName, r.feature, r.lines.map((l) => l.snippet).join(' '))), [run, comp, cat, level, q]);
  const c = (i) => run.components[i] || { type: '?', name: '?' };
  const allFeatures = s.features + (run.ai ? run.ai.features.length : 0);

  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <ReportHero
        icon={<IconTile icon="target" hue="rose" size={46} />}
        title={run.title}
        actions={<ReportActions run={run} />}
        chart={<Donut value={s.score} label="high impact" size={170} segments={segs} />}
        verdict={{ tone: s.high ? 'bad' : s.medium ? 'warn' : 'ok', icon: s.high ? 'alert' : 'checkCircle', text: s.high ? `${s.high} high-impact` : s.references ? 'No high impact' : 'Nothing uses these' }}
        legend={<DonutLegend segments={segs} />}
        facts={<Facts items={[
          ...orgFacts(run.org),
          { label: 'Run on', value: fmtDate(run.createdAt) },
          { label: 'Took', value: `${(run.durationMs / 60000).toFixed(1)} min` },
          { label: 'Parts of the org searched', value: run.coverage.units.toLocaleString() },
          { label: 'Salesforce dependency API', value: run.coverage.depsFailed ? 'Not available' : 'Used' },
        ]} />}
      >
        <div className="col" style={{ gap: 8 }}>
          {[['High', s.high, 'var(--bad)'], ['Medium', s.medium, 'var(--warn)'], ['Low', s.low, 'var(--info, #4F6BED)']].map(([l, v, col]) => (
            <div key={l}>
              <div className="row small"><span className="grow">{l} impact</span><b>{v}</b></div>
              <div className="bar"><i style={{ width: `${s.references ? (v / s.references) * 100 : 0}%`, background: col, transition: 'width 1s' }} /></div>
            </div>
          ))}
        </div>
        {run.ai && run.ai.summary && <div className="impact-summary" style={{ gridColumn: '1 / -1' }}><Icon name="sparkles" size={16} /><p>{run.ai.summary}</p></div>}
      </ReportHero>

      {run.coverage.xmlStatus === 'fixed' && (
        <div className="gate-card hue-amber">
          <IconTile icon="wrench" hue="amber" size={44} />
          <div className="grow"><h3>Your package.xml had issues. Stratos fixed them before searching</h3><p>{run.coverage.xmlChanges.slice(0, 4).join(' ')}</p></div>
          <Button size="sm" icon="layers" onClick={() => navigate('/practices/xml')}>Open the XML generator</Button>
        </div>
      )}

      <Attention okText={s.references ? 'No high-impact references. Changes look safe to make.' : 'Nothing in the org uses these components.'}
        items={[
          s.high > 0 && { tone: 'bad', text: `${s.high} high-impact reference(s) in Apex, flows or rules. Changing these can break working features, so retest them.`, action: { label: 'Show them', onClick: () => { setLevel('High'); setComp(-1); setTimeout(() => document.getElementById('impact-refs')?.scrollIntoView({ behavior: 'smooth' }), 30); } } },
          s.medium > 0 && { tone: 'warn', text: `${s.medium} medium-impact reference(s) (layouts, pages, reports) may look different.` },
          run.coverage.depsFailed && { tone: 'warn', text: 'The Salesforce dependency API could not be read, so only the full search was used. Results may be incomplete.' },
          s.notInOrg > 0 && { tone: 'warn', text: `${s.notInOrg} component(s) in the package.xml are not in the org yet.` },
        ]} />

      <div className="grid g4">
        {[['Components', s.components, 'layers', 'blue', `${s.notInOrg} new · ${s.unreferenced} not used`], ['References', s.references, 'link', 'violet', `in ${s.referencedBy} place(s)`], ['High impact', s.high, 'alert', s.high ? 'rose' : 'green', 'logic: Apex, flows, rules'], ['Features', allFeatures, 'flag', 'amber', `${s.features} from code headers`]].map(([l, v, ic, hue, foot]) => (
          <div key={l} className={`kpi hue-${hue}`}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v} /></div><div className="foot">{foot}</div></div>
        ))}
      </div>

      {run.ai && run.ai.features.length > 0 && (
        <Card title="Features at risk" subtitle={`AI read the references and code${run.ai.model ? ` (${run.ai.model})` : ''}. Check before you rely on it`}>
          <div className="grid g3">
            {run.ai.features.map((f, i) => (
              <div key={i} className={`impact-feature hue-${LEVEL_HUE[f.impact]}`}>
                <div className="row"><b className="grow">{f.feature}</b><LevelPill level={f.impact} /></div>
                {f.key && <span className="mono small faint">{f.key}</span>}
                <p className="small">{f.why}</p>
                {f.test && <p className="small muted"><Icon name="flask" size={12} /> {f.test}</p>}
                <div className="row wrap" style={{ gap: 4 }}>{f.components.slice(0, 6).map((x) => <span key={x} className="pill small mono">{x}</span>)}</div>
              </div>
            ))}
          </div>
          {run.ai.risks.length > 0 && <ul className="steps mt">{run.ai.risks.map((r) => <li key={r} className="small"><Icon name="alert" size={13} /> {r}</li>)}</ul>}
        </Card>
      )}

      {run.features.length > 0 && (
        <Card title="Features named in the code" subtitle="From comment headers such as /* SF-323 Account Switch */ above the line that uses the component"
          actions={<SearchBox value={fq} onChange={setFq} placeholder="Search features" width={220} shown={run.features.filter((f) => matches(fq, f.key, f.title, f.files.join(' '))).length} total={run.features.length} />}>
          <div className="table-wrap" style={{ maxHeight: 300 }}>
            <table className="t"><thead><tr><th>Feature</th><th>Impact</th><th>References</th><th>Where</th></tr></thead>
              <tbody>{run.features.filter((f) => matches(fq, f.key, f.title, f.files.join(' '))).map((f) => (
                <tr key={f.key} style={{ cursor: 'pointer' }} onClick={() => setQ(f.key)}>
                  <td><b className="mono">{f.key}</b>{f.title && <div className="small">{f.title}</div>}</td>
                  <td><LevelPill level={f.level} /></td><td>{f.refs}</td>
                  <td className="small break">{f.files.slice(0, 6).join(', ')}{f.files.length > 6 ? ` +${f.files.length - 6}` : ''}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title={`Components (${run.components.length})`} subtitle="Click one to see only its references"
        actions={<SearchBox value={cq} onChange={setCq} placeholder="Search components" width={220} shown={run.components.filter((x) => matches(cq, x.type, x.name)).length} total={run.components.length} />}>
        <div className="table-wrap" style={{ maxHeight: 340 }}>
          <table className="t"><thead><tr><th>Component</th><th>Impact</th><th>References</th><th>Where it is used</th></tr></thead>
            <tbody>{run.components.filter((x) => matches(cq, x.type, x.name)).map((x) => (
              <tr key={x.index} className={comp === x.index ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => setComp(comp === x.index ? -1 : x.index)}>
                <td><span className="faint small">{x.type}</span><div className="mono small break">{x.name}</div></td>
                <td><LevelPill level={x.level} /></td>
                <td>{x.refs}</td>
                <td className="small">{Object.entries(x.categories).map(([k, v]) => <span key={k} className="pill small" style={{ marginRight: 4 }}><i className="dot" style={{ background: `#${CAT_COLOR[k]}` }} />{k} {v}</span>)}{!x.refs && (x.exists === false ? 'Not in the org yet, so nothing uses it' : 'Nothing in the org uses it')}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>

      <div id="impact-refs" style={{ scrollMarginTop: 80 }} />
      <Card title={`References (${refs.length})`} actions={<>
        {comp >= 0 && <Button size="sm" icon="x" onClick={() => setComp(-1)}>{c(comp).name}</Button>}
        <select className="select" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All areas</option>{Object.keys(CAT_COLOR).map((k) => <option key={k} value={k}>{k}</option>)}</select>
        <select className="select" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Any impact</option>{['High', 'Medium', 'Low'].map((k) => <option key={k}>{k}</option>)}</select>
        <SearchBox value={q} onChange={setQ} placeholder="Search name, feature or code" width={260} shown={refs.length} total={run.references.length} />
      </>}>
        {!refs.length ? <Empty icon="search" title={run.references.length ? 'Nothing matches' : 'Nothing in the org uses these components'} text={run.references.length ? undefined : 'Neither the dependency API nor the full search found a reference. Removing or changing them has no impact elsewhere.'} /> : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Component</th><th>Used in</th><th>Impact</th><th>Line and code</th><th>Found by</th></tr></thead>
              <tbody>{refs.slice(0, limit).map((r, i) => (
                <tr key={i} className={r.level === 'High' ? 'row-bad' : r.level === 'Medium' ? 'row-warn' : ''}>
                  <td className="small"><span className="faint">{c(r.comp).type}</span><div className="mono break">{c(r.comp).name}</div></td>
                  <td className="small"><span className="faint"><i className="dot" style={{ background: `#${CAT_COLOR[r.category]}` }} />{r.category} · {r.refType}</span><div className="mono break">{openable(r) && r.lines.length ? <a className="code-link" href={codeHref(run, r, r.lines[0].line)} title="Open the code with the line highlighted">{r.refName}</a> : r.refName}</div>{r.feature && <span className="pill small hue-amber mono">{r.feature}</span>}</td>
                  <td><LevelPill level={r.level} />{r.confidence === 'possible' && <div className="faint small" title="The same name was found, but the object was not mentioned in this file">possible</div>}</td>
                  <td className="small">{r.lines.length ? r.lines.slice(0, 2).map((l) => <div key={l.line} className="mono break">{openable(r) ? <a className="code-link line" href={codeHref(run, r, l.line)} title="Open the code with this line highlighted">L{l.line}</a> : <span className="faint">L{l.line}</span>} {l.snippet}</div>) : <span className="muted">{r.snippet}</span>}{r.count > 2 && <div className="faint">{r.count} use(s) in total</div>}</td>
                  <td className="small">{r.via.map((v) => <span key={v} className={`pill small ${v === 'dependency' ? 'hue-teal' : ''}`}>{v === 'dependency' ? 'Salesforce' : 'Search'}</span>)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {refs.length > limit && <div className="row mt" style={{ justifyContent: 'center' }}><Button onClick={() => setLimit((l) => l + 500)}>Show more ({refs.length - limit} left)</Button></div>}
      </Card>

      <Card title="What was searched" subtitle="Everything below was read from the org for this report">
        <div className="grid g3">
          {run.coverage.scanned.map((x) => (
            <div key={x.label} className="row small" style={{ gap: 8 }}>
              <Icon name={x.error ? 'xCircle' : x.skipped ? 'chevsRight' : 'checkCircle'} size={15} style={{ color: x.error ? 'var(--bad)' : x.skipped ? 'var(--faint)' : 'var(--ok)' }} />
              <span className="grow">{x.label}</span><b>{x.skipped ? 'skipped' : x.error ? 'failed' : x.count.toLocaleString()}</b>
            </div>
          ))}
        </div>
        {(run.coverage.hidden > 0 || run.coverage.notes.length > 0 || run.coverage.wildcards.length > 0) && (
          <ul className="steps mt">
            {run.coverage.hidden > 0 && <li className="small">{run.coverage.hidden} managed package class(es) and trigger(s) hide their code. The Salesforce dependency API still reports their references.</li>}
            {run.coverage.wildcards.length > 0 && <li className="small">Wildcards (*) in {run.coverage.wildcards.join(', ')} were not searched. List the members by name to include them.</li>}
            {run.coverage.notes.map((n) => <li key={n} className="small">{n}</li>)}
          </ul>
        )}
        <p className="small muted mt">Two independent methods are combined: Salesforce&apos;s own dependency records and a search of every file above. A reference marked <i>possible</i> uses the same name, but its object was not named in that file. Text built at run time (for example a field name put together in code) cannot be found by any tool.</p>
      </Card>
    </div>
  );
}

export default function ImpactAnalysis() {
  const { toast } = useApp();
  const j = useJob('impact');
  const [org, setOrg] = useState('');
  const [xml, setXml] = useState('');
  const [fileName, setFileName] = useState('');
  const [ai, setAi] = useState(true);
  const [reports, setReports] = useState(true);
  const [busy, setBusy] = useState('');
  const [check, setCheck] = useState(null);
  const [run, setRun] = useState(null);
  const [fresh, setFresh] = useState(false);
  const job = fresh ? null : j.job;

  useEffect(() => {
    const handed = sessionStorage.getItem(IMPACT_HANDOFF);
    if (handed) { setXml(handed); setFileName('package.xml from the XML generator'); sessionStorage.removeItem(IMPACT_HANDOFF); setFresh(true); }
  }, []);
  useEffect(() => {
    setRun(null);
    if (job && job.runId) api.get(`/api/runs/${job.runId}`).then(setRun).catch(() => setRun(null));
  }, [job && job.runId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!xml.trim()) { setCheck(null); return undefined; }
    const t = setTimeout(() => api.post('/api/tools/xmlgen/generate', { mode: 'xml', xml }).then(setCheck).catch(() => setCheck(null)), 500);
    return () => clearTimeout(t);
  }, [xml]);

  const start = async () => {
    setBusy('start');
    try {
      await j.start('/api/tools/impact/run', { org, xml, fileName: fileName || undefined, ai, reports });
      setFresh(false);
      toast('Impact analysis started. It keeps running on the server and you will get a notification when the report is ready.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const act = (k, fn) => async () => { setBusy(k); try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };
  const onFile = async (f) => { setXml(await f.text()); setFileName(f.name); };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>Impact analysis</h1>
          <p>Give Stratos a package.xml and it finds every place in the org that uses each component: Apex, triggers, Visualforce, LWC, Aura, flows, layouts, Lightning pages, fields and formulas, validation rules, buttons, workflow, approvals, reports, email templates, custom metadata, permission sets and profiles. Feature headers in the code, like <span className="mono">/* SF-323 Account Switch */</span>, name the features at risk, and AI explains the impact.</p>
        </div>
      </div>

      <JobPath job={job || PREVIEW} goal="Impact report ready" busy={busy}
        onCancel={job && act('cancel', j.cancel)} onRetry={job && act('retry', j.retry)} onNew={job && (() => setFresh(true))} />

      {(!job || !j.live) && (
        <>
          <div className="grid g2 mt" style={{ alignItems: 'start' }}>
            <Card title="1. The package.xml" actions={<Button size="sm" variant="ghost" icon="layers" onClick={() => navigate('/practices/xml')}>Build one</Button>}>
              <textarea className="input mono tool-ta" rows={10} value={xml} onChange={(e) => { setXml(e.target.value); if (!fileName.startsWith('package.xml from')) setFileName(''); }} placeholder={'Paste your package.xml here, or drop the file below'} />
              <div className="mt"><Dropzone accept=".xml,.txt" onFile={onFile} title="Or drop the package.xml" hint="Uploaded or pasted, both work" /></div>
              {check && (
                <div className={`xml-check mt ${check.status}`}>
                  <Icon name={check.status === 'ok' ? 'checkCircle' : check.status === 'fixed' ? 'wrench' : 'xCircle'} size={15} />
                  <span>{check.status === 'ok' ? `All good: ${check.componentCount} component(s) in ${check.types.length} type(s).` : check.status === 'fixed' ? `This XML has ${check.syntaxErrors.length + check.changes.length} issue(s). Stratos fixes them before searching (${check.componentCount} component(s)).` : 'No components could be read from this XML.'}</span>
                </div>
              )}
            </Card>
            <Card title="2. Where to look">
              <OrgSelect value={org} onChange={setOrg} label="Org to analyse" />
              <div className="opt-grid mt">
                <label className={`opt ${reports ? 'on' : ''}`}><input type="checkbox" checked={reports} onChange={(e) => setReports(e.target.checked)} /><span>Include reports and dashboards<div className="faint small">Slower in orgs with many reports</div></span></label>
                <label className={`opt ${ai ? 'on' : ''}`}><input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /><span>Explain the impact with AI<div className="faint small">Names the features at risk and what to retest</div></span></label>
              </div>
              <p className="small muted mt">Read only: nothing in the org is changed. Large orgs can take several minutes, because Stratos reads every flow, layout, object and report.</p>
            </Card>
          </div>
          <div className="runbar">
            <IconTile icon="target" hue="rose" size={36} />
            <div className="grow small">
              <b>{org ? `Analyse in ${org}` : 'Choose the org'}</b> · {check && check.componentCount ? `${check.componentCount} component(s)` : 'no package.xml yet'}
              <div className="muted">Progress is saved on the server after every step, and you are notified when the report is ready.</div>
            </div>
            <Button variant="primary" icon="play" loading={busy === 'start'} disabled={!org || !check || !check.componentCount} onClick={start}>Run impact analysis</Button>
          </div>
        </>
      )}

      {run && run.kind === 'impact' && <Reveal className="mt" watch={run.id}><ImpactResults run={run} /></Reveal>}
    </>
  );
}
