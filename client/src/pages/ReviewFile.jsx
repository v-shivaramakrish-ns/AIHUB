import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, navigate } from '../lib.js';
import { Button, Card, Empty, Icon, IconTile, Loading, SearchBox, Tabs, matches } from '../ui.jsx';
import CodeDiff from '../components/CodeDiff.jsx';
import './tools.css';

const PRIORITY = { 1: 'High', 2: 'Medium high', 3: 'Medium', 4: 'Medium low', 5: 'Low' };
const P_HEX = { 1: '#DC2626', 2: '#EA580C', 3: '#CA8A04', 4: '#4F6BED', 5: '#868E96' };

/** Goes back to where the person came from (the results), or to the Code review page when opened in a new tab. */
export function goBack(fallback = '/practices/pmd') {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback);
}

/**
 * One class or file from a code review: its source with every line that breaks a rule highlighted, the message under
 * the line, and a searchable list of the issues on the right. The route is #/review/<runId>/<file>[/<line>].
 */
export default function ReviewFile({ runId, file, line }) {
  const { toast } = useApp();
  const [run, setRun] = useState(null);
  const [src, setSrc] = useState(null); // { content } | { error }
  const [tab, setTab] = useState('code');
  const [q, setQ] = useState('');
  const [prio, setPrio] = useState(0);
  const [sel, setSel] = useState(-1);
  const refs = useRef({});

  useEffect(() => {
    setRun(null);
    api.get(`/api/runs/${runId}`).then(setRun).catch((e) => { toast(e.message, 'bad'); setRun(false); });
  }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const impact = !!(run && run.kind === 'impact');
  // Deployments and deployment gates: the failing components, with the code that was sent kept with the run.
  const deploy = !!(run && (run.kind === 'org-deploy' || run.kind === 'gate'));
  const PN = impact ? { 2: 'High impact', 3: 'Medium impact', 5: 'Low impact' } : PRIORITY;
  useEffect(() => {
    setSrc(null); setTab('code'); setSel(-1); setQ(''); setPrio(0);
    if (!file || !run) return;
    if (run.kind === 'impact') {
      const i = file.indexOf(':');
      api.get(`/api/tools/impact/source?run=${encodeURIComponent(runId)}&type=${encodeURIComponent(file.slice(0, i))}&name=${encodeURIComponent(file.slice(i + 1))}`).then(setSrc).catch((e) => setSrc({ error: e.message }));
    } else if (deploy) {
      api.get(`/api/runs/${encodeURIComponent(runId)}/source?file=${encodeURIComponent(file)}`).then(setSrc).catch((e) => setSrc({ error: e.message }));
    } else {
      api.get(`/api/tools/pmd/source?run=${encodeURIComponent(runId)}&file=${encodeURIComponent(file)}`).then(setSrc).catch((e) => setSrc({ error: e.message }));
    }
  }, [runId, file, run && run.id, deploy]); // eslint-disable-line react-hooks/exhaustive-deps

  // The places to show: code review findings, the failing lines of a deployment, or the lines of one place that uses a component in an impact analysis.
  const allRows = useMemo(() => {
    if (!run) return [];
    if (deploy) {
      const fails = run.kind === 'gate' ? [...(run.validationFailures || []), ...(run.deployFailures || [])] : (run.failures || []);
      return fails.filter((f) => f.file && f.line).map((f) => ({ file: f.file, line: Number(f.line), priority: 1, rule: [f.type, f.name].filter(Boolean).join(' ') || 'Component error', ruleset: f.problemType || 'Deployment', message: f.problem || '' }));
    }
    if (run.kind !== 'impact') return run.rows || [];
    const LEVEL_P = { High: 2, Medium: 3, Low: 5 };
    const out = [];
    for (const r of run.references || []) {
      const comp = (run.components || [])[r.comp] || {};
      for (const l of r.lines || []) out.push({ file: `${r.refType}:${r.refName}`, line: l.line, priority: LEVEL_P[r.level] || 5, rule: `Uses ${comp.name || 'the component'}`, ruleset: r.category, message: l.snippet });
    }
    return out;
  }, [run, deploy]);
  const issues = useMemo(() => allRows.filter((r) => r.file === file).sort((a, b) => a.line - b.line || a.priority - b.priority), [allRows, file]);
  const shown = useMemo(() => issues.filter((r) => (!prio || r.priority === prio) && matches(q, r.rule, r.message, r.ruleset, r.line)), [issues, q, prio]);
  const lines = useMemo(() => (src && src.content != null ? src.content.replace(/\r\n?/g, '\n').split('\n') : []), [src]);
  const byLine = useMemo(() => {
    const m = new Map();
    for (const r of issues) {
      for (let n = r.line; n <= Math.max(r.line, r.endLine || r.line); n++) {
        if (!m.has(n)) m.set(n, []);
        m.get(n).push(r);
      }
    }
    return m;
  }, [issues]);
  const files = useMemo(() => {
    if (!run) return [];
    const c = new Map();
    for (const r of allRows) c.set(r.file, (c.get(r.file) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [run, allRows]);
  const fix = run && run.fixes ? run.fixes.files.find((x) => x.file === file && x.status === 'fixed') : null;

  const jump = (r) => {
    setSel(issues.indexOf(r));
    const el = refs.current[r.line];
    if (el) { setTab('code'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  };
  // Opened on a particular line (from the findings table): scroll to it once the code is on screen.
  useEffect(() => {
    if (!lines.length || !line) return;
    const t = setTimeout(() => { const el = refs.current[line]; if (el) el.scrollIntoView({ block: 'center' }); }, 60);
    const i = issues.findIndex((r) => r.line === line);
    if (i >= 0) setSel(i);
    return () => clearTimeout(t);
  }, [lines.length, line, issues]);

  const step = (d) => {
    if (!shown.length) return;
    const cur = shown.indexOf(issues[sel]);
    jump(shown[(cur + d + shown.length) % shown.length]);
  };
  const hue = (n) => { const l = byLine.get(n); return l ? P_HEX[Math.min(...l.map((r) => r.priority))] : null; };
  const counts = [1, 2, 3, 4, 5].map((p) => [p, issues.filter((r) => r.priority === p).length]).filter(([, n]) => n);
  const short = impact ? (file || '').slice((file || '').indexOf(':') + 1) : (file || '').split('/').pop();
  const shortOf = (f) => (impact ? f.slice(f.indexOf(':') + 1) : f.split('/').pop());

  if (run === false) return <Empty icon="xCircle" title="This review could not be opened" text="It may have been deleted." action={<Button onClick={() => goBack()}>Back</Button>} />;
  if (!run) return <Loading text="Opening the file…" />;

  return (
    <>
      <div className="back-bar">
        <Button icon="arrowLeft" onClick={() => goBack(`/history/${runId}`)}>Back to results</Button>
      </div>
      <div className="rf-head">
        <div className="rf-title">
          <IconTile icon="code" hue="violet" size={52} />
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{impact ? 'Impact analysis · where it is used' : deploy ? 'Deployment · failing lines in this file' : 'Code review · issues in this file'}</div>
            <h1 className="mono">{short}</h1>
            <p className="small muted mono" style={{ margin: 0, overflowWrap: 'anywhere' }}>{file}</p>
          </div>
        </div>
        <div className="rf-tools">
          {files.length > 1 && (
            <label className="rf-jump">
              <span>Jump to another file ({files.length})</span>
              <select className="select" value={file} onChange={(e) => navigate(`/review/${runId}/${encodeURIComponent(e.target.value)}`)}>
                {files.map(([f, n]) => <option key={f} value={f}>{shortOf(f)} ({n})</option>)}
              </select>
            </label>
          )}
          <div className="rf-pills">
            <span className="pill"><b>{issues.length}</b>&nbsp;{impact ? `use${issues.length === 1 ? '' : 's'}` : `issue${issues.length === 1 ? '' : 's'}`}</span>
            {impact && <span className="pill" title="The code is read from the org now. If it changed since the analysis, the lines may have moved.">live from the org</span>}
            {counts.map(([p, n]) => <span key={p} className="pill" style={{ borderColor: P_HEX[p], color: P_HEX[p] }}>{impact ? PN[p] : `P${p} ${PN[p]}`} · {n}</span>)}
          </div>
        </div>
      </div>

      <div className="rf-layout">
        <div className="col" style={{ gap: 10, minWidth: 0 }}>
          {fix && <Tabs value={tab} onChange={setTab} tabs={[{ id: 'code', label: 'Your code', icon: 'code' }, { id: 'fix', label: 'Old vs fixed by AI', icon: 'sparkles' }]} />}
          {tab === 'fix' && fix ? (
            <Card title="Old against new" subtitle={(fix.changes || []).slice(0, 2).join(' · ') || 'Review before you use it'}>
              <CodeDiff before={fix.before} after={fix.after} labels={['Old', 'New']} />
            </Card>
          ) : !src ? <Loading text="Reading the code…" /> : src.error ? (
            <Card><Empty icon="file" title={impact ? 'The code could not be read' : deploy ? 'The code is not stored for this run' : 'The code is not stored for this review'} text={impact ? `${src.error} The places are still listed on the right.` : deploy ? `${src.error} The failing lines are still listed on the right.` : `${src.error} The issues are still listed on the right. Run the review again to keep the code and see it highlighted.`} /></Card>
          ) : (
            <div className="rf-code">
              <div className="rf-scroll">
                {lines.map((text, i) => {
                  const n = i + 1;
                  const hits = byLine.get(n);
                  const color = hue(n);
                  const starts = hits ? hits.filter((r) => r.line === n) : [];
                  const isSel = sel >= 0 && issues[sel] && hits && hits.includes(issues[sel]);
                  return (
                    <div key={n}>
                      <div ref={(el) => { if (el) refs.current[n] = el; }} className={`rf-line ${hits ? 'hit' : ''} ${isSel ? 'focus' : ''}`} style={color ? { '--hit': color } : undefined}>
                        <span className="n">{n}</span><span className="c">{text || ' '}</span>
                      </div>
                      {starts.map((r, k) => (
                        <div key={k} className="rf-note" style={{ '--hit': P_HEX[r.priority] }}>
                          <span className={`prio p${r.priority}`} title={PN[r.priority]}>{r.priority}</span>
                          <span><b>{r.rule}</b> · {r.message}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="rf-sticky">
          <Card title={`${impact ? 'Uses' : 'Issues'} (${shown.length}${shown.length !== issues.length ? ` of ${issues.length}` : ''})`} subtitle="Click one to jump to the line"
            actions={<><Button size="sm" variant="ghost" icon="arrowLeft" title="Previous issue" onClick={() => step(-1)} /><Button size="sm" variant="ghost" icon="arrowRight" title="Next issue" onClick={() => step(1)} /></>}>
            <div className="list-tools">
              <SearchBox value={q} onChange={setQ} placeholder="Search rule, message or line" width={220} shown={shown.length} total={issues.length} />
              <select className="select" value={prio} onChange={(e) => setPrio(Number(e.target.value))} style={{ width: 130 }}>
                <option value={0}>All priorities</option>
                {[1, 2, 3, 4, 5].filter((p) => !impact || PN[p]).map((p) => <option key={p} value={p}>{impact ? PN[p] : `P${p} ${PN[p]}`}</option>)}
              </select>
            </div>
            {!shown.length ? <Empty icon="search" title={issues.length ? 'Nothing matches' : 'No issues in this file'} /> : (
              <div className="rf-issues">
                {shown.map((r, i) => (
                  <button key={i} className={`rf-issue ${issues[sel] === r ? 'on' : ''}`} style={{ '--hit': P_HEX[r.priority] }} onClick={() => jump(r)}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className={`prio p${r.priority}`} title={PN[r.priority]}>{r.priority}</span>
                      <b className="small grow wrap-all">{r.rule}</b>
                      <span className="l">Line {r.line}{r.endLine && r.endLine > r.line ? `–${r.endLine}` : ''}</span>
                    </div>
                    <div className="small" style={{ marginTop: 4 }}>{r.message}</div>
                    {r.url && <a className="small" href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>About this rule <Icon name="external" size={11} /></a>}
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
