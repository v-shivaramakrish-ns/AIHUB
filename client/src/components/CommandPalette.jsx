import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../store.jsx';
import { api, navigate, orgLabel, timeAgo } from '../lib.js';
import { Icon } from '../ui.jsx';
import './workspace.css';

const GROUPS = ['Suggested', 'Go to', 'Actions', 'Orgs', 'Clouds', 'Reports'];
// Words people type that should find a page even when the page does not use that word.
const SYNONYMS = {
  'quality/testcases': 'jira story stories test cases generate excel acceptance',
  'quality/validate': 'uat verify feature upload test cases check',
  'practices/pmd': 'pmd scan lint code quality apex security static analysis',
  'practices/sizing': 'story points estimate sizing backlog effort',
  'practices/health': 'health score limits security technical debt org',
  gate: 'deploy deployment release validate approve coverage pipeline',
  readiness: 'prerequisites readiness checklist cloud ready',
  compare: 'diff drift difference metadata package zip',
  history: 'reports past results download',
  insights: 'release notes maintenance news pulse',
  activity: 'timeline log what i did',
  roadmap: 'road path plan next release branch',
  orgs: 'org login connect salesforce cli alias sandbox',
  connections: 'jira sharepoint github integrations',
  usage: 'plan tokens api calls cost cursor saved time',
  logs: 'errors warnings debug problem',
  '': 'home overview start',
};

const isTyping = (el) => !!el && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable);

function score(item, q) {
  if (!q) return 1;
  const label = item.title.toLowerCase();
  const hay = `${label} ${item.sub || ''} ${item.keys || ''} ${item.group}`.toLowerCase();
  let s = 0;
  for (const t of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    if (label.startsWith(t)) s += 6;
    else if (label.includes(` ${t}`)) s += 5;
    else if (label.includes(t)) s += 4;
    else if (hay.includes(t)) s += 2;
    else return 0;
  }
  return s;
}

/**
 * A floating search over everything in Stratos: pages, actions, orgs, clouds and recent reports. Open it with Ctrl+K
 * (or Cmd+K), with "/", or from the search button in the top bar. Anything it cannot find can be asked of the assistant.
 */
