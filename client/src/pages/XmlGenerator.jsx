import { useState } from 'react';
import { useApp } from '../store.jsx';
import { api, download, navigate } from '../lib.js';
import { Button, Card, Dropzone, Empty, Icon, IconTile, OrgSelect, SearchBox, Tabs, matches } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import './tools.css';

export const IMPACT_HANDOFF = 'stratos.impactXml';

const HEAD = {
  created: { hue: 'green', icon: 'sparkles', title: 'New package.xml created', sub: (r) => `Built from ${r.mode === 'copado' ? 'Copado' : 'your list'}: ${r.componentCount} component(s) in ${r.types.length} type(s), API ${r.version}.` },
  ok: { hue: 'green', icon: 'checkCircle', title: 'All good. Your package.xml is valid', sub: (r) => `Nothing needed fixing. ${r.componentCount} component(s) in ${r.types.length} type(s), API ${r.version}. It is returned exactly as you gave it.` },
  fixed: { hue: 'amber', icon: 'wrench', title: 'Your package.xml had issues. Stratos fixed them', sub: (r) => `${r.syntaxErrors.length} syntax problem(s) and ${r.changes.length} content fix(es). The fixed file below has ${r.componentCount} component(s) in ${r.types.length} type(s).` },
  error: { hue: 'rose', icon: 'xCircle', title: 'Nothing could be read', sub: () => 'Stratos did not find any components. Check the input and try again.' },
};

const EXAMPLE = `ApexClass: AccountService, AccountSelector
CustomField: Account.Tier__c
classes/InvoiceService.cls
lwc/accountSwitch
Flow.Case_Router
CustomLabel: Account_Switch_Title`;

function XmlBlock({ title, xml, name, onImpact }) {
  const { toast } = useApp();
  const copy = () => navigator.clipboard.writeText(xml).then(() => toast('Copied to the clipboard', 'ok'), () => toast('The browser blocked the clipboard. Select the text and copy it.', 'bad'));
  return (
    <Card title={title} actions={<>
      <Button size="sm" icon="copy" onClick={copy}>Copy</Button>
      <Button size="sm" icon="download" onClick={() => download(`${name}.txt`, xml)}>Download .txt</Button>
      <Button size="sm" icon="download" variant="ghost" onClick={() => download(`${name}.xml`, xml, 'application/xml')}>.xml</Button>
      {onImpact && <Button size="sm" variant="primary" icon="target" onClick={onImpact}>Open in Impact analysis</Button>}
    </>}>
      <pre className="code" style={{ maxHeight: 460, overflow: 'auto', margin: 0 }}>{xml}</pre>
    </Card>
  );
}

