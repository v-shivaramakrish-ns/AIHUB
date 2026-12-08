import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useApp } from '../store.jsx';
import { navigate } from '../lib.js';
import { Icon } from '../ui.jsx';
import { Mascot } from './Brand.jsx';
import { TOUR } from './tourSteps.js';
import './tour.css';

const PAD = 8;
const MARGIN = 16;
const GAP = 18;
const here = () => window.location.hash.replace(/^#/, '') || '/';

/** The first selector that is on screen. */
function findTarget(sel) {
  for (const s of [].concat(sel || [])) {
    const el = document.querySelector(s);
    if (el) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return el; }
  }
  return null;
}

/** Puts the card beside the highlighted area, on the side with room, and keeps it fully on screen. */
function position(rect, size, pref, vw, vh) {
  if (!rect) return { x: (vw - size.w) / 2, y: (vh - size.h) / 2, centered: true };
  const r = { x: rect.x - PAD, y: rect.y - PAD, w: rect.w + PAD * 2, h: rect.h + PAD * 2 };
  const at = {
    right: { x: r.x + r.w + GAP, y: r.y + r.h / 2 - size.h / 2 },
    left: { x: r.x - size.w - GAP, y: r.y + r.h / 2 - size.h / 2 },
    bottom: { x: r.x + r.w / 2 - size.w / 2, y: r.y + r.h + GAP },
    'bottom-end': { x: r.x + r.w - size.w, y: r.y + r.h + GAP },
    top: { x: r.x + r.w / 2 - size.w / 2, y: r.y - size.h - GAP },
  };
  const clampX = (x) => Math.min(Math.max(MARGIN, x), vw - size.w - MARGIN);
  const clampY = (y) => Math.min(Math.max(MARGIN, y), vh - size.h - MARGIN);
  const fits = (p) => p.x >= MARGIN && p.y >= MARGIN && p.x + size.w <= vw - MARGIN && p.y + size.h <= vh - MARGIN;
  for (const k of [pref, 'bottom', 'right', 'left', 'top']) {
    const p = at[k];
    if (!p) continue;
    // Beside the area, only the side it sits on has to fit; the other direction is slid back onto the screen.
    const slid = k === 'left' || k === 'right' ? { x: p.x, y: clampY(p.y) } : { x: clampX(p.x), y: p.y };
    if (fits(slid)) return { ...slid, centered: false };
  }
  // Nothing fits beside it (a very large area): sit at the bottom of the screen so the highlight stays visible.
  return { x: clampX(r.x + r.w / 2 - size.w / 2), y: vh - size.h - MARGIN, centered: false };
}

/**
 * The guided tour. It opens pages, highlights what each one is for and explains it in a short card, like a live demo.
 * It shows by itself the first time someone signs in and again whenever In-App Guidance is chosen in the profile menu.
 */
