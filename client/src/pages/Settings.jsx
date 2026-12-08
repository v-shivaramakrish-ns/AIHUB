import { useState } from 'react';
import { useApp } from '../store.jsx';
import { api, initials } from '../lib.js';
import { Badge, Button, Card, Icon } from '../ui.jsx';
import { THEMES } from '../components/ProfileMenu.jsx';

const PREVIEW = {
  light: { side: '#fbfbfd', main: '#f3f4f7', line: '#d3d7df' },
  dark: { side: '#0f1216', main: '#14171c', line: '#323943' },
  dim: { side: '#1a2030', main: '#1f2636', line: '#3d4960' },
};
const ACCENTS = [
  { id: 'indigo', color: '#4f46e5' }, { id: 'violet', color: '#6d43e8' }, { id: 'teal', color: '#0d8a84' },
  { id: 'green', color: '#16834c' }, { id: 'amber', color: '#b85f05' }, { id: 'rose', color: '#d02f67' },
];

const Switch = ({ on, onChange, disabled, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(!on)} />
);

function Seg({ value, options, onChange }) {
  return (
    <div className="seg" style={{ width: 'auto' }}>
      {options.map((o) => <button key={o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)} style={{ flex: 'none', padding: '0 14px' }}>{o.icon && <Icon name={o.icon} size={14} />}{o.label}</button>)}
    </div>
  );
}

function ThemePreview({ id }) {
  const half = (p) => (
    <>
      <i style={{ background: p.side }} />
      <i style={{ background: p.main }}><b style={{ width: '70%', background: 'var(--accent)' }} /><b style={{ width: '90%', background: p.line }} /><b style={{ width: '55%', background: p.line }} /></i>
    </>
  );
  if (id !== 'system') return <div className="pv">{half(PREVIEW[id])}</div>;
  return (
    <div className="pv" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <i style={{ background: PREVIEW.light.main, borderRight: 0, padding: 8, display: 'flex', flexDirection: 'column', gap: 5 }}><b style={{ width: '70%', background: 'var(--accent)' }} /><b style={{ width: '90%', background: PREVIEW.light.line }} /></i>
      <i style={{ background: PREVIEW.dark.main }}><b style={{ width: '70%', background: 'var(--accent)' }} /><b style={{ width: '90%', background: PREVIEW.dark.line }} /></i>
    </div>
  );
}

