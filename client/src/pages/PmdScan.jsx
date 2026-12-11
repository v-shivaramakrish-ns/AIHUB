import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, download, readFile, fmtDate, navigate, orgFacts, orgLabel, useDismiss, useJob } from '../lib.js';
import { Attention, Button, Card, Donut, DonutLegend, Dropzone, Empty, Facts, Icon, IconTile, Loading, Num, OrgSelect, SearchBox, SharePointMark, Tabs, matches, ReportHero } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import ReportActions, { ShowResult } from '../components/ReportActions.jsx';
import JobPath from '../components/JobPath.jsx';
import Pal from '../components/Pal.jsx';
import CodeDiff from '../components/CodeDiff.jsx';
import DeployToOrg from '../components/DeployToOrg.jsx';
import './tools.css';

const PRIORITY = { 1: 'High', 2: 'Medium high', 3: 'Medium', 4: 'Medium low', 5: 'Low' };
const P_HUE = { 1: 'rose', 2: 'amber', 3: 'amber', 4: 'blue', 5: 'slate' };
const P_HEX = { 1: 'DC2626', 2: 'EA580C', 3: 'CA8A04', 4: '4F6BED', 5: '868E96' };
const CODE_ACCEPT = '.cls,.trigger,.page,.component,.js,.html,.zip';
const STD_ACCEPT = '.docx,.pdf,.txt,.md,.xlsx';
const FIX_KEY = (id) => `stratos.codefix.${id}`;
const PREVIEW = {
  id: 'preview', title: 'Ready when you are', status: 'idle', createdAt: null,
  steps: [['collect', 'Collect the code'], ['pmd', 'Check with PMD'], ['stratos', 'Check limits, practices, naming and spacing']].map(([id, label]) => ({ id, label, status: 'pending' })),
};
const viewFile = (run, file, line) => navigate(`/review/${run.id}/${encodeURIComponent(file)}${line ? `/${line}` : ''}`);

