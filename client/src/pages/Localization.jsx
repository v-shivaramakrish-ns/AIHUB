import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, download, readFile } from '../lib.js';
import { Badge, Button, Card, Dropzone, Icon, IconTile, SearchBox, matches } from '../ui.jsx';
import Reveal from '../components/Reveal.jsx';
import './tools.css';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FROM = { excel: { tone: 'ok', label: 'Your Excel' }, ai: { tone: 'warn', label: 'Cursor' }, none: { tone: 'manual', label: 'Left out' } };

/** Saves a base64 file the server built. */
function saveBase64(b64, name, type) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  download(name, new Blob([bytes], { type }), type);
}

function Result({ r }) {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const copy = () => navigator.clipboard.writeText(r.stf).then(() => toast('Copied to the clipboard', 'ok'), () => toast('The browser blocked the clipboard. Select the text and copy it.', 'bad'));
  const partial = r.left > 0 || r.written === 0;
  const rows = r.preview.filter((p) => matches(q, p.key, p.source, p.text));
  return (
    <div className="col" style={{ gap: 'var(--gap)' }}>
      <div className={`gate-card hue-${partial ? 'amber' : 'green'}`}>
        <IconTile icon={partial ? 'alert' : 'checkCircle'} hue={partial ? 'amber' : 'green'} size={52} />
        <div className="grow">
          <div className="eyebrow">{r.language.name} · {r.language.code}</div>
          <h3>{r.written ? `Your translation file is ready: ${r.written} line${r.written === 1 ? '' : 's'}` : 'The file has no translated lines yet'}</h3>
          <p>
            {r.total} row{r.total === 1 ? '' : 's'} read from the sheet &quot;{r.sheet}&quot;: {r.fromExcel} translated in your Excel{r.fromAi ? `, ${r.fromAi} translated by Cursor` : ''}{r.left ? `, ${r.left} left out because they have no translation` : ''}.
          </p>
        </div>
        <div className="row wrap" style={{ gap: 8, alignSelf: 'center' }}>
          <Button variant="primary" icon="download" disabled={!r.written} onClick={() => download(r.filename, r.stf, 'text/plain;charset=utf-8')}>Download {r.filename}</Button>
          {r.review && <Button icon="file" onClick={() => saveBase64(r.review.base64, r.review.name, XLSX_MIME)}>Review sheet (.xlsx)</Button>}
        </div>
      </div>

      {(r.warnings.length > 0 || r.skipped.length > 0) && (
        <div className="grid g2" style={{ alignItems: 'start' }}>
          {r.warnings.length > 0 && (
            <Card title={`Check these (${r.warnings.length})`} subtitle="The file is still created">
              <ul className="steps">{r.warnings.map((w) => <li key={w} className="small"><Icon name="alert" size={13} /> {w}</li>)}</ul>
            </Card>
          )}
          {r.skipped.length > 0 && (
            <Card title={`Rows that could not be used (${r.skipped.length})`} subtitle="They are not in the file">
              <ul className="steps">{r.skipped.slice(0, 30).map((s, i) => <li key={i} className="small"><Icon name="xCircle" size={13} /> {s.key ? <span className="mono">{s.key}</span> : null} {s.reason}</li>)}</ul>
            </Card>
          )}
        </div>
      )}

      <Card title="What is in the file" subtitle={r.preview.length < r.total ? `The first ${r.preview.length} of ${r.total} rows. The download has all of them.` : 'Every row of your Excel'}
        actions={<SearchBox value={q} onChange={setQ} placeholder="Search keys and text" width={240} />}>
        <div className="table-wrap" style={{ maxHeight: 340 }}>
          <table className="t">
            <thead><tr><th>Key</th><th>Label</th><th>Localized text</th><th>From</th></tr></thead>
            <tbody>{rows.slice(0, 300).map((p) => (
              <tr key={p.key}>
                <td className="mono small break">{p.key}</td>
                <td className="small">{p.source}</td>
                <td className="small">{p.text || <span className="faint">none</span>}</td>
                <td><Badge tone={FROM[p.from].tone}>{FROM[p.from].label}</Badge></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {rows.length > 300 && <p className="small muted" style={{ marginBottom: 0 }}>Showing 300 of {rows.length} matching rows. Narrow the search to see others.</p>}
      </Card>

      <Card title="The file" subtitle="Exactly what is downloaded (UTF-8, as Salesforce needs)"
        actions={<><Button size="sm" icon="copy" onClick={copy}>Copy</Button><Button size="sm" icon="download" disabled={!r.written} onClick={() => download(r.filename, r.stf, 'text/plain;charset=utf-8')}>Download .stf</Button></>}>
        <pre className="code" style={{ maxHeight: 420, overflow: 'auto', margin: 0 }}>{r.stf}</pre>
      </Card>

      <Card title="Importing it into Salesforce">
        <ol className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
          <li>In Setup, open <b>Translation Language Settings</b> and make sure <b>{r.language.name} ({r.language.code})</b> is added and active.</li>
          <li>Open <b>Translation Workbench &gt; Import</b>, choose the downloaded .stf file and import it.</li>
          <li>Check a few labels in the {r.language.name} user interface. Anything Cursor translated is marked in the review sheet.</li>
        </ol>
      </Card>
    </div>
  );
}

export default function Localization() {
  const { toast, auth } = useApp();
  const guest = !!(auth && auth.user && auth.user.guest);
  const [info, setInfo] = useState(null);
  const [file, setFile] = useState(null);
  const [lang, setLang] = useState('');
  const [other, setOther] = useState('');
  const [otherName, setOtherName] = useState('');
  const [ai, setAi] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [tplOpen, setTplOpen] = useState(false);

  useEffect(() => { api.get('/api/tools/localization/info').then(setInfo).catch((e) => toast(e.message, 'bad')); }, [toast]);

  const code = lang === '__other' ? other.trim() : lang;
  const useAi = ai && !guest;
  const getTemplate = async () => {
    try { const t = await api.get('/api/tools/localization/template'); saveBase64(t.base64, t.name, XLSX_MIME); } catch (e) { toast(e.message, 'bad'); }
  };
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.post('/api/tools/localization/generate', { file: await readFile(file), language: code, languageName: lang === '__other' ? otherName : undefined, ai: useAi });
      setResult(r);
      if (!r.written) toast('No row had a translation yet', 'bad');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><a href="#/practices">Code &amp; health</a></div>
          <h1>Localization</h1>
          <p>Give Stratos an Excel of API names, labels and translations and get back the <span className="mono">.stf</span> translation file Salesforce imports in Translation Workbench. Rows without a translation can be translated by Cursor and are marked for you to review.</p>
        </div>
      </div>

      <div className={`card acc ${tplOpen ? 'open' : ''}`}>
        <div className="card-head acc-head" role="button" tabIndex={0} aria-expanded={tplOpen} aria-controls="loc-template-body"
          onClick={() => setTplOpen((o) => !o)}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setTplOpen((o) => !o); } }}>
          <div className="acc-title">
            <Icon name={tplOpen ? 'chevDown' : 'chevRight'} size={18} />
            <div><h3>1. Start from the template</h3><p>{tplOpen ? 'One row for each label. The Guide sheet inside the template explains every column.' : 'Download the Excel, then fill one row for each label. Open this to see what goes in each column.'}</p></div>
          </div>
          <div className="row"><Button variant="primary" icon="download" onClick={(e) => { e.stopPropagation(); getTemplate(); }}>Download the Excel template</Button></div>
        </div>
        {tplOpen && (
          <div id="loc-template-body">
            {info ? (
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Column</th><th>What goes there</th><th>Example</th></tr></thead>
                  <tbody>{info.columns.map((c) => <tr key={c.label}><td><b>{c.label}</b></td><td className="small">{c.what}</td><td className="mono small break">{c.example}</td></tr>)}</tbody>
                </table>
              </div>
            ) : <p className="muted small">Loading...</p>}
            <p className="small muted" style={{ marginBottom: 0 }}>The key in the file is <span className="mono">Metadata Type.API Name.Label Type</span>, for example <span className="mono">CustomField.iQuoteCustomSettings__c.ProfileName.FieldLabel</span>. If you already have whole keys, put them in <b>Full Key</b> instead.</p>
          </div>
        )}
      </div>

      <Card className="mt" title="2. Your Excel and the language" subtitle="The language code goes into the header of the file">
        <div className="grid g2" style={{ alignItems: 'start' }}>
          <Dropzone accept=".xlsx" file={file} onFile={(f) => { setFile(f); setResult(null); }} title="Drop your Excel here" hint="The filled template, as .xlsx" />
          <div className="col" style={{ gap: 12 }}>
            <div className="field">
              <label htmlFor="loc-lang">Translate into</label>
              <select id="loc-lang" className="select" value={lang} onChange={(e) => setLang(e.target.value)}>
                <option value="">Choose a language</option>
                {(info ? info.languages : []).map((l) => <option key={l.code} value={l.code}>{l.name} ({l.code})</option>)}
                <option value="__other">Another language code...</option>
              </select>
            </div>
            {lang === '__other' && (
              <div className="grid g2">
                <div className="field"><label htmlFor="loc-code">Salesforce language code</label><input id="loc-code" className="input mono" value={other} placeholder="for example de or fr_CA" onChange={(e) => setOther(e.target.value)} /></div>
                <div className="field"><label htmlFor="loc-name">Language name (optional)</label><input id="loc-name" className="input" value={otherName} placeholder="for example Afrikaans" onChange={(e) => setOtherName(e.target.value)} /></div>
              </div>
            )}
            <label className={`opt ${useAi ? 'on' : ''}`} style={guest ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}>
              <input type="checkbox" checked={useAi} disabled={guest} onChange={(e) => setAi(e.target.checked)} />
              <span>
                <b>Let Cursor translate rows that have no Localized Text</b>
                <span className="small muted" style={{ display: 'block' }}>{guest ? 'Sign in with Cursor to use this. Without it, those rows are left out of the file.' : 'The labels of those rows are sent to Cursor, through your own account. Its translations are marked in a review sheet so you can check them.'}</span>
              </span>
            </label>
          </div>
        </div>
      </Card>

      <div className="runbar">
        <IconTile icon="type" hue="violet" size={36} />
        <div className="grow small">
          <b>Create the translation file</b>
          <div className="muted">{!file ? 'Add your Excel first' : !code ? 'Choose the language' : `${file.name} into ${code}${useAi ? ', with Cursor filling the blanks' : ''}. Nothing is sent to Salesforce.`}</div>
        </div>
        <Button variant="primary" icon="sparkles" loading={busy} disabled={!file || !code} onClick={run}>Create .stf file</Button>
      </div>

      {result && <Reveal className="mt" watch={result}><Result r={result} /></Reveal>}
    </>
  );
}
