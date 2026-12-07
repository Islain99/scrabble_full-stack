// src/components/ErrorBoundary.jsx
// Attrape un plantage de rendu React, le signale à Sentry et affiche un écran
// de secours au lieu d'une page blanche.
//
// Deux niveaux dans l'app :
//   - autour de toute l'app (main.jsx) : dernier filet, sans contexte React ;
//   - autour de la page affichée (App.jsx) : la barre de navigation reste
//     utilisable et changer de page efface l'erreur (key = route).

import React from 'react';
import { captureError } from '../monitoring';

// Langue lue directement : ce filet doit marcher même si les contextes ont planté.
function lang() {
  try {
    const stored = localStorage.getItem('scrabble-language');
    if (stored === 'fr' || stored === 'en') return stored;
  } catch { /* stockage indisponible */ }
  return navigator.language?.startsWith('en') ? 'en' : 'fr';
}

const TEXT = {
  fr: {
    title: 'Oups, cet écran a rencontré un problème.',
    body: 'Tu peux réessayer ou revenir à l\'accueil.',
    retry: 'Réessayer',
    home: 'Accueil',
  },
  en: {
    title: 'Oops, this screen ran into a problem.',
    body: 'You can try again or go back home.',
    retry: 'Try again',
    home: 'Home',
  },
};

export function ErrorFallback({ onRetry, fullPage = false }) {
  const t = TEXT[lang()];
  return (
    <div role="alert" style={{
      minHeight: fullPage ? '100vh' : '50vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, textAlign: 'center',
      background: fullPage ? 'var(--bg-primary, #F5EDD6)' : undefined, color: 'var(--text-primary, #2b2416)',
    }}>
      <h1 style={{ margin: 0, fontFamily: "'Playfair Display', Georgia, serif", fontSize: '1.4rem' }}>{t.title}</h1>
      <p style={{ margin: 0, maxWidth: 420, fontFamily: "'Libre Baskerville', Georgia, serif", fontSize: '0.92rem' }}>{t.body}</p>
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="s-chip" onClick={onRetry}>{t.retry}</button>
        <button type="button" className="s-chip" onClick={() => { window.location.hash = '#/'; window.location.reload(); }}>
          {t.home}
        </button>
      </div>
    </div>
  );
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    captureError(error, {
      contexts: { react: { componentStack: info?.componentStack } },
      tags: { boundary: this.props.name ?? 'app' },
    });
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorFallback
          fullPage={this.props.fullPage}
          onRetry={() => (this.props.fullPage ? window.location.reload() : this.setState({ error: null }))}
        />
      );
    }
    return this.props.children;
  }
}
