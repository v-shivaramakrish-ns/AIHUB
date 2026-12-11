import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, useStored } from './lib.js';

const Ctx = createContext(null);
const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;
const DEFAULT_PREFS = { theme: 'system', accent: 'indigo', density: 'comfortable', fontSize: 'default', reduceMotion: false, tourSeen: false };
const DEFAULT_NOTIFY = { inApp: true, desktop: false, sound: false };

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.12 + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.12);
      o.stop(ctx.currentTime + i * 0.12 + 0.3);
    });
  } catch { /* audio unavailable */ }
}

export function AppProvider({ auth, children }) {
  const [registry, setRegistry] = useState(null);
  const [health, setHealth] = useState(null);
  const [cloud, setCloud] = useStored('hub.cloud.v5', '');
  const [org, setOrg] = useStored('hub.org', '');
  const [prefs, setPrefsState] = useStored('hub.prefs', DEFAULT_PREFS);
  const [notifyPrefs, setNotifyPrefs] = useState(DEFAULT_NOTIFY);
  const [sidebarOpen, setSidebarOpen] = useStored('hub.sidebar', true);
  const [orgs, setOrgs] = useState([]);
  const [orgsLoading, setOrgsLoading] = useState(false);
  const [orgsLoaded, setOrgsLoaded] = useState(false); // true once the org list has been read at least once
  const [orgsError, setOrgsError] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [handoff, setHandoff] = useState(null);
  const [notes, setNotes] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState(null);
  const [tourOpen, setTourOpen] = useState(false);
  const aiContext = useRef(null);
  const seen = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    const resolved = () => (prefs.theme === 'system' ? (systemDark() ? 'dark' : 'light') : prefs.theme);
    const apply = () => {
      root.dataset.theme = resolved();
      root.dataset.accent = prefs.accent === 'blue' ? 'indigo' : prefs.accent;
      root.dataset.density = prefs.density;
      root.dataset.font = prefs.fontSize;
      root.dataset.motion = prefs.reduceMotion ? 'reduce' : 'full';
    };
    // Changing the theme cross-fades the whole screen instead of snapping, where the browser supports it.
    if (root.dataset.theme && root.dataset.theme !== resolved() && document.startViewTransition && !prefs.reduceMotion) document.startViewTransition(apply);
    else apply();
    if (prefs.theme !== 'system' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs]);

  const toast = useCallback((text, tone = 'info') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'bad' ? 12000 : 6000);
  }, []);
  const dismissToast = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const saveSettings = useCallback(async (patch) => {
    const r = await api.post('/api/settings', patch);
    setHealth((h) => (h ? { ...h, user: r.user, aiModel: r.aiModel } : h));
    return r;
  }, []);

  /** Ends the Cursor sign-in on the server, forgets this browser's saved choices and returns to the login screen. */
  const signOut = useCallback(async () => {
    try { await api.post('/api/auth/logout'); } catch { /* the server may already have forgotten us */ }
    try { Object.keys(localStorage).filter((k) => k.startsWith('hub.')).forEach((k) => localStorage.removeItem(k)); } catch { /* storage unavailable */ }
    window.location.hash = '';
    window.location.reload();
  }, []);

  /** Pages publish a compact text summary so the assistant can answer about what is on screen. */
  const setAiContext = useCallback((ctx) => { aiContext.current = ctx; }, []);
  const askAi = useCallback((text) => { setAiDraft({ text, at: Date.now() }); setAiOpen(true); }, []);

  const setPrefs = useCallback((patch) => {
    setPrefsState((p) => ({ ...p, ...patch }));
    saveSettings({ preferences: patch }).catch((e) => toast(e.message, 'bad'));
  }, [setPrefsState, saveSettings, toast]);
  const setTheme = useCallback((theme) => setPrefs({ theme }), [setPrefs]);
  const startTour = useCallback(() => setTourOpen(true), []);
  /** Closing the tour, by finishing or skipping it, is remembered for this person so it opens by itself only once. */
  const endTour = useCallback(() => { setTourOpen(false); setPrefs({ tourSeen: true }); }, [setPrefs]);

  const updateNotifyPrefs = useCallback(async (patch) => {
    setNotifyPrefs((n) => ({ ...n, ...patch }));
    try { await saveSettings({ notifications: patch }); } catch (e) { toast(e.message, 'bad'); }
  }, [saveSettings, toast]);

  const refreshOrgs = useCallback(async (force = false) => {
    setOrgsLoading(true);
    try {
      setOrgs(await api.get(`/api/orgs${force ? '?refresh=1' : ''}`));
      setOrgsError(null);
    } catch (e) {
      setOrgsError(e.message);
    } finally {
      setOrgsLoading(false);
      setOrgsLoaded(true);
    }
  }, []);

  const notifyRef = useRef(notifyPrefs);
  notifyRef.current = notifyPrefs;
  const refreshNotes = useCallback(async () => {
    let list;
    try { list = await api.get('/api/notifications'); } catch { return; }
    if (seen.current) {
      const fresh = list.filter((n) => !n.read && !seen.current.has(n.id));
      const np = notifyRef.current;
      if (fresh.length) {
        if (np.sound) chime();
        if (np.desktop && 'Notification' in window && Notification.permission === 'granted') {
          fresh.slice(0, 3).forEach((n) => {
            const d = new Notification(n.title, { body: n.text, tag: n.id });
            d.onclick = () => { window.focus(); if (n.link) window.location.hash = n.link; d.close(); };
          });
        }
      }
    }
    seen.current = new Set(list.map((n) => n.id));
    setNotes(list);
  }, []);

  const markRead = useCallback(async (ids) => {
    setNotes(await api.post('/api/notifications/read', { ids }));
  }, []);
  const clearNotes = useCallback(async () => { setNotes(await api.del('/api/notifications')); }, []);

  useEffect(() => {
    api.get('/api/registry').then(setRegistry).catch((e) => toast(e.message, 'bad'));
    api.get('/api/health').then((h) => {
      setHealth(h);
      if (h.preferences) setPrefsState((p) => ({ ...p, ...h.preferences }));
      if (h.notifications) setNotifyPrefs(h.notifications);
    }).catch(() => {});
    refreshOrgs();
    refreshNotes();
    const onActivity = () => setTimeout(refreshNotes, 250);
    window.addEventListener('hub:activity', onActivity);
    const timer = setInterval(refreshNotes, 15000);
    return () => { window.removeEventListener('hub:activity', onActivity); clearInterval(timer); };
  }, [refreshOrgs, refreshNotes, toast, setPrefsState]);

  const connectedOrgs = useMemo(() => orgs.filter((o) => o.connected), [orgs]);

  useEffect(() => {
    if (orgs.length && org && !connectedOrgs.some((o) => o.username === org)) setOrg('');
  }, [orgs, org, connectedOrgs, setOrg]);

  const cloudInfo = registry?.clouds.find((c) => c.id === cloud) || null;
  const orgInfo = connectedOrgs.find((o) => o.username === org) || null;
  const unread = notes.filter((n) => !n.read).length;

  const value = useMemo(() => ({
    registry, health, cloud, setCloud, cloudInfo, org, setOrg, orgInfo, orgs, setOrgs, connectedOrgs, orgsLoading, orgsLoaded, orgsError, refreshOrgs,
    prefs, setPrefs, theme: prefs.theme, setTheme, notifyPrefs, updateNotifyPrefs, auth, signOut,
    notes, unread, markRead, clearNotes, refreshNotes, sidebarOpen, setSidebarOpen,
    toast, toasts, dismissToast, handoff, setHandoff, saveSettings,
    pickerOpen, setPickerOpen, aiOpen, setAiOpen, aiDraft, setAiDraft, aiContext, setAiContext, askAi, tourOpen, startTour, endTour,
  }), [registry, health, cloud, setCloud, cloudInfo, org, setOrg, orgInfo, orgs, connectedOrgs, orgsLoading, orgsLoaded, orgsError, refreshOrgs,
    prefs, setPrefs, setTheme, notifyPrefs, updateNotifyPrefs, auth, signOut, notes, unread, markRead, clearNotes, refreshNotes,
    sidebarOpen, setSidebarOpen, toast, toasts, dismissToast, handoff, saveSettings, pickerOpen, aiOpen, aiDraft, setAiContext, askAi, tourOpen, startTour, endTour]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useApp = () => useContext(Ctx);
