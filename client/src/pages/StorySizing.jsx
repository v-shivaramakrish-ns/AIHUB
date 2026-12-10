import { Fragment, useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, readFile, fmtDate } from '../lib.js';
import { Button, Card, Dropzone, Empty, Icon, IconTile, Modal, SearchBox, matches } from '../ui.jsx';
import ReportActions from '../components/ReportActions.jsx';

const FIB = [1, 2, 3, 5, 8, 13, 21];
const PT_HUE = { 1: 'green', 2: 'green', 3: 'teal', 5: 'blue', 8: 'violet', 13: 'amber', 21: 'rose' };
const CONF_HUE = { High: 'green', Medium: 'amber', Low: 'rose' };
const TYPE_ICON = { Integration: 'plug', Development: 'code', Configuration: 'settings', Data: 'db', Reporting: 'chart' };
const SAMPLE = `US-101 As a sales rep I want a new "Preferred channel" picklist on Contact so I can record how customers like to be contacted
Acceptance criteria
- Values: Email, Phone, Visit
- Visible on the Contact page layout

US-102 As a service manager I want cases from our ERP to sync into Salesforce through a REST API so agents see order issues
Acceptance criteria
- Given an ERP ticket When it is created Then a Case is created within 5 minutes
- Failed callouts are retried and logged
- Integration user has least-privilege access

US-103 As an admin I want an approval process for discounts above 20% with email alerts to the regional manager`;

function ModelInfo({ onClose }) {
  const [model, setModel] = useState(null);
  useEffect(() => { api.get('/api/tools/sizing/model').then(setModel).catch(() => {}); }, []);
  return (
    <Modal title="How points are calculated" onClose={onClose}>
      <p className="small muted">Each story starts at 1 point. Effort drivers found in the text add weight; 6+ acceptance criteria or a long description add scope. The total is rounded to the nearest Fibonacci number. Configuration-only stories are capped at 3, and 13+ points suggests splitting the story.</p>
      <div className="mt" style={{ maxHeight: 360, overflow: 'auto' }}>
        {model ? model.drivers.map((d) => (
          <div key={d.id} className="row small" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}>
            <span className="factor" style={{ minWidth: 44, justifyContent: 'center' }}><b>+{d.weight}</b></span>
            <div><b>{d.label}</b><div className="muted">{d.includes}</div></div>
          </div>
        )) : '…'}
      </div>
    </Modal>
  );
}

