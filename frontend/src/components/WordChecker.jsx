// src/components/WordChecker.jsx
//
// Vérificateur de mot : le joueur teste un mot avant de le poser.
// Le serveur répond avec le dictionnaire de la langue de la partie et les
// lettres du chevalet (jokers compris) : mot valide ? formable ? lettres
// manquantes ? Chaque vérification coûte des crédits (prix réglé dans le
// dashboard, EconomyRules.word_check_price) : sans limite tant que le solde suffit.
//
// onCheck(word) → Promise<{ word, valid, formable, joker_letters, missing, points, charged, credits }>

import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useEconomy } from '../context/EconomyContext';
import { useShopOpen } from '../context/AppConfigContext';
import { Modal } from './ui/Modal';
import RetroButton from './ui/RetroButton';
import DefinitionLink from './DefinitionLink';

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

function Verdict({ result, t, language }) {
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
      {/* Lien gratuit vers la page Dictionnaires, dans la langue de la partie */}
      {result.valid && <p className="wc-note"><DefinitionLink word={result.word} language={language} /></p>}
    </div>
  );
}

export default function WordChecker({ open, onClose, onCheck, rack = [], language = 'fr' }) {
  const { t } = useLanguage();
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const inputRef = useRef(null);
  const { isAuthenticated } = useAuth();
  const economy = useEconomy();
  const shopOpen = useShopOpen();
  const rules = economy.rules;
  const price = rules && rules.enabled !== false ? (rules.word_check_price ?? 0) : 0;
  const credits = economy.credits;
  // Solde inconnu (portefeuille en cours de chargement) : le serveur tranchera
  const cannotPay = price > 0 && credits != null && credits < price;
  const blocked = !isAuthenticated || cannotPay;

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
    if (!w || busy || blocked) return;
    setBusy(true);
    setError('');
    try {
      const res = await onCheck(w);
      if (typeof res.credits === 'number') economy.setCredits(res.credits);
      setResult(res);
      setHistory(h => [res, ...h.filter(x => x.word !== res.word)].slice(0, HISTORY_MAX));
      setWord('');
    } catch (err) {
      setResult(null);
      const status = err?.response?.status;
      if (status === 402) economy.refreshWallet?.();
      setError(status === 402 ? t('wc_need_credits') : (err?.response?.data?.detail || t('wc_error')));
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

      {isAuthenticated && (
        <p className="wc-cost">
          <span>{price > 0 ? t('wc_cost', { price }) : t('wc_cost_free')}</span>
          {credits != null && <span className="wc-balance">🪙 {t('wc_balance', { credits })}</span>}
        </p>
      )}

      {!isAuthenticated ? (
        <p className="wc-note">{t('wc_login')}</p>
      ) : cannotPay ? (
        <p className="wc-error">{t('wc_need_credits')}{' '}
          {shopOpen ? <a className="acc-link" href="#/shop">{t('shop_link')}</a> : t('don_credits_hint')}</p>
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
            {busy ? '…' : price > 0 ? `${t('wc_check')} · ${price} 🪙` : t('wc_check')}
          </RetroButton>
        </form>
      )}

      {error && <p className="wc-error" role="alert">{error}</p>}
      {result && <Verdict result={result} t={t} language={language} />}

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
