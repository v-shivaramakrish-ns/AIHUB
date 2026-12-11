import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_LABEL, api, initials, navigate, orgLabel, timeAgo, useDismiss } from '../lib.js';
import { Icon } from '../ui.jsx';
import { useUpdateFlow } from './UpdateNotice.jsx';

export const THEMES = [
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
  { id: 'dim', label: 'Dim', icon: 'coffee' },
  { id: 'system', label: 'Auto', icon: 'monitor' },
];

export default function ProfileMenu() {
  const { health, auth, theme, setTheme, orgInfo, cloudInfo, signOut, startTour } = useApp();
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState(undefined);
  const [leaving, setLeaving] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const { info: upd } = useUpdateFlow(); // shows "Update available" in the menu after the banner is dismissed
  // The name and email come from the Cursor account that signed in.
  const user = health?.user || (auth && auth.user && auth.user.name) || 'Cursor user';
  const email = health?.email || (auth && auth.user && auth.user.email) || '';
  const guest = !!(auth && auth.user && auth.user.guest);

  useEffect(() => {
    if (open) api.get('/api/usage').then((u) => setLast(u.activities[0] || null)).catch(() => setLast(null));
  }, [open]);

  const go = (p) => { close(); navigate(p); };

  return (
    <div className="menu-anchor" ref={ref} data-tour="profile">
      <button className={`avatar ${upd?.available ? 'has-update' : ''}`} title={upd?.available ? `${user} · an update is ready` : user} onClick={() => (open ? close() : setOpen(true))} aria-haspopup="menu" aria-expanded={open}>{initials(user)}</button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-sec row" style={{ alignItems: 'center' }}>
            <div className="avatar lg">{initials(user)}</div>
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 650, fontSize: 14.5 }} className="ellipsis" title={user}>{user}</div>
              {email && <div className="small muted ellipsis" title={email}>{email}</div>}
              {guest && <div className="small muted ellipsis">Signed in with email · AI is off</div>}
              <div className="small faint ellipsis">{cloudInfo?.name || 'No cloud selected'} · {orgInfo ? orgLabel(orgInfo) : 'no org selected'}</div>
            </div>
          </div>
          <div className="divider" />
          <div className="menu-sec">
            <div className="menu-title">Theme</div>
            <div className="seg icons">
              {THEMES.map((t) => <button key={t.id} className={theme === t.id ? 'on' : ''} title={t.id === 'system' ? 'Follow the light or dark setting of your device' : t.label} onClick={() => setTheme(t.id)}><Icon name={t.icon} size={16} />{t.label}</button>)}
            </div>
          </div>
          <div className="divider" />
          <button className="menu-item guide" onClick={() => { close(); navigate('/'); startTour(); }}>
            <span className="menu-ic"><Icon name="compass" size={16} /></span>
            <span className="grow"><b>In-App Guidance</b><small>Take the guided tour of Stratos again</small></span>
            <Icon name="chevRight" size={14} />
          </button>
          <div className="divider" />
          <div className="menu-sec">
            <div className="menu-title">Last activity</div>
            {last === undefined ? <span className="small muted">Loading…</span> : !last ? <span className="small muted">No activity yet</span> : (
              <div className="small">
                <div style={{ fontWeight: 550 }}>{ACTIVITY_LABEL[last.kind] || last.kind} · {timeAgo(last.createdAt)}</div>
                <div className="muted">{last.apiCalls ?? 0} Salesforce API calls · <b style={{ color: 'var(--ok)' }}>0 AI tokens</b></div>
              </div>
            )}
          </div>
          <div className="divider" />
          <button className="menu-item" onClick={() => go('/appearance')}><Icon name="palette" size={16} />Appearance</button>
          <button className="menu-item" onClick={() => go('/notifications')}><Icon name="bell" size={16} />Notifications</button>
          <button className="menu-item" onClick={() => go('/updates')}>
            <Icon name="refresh" size={16} />
            <span className="grow">Updates</span>
            {upd?.available && <span className="upd-badge" title={`${upd.behind} change${upd.behind === 1 ? '' : 's'} ready to install. Open Updates to install.`} aria-label={`${upd.behind} update${upd.behind === 1 ? '' : 's'} ready`}>{upd.behind > 9 ? '9+' : upd.behind}</span>}
          </button>
          {health?.adminConsole && <button className="menu-item" onClick={() => go('/admin-console')}><Icon name="terminal" size={16} />Admin Console</button>}
          <div className="divider" />
          {guest && <button className="menu-item" disabled={leaving} onClick={async () => { setLeaving(true); await signOut(); }}><Icon name="sparkles" size={16} />Sign in with Cursor</button>}
          <button className="menu-item danger" disabled={leaving} onClick={async () => { setLeaving(true); await signOut(); }}><Icon name="logout" size={16} />{leaving ? 'Signing out…' : 'Sign out'}</button>
          <div className="divider" />
          <div className="menu-sec small faint" style={{ paddingTop: 4, paddingBottom: 4 }}>{health?.hosted ? 'Hosted workspace' : 'Running on this computer'}</div>
        </div>
      )}
    </div>
  );
}
