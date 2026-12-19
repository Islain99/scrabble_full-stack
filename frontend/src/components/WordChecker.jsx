// src/components/WordChecker.jsx
//
// Vérificateur de mot : le joueur teste un mot avant de le poser.
// Le serveur répond avec le dictionnaire de la langue de la partie et les
// pièces du chevalet (jokers compris) : mot valide ? formable ? lettres
// manquantes ? Sans limite d'utilisation, tant que le chevalet a des pièces.
//
// onCheck(word) → Promise<{ word, valid, formable, joker_letters, missing, points }>

import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { Modal } from './ui/Modal';
import RetroButton from './ui/RetroButton';

const HISTORY_MAX = 6;

/** Bouton d'ouverture, au style du panneau de la partie (ordinateur). */
export function WordCheckerButton({ onClick, disabled }) {
  const { t } = useLanguage();
  return (
    <button type="button" className="ga-hint wc-open" disabled={disabled} onClick={onClick} title={t('wc_title')}>
      <span aria-hidden="true">🔎</span> {t('wc_open')}
    </button>
  );
}

function Verdict({ result, t }) {
  const jokers = result.joker_letters ?? [];
  const missing = result.missing ?? [];
  const playable = result.valid && result.formable;
  return (
    <div className={`wc-result ${playable ? 'wc-result--ok' : result.valid ? 'wc-result--partial' : 'wc-result--ko'}`}
      role="status" aria-live="polite">
      <div className="wc-word" aria-label={result.word}>
        {result.word.split('').map((ch, i) => <span key={i} className="wc-tile">{ch}</span>)}
      </div>
      <ul className="wc-lines">
        <li className={result.valid ? 'is-ok' : 'is-ko'}>
          <span aria-hidden="true">{result.valid ? '✓' : '✕'}</span>
          {t(result.valid ? 'wc_valid' : 'wc_invalid')}
        </li>
        <li className={result.formable ? 'is-ok' : 'is-ko'}>
          <span aria-hidden="true">{result.formable ? '✓' : '✕'}</span>
          {result.formable ? t('wc_formable') : t('wc_missing', { letters: missing.join(', ') })}
        </li>
        {jokers.length > 0 && (
          <li className="is-info">
            <span aria-hidden="true">★</span>
            {t('wc_jokers', { letters: jokers.join(', ') })}
          </li>
        )}
      </ul>
      {!result.formable && result.valid && <p className="wc-note">{t('wc_board_note')}</p>}
      {result.formable && (
        <p className="wc-note">{t('wc_points', { points: result.points ?? 0 })}</p>
      )}
    </div>
  );
}

export default function WordChecker({ open, onClose, onCheck, rack = [] }) {
  const { t } = useLanguage();
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const inputRef = useRef(null);
  const noTiles = rack.length === 0;

  // Nouvelle ouverture : le dernier résultat reste, le champ reprend le focus
  useEffect(() => {
    if (!open) return undefined;
    const id = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(id);
  }, [open]);

  if (!open) return null;

  const submit = async (e) => {
    e?.preventDefault();
    const w = word.trim();
    if (!w || busy || noTiles) return;
    setBusy(true);
    setError('');
    try {
      const res = await onCheck(w);
      setResult(res);
      setHistory(h => [res, ...h.filter(x => x.word !== res.word)].slice(0, HISTORY_MAX));
      setWord('');
    } catch (err) {
      setResult(null);
      setError(err?.response?.data?.detail || t('wc_error'));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  return (
    <Modal onClose={onClose} title={`🔎 ${t('wc_title')}`} className="wc-modal" style={{ maxWidth: '420px' }}>
      <p className="vb-modal-text wc-intro">{t('wc_intro')}</p>

      <div className="wc-rack" aria-label={t('wc_your_rack')}>
        {rack.map((tile, i) => (
          <span key={i} className={`wc-tile wc-tile--rack${tile.letter === '*' ? ' wc-tile--joker' : ''}`}>
            {tile.letter === '*' ? '★' : tile.letter}
          </span>
        ))}
      </div>

      {noTiles ? (
        <p className="wc-note">{t('wc_no_tiles')}</p>
      ) : (
        <form className="wc-form" onSubmit={submit}>
          <input
            ref={inputRef}
            className="wc-input"
            value={word}
            onChange={e => setWord(e.target.value)}
            maxLength={15}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t('wc_placeholder')}
            aria-label={t('wc_placeholder')}
          />
          <RetroButton variant="primary" type="submit" disabled={busy || !word.trim()}>
            {busy ? '…' : t('wc_check')}
          </RetroButton>
        </form>
      )}

      {error && <p className="wc-error" role="alert">{error}</p>}
      {result && <Verdict result={result} t={t} />}

      {history.length > 1 && (
        <div className="wc-history">
          <span className="wc-history-label">{t('wc_history')}</span>
          <ul>
            {history.slice(1).map(h => (
              <li key={h.word} className={h.valid && h.formable ? 'is-ok' : h.valid ? 'is-partial' : 'is-ko'}>
                <button type="button" onClick={() => setResult(h)}>
                  {h.valid && h.formable ? '✓' : h.valid ? '◐' : '✕'} {h.word}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <RetroButton variant="default" onClick={onClose} style={{ alignSelf: 'center' }}>{t('wc_close')}</RetroButton>
    </Modal>
  );
}
