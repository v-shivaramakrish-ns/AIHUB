import { useState } from 'react';
import { Logo } from '../ui.jsx';
import { AiCore } from './AiVisuals.jsx';

/** A Salesforce-blue cloud tile used next to "Built for Salesforce teams". */
export function SalesforceMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Salesforce">
      <defs><linearGradient id="br-sf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#35c4ff" /><stop offset="1" stopColor="#0070d2" /></linearGradient></defs>
      <rect width="64" height="64" rx="16" fill="url(#br-sf)" />
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z" fill="#fff" transform="translate(15.5 17) scale(1.4)" />
    </svg>
  );
}

/** The Cursor mark shown on the sign-in button. */
export function CursorMark({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Cursor">
      <rect width="64" height="64" rx="16" fill="#0b0d12" />
      <path d="M32 12l17.3 10v20L32 52 14.7 42V22z" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinejoin="round" />
      <path d="M32 32l17.3-10M32 32v20M32 32L14.7 22" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

/** A plain drifting cloud, used for the animated sky. */
export function SkyCloud({ className = '' }) {
  return (
    <svg className={`ld-cloud ${className}`} viewBox="0 0 220 110" aria-hidden="true">
      <circle cx="62" cy="68" r="34" /><circle cx="105" cy="48" r="42" /><circle cx="156" cy="66" r="34" />
      <rect x="40" y="64" width="150" height="38" rx="19" />
    </svg>
  );
}

/**
 * Cloudy, the Stratos mascot: a friendly cloud that floats, blinks and waves. Drawn for Stratos, in Salesforce blue,
 * so it does not borrow any official Salesforce character.
 */
export function Cloudy({ size = 220, className = '' }) {
  return (
    <svg className={`ld-buddy ${className}`} width={size} height={size * 0.82} viewBox="0 0 240 196" role="img" aria-label="Cloudy, the Stratos mascot">
      <defs>
        <linearGradient id="bd-body" gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="170">
          <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#bfe1ff" />
        </linearGradient>
        <filter id="bd-soft" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="9" floodColor="#032d60" floodOpacity="0.28" /></filter>
      </defs>
      <g className="bd-float" filter="url(#bd-soft)">
        <g fill="url(#bd-body)">
          <circle cx="78" cy="104" r="44" /><circle cx="122" cy="76" r="54" /><circle cx="168" cy="106" r="42" />
          <rect x="48" y="102" width="150" height="52" rx="26" />
        </g>
        <g className="bd-eyes" fill="#032d60">
          <ellipse cx="104" cy="108" rx="6.5" ry="8" /><ellipse cx="140" cy="108" rx="6.5" ry="8" />
          <circle cx="106.5" cy="105" r="2.2" fill="#fff" /><circle cx="142.5" cy="105" r="2.2" fill="#fff" />
        </g>
        <path d="M112 124q12 13 24 0" fill="none" stroke="#032d60" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="90" cy="124" rx="9" ry="5.5" fill="#ff8fa3" opacity="0.55" /><ellipse cx="154" cy="124" rx="9" ry="5.5" fill="#ff8fa3" opacity="0.55" />
        <ellipse cx="46" cy="132" rx="10" ry="7" fill="#e3f2ff" transform="rotate(-20 46 132)" />
        <g className="bd-wave"><ellipse cx="202" cy="118" rx="11" ry="7.5" fill="#e3f2ff" transform="rotate(-35 202 118)" /></g>
      </g>
      <g className="bd-spark" fill="#fff">
        <path d="M30 40l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" /><path d="M208 30l2.4 6.4 6.4 2.4-6.4 2.4-2.4 6.4-2.4-6.4-6.4-2.4 6.4-2.4z" opacity="0.85" />
        <circle cx="214" cy="160" r="3" opacity="0.7" /><circle cx="22" cy="150" r="2.4" opacity="0.7" />
      </g>
    </svg>
  );
}

/**
 * A character picture from client/public/characters/<name>.png (Astro, Codey, Einstein and so on, supplied by the team
 * from Salesforce's brand pages). When the file is not there, the Stratos AI core stands in, so the app never
 * shows a broken picture.
 */
export function Mascot({ name, size = 150, className = '' }) {
  const [missing, setMissing] = useState(false);
  if (!name || missing) return <AiCore size={size} className={className} />;
  return <img className={`mascot ${className}`} src={`${import.meta.env.BASE_URL}characters/${name}.png`} alt="" width={size} height={size} style={{ objectFit: 'contain' }} onError={() => setMissing(true)} />;
}

export function Splash() {
  return <div className="sx-splash" role="status" aria-label="Loading"><Logo size={56} /></div>;
}
