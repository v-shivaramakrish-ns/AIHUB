import { useEffect, useState } from 'react';
import { useApp } from './store.jsx';
import { useRoute } from './lib.js';
import { Icon, IconTile, Logo } from './ui.jsx';
import ProfileMenu from './components/ProfileMenu.jsx';
import NotificationBell from './components/NotificationBell.jsx';
import CloudPicker from './components/CloudPicker.jsx';
import AiAssistant from './components/AiAssistant.jsx';
import RunningTray from './components/RunningTray.jsx';
import GuestAiChip from './components/GuestAiChip.jsx';
import ReviewFile from './pages/ReviewFile.jsx';
import Tour from './components/Tour.jsx';
import UpdateNotice from './components/UpdateNotice.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import { PageTransition } from './components/Motion.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { motion } from 'motion/react';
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
import ImpactAnalysis from './pages/ImpactAnalysis.jsx';
import XmlGenerator from './pages/XmlGenerator.jsx';
import KnowYourOrg from './pages/KnowYourOrg.jsx';
import Pulse from './pages/Pulse.jsx';
import Gate from './pages/Gate.jsx';
import TestCases from './pages/TestCases.jsx';
import ValidateFeature from './pages/ValidateFeature.jsx';
import Activity from './pages/Activity.jsx';
import Roadmap from './pages/Roadmap.jsx';
import AdminConsole from './pages/AdminConsole.jsx';
import { Appearance, Notifications } from './pages/Settings.jsx';
import Updates from './pages/Updates.jsx';
import Sources from './pages/Sources.jsx';

// The menu is grouped by what a person wants to do, and every item opens a page directly. `hint` is the tooltip,
// `needs` hides an item until the chosen cloud offers it.
const NAV = [
  { group: null, items: [
    { id: '', label: 'Dashboard', icon: 'home', hint: 'Your overview: what ran, what passed and what needs attention' },
  ] },
  { group: 'Deliver', items: [
    { id: 'gate', label: 'Deployment gate', icon: 'rocket', hint: 'Validate, scan and test a release before it is approved' },
    { id: 'compare', label: 'Compare', icon: 'compare', hint: 'See what differs between orgs, packages, zips and files' },
  ] },
  { group: 'Quality', items: [
    { id: 'quality/testcases', label: 'Test cases', icon: 'flask', hint: 'Turn a Jira story into ready-to-run test cases' },
    { id: 'quality/validate', label: 'Validate a feature', icon: 'checkCircle', hint: 'Check test cases against an org and get a report' },
  ] },
  { group: 'Code & health', items: [
    { id: 'practices/pmd', label: 'Code review', icon: 'code', hint: 'PMD, best practices and governor limits, with AI fixes you can deploy' },
    { id: 'practices/impact', label: 'Impact analysis', icon: 'target', hint: 'Every place a package.xml component is used in an org, and the features it touches' },
    { id: 'practices/xml', label: 'XML generator', icon: 'layers', hint: 'Build a package.xml from Copado or a list, or fix a broken one' },
    { id: 'practices/sizing', label: 'Effort estimation', icon: 'ruler', hint: 'Estimate story points for a set of user stories' },
    { id: 'practices/health', label: 'Org health', icon: 'activity', hint: 'Score an org on limits, security and technical debt' },
    { id: 'practices/org', label: 'Know your org', icon: 'globe', hint: 'Limits, licenses, clouds, packages, storage and metadata headroom' },
  ] },
  { group: 'Insights', items: [
    { id: 'history', label: 'Reports', icon: 'clock', hint: 'Every report you have run, ready to open or download' },
    { id: 'insights', label: 'Salesforce Pulse', icon: 'news', hint: 'The current release, what is next and maintenance windows' },
    { id: 'activity', label: 'Activity', icon: 'history', hint: 'A timeline of what you did and the effort it saved' },
    { id: 'roadmap', label: 'Roadmap', icon: 'flag', hint: 'The road to your next release' },
  ] },
  // The cloud you work on lives here: the first item opens the cloud picker, and the items below it exist only for clouds that offer them.
  { group: 'Cloud specific', items: [
    { id: '@cloud', action: 'cloud', icon: 'layers', label: 'Choose your cloud', hint: 'Pick the Salesforce cloud you work on. Tools and documents adapt to it' },
    { id: 'readiness', label: 'Org readiness', icon: 'shield', needs: 'readiness', hint: 'Check an org against your readiness document and fix what can be fixed' },
  ] },
  { group: 'Setup', items: [
    { id: 'orgs', label: 'Connected orgs', icon: 'db', count: true, hint: 'The Salesforce orgs Stratos can work with' },
    { id: 'connections', label: 'Connections', icon: 'plug', hint: 'Jira, SharePoint, GitHub and the tools on this computer' },
    { id: 'usage', label: 'Plan & usage', icon: 'gauge', hint: 'Your Cursor plan, usage and time saved' },
    { id: 'sources', label: 'Sources', icon: 'book', hint: 'Where the rules, limits and checks in every feature come from' },
    { id: 'logs', label: 'Logs', icon: 'rows', hint: 'Errors and warnings, in case something goes wrong' },
  ] },
];

