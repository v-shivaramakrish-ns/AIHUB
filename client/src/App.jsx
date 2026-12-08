import { useEffect, useState } from 'react';
import { useApp } from './store.jsx';
import { useRoute } from './lib.js';
import { Icon, Logo } from './ui.jsx';
import ProfileMenu from './components/ProfileMenu.jsx';
import NotificationBell from './components/NotificationBell.jsx';
import CloudPicker, { CloudPill } from './components/CloudPicker.jsx';
import AiAssistant from './components/AiAssistant.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Readiness from './pages/Readiness.jsx';
import Compare from './pages/Compare.jsx';
import Orgs from './pages/Orgs.jsx';
import History from './pages/History.jsx';
import Logs from './pages/Logs.jsx';
import Quality from './pages/Quality.jsx';
import Connections from './pages/Connections.jsx';
import Usage from './pages/Usage.jsx';
import Practices from './pages/Practices.jsx';
import PmdScan from './pages/PmdScan.jsx';
import StorySizing from './pages/StorySizing.jsx';
import OrgHealth from './pages/OrgHealth.jsx';
import Pulse from './pages/Pulse.jsx';
import Gate from './pages/Gate.jsx';
import TestCases from './pages/TestCases.jsx';
import ValidateFeature from './pages/ValidateFeature.jsx';
import Activity from './pages/Activity.jsx';
import Roadmap from './pages/Roadmap.jsx';
import { Appearance, Notifications } from './pages/Settings.jsx';

const NAV = [
  { group: 'Workspace', items: [
    { id: '', label: 'Dashboard', icon: 'home' },
    { id: 'history', label: 'Reports', icon: 'clock' },
    { id: 'logs', label: 'Logs', icon: 'rows' },
  ] },
  { group: 'Quality', items: [
    { id: 'quality', label: 'Overview', icon: 'clipboard' },
  ] },
  { group: 'Best practices', items: [
    { id: 'practices', label: 'Overview', icon: 'award' },
  ] },
  { group: 'Insights', items: [
    { id: 'insights', label: 'Salesforce Pulse', icon: 'news' },
    { id: 'activity', label: 'Activity', icon: 'history' },
    { id: 'roadmap', label: 'Roadmap', icon: 'route' },
  ] },
  { group: 'Settings', items: [
    { id: 'connections', label: 'Connections', icon: 'plug' },
    { id: 'orgs', label: 'Connected orgs', icon: 'db', count: true },
    { id: 'usage', label: 'Plan & usage', icon: 'gauge' },
  ] },
];

// Page titles for the top bar. Pages opened from an overview or the dashboard show their parent as a link.
const TITLES = {
  '': 'Dashboard', history: 'Reports', logs: 'Logs', quality: 'Quality', practices: 'Best practices', insights: 'Salesforce Pulse', activity: 'Activity', roadmap: 'Roadmap',
  connections: 'Connections', orgs: 'Connected orgs', usage: 'Plan & usage', notifications: 'Notifications', appearance: 'Appearance',
  readiness: 'Org readiness', compare: 'Compare', gate: 'Deployment gate',
  'quality/testcases': 'Test Case Generator', 'quality/validate': 'Validate feature',
  'practices/pmd': 'PMD code scan', 'practices/sizing': 'Story sizing', 'practices/health': 'Org health',
};
const PARENT = {
  readiness: ['Dashboard', '/'], compare: ['Dashboard', '/'], gate: ['Dashboard', '/'],
  'quality/testcases': ['Quality', '/quality'], 'quality/validate': ['Quality', '/quality'],
  'practices/pmd': ['Best practices', '/practices'], 'practices/sizing': ['Best practices', '/practices'], 'practices/health': ['Best practices', '/practices'],
};

/** Tells the user when the connection is offline or requests are unusually slow. */
function NetBanner() {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [slow, setSlow] = useState(0);
  const [poor, setPoor] = useState(false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    const s = (e) => setSlow(e.detail.count);
    const conn = navigator.connection;
    const check = () => setPoor(!!conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '') || conn.rtt > 800 || (conn.downlink && conn.downlink < 0.6)));
    check();
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('hub:slow', s);
    conn?.addEventListener?.('change', check);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('hub:slow', s); conn?.removeEventListener?.('change', check); };
  }, []);
  if (offline) return <div className="net-banner offline"><Icon name="wifi" size={16} />You are offline. Salesforce calls and live feeds will fail until the connection is back.</div>;
  if (slow || poor) return <div className="net-banner slow"><Icon name="wifi" size={16} />{poor ? 'Your internet connection looks slow.' : 'This is taking longer than usual.'} Salesforce responses may be delayed. Stratos keeps working in the background.</div>;
  return null;
}

