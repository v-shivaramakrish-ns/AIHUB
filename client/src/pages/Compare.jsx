import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, navigate, readFile, useStored } from '../lib.js';
import { Button, Card, Dropzone, Icon, OrgSelect } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import NeedOrg from '../components/NeedOrg.jsx';
import CompareResults from '../components/CompareResults.jsx';
import ReportActions, { ShowResult } from '../components/ReportActions.jsx';
import Pal from '../components/Pal.jsx';

const MODES = [
  { id: 'orgs', label: 'Org vs org', icon: 'compare', hue: 'violet', text: 'What is in DEV but not QA (and the reverse), and whether shared components have the same content.' },
  { id: 'package', label: 'Post-deployment check', icon: 'checkCircle', hue: 'teal', text: 'Upload the manual post-deployment steps (Excel, Word or PDF) and confirm them in the org. Or confirm a package.xml landed.' },
  { id: 'files', label: 'Zip or file diff', icon: 'layers', hue: 'amber', text: 'Upload two zip files, such as two retrieves, and see every file that was added, removed or changed.' },
];

function OrgsCompare({ onResult }) {
  const { org, toast } = useApp();
  const [source, setSource] = useState(org);
  const [target, setTarget] = useState('');
  const [allTypes, setAllTypes] = useState([]);
  const [types, setTypes] = useState([]);
  const [custom, setCustom] = useState('');
  const [managed, setManaged] = useState(false);
  const [content, setContent] = useState(true);
  const [manifest, setManifest] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/api/metadata-types').then((t) => { setAllTypes(t); setTypes(t.slice(0, 12)); }); }, []);

  const toggle = (t) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const fromPackage = async (file) => {
    try {
      const f = await readFile(file);
      const { doc } = await api.post('/api/documents/parse', f);
      if (doc.kind !== 'package') throw new Error(`${file.name} is not a package.xml`);
      setManifest({ ...f, types: doc.types, count: doc.componentCount });
      setTypes(doc.types.map((t) => t.name));
      setAllTypes((cur) => [...new Set([...cur, ...doc.types.map((t) => t.name)])]);
    } catch (e) { toast(e.message, 'bad'); }
  };
  const addCustom = () => {
    const extra = custom.split(',').map((s) => s.trim()).filter(Boolean);
    setAllTypes((cur) => [...new Set([...cur, ...extra])]);
    setTypes((cur) => [...new Set([...cur, ...extra])]);
    setCustom('');
  };
  const run = async () => {
    setBusy(true);
    try {
      onResult(await api.post('/api/compare/orgs', { source, target, types: manifest ? undefined : types, includeManaged: managed, content, manifest: manifest ? { name: manifest.name, content: manifest.content } : undefined }));
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  return (
    <div className="grid g2">
      <Card title="Orgs" subtitle="Typical use: before a change, confirm DEV and QA are in step.">
        <div className="col">
          <OrgSelect label="Source org (e.g. DEV)" value={source} onChange={setSource} exclude={target} />
          <div style={{ textAlign: 'center', color: 'var(--faint)' }}><Icon name="arrowRight" style={{ transform: 'rotate(90deg)' }} /></div>
          <OrgSelect label="Target org (e.g. QA)" value={target} onChange={setTarget} exclude={source} />
          <label className="opt on" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={content} onChange={(e) => setContent(e.target.checked)} />
            <span><b>Compare file contents</b><div className="faint small">Retrieves components found in both orgs and reports every difference (fields, settings, code lines). This is slower and covers up to 2,500 components.</div></span>
          </label>
          <label className="row small" style={{ cursor: 'pointer' }}><input type="checkbox" className="check" checked={managed} onChange={(e) => setManaged(e.target.checked)} /> Include managed package components</label>
          <Button className="mt" variant="primary" icon="play" disabled={!source || !target || !types.length} loading={busy} onClick={run}>
            {busy ? (content ? 'Comparing lists and contents…' : 'Comparing…') : manifest ? `Compare ${manifest.count} components from ${manifest.name}` : `Compare ${types.length} metadata types`}
          </Button>
          {busy && content && <p className="small muted">Content comparison retrieves metadata from both orgs. Large selections can take a few minutes.</p>}
        </div>
      </Card>
      <Card title="What to compare" subtitle="A package.xml compares exactly its members, and flags members missing from either org or both." actions={!manifest && <><Button size="sm" variant="ghost" onClick={() => setTypes(allTypes)}>All</Button><Button size="sm" variant="ghost" onClick={() => setTypes([])}>None</Button></>}>
        <Dropzone accept=".xml" file={manifest} onFile={fromPackage} title="Use a package.xml (recommended)" hint="Members are compared one by one; * compares every component of the type" />
        {manifest ? (
          <div className="mt">
            <div className="row small"><b className="grow">{manifest.types.length} types · {manifest.count} members</b><Button size="sm" variant="ghost" icon="x" onClick={() => { setManifest(null); setTypes(allTypes.slice(0, 12)); }}>Remove</Button></div>
            <div className="chip-filter mt">{manifest.types.map((t) => <span key={t.name} className="chip on">{t.name}<span className="n">{t.members.includes('*') ? '*' : t.members.length}</span></span>)}</div>
          </div>
        ) : (
          <>
            <div className="small muted mt" style={{ marginBottom: 8 }}>Or pick metadata types:</div>
            <div className="chip-filter">{allTypes.map((t) => <button key={t} className={`chip ${types.includes(t) ? 'on' : ''}`} onClick={() => toggle(t)}>{t}</button>)}</div>
            <div className="row mt">
              <input className="input grow" placeholder="Other types, comma separated (e.g. Territory2Model)" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCustom()} />
              <Button icon="plus" onClick={addCustom} disabled={!custom.trim()}>Add</Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function PackageCompare({ onResult }) {
  const { org, setOrg, toast, handoff, setHandoff } = useApp();
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (handoff?.type === 'package') { setFile(handoff.file); setHandoff(null); }
  }, [handoff, setHandoff]);
  const run = async () => {
    setBusy(true);
    try { onResult(await api.post('/api/compare/package', { org, fileName: file.name, content: file.content })); }
    catch (e) { toast(e.message, 'bad'); }
    finally { setBusy(false); }
  };
  return (
    <div className="grid g2">
      <Card title="1. Deployment manifest" subtitle="The package.xml you deployed (or plan to deploy).">
        <Dropzone accept=".xml" file={file} onFile={async (f) => setFile(await readFile(f))} title="Drop package.xml here" hint="Wildcards (*) are reported as counts" />
      </Card>
      <Card title="2. Target org" subtitle="Every member is looked up through the Metadata API. Use Org vs org when you can access both orgs.">
        <div className="col">
          <OrgSelect value={org} onChange={setOrg} />
          <Button className="mt" variant="primary" icon="play" disabled={!file || !org} loading={busy} onClick={run}>{busy ? 'Validating…' : 'Validate deployment'}</Button>
        </div>
      </Card>
    </div>
  );
}

/** Manual post-deployment steps in an Excel or Word file, checked against one org. */
function StepsCheck({ onResult }) {
  const { org, setOrg, toast } = useApp();
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { onResult(await api.post('/api/compare/steps', { org, fileName: file.name, content: file.content })); }
    catch (e) { toast(e.message, 'bad'); }
    finally { setBusy(false); }
  };
  return (
    <>
      <div className="grid g2">
        <Card title="1. Post-deployment steps" subtitle="The Excel, Word or PDF file that lists the manual steps and configuration to do after a deployment.">
          <Dropzone accept=".xlsx,.xlsm,.docx,.pdf" file={file} onFile={async (f) => setFile(await readFile(f))} title="Drop the steps document here" hint="Excel, Word or PDF (text based). One row per step, or a numbered list." />
        </Card>
        <Card title="2. Org to check" subtitle="Stratos looks each step up in this org and tells you what it confirmed, what is missing and what a person still has to verify.">
          <div className="col">
            <OrgSelect value={org} onChange={setOrg} />
            <Button className="mt" variant="primary" icon="play" disabled={!file || !org} loading={busy} onClick={run}>{busy ? 'Checking every step…' : 'Check the steps in this org'}</Button>
            {busy && <p className="small muted">Each step is looked up in the org. A long list can take a minute or two.</p>}
          </div>
        </Card>
      </div>
      <Card className="mt" title="What Stratos can check, and what stays manual" subtitle="You get a report that keeps the two apart, so nothing is assumed.">
        <div className="grid g2">
          <div>
            <b className="small">Checked in the org</b>
            <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>Objects and fields (<span className="mono">Account.Tier__c</span>), custom metadata types</li>
              <li>Flows, and whether they are active</li>
              <li>Apex classes and triggers, scheduled jobs</li>
              <li>Permission sets, groups and who they are assigned to</li>
              <li>Profiles, roles, queues, public groups, record types, validation rules</li>
              <li>Email templates, reports, dashboards, custom labels and permissions, named credentials, remote sites</li>
            </ul>
          </div>
          <div>
            <b className="small">Listed for a person to verify</b>
            <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>Data loads, approvals, sign-offs and notifications</li>
              <li>Anything a user has to try, such as a login or a test</li>
              <li>Steps with no component name, with the reason on each row</li>
              <li>Lookups that failed, with the error</li>
            </ul>
            <p className="small muted" style={{ margin: '10px 0 0' }}><b>Tip:</b> columns named <span className="mono">Step</span>, <span className="mono">Type</span> and <span className="mono">Name</span> (the API name) give the most exact results. Names in quotes work too.</p>
          </div>
        </div>
      </Card>
    </>
  );
}

/** The post-deployment check has two ways in: a steps document, or a package.xml of what was deployed. */
function PostDeploy({ onResult }) {
  const { handoff } = useApp();
  const [how, setHow] = useState(handoff?.type === 'package' ? 'package' : 'steps');
  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg" style={{ width: 'auto' }}>
          {[['steps', 'Manual steps (Excel, Word or PDF)'], ['package', 'Deployed components (package.xml)']].map(([id, label]) => (
            <button key={id} className={how === id ? 'on' : ''} onClick={() => setHow(id)} style={{ flex: 'none', padding: '0 14px' }}>{label}</button>
          ))}
        </div>
      </div>
      {how === 'steps' ? <StepsCheck onResult={onResult} /> : <PackageCompare onResult={onResult} />}
    </>
  );
}

function FilesCompare({ onResult }) {
  const { toast } = useApp();
  const [a, setA] = useState(null);
  const [b, setB] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { onResult(await api.post('/api/compare/files', { a, b })); }
    catch (e) { toast(e.message, 'bad'); }
    finally { setBusy(false); }
  };
  return (
    <>
      <div className="grid g2">
        <Card title="Before (A)" subtitle="A zip of metadata, or a single file"><Dropzone file={a} accept=".zip,.xml,.docx,.xlsx,.txt,.md" title="Drop a zip or file here" hint="For example a Workbench or sf retrieve zip" onFile={async (f) => setA(await readFile(f))} /></Card>
        <Card title="After (B)" subtitle="Same kind as A, so the two can be matched"><Dropzone file={b} accept=".zip,.xml,.docx,.xlsx,.txt,.md" title="Drop a zip or file here" hint="Zip with zip, or file with file" onFile={async (f) => setB(await readFile(f))} /></Card>
      </div>
      <Card className="mt" title="How the comparison works">
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
          <li><b>Zip files</b> are opened and matched by path. Both a Workbench retrieve and a project folder (<span className="mono">force-app/main/default</span>) line up automatically.</li>
          <li>Every file is checked for content. Metadata XML shows which settings differ, code shows the changed lines, and files only in one zip are listed.</li>
          <li>Single XML, package.xml, Word and Excel files are compared by their entries.</li>
        </ul>
      </Card>
      <div className="row mt" style={{ justifyContent: 'flex-end' }}><Button variant="primary" icon="play" disabled={!a || !b} loading={busy} onClick={run}>Compare</Button></div>
    </>
  );
}

