// src/components/ui/ScrollFade.jsx
// Rangée d'options qui défile à l'horizontale (menus des paramètres et de
// l'admin sur téléphone). Quand il reste des options cachées d'un côté, un
// dégradé et une flèche ronde le montrent ; la flèche fait défiler.
import React from 'react';
import { useScrollHints } from '../../hooks/useScrollHints';

export default function ScrollFade({ as = 'div', className = '', innerClassName = '', innerProps = {},
                                     prevLabel, nextLabel, deps = [], children }) {
  const { ref, start, end, scrollByPage } = useScrollHints('x', deps);
  const Inner = as;
  return (
    <div className={`sf ${className}`.trim()} data-start={start || undefined} data-end={end || undefined}>
      {start && <button type="button" className="sf-arrow sf-arrow--prev" aria-label={prevLabel} onClick={() => scrollByPage(-1)}>‹</button>}
      <Inner ref={ref} className={`sf-inner ${innerClassName}`.trim()} {...innerProps}>{children}</Inner>
      {end && <button type="button" className="sf-arrow sf-arrow--next" aria-label={nextLabel} onClick={() => scrollByPage(1)}>›</button>}
    </div>
  );
}