// Page titles for the top bar. Pages opened from an overview or the dashboard show their parent as a link.
const TITLES = {
  '': 'Dashboard', history: 'Reports', logs: 'Logs', quality: 'Quality', practices: 'Code & health', insights: 'Salesforce Pulse', activity: 'Activity', roadmap: 'Roadmap',
  connections: 'Connections', orgs: 'Connected orgs', usage: 'Plan & usage', sources: 'Sources', notifications: 'Notifications', appearance: 'Appearance',
  updates: 'Updates', 'admin-console': 'Admin Console',
  readiness: 'Org readiness', compare: 'Compare', gate: 'Deployment gate',
  'quality/testcases': 'Test cases', 'quality/validate': 'Validate a feature',
  'practices/pmd': 'Code review', 'practices/sizing': 'Effort estimation', 'practices/health': 'Org health',
  'practices/impact': 'Impact analysis', 'practices/xml': 'XML generator', 'practices/org': 'Know your org',
  review: 'Issues in a file',
};
const PARENT = {
  review: ['Code review', '/practices/pmd'],
  'quality/testcases': ['Quality', '/quality'], 'quality/validate': ['Quality', '/quality'],
  ...Object.fromEntries(['pmd', 'sizing', 'health', 'impact', 'xml', 'org'].map((t) => [`practices/${t}`, ['Code & health', '/practices']])),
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
  const { connectedOrgs, cloudInfo, toasts, dismissToast, sidebarOpen, setSidebarOpen, health, prefs, startTour, setPickerOpen } = useApp();
  const toggle = () => setSidebarOpen((o) => !o);

  // The first time someone signs in, the guided tour opens by itself. After that only the profile menu starts it.
  useEffect(() => {
    if (!health || prefs.tourSeen) return undefined;
    const t = setTimeout(startTour, 1100);
    return () => clearTimeout(t);
  }, [health, prefs.tourSeen, startTour]);
  const parent = PARENT[key] || null;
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
    case 'sources': view = <Sources />; break;
    case 'notifications': view = <Notifications />; break;
    case 'appearance': view = <Appearance />; break;
    case 'updates': view = <Updates />; break;
    case 'practices': view = <Practices />; break;
    case 'practices/pmd': view = <PmdScan />; break;
    case 'practices/sizing': view = <StorySizing />; break;
    case 'practices/health': view = <OrgHealth />; break;
    case 'practices/impact': view = <ImpactAnalysis />; break;
    case 'practices/xml': view = <XmlGenerator />; break;
    case 'practices/org': view = <KnowYourOrg />; break;
    case 'insights': view = <Pulse />; break;
    case 'gate': view = <Gate />; break;
    case 'quality': view = <Quality />; break;
    case 'quality/testcases': view = <TestCases />; break;
    case 'quality/validate': view = <ValidateFeature />; break;
    case 'activity': view = <Activity />; break;
    case 'review': view = <ReviewFile runId={route[1]} file={route[2] ? decodeURIComponent(route[2]) : ''} line={Number(route[3]) || 0} />; break;
    case 'roadmap': view = <Roadmap />; break;
    case 'admin-console': view = <AdminConsole />; break;
    default: view = <Dashboard />;
  }

  // The Admin Console on a page of its own (opened from its "New tab" button): no menu, the whole window for the work.
  if (page === 'admin-console' && route[1] === 'full') {
    return (
      <div className="ac-fullpage">
        <header className="ac-fullbar">
          <a href="#/" className="ac-fullbrand" title="Open Stratos"><Logo size={26} /><b>Stratos</b></a>
          <span className="ac-fullbar-t">Admin Console</span>
          <div className="spacer" />
          <a className="ac-toggle" href="#/admin-console"><Icon name="chevRight" size={13} />Back to Stratos</a>
        </header>
        <AdminConsole full />
        <div className="toasts">
          {toasts.map((t) => (
            <div key={t.id} className="toast" role="status">
              <span className="grow">{t.text}</span>
              <button className="toast-x" onClick={() => dismissToast(t.id)} title="Dismiss" aria-label="Dismiss"><Icon name="x" size={14} stroke={2.4} /></button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`app ${sidebarOpen ? '' : 'collapsed'}`}>
      <aside className="sidebar" aria-hidden={!sidebarOpen} data-tour="sidebar">
        <div className="sidebar-inner">
          <div className="brand">
            <button className="brand-mark" onClick={toggle} title="Hide menu"><Logo size={34} /></button>
            <a href="#/" className="brand-text grow"><div className="brand-name">Stratos</div><div className="brand-sub">Salesforce command center</div></a>
            <button className="side-close" onClick={toggle} title="Collapse menu" aria-label="Collapse menu"><Icon name="chevsLeft" size={16} stroke={2.2} /></button>
          </div>
          <nav className="nav" aria-label="Main">
            {NAV.map((g) => {
              const items = g.items.filter((n) => !n.needs || (cloudInfo && cloudInfo[n.needs]));
              if (!items.length) return null;
              return (
                <div key={g.group || 'top'} className="nav-group">
                  {g.group && <div className="nav-label">{g.group}</div>}
                  {items.map((n) => {
                    if (n.action === 'cloud') {
                      return (
                        <a key={n.id} href="#/" role="button" data-tour="cloud" className={`nav-cloud ${cloudInfo ? '' : 'unset'}`} title={cloudInfo ? `Working in ${cloudInfo.name}. Click to switch cloud` : n.hint}
                          onClick={(e) => { e.preventDefault(); setPickerOpen(true); }}>
                          {cloudInfo ? <IconTile icon={cloudInfo.icon || 'cloud'} hue={cloudInfo.hue} size={24} iconSize={14} /> : <Icon name={n.icon} size={17} />}
                          <span className="nav-text">{cloudInfo ? cloudInfo.name : n.label}</span>
                          <Icon name="chevsRight" size={14} style={{ opacity: 0.6 }} />
                        </a>
                      );
                    }
                    const active = key === n.id || (n.id === 'readiness' && page === 'readiness');
                    return (
                      <a key={n.id} href={`#/${n.id}`} className={active ? 'active' : ''} title={n.hint} aria-current={active ? 'page' : undefined}>
                        {active && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
                        <Icon name={n.icon} size={17} /><span className="nav-text">{n.label}</span>
                        {n.count && <span className="count" title="Orgs connected to Stratos">{connectedOrgs.length}</span>}
                      </a>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          {!sidebarOpen && <button className="side-close" style={{ marginLeft: 0 }} onClick={toggle} title="Open menu" aria-label="Open menu"><Icon name="chevsRight" size={16} stroke={2.2} /></button>}
          <div className="crumbs">
            <span>Stratos</span><Icon name="chevRight" size={14} />
            {parent && <><a href={`#${parent[1]}`}>{parent[0]}</a><Icon name="chevRight" size={14} /></>}
            <b>{title}</b>
          </div>
          <div className="spacer" />
          <button type="button" className="cmdk-btn" onClick={() => window.dispatchEvent(new Event('stratos:palette'))} aria-label="Search" data-tour="search">
            <Icon name="search" size={15} /><span>Search or jump to…</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <RunningTray />
          <GuestAiChip />
          <NotificationBell />
          <ProfileMenu />
        </header>
        <PageTransition key={key}><ErrorBoundary resetKey={key}>{view}</ErrorBoundary></PageTransition>
      </main>
      <NetBanner />
      <CloudPicker />
      <AiAssistant />
      <CommandPalette nav={NAV} />
      <Tour />
      <UpdateNotice />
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
