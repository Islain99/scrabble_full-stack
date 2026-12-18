// src/components/JokerPicker.jsx
//
// Fenêtre de choix de la lettre représentée par un joker (★).
// Affichée quand le joueur pose un joker sur le plateau.

import React, { useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { Modal } from './ui/Modal';
import RetroButton from './ui/RetroButton';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export default function JokerPicker({ open, onPick, onCancel }) {
  const { t } = useLanguage();

  // Clavier : une lettre la choisit, Échap annule
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { onCancel(); return; }
      const k = e.key.toUpperCase();
      if (k.length === 1 && k >= 'A' && k <= 'Z') onPick(k);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onPick, onCancel]);

  if (!open) return null;

  return (
    <Modal onClose={onCancel} escape={false} title={`★ ${t('joker_pick_title')}`} style={{ maxWidth: '380px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '7px' }}>
        {LETTERS.map(letter => (
          <button key={letter} type="button" className="jp-letter" onClick={() => onPick(letter)} aria-label={letter}>
            {letter}
          </button>
        ))}
      </div>
      <RetroButton variant="default" onClick={onCancel} style={{ alignSelf: 'center' }}>{t('btn_cancel')}</RetroButton>
    </Modal>
  );
}