export default function Compare({ tab = 'orgs' }) {
  const { connectedOrgs, orgsLoaded } = useApp();
  const [result, setResult] = useState(null);
  const [lastIds, setLastIds] = useStored('hub.lastCompare', {});
  const current = MODES.some((t) => t.id === tab) ? tab : 'orgs';
  useEffect(() => setResult(null), [tab]);
  const done = (r) => { setResult(r); setLastIds((m) => ({ ...m, [current]: r.id })); };
  const lastId = lastIds[current];
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Deliver · works for any cloud</div>
          <h1>Compare</h1>
          <p>Find what exists in one org but not another and what differs inside shared components. You can also confirm that a deployment landed, or compare two metadata files. Every result is saved under Reports.</p>
        </div>
        <div className="row">
          {result ? <><Button icon="arrowLeft" onClick={() => setResult(null)}>New comparison</Button><ReportActions run={result} /></> : lastId && <ShowResult runId={lastId} label="Show last result" />}
        </div>
        <Pal name="appy" size={124} className="head-pal" />
      </div>
      <div className="mode-cards">
        {MODES.map((m) => (
          <button key={m.id} className={`mode-card hue-${m.hue} ${current === m.id ? 'on' : ''}`} onClick={() => navigate(`/compare/${m.id}`)} aria-pressed={current === m.id}>
            {current === m.id && <span className="tick"><Icon name="check" size={12} stroke={3} /></span>}
            <span className="hue-tile" style={{ width: 40, height: 40 }}><Icon name={m.icon} size={19} /></span>
            <span><h3>{m.label}</h3><p>{m.text}</p></span>
          </button>
        ))}
      </div>
      {/* The first two modes work on orgs, so with no org connected the form is hidden. The file diff needs no org. */}
      {result ? <Reveal watch={result.id}><CompareResults run={result} /></Reveal>
        : current !== 'files' && !connectedOrgs.length ? (orgsLoaded ? <NeedOrg what={current === 'orgs' ? 'Comparing two orgs' : 'Checking a deployment'} /> : <div className="loading-block"><span className="spin" /> <span className="pulse">Loading…</span></div>)
          : current === 'orgs' ? <OrgsCompare onResult={done} /> : current === 'package' ? <PostDeploy onResult={done} /> : <FilesCompare onResult={done} />}
    </>
  );
}