export function XmlResult({ r }) {
  const h = HEAD[r.status] || HEAD.error;
  const [sq, setSq] = useState('');
  const [tq, setTq] = useState('');
  const toImpact = () => { sessionStorage.setItem(IMPACT_HANDOFF, r.xml); navigate('/practices/impact'); };
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <div className={`gate-card hue-${h.hue}`}>
        <IconTile icon={h.icon} hue={h.hue} size={52} />
        <div className="grow">
          <div className="eyebrow">{r.status === 'created' ? 'Created' : r.status === 'ok' ? 'Checked' : r.status === 'fixed' ? 'Fixed' : 'Could not build'}</div>
          <h3>{h.title}</h3>
          <p>{h.sub(r)}</p>
        </div>
      </div>
      {(r.syntaxErrors.length > 0 || r.changes.length > 0 || r.warnings.length > 0) && (
        <div className="grid g3" style={{ alignItems: 'start' }}>
          {r.syntaxErrors.length > 0 && (
            <Card title={`Problems found (${r.syntaxErrors.length})`} subtitle="Why the XML was broken">
              <ul className="steps">{r.syntaxErrors.map((e) => <li key={e} className="small"><Icon name="xCircle" size={13} /> {e}</li>)}</ul>
            </Card>
          )}
          {r.changes.length > 0 && (
            <Card title={`What was ${r.status === 'created' ? 'cleaned up' : 'fixed'} (${r.changes.length})`}>
              <ul className="steps">{r.changes.map((e) => <li key={e} className="small"><Icon name="check" size={13} /> {e}</li>)}</ul>
            </Card>
          )}
          {r.warnings.length > 0 && (
            <Card title={`Check these (${r.warnings.length})`} subtitle="Kept as they are, but worth a look">
              <ul className="steps">{r.warnings.map((e) => <li key={e} className="small"><Icon name="alert" size={13} /> {e}</li>)}</ul>
            </Card>
          )}
        </div>
      )}
      {r.copado && (
        <Card title="From Copado" subtitle={`${r.copado.stories.length} user stor${r.copado.stories.length === 1 ? 'y' : 'ies'}${r.copado.promotions.length ? ` in ${r.copado.promotions.map((p) => p.name).join(', ')}` : ''}`}
          actions={r.copado.stories.length > 4 ? <SearchBox value={sq} onChange={setSq} placeholder="Search user stories" width={220} /> : null}>
          <div className="table-wrap" style={{ maxHeight: 240 }}>
            <table className="t"><thead><tr><th>User story</th><th>Title</th><th>Components</th></tr></thead>
              <tbody>{r.copado.stories.filter((s) => matches(sq, s.name, s.title)).map((s) => <tr key={s.id}><td className="mono small">{s.name}</td><td className="small">{s.title}</td><td>{s.components}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      {r.types.length > 0 && (
        <Card title="What is in it" subtitle="Search by type or component name" actions={<SearchBox value={tq} onChange={setTq} placeholder="Search types and components" width={260} />}>
          {tq ? (
            <div className="table-wrap" style={{ maxHeight: 280 }}>
              <table className="t"><thead><tr><th>Type</th><th>Component</th></tr></thead>
                <tbody>{r.types.flatMap((t) => t.members.filter((m) => matches(tq, t.name, m)).map((m) => [t.name, m])).slice(0, 300).map(([t, m], i) => <tr key={i}><td className="small">{t}</td><td className="mono small break">{m}</td></tr>)}</tbody>
              </table>
              {!r.types.some((t) => t.members.some((m) => matches(tq, t.name, m))) && <Empty icon="search" title="Nothing matches" />}
            </div>
          ) : <div className="row wrap" style={{ gap: 6 }}>{r.types.map((t) => <span key={t.name} className="pill" title={t.members.slice(0, 40).join(', ')} style={{ cursor: 'pointer' }} onClick={() => setTq(t.name)}>{t.name} · {t.members.length}</span>)}</div>}
        </Card>
      )}
      {r.xml && <XmlBlock title={r.status === 'ok' ? 'Your package.xml' : r.status === 'fixed' ? 'Fixed package.xml' : 'package.xml'} xml={r.xml} name="package" onImpact={toImpact} />}
      {r.destructiveXml && <XmlBlock title="destructiveChanges.xml (components Copado marks for deletion)" xml={r.destructiveXml} name="destructiveChanges" />}
    </div>
  );
}

export default function XmlGenerator() {
  const { toast } = useApp();
  const [mode, setMode] = useState('list');
  const [org, setOrg] = useState('');
  const [links, setLinks] = useState('');
  const [text, setText] = useState('');
  const [xml, setXml] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const ready = mode === 'copado' ? org && links.trim() : mode === 'list' ? text.trim() : xml.trim();
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.post('/api/tools/xmlgen/generate', { mode, org: org || undefined, links, text, xml });
      setResult(r);
      if (r.status === 'error') toast('No components could be read', 'bad');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const onFile = async (f) => { setXml(await f.text()); setMode('xml'); };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>XML generator</h1>
          <p>Build a package.xml from a Copado user story or promotion, or from a list you type. Paste one you already have and Stratos tells you it is all good, or fixes what is broken and shows each fix. Copy it, download it, or send it straight to Impact analysis.</p>
        </div>
      </div>

      <Card title="Where the components come from" actions={<Tabs value={mode} onChange={(m) => { setMode(m); setResult(null); }} tabs={[
        { id: 'list', label: 'Type a list', icon: 'pencil' }, { id: 'copado', label: 'Copado link', icon: 'link' }, { id: 'xml', label: 'Paste or fix XML', icon: 'wrench' },
      ]} />}>
        {mode === 'list' && (
          <div className="field">
            <label>One component per line, or several after a type</label>
            <textarea className="input mono tool-ta" rows={9} value={text} placeholder={EXAMPLE} onChange={(e) => setText(e.target.value)} />
            <span className="small muted">Stratos understands <span className="mono">Type: A, B</span>, <span className="mono">Type.Name</span>, file paths like <span className="mono">classes/Foo.cls</span> or <span className="mono">objects/Account/fields/Tier__c.field-meta.xml</span>, rows copied from a Copado grid, and names it can recognise such as <span className="mono">Account.Tier__c</span>.</span>
          </div>
        )}
        {mode === 'copado' && (
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <OrgSelect value={org} onChange={setOrg} label="Org where Copado runs" />
            <div className="field">
              <label>User story or promotion links</label>
              <textarea className="input mono tool-ta" rows={5} value={links} placeholder={'https://yourorg.lightning.force.com/lightning/r/copado__User_Story__c/a0X.../view\nUS-0012345\nP-0000123'} onChange={(e) => setLinks(e.target.value)} />
              <span className="small muted">Paste one or more links, record ids or names. A promotion brings in all its user stories. Deletions are kept apart in a destructiveChanges.xml.</span>
            </div>
          </div>
        )}
        {mode === 'xml' && (
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <div className="field">
              <label>Paste your package.xml</label>
              <textarea className="input mono tool-ta" rows={12} value={xml} placeholder={'<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n  ...'} onChange={(e) => setXml(e.target.value)} />
            </div>
            <div className="col">
              <Dropzone accept=".xml,.txt" onFile={onFile} title="Or drop the file" hint="package.xml or a .txt with the XML in it" />
              <p className="small muted">If it is valid, you get it back as it is with <b>All good</b>. If something is broken (unclosed tags, wrong type names, fields under CustomObject, duplicates, a missing version), Stratos fixes it and lists every fix.</p>
            </div>
          </div>
        )}
      </Card>

      <div className="runbar">
        <IconTile icon="layers" hue="blue" size={36} />
        <div className="grow small">
          <b>{mode === 'xml' ? 'Check and fix the XML' : 'Generate a package.xml'}</b>
          <div className="muted">{mode === 'copado' ? (org ? `Reads Copado in ${org}` : 'Choose the org where Copado runs') : 'Nothing is sent to Salesforce.'}</div>
        </div>
        <Button variant="primary" icon={mode === 'xml' ? 'wrench' : 'sparkles'} loading={busy} disabled={!ready} onClick={run}>{mode === 'xml' ? 'Check XML' : 'Generate XML'}</Button>
      </div>

      {result && <Reveal className="mt" watch={result}><XmlResult r={result} /></Reveal>}
    </>
  );
}
