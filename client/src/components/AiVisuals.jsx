import { Icon } from '../ui.jsx';
import './aivisuals.css';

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
