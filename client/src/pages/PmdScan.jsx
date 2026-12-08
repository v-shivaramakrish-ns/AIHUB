import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, readFile, fmtDate, orgLabel, useStored } from '../lib.js';
import { Button, Card, Donut, DonutLegend, Dropzone, Empty, Icon, IconTile, Loading, Num, OrgSelect, Tabs } from '../ui.jsx';
import ReportActions, { ShowResult } from '../components/ReportActions.jsx';
import Pal from '../components/Pal.jsx';

const PRIORITY = { 1: 'High', 2: 'Medium high', 3: 'Medium', 4: 'Medium low', 5: 'Low' };
const P_HUE = { 1: 'rose', 2: 'amber', 3: 'amber', 4: 'blue', 5: 'slate' };
const P_HEX = { 1: 'DC2626', 2: 'EA580C', 3: 'CA8A04', 4: '4F6BED', 5: '868E96' };
const CODE_ACCEPT = '.cls,.trigger,.page,.component,.js,.html,.zip';

export function PmdResults({ run }) {
  const { setAiContext, askAi } = useApp();
  const s = run.summary;
  const [prio, setPrio] = useState(0);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(300);
  useEffect(() => {
    setAiContext(`PMD scan of ${run.source}: ${s.total} findings in ${s.filesScanned} files, quality gate ${s.gate}. Top rules: ${s.topRules.slice(0, 8).map((r) => `${r.rule} (${r.count}, P${r.priority})`).join(', ')}.`);
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const rows = useMemo(() => run.rows.filter((r) => (!prio || r.priority === prio) && (!q || `${r.file} ${r.rule} ${r.message}`.toLowerCase().includes(q.toLowerCase()))), [run, prio, q]);
  const high = s.byPriority[1] + s.byPriority[2];
  const maxRule = Math.max(1, ...s.topRules.map((r) => r.count));

  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <Card>
        <div className="row wrap" style={{ gap: 18 }}>
          <span className={`gate ${s.gate}`}><Icon name={s.gate === 'passed' ? 'checkCircle' : 'xCircle'} size={18} />Quality gate {s.gate}</span>
          <div className="grow">
            <h2>{run.title}</h2>
            <div className="small muted">{fmtDate(run.createdAt)} · {run.ruleset} · PMD {run.pmdVersion} · {(run.durationMs / 1000).toFixed(1)} s{run.org ? ` · ${orgLabel(run.org)}` : ''}</div>
          </div>
          <ReportActions run={run} />
        </div>
        <div className="donut-wrap mt">
          <Donut value={s.score} label="code health" size={150} segments={[1, 2, 3, 4, 5].map((p) => ({ label: `P${p} ${PRIORITY[p]}`, value: s.byPriority[p], color: P_HEX[p] }))} />
          <DonutLegend segments={[1, 2, 3, 4, 5].map((p) => ({ label: `P${p} ${PRIORITY[p]}`, value: s.byPriority[p], color: P_HEX[p] }))} />
          <div className="col" style={{ gap: 6, minWidth: 180 }}>
            <div className="small muted">Clean files</div>
            <div style={{ fontSize: 26, fontWeight: 800 }}><Num value={Math.max(0, s.filesScanned - s.filesWithIssues)} /> <span className="small muted">of {s.filesScanned}</span></div>
            <div className="bar"><i style={{ width: `${s.filesScanned ? ((s.filesScanned - s.filesWithIssues) / s.filesScanned) * 100 : 0}%`, background: 'var(--ok)', transition: 'width 1s' }} /></div>
          </div>
        </div>
      </Card>
      <div className="grid g4">
        {[['Files scanned', s.filesScanned, 'file', 'blue', `${s.filesWithIssues} with findings`], ['Findings', s.total, 'alert', 'amber', `priority ${run.minPriority} and above`], ['High / medium-high', high, 'xCircle', 'rose', high ? 'fix before release' : 'none, great'], ['Code health', s.score, 'activity', 'green', 'weighted by priority']].map(([l, v, ic, hue, foot]) => (
          <div key={l} className={`kpi hue-${hue}`}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v} suffix={l === 'Code health' ? '%' : ''} /></div><div className="foot">{foot}</div></div>
        ))}
      </div>
      <div className="grid g2">
        <Card title="By priority" subtitle="Click to filter the findings below">
          {[1, 2, 3, 4, 5].map((p) => (
            <div key={p} className={`hbar hue-${P_HUE[p]}`} style={{ cursor: 'pointer', opacity: prio && prio !== p ? 0.5 : 1 }} onClick={() => setPrio(prio === p ? 0 : p)}>
              <span className="row" style={{ gap: 8 }}><span className={`prio p${p}`}>{p}</span>{PRIORITY[p]}</span>
              <span className="track"><i style={{ width: `${s.total ? (s.byPriority[p] / s.total) * 100 : 0}%` }} /></span>
              <span className="n">{s.byPriority[p]}</span>
            </div>
          ))}
          {s.byCategory.length > 0 && <div className="row wrap mt">{s.byCategory.map((c) => <span key={c.name} className="pill">{c.name} · {c.count}</span>)}</div>}
        </Card>
        <Card title="Top rules" subtitle="Most important first. Ask AI how to fix any of them">
          {s.topRules.length ? s.topRules.slice(0, 10).map((r) => (
            <div key={r.rule} className={`hbar stack hue-${P_HUE[r.priority]}`}>
              <span className="hb-name"><span className={`prio p${r.priority}`} title={PRIORITY[r.priority]}>{r.priority}</span>
                <a href={r.url} target="_blank" rel="noreferrer">{r.rule}</a>
                <button className="btn ghost sm" title="Explain this rule with AI" onClick={() => askAi(`Explain the PMD Apex rule ${r.rule} (${r.ruleset}). Why it matters in Salesforce and how to fix it, with a short before/after example.`)}><Icon name="sparkles" size={13} /></button>
              </span>
              <span className="n">{r.count}</span>
              <span className="track"><i style={{ width: `${(r.count / maxRule) * 100}%` }} /></span>
            </div>
          )) : <Empty icon="checkCircle" title="No findings" text="Every scanned file passed the selected rules." />}
        </Card>
      </div>
      {s.topFiles.length > 0 && (
        <Card title="Files needing most attention">
          <div className="table-wrap" style={{ maxHeight: 320 }}>
            <table className="t"><thead><tr><th>File</th><th>High / medium-high</th><th>All findings</th></tr></thead>
              <tbody>{s.topFiles.map((f) => <tr key={f.file} style={{ cursor: 'pointer' }} onClick={() => setQ(f.file)}><td className="mono small break">{f.file}</td><td>{f.high ? <b style={{ color: 'var(--bad)' }}>{f.high}</b> : 0}</td><td>{f.count}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      <Card title={`Findings (${rows.length})`} actions={<>
        {prio ? <Button size="sm" onClick={() => setPrio(0)} icon="x">Priority {prio}</Button> : null}
        <input className="input" placeholder="Filter by file, rule or message" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 280 }} />
      </>}>
        {!rows.length ? <Empty icon="search" title="Nothing matches" /> : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Priority</th><th>File</th><th>Line</th><th>Rule</th><th>Message</th></tr></thead>
              <tbody>
                {rows.slice(0, limit).map((r, i) => (
                  <tr key={i}>
                    <td><span className={`prio p${r.priority}`} title={PRIORITY[r.priority]}>{r.priority}</span></td>
                    <td className="mono small break">{r.file}</td>
                    <td className="small">{r.line}</td>
                    <td className="small wrap-all"><a href={r.url} target="_blank" rel="noreferrer">{r.rule}</a><div className="faint">{r.ruleset}</div></td>
                    <td className="small">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && <div className="row mt" style={{ justifyContent: 'center' }}><Button onClick={() => setLimit((l) => l + 500)}>Show more ({rows.length - limit} left)</Button></div>}
      </Card>
      {run.errors && run.errors.length > 0 && <Card title="Processing notes"><ul className="steps">{run.errors.map((e, i) => <li key={i} className="small">{e}</li>)}</ul></Card>}
    </div>
  );
}

export default function PmdScan() {
  const { toast } = useApp();
  const [status, setStatus] = useState(null);
  const [cats, setCats] = useState(['recommended']);
  const [ruleset, setRuleset] = useState(null);
  const [source, setSource] = useState('upload');
  const [files, setFiles] = useState([]);
  const [org, setOrg] = useState('');
  const [fromOrg, setFromOrg] = useState({ classes: true, triggers: true, pages: false, lwc: false, includeTests: false });
  const [manifest, setManifest] = useState(null);
  const [minPriority, setMinPriority] = useState(5);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(null);
  const [lastId, setLastId] = useStored('hub.lastPmd', '');

  useEffect(() => { api.get('/api/tools/pmd/status').then(setStatus).catch((e) => setStatus({ error: e.message })); }, []);

  const addFiles = (list) => setFiles((f) => [...f, ...list.filter((n) => !f.some((x) => x.name === n.name))]);
  const toggleCat = (id) => setCats((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const canRun = status && status.ready && (source === 'upload' ? files.length : org) && (cats.length || ruleset);

  const start = async () => {
    setBusy(true);
    setRun(null);
    try {
      const body = { categories: cats, minPriority };
      if (ruleset) body.ruleset = await readFile(ruleset);
      if (source === 'upload') body.files = await Promise.all(files.map(readFile));
      else {
        body.org = org; body.fromOrg = fromOrg;
        if (manifest) body.manifest = await readFile(manifest);
      }
      const r = await api.post('/api/tools/pmd/run', body);
      setRun(r);
      setLastId(r.id);
      toast(`PMD finished: ${r.summary.total} findings`, r.summary.gate === 'passed' ? 'ok' : 'warn');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>PMD code scan</h1>
          <p>Finds security, performance and design problems in Apex, triggers, Visualforce and Lightning JavaScript. Use your own ruleset or the built-in ones, then download a Word report for reviews and sign-off.</p>
        </div>
        <div className="row">
          {!run && lastId && <ShowResult runId={lastId} label="Show last result" />}
          {status && status.pmd && <span className="pill hue-green"><Icon name="checkCircle" size={14} />PMD {status.pmd.version} · Java {status.java ? status.java.version : '?'}</span>}
        </div>
        <Pal name="codey" size={124} className="head-pal" />
      </div>

      {!status ? <Loading text="Looking for PMD and Java…" /> : !status.ready && (
        <div className="gate-card hue-amber" style={{ marginBottom: 'var(--gap)' }}>
          <IconTile icon="plug" hue="amber" size={52} />
          <div className="grow">
            <h3>{!status.pmd && !status.java ? 'PMD and Java are not connected on this computer' : !status.pmd ? 'PMD is not connected on this computer' : 'Java is not connected on this computer'}</h3>
            <p>{!status.pmd ? 'Stratos looked for PMD (from Salesforce Code Analyzer or HUB_PMD_HOME) and did not find it.' : 'Stratos found PMD but not a Java runtime (11 or later).'} Scans stay off until it is connected. Connections lists the exact steps and commands for this computer.</p>
          </div>
          <a className="btn primary" href="#/connections"><Icon name="plug" size={16} />Connect in Connections</a>
        </div>
      )}

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="1. Ruleset" subtitle="Pick categories, upload your team's ruleset XML, or both">
          <div className="opt-grid">
            {(status?.categories || []).map((c) => (
              <label key={c.id} className={`opt ${cats.includes(c.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={cats.includes(c.id)} onChange={() => toggleCat(c.id)} />
                <span>{c.label}<div className="faint small">{c.language}</div></span>
              </label>
            ))}
          </div>
          <div className="mt">
            <Dropzone accept=".xml" file={ruleset} onFile={setRuleset} title="Upload a custom ruleset (optional)" hint="PMD 7 ruleset XML, e.g. your project's pmd-ruleset.xml" />
            {ruleset && <Button size="sm" variant="ghost" icon="x" onClick={() => setRuleset(null)} style={{ marginTop: 6 }}>Remove ruleset</Button>}
          </div>
        </Card>

        <Card title="2. Code to scan" actions={<Tabs value={source} onChange={setSource} tabs={[{ id: 'upload', label: 'Upload', icon: 'upload' }, { id: 'org', label: 'From org', icon: 'cloud' }]} />}>
          {source === 'upload' ? (
            <>
              <Dropzone multiple accept={CODE_ACCEPT} files={files} onFiles={addFiles} title="Drop Apex, trigger, Visualforce or LWC files" hint="Or a .zip of your force-app folder or a retrieved package" />
              {files.length > 0 && (
                <div className="mt" style={{ maxHeight: 180, overflow: 'auto' }}>
                  {files.map((f) => (
                    <div key={f.name} className="row small" style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                      <Icon name={/\.zip$/i.test(f.name) ? 'layers' : 'code'} size={14} /><span className="grow mono">{f.name}</span><span className="faint">{(f.size / 1024).toFixed(1)} KB</span>
                      <button className="btn ghost sm" onClick={() => setFiles((x) => x.filter((y) => y !== f))}><Icon name="x" size={13} /></button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="col">
              <OrgSelect value={org} onChange={setOrg} label="Target org" />
              <Dropzone accept=".xml" file={manifest} onFile={setManifest} title="Scope with a package.xml (optional)" hint="Only the ApexClass, ApexTrigger, ApexPage and LightningComponentBundle members listed are scanned" />
              {manifest && <Button size="sm" variant="ghost" icon="x" onClick={() => setManifest(null)} style={{ alignSelf: 'flex-start' }}>Remove package.xml</Button>}
              <div className="opt-grid" style={manifest ? { opacity: 0.5, pointerEvents: 'none' } : undefined} title={manifest ? 'The package.xml decides what is scanned' : undefined}>
                {[['classes', 'Apex classes'], ['triggers', 'Apex triggers'], ['pages', 'Visualforce pages'], ['lwc', 'LWC JavaScript'], ['includeTests', 'Include test classes']].map(([k, l]) => (
                  <label key={k} className={`opt ${fromOrg[k] ? 'on' : ''}`}><input type="checkbox" checked={fromOrg[k]} onChange={(e) => setFromOrg({ ...fromOrg, [k]: e.target.checked })} />{l}</label>
                ))}
              </div>
              <p className="small muted">{manifest ? `Scanning exactly what ${manifest.name} lists. Members missing from the org are reported in the results.` : 'Only unmanaged code is read (no namespace).'} Code is written to a temporary folder for the scan and deleted afterwards.</p>
            </div>
          )}
          <div className="field mt">
            <label>3. Report findings of priority</label>
            <select className="select" value={minPriority} onChange={(e) => setMinPriority(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>{p === 5 ? 'All priorities (1–5)' : `${p} (${PRIORITY[p]}) and above`}</option>)}
            </select>
          </div>
        </Card>
      </div>

      <div className="runbar">
        <IconTile icon="code" hue="violet" size={36} />
        <div className="grow small">
          <b>{cats.length + (ruleset ? 1 : 0)} ruleset{cats.length + (ruleset ? 1 : 0) === 1 ? '' : 's'}</b> · {source === 'upload' ? `${files.length} file(s)` : org ? `code from ${org}${manifest ? ` scoped by ${manifest.name}` : ''}` : 'no org selected'}
          {busy && <div className="muted">Running PMD… large orgs can take a minute or two.</div>}
        </div>
        {run && <ShowResult runId={run.id} />}
        <Button variant="primary" icon="play" loading={busy} disabled={!canRun} onClick={start}>Run scan</Button>
      </div>

      {run && <div className="mt"><PmdResults run={run} /></div>}
    </>
  );
}