export function Appearance() {
  const { health, prefs, setPrefs, signOut } = useApp();
  const user = health?.user || 'Cursor user';
  return (
    <>
      <div className="page-head"><div><h1>Appearance</h1><p>Personalise Stratos. These choices are saved to your own workspace and follow you when you sign in again.</p></div></div>

      <Card title="Profile" subtitle="Your name and email come from the Cursor account you signed in with.">
        <div className="row" style={{ gap: 16 }}>
          <div className="avatar xl">{initials(user)}</div>
          <div className="grow">
            <div style={{ fontSize: 18, fontWeight: 650 }}>{user}</div>
            <div className="small muted">{health?.email || 'Signed in with Cursor'}</div>
          </div>
          <Button icon="logout" onClick={signOut}>Sign out</Button>
        </div>
      </Card>

      <Card className="mt" title="Theme" subtitle="Auto follows the light or dark setting of your device.">
        <div className="theme-opts">
          {THEMES.map((t) => (
            <button key={t.id} className={`theme-opt ${prefs.theme === t.id ? 'on' : ''}`} onClick={() => setPrefs({ theme: t.id })}>
              <ThemePreview id={t.id} />
              <span className="lab"><Icon name={t.icon} size={14} />{t.id === 'system' ? 'Auto (system)' : t.label}{prefs.theme === t.id && <Icon name="checkCircle" size={14} style={{ marginLeft: 'auto', color: 'var(--accent)' }} />}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card className="mt" title="Display">
        <div className="set-row">
          <div className="txt"><b>Accent colour</b><span>Used for buttons, links, charts and highlights.</span></div>
          <div className="swatches">
            {ACCENTS.map((a) => (
              <button key={a.id} className={`swatch ${(prefs.accent === 'blue' ? 'indigo' : prefs.accent) === a.id ? 'on' : ''}`} title={a.id} style={{ background: a.color }} onClick={() => setPrefs({ accent: a.id })}>
                {(prefs.accent === 'blue' ? 'indigo' : prefs.accent) === a.id && <Icon name="check" size={14} stroke={3} />}
              </button>
            ))}
          </div>
        </div>
        <div className="set-row">
          <div className="txt"><b>Density</b><span>Compact fits more on screen. Comfortable gives more breathing room.</span></div>
          <Seg value={prefs.density} onChange={(v) => setPrefs({ density: v })} options={[{ id: 'comfortable', label: 'Comfortable', icon: 'rows' }, { id: 'compact', label: 'Compact', icon: 'grid' }]} />
        </div>
        <div className="set-row">
          <div className="txt"><b>Text size</b><span>Scales the whole interface.</span></div>
          <Seg value={prefs.fontSize} onChange={(v) => setPrefs({ fontSize: v })} options={[{ id: 'small', label: 'Small' }, { id: 'default', label: 'Default' }, { id: 'large', label: 'Large' }]} />
        </div>
        <div className="set-row">
          <div className="txt"><b>Reduce motion</b><span>Turns off animations and transitions.</span></div>
          <Switch on={prefs.reduceMotion} label="Reduce motion" onChange={(v) => setPrefs({ reduceMotion: v })} />
        </div>
      </Card>
    </>
  );
}

const TRIGGERS = [
  { icon: 'shield', hue: 'blue', text: 'Readiness check finished' },
  { icon: 'compare', hue: 'violet', text: 'Org comparison finished' },
  { icon: 'checkCircle', hue: 'teal', text: 'Post-deployment check finished' },
  { icon: 'file', hue: 'amber', text: 'Document analysed or file diff finished' },
  { icon: 'wrench', hue: 'green', text: 'Fix applied to an org' },
];

export function Notifications() {
  const { notifyPrefs, updateNotifyPrefs, refreshNotes, toast } = useApp();
  const supported = 'Notification' in window;
  const [perm, setPerm] = useState(supported ? Notification.permission : 'unsupported');

  const toggleDesktop = async (on) => {
    if (!on) return updateNotifyPrefs({ desktop: false });
    if (!supported) return toast('This browser does not support desktop notifications', 'warn');
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    setPerm(p);
    if (p !== 'granted') return toast('Notifications are blocked for this site. Allow them from the lock icon in the address bar.', 'warn');
    updateNotifyPrefs({ desktop: true });
  };
  const test = async () => {
    await api.post('/api/notifications/test');
    await refreshNotes();
  };

  return (
    <>
      <div className="page-head">
        <div><h1>Notifications</h1><p>Get told when long-running work finishes, so you can switch to something else while a check runs.</p></div>
        <Button icon="bell" onClick={test}>Send test notification</Button>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' }}>
        <Card title="Channels">
          <div className="set-row">
            <span className="hue-tile hue-blue"><Icon name="bell" size={17} /></span>
            <div className="txt"><b>In-app bell</b><span>Shows the bell in the top bar with an unread count.</span></div>
            <Switch on={notifyPrefs.inApp} label="In-app bell" onChange={(v) => updateNotifyPrefs({ inApp: v })} />
          </div>
          <div className="set-row">
            <span className="hue-tile hue-violet"><Icon name="monitor" size={17} /></span>
            <div className="txt">
              <b>Desktop notifications</b>
              <span>System pop-ups through your browser, even when this tab is in the background.</span>
              <div style={{ marginTop: 4 }}>
                {perm === 'granted' ? <Badge tone="ok" dot>Browser permission granted</Badge> : perm === 'denied' ? <Badge tone="bad" dot>Blocked in browser settings</Badge> : perm === 'unsupported' ? <Badge>Not supported</Badge> : <Badge tone="warn" dot>Permission will be requested</Badge>}
              </div>
            </div>
            <Switch on={notifyPrefs.desktop && perm === 'granted'} disabled={perm === 'unsupported'} label="Desktop notifications" onChange={toggleDesktop} />
          </div>
          <div className="set-row">
            <span className="hue-tile hue-amber"><Icon name="zap" size={17} /></span>
            <div className="txt"><b>Sound</b><span>A short chime when something finishes.</span></div>
            <Switch on={notifyPrefs.sound} label="Sound" onChange={(v) => updateNotifyPrefs({ sound: v })} />
          </div>
        </Card>
        <Card title="You'll be notified when" subtitle="Notifications are stored in data/notifications.json (last 100).">
          <div className="mini-list" style={{ maxHeight: 'none' }}>
            {TRIGGERS.map((t) => (
              <div key={t.text} className="li" style={{ alignItems: 'center' }}>
                <span className={`hue-tile hue-${t.hue}`} style={{ width: 30, height: 30 }}><Icon name={t.icon} size={15} /></span>{t.text}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
