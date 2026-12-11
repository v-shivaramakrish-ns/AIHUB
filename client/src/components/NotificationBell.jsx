import { useCallback, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_HUE, ACTIVITY_ICON, JOB_LABEL, jobLink, navigate, timeAgo, useDismiss, useRunning } from '../lib.js';
import { Button, Icon } from '../ui.jsx';
import { jobNow } from './RunningTray.jsx';

const TONE_HUE = { ok: 'green', bad: 'rose', warn: 'amber' };

export default function NotificationBell() {
  const { notes, unread, markRead, clearNotes, notifyPrefs } = useApp();
  const { running } = useRunning();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  if (!notifyPrefs.inApp) return null;

  const openNote = (n) => {
    if (!n.read) markRead([n.id]);
    if (n.link) navigate(n.link);
    setOpen(false);
  };

  return (
    <div className="menu-anchor" ref={ref}>
      <button className="icon-btn" title="Notifications" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="bell" size={18} />
        {running.length > 0 && <span className="bell-run" title="Something is running" />}
        {unread > 0 && <span className="badge-n">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="menu" role="menu" style={{ width: 380 }}>
          <div className="row" style={{ padding: '8px 10px 6px' }}>
            <b className="grow">Notifications</b>
            {unread > 0 && <Button size="sm" variant="ghost" icon="check" onClick={() => markRead(null)}>Mark all read</Button>}
            {notes.length > 0 && <Button size="sm" variant="ghost" icon="trash" title="Clear all" onClick={clearNotes} />}
          </div>
          <div className="divider" />
          {running.length > 0 && (
            <div className="note-live">
              <div className="small faint" style={{ padding: '2px 12px 6px' }}>In progress</div>
              {running.map((j) => {
                const now = jobNow(j);
                return (
                  <div key={j.id} className="note" onClick={() => { navigate(jobLink(j)); setOpen(false); }}>
                    <span className="hue-tile hue-blue"><span className="spin" /></span>
                    <div className="grow">
                      <div className="t">{j.title || JOB_LABEL[j.kind] || j.kind}</div>
                      <div className="x">{now.label}{now.detail ? ` · ${now.detail}` : ''} · {now.pct}%</div>
                      <div className="bar" style={{ height: 5, marginTop: 6 }}><i style={{ width: `${now.pct}%`, background: 'var(--accent)', transition: 'width .6s' }} /></div>
                    </div>
                  </div>
                );
              })}
              <div className="divider" />
            </div>
          )}
          {!notes.length ? (
            <div className="empty" style={{ padding: '28px 16px' }}>
              <div className="ic"><Icon name="bell" size={20} /></div>
              <b>You're all caught up</b>
              <span className="small">You'll be notified here when a check or comparison finishes.</span>
            </div>
          ) : (
            <div className="note-list">
              {notes.map((n) => (
                <div key={n.id} className={`note ${n.read ? '' : 'unread'}`} onClick={() => openNote(n)}>
                  <span className={`hue-tile hue-${TONE_HUE[n.tone] || ACTIVITY_HUE[n.kind] || 'blue'}`}><Icon name={ACTIVITY_ICON[n.kind] || 'bell'} size={16} /></span>
                  <div className="grow">
                    <div className="t">{n.title}</div>
                    {n.text && <div className="x">{n.text}</div>}
                    <div className="small faint">{timeAgo(n.at)}</div>
                  </div>
                  {!n.read && <span className="dot-u" />}
                </div>
              ))}
            </div>
          )}
          <div className="divider" />
          <button className="menu-item" onClick={() => { setOpen(false); navigate('/notifications'); }}><Icon name="bell" size={16} />Notification settings</button>
        </div>
      )}
    </div>
  );
}
