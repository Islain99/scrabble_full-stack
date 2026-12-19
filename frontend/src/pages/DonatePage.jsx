// src/pages/DonatePage.jsx
// Page « Faire un don » (#/donate) : remplace la boutique quand l'administrateur
// désactive la monétisation (dashboard › Monétisation). Le joueur choisit un
// montant suggéré ou le sien, puis paie avec Stripe Checkout ; au retour, la même
// confirmation que la boutique (components/shop/CheckoutFlow.jsx) dit merci.
// Un don ne donne ni crédits ni avantage. Un abonnement payé avant la fermeture
// reste gérable ici (portail Stripe). Dans l'app Android : aucun paiement.
import React, { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useLanguage } from '../context/LanguageContext';
import { useAppConfig } from '../context/AppConfigContext';
import { useEconomy } from '../context/EconomyContext';
import { getBillingMe, openPortal, startDonation } from '../api/billingService';
import { Card, PageHeader, RetroButton, Spinner } from '../components/ui';
import { CheckoutCanceled, CheckoutReturn } from '../components/shop/CheckoutFlow';
import { useMoney } from '../components/shop/money';
import FreeNotice from '../components/legal/FreeNotice';

const NATIVE = Capacitor.isNativePlatform();
const SITE_URL = import.meta.env.VITE_PUBLIC_SITE_URL || '';
const FALLBACK = { amounts: [300, 500, 1000, 2000], min: 100, max: 50000, currency: 'CAD', card: true, url: null };
const PAYING = ['active', 'trialing', 'past_due'];

// Retour de Stripe : ?checkout_session=cs_… (avant le #) et #/donate?checkout=success|canceled
function checkoutReturn() {
  const query = window.location.hash.split('?')[1] ?? '';
  const result = new URLSearchParams(query).get('checkout');
  const session = new URLSearchParams(window.location.search).get('checkout_session');
  if (!result && !session) return null;
  return { result: result || 'success', session: session && session.startsWith('cs_') ? session : null };
}

