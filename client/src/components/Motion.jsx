import { MotionConfig, motion } from 'motion/react';
import { useApp } from '../store.jsx';

export const EASE = [0.2, 0.8, 0.2, 1];

/** Honours the "Reduce motion" setting and the device's own setting for every animation inside it. */
export function Motion({ children }) {
  const { prefs } = useApp();
  return <MotionConfig reducedMotion={prefs.reduceMotion ? 'always' : 'user'}>{children}</MotionConfig>;
}

/** Fades and lifts its content in, one after another when given a rising `index`. */
export function Reveal({ children, index = 0, y = 14, className, style, as = 'div', ...rest }) {
  const Tag = motion[as] || motion.div;
  return (
    <Tag className={`${className || ''} no-rise`.trim()} style={style} initial={{ opacity: 0, y }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: Math.min(index, 12) * 0.06, ease: EASE }} {...rest}>
      {children}
    </Tag>
  );
}

/** Wraps a page so it eases in when the route changes. */
export function PageTransition({ children, className = 'content' }) {
  return (
    <motion.div className={className} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, ease: EASE }}>
      {children}
    </motion.div>
  );
}