export default function Tour() {
  const { tourOpen, endTour, setSidebarOpen, setAiOpen, prefs } = useApp();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [size, setSize] = useState({ w: 420, h: 250 });
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const card = useRef(null);
  const step = TOUR[i];
  const last = i === TOUR.length - 1;
  const intro = i === 0 || last;

  // Each time the tour opens it starts at the beginning, with the menu visible and nothing else in the way.
  useEffect(() => {
    if (!tourOpen) return;
    setI(0); setRect(null);
    setSidebarOpen(true); setAiOpen(false);
  }, [tourOpen, setSidebarOpen, setAiOpen]);

  // Open the page for this step and follow the highlighted element while it settles, scrolls or resizes.
  useEffect(() => {
    if (!tourOpen) return undefined;
    const moving = !!step.route && here() !== step.route;
    if (moving) { navigate(step.route); setRect(null); }
    let alive = true;
    let ticks = 0;
    let scrolled = false;
    const measure = () => {
      if (!alive) return;
      ticks += 1;
      const el = findTarget(step.target);
      if (!el) { if (ticks > 25 || !step.target) setRect((r) => (r ? null : r)); return; }
      if (!scrolled) {
        scrolled = true;
        const b = el.getBoundingClientRect();
        if (!el.closest('.sidebar') && (b.top < 72 || b.bottom > window.innerHeight - 24)) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      const b = el.getBoundingClientRect();
      const next = { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(Math.min(b.height, window.innerHeight - 24)) };
      setRect((r) => (r && r.x === next.x && r.y === next.y && r.w === next.w && r.h === next.h ? r : next));
    };
    const t = setInterval(measure, 110);
    if (!moving) measure();
    return () => { alive = false; clearInterval(t); };
  }, [tourOpen, step]);

  useEffect(() => {
    if (!tourOpen) return undefined;
    const f = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, [tourOpen]);

  useEffect(() => {
    if (!tourOpen || !card.current || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(card.current);
    return () => ro.disconnect();
  }, [tourOpen, intro]);

  const next = useCallback(() => {
    if (last) { endTour(); navigate('/'); return; }
    setI((n) => Math.min(TOUR.length - 1, n + 1));
  }, [last, endTour]);
  const back = useCallback(() => setI((n) => Math.max(0, n - 1)), []);

  useEffect(() => {
    if (!tourOpen) return undefined;
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); endTour(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tourOpen, next, back, endTour]);

  const pos = intro ? { x: (vp.w - size.w) / 2, y: (vp.h - size.h) / 2, centered: true } : position(rect, size, step.place, vp.w, vp.h);
  const showSpot = !!rect && !intro;
  const pct = Math.round(((i + 1) / TOUR.length) * 100);

  return (
    <AnimatePresence>
      {tourOpen && (
        <MotionConfig reducedMotion={prefs.reduceMotion ? 'always' : 'user'}>
          <motion.div className="tr-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            <div className={`tr-catch ${showSpot ? '' : 'dim'}`} onMouseDown={(e) => e.preventDefault()} />
            <motion.div className="tr-spot" aria-hidden="true" initial={false}
              animate={showSpot ? { left: rect.x - PAD, top: rect.y - PAD, width: rect.w + PAD * 2, height: rect.h + PAD * 2, opacity: 1 } : { opacity: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 30 }} />

            <motion.div ref={card} className={`tr-card ${pos.centered ? 'center' : ''} ${intro ? 'intro' : ''}`} role="dialog" aria-modal="true" aria-labelledby="tr-title"
              initial={false} animate={{ left: pos.x, top: pos.y }} transition={{ type: 'spring', stiffness: 240, damping: 30 }}>
              <div className="tr-bar" aria-hidden="true"><motion.i animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 180, damping: 26 }} /></div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={step.id} className="tr-body" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                  {intro && <div className="tr-hero"><Mascot name={step.mascot} size={150} /></div>}
                  <div className="tr-meta">
                    {!intro && <span className="tr-mascot" aria-hidden="true"><Icon name="compass" size={14} stroke={2.2} /></span>}
                    <span>{intro && !last ? 'A quick tour' : last ? 'All done' : `Step ${i} of ${TOUR.length - 2}`}</span>
                  </div>
                  <h3 id="tr-title">{step.title}</h3>
                  <p>{step.body}</p>
                </motion.div>
              </AnimatePresence>
              <div className="tr-foot">
                {!last ? <button type="button" className="tr-skip" onClick={endTour}>{i === 0 ? 'Not now' : 'Skip tour'}</button> : <span />}
                <div className="tr-nav">
                  {i > 0 && <button type="button" className="tr-btn ghost" onClick={back}><Icon name="arrowLeft" size={14} />Back</button>}
                  <button type="button" className="tr-btn primary" onClick={next} autoFocus>
                    {i === 0 ? 'Start the tour' : last ? 'Go to the dashboard' : 'Next'}{!last && <Icon name="arrowRight" size={14} />}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </MotionConfig>
      )}
    </AnimatePresence>
  );
}