function b64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Offers the fix, follows the fix job, then shows old against new for every file with copy, export and deploy. */
function FixPanel({ run, onRun }) {
  const { toast } = useApp();
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [maxPriority, setMaxPriority] = useState(5);
  const [openFile, setOpenFile] = useState(null);
  const [fq, setFq] = useState('');
  const [fstat, setFstat] = useState('');
  const [fresh, setFresh] = useState(false);
  const fixes = run.fixes;
  const fixed = fixes ? fixes.files.filter((x) => x.status === 'fixed') : [];
  const filesWithFindings = useMemo(() => new Set(run.rows.filter((r) => r.priority <= maxPriority).map((r) => r.file)).size, [run, maxPriority]);

  useEffect(() => {
    const id = localStorage.getItem(FIX_KEY(run.id));
    if (id) api.get(`/api/jobs/${id}`).then(setJob).catch(() => localStorage.removeItem(FIX_KEY(run.id)));
  }, [run.id]);
  useEffect(() => {
    if (!job) return undefined;
    if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') {
      localStorage.removeItem(FIX_KEY(run.id));
      // `fresh` makes the new fixes scroll into view, but only when a fix has just finished, not when an old review is opened.
      if (job.status === 'done') api.get(`/api/runs/${run.id}`).then((r) => { setFresh(true); onRun(r); setJob(null); }).catch(() => {});
      return undefined;
    }
    const t = setTimeout(() => api.get(`/api/jobs/${job.id}`).then(setJob).catch(() => {}), 2500);
    return () => clearTimeout(t);
  }, [job]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setBusy(true);
    try {
      const j = await api.post('/api/tools/pmd/fix', { runId: run.id, maxPriority });
      localStorage.setItem(FIX_KEY(run.id), j.id);
      setJob(j);
      toast('Fixing started. It keeps running on the server and you get a notification when the fixes are ready.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const zip = async () => {
    try { const r = await api.get(`/api/tools/pmd/fixes/${run.id}/zip`); const url = URL.createObjectURL(b64ToBlob(r.base64, 'application/zip')); Object.assign(document.createElement('a'), { href: url, download: r.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 1500); } catch (e) { toast(e.message, 'bad'); }
  };
  const copy = (text) => navigator.clipboard.writeText(text).then(() => toast('Copied. Paste it in your IDE.', 'ok'), () => toast('The browser blocked the clipboard', 'bad'));

  if (job && ['running', 'waiting'].includes(job.status)) {
    const step = job.steps.find((s) => s.status === 'running') || job.steps[0];
    return (
      <Card title="Fixing your code" subtitle={job.waiting || 'AI fixes one file at a time without changing what the code does'}>
        <div className="row" style={{ gap: 12 }}>
          <span className="spin" />
          <div className="grow small"><b>{step.label}</b><div className="muted">{step.detail || 'Starting'}</div></div>
          <Button size="sm" icon="x" onClick={() => api.post(`/api/jobs/${job.id}/cancel`).then(setJob)}>Stop</Button>
        </div>
        {step.progress != null && <div className="bar mt"><i style={{ width: `${step.progress}%`, background: 'var(--accent)', transition: 'width .6s' }} /></div>}
      </Card>
    );
  }
  if (!fixes) {
    if (!run.rows.length) return null;
    return (
      <div className="gate-card hue-violet fix-offer">
        <IconTile icon="wrench" hue="violet" size={52} />
        <div className="grow">
          <h3>Do you want Stratos to fix these issues?</h3>
          <p>AI fixes each file without changing what it does: same behaviour, same signatures, comments and feature headers kept{run.standards ? `, following ${run.standards.name}` : ''}. You then see old against new for every file, and decide what to copy, export or deploy.</p>
          {!run.fixable && <p className="small" style={{ color: 'var(--warn)' }}>This review ran before fixes existed, so its code was not kept. Run it again to fix.</p>}
        </div>
        <div className="col" style={{ gap: 8, minWidth: 200 }}>
          <select className="select" value={maxPriority} onChange={(e) => setMaxPriority(Number(e.target.value))}>
            {[5, 4, 3, 2, 1].map((p) => <option key={p} value={p}>{p === 5 ? 'Fix all priorities' : `Fix priority 1 to ${p}`}</option>)}
          </select>
          <Button variant="primary" icon="sparkles" loading={busy} disabled={!run.fixable} onClick={start}>Yes, fix {Math.min(30, filesWithFindings)} file(s)</Button>
          {filesWithFindings > 30 && <span className="small muted">The first 30 files; run again for the rest.</span>}
        </div>
      </div>
    );
  }
  const deployFiles = fixed.map((x) => ({ path: x.file, content: x.after }));
  const fixList = fixes.files.filter((x) => (!fstat || x.status === fstat) && matches(fq, x.file, (x.changes || []).join(' ')));
  return (
    <Reveal active={fresh} watch={fixes.at}>
    <Card title={`Fixed code (${fixed.length} of ${fixes.files.length} file(s))`} subtitle={`Fixed ${fmtDate(fixes.at)}. Review old against new before you use it`} actions={<>
      <Button size="sm" icon="download" disabled={!fixed.length} onClick={zip}>Export fixed files (.zip)</Button>
      <DeployToOrg files={deployFiles} label={`Code review fixes (${fixed.length} file(s))`} sourceRunId={run.id} />
      <Button size="sm" variant="ghost" icon="refresh" loading={busy} onClick={start}>Fix again</Button>
    </>}>
      <div className="col" style={{ gap: 10 }}>
        <div className="list-tools" style={{ marginBottom: 0 }}>
          <SearchBox value={fq} onChange={setFq} placeholder="Search fixed files" width={260} shown={fixList.length} total={fixes.files.length} />
          <select className="select" value={fstat} onChange={(e) => setFstat(e.target.value)} style={{ width: 160 }}>
            <option value="">All results</option><option value="fixed">Fixed</option><option value="unchanged">No change needed</option><option value="failed">Not fixed</option>
          </select>
        </div>
        {!fixList.length && <Empty icon="search" title="Nothing matches" />}
        {fixList.map((x) => {
          const isOpen = openFile === x.file || (openFile == null && x === fixed[0]);
          return (
            <div key={x.file} className={`fix-file ${x.status}`}>
              <div className="row fix-file-head" onClick={() => setOpenFile(isOpen ? '' : x.file)}>
                <Icon name={isOpen ? 'chevDown' : 'chevRight'} size={15} />
                <span className="mono small grow break">{x.file}</span>
                {x.check && <span className="small muted" title="Stratos rules, priority 1 to 3">{x.check.before} → {x.check.after} issue(s)</span>}
                <span className={`pill small ${x.status === 'fixed' ? 'hue-green' : x.status === 'failed' ? 'hue-rose' : ''}`}>{x.status === 'fixed' ? `Fixed · ${x.findings} finding(s)` : x.status === 'failed' ? 'Not fixed' : 'No change needed'}</span>
                <Button size="sm" variant="ghost" icon="eye" title="See the issues in this file" onClick={(e) => { e.stopPropagation(); viewFile(run, x.file); }}>Issues</Button>
                {x.status === 'fixed' && <>
                  <Button size="sm" variant="ghost" icon="copy" onClick={(e) => { e.stopPropagation(); copy(x.after); }}>Copy</Button>
                  <Button size="sm" variant="ghost" icon="download" onClick={(e) => { e.stopPropagation(); download(x.file.split('/').pop(), x.after); }} />
                </>}
              </div>
              {isOpen && (
                <div className="fix-file-body">
                  {x.error && <p className="small" style={{ color: 'var(--bad)' }}>{x.error}</p>}
                  {(x.changes || []).length > 0 && <ul className="steps">{x.changes.map((c) => <li key={c} className="small"><Icon name="check" size={13} /> {c}</li>)}</ul>}
                  {(x.notFixed || []).length > 0 && <ul className="steps">{x.notFixed.map((c) => <li key={c} className="small"><Icon name="alert" size={13} /> Not fixed: {c}</li>)}</ul>}
                  {x.status === 'fixed' && <CodeDiff before={x.before} after={x.after} labels={['Old', 'New']} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
    </Reveal>
  );
}

export function PmdResults({ run: initial }) {
  const { setAiContext, askAi } = useApp();
  const [run, setRun] = useState(initial);
  useEffect(() => setRun(initial), [initial]);
  const s = run.summary;
  const [prio, setPrio] = useState(0);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(300);
  useEffect(() => {
    setAiContext(`Code review of ${run.source}: ${s.total} findings in ${s.filesScanned} files, quality gate ${s.gate}. Top rules: ${s.topRules.slice(0, 8).map((r) => `${r.rule} (${r.count}, P${r.priority})`).join(', ')}.`);
    return () => setAiContext(null);
  }, [run, s, setAiContext]);
  const [fq, setFq] = useState('');
  const [rq, setRq] = useState('');
  const [allFiles, setAllFiles] = useState(false);
  const [allRules, setAllRules] = useState(false);
  const rows = useMemo(() => run.rows.filter((r) => (!prio || r.priority === prio) && matches(q, r.file, r.rule, r.message, r.ruleset, r.line)), [run, prio, q]);
  const high = s.byPriority[1] + s.byPriority[2];
  // Every class or file with findings, worst first, and every rule that fired. Built here so they can be searched.
  const fileList = useMemo(() => {
    const m = new Map();
    for (const r of run.rows) {
      const f = m.get(r.file) || { file: r.file, count: 0, high: 0, by: [0, 0, 0, 0, 0, 0], first: r.line };
      f.count += 1; f.by[r.priority] += 1; if (r.priority <= 2) f.high += 1; f.first = Math.min(f.first, r.line);
      m.set(r.file, f);
    }
    return [...m.values()].sort((a, b) => b.high - a.high || b.count - a.count || a.file.localeCompare(b.file));
  }, [run]);
  const ruleList = useMemo(() => {
    const m = new Map();
    for (const r of run.rows) {
      const x = m.get(r.rule) || { rule: r.rule, ruleset: r.ruleset, priority: r.priority, url: r.url, count: 0 };
      x.count += 1; x.priority = Math.min(x.priority, r.priority); m.set(r.rule, x);
    }
    return [...m.values()].sort((a, b) => a.priority - b.priority || b.count - a.count);
  }, [run]);
  const show = (p) => { setPrio(p); setQ(''); setTimeout(() => document.getElementById('findings')?.scrollIntoView({ behavior: 'smooth' }), 30); };
  const filesShown = fileList.filter((f) => matches(fq, f.file));
  const rulesShown = ruleList.filter((r) => matches(rq, r.rule, r.ruleset));
  const maxRule = Math.max(1, ...ruleList.map((r) => r.count));

  const segs = [1, 2, 3, 4, 5].map((p) => ({ label: `P${p} ${PRIORITY[p]}`, value: s.byPriority[p], color: P_HEX[p] }));
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <ReportHero
        title={run.title}
        actions={<ReportActions run={run} />}
        chart={<Donut value={s.score} label="code health" size={170} segments={segs} />}
        verdict={{ tone: s.gate === 'passed' ? 'ok' : 'bad', icon: s.gate === 'passed' ? 'checkCircle' : 'xCircle', text: `Quality gate ${s.gate}` }}
        legend={<DonutLegend segments={segs} />}
        facts={<Facts items={[
          { label: 'Rules used', value: run.ruleset },
          { label: 'PMD version', value: run.pmdVersion },
          { label: 'Project standards', value: run.standards ? run.standards.name : '' },
          ...orgFacts(run.org),
          { label: 'Run on', value: fmtDate(run.createdAt) },
          { label: 'Took', value: `${(run.durationMs / 1000).toFixed(1)} s` },
        ]} />}
      >
        <div className="col" style={{ gap: 6 }}>
          <div className="small muted">Clean files</div>
          <div style={{ fontSize: 26, fontWeight: 800 }}><Num value={Math.max(0, s.filesScanned - s.filesWithIssues)} /> <span className="small muted">of {s.filesScanned}</span></div>
          <div className="bar"><i style={{ width: `${s.filesScanned ? ((s.filesScanned - s.filesWithIssues) / s.filesScanned) * 100 : 0}%`, background: 'var(--ok)', transition: 'width 1s' }} /></div>
        </div>
      </ReportHero>
      <Attention okText={s.total ? `Quality gate passed. ${s.total} lower-priority finding(s) remain, none of them high.` : 'Quality gate passed. No findings.'}
        items={[
          s.gate !== 'passed' && { tone: 'bad', text: `Quality gate failed: ${high} high or medium-high issue(s) in ${fileList.filter((f) => f.high).length} file(s). Fix these before release.`, action: { label: 'Show them', onClick: () => show(s.byPriority[1] ? 1 : 2) } },
          s.gate === 'passed' && s.byPriority[3] > 0 && { tone: 'warn', text: `${s.byPriority[3]} medium-priority finding(s) are worth a look.`, action: { label: 'Show them', onClick: () => show(3) } },
          run.fixes && run.fixes.files.some((x) => x.status === 'failed') && { tone: 'warn', text: `${run.fixes.files.filter((x) => x.status === 'failed').length} file(s) could not be fixed automatically. Open them to fix by hand.` },
          run.errors && run.errors.length > 0 && { tone: 'warn', text: `${run.errors.length} processing note(s): some files or rules could not be checked. See the notes at the bottom.` },
        ]} />

      <div className="grid g4">
        {[['Files scanned', s.filesScanned, 'file', 'blue', `${s.filesWithIssues} with findings`], ['Findings', s.total, 'alert', 'amber', `priority ${run.minPriority} and above`], ['High / medium-high', high, 'xCircle', 'rose', high ? 'fix before release' : 'none, great'], ['Code health', s.score, 'activity', 'green', 'weighted by priority']].map(([l, v, ic, hue, foot]) => (
          <div key={l} className={`kpi hue-${hue}`}><div className="top"><IconTile icon={ic} hue={hue} size={34} /><span className="lbl">{l}</span></div><div className="val"><Num value={v} suffix={l === 'Code health' ? '%' : ''} /></div><div className="foot">{foot}</div></div>
        ))}
      </div>

      <FixPanel run={run} onRun={setRun} />

      <div className="grid g2">
        <Card title="By priority" subtitle="Click to filter the findings below">
          {[1, 2, 3, 4, 5].map((p) => (
            <div key={p} className={`hbar hue-${P_HUE[p]}`} style={{ cursor: 'pointer', opacity: prio && prio !== p ? 0.5 : 1 }} onClick={() => setPrio(prio === p ? 0 : p)}>
              <span className="row" style={{ gap: 8 }}><span className={`prio p${p}`}>{p}</span>{PRIORITY[p]}</span>
              <span className="track"><i style={{ width: `${s.total ? (s.byPriority[p] / s.total) * 100 : 0}%` }} /></span>
              <span className="n">{s.byPriority[p]}</span>
            </div>
          ))}
          {s.byCategory.length > 0 && <div className="row wrap mt">{s.byCategory.map((c) => <span key={c.name} className="pill" style={{ cursor: 'pointer' }} onClick={() => setQ(c.name)}>{c.name} · {c.count}</span>)}</div>}
        </Card>
        <Card title={`Rules that fired (${ruleList.length})`} subtitle="Most important first. Click a rule to list where it breaks" actions={ruleList.length > 5 ? <SearchBox value={rq} onChange={setRq} placeholder="Search rules" width={190} shown={rulesShown.length} total={ruleList.length} /> : null}>
          {ruleList.length ? (allRules || rq ? rulesShown : rulesShown.slice(0, 10)).map((r) => (
            <div key={r.rule} className={`hbar stack hue-${P_HUE[r.priority]}`}>
              <span className="hb-name"><span className={`prio p${r.priority}`} title={PRIORITY[r.priority]}>{r.priority}</span>
                <a href="#findings" onClick={(e) => { e.preventDefault(); setQ(r.rule); setPrio(0); document.getElementById('findings')?.scrollIntoView({ behavior: 'smooth' }); }} title="Show where this rule breaks">{r.rule}</a>
                {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="small" title="About this rule"><Icon name="external" size={12} /></a>}
                <button className="btn ghost sm" title="Explain this rule with AI" onClick={() => askAi(`Explain the Salesforce code review rule ${r.rule} (${r.ruleset}). Why it matters and how to fix it, with a short before/after example.`)}><Icon name="sparkles" size={13} /></button>
              </span>
              <span className="n">{r.count}</span>
              <span className="track"><i style={{ width: `${(r.count / maxRule) * 100}%` }} /></span>
            </div>
          )) : <Empty icon="checkCircle" title="No findings" text="Every scanned file passed the selected rules." />}
          {ruleList.length > 10 && !rq && <div className="row mt" style={{ justifyContent: 'center' }}><Button size="sm" onClick={() => setAllRules(!allRules)}>{allRules ? 'Show the top 10' : `Show all ${ruleList.length} rules`}</Button></div>}
          {rq && !rulesShown.length && <Empty icon="search" title="No rule matches" />}
        </Card>
      </div>
      {fileList.length > 0 && (
        <Card title={`Classes and files with issues (${fileList.length})`} subtitle="Open one to see its code with every broken line highlighted"
          actions={<SearchBox value={fq} onChange={setFq} placeholder="Search classes and files" width={260} shown={filesShown.length} total={fileList.length} />}>
          {!filesShown.length ? <Empty icon="search" title="No file matches" /> : (
            <div className="file-list">
              {(allFiles || fq ? filesShown : filesShown.slice(0, 40)).map((f) => (
                <div key={f.file} className={`file-row ${f.high ? 'bad' : f.by[3] ? 'warn' : ''}`} role="button" tabIndex={0} onClick={() => viewFile(run, f.file, f.first)} onKeyDown={(e) => e.key === 'Enter' && viewFile(run, f.file, f.first)}>
                  <div style={{ minWidth: 0 }}>
                    <div className="name mono small">{f.file.split('/').pop()}</div>
                    <div className="faint small break">{f.file}</div>
                  </div>
                  <div className="dots">{[1, 2, 3, 4, 5].filter((p) => f.by[p]).map((p) => <span key={p} className={`prio p${p}`} title={`${f.by[p]} of priority ${p} (${PRIORITY[p]})`} style={{ width: 'auto', padding: '0 7px', minWidth: 24 }}>{f.by[p]}</span>)}</div>
                  <span className="row small muted" style={{ gap: 4 }}>{f.count} issue{f.count === 1 ? '' : 's'} <Icon name="chevRight" size={15} /></span>
                </div>
              ))}
            </div>
          )}
          {!fq && filesShown.length > 40 && <div className="row mt" style={{ justifyContent: 'center' }}><Button size="sm" onClick={() => setAllFiles(!allFiles)}>{allFiles ? 'Show the worst 40' : `Show all ${filesShown.length} files`}</Button></div>}
        </Card>
      )}
      <div id="findings" style={{ scrollMarginTop: 80 }} />
      <Card title={`Findings (${rows.length})`} actions={<>
        {prio ? <Button size="sm" onClick={() => setPrio(0)} icon="x">Priority {prio}</Button> : null}
        <SearchBox value={q} onChange={setQ} placeholder="Search file, rule, category or message" width={300} shown={rows.length} total={run.rows.length} />
      </>}>
        {!rows.length ? <Empty icon="search" title="Nothing matches" /> : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Priority</th><th>File</th><th>Line</th><th>Rule</th><th>Message</th></tr></thead>
              <tbody>
                {rows.slice(0, limit).map((r, i) => (
                  <tr key={i} className={r.priority <= 2 ? 'row-bad' : r.priority === 3 ? 'row-warn' : ''} style={{ cursor: 'pointer' }} onClick={() => viewFile(run, r.file, r.line)} title="Open the code at this line">
                    <td><span className={`prio p${r.priority}`} title={PRIORITY[r.priority]}>{r.priority}</span></td>
                    <td className="mono small break"><a className="code-link" href={`#/review/${run.id}/${encodeURIComponent(r.file)}/${r.line}`} onClick={(e) => e.stopPropagation()} title="Open the code with this line highlighted">{r.file}</a></td>
                    <td className="small"><a className="code-link line" href={`#/review/${run.id}/${encodeURIComponent(r.file)}/${r.line}`} onClick={(e) => e.stopPropagation()} title="Open the code with this line highlighted">{r.line}</a></td>
                    <td className="small wrap-all">{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.rule}</a> : r.rule}<div className="faint">{r.ruleset}</div></td>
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
  const [cats, setCats] = useState(['stratos-limits', 'stratos-practices', 'stratos-naming', 'stratos-format', 'recommended']);
  const [ruleset, setRuleset] = useState(null);
  const [standards, setStandards] = useState(null);
  const [source, setSource] = useState('upload');
  const [files, setFiles] = useState([]);
  const [org, setOrg] = useState('');
  const [fromOrg, setFromOrg] = useState({ classes: true, triggers: true, pages: false, lwc: false, includeTests: false });
  const [manifest, setManifest] = useState(null);
  const [minPriority, setMinPriority] = useState(5);
  const [busy, setBusy] = useState('');
  const [run, setRun] = useState(null);
  const [fresh, setFresh] = useState(false);
  const [fileQ, setFileQ] = useState('');
  const [spData, setSpData] = useState(null);
  const [spOpen, setSpOpen] = useState(false);
  const [spFetching, setSpFetching] = useState(false);
  const spRef = useRef(null);
  useDismiss(spRef, spOpen, () => setSpOpen(false));
  const j = useJob('code-review');
  const job = fresh ? null : j.job;
  // The review runs on the server. Leave the page and come back, and the newest review is still here, running or done.
  useEffect(() => {
    setRun(null);
    if (job && job.runId) api.get(`/api/runs/${job.runId}`).then(setRun).catch(() => setRun(null));
  }, [job && job.runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const showForm = !job || (!j.live && !run && job.status !== 'done');

  useEffect(() => { api.get('/api/tools/pmd/status').then(setStatus).catch((e) => setStatus({ error: e.message })); }, []);

  const addFiles = (list) => setFiles((f) => [...f, ...list.filter((n) => !f.some((x) => x.name === n.name))]);
  // The PMD ruleset can come from a SharePoint folder connected for PMD rulesets (the newest ruleset in it is read).
  const rulesetFolders = [...(spData?.folders || [])].filter((f) => f.purpose === 'pmd').sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const toggleSpRuleset = () => {
    setSpOpen((o) => !o);
    api.get('/api/sharepoint?scan=0').then(setSpData).catch((e) => setSpData({ available: false, folders: [], reason: e.message }));
  };
  const fromSharePoint = async (f) => {
    setSpOpen(false);
    setSpFetching(true);
    try {
      const r = await api.post('/api/sharepoint/ruleset', { folderId: f.id });
      const bytes = Uint8Array.from(atob(r.content), (c) => c.charCodeAt(0));
      setRuleset(new File([bytes], r.name, { type: 'application/xml' }));
      toast(`Ruleset ${r.name} loaded from ${f.name}`, 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setSpFetching(false); }
  };
  const toggleCat = (id) => setCats((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const stratos = (status?.categories || []).filter((c) => c.stratos);
  const pmdCats = (status?.categories || []).filter((c) => !c.stratos);
  const pmdReady = !!(status && status.ready);
  const usable = cats.filter((id) => stratos.some((c) => c.id === id) || pmdReady);
  const canRun = status && (source === 'upload' ? files.length : org) && (usable.length || (pmdReady && ruleset));

  const start = async () => {
    setBusy('start');
    try {
      const body = { categories: usable, minPriority };
      if (ruleset && pmdReady) body.ruleset = await readFile(ruleset);
      if (standards) body.standards = await readFile(standards);
      if (source === 'upload') body.files = await Promise.all(files.map(readFile));
      else {
        body.org = org; body.fromOrg = fromOrg;
        if (manifest) body.manifest = await readFile(manifest);
      }
      await j.start('/api/tools/pmd/run', body);
      setFresh(false);
      toast('Code review started. It keeps running on the server: open any other page and come back, or watch it under Activity.', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const act = (k, fn) => async () => { setBusy(k); try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>Code review</h1>
          <p>Finds PMD issues and anything that breaks Salesforce best practice: SOQL and DML in loops and other governor limit risks, hardcoded ids, missing sharing, naming conventions and spacing. Add your project&apos;s standards and Stratos follows them too. It shows the issues first, then fixes them with AI if you say so, shows old against new, and lets you copy, export or deploy the fixed code.</p>
        </div>
        <div className="row">
          {job && !j.live && <Button variant="primary" icon="arrowLeft" onClick={() => { setFresh(true); setRun(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>New review</Button>}
          {run && <ShowResult runId={run.id} label="Summary" />}
          {status && status.pmd && <span className="pill hue-green"><Icon name="checkCircle" size={14} />PMD {status.pmd.version} · Java {status.java ? status.java.version : '?'}</span>}
        </div>
        <Pal name="codey" size={124} className="head-pal" />
      </div>

      <JobPath job={job || PREVIEW} goal="Review finished" busy={busy}
        onCancel={job && act('cancel', j.cancel)} onRetry={job && act('retry', j.retry)} onNew={job && (() => { setFresh(true); setRun(null); })} />
      {j.error && !job && <p className="small" style={{ color: 'var(--bad)' }}>{j.error}</p>}

      {showForm && <>
      {!status ? <Loading text="Looking for PMD and Java…" /> : !status.ready && (
        <div className="gate-card hue-amber" style={{ marginBottom: 'var(--gap)' }}>
          <IconTile icon="plug" hue="amber" size={52} />
          <div className="grow">
            <h3>{!status.pmd && !status.java ? 'PMD and Java are not connected on this computer' : !status.pmd ? 'PMD is not connected on this computer' : 'Java is not connected on this computer'}</h3>
            <p>The Stratos rules for governor limits, best practices, naming and spacing still run. The PMD rules switch on once PMD and Java are connected; Connections lists the exact steps for this computer.</p>
          </div>
          <a className="btn" href="#/connections"><Icon name="plug" size={16} />Connect in Connections</a>
        </div>
      )}

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="1. What to check" subtitle="Built-in Stratos rules, PMD rules, your PMD ruleset and your project standards">
          <div className="small muted" style={{ marginBottom: 6 }}>Stratos rules</div>
          <div className="opt-grid">
            {stratos.map((c) => (
              <label key={c.id} className={`opt ${cats.includes(c.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={cats.includes(c.id)} onChange={() => toggleCat(c.id)} />
                <span>{c.label}<div className="faint small">{c.language}</div></span>
              </label>
            ))}
          </div>
          <div className="small muted mt" style={{ marginBottom: 6 }}>PMD rules{pmdReady ? '' : ' (connect PMD to use them)'}</div>
          <div className="opt-grid" style={pmdReady ? undefined : { opacity: 0.5, pointerEvents: 'none' }}>
            {pmdCats.map((c) => (
              <label key={c.id} className={`opt ${cats.includes(c.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={cats.includes(c.id)} onChange={() => toggleCat(c.id)} />
                <span>{c.label}<div className="faint small">{c.language}</div></span>
              </label>
            ))}
          </div>
          <div className="grid g2 mt">
            <div>
              <Dropzone accept=".xml" file={ruleset} onFile={setRuleset} title="Your PMD ruleset (optional)" hint="PMD 7 ruleset XML, e.g. pmd-ruleset.xml" />
              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                <span className="sp-pick" ref={spRef}>
                  <Button size="sm" disabled={!pmdReady || spFetching} aria-haspopup="menu" aria-expanded={spOpen} title={pmdReady ? 'Read the newest ruleset from a SharePoint folder' : 'Connect PMD first'} onClick={toggleSpRuleset}>
                    {spFetching ? <span className="spin" /> : <SharePointMark size={15} />}SharePoint ruleset<Icon name="chevDown" size={13} />
                  </Button>
                  {spOpen && (
                    <div className="export-menu sp-menu" role="menu">
                      {!spData ? <div className="sp-menu-note"><span className="spin" /> Looking at your folders…</div>
                        : !spData.available ? <div className="sp-menu-note">{spData.reason || 'SharePoint folders are not available here.'}</div>
                          : !rulesetFolders.length ? (
                            <div className="sp-menu-note">No folder is connected for PMD rulesets yet.<button type="button" className="sp-menu-link" onClick={() => navigate('/connections')}>Connect a folder</button></div>
                          ) : rulesetFolders.map((f) => (
                            <button key={f.id} type="button" role="menuitem" className="menu-item" disabled={!f.ok} title={f.ok ? `Use the newest ruleset in ${f.name}` : f.reason} onClick={() => fromSharePoint(f)}>
                              <SharePointMark size={15} /><span className="grow wrap-all">{f.name}</span>{!f.ok && <span className="faint small">Not ready</span>}
                            </button>
                          ))}
                    </div>
                  )}
                </span>
                {ruleset && <Button size="sm" variant="ghost" icon="x" onClick={() => setRuleset(null)}>Remove ruleset</Button>}
              </div>
            </div>
            <div>
              <Dropzone accept={STD_ACCEPT} file={standards} onFile={setStandards} title="Project standards (optional)" hint="Your coding template: Word, PDF, Excel, text or markdown. AI follows it when fixing" />
              {standards && <Button size="sm" variant="ghost" icon="x" onClick={() => setStandards(null)} style={{ marginTop: 6 }}>Remove standards</Button>}
            </div>
          </div>
        </Card>

        <Card title="2. Code to review" actions={<Tabs value={source} onChange={setSource} tabs={[{ id: 'upload', label: 'Upload', icon: 'upload' }, { id: 'org', label: 'From org', icon: 'cloud' }]} />}>
          {source === 'upload' ? (
            <>
              <Dropzone multiple accept={CODE_ACCEPT} files={files} onFiles={addFiles} title="Drop Apex, trigger, Visualforce or LWC files" hint="Or a .zip of your force-app folder or a retrieved package" />
              {files.length > 0 && (
                <div className="mt">
                  {files.length > 5 && <div className="list-tools"><SearchBox value={fileQ} onChange={setFileQ} placeholder="Search the files you added" width={260} shown={files.filter((f) => matches(fileQ, f.name)).length} total={files.length} /></div>}
                  <div style={{ maxHeight: 180, overflow: 'auto' }}>
                  {files.filter((f) => matches(fileQ, f.name)).map((f) => (
                    <div key={f.name} className="row small" style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                      <Icon name={/\.zip$/i.test(f.name) ? 'layers' : 'code'} size={14} /><span className="grow mono">{f.name}</span><span className="faint">{(f.size / 1024).toFixed(1)} KB</span>
                      <button className="btn ghost sm" onClick={() => setFiles((x) => x.filter((y) => y !== f))}><Icon name="x" size={13} /></button>
                    </div>
                  ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="col">
              <OrgSelect value={org} onChange={setOrg} label="Org" />
              <Dropzone accept=".xml" file={manifest} onFile={setManifest} title="Scope with a package.xml (optional)" hint="Only the ApexClass, ApexTrigger, ApexPage and LightningComponentBundle members listed are reviewed" />
              {manifest && <Button size="sm" variant="ghost" icon="x" onClick={() => setManifest(null)} style={{ alignSelf: 'flex-start' }}>Remove package.xml</Button>}
              <div className="opt-grid" style={manifest ? { opacity: 0.5, pointerEvents: 'none' } : undefined} title={manifest ? 'The package.xml decides what is reviewed' : undefined}>
                {[['classes', 'Apex classes'], ['triggers', 'Apex triggers'], ['pages', 'Visualforce pages'], ['lwc', 'LWC JavaScript'], ['includeTests', 'Include test classes']].map(([k, l]) => (
                  <label key={k} className={`opt ${fromOrg[k] ? 'on' : ''}`}><input type="checkbox" checked={fromOrg[k]} onChange={(e) => setFromOrg({ ...fromOrg, [k]: e.target.checked })} />{l}</label>
                ))}
              </div>
              <p className="small muted">{manifest ? `Reviewing exactly what ${manifest.name} lists. Members missing from the org are reported in the results.` : 'Only unmanaged code is read (no namespace).'} Files with findings are kept with the review so they can be fixed.</p>
            </div>
          )}
          <div className="field mt">
            <label>3. Report issues of priority</label>
            <select className="select" value={minPriority} onChange={(e) => setMinPriority(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>{p === 5 ? 'All priorities (1–5)' : `${p} (${PRIORITY[p]}) and above`}</option>)}
            </select>
          </div>
        </Card>
      </div>

      <div className="runbar">
        <IconTile icon="code" hue="violet" size={36} />
        <div className="grow small">
          <b>{usable.length + (ruleset && pmdReady ? 1 : 0)} rule set{usable.length + (ruleset && pmdReady ? 1 : 0) === 1 ? '' : 's'}{standards ? ' + your standards' : ''}</b> · {source === 'upload' ? `${files.length} file(s)` : org ? `code from ${org}${manifest ? ` scoped by ${manifest.name}` : ''}` : 'no org selected'}
          <div className="muted">It runs on the server, so you can open other pages while it works. You are notified when it is done.</div>
        </div>
        <Button variant="primary" icon="play" loading={busy === 'start'} disabled={!canRun} onClick={start}>Review code</Button>
      </div>
      </>}

      {run && <Reveal className="mt" watch={run.id}><PmdResults run={run} /></Reveal>}
      {job && job.status === 'done' && job.runId && !run && <Loading text="Opening the results…" />}
    </>
  );
}
