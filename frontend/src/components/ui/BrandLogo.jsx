// src/components/ui/BrandLogo.jsx
// Logo Verbatile : le losange aubergine « V 4 » (piste A), suivi du nom.
// Le losange est vectorisé (aucune police requise). Sous 48 px, la valeur
// « 4 » est retirée pour rester lisible (prop `small`, ou automatiquement
// via `size`). Fichiers source : doc/marque/ (SVG et PNG).
import React from 'react';

const V_BIG = 'M50.78 35.14Q50.78 35.09 50.83 35.04Q50.88 35 50.96 35H57.66Q57.75 35 57.8 35.04Q57.84 35.09 57.84 35.14Q57.84 35.21 57.79 35.25Q57.74 35.28 57.63 35.32L57.06 35.52Q56.22 35.85 55.46 36.72Q54.7 37.59 54.28 39.07L48.36 59.6Q48.24 60.06 48.21 60.46Q48.18 60.86 48.18 61.3V62.77Q48.18 62.88 48.15 62.94Q48.11 63 47.99 63H41.63Q41.52 63 41.46 62.94Q41.41 62.88 41.41 62.77V61.32Q41.41 61.05 41.31 60.67Q41.21 60.28 41.06 59.82L33.79 36.46Q33.66 36.06 33.53 35.87Q33.4 35.67 33.18 35.6L32.44 35.35Q32.16 35.23 32.16 35.14Q32.16 35.09 32.21 35.04Q32.27 35 32.37 35H43.13Q43.23 35 43.28 35.04Q43.34 35.09 43.34 35.14Q43.34 35.21 43.27 35.24Q43.21 35.27 43.06 35.32L41.9 35.54Q41.39 35.67 41.28 35.93Q41.18 36.19 41.34 36.73L48.19 59.36L47.58 60.75L53.83 39.14Q54.18 37.91 53.76 36.91Q53.33 35.92 51.72 35.47L51 35.32Q50.88 35.28 50.83 35.25Q50.78 35.21 50.78 35.14Z';
const FOUR = 'M64.81 67V65.19H60.83V64.19L64.58 58.6H66.08V64.04H67.17V65.19H66.08V67ZM62.24 64.04H64.88V60.03Z';
const V_SMALL = 'M54.65 33.97Q54.65 33.9 54.7 33.85Q54.76 33.8 54.85 33.8H62.56Q62.66 33.8 62.72 33.85Q62.77 33.9 62.77 33.97Q62.77 34.04 62.71 34.09Q62.65 34.13 62.53 34.17L61.86 34.4Q60.9 34.78 60.03 35.78Q59.15 36.78 58.67 38.48L51.86 62.09Q51.73 62.62 51.7 63.08Q51.66 63.54 51.66 64.05V65.73Q51.66 65.86 51.62 65.93Q51.57 66 51.44 66H44.13Q44 66 43.93 65.93Q43.87 65.86 43.87 65.73V64.07Q43.87 63.76 43.75 63.32Q43.64 62.87 43.47 62.35L35.11 35.47Q34.96 35.02 34.81 34.8Q34.66 34.57 34.41 34.49L33.56 34.2Q33.23 34.07 33.23 33.97Q33.23 33.9 33.3 33.85Q33.36 33.8 33.47 33.8H45.85Q45.97 33.8 46.03 33.85Q46.09 33.9 46.09 33.97Q46.09 34.04 46.01 34.08Q45.94 34.11 45.76 34.17L44.43 34.42Q43.85 34.57 43.72 34.87Q43.6 35.17 43.79 35.79L51.67 61.81L50.97 63.41L58.16 38.56Q58.56 37.15 58.07 36Q57.58 34.85 55.73 34.34L54.9 34.17Q54.76 34.13 54.7 34.09Q54.65 34.04 54.65 33.97Z';

/** Le losange seul. */
export function BrandMark({ size = 32, small, className = '' }) {
  const compact = small ?? size < 48;
  return (
    <svg className={`brand-mark ${className}`} width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      {compact ? (
        <>
          <rect className="brand-mark-bg" x="14" y="14" width="68" height="68" rx="10" transform="rotate(45 48 48)" />
          <path className="brand-mark-v" d={V_SMALL} />
        </>
      ) : (
        <>
          <rect className="brand-mark-bg" x="17" y="17" width="62" height="62" rx="10" transform="rotate(45 48 48)" />
          <path className="brand-mark-v" d={V_BIG} />
          <path className="brand-mark-four" d={FOUR} />
        </>
      )}
    </svg>
  );
}

/** Losange + nom « verbatile ». */
export default function BrandLogo({ size = 32, showName = true, className = '' }) {
  return (
    <span className={`brand-logo ${className}`}>
      <BrandMark size={size} />
      {showName && <span className="brand-wordmark">verbatile</span>}
    </span>
  );
}

/** Logo empilé des écrans d'accueil : le losange se pose, les lettres tombent une à une. */
export function BrandMasthead({ size = 72 }) {
  return (
    <h1 className="brand-masthead fx-masthead" aria-label="Verbatile">
      <BrandMark size={size} />
      <span className="brand-wordmark" aria-hidden="true">
        {'verbatile'.split('').map((l, i) => (
          <span key={i} className="fx-letter" style={{ '--i': i }}>{l}</span>
        ))}
      </span>
    </h1>
  );
}

/** Indicateur de chargement : le losange bascule d'un quart de tour en quart de tour. */
export function BrandLoader({ size = 48 }) {
  return (
    <span className="fx-loader" role="presentation">
      <BrandMark size={size} />
    </span>
  );
}
