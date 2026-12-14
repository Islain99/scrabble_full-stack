// src/components/DesktopGameLayout.jsx
//
// Écran de jeu ordinateur / tablette, partagé par le solo et le multijoueur.
// Mise en page plein écran sans défilement : styles/game.css.

import React from 'react';

// ── DesktopGameLayout ─────────────────────────────────────────────
// Conteneur de l'écran de jeu ordinateur / tablette : la page ne défile
// plus pendant la partie (classe retirée en quittant l'écran).

export default function DesktopGameLayout({ children }) {
  React.useEffect(() => {
    const html = document.documentElement;
    html.classList.add('dg-lock');
    return () => html.classList.remove('dg-lock');
  }, []);
  return <div className="dg">{children}</div>;
}