export default function App() {
  const route = useRoute();
  const page = route[0] || '';
  const key = (page === 'practices' || page === 'quality') && route[1] ? `${page}/${route[1]}` : page;
  const { connectedOrgs, toasts, dismissToast, sidebarOpen, setSidebarOpen } = useApp();
  const toggle = () => setSidebarOpen((o) => !o);
  const parent = PARENT[key] || (page === 'compare' ? PARENT.compare : null);
  const title = TITLES[key] || TITLES[page] || 'Dashboard';

  let view;
  switch (key) {
    case 'readiness': view = <Readiness />; break;
    case 'compare': view = <Compare tab={route[1]} />; break;
    case 'orgs': view = <Orgs />; break;
    case 'history': view = <History id={route[1]} />; break;
    case 'logs': case 'errors': view = <Logs />; break;
    case 'connections': case 'integrations': view = <Connections />; break;
    case 'usage': view = <Usage />; break;
    case 'notifications': view = <Notifications />; break;
    case 'appearance': view = <Appearance />; break;
    case 'practices': view = <Practices />; break;
    case 'practices/pmd': view = <PmdScan />; break;
    case 'practices/sizing': view = <StorySizing />; break;
    case 'practices/health': view = <OrgHealth />; break;
    case 'insights': view = <Pulse />; break;
    case 'gate': view = <Gate />; break;
    case 'quality': view = <Quality />; break;
    case 'quality/testcases': view = <TestCases />; break;
    case 'quality/validate': view = <ValidateFeature />; break;
    case 'activity': view = <Activity />; break;
    case 'roadmap': view = <Roadmap />; break;
    default: view = <Dashboard />;
  }

  return (
    <div className={`app ${sidebarOpen ? '' : 'collapsed'}`}>
      <aside className="sidebar" aria-hidden={!sidebarOpen}>
        <div className="sidebar-inner">
          <div className="brand">
            <button className="brand-mark" onClick={toggle} title="Hide menu"><Logo size={34} /></button>
            <a href="#/" className="brand-text grow"><div className="brand-name">Stratos</div><div className="brand-sub">Salesforce command center</div></a>
            <button className="side-close" onClick={toggle} title="Collapse menu" aria-label="Collapse menu"><Icon name="chevsLeft" size={16} stroke={2.2} /></button>
          </div>
          <nav className="nav">
            {NAV.map((g) => (
              <div key={g.group}>
                <div className="nav-label">{g.group}</div>
                {g.items.map((n) => (
                  <a key={n.id} href={`#/${n.id}`} className={page === n.id ? 'active' : ''}>
                    <Icon name={n.icon} size={17} />{n.label}
                    {n.count && <span className="count" title="Orgs connected to Stratos">{connectedOrgs.length}</span>}
                  </a>
                ))}
              </div>
            ))}
          </nav>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          {!sidebarOpen && <button className="side-close" style={{ marginLeft: 0 }} onClick={toggle} title="Open menu" aria-label="Open menu"><Icon name="chevsRight" size={16} stroke={2.2} /></button>}
          {!sidebarOpen && <button className="brand-mark" onClick={toggle} title="Show menu"><Logo size={30} /></button>}
          <div className="crumbs">
            <span>Stratos</span><Icon name="chevRight" size={14} />
            {parent && <><a href={`#${parent[1]}`}>{parent[0]}</a><Icon name="chevRight" size={14} /></>}
            <b>{title}</b>
          </div>
          <div className="spacer" />
          <CloudPill />
          <NotificationBell />
          <ProfileMenu />
        </header>
        <div className="content" key={key}>{view}</div>
      </main>
      <NetBanner />
      <CloudPicker />
      <AiAssistant />
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast" role="status">
            <span style={{ color: `var(--${t.tone === 'bad' ? 'bad' : t.tone === 'ok' ? 'ok' : t.tone === 'warn' ? 'warn' : 'info'})` }}><Icon name={t.tone === 'bad' ? 'xCircle' : t.tone === 'ok' ? 'checkCircle' : 'info'} /></span>
            <span className="grow">{t.text}</span>
            <button className="toast-x" onClick={() => dismissToast(t.id)} title="Dismiss" aria-label="Dismiss"><Icon name="x" size={14} stroke={2.4} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
