import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../store.jsx';
import { navigate, useRoute } from '../lib.js';
import { Icon } from '../ui.jsx';

// What is most useful to do next from each page. The list changes as you move around the app.
const NEXT = {
  '': [['rocket', 'Open the deployment gate', '/gate'], ['flask', 'Generate test cases', '/quality/testcases']],
  gate: [['code', 'Run a code review', '/practices/pmd'], ['clock', 'See past reports', '/history']],
  readiness: [['compare', 'Compare two orgs', '/compare'], ['clock', 'See past reports', '/history']],
  compare: [['shield', 'Check org readiness', '/readiness'], ['clock', 'See past reports', '/history']],
  'quality/testcases': [['checkCircle', 'Validate a feature', '/quality/validate']],
  'quality/validate': [['flask', 'Generate test cases', '/quality/testcases']],
  'practices/pmd': [['target', 'Run an impact analysis', '/practices/impact'], ['activity', 'Check org health', '/practices/health']],
  'practices/sizing': [['code', 'Run a code review', '/practices/pmd']],
  'practices/health': [['globe', 'Know your org', '/practices/org'], ['rocket', 'Open the deployment gate', '/gate']],
  'practices/impact': [['layers', 'Generate a package.xml', '/practices/xml'], ['code', 'Run a code review', '/practices/pmd']],
  'practices/xml': [['target', 'Run an impact analysis', '/practices/impact']],
  'practices/org': [['activity', 'Check org health', '/practices/health']],
  history: [['rocket', 'Open the deployment gate', '/gate']],
  orgs: [['gauge', 'See plan and usage', '/usage']],
  default: [['rocket', 'Open the deployment gate', '/gate'], ['home', 'Back to the dashboard', '/']],
};

/**
 * The floating buttons at the bottom right. The sparkle button opens the assistant. Hover (or tap the small bolt) to
 * reveal quick actions that fit the page you are on, plus the search.
 */
export default function ActionDock() {
  const { setAiOpen } = useApp();
  const route = useRoute();
  const page = route[0] || '';
  const key = (page === 'practices' || page === 'quality') && route[1] ? `${page}/${route[1]}` : page;
  const [open, setOpen] = useState(false);
  const actions = [...(NEXT[key] || NEXT.default).map(([icon, label, to]) => ({ icon, label, run: () => navigate(to) })),
    { icon: 'search', label: 'Search everything', hint: 'Ctrl K', run: () => window.dispatchEvent(new Event('stratos:palette')) }];

  return (
    <div className="dock" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <AnimatePresence>
        {open && (
          <motion.div className="dock-actions" initial="hide" animate="show" exit="hide" transition={{ staggerChildren: 0.04, staggerDirection: -1 }}>
            {actions.map((a) => (
              <motion.button key={a.label} type="button" className="dock-pill" variants={{ hide: { opacity: 0, y: 14, scale: 0.92 }, show: { opacity: 1, y: 0, scale: 1 } }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                onClick={() => { setOpen(false); a.run(); }}>
                <span>{a.label}</span>{a.hint && <kbd>{a.hint}</kbd>}<i><Icon name={a.icon} size={15} /></i>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="dock-row">
        <button type="button" className={`dock-more ${open ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-label="Quick actions" aria-expanded={open} title="Quick actions"><Icon name={open ? 'x' : 'zap'} size={16} stroke={2.2} /></button>
        <button type="button" className="ai-orb" data-tour="ai" onClick={() => setAiOpen(true)} title="Ask AI" aria-label="Ask AI"><Icon name="sparkles" size={24} stroke={2} /></button>
      </div>
    </div>
  );
}
