import { useCallback, useEffect, useState } from 'react';
import { api, timeAgo, useStored } from '../lib.js';
import { useApp } from '../store.jsx';
import { Button, Card, Icon } from '../ui.jsx';
import { downloadSetup } from '../setupDownload.js';
import './admin-console.css';

// The Admin Console: setup for the people who run Stratos, in levels. Each level is one thing to set, and says whether it
// is done. Runs only on the computer where Stratos is installed, and only for Admins.

const LEVELS = [
  { id: 'website', title: 'Website', sub: 'Where Stratos is opened from', icon: 'globe' },
  { id: 'repo', title: 'Repository', sub: 'Where updates come from', icon: 'download' },
  { id: 'tracking', title: 'Sign-in tracking', sub: 'Who has signed in', icon: 'users' },
  { id: 'files', title: 'Setup files', sub: 'Command files for computers', icon: 'terminal' },
  { id: 'admins', title: 'Admins', sub: 'Who can open this page', icon: 'shield' },
];

/** What each generated file is for, shown next to its download button. */
const FILE_INFO = {
  'Stratos-Setup.cmd': {
    who: 'A computer that does not have Stratos yet',
    steps: [
      'Installs Git and Node.js if they are missing.',
      'Downloads Stratos from the Git repository saved on level 2.',
      'Installs what Stratos needs, then builds it. The first run takes a few minutes.',
      'Registers the Start Stratos button for the website saved on level 1.',
      'Tells Stratos where OneDrive keeps the sign-in sheet (the OneDrive path saved on level 3).',
      'Starts Stratos and opens the website. Double-click it again later to update.',
    ],
  },
  'Stratos-Apply-Changes.cmd': {
    who: 'A computer that already has Stratos',
    steps: [
      'Finds the Stratos folder on that computer.',
      'Points Stratos at the Git repository saved on level 2, so updates come from there.',
      'Gets the latest Stratos from it, and installs again only when the code changed.',
      'Saves the website and the OneDrive path of the sign-in sheet.',
      'Restarts Stratos. Everyone signed in has to sign in again. Reports, orgs and settings are kept.',
    ],
  },
};

