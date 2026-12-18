// src/hooks/useRackFlip.js
// Chevalet animé (ordinateur et téléphone) : clés stables et glissement des tuiles.
import { useLayoutEffect, useRef } from 'react';
import { motionLevel } from './useMotion';

// Clé stable d'une tuile : sa lettre et son rang parmi les mêmes lettres (« A#0 », « A#1 »).
// Elle ne change ni au mélange ni quand une autre tuile part : la tuile glisse à sa
// nouvelle place au lieu d'être recréée. Une clé nouvelle = une tuile piochée, qui tombe.
export const stableKeys = (tiles) => {
  const seen = {};
  return tiles.map((tile) => {
    const n = seen[tile.letter] ?? 0;
    seen[tile.letter] = n + 1;
    return `${tile.letter}#${n}`;
  });
};

/**
 * Animation « FLIP » du chevalet : après chaque rendu, chaque tuile restée en place
 * dans le DOM mais déplacée à l'écran glisse de son ancienne position à la nouvelle.
 */
export function useRackFlip(containerRef, keys) {
  const positions = useRef(new Map());
  const signature = keys.join('|');
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const prev = positions.current;
    const next = new Map();
    const animate = motionLevel() === 'full';
    el.querySelectorAll('[data-rack-key]').forEach((node) => {
      const key = node.dataset.rackKey;
      const box = node.getBoundingClientRect();
      next.set(key, box);
      const old = prev.get(key);
      if (!animate || !old || !node.animate) return;
      const dx = old.left - box.left;
      const dy = old.top - box.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      node.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 420, easing: 'cubic-bezier(.3, 1.4, .5, 1)' },
      );
    });
    positions.current = next;
  }, [containerRef, signature]);
}
