// src/hooks/useMotion.js
//
// Niveau d'animation de l'appli : 'full' | 'reduced' | 'none'.
//   • réglage du joueur (settings.motionLevel ; animationsEnabled = false → 'none')
//   • réglage « réduire les animations » du système : 'full' devient 'reduced'
// <MotionSync /> pose le niveau sur <html data-motion="…"> (lu par styles/motion.css) ;
// le code JS (chevalet, compteurs) le relit avec motionLevel().
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSettings } from '../context/SettingsContext';

const QUERY = '(prefers-reduced-motion: reduce)';
export const MOTION_LEVELS = ['full', 'reduced', 'none'];

function subscribeReduced(cb) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(QUERY);
  mq.addEventListener?.('change', cb);
  return () => mq.removeEventListener?.('change', cb);
}
const systemReduced = () => typeof window !== 'undefined' && !!window.matchMedia?.(QUERY).matches;

/** Niveau effectif d'après les réglages et le système. */
export function resolveMotion(settings, reducedBySystem) {
  if (settings?.animationsEnabled === false) return 'none';
  const chosen = MOTION_LEVELS.includes(settings?.motionLevel) ? settings.motionLevel : 'full';
  if (chosen === 'full' && reducedBySystem) return 'reduced';
  return chosen;
}

/** Niveau courant, lu sur <html> (hors React : animations pilotées en JS). */
export function motionLevel() {
  if (typeof document === 'undefined') return 'full';
  return document.documentElement.dataset.motion || (systemReduced() ? 'reduced' : 'full');
}

/** Pose data-motion sur <html>. À monter une fois, sous SettingsProvider. */
export function MotionSync() {
  const { settings } = useSettings();
  const reduced = useSyncExternalStore(subscribeReduced, systemReduced, () => false);
  const level = resolveMotion(settings, reduced);
  useEffect(() => {
    document.documentElement.dataset.motion = level;
  }, [level]);
  return null;
}

/**
 * Compteur qui monte vers `value` (scores). Pas d'animation au premier rendu,
 * ni quand le niveau n'est pas 'full', ni quand la valeur baisse.
 */
export function useCountUp(value, duration = 700, delay = 450) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    const from = fromRef.current;
    fromRef.current = value;
    if (typeof value !== 'number' || typeof from !== 'number' || value <= from || motionLevel() !== 'full') {
      setShown(value);
      return undefined;
    }
    let raf = 0;
    const t0 = performance.now() + delay;
    const step = (t) => {
      const p = Math.max(0, Math.min(1, (t - t0) / duration));
      setShown(Math.round(from + (value - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, delay]);

  return shown;
}
