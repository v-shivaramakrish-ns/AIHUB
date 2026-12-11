import { useEffect, useRef } from 'react';

// Wraps a result. When the result appears (or `watch` changes) it is scrolled into view, but only when its start is
// not already on screen: below the sticky top bar and above the sticky run bar, with room to read the first lines.
// A result that is already visible is left exactly where it is.

const TOP = 68;     // the sticky top bar is 60px high
const ROOM = 200;   // how much of the result must show below its first line to count as visible

export function startIsVisible(el) {
  const r = el.getBoundingClientRect();
  return r.top >= TOP && r.top <= window.innerHeight - ROOM;
}

/** Scrolls `el` into view unless it already is. Returns true when it scrolled. */
export function revealIfHidden(el) {
  if (!el || startIsVisible(el)) return false;
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  return true;
}

/** `active` (default true) lets a page hold the scroll back until the work has really finished. */
export default function Reveal({ children, watch, active = true, className = '', ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!active) return undefined;
    // After the new content has been laid out, so the position being checked is the real one.
    const t = setTimeout(() => revealIfHidden(ref.current), 120);
    return () => clearTimeout(t);
  }, [watch, active]);
  return <div ref={ref} className={`reveal ${className}`} {...rest}>{children}</div>;
}
