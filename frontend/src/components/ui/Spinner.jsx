import React from 'react';
import { BrandLoader } from './BrandLogo';

/**
 * Indicateur de chargement : un petit losange qui bascule (styles/modern.css).
 * À partir de 24 px, c'est le logo Verbatile qui bascule (chargement d'une zone entière).
 */
export function Spinner({ size = 10, color = 'var(--gold)', style = {} }) {
  if (size >= 24) {
    return (
      <span role="status" aria-label="…" style={{ display: 'inline-flex', ...style }}>
        <BrandLoader size={Math.round(size * 1.4)} />
      </span>
    );
  }
  const side = Math.max(7, Math.round(size * 0.78));
  return (
    <span
      className="vb-spinner"
      aria-hidden="true"
      style={{ width: `${side}px`, height: `${side}px`, '--vb-spinner-color': color, ...style }}
    />
  );
}

export default Spinner;