export function SizingResults({ run: initial }) {
  const { toast, setAiContext } = useApp();
  const [run, setRun] = useState(initial);
  const [edits, setEdits] = useState({});
  const [velocity, setVelocity] = useState(initial.velocity);
  const [open, setOpen] = useState(null);
  const [saving, setSaving] = useState(false);
  const [refining, setRefining] = useState(false);
  const [filter, setFilter] = useState('');
  const [sq, setSq] = useState('');
  useEffect(() => { setRun(initial); setEdits({}); setVelocity(initial.velocity); }, [initial]);

  const stories = useMemo(() => run.stories.map((s) => (edits[s.id] ? { ...s, ...edits[s.id] } : s)), [run, edits]);
  const total = stories.reduce((n, s) => n + s.points, 0);
  const dirty = Object.keys(edits).length > 0 || velocity !== run.velocity;
  const s = run.summary;
  const byType = {};
  for (const st of stories) byType[st.type] = (byType[st.type] || 0) + st.points;
  const maxType = Math.max(1, ...Object.values(byType));
  const dist = FIB.map((f) => [f, stories.filter((x) => x.points === f).length]);
  const maxDist = Math.max(1, ...dist.map((d) => d[1]));
  const shown = stories.filter((x) => (!filter || (filter === 'split' ? x.points >= 13 : filter === 'low' ? x.confidence === 'Low' : x.type === filter)) && matches(sq, x.ref, x.id, x.title, x.type, x.justification));

  useEffect(() => {
    setAiContext(`Effort estimation of ${run.source}: ${stories.length} stories, ${total} points, velocity ${velocity}. Stories: ${stories.slice(0, 25).map((x) => `${x.ref || x.id} "${x.title.slice(0, 60)}" ${x.points}pts`).join('; ')}`);
    return () => setAiContext(null);
  }, [run, stories, total, velocity, setAiContext]);

  const setPoints = (id, points) => setEdits((e) => ({ ...e, [id]: { ...(e[id] || {}), points, edited: true } }));
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post(`/api/tools/sizing/${run.id}`, { velocity, stories: Object.entries(edits).map(([id, e]) => ({ id, ...e })) });
      setRun(r); setEdits({});
      toast('Estimates saved', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setSaving(false); }
  };
  const refine = async () => {
    setRefining(true);
    try {
      const r = await api.post(`/api/tools/sizing/${run.id}/refine`, {});
      setRun(r.run);
      toast(`AI reviewed ${r.refined} stories${r.usage ? ` using ${(r.usage.totalTokens || 0).toLocaleString()} tokens` : ''}`, 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setRefining(false); }
  };

  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <Card>
        <div className="row wrap" style={{ gap: 14 }}>
          <IconTile icon="ruler" hue="amber" size={44} />
          <div className="grow">
            <h2>{run.title}</h2>
            <div className="small muted">{fmtDate(run.updatedAt || run.createdAt)} · {run.model}{run.aiModel ? ` · AI reviewed with ${run.aiModel}` : ''}</div>
          </div>
          {dirty && <Button variant="primary" icon="check" loading={saving} onClick={save}>Save changes</Button>}
          <Button icon="sparkles" loading={refining} onClick={refine} title="Ask Cursor AI for a second opinion on up to 25 stories">AI second opinion</Button>
          <ReportActions run={run} />
        </div>
      </Card>

      <div className="grid g4">
        <div className="kpi hue-blue"><div className="top"><IconTile icon="rows" hue="blue" size={34} /><span className="lbl">Stories</span></div><div className="val">{stories.length}</div><div className="foot">avg {(total / Math.max(1, stories.length)).toFixed(1)} pts</div></div>
        <div className="kpi hue-violet"><div className="top"><IconTile icon="target" hue="violet" size={34} /><span className="lbl">Total points</span></div><div className="val">{total}</div><div className="foot">{total !== s.totalPoints ? `was ${s.totalPoints}` : 'Fibonacci scale'}</div></div>
        <div className="kpi hue-teal"><div className="top"><IconTile icon="calendar" hue="teal" size={34} /><span className="lbl">Sprints</span></div><div className="val">{Math.ceil(total / Math.max(1, velocity))}</div>
          <div className="foot">at <input className="input" type="number" min="1" value={velocity} onChange={(e) => setVelocity(Math.max(1, Number(e.target.value) || 1))} style={{ width: 64, height: 24, padding: '0 6px' }} /> pts / sprint</div></div>
        <div className="kpi hue-rose"><div className="top"><IconTile icon="alert" hue="rose" size={34} /><span className="lbl">Needs attention</span></div><div className="val">{stories.filter((x) => x.points >= 13).length + stories.filter((x) => x.confidence === 'Low').length}</div>
          <div className="foot">{stories.filter((x) => x.points >= 13).length} to split · {stories.filter((x) => x.confidence === 'Low').length} low confidence</div></div>
      </div>

      <div className="grid g2">
        <Card title="Point distribution">
          <div className="bars" style={{ height: 120 }}>
            {dist.map(([f, n]) => <div key={f} className="b"><span className="tip">{n} stor{n === 1 ? 'y' : 'ies'} at {f}</span><i className={n ? '' : 'zero'} style={{ height: `${(n / maxDist) * 100}%`, background: `var(--h-${PT_HUE[f]})` }} /></div>)}
          </div>
          <div className="bar-axis">{FIB.map((f) => <span key={f}>{f}</span>)}</div>
        </Card>
        <Card title="Effort by type" subtitle="Click to filter">
          {Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([t, n]) => (
            <div key={t} className="hbar hue-blue" style={{ cursor: 'pointer', opacity: filter && filter !== t ? 0.5 : 1 }} onClick={() => setFilter(filter === t ? '' : t)}>
              <span className="row" style={{ gap: 8 }}><Icon name={TYPE_ICON[t] || 'layers'} size={15} />{t}</span>
              <span className="track"><i style={{ width: `${(n / maxType) * 100}%` }} /></span><span className="n">{n}</span>
            </div>
          ))}
        </Card>
      </div>

      <Card title="Estimates" subtitle="Change points from the dropdown. Open a row to see what the estimate includes and why" actions={
        <div className="row wrap">
          <SearchBox value={sq} onChange={setSq} placeholder="Search stories" width={220} shown={shown.length} total={stories.length} />
          {[['', 'All'], ['split', 'Split suggested'], ['low', 'Low confidence']].map(([id, l]) => <button key={id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{l}</button>)}
        </div>
      }>
        {!shown.length ? <Empty icon="filter" title="No stories match" /> : (
          <div className="table-wrap" style={{ maxHeight: 'none' }}>
            <table className="t">
              <thead><tr><th style={{ width: 70 }}>ID</th><th>Story</th><th>Type</th><th>Confidence</th><th style={{ width: 92 }}>Points</th><th>Justification</th></tr></thead>
              <tbody>
                {shown.map((st) => (
                  <Fragment key={st.id}>
                    <tr className={`story-row ${open === st.id ? 'open' : ''}`} style={{ cursor: 'pointer' }} onClick={() => setOpen(open === st.id ? null : st.id)}>
                      <td className="mono small">{st.ref || st.id}</td>
                      <td><b style={{ fontWeight: 600 }}>{st.title}</b>{st.epic && <div className="faint small">{st.epic}</div>}</td>
                      <td className="small"><span className="row" style={{ gap: 6 }}><Icon name={TYPE_ICON[st.type] || 'layers'} size={14} />{st.type}</span></td>
                      <td><span className={`pill hue-${CONF_HUE[st.confidence]}`}>{st.confidence}</span></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="row" style={{ gap: 6 }}>
                          <select className="pts-select" value={st.points} onChange={(e) => setPoints(st.id, Number(e.target.value))} style={{ color: `var(--h-${PT_HUE[st.points]})` }}>
                            {FIB.map((f) => <option key={f} value={f}>{f}</option>)}
                          </select>
                          {st.edited && <span title={`Suggested ${st.suggested}`} className="faint small">*</span>}
                        </div>
                        {st.ai && st.ai.points !== st.points && <button className="btn ghost sm" style={{ marginTop: 4, height: 22 }} onClick={() => setPoints(st.id, st.ai.points)} title={st.ai.reason}><Icon name="sparkles" size={12} />AI: {st.ai.points}</button>}
                      </td>
                      <td className="small muted">{st.comment || st.note}</td>
                    </tr>
                    {open === st.id && (
                      <tr className="story-row open"><td colSpan={6}>
                        <div style={{ marginBottom: 8 }}>{st.factors.map((f) => <span key={f.id} className="factor">{f.label}{f.weight ? <b>+{f.weight}</b> : null}</span>)}</div>
                        <div className="story-detail">
                          <div><b className="small">Estimate includes</b><ul>{st.includes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
                          <div><b className="small">Not included</b><ul>{st.excludes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
                          {st.description && st.description !== st.title && <div><b className="small">Description</b><p className="small muted" style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{st.description}</p></div>}
                          {st.acceptance.length > 0 && <div><b className="small">Acceptance criteria ({st.acceptance.length})</b><ul>{st.acceptance.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
                          {st.ai && <div><b className="small"><Icon name="sparkles" size={12} /> AI suggestion: {st.ai.points} pts</b><p className="small muted" style={{ marginTop: 4 }}>{st.ai.reason}</p></div>}
                        </div>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function StorySizing() {
  const { toast } = useApp();
  const [files, setFiles] = useState([]);
  const [text, setText] = useState('');
  const [velocity, setVelocity] = useState(30);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(null);
  const [info, setInfo] = useState(false);

  const analyze = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/tools/sizing/analyze', { files: await Promise.all(files.map(readFile)), text, velocity });
      setRun(r);
      toast(`${r.summary.count} stories sized, ${r.summary.totalPoints} points`, 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>Effort estimation</h1>
          <p>Upload your requirements and get story points on the Fibonacci scale, with the reasoning behind each one: what drives the effort, what is included and what is not. Adjust the numbers, then save and export them for sprint planning.</p>
        </div>
        <Button icon="info" onClick={() => setInfo(true)}>How points are calculated</Button>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Upload requirements" subtitle="Word, Excel, CSV or text. One story per row, or stories starting with an ID (US-101) or “As a …”">
          <Dropzone multiple accept=".docx,.xlsx,.pdf,.csv,.txt,.md" files={files} onFiles={(l) => setFiles((f) => [...f, ...l])} title="Drop requirement documents" hint="Spreadsheets: include a Title/Summary column. Description and Acceptance criteria columns are used when present" />
          {files.length > 0 && <div className="row wrap mt">{files.map((f) => <span key={f.name} className="pill">{f.name}<button className="btn ghost sm" style={{ height: 20, padding: 0 }} onClick={() => setFiles((x) => x.filter((y) => y !== f))}><Icon name="x" size={12} /></button></span>)}</div>}
        </Card>
        <Card title="…or paste stories" actions={<Button size="sm" variant="ghost" onClick={() => setText(SAMPLE)}>Use sample</Button>}>
          <textarea className="input" style={{ width: '100%', height: 168, padding: 10, resize: 'vertical' }} value={text} onChange={(e) => setText(e.target.value)} placeholder={'US-101 As a rep I want …\nAcceptance criteria\n- Given … When … Then …'} />
        </Card>
      </div>

      <div className="runbar">
        <IconTile icon="ruler" hue="amber" size={36} />
        <div className="grow small"><b>{files.length} file(s){text.trim() ? ' + pasted text' : ''}</b><div className="muted">Team velocity <input className="input" type="number" min="1" value={velocity} onChange={(e) => setVelocity(Number(e.target.value) || 30)} style={{ width: 64, height: 24, padding: '0 6px' }} /> points per sprint</div></div>
        <Button variant="primary" icon="sparkles" loading={busy} disabled={!files.length && !text.trim()} onClick={analyze}>Size stories</Button>
      </div>

      {run && <div className="mt"><SizingResults run={run} /></div>}
      {info && <ModelInfo onClose={() => setInfo(false)} />}
    </>
  );
}