export default function DonatePage() {
  const { t, language } = useLanguage();
  const { monetization } = useAppConfig();
  const { refreshWallet, tierOf } = useEconomy();
  const money = useMoney();
  const donation = { ...FALLBACK, ...(monetization?.donation ?? {}) };
  const amounts = donation.amounts?.length ? donation.amounts : FALLBACK.amounts;

  const [choice, setChoice] = useState(() => amounts[Math.min(1, amounts.length - 1)]);
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [me, setMe] = useState(null);
  const [back] = useState(checkoutReturn);
  const [showBack, setShowBack] = useState(!!back);

  // Montant rond : « 5 $ » plutôt que « 5,00 $ »
  const fmt = (cents) => (cents % 100
    ? money({ amount: cents, currency: donation.currency })
    : new Intl.NumberFormat(language === 'en' ? 'en-CA' : 'fr-CA', { style: 'currency', currency: donation.currency, maximumFractionDigits: 0 }).format(cents / 100));
  const message = (language === 'en' ? donation.message_en : donation.message_fr) || t('don_default_message');

  useEffect(() => {
    let cancelled = false;
    getBillingMe().then(m => { if (!cancelled) setMe(m); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (back) window.history.replaceState(null, '', `${window.location.pathname}#/donate`);
  }, [back]);

  const closeBack = () => { setShowBack(false); refreshWallet(); getBillingMe().then(setMe).catch(() => {}); };

  // Montant choisi, en cents : « Autre montant » (dollars) l'emporte s'il est rempli
  const amount = useMemo(() => {
    if (other.trim() === '') return choice;
    const value = Number(other.replace(',', '.'));
    return Number.isFinite(value) ? Math.round(value * 100) : NaN;
  }, [choice, other]);
  const valid = Number.isFinite(amount) && amount >= donation.min && amount <= donation.max;

  const go = async (key, fn) => {
    setBusy(key); setError(null);
    try {
      window.location.assign(await fn());
    } catch (err) {
      setError(err?.response?.data?.detail || t('don_error'));
      setBusy(null);
    }
  };

  const donate = () => {
    if (!valid) { setError(t('don_invalid_amount', { min: fmt(donation.min), max: fmt(donation.max) })); return; }
    go('donate', () => startDonation(amount, language));
  };

  const sub = me?.subscription;
  const paying = sub && sub.source === 'stripe' && PAYING.includes(sub.status);
  const subTier = paying && sub.tier_id ? tierOf(sub.tier_id) : null;
  const canCard = donation.card && !NATIVE;

  return (
    <div className="s-page">
      <div className="s-container shop don">
        <PageHeader title={t('don_title')} subtitle={t('don_subtitle')} />

        {showBack && back.session && <CheckoutReturn sessionId={back.session} onClose={closeBack} />}
        {showBack && !back.session && back.result === 'canceled' && <CheckoutCanceled onClose={closeBack} backLabel={t('don_back')} />}

        <section className="shop-hero don-hero fx-pop" aria-labelledby="don-message">
          <span className="shop-hero-deco" aria-hidden="true" />
          <div className="shop-hero-main">
            <span className="don-heart" aria-hidden="true">♥</span>
            <p id="don-message" className="don-message">{message}</p>
          </div>
        </section>

        <FreeNotice />

        {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

        {NATIVE && (
          <Card><Card.Body>
            <p className="acc-text">{t('don_native')}</p>
            {SITE_URL && <p className="acc-text"><a className="acc-link" href={`${SITE_URL}/#/donate`} target="_blank" rel="noreferrer">{SITE_URL.replace(/^https?:\/\//, '')}</a></p>}
          </Card.Body></Card>
        )}

        {canCard && (
          <section className="shop-section" aria-labelledby="don-choose">
            <h2 id="don-choose" className="shop-h2">{t('don_choose')}</h2>
            <div className="don-amounts" role="radiogroup" aria-label={t('don_choose')}>
              {amounts.map(a => (
                <button key={a} type="button" role="radio" className="don-amount"
                        aria-checked={other.trim() === '' && choice === a}
                        onClick={() => { setChoice(a); setOther(''); setError(null); }}>
                  {fmt(a)}
                </button>
              ))}
              <label className="don-other">
                <span>{t('don_other')}</span>
                <input type="text" inputMode="decimal" className="adm-input don-other-input" value={other}
                       aria-label={t('don_other_aria')} placeholder="25"
                       onChange={e => { setOther(e.target.value.replace(/[^\d.,]/g, '').slice(0, 7)); setError(null); }} />
                <span aria-hidden="true">$</span>
              </label>
            </div>
            <p className="cr-hint">{t('don_range', { min: fmt(donation.min), max: fmt(donation.max) })}</p>
            <div className="shop-actions">
              <RetroButton variant="primary" onClick={donate} disabled={busy !== null || !valid}>
                {busy === 'donate' ? <><Spinner size={12} /> {t('don_opening')}</> : <>♥ {t('don_button', { amount: valid ? fmt(amount) : '…' })}</>}
              </RetroButton>
            </div>
            <p className="cr-hint">{t('don_secure')}</p>
          </section>
        )}

        {!NATIVE && !donation.card && !donation.url && (
          <Card><Card.Body><p className="acc-text">{t('don_unavailable')}</p></Card.Body></Card>
        )}

        {donation.url && !NATIVE && (
          <Card><Card.Body>
            <p className="acc-text">{t('don_external')} :{' '}
              <a className="acc-link" href={donation.url} target="_blank" rel="noreferrer noopener">
                {donation.url.replace(/^https:\/\//, '')} ↗
              </a>
            </p>
          </Card.Body></Card>
        )}

        {/* Abonnement payé avant la fermeture de la boutique : toujours gérable */}
        {paying && !NATIVE && (
          <Card>
            <Card.Header><span className="cr-h">{t('don_my_sub')}{subTier ? ` · ${language === 'en' ? subTier.name_en : subTier.name_fr}` : ''}</span></Card.Header>
            <Card.Body className="don-sub">
              <p className="acc-text">{t('don_my_sub_text')}</p>
              {sub.can_manage && (
                <RetroButton onClick={() => go('portal', openPortal)} disabled={busy !== null}>
                  {busy === 'portal' ? <Spinner size={12} /> : t('shop_manage')}
                </RetroButton>
              )}
            </Card.Body>
          </Card>
        )}

        <p className="cr-hint shop-legal">
          {t('don_not_charity')} <a className="acc-link" href="#/terms">{t('shop_terms_link')}</a> · <a className="acc-link" href="#/privacy">{t('shop_privacy_link')}</a>
        </p>
      </div>
    </div>
  );
}
