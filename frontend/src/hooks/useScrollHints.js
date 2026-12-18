// src/hooks/useScrollHints.js
//
// Indique si une zone qui défile a encore du contenu caché avant ou après :
// la barre de navigation et le volet du menu s'en servent pour afficher des
// flèches et des dégradés, afin que le défilement des options soit visible.

import { useCallback, useEffect, useRef, useState } from 'react';

export function useScrollHints(axis = 'x', deps = []) {
  const ref = useRef(null);
  const [hints, setHints] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const pos  = axis === 'x' ? el.scrollLeft : el.scrollTop;
    const size = axis === 'x' ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
    const next = { start: pos > 2, end: size - pos > 2 };
    setHints(h => (h.start === next.start && h.end === next.end ? h : next));
  }, [axis]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...deps]);

  /** Fait défiler d'environ deux tiers de la zone visible, vers l'avant (1) ou l'arrière (-1). */
  const scrollByPage = useCallback((dir) => {
    const el = ref.current;
    if (!el) return;
    const amount = (axis === 'x' ? el.clientWidth : el.clientHeight) * 0.66 * dir;
    el.scrollBy(axis === 'x' ? { left: amount, behavior: 'smooth' } : { top: amount, behavior: 'smooth' });
  }, [axis]);

  return { ref, ...hints, scrollByPage };
}