export default function CommandPalette({ nav }) {
  const { cloudInfo, registry, setCloud, connectedOrgs, org, setOrg, setTheme, startTour, setPickerOpen, askAi, setAiOpen, signOut, toast, tourOpen } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [cur, setCur] = useState(0);
  const [runs, setRuns] = useState([]);
  const input = useRef(null);
  const list = useRef(null);

  const close = useCallback(() => setOpen(false), []);
  const show = useCallback(() => { setQ(''); setCur(0); setOpen(true); }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (tourOpen) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => { if (!o) { setQ(''); setCur(0); } return !o; }); }
      else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) { e.preventDefault(); show(); }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('stratos:palette', show);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('stratos:palette', show); };
  }, [show, tourOpen]);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => input.current && input.current.focus(), 30);
    api.get('/api/runs').then((r) => setRuns(Array.isArray(r) ? r.slice(0, 40) : [])).catch(() => setRuns([]));
  }, [open]);

  const items = useMemo(() => {
    const go = (p) => () => navigate(p);
    const out = [];
    nav.forEach((g) => g.items.filter((n) => !n.action && (!n.needs || (cloudInfo && cloudInfo[n.needs]))).forEach((n) => out.push({
      group: 'Go to', title: n.label, sub: n.hint, icon: n.icon, keys: `${g.group || ''} ${SYNONYMS[n.id] || ''}`, run: go(`/${n.id}`),
    })));
    const dark = document.documentElement.dataset.theme === 'dark';
    out.push(
      { group: 'Actions', title: 'Ask Stratos AI', sub: 'Open the assistant', icon: 'sparkles', keys: 'chat help question cursor', run: () => setAiOpen(true) },
      { group: 'Actions', title: dark ? 'Switch to the light theme' : 'Switch to the dark theme', sub: 'Changes the look of the whole app', icon: dark ? 'sun' : 'moon', keys: 'theme dark light appearance mode', run: () => setTheme(dark ? 'light' : 'dark') },
      { group: 'Actions', title: 'Choose a cloud', sub: cloudInfo ? `Now working in ${cloudInfo.name}` : 'Pick the cloud you work on', icon: 'cloud', keys: 'cloud switch life sciences sales service', run: () => setPickerOpen(true) },
      { group: 'Actions', title: 'Connect a Salesforce org', sub: 'Use a Salesforce CLI login', icon: 'plug', keys: 'org login connect add sf cli', run: go('/orgs') },
      { group: 'Actions', title: 'Take the guided tour', sub: 'In-App Guidance, a walk through every page', icon: 'compass', keys: 'tour help guide walkthrough demo onboarding', run: () => { navigate('/'); startTour(); } },
      { group: 'Actions', title: 'Appearance settings', sub: 'Theme, accent colour, density and motion', icon: 'palette', keys: 'font density accent motion reduce', run: go('/appearance') },
      { group: 'Actions', title: 'Check for updates', sub: 'See whether a newer version of Stratos is ready', icon: 'refresh', keys: 'update upgrade version latest git', run: go('/updates') },
      { group: 'Actions', title: 'Sign out', sub: 'End your Cursor sign-in on this computer', icon: 'logout', keys: 'logout log out exit', run: signOut },
    );
    connectedOrgs.forEach((o) => out.push({ group: 'Orgs', title: `Use ${orgLabel(o)}`, sub: o.username === org ? 'Already selected' : o.username, icon: 'db', keys: 'org switch select', run: () => { setOrg(o.username); toast(`Working in ${orgLabel(o)}`, 'ok'); } }));
    (registry?.clouds || []).forEach((c) => out.push({ group: 'Clouds', title: `Switch to ${c.name}`, sub: c.tagline, icon: c.icon || 'cloud', keys: 'cloud', run: () => { setCloud(c.id); toast(`Switched to ${c.name}`, 'ok'); } }));
    runs.forEach((r) => out.push({ group: 'Reports', title: r.title || r.kind, sub: `${r.kind} · ${r.createdAt ? timeAgo(r.createdAt) : ''}`, icon: 'clock', keys: `report ${r.kind}`, run: go(`/history/${r.id}`) }));
    return out;
  }, [nav, cloudInfo, registry, connectedOrgs, org, runs, setAiOpen, setTheme, setPickerOpen, startTour, signOut, setCloud, setOrg, toast]);

  const results = useMemo(() => {
    const query = q.trim();
    if (!query) {
      const pick = (g, n) => items.filter((i) => i.group === g).slice(0, n).map((i) => ({ ...i, group: i.group === 'Go to' ? 'Go to' : i.group }));
      const suggested = ['Ask Stratos AI', 'Take the guided tour'].map((t) => items.find((i) => i.title === t)).filter(Boolean).map((i) => ({ ...i, group: 'Suggested' }));
      return [...suggested, ...pick('Go to', 7), ...pick('Reports', 3)];
    }
    const hits = items.map((i) => ({ i, s: score(i, query) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || GROUPS.indexOf(a.i.group) - GROUPS.indexOf(b.i.group)).slice(0, 12).map((x) => x.i);
    hits.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
    return [...hits, { group: 'Ask', title: `Ask Stratos AI: “${query}”`, sub: 'Get an answer from the assistant', icon: 'sparkles', run: () => askAi(query) }];
  }, [items, q, askAi]);

  useEffect(() => { setCur(0); }, [q]);
  useEffect(() => {
    const el = list.current && list.current.querySelector('[data-cur="1"]');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [cur, results]);

  const choose = (item) => { if (!item) return; close(); setTimeout(item.run, 60); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setCur((c) => (c + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCur((c) => (c - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[cur]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  let lastGroup = null;
  return (
    <AnimatePresence>
      {open && (
        <motion.div key="cmdk" className="cmdk-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onMouseDown={close}>
          <motion.div className="cmdk" role="dialog" aria-label="Search Stratos" initial={{ opacity: 0, y: -18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 520, damping: 38 }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="cmdk-in">
              <Icon name="search" size={18} />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search pages, orgs and reports, or ask a question…" aria-label="Search" spellCheck={false} autoComplete="off" />
              <kbd>Esc</kbd>
            </div>
            <div className="cmdk-list" ref={list} role="listbox">
              {results.map((r, i) => {
                const head = r.group !== lastGroup ? r.group : null;
                lastGroup = r.group;
                return (
                  <div key={`${r.group}${r.title}${i}`}>
                    {head && <div className="cmdk-group">{head}</div>}
                    <button type="button" role="option" aria-selected={i === cur} data-cur={i === cur ? 1 : 0} className={`cmdk-item ${i === cur ? 'on' : ''} ${r.group === 'Ask' ? 'ask' : ''}`} onMouseMove={() => setCur(i)} onClick={() => choose(r)}>
                      <span className="ic"><Icon name={r.icon} size={16} /></span>
                      <span className="tx"><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span>
                      {i === cur && <kbd>↵</kbd>}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span><span className="grow" /><span>Tip: press <kbd>/</kbd> anywhere</span></div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
