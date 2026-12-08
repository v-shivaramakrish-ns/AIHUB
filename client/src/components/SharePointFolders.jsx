import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, timeAgo } from '../lib.js';
import { Badge, Button, Card, Icon, IconTile, Modal } from '../ui.jsx';

const PURPOSE_ICON = { readiness: 'shield', sizing: 'ruler', pmd: 'code', reports: 'download', suggestions: 'message', other: 'file' };
const PURPOSE_HUE = { readiness: 'blue', sizing: 'amber', pmd: 'violet', reports: 'teal', suggestions: 'rose', other: 'slate' };
const STATE_TONE = { ready: 'ok', syncing: 'warn', skipped: 'manual' };
const STATE_LABEL = { ready: 'Ready', syncing: 'Syncing', skipped: 'Skipped' };

/** The folder picker. Only folders inside the OneDrive and SharePoint folders synced to this computer are shown. */
function Browser({ start, onPick, onClose }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState('');
  const go = (p) => {
    setError('');
    api.get(`/api/sharepoint/browse?path=${encodeURIComponent(p || '')}`).then(setView).catch((e) => setError(e.message));
  };
  useEffect(() => { go(start || ''); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="Choose a synced folder" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" disabled={!view || !view.path} onClick={() => onPick(view.path)}>Use this folder</Button></>}>
      <p className="small muted" style={{ marginBottom: 10 }}>These are the folders OneDrive keeps on this computer. If your SharePoint folder is missing, open it in SharePoint and press <b>Sync</b> first.</p>
      {error && <div className="small" style={{ color: 'var(--bad)', marginBottom: 8 }}>{error}</div>}
      {!view ? <div className="muted">Loading…</div> : (
        <>
          <div className="sp-crumb">
            <button type="button" onClick={() => go('')}>Synced folders</button>
            {view.path && <><Icon name="chevRight" size={12} /><span className="mono ellipsis" title={view.path}>{view.path}</span></>}
          </div>
          <div className="sp-list">
            {view.parent !== null && view.path && <button type="button" className="sp-dir" onClick={() => go(view.parent)}><Icon name="arrowLeft" size={15} /><span>Back</span></button>}
            {view.dirs.map((d) => (
              <button type="button" key={d.path} className="sp-dir" onClick={() => go(d.path)}>
                <Icon name="layers" size={15} /><span className="grow ellipsis">{d.name}</span>{d.hint && <small className="faint ellipsis" style={{ maxWidth: 220 }}>{d.hint.replace(/^https?:\/\//, '')}</small>}<Icon name="chevRight" size={14} />
              </button>
            ))}
            {!view.dirs.length && <div className="muted small" style={{ padding: 10 }}>{view.roots ? 'No synced OneDrive or SharePoint folders were found on this computer. Sign in to the OneDrive app and sync the library.' : 'No subfolders here. You can still use this folder.'}</div>}
          </div>
          {view.path && <div className="small muted mt">{view.fileCount} file{view.fileCount === 1 ? '' : 's'} directly in this folder.</div>}
        </>
      )}
    </Modal>
  );
}

function FolderRow({ f, savedCount, lastSavedAt, suggestions, onRemove, busy }) {
  const [open, setOpen] = useState(false);
  const sc = f.scan;
  return (
    <div className={`sp-row ${f.ok ? '' : 'bad'}`}>
      <IconTile icon={PURPOSE_ICON[f.purpose] || 'file'} hue={PURPOSE_HUE[f.purpose] || 'slate'} size={40} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row wrap" style={{ gap: 8 }}><b>{f.name}</b><Badge tone={f.ok ? 'ok' : 'bad'} dot>{f.ok ? 'Connected' : 'Not ready'}</Badge><span className="pill">{f.purposeLabel}</span></div>
        <div className="mono small muted ellipsis" title={f.path}>{f.path}</div>
        {!f.ok && <div className="small" style={{ color: 'var(--bad)', marginTop: 4 }}>{f.reason}</div>}
        {f.ok && f.purpose === 'reports' && <div className="small muted" style={{ marginTop: 4 }}>Each finished report is copied to <span className="mono">Stratos/&lt;org&gt;/&lt;kind&gt;</span> here. {savedCount} saved{lastSavedAt ? `, last ${timeAgo(lastSavedAt)}` : ''}.</div>}
        {f.ok && f.purpose === 'suggestions' && (
          <div className="small muted" style={{ marginTop: 4 }}>
            Each idea shared in Stratos is added as a row in <span className="mono">Stratos Suggestions.xlsx</span> here. The first idea creates the sheet with a column for each value, and later ideas only add rows. {suggestions.count} added{suggestions.at ? `, last ${timeAgo(suggestions.at)}` : ''}.
            {suggestions.pending > 0 && <span style={{ color: 'var(--warn)' }}> {suggestions.pending} waiting to be added.</span>}
          </div>
        )}
        {f.ok && sc && (
          <div className="small" style={{ marginTop: 4 }}>
            <span style={{ color: sc.ready ? 'var(--ok)' : 'var(--muted)' }}><b>{sc.ready}</b> ready</span>
            {sc.syncing > 0 && <span style={{ color: 'var(--warn)' }}> · <b>{sc.syncing}</b> syncing</span>}
            {sc.skipped > 0 && <span className="muted"> · {sc.skipped} skipped</span>}
            {sc.latest && <span className="muted"> · latest <b>{sc.latest.name}</b>, {timeAgo(sc.latest.modifiedAt)}</span>}
            {!sc.total && <span className="muted"> · the folder is empty. Add files and they appear here when ready.</span>}
            {sc.total > 0 && <button type="button" className="sp-toggle" onClick={() => setOpen((o) => !o)}>{open ? 'Hide files' : 'Show files'}</button>}
          </div>
        )}
        {open && sc && (
          <div className="sp-files">
            {sc.files.map((x) => (
              <div key={x.rel} className="sp-file" title={x.reason}>
                <Badge tone={STATE_TONE[x.state]}>{STATE_LABEL[x.state]}</Badge>
                <span className="grow ellipsis">{x.rel}</span>
                <span className="faint small">{timeAgo(x.modifiedAt)}</span>
                {x.reason && <span className="faint small ellipsis" style={{ maxWidth: 260 }}>{x.reason}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      <Button size="sm" variant="ghost" icon="trash" title="Disconnect this folder" disabled={busy} onClick={() => onRemove(f)} />
    </div>
  );
}

/** Connect SharePoint folders: several, each for a purpose, by link, path or the folder picker. */
export default function SharePointFolders({ onChanged, onClose }) {
  const { toast } = useApp();
  const [sp, setSp] = useState(null);
  const [purpose, setPurpose] = useState('readiness');
  const [name, setName] = useState('');
  const [input, setInput] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState('');
  const [picking, setPicking] = useState(false);

  const load = () => api.get('/api/sharepoint').then(setSp).catch((e) => setSp({ available: false, folders: [], roots: [], reason: e.message }));
  useEffect(() => { load(); }, []);
  useEffect(() => { setFound(null); }, [input, purpose]);

  if (!sp) return null;
  if (!Array.isArray(sp.purposes) || !Array.isArray(sp.folders) || !Array.isArray(sp.roots)) {
    return <Card title="SharePoint folders" subtitle="Stratos is still running an older version in the background. Close the Stratos window (or stop it with Ctrl+C), start it again, then refresh this page." style={{ marginBottom: 'var(--gap)' }} />;
  }
  if (!sp.available) return <Card title="SharePoint folders" subtitle={sp.reason} style={{ marginBottom: 'var(--gap)' }} />;

  const test = async () => {
    setBusy('check');
    try { setFound(await api.post('/api/sharepoint/check', { input, purpose })); } catch (e) { setFound({ ok: false, reason: e.message }); } finally { setBusy(''); }
  };
  const add = async () => {
    setBusy('add');
    try {
      setSp(await api.post('/api/sharepoint/folders', { name, purpose, input }));
      setInput(''); setName(''); setFound(null);
      toast('SharePoint folder connected', 'ok');
      if (onChanged) onChanged();
    } catch (e) { setFound({ ok: false, reason: e.message }); toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const remove = async (f) => {
    setBusy(f.id);
    try { setSp(await api.del(`/api/sharepoint/folders/${f.id}`)); toast('Folder disconnected. Its files stay in SharePoint.', 'ok'); if (onChanged) onChanged(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const meta = sp.purposes.find((p) => p.id === purpose);

  return (
    <Card title="SharePoint folders" subtitle="Connect the folders Stratos should use. Each one has a purpose, and Stratos only uses a file once it has finished syncing." style={{ marginBottom: 'var(--gap)' }} actions={onClose && <Button size="sm" variant="ghost" icon="x" onClick={onClose}>Close</Button>}>
      <div className="sp-roots small muted">
        <Icon name="cloud" size={14} />
        {sp.roots.length ? <>Synced on this computer: {sp.roots.map((r) => <b key={r.path} title={r.url || r.path}>{r.name}</b>).reduce((a, b) => [a, ', ', b])}</> : <>OneDrive is not reporting any synced library. Sign in to the OneDrive app, then sync your SharePoint library.</>}
      </div>

      {sp.folders.length > 0 && (
        <div className="sp-rows">
          {sp.folders.map((f) => <FolderRow key={f.id} f={f} savedCount={sp.savedCount} lastSavedAt={sp.lastSavedAt} suggestions={{ count: sp.suggestionCount || 0, at: sp.lastSuggestionAt, pending: sp.pendingSuggestions || 0 }} onRemove={remove} busy={busy === f.id} />)}
        </div>
      )}
      {sp.lastError && <div className="small mt" style={{ color: 'var(--bad)' }}>Last report copy failed: {sp.lastError}</div>}
      {sp.lastSuggestionError && <div className="small mt" style={{ color: 'var(--bad)' }}>Last idea could not be added to the sheet: {sp.lastSuggestionError}</div>}

      <div className="sp-add">
        <div className="sp-add-title">Add a folder</div>
        <div className="sp-add-grid">
          <div className="field"><label>What is it for?</label>
            <select className="select" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
              {sp.purposes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div className="field"><label>Name (optional)</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={meta ? meta.label : ''} maxLength={60} /></div>
        </div>
        <div className="field" style={{ marginTop: 10 }}>
          <label>SharePoint link or folder path</label>
          <div className="row wrap" style={{ gap: 8 }}>
            <input className="input" style={{ flex: '1 1 340px', minWidth: 0 }} value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://pwc-my.sharepoint.com/personal/…/Documents/Stratos/PMD" aria-label="SharePoint link or folder path" />
            <Button icon="layers" onClick={() => setPicking(true)}>Browse</Button>
            <Button icon="search" loading={busy === 'check'} disabled={!input.trim()} onClick={test}>Check</Button>
            <Button variant="primary" icon="plug" loading={busy === 'add'} disabled={!input.trim()} onClick={add}>Connect folder</Button>
          </div>
        </div>
        {found && (
          <div className={`sp-found ${found.ok ? 'ok' : 'bad'}`}>
            <Icon name={found.ok ? 'checkCircle' : 'xCircle'} size={16} />
            <div>
              {found.ok ? (
                <>
                  <b>Found it on this computer.</b>{found.viaLink ? ' The link matches a synced folder.' : ''}
                  <div className="mono small ellipsis" title={found.path}>{found.path}</div>
                  {found.scan && <div className="small muted">{found.scan.ready} ready · {found.scan.syncing} syncing · {found.scan.skipped} skipped{!found.scan.total ? ' · the folder is empty for now' : ''}</div>}
                </>
              ) : <><b>Not connected.</b> {found.reason}</>}
            </div>
          </div>
        )}
        <details className="sp-help">
          <summary>How do I get the link or path?</summary>
          <ol>
            <li>Open the folder in SharePoint in your browser and copy the address from the address bar. Paste it above.</li>
            <li>Or press <b>Browse</b> and click through your synced folders. No link is needed.</li>
            <li>If Stratos says the link is not on this computer, press <b>Sync</b> (or <b>Add shortcut to OneDrive</b>) in SharePoint. When the folder shows in File Explorer, press Check again.</li>
            <li>Sharing links that start with <span className="mono">…/:f:/…</span> hide the folder path and cannot be used. Use the address bar link instead.</li>
          </ol>
          <p className="small muted">Stratos reads the copy OneDrive keeps on this computer, so nothing is sent to Microsoft by Stratos and no sign-in is needed. Everyone who uses Stratos syncs the library once on their own computer.</p>
        </details>
      </div>
      {picking && <Browser start="" onClose={() => setPicking(false)} onPick={(p) => { setInput(p); setPicking(false); }} />}
    </Card>
  );
}
