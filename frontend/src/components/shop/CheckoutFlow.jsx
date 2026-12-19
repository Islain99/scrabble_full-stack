// src/components/shop/CheckoutFlow.jsx
//
// Parcours de paiement, en trois étapes visibles :
//   1. Récapitulatif (CheckoutDialog) : ce que le joueur achète, ce qu'il reçoit,
//      le renouvellement, les conditions ; puis départ vers Stripe Checkout.
//   2. Paiement sécurisé : la page de Stripe.
//   3. Confirmation (CheckoutReturn) : au retour, l'application relit le paiement
//      chez Stripe et verse crédits et niveau, en montrant chaque étape.
// Styles : styles/payments.css.

import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useEconomy } from '../../context/EconomyContext';
import { confirmCheckout } from '../../api/billingService';
import TierBadge from '../TierBadge';
import { Spinner } from '../ui';
import { useMoney } from './money';

const LOCALES = { fr: 'fr-CA', en: 'en-CA' };

// ── Fenêtre modale ────────────────────────────────────────────────

function Modal({ labelledBy, onClose, children, wide = false }) {
  const boxRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    boxRef.current?.querySelector('[data-autofocus]')?.focus();
    const onKey = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('pay-lock');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('pay-lock');
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [onClose]);
  return (
    <div className="pay-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div ref={boxRef} className={`pay-modal${wide ? ' pay-modal--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>
  );
}

Modal.propTypes = { labelledBy: PropTypes.string, onClose: PropTypes.func, children: PropTypes.node, wide: PropTypes.bool };

// ── Fil des étapes ────────────────────────────────────────────────

function Steps({ current }) {
  const { t } = useLanguage();
  const steps = ['pay_step_summary', 'pay_step_stripe', 'pay_step_done'];
  return (
    <ol className="pay-steps" aria-label={t('pay_steps')}>
      {steps.map((key, i) => (
        <li key={key} className="pay-step" data-state={i < current ? 'done' : i === current ? 'current' : 'todo'}
            aria-current={i === current ? 'step' : undefined}>
          <span className="pay-step-dot" aria-hidden="true">{i < current ? '✓' : i + 1}</span>
          <span className="pay-step-label">{t(key)}</span>
        </li>
      ))}
    </ol>
  );
}

Steps.propTypes = { current: PropTypes.number.isRequired };

// ── 1. Récapitulatif ──────────────────────────────────────────────

/**
 * item : { kind: 'subscription', tier, interval, price, saving }
 *      | { kind: 'credits', pack, price }
 */
export function CheckoutDialog({ item, termsAccepted, onTerms, busy, error, onConfirm, onClose }) {
  const { t, language } = useLanguage();
  const money = useMoney();
  const fmt = (v) => new Intl.NumberFormat(LOCALES[language] ?? language).format(v ?? 0);
  const name = (x) => (language === 'en' ? x.name_en : x.name_fr);
  const sub = item.kind === 'subscription';

  const lines = [];
  if (sub) {
    const monthly = item.tier.monthly_credits;
    if (monthly > 0) {
      lines.push(item.interval === 'year'
        ? t('pay_gets_year', { count: fmt(monthly * 12), monthly: fmt(monthly) })
        : t('pay_gets_month', { count: fmt(monthly) }));
    }
    lines.push(t('pay_gets_badge', { name: name(item.tier) }));
    lines.push(t(item.interval === 'year' ? 'pay_renews_year' : 'pay_renews_month'));
    if (item.interval === 'year' && item.saving > 0) lines.push(t('pay_saving', { pct: item.saving }));
  } else {
    lines.push(t('pay_gets_pack', { count: fmt(item.pack.credits) }));
    lines.push(t('pay_no_renewal'));
  }

  return (
    <Modal labelledBy="pay-summary-title" onClose={busy ? null : onClose}>
      <Steps current={0} />
      <h2 id="pay-summary-title" className="pay-title">{t('pay_summary_title')}</h2>

      <div className="pay-item" style={sub ? { '--tier-color': item.tier.color } : undefined}>
        <div className="pay-item-name">
          {sub ? <TierBadge tier={item.tier} withName /> : <span className="pay-coins">🪙 {fmt(item.pack.credits)}</span>}
          <span className="pay-item-kind">
            {sub ? t(item.interval === 'year' ? 'pay_sub_year' : 'pay_sub_month') : `${t('pay_pack')} · ${name(item.pack)}`}
          </span>
        </div>
        <div className="pay-item-price">
          <strong>{money(item.price)}</strong>
          <span>{sub ? t(item.interval === 'year' ? 'pay_per_year' : 'pay_per_month') : t('pay_once')}</span>
        </div>
      </div>

      <ul className="pay-gets">
        {lines.map(line => <li key={line}>{line}</li>)}
      </ul>

      <label className="pay-terms">
        <input type="checkbox" checked={termsAccepted} onChange={e => onTerms(e.target.checked)} disabled={busy} />
        <span>{t('shop_terms_pre')} <a className="acc-link" href="#/terms" target="_blank" rel="noreferrer">{t('shop_terms_link')}</a>{t('shop_terms_post')}</span>
      </label>

      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

      <div className="pay-actions">
        <button type="button" className="pay-btn pay-btn--primary" data-autofocus
                disabled={!termsAccepted || busy} onClick={onConfirm}
                aria-describedby={!termsAccepted ? 'pay-terms-needed' : undefined}>
          {busy ? <><Spinner size={12} /> {t('pay_opening')}</> : <>🔒 {t('pay_button', { price: money(item.price) })}</>}
        </button>
        <button type="button" className="pay-btn" onClick={onClose} disabled={busy}>{t('pay_cancel')}</button>
      </div>
      {!termsAccepted && <p id="pay-terms-needed" className="pay-fine">{t('pay_terms_needed')}</p>}
      <p className="pay-fine">{t('pay_secure')}</p>
    </Modal>
  );
}

