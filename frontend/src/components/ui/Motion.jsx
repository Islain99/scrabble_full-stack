// src/components/ui/Motion.jsx
// Petits éléments décoratifs animés (styles/motion.css) : losanges flottants,
// explosion de confettis. Purement décoratifs : aria-hidden, sans interaction.
import React from 'react';
import { useCountUp } from '../../hooks/useMotion';

// Couleurs de la marque Verbatile : moutarde, aubergine, rose aubergine, vert sapin
const BRAND_COLORS = ['#E0AE2E', '#6B3A5E', '#D7A3C8', '#1F6E5B', '#F2CF73', '#4A1F3D'];

const DIAMONDS = [
  { left: '4%',  top: '12%', size: 90,  color: '#E0AE2E', dur: 7,   delay: 0 },
  { left: '82%', top: '6%',  size: 140, color: '#D7A3C8', dur: 9,   delay: -2 },
  { left: '90%', top: '58%', size: 70,  color: '#E0AE2E', dur: 6,   delay: -1 },
  { left: '66%', top: '78%', size: 110, color: '#A8D2B6', dur: 8,   delay: -3 },
  { left: '12%', top: '72%', size: 80,  color: '#4A1F3D', dur: 10,  delay: -5 },
  { left: '38%', top: '-4%', size: 60,  color: '#4A1F3D', dur: 7.5, delay: -4 },
];

/** Losanges aux couleurs de la marque qui flottent lentement à l'arrière-plan. */
export function FloatingDiamonds() {
  return (
    <div className="fx-deco" aria-hidden="true">
      {DIAMONDS.map((d, i) => (
        <span
          key={i}
          style={{
            left: d.left, top: d.top, width: d.size, height: d.size, background: d.color,
            animationDuration: `${d.dur}s`, animationDelay: `${d.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

/**
 * Explosion de losanges à partir du point (x, y) de son conteneur (en % ou px).
 * Rejoue à chaque changement de `burstKey`.
 */
export function ConfettiBurst({ x = '50%', y = '50%', count = 22, spread = 140, burstKey }) {
  return (
    <span key={burstKey} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + (i % 2 ? 0.15 : 0);
        const d = spread * (0.7 + (i % 3) * 0.25);
        return (
          <span
            key={i}
            className="fx-confetti"
            style={{
              left: x, top: y,
              background: BRAND_COLORS[i % BRAND_COLORS.length],
              '--dx': `${Math.round(Math.cos(a) * d * 1.3)}px`,
              '--dy': `${Math.round(Math.sin(a) * d)}px`,
              '--r': `${180 + i * 37}deg`,
            }}
          />
        );
      })}
    </span>
  );
}

/** Nombre qui monte jusqu'à sa nouvelle valeur (scores). */
export function CountUp({ value }) {
  return useCountUp(value);
}
