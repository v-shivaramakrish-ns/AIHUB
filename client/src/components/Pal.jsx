import { useState } from 'react';
import './pal.css';

/**
 * A character picture from client/public/characters/<name>.png (astro, codey, appy, einstein).
 * By default it stands full height. With `face` it is cropped into a round avatar of the character's face.
 * A picture that fails to load is tried once more before giving up; when it is really missing, `fallback` is shown
 * instead (or nothing), so a page never has a broken image.
 */
export default function Pal({ name, size = 96, face = false, className = '', fallback = null }) {
  const [tries, setTries] = useState(0);
  if (!name || tries > 1) return fallback;
  const src = `${import.meta.env.BASE_URL}characters/${name}.png${tries ? `?retry=${tries}` : ''}`;
  const failed = () => setTimeout(() => setTries((t) => t + 1), tries ? 0 : 900);
  if (face) {
    return (
      <span className={`pal-face ${className}`} style={{ width: size, height: size }} aria-hidden="true">
        <img key={src} src={src} alt="" draggable="false" onError={failed} />
      </span>
    );
  }
  return <img key={src} className={`pal ${className}`} src={src} alt="" aria-hidden="true" draggable="false" decoding="async" style={{ height: size, width: 'auto' }} onError={failed} />;
}