/** Saves text as a file in the browser. */
function saveText(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const when = (at) => (at ? timeAgo(at) : '');

function Pill({ tone, children }) {
  return <span className={`ac-pill ${tone}`}>{children}</span>;
}

/** One line of the status list: a label on the left and a coloured pill on the right. */
function StatusRow({ label, tone, text, detail }) {
  return (
    <div className="ac-line">
      <div className="grow"><b>{label}</b>{detail && <span className="small muted">{detail}</span>}</div>
      <Pill tone={tone}>{text}</Pill>
    </div>
  );
}

export default function AdminConsole() {
  const { health, toast } = useApp();
  const [level, setLevel] = useStored('ac.level', 'website');
  const [info, setInfo] = useState(null);
  const [track, setTrack] = useState(null);
  const [site, setSite] = useState('');
  const [repo, setRepo] = useState('');
  const [sheet, setSheet] = useState('');
  const [folder, setFolder] = useState('');
  const [made, setMade] = useState(null); // the files generated in this visit: { files, at }
  const [busy, setBusy] = useState('');
  const [savedRepo, setSavedRepo] = useState(false);

  const allowed = !!(health && health.adminConsole);

  const load = useCallback(async () => {
    try {
      const [h, t] = await Promise.all([api.get('/api/hosting'), api.get('/api/signin-sheet')]);
      setInfo(h);
      setTrack(t);
      setSite(h.websites[0] || '');
      setRepo(h.repo || '');
      setSheet(h.signInSheet || '');
      setFolder(h.sheetFolder || h.sheetFolderDefault || '');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }, [toast]);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  /** Saves what a field sent, then shows the answer the server gives back. */
  const save = async (label, body, done) => {
    setBusy(label);
    try {
      const h = await api.post('/api/hosting', body);
      setInfo(h);
      setTrack((t) => ({ ...(t || {}), signInSheet: h.signInSheet, signInCheck: h.signInCheck }));
      toast(done, 'ok');
      return true;
    } catch (e) {
      toast(e.message, 'bad');
      return false;
    } finally {
      setBusy('');
    }
  };

  const getSetup = async () => {
    setBusy('setup');
    try {
      await downloadSetup({ repo: info.repo, website: info.websites[0] || window.location.origin });
      toast('Setup file downloaded. Double-click it on the new computer to install Stratos.', 'ok');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy('');
    }
  };

  /** Makes the command files for the settings saved now. */
  const generate = async () => {
    setBusy('files');
    try {
      const r = await api.post('/api/setup-files', {});
      setMade({ files: r.files, at: r.at });
      setInfo((i) => ({ ...i, setupFiles: r.setupFiles }));
      toast('Setup files are ready. Download them below.', 'ok');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy('');
    }
  };

  /** Sends this admin's own sign-in through the login flow. The flow adds or updates their row, so this proves the whole path. */
  const check = async () => {
    setBusy('check');
    try {
      const r = await api.post('/api/signin-sheet/check', {});
      setTrack(r);
      if (!r.flowConfigured) toast('No login flow is set up yet. Paste its address in server/flows.json first.', 'bad');
      else if (r.check && r.check.ok) toast('The flow answered. Your row in the sign-in sheet is updated.', 'ok');
      else toast(`The flow did not answer: ${(r.check && r.check.error) || 'no reply'}`, 'bad');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy('');
    }
  };

  if (health && !health.adminConsole) {
    return health.hosted ? (
      <Card title="Admin Console" subtitle="Only on the computer where Stratos runs">
        <p className="muted">A hosted Stratos does not offer the Admin Console. Open Stratos on the computer that runs it to change the setup.</p>
      </Card>
    ) : (
      <Card title="Admin Console" subtitle="For admins only">
        {health.loginFlow === false ? (
          <p className="muted">Stratos is not connected to the users sheet yet, so everyone is a Developer, including you. The login flow has to be set up first, and Stratos needs its address in server/flows.json. After that, mark your row Admin in the sheet, then sign out and sign in again.</p>
        ) : health.profileSource !== 'sheet' ? (
          <p className="muted">Stratos could not read your profile from the users sheet when you signed in, so you are a Developer for now. Check that the login flow is running and answers with a profile, then sign out and sign in again.</p>
        ) : (
          <p className="muted">Your profile is {health.profile || 'Developer'}. The Admin Console is only for people marked Admin in the Stratos users sheet. Ask an admin to change your profile, then sign out and sign in again.</p>
        )}
      </Card>
    );
  }

  if (!info || !track) {
    return <Card title="Admin Console" subtitle="Setup"><p className="small muted">Loading…</p></Card>;
  }

  const lastCheck = track.signInCheck;
  const flowOn = !!track.flowConfigured;
  const checkOk = !!(lastCheck && lastCheck.ok);
  const statusOf = {
    website: info.websites[0] ? 'done' : 'todo',
    repo: info.repo ? 'done' : 'todo',
    tracking: flowOn && checkOk ? 'done' : flowOn ? 'warn' : 'todo',
    files: info.setupFiles?.never ? 'todo' : info.setupFiles?.stale ? 'warn' : 'done',
    admins: track.signInSheet ? 'done' : 'todo',
  };
  const stale = !!(info.setupFiles && info.setupFiles.stale);
  const current = LEVELS.find((l) => l.id === level) || LEVELS[0];
  const index = LEVELS.indexOf(current);

  return (
    <div className="ac-page">
      <header className="ac-head">
        <div>
          <h2>Admin Console</h2>
          <p className="small muted">Set up where Stratos runs, where it updates from, and how sign-ins are tracked. Go through the levels in order.</p>
        </div>
        <span className="ac-count">{Object.values(statusOf).filter((s) => s === 'done').length} of {LEVELS.length} done</span>
      </header>

      <div className="ac-wrap">
        <nav className="ac-steps" aria-label="Setup levels">
          {LEVELS.map((l, i) => (
            <button key={l.id} type="button" className={`ac-step ${statusOf[l.id]} ${l.id === current.id ? 'on' : ''}`} onClick={() => setLevel(l.id)} aria-current={l.id === current.id ? 'step' : undefined}>
              <span className="ac-num">{statusOf[l.id] === 'done' ? <Icon name="check" size={13} stroke={2.6} /> : i + 1}</span>
              <span className="grow"><b>{l.title}</b><small>{l.sub}</small></span>
            </button>
          ))}
        </nav>

        <section className="ac-panel" aria-live="polite">
          <div className="ac-panel-head">
            <span className="ac-panel-ic"><Icon name={current.icon} size={18} /></span>
            <div><h3>{index + 1}. {current.title}</h3><p className="small muted">{current.sub}</p></div>
          </div>

          {stale && current.id !== 'files' && (
            <div className="ac-callout warn">
              <Icon name="alert" size={16} />
              <div className="grow"><b>The setup files are out of date.</b> The repository, website or sign-in sheet changed since they were made. Computers using the old files will point at the old places.</div>
              <Button size="sm" variant="primary" icon="terminal" onClick={() => setLevel('files')}>Go to Setup files</Button>
            </div>
          )}

          {current.id === 'website' && (
            <div className="ac-field">
              <label htmlFor="ac-site"><b>Website that may use this Stratos</b><span className="small muted">Where the page is hosted, for example https://stratos-scc.vercel.app. Takes effect at once.</span></label>
              <div className="row">
                <input id="ac-site" className="input" value={site} onChange={(e) => setSite(e.target.value)} />
                <Button size="sm" variant="primary" icon="check" loading={busy === 'site'} disabled={!!busy || site.trim() === info.websites[0]}
                  onClick={() => save('site', { website: site }, 'Website saved. Stratos now accepts that website.')}>Save website</Button>
              </div>
            </div>
          )}

          {current.id === 'repo' && (
            <>
              <div className="ac-field">
                <label htmlFor="ac-repo"><b>Git repository for updates</b><span className="small muted">Stratos checks this repository for new versions. Use an https address.</span></label>
                <div className="row">
                  <input id="ac-repo" className="input" value={repo} onChange={(e) => setRepo(e.target.value)} />
                  <Button size="sm" variant="primary" icon="check" loading={busy === 'repo'} disabled={!!busy || repo.trim() === (info.repo || '')}
                    onClick={async () => { if (await save('repo', { repo }, 'Repository saved. Stratos will update from it.')) setSavedRepo(true); }}>Save repository</Button>
                </div>
                <span className="small muted">Current: {info.repo || 'not set'}. Checked before saving, so an unreachable repository is refused.</span>
              </div>
              {savedRepo && info.repo && (
                <div className="ac-callout">
                  <Icon name="checkCircle" size={16} />
                  <div className="grow"><b>Repository saved.</b> New computers can now install Stratos from it with the setup file.</div>
                </div>
              )}
              <div className="ac-field">
                <b>One-click setup file</b>
                <span className="small muted">The setup file pulls from the repository above and opens the website from level 1. Give it to anyone who should get this Stratos on a new computer.</span>
                <div className="row">
                  <Button size="sm" icon="download" loading={busy === 'setup'} disabled={!!busy || !info.repo} title={info.repo ? '' : 'Save a Git repository first'} onClick={getSetup}>Download setup file</Button>
                </div>
              </div>
            </>
          )}

          {current.id === 'tracking' && (
            <>
              <div className="ac-status">
                <StatusRow label="Login flow" tone={flowOn ? 'ok' : 'warn'} text={flowOn ? 'Connected' : 'Not set'}
                  detail={flowOn ? 'Sign-ins are sent to the flow in server/flows.json.' : 'Paste the flow address in server/flows.json (loginFlowUrl). Until then sign-ins are only kept in the OneDrive copy.'} />
                <StatusRow label="Last check" tone={!lastCheck ? 'muted' : checkOk ? 'ok' : 'bad'}
                  text={!lastCheck ? 'Not run' : checkOk ? 'Passed' : 'Failed'}
                  detail={!lastCheck ? 'Press Check connection after any change.' : checkOk ? `The flow answered ${when(lastCheck.at)}.` : `${lastCheck.error || 'The flow did not answer'} (${when(lastCheck.at)})`} />
              </div>

              <div className="ac-field">
                <label htmlFor="ac-sheet"><b>Sign-in sheet</b><span className="small muted">The shared Excel sheet that records every sign-in: one row per email and login type. Keep it on a SharePoint team site that several people own. Only admins edit it; people signing in need no access.</span></label>
                <div className="row">
                  <input id="ac-sheet" className="input" placeholder="https://…sharepoint.com/…/Users.xlsx" value={sheet} onChange={(e) => setSheet(e.target.value)} />
                  <Button size="sm" variant="primary" icon="check" loading={busy === 'sheet'} disabled={!!busy || sheet.trim() === (info.signInSheet || '')}
                    onClick={() => save('sheet', { signInSheet: sheet }, sheet.trim() ? 'Sign-in sheet saved.' : 'Sign-in sheet link cleared.')}>Save sheet</Button>
                  {info.signInSheet && <Button size="sm" icon="external" onClick={() => window.open(info.signInSheet, '_blank', 'noopener')}>Open sheet</Button>}
                </div>
                <span className="small muted">The link is stored on this computer only. Rows are written by the login flow.</span>
              </div>

              <div className="ac-field">
                <label htmlFor="ac-folder"><b>Where OneDrive keeps the sheet on each computer</b><span className="small muted">The path of Users.xlsx inside the OneDrive folder, for example AI Hub\Login Users\Users.xlsx. Stratos writes each sign-in into that synced copy and OneDrive uploads it. Change it when the library or folder is renamed or moved, then generate the setup files again.</span></label>
                <div className="row">
                  <input id="ac-folder" className="input" value={folder} onChange={(e) => setFolder(e.target.value)} />
                  <Button size="sm" variant="primary" icon="check" loading={busy === 'folder'} disabled={!!busy || folder.trim() === (info.sheetFolder || info.sheetFolderDefault || '')}
                    onClick={() => save('folder', { sheetFolder: folder.trim() === info.sheetFolderDefault ? '' : folder }, 'OneDrive path saved. Generate the setup files again so other computers get it.')}>Save path</Button>
                </div>
                <span className="small muted">Shipped default: {info.sheetFolderDefault || 'none'}. Applies on this computer at once. Other computers get it from the setup files.</span>
              </div>

              <div className="ac-field">
                <b>Check the connection</b>
                <span className="small muted">Sends your own sign-in through the flow. Your row is added or its last login time is updated, and the result shows above.</span>
                <div className="row">
                  <Button size="sm" variant="primary" icon="refresh" loading={busy === 'check'} disabled={!!busy || !flowOn} title={flowOn ? '' : 'Set the login flow address first'} onClick={check}>Check connection</Button>
                </div>
              </div>

              <div className="ac-moving">
                <b>If the sheet moves to another SharePoint</b>
                <ol>
                  <li><span className="ac-tag manual">In SharePoint</span>Move <code>Users.xlsx</code> to the new site or library. Keep the column names and the Excel table name.</li>
                  <li><span className="ac-tag manual">In Power Automate</span>Open the login flow, pick the new site, library, file and table in its Excel steps, and save. The flow address stays the same. Stratos cannot do this step for you, because the flow belongs to its owner&apos;s Microsoft account.</li>
                  <li><span className="ac-tag here">Here</span>Paste the new link above and press <b>Save sheet</b>.</li>
                  <li><span className="ac-tag here">Here</span>Press <b>Check connection</b>. A pass means the flow reached the new file.</li>
                  <li><span className="ac-tag here">Here</span>If the folder OneDrive syncs changed, save the new OneDrive path, then open <b>Setup files</b> and generate the files again. Each computer runs the new <code>Stratos-Apply-Changes.cmd</code> once.</li>
                </ol>
              </div>
            </>
          )}

          {current.id === 'files' && (
            <>
              <div className="ac-status">
                <StatusRow label="Setup files" tone={info.setupFiles?.never ? 'warn' : stale ? 'warn' : 'ok'}
                  text={info.setupFiles?.never ? 'Not made yet' : stale ? 'Out of date' : 'Up to date'}
                  detail={info.setupFiles?.never ? 'Generate them once the repository and website are saved.' : stale ? 'Something changed after they were made. Generate them again and send the new files out.' : `Made ${when(info.setupFiles.at)} from the settings saved now.`} />
              </div>

              <div className="ac-when">
                <b>Generate again whenever one of these changes</b>
                <ul>
                  <li><b>The Git repository</b> (level 2). Computers update from the address in their setup file.</li>
                  <li><b>The website</b> (level 1). The Start Stratos button and the allowed website come from the file.</li>
                  <li><b>The sign-in sheet link or its OneDrive path</b> (level 3). The path tells each computer which synced file to write sign-ins into.</li>
                </ul>
                <span className="small muted">A file you made earlier keeps the old places inside it. It does not follow changes by itself, so send the new files to the people who run Stratos.</span>
              </div>

              <div className="row">
                <Button variant="primary" icon="terminal" loading={busy === 'files'} disabled={!!busy || !info.repo} title={info.repo ? '' : 'Save a Git repository first'} onClick={generate}>{info.setupFiles?.never ? 'Generate setup files' : 'Generate again'}</Button>
              </div>

              {made && (
                <div className="ac-files">
                  {made.files.map((f) => {
                    const meta = FILE_INFO[f.name] || { who: '', steps: [] };
                    return (
                      <div key={f.name} className="ac-file">
                        <div className="ac-file-head">
                          <code>{f.name}</code>
                          <span className="grow" />
                          <Button size="sm" variant="primary" icon="download" onClick={() => saveText(f.name, f.text)}>Download</Button>
                        </div>
                        <span className="small"><b>Who runs it:</b> {meta.who}. Double-click it; nothing else is needed.</span>
                        <ul>{meta.steps.map((s) => <li key={s}>{s}</li>)}</ul>
                      </div>
                    );
                  })}
                  <span className="small muted">Windows may warn about a file from the internet. Choose Run anyway: the file only runs the steps listed above, and you can open it in Notepad to read them.</span>
                </div>
              )}
            </>
          )}

          {current.id === 'admins' && (
            <>
              <div className="ac-status">
                <StatusRow label="Your profile" tone={health.profile === 'Admin' ? 'ok' : 'muted'} text={health.profile || 'Developer'}
                  detail={health.profileSource === 'sheet' ? 'Read from the sign-in sheet at your last sign-in.' : 'Not read from the sheet at your last sign-in.'} />
                <StatusRow label="Who can open this page" tone={health.adminGate ? 'ok' : 'warn'} text={health.adminGate ? 'Admins only' : 'Everyone signed in'}
                  detail={health.adminGate ? 'People marked Admin in the sign-in sheet.' : 'Start Stratos with STRATOS_ADMIN_GATE=1 to limit this page to Admins.'} />
              </div>
              <ol className="ac-plain">
                <li>Everyone who signs in is added to the sheet as <b>Developer</b>.</li>
                <li>To make someone an Admin, open the sign-in sheet and change their <b>Profile</b> cell to <code>Admin</code>. Change it back to <code>Developer</code> to remove it.</li>
                <li>The change reaches that person the next time they sign out and sign in again.</li>
                <li>Only people with edit access to the sheet can change a Profile, so keep edit access to the owners.</li>
              </ol>
              <div className="row">
                <Button size="sm" icon="external" disabled={!info.signInSheet} title={info.signInSheet ? '' : 'Save the sheet link on level 3 first'} onClick={() => window.open(info.signInSheet, '_blank', 'noopener')}>Open sign-in sheet</Button>
              </div>
            </>
          )}

          <footer className="ac-nav">
            <Button size="sm" disabled={index === 0} onClick={() => setLevel(LEVELS[index - 1].id)}>Back</Button>
            <Button size="sm" variant="primary" disabled={index === LEVELS.length - 1} onClick={() => setLevel(LEVELS[index + 1].id)}>Next level</Button>
          </footer>
        </section>
      </div>
    </div>
  );
}
