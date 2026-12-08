import { useEffect, useState } from 'react';
import { Icon } from '../ui.jsx';
import './aivisuals.css';

/**
 * The AI tools Stratos is built around. Logos are the property of their owners, so Stratos does not ship them: drop an
 * image named after the id into client/public/brands (png or svg). Until it is there, a neutral tile with the first
 * letter is shown, so nothing looks broken.
 */
export const AI_BRANDS = [
  { id: 'agentforce', name: 'Agentforce', glyph: 'A', from: '#0b6bcb', to: '#06b6d4' },
  { id: 'einstein', name: 'Einstein', glyph: 'E', from: '#00a1e0', to: '#4f46e5' },
  { id: 'claude', name: 'Claude', glyph: 'C', from: '#d97757', to: '#b8583a' },
  { id: 'chatgpt', name: 'ChatGPT', glyph: 'GPT', from: '#10a37f', to: '#0d8a6a' },
  { id: 'cursor', name: 'Cursor', glyph: 'Cu', from: '#1f2937', to: '#4f46e5' },
  { id: 'gemini', name: 'Gemini', glyph: '✦', from: '#4285f4', to: '#9b72cb' },
];

export function BrandLogo({ brand, size = 46, label = false }) {
  const [stage, setStage] = useState(0); // 0 png, 1 svg, 2 fallback
  const base = import.meta.env.BASE_URL;
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.28) };
  return (
    <span className={`bl ${label ? 'with-label' : ''}`} title={brand.name}>
      {stage < 2 ? (
        <img className="bl-img" style={style} src={`${base}brands/${brand.id}.${stage === 0 ? 'png' : 'svg'}`} alt={brand.name} onError={() => setStage((s) => s + 1)} />
      ) : (
        <span className="bl-tile" style={{ ...style, background: `linear-gradient(140deg, ${brand.from}, ${brand.to})`, fontSize: Math.round(size * (brand.glyph.length > 1 ? 0.3 : 0.44)) }} aria-label={brand.name}>{brand.glyph}</span>
      )}
      {label && <b>{brand.name}</b>}
    </span>
  );
}

/** Stratos AI, drawn as a glowing core with rings and small signals travelling around it. */
export function AiCore({ size = 220, className = '' }) {
  return (
    <div className={`ai-core ${className}`} style={{ '--s': `${size}px` }} aria-hidden="true">
      <i className="ring r1"><b /></i>
      <i className="ring r2"><b /></i>
      <i className="ring r3"><b /></i>
      <span className="glow" />
      <span className="orb"><Icon name="sparkles" size={Math.round(size * 0.24)} stroke={1.8} /></span>
    </div>
  );
}

/** Types a text out letter by letter once `run` is true. */
export function useTyped(text, run = true, speed = 22) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!run) { setN(0); return undefined; }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setN(text.length); return undefined; }
    setN(0);
    const t = setInterval(() => setN((c) => { if (c >= text.length) { clearInterval(t); return c; } return c + 1; }), speed);
    return () => clearInterval(t);
  }, [text, run, speed]);
  return text.slice(0, n);
}
