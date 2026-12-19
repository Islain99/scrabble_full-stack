import React, { useState } from 'react';
import { useTutorialContext } from '../context/TutorialContext';

/**
 * Bouton « ? » qui rouvre le tutoriel.
 *  - par défaut : flottant en bas à droite (ordinateur) ;
 *  - inline     : intégré dans l'en-tête de partie (téléphone).
 * L'affichage de l'un ou l'autre selon la largeur d'écran est géré dans index.css.
 */
export default function TutorialButton({ t, inline = false }) {
  const { openTutorial } = useTutorialContext();
  const [hovered, setHovered] = useState(false);

  return (
    <button
      className={`tutorial-btn ${inline ? 'tutorial-btn--inline' : 'tutorial-btn--floating'}`}
      onClick={openTutorial}
      title={t('tuto_open_btn_title')}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        ...(inline
          ? { position: 'relative', flexShrink: 0, width: '34px', height: '34px' }
          : { position: 'fixed', bottom: '28px', right: '28px', zIndex: 9999, width: '44px', height: '44px' }),
        borderRadius:   '50%',
        background:     hovered ? 'var(--text-primary)' : 'var(--bg-card)',
        border:         '1px solid var(--border-muted)',
        boxShadow:      inline
          ? '0 2px 0 var(--border-primary)'
          : hovered
            ? '0 3px 0 var(--border-primary)'
            : '0 4px 0 var(--border-primary)',
        transform:      hovered ? 'translateY(-2px)' : 'none',
        cursor:         'pointer',
        display:        'flex',
        alignItems:     'center',
        justifyContent: 'center',
        transition:     'background 0.15s, box-shadow 0.15s, transform 0.15s',
      }}
      aria-label={t('tuto_open_btn_title')}
    >
      <span style={{
        fontFamily: "'Playfair Display', serif",
        fontSize:   '1.2rem',
        fontWeight: 900,
        color:      hovered ? 'var(--bg-card)' : 'var(--text-primary)',
        lineHeight: 1,
        userSelect: 'none',
        transition: 'color 0.15s',
      }}>
        ?
      </span>

      {hovered && !inline && (
        <span style={{
          position:      'absolute',
          right:         '52px',
          fontFamily:    "'DM Mono', monospace",
          fontSize:      '0.62rem',
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color:         'var(--text-primary)',
          background:    'var(--bg-card)',
          border:        '1.5px solid var(--border-muted)',
          borderRadius:  '10px',
          padding:       '4px 10px',
          whiteSpace:    'nowrap',
          boxShadow:     '0 2px 0 var(--border-muted)',
          pointerEvents: 'none',
        }}>
          {t('tuto_open_btn_title')}
        </span>
      )}
    </button>
  );
}