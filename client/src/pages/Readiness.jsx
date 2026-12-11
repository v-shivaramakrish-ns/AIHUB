import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, downloadUrl, navigate, readFile, timeAgo, useDismiss, useStored } from '../lib.js';
import { Badge, Button, ConnectGate, Dropzone, Empty, Icon, IconTile, Loading, Modal, OrgSelect, Overlay, SharePointMark, ValidationBadge } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import ReadinessResults from '../components/ReadinessResults.jsx';
import { ShowResult } from '../components/ReportActions.jsx';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'automated', label: 'Automated' },
  { id: 'partial', label: 'Partial' },
  { id: 'manual', label: 'Manual' },
];

export function ItemDetail({ item, onClose, selected, onToggle }) {
  return (
    <Overlay onClose={onClose}>
      <div className="drawer">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow">
            <div className="eyebrow">{item.section}</div>
            <h2>{item.title}</h2>
          </div>
          <Button variant="ghost" icon="x" onClick={onClose} />
        </div>
        <p className="muted mt">{item.summary}</p>
        <div className="row wrap mt">
          <ValidationBadge level={item.validation} />
          {item.optional && <Badge tone="gold">Based on requirement</Badge>}
          {item.fixable && <Badge tone="ok"><Icon name="wrench" size={12} />Auto-fix available</Badge>}
        </div>
        <dl className="kv mt2">
          <dt>Setup path</dt><dd className="mono">{item.setupPath}</dd>
          {!!item.dependsOn.length && <><dt>Depends on</dt><dd>{item.dependsOn.join(', ')}</dd></>}
        </dl>
        <h3 className="mt2">Steps</h3>
        <ol className="steps">{item.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        {item.reference && (
          <>
            <h3 className="mt2">Recommended values</h3>
            <div className="table-wrap mt"><table className="t"><thead><tr>{item.reference.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{item.reference.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>
          </>
        )}
        <h3 className="mt2">How Stratos validates this</h3>
        <div className="mt">
          {item.checks.map((c, i) => (
            <div className="check-line" key={i}>
              <Icon name={c.type === 'manual' ? 'hand' : 'shield'} size={16} style={{ color: c.type === 'manual' ? 'var(--manual)' : 'var(--accent-2)', marginTop: 2 }} />
              <div className="grow"><div>{c.label}</div><div className="small faint">{c.type === 'manual' ? 'Manual confirmation' : `${c.kind === 'heuristic' ? 'Heuristic' : 'Automated'} · ${c.type}`}</div></div>
            </div>
          ))}
        </div>
        {onToggle && <Button className="mt2" variant={selected ? '' : 'primary'} icon={selected ? 'x' : 'plus'} onClick={() => onToggle(item.id)}>{selected ? 'Remove from selection' : 'Add to selection'}</Button>}
      </div>
    </Overlay>
  );
}

/** Which readiness document drives the prerequisites: pick a version, upload a new one or get the template. */
function DocumentBar({ cloud, catalog, onChanged }) {
  const { toast } = useApp();
  const [list, setList] = useState(null);
  const [upload, setUpload] = useState(false);
  const [file, setFile] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [spOpen, setSpOpen] = useState(false);
  const [spData, setSpData] = useState(null);
  const [fetching, setFetching] = useState(null);
  const spRef = useRef(null);
  const closeSp = useCallback(() => setSpOpen(false), []);
  useDismiss(spRef, spOpen, closeSp);
  const load = () => api.get(`/api/clouds/${cloud}/catalogs`).then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, [cloud]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = list?.find((c) => c.active);
  const toggleSp = () => {
    setSpOpen((o) => !o);
    api.get('/api/sharepoint?scan=0').then(setSpData).catch((e) => setSpData({ available: false, folders: [], reason: e.message }));
  };
  const spFolders = [...(spData?.folders || [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  /** Reads the newest ready file of a connected SharePoint folder and makes it the document in use. */
  const fromSharePoint = async (f) => {
    setSpOpen(false);
    setFetching(f);
    try {
      const r = await api.post(`/api/clouds/${cloud}/catalogs/sharepoint`, { folderId: f.id });
      setList(r.catalogs); onChanged();
      toast(`${r.stats.found} prerequisites loaded from ${r.file.name}`, 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setFetching(null); }
  };
  const pick = async (id) => {
    try { setList(await api.post(`/api/clouds/${cloud}/catalogs/active`, { id })); onChanged(); toast('Readiness document switched', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  };
  const send = async () => {
    setBusy(true);
    try {
      const f = await readFile(file);
      const r = await api.post(`/api/clouds/${cloud}/catalogs`, { fileName: f.name, content: f.content, name: name.trim() || undefined });
      setList(r.catalogs); setUpload(false); setFile(null); setName(''); onChanged();
      toast(`${r.stats.found} prerequisites found · ${r.stats.matched} reuse automated checks`, 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const remove = async (c) => {
    try { setList(await api.del(`/api/clouds/${cloud}/catalogs/${c.id}`)); setConfirm(null); onChanged(); toast('Document removed', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  };
  return (
    <div className="doc-bar">
      <IconTile icon="file" hue="violet" size={42} />
      {fetching ? (
        <div className="grow doc-fetch" style={{ minWidth: 220 }} role="status">
          <span className="spin" />
          <div>
            <div className="doc-name">Fetching prerequisites…</div>
            <div className="small muted">Reading the latest file in {fetching.name} from SharePoint. You will get a notification when it is loaded.</div>
          </div>
        </div>
      ) : (
        <div className="grow" style={{ minWidth: 220 }}>
          <div className="small muted">Readiness document in use</div>
          <div className="doc-name">{catalog.name}{catalog.custom ? '' : ' (built-in)'}{catalog.sharepoint && <span className="pill doc-sp"><SharePointMark size={13} />SharePoint · {catalog.sharepoint.folder}</span>}</div>
          <div className="small faint">{catalog.items.length} prerequisites · {catalog.sections.length} areas{catalog.source ? ` · from ${catalog.source}` : ''}{catalog.sharepoint ? ` (saved ${timeAgo(catalog.sharepoint.modifiedAt)})` : ''}{catalog.version ? ` · v${catalog.version}` : ''}</div>
        </div>
      )}
      {list && list.length > 1 && !fetching && (
        <select className="select" value={active?.id || ''} onChange={(e) => pick(e.target.value)} title="Choose which document to validate against" style={{ maxWidth: 280 }}>
          {list.map((c) => <option key={c.id} value={c.id}>{c.name}{c.custom ? '' : ' (built-in)'} · {c.items} items</option>)}
        </select>
      )}
      <Button icon="upload" disabled={!!fetching} onClick={() => setUpload(true)}>Upload new document</Button>
      <span className="sp-pick" ref={spRef}>
        <Button disabled={!!fetching} aria-haspopup="menu" aria-expanded={spOpen} onClick={toggleSp}><SharePointMark size={16} />SharePoint<Icon name="chevDown" size={14} /></Button>
        {spOpen && (
          <div className="export-menu sp-menu" role="menu">
            {!spData ? <div className="sp-menu-note"><span className="spin" /> Looking at your folders…</div>
              : !spData.available ? <div className="sp-menu-note">{spData.reason || 'SharePoint folders are not available here.'}</div>
                : !spFolders.length ? (
                  <div className="sp-menu-note">No SharePoint folder is connected yet.<button type="button" className="sp-menu-link" onClick={() => navigate('/connections')}>Connect a folder</button></div>
                ) : spFolders.map((f) => (
                  <button key={f.id} type="button" role="menuitem" className="menu-item" disabled={!f.ok} title={f.ok ? `Use the latest file in ${f.name}` : f.reason} onClick={() => fromSharePoint(f)}>
                    <SharePointMark size={15} /><span className="grow wrap-all">{f.name}</span>{!f.ok && <span className="faint small">Not ready</span>}
                  </button>
                ))}
          </div>
        )}
      </span>
      <Button variant="ghost" icon="download" disabled={!!fetching} title="CSV template with the expected columns" onClick={() => downloadUrl('/api/catalog-template.csv').catch((e) => toast(e.message, 'bad'))}>Template</Button>
      {active?.custom && !fetching && <Button variant="ghost" icon="trash" title="Remove this document" onClick={() => setConfirm(active)} />}
      {upload && (
        <Modal title="Upload a readiness document" onClose={() => setUpload(false)} footer={<><Button onClick={() => setUpload(false)}>Cancel</Button><Button variant="primary" icon="upload" disabled={!file} loading={busy} onClick={send}>Upload and use</Button></>}>
          <p className="muted small" style={{ marginBottom: 12 }}>Word, Excel, CSV or JSON. Use a table with a <b>Prerequisite</b> column (optionally Section, Description, Setup path, Steps) or headings with steps under them. Items that match a known prerequisite keep their automated checks and fixes; new ones become manual checks. Earlier documents stay available in the list.</p>
          <Dropzone file={file} onFile={setFile} accept=".docx,.xlsx,.pdf,.csv,.json,.txt,.md" hint="Word, Excel, PDF (text based), csv, json or txt" />
          <div className="field mt"><label>Name (optional)</label><input className="input" placeholder={file ? file.name.replace(/\.[^.]+$/, '') : 'e.g. LSC readiness v2 (Jan 2027)'} value={name} onChange={(e) => setName(e.target.value)} /></div>
        </Modal>
      )}
      {confirm && (
        <Modal title="Remove this document?" onClose={() => setConfirm(null)} footer={<><Button onClick={() => setConfirm(null)}>Cancel</Button><Button variant="primary" icon="trash" onClick={() => remove(confirm)}>Remove</Button></>}>
          <p className="muted">{confirm.name}. Past validations keep their results; new ones will use the built-in document.</p>
        </Modal>
      )}
    </div>
  );
}

export default function Readiness() {
  const { cloud, cloudInfo, org, setOrg, toast, handoff, setHandoff, setPickerOpen, connectedOrgs, orgsLoading } = useApp();
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useStored(`hub.sel.${cloud}`, []);
  const [inputs, setInputs] = useStored(`hub.inputs.${cloud}`, {});
  const [lastRunId, setLastRunId] = useStored(`hub.lastReadiness.${cloud}`, '');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState(null);
  const [running, setRunning] = useState(false);
  const [run, setRun] = useState(null);
  const [version, setVersion] = useState(0);
  const enabled = !!cloudInfo?.readiness;

  useEffect(() => {
    setCatalog(null); setError(null);
    if (!enabled) return;
    api.get(`/api/clouds/${cloud}/catalog`).then(setCatalog).catch((e) => setError(e.message));
  }, [cloud, enabled, version]);
  useEffect(() => { setRun(null); }, [cloud]);

  useEffect(() => {
    if (handoff?.type === 'items' && handoff.cloud === cloud) {
      setSelected(handoff.items);
      setHandoff(null);
      toast(`${handoff.items.length} items selected from ${handoff.source}`, 'ok');
    }
  }, [handoff, cloud, setSelected, setHandoff, toast]);

  const byId = useMemo(() => new Map((catalog?.items || []).map((i) => [i.id, i])), [catalog]);
  const sel = useMemo(() => new Set(selected.filter((id) => byId.has(id))), [selected, byId]);

  const deps = useMemo(() => {
    const out = new Set();
    const walk = (id) => byId.get(id)?.dependsOn.forEach((d) => { if (!sel.has(d) && !out.has(d)) { out.add(d); walk(d); } });
    sel.forEach(walk);
    return [...out];
  }, [sel, byId]);

  if (!cloudInfo) return <Empty icon="layers" title="Select a cloud first" text="Org readiness depends on the cloud you implement. Pick one to continue." action={<Button variant="primary" icon="layers" onClick={() => setPickerOpen(true)}>Select a cloud</Button>} />;
  if (!enabled) return <Empty icon="shield" title={`Org readiness isn't used for ${cloudInfo.name}`} text="Readiness validation is available for Life Sciences Cloud. For this cloud, compare orgs, run a post-deployment check or scan org health instead." action={<div className="row"><Button icon="compare" onClick={() => navigate('/compare/orgs')}>Compare orgs</Button><Button variant="primary" icon="layers" onClick={() => setPickerOpen(true)}>Switch cloud</Button></div>} />;
  if (error) return <Empty icon="cloud" title={`${cloudInfo.name} readiness could not load`} text={error} action={<Button onClick={() => navigate('/')}>Back to Home</Button>} />;
  if (!catalog) return <Loading text="Loading readiness document…" />;

  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, catalog.items.filter((i) => f.id === 'all' || i.validation === f.id).length]));
  const visible = catalog.items.filter((i) => (filter === 'all' || i.validation === filter) && (!q || `${i.title} ${i.summary} ${i.section}`.toLowerCase().includes(q.toLowerCase())));
  const sections = catalog.sections.map((s) => ({ ...s, items: visible.filter((i) => i.section === s.name) })).filter((s) => s.items.length);

  const toggle = (id) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const addMany = (ids) => setSelected((cur) => [...new Set([...cur, ...ids])]);
  const setInput = (itemId, key, val) => setInputs((cur) => ({ ...cur, [itemId]: { ...(cur[itemId] || {}), [key]: val } }));
  const selectedItems = catalog.items.filter((i) => sel.has(i.id));
  const step = run ? 3 : sel.size ? 2 : 1;

  const execute = async (items = [...sel]) => {
    if (!org) return toast('Select a target org first', 'warn');
    setRunning(true);
    try {
      const r = await api.post('/api/validate', { org, cloud, items, inputs, catalogId: catalog.catalogId });
      setRun(r);
      setLastRunId(r.id);
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Deliver · {cloudInfo.name} · {catalog.items.length} prerequisites</div>
          <h1>Org readiness</h1>
          <p>Choose the prerequisites your implementation needs and an org to check. Stratos tests each one through the Salesforce APIs and adds the ones it depends on. When everything passes you can deploy the setup to the org.</p>
        </div>
        {!run && lastRunId && <ShowResult runId={lastRunId} label="Show last result" />}
      </div>

      {!run && <DocumentBar cloud={cloud} catalog={catalog} onChanged={() => setVersion((v) => v + 1)} />}
      {!run && !orgsLoading && !connectedOrgs.length && <div style={{ marginBottom: 'var(--gap)' }}><ConnectGate kind="orgs" /></div>}

      <div className="stepper">
        {['Select prerequisites', 'Choose target org', 'Review results'].map((s, i) => (
          <div key={s} className={`st ${step === i + 1 ? 'on' : ''} ${step > i + 1 ? 'done' : ''}`}>
            <span className="step-num">{step > i + 1 ? <Icon name="check" size={12} stroke={3} /> : i + 1}</span>{s}
          </div>
        ))}
      </div>

      {run ? (
        <Reveal watch={run.id}><ReadinessResults run={run} catalog={catalog} live onBack={() => setRun(null)} onRerun={() => execute(run.requested)} rerunning={running} /></Reveal>
      ) : (
        <>
          <div className="picker">
            <div className="card pane" style={{ padding: 0 }}>
              <div className="pane-head">
                <div className="row"><h3 className="grow">Available prerequisites</h3><Button size="sm" icon="chevsRight" onClick={() => addMany(visible.map((i) => i.id))}>Add all shown</Button></div>
                <div className="search"><Icon name="search" size={16} /><input className="input" placeholder="Search prerequisites…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                <div className="chip-filter">
                  {FILTERS.map((f) => <button key={f.id} className={`chip ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>{f.label}<span className="n">{counts[f.id]}</span></button>)}
                </div>
              </div>
              <div className="pane-body">
                {sections.map((s) => (
                  <div key={s.id}>
                    <div className="sec-head">{s.name}<Button size="sm" variant="ghost" onClick={() => addMany(s.items.map((i) => i.id))}>Add section</Button></div>
                    {s.items.map((i) => (
                      <div key={i.id} className={`item-row ${sel.has(i.id) ? 'on' : ''}`} onClick={() => setDetail(i)}>
                        <input type="checkbox" className="check" checked={sel.has(i.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(i.id)} />
                        <div className="grow"><div className="title">{i.title}</div><div className="sub wrap-all">{i.summary}</div></div>
                        {i.optional && <Badge tone="gold">Optional</Badge>}
                        <ValidationBadge level={i.validation} />
                      </div>
                    ))}
                  </div>
                ))}
                {!sections.length && <Empty icon="search" title="Nothing matches" text="Try another search or filter." />}
              </div>
            </div>

            <div className="picker-mid">
              <Button icon="chevsRight" title="Add all shown" onClick={() => addMany(visible.map((i) => i.id))} />
              <Button icon="chevsLeft" title="Clear selection" onClick={() => setSelected([])} />
            </div>

            <div className="card pane" style={{ padding: 0 }}>
              <div className="pane-head">
                <div className="row"><h3 className="grow">Selected for validation</h3><Badge tone="accent">{sel.size}</Badge></div>
                {!!deps.length && <div className="small muted"><Icon name="layers" size={13} style={{ verticalAlign: -2 }} /> {deps.length} dependenc{deps.length === 1 ? 'y' : 'ies'} will also be checked: {deps.map((d) => byId.get(d)?.title).join(', ')}</div>}
              </div>
              <div className="pane-body">
                {!selectedItems.length ? (
                  <Empty icon="chevsRight" title="Nothing selected yet" text="Tick prerequisites on the left or use Add section / Add all shown." />
                ) : catalog.sections.map((s) => {
                  const items = selectedItems.filter((i) => i.section === s.name);
                  if (!items.length) return null;
                  return (
                    <div key={s.id}>
                      <div className="sec-head">{s.name}</div>
                      {items.map((i) => (
                        <div key={i.id}>
                          <div className="item-row on" onClick={() => setDetail(i)}>
                            <Icon name="check" size={16} style={{ color: 'var(--accent)' }} />
                            <div className="grow"><div className="title">{i.title}</div></div>
                            <ValidationBadge level={i.validation} />
                            <Button size="sm" variant="ghost" icon="x" onClick={(e) => { e.stopPropagation(); toggle(i.id); }} />
                          </div>
                          {i.inputs.map((inp) => (
                            <div className="input-inline" key={inp.key}>
                              <label className="small muted">{inp.label}</label>
                              <input className="input" value={inputs[i.id]?.[inp.key] ?? inp.default} onChange={(e) => setInput(i.id, inp.key, e.target.value)} />
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
              <div className="pane-foot row small muted">
                <span className="grow">{selectedItems.filter((i) => i.validation !== 'manual').length} automated / partial · {selectedItems.filter((i) => i.validation === 'manual').length} manual</span>
                {!!sel.size && <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>}
              </div>
            </div>
          </div>

          <div className="runbar">
            <OrgSelect value={org} onChange={setOrg} label={null} />
            <div className="grow small muted">{sel.size ? `${sel.size + deps.length} items will be validated` : 'Select at least one prerequisite'}</div>
            <Button variant="primary" icon="play" disabled={!sel.size || !org} loading={running} onClick={() => execute()}>{running ? 'Validating…' : 'Run validation'}</Button>
          </div>
        </>
      )}

      {detail && <ItemDetail item={detail} onClose={() => setDetail(null)} selected={sel.has(detail.id)} onToggle={run ? null : toggle} />}
    </>
  );
}