CheckoutDialog.propTypes = {
  item: PropTypes.object.isRequired,
  termsAccepted: PropTypes.bool.isRequired,
  onTerms: PropTypes.func.isRequired,
  busy: PropTypes.bool,
  error: PropTypes.string,
  onConfirm: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

// ── 3. Confirmation au retour ─────────────────────────────────────

const POLL_MS = 1500;
const POLL_MAX = 20;            // ≈ 30 s, puis « encore un instant » et bouton Réessayer

function CountUp({ to, format }) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const duration = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 900;
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const k = duration ? Math.min(1, (now - start) / duration) : 1;
      setValue(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <>{format(value)}</>;
}

CountUp.propTypes = { to: PropTypes.number.isRequired, format: PropTypes.func.isRequired };

export function CheckoutReturn({ sessionId, onClose, onSettled }) {
  const { t, language } = useLanguage();
  const { refreshUser } = useAuth();
  const { refreshWallet, tierOf } = useEconomy();
  const money = useMoney();
  const fmt = (v) => new Intl.NumberFormat(LOCALES[language] ?? language).format(v ?? 0);
  const fmtDate = (iso) => new Intl.DateTimeFormat(LOCALES[language] ?? language, { dateStyle: 'long' }).format(new Date(iso));

  // phase : checking | done | pending | open | expired | slow | error
  const [phase, setPhase] = useState('checking');
  const [result, setResult] = useState(null);
  const [round, setRound] = useState(0);            // nouveau tour de vérification (Réessayer)

  useEffect(() => {
    let stopped = false;
    let tries = 0;
    let timer;
    const check = async () => {
      tries += 1;
      try {
        const r = await confirmCheckout(sessionId);
        if (stopped) return;
        setResult(r);
        if (r.state === 'done') {
          setPhase('done');
          refreshWallet();
          refreshUser?.();
          onSettled?.();
          return;
        }
        if (r.state === 'pending' || r.state === 'open' || r.state === 'expired') { setPhase(r.state); return; }
      } catch (err) {
        if (stopped) return;
        if (err?.response?.status === 404) { setPhase('error'); return; }
      }
      if (tries >= POLL_MAX) { setPhase('slow'); return; }
      timer = window.setTimeout(check, POLL_MS);
    };
    check();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [sessionId, round, refreshWallet, refreshUser, onSettled]);

  const retry = () => { setPhase('checking'); setRound(r => r + 1); };
  const sub = result?.kind === 'subscription';
  const gift = result?.kind === 'donation';            // don (boutique fermée) : aucun crédit
  const purchase = result?.purchase;
  const tier = sub && result?.subscription?.tier_id ? tierOf(result.subscription.tier_id) : null;
  const working = phase === 'checking' || phase === 'slow';
  const titleKey = {
    done: gift ? 'don_thanks_title' : 'pay_done_title', pending: 'pay_pending_title', open: 'pay_open_title', expired: 'pay_open_title',
    slow: 'pay_slow_title',
  }[phase] ?? 'pay_return_title';

  return (
    <Modal labelledBy="pay-return-title" onClose={phase === 'checking' ? null : onClose} wide={phase === 'done'}>
      <Steps current={phase === 'done' ? 3 : 2} />
      <h2 id="pay-return-title" className="pay-title">{t(titleKey)}</h2>

      {(working || phase === 'done') && (
        <ul className="pay-checks" aria-live="polite">
          <li data-state={result && result.state !== 'open' ? 'done' : 'busy'}>
            <span className="pay-check-icon" aria-hidden="true">{result && result.state !== 'open' ? '✓' : <Spinner size={12} />}</span>
            {t('pay_check_paid')}
          </li>
          <li data-state={phase === 'done' ? 'done' : result ? 'busy' : 'todo'}>
            <span className="pay-check-icon" aria-hidden="true">
              {phase === 'done' ? '✓' : result ? <Spinner size={12} /> : '·'}
            </span>
            {t(sub ? 'pay_check_sub' : gift ? 'don_check_recorded' : 'pay_check_credits')}
          </li>
        </ul>
      )}

      {phase === 'done' && gift && (
        <div className="pay-done">
          <p className="acc-text">{t('don_thanks')}</p>
          {purchase && <p className="pay-fine">{money({ amount: purchase.amount, currency: purchase.currency })}</p>}
        </div>
      )}
      {phase === 'done' && !gift && (
        <div className="pay-done">
          {purchase?.credits > 0 && (
            <p className="pay-gain">
              <span className="pay-gain-num">+<CountUp to={purchase.credits} format={fmt} /></span>
              <span className="pay-gain-label">🪙 {t('pay_done_credits')}</span>
            </p>
          )}
          {sub && tier && (
            <p className="pay-done-line">
              <TierBadge tier={tier} withName /> {t('pay_done_sub', { name: language === 'en' ? tier.name_en : tier.name_fr })}
            </p>
          )}
          {sub && result.subscription.period_end && (
            <p className="pay-fine">{t('pay_done_renews', { date: fmtDate(result.subscription.period_end) })}</p>
          )}
          <p className="pay-fine">
            {t('pay_done_balance', { count: fmt(result.credits) })}
            {purchase && <> · {money({ amount: purchase.amount, currency: purchase.currency })}</>}
          </p>
        </div>
      )}

      {phase === 'pending' && <p className="acc-text">{t('pay_pending')}</p>}
      {phase === 'open' && <p className="acc-text">{t('pay_open')}</p>}
      {phase === 'expired' && <p className="acc-text">{t('pay_expired')}</p>}
      {phase === 'slow' && <p className="acc-text">{t('pay_slow')}</p>}
      {phase === 'error' && <p className="st-note" data-tone="error" role="alert">{t('pay_error')}</p>}

      <div className="pay-actions">
        {phase === 'done' && (
          <>
            <a className="pay-btn pay-btn--primary" href="#/" data-autofocus onClick={onClose}>{t('pay_play')}</a>
            <a className="pay-btn" href="#/purchases" onClick={onClose}>{t('pay_see_purchases')}</a>
          </>
        )}
        {(phase === 'slow' || phase === 'error') && (
          <button type="button" className="pay-btn pay-btn--primary" data-autofocus onClick={retry}>{t('pay_retry')}</button>
        )}
        {(phase === 'pending' || phase === 'slow') && (
          <a className="pay-btn" href="#/purchases" onClick={onClose}>{t('pay_see_purchases')}</a>
        )}
        {phase !== 'checking' && phase !== 'done' && (
          <button type="button" className="pay-btn" data-autofocus={phase === 'open' || phase === 'expired' || phase === 'pending' ? true : undefined}
                  onClick={onClose}>{t(phase === 'open' || phase === 'expired' ? (gift ? 'don_back' : 'pay_back_shop') : 'pay_close')}</button>
        )}
      </div>
    </Modal>
  );
}

CheckoutReturn.propTypes = { sessionId: PropTypes.string.isRequired, onClose: PropTypes.func.isRequired, onSettled: PropTypes.func };

// ── Retour « annulé » ─────────────────────────────────────────────

export function CheckoutCanceled({ onClose, backLabel }) {
  const { t } = useLanguage();
  return (
    <Modal labelledBy="pay-canceled-title" onClose={onClose}>
      <Steps current={1} />
      <h2 id="pay-canceled-title" className="pay-title">{t('pay_canceled_title')}</h2>
      <p className="acc-text">{t('pay_canceled')}</p>
      <div className="pay-actions">
        <button type="button" className="pay-btn pay-btn--primary" data-autofocus onClick={onClose}>{backLabel ?? t('pay_back_shop')}</button>
      </div>
    </Modal>
  );
}

CheckoutCanceled.propTypes = { onClose: PropTypes.func.isRequired, backLabel: PropTypes.string };
