import { useEffect, useState } from 'react';

/** Small charts drawn with CSS and SVG only, so the client has no chart dependency. */

const useMounted = () => {
  const [on, setOn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(t); }, []);
  return on;
};

/** A tiny trend line with a soft fill. `values` are plain numbers. */
export function Sparkline({ values = [], color = 'var(--accent)', height = 34 }) {
  const on = useMounted();
  const v = values.length > 1 ? values : [0, ...values, 0];
  const max = Math.max(1, ...v);
  const W = 100;
  const pts = v.map((n, i) => [(i / (v.length - 1)) * W, 100 - (n / max) * 86 - 7]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
  const area = `${line} L${W} 100 L0 100 Z`;
  const id = `sp${Math.abs([...color].reduce((a, c) => a + c.charCodeAt(0), 0))}${v.length}`;
  return (
    <svg className="db-spark" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ height, opacity: on ? 1 : 0 }} aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Daily stacked columns: passed, needs-a-look and failed. `days` = [{ label, passed, warn, failed, title }]. */
export function StackedBars({ days = [], height = 168 }) {
  const on = useMounted();
  const max = Math.max(4, ...days.map((d) => d.passed + d.warn + d.failed));
  const every = days.length > 16 ? Math.ceil(days.length / 8) : 1;
  return (
    <div className="db-bars" style={{ height }}>
      <div className="db-grid" aria-hidden="true"><i /><i /><i /><i /></div>
      <div className="db-cols" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((d, i) => {
          const tot = d.passed + d.warn + d.failed;
          const seg = (n) => `${on ? (n / max) * 100 : 0}%`;
          return (
            <div key={d.key || i} className="db-col" title={d.title || `${d.label}: ${tot} run${tot === 1 ? '' : 's'}`}>
              <div className="db-stack">
                {d.failed > 0 && <span className="s-bad" style={{ height: seg(d.failed) }} />}
                {d.warn > 0 && <span className="s-warn" style={{ height: seg(d.warn) }} />}
                {d.passed > 0 && <span className="s-ok" style={{ height: seg(d.passed) }} />}
                {tot === 0 && <span className="s-none" />}
              </div>
              <em>{i % every === 0 ? d.label : ''}</em>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Score lines over time. `series` = [{ name, color, points: [{ t (ms), y (0-100), label }] }].
 * Dots are HTML so they stay round while the lines stretch.
 */
export function LineChart({ series = [], height = 190, from, to }) {
  const on = useMounted();
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const t0 = from ?? Math.min(...all.map((p) => p.t));
  const t1 = Math.max(to ?? Math.max(...all.map((p) => p.t)), t0 + 1);
  const x = (t) => ((t - t0) / (t1 - t0)) * 100;
  const y = (v) => 100 - Math.max(0, Math.min(100, v));
  return (
    <div className="db-line" style={{ height }}>
      <div className="db-yaxis" aria-hidden="true">{[100, 75, 50, 25, 0].map((n) => <span key={n}>{n}%</span>)}</div>
      <div className="db-plot">
        <div className="db-grid" aria-hidden="true"><i /><i /><i /><i /></div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {series.map((s) => {
            const pts = s.points.slice().sort((a, b) => a.t - b.t);
            if (pts.length < 2) return null;
            const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(2)} ${y(p.y).toFixed(2)}`).join(' ');
            return <path key={s.name} d={d} fill="none" stroke={s.color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{ opacity: on ? 1 : 0, transition: 'opacity 0.8s' }} />;
          })}
        </svg>
        {series.flatMap((s) => s.points.map((p, i) => (
          <span key={`${s.name}${i}`} className="db-dot" title={`${s.name}: ${p.y}%${p.label ? ` · ${p.label}` : ''}`} style={{ left: `${x(p.t)}%`, top: `${y(p.y)}%`, background: s.color, opacity: on ? 1 : 0 }} />
        )))}
      </div>
    </div>
  );
}

/** Horizontal bars. `rows` = [{ label, value, text, color, sub }]. */
export function HBars({ rows = [], max }) {
  const on = useMounted();
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="db-hbars">
      {rows.map((r) => (
        <div key={r.label} className="db-hrow" title={r.sub || ''}>
          <span className="lbl ellipsis">{r.label}</span>
          <span className="trk"><i style={{ width: `${on ? Math.max(3, (r.value / top) * 100) : 0}%`, background: r.color || 'var(--accent)' }} /></span>
          <b>{r.text ?? r.value}</b>
        </div>
      ))}
    </div>
  );
}

export const Legend = ({ items }) => (
  <div className="db-legend">{items.map((i) => <span key={i.label}><i style={{ background: i.color }} />{i.label}</span>)}</div>
);
