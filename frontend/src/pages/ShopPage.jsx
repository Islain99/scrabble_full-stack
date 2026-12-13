// src/pages/ShopPage.jsx
// Boutique (#/shop) : abonnements (mensuel ou annuel) et packs de crédits, payés
// avec Stripe Checkout ; mon abonnement et mes achats ; portail client Stripe.
//
// Les crédits et le niveau sont versés par le serveur à la confirmation de Stripe
// (webhook), jamais au retour du navigateur : au retour, la page attend que le
// portefeuille change. Dans l'app Android, aucun achat (règles de Google Play).
import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useEconomy } from '../context/EconomyContext';
import { useLanguage } from '../context/LanguageContext';
import { getBillingMe, getOffers, openPortal, startCheckout } from '../api/billingService';
import { Card, PageHeader, RetroButton, Spinner } from '../components/ui';
import TierBadge from '../components/TierBadge';
import { TERMS_VERSION } from '../i18n/terms';

const LOCALES = { fr: 'fr-CA', en: 'en-CA' };
const NATIVE = Capacitor.isNativePlatform();
const SITE_URL = import.meta.env.VITE_PUBLIC_SITE_URL || '';

function checkoutResult() {
  const query = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(query).get('checkout');          // success | canceled | null
}

export default function ShopPage() {
  const { t, language } = useLanguage();
  const { wallet, refreshWallet, tierOf } = useEconomy();
  const [offers, setOffers] = useState(null);
  const [me, setMe] = useState(null);
  const [interval, setInterval_] = useState('month');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(null);                       // clé du bouton en cours
  const [error, setError] = useState(null);
  const [result, setResult] = useState(checkoutResult);         // retour de Stripe
  const [waiting, setWaiting] = useState(result === 'success');

  const locale = LOCALES[language] ?? language;
  const money = (price) => new Intl.NumberFormat(locale, { style: 'currency', currency: price.currency }).format(price.amount / 100);
  const fmtDate = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(iso));
  const n = (v) => new Intl.NumberFormat(locale).format(v ?? 0);
  const name = (x) => (language === 'en' ? x.name_en : x.name_fr);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getOffers(), getBillingMe()])
      .then(([o, m]) => {
        if (cancelled) return;
        setOffers(o);
        setMe(m);
        if (m.terms_accepted_version === o.terms_version) setAccepted(true);
      })
      .catch(() => { if (!cancelled) setError(t('shop_error_load')); });
    return () => { cancelled = true; };
  }, [t]);

  // Retour de Stripe : on enlève ?checkout de l'adresse, puis on attend la confirmation (≈ 20 s au plus)
  useEffect(() => {
    if (!result) return undefined;
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/shop`);
    if (result !== 'success') return undefined;
    let tries = 0;
    const id = window.setInterval(async () => {
      tries += 1;
      try {
        const [m] = await Promise.all([getBillingMe(), refreshWallet()]);
        setMe(m);
        const fresh = m.purchases[0] && Date.now() - new Date(m.purchases[0].created_at).getTime() < 10 * 60 * 1000;
        if (fresh || tries >= 10) { window.clearInterval(id); setWaiting(false); }
      } catch { /* on réessaie */ }
    }, 2000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, au retour de Stripe
  }, [result]);

  const go = async (key, fn) => {
    setBusy(key); setError(null);
    try {
      window.location.assign(await fn());
    } catch (err) {
      setError(err?.response?.data?.detail || t('shop_error_pay'));
      setBusy(null);
    }
  };

  const buyTier = (tier) => go(`tier-${tier.id}`, () => startCheckout({
    kind: 'subscription', tier_id: tier.id, interval, terms_version: TERMS_VERSION, language,
  }));
  const buyPack = (pack) => go(`pack-${pack.id}`, () => startCheckout({
    kind: 'credits', pack_id: pack.id, terms_version: TERMS_VERSION, language,
  }));
  const manage = () => go('portal', openPortal);

  if (error && !offers) return <div className="s-page"><div className="s-container"><p className="st-note" data-tone="error">{error}</p></div></div>;
  if (!offers || !me) return <div className="s-page"><div className="s-container cr-loading"><Spinner size={20} /></div></div>;

  const sub = me.subscription;
  const subTier = sub.tier_id ? tierOf(sub.tier_id) : null;
  const paying = sub.source === 'stripe' && ['active', 'trialing', 'past_due'].includes(sub.status);
  const hasYear = offers.tiers.some(x => x.year);
  const hasMonth = offers.tiers.some(x => x.month);
  const shownInterval = hasMonth && hasYear ? interval : (hasYear ? 'year' : 'month');
  const termsOk = accepted && offers.terms_version === TERMS_VERSION;
  const canBuy = offers.enabled && !NATIVE;

  return (
    <div className="s-page">
      <div className="s-container shop">
        <PageHeader title={t('shop_title')} subtitle={t('shop_subtitle')} />

        {result === 'success' && (
          <p className="st-note" data-tone="ok" role="status">
            {waiting ? <><Spinner size={12} /> {t('shop_paid_waiting')}</> : t('shop_paid_done')}
          </p>
        )}
        {result === 'canceled' && (
          <p className="st-note" role="status">{t('shop_canceled')} <button type="button" className="acc-link" onClick={() => setResult(null)}>✕</button></p>
        )}
        {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

        {!offers.enabled && <Card><Card.Body><p className="acc-text">{t('shop_closed')}</p></Card.Body></Card>}
        {offers.enabled && NATIVE && (
          <Card><Card.Body>
            <p className="acc-text">{t('shop_native')}</p>
            {SITE_URL && <p className="acc-text"><a className="acc-link" href={`${SITE_URL}/#/shop`} target="_blank" rel="noreferrer">{SITE_URL.replace(/^https?:\/\//, '')}</a></p>}
          </Card.Body></Card>
        )}

        {/* Mon abonnement */}
        <Card>
          <Card.Header><span className="cr-h">{t('shop_my_sub')}</span></Card.Header>
          <Card.Body className="shop-mine">
            <div className="shop-mine-line">
              {subTier ? <TierBadge tier={subTier} withName /> : <span className="acc-text">{t('shop_no_sub')}</span>}
              <span className="cr-amount">🪙 {n(wallet?.credits)}</span>
            </div>
            {paying && sub.status === 'past_due' && <p className="st-note" data-tone="warn">{t('shop_past_due')}</p>}
            {paying && sub.period_end && (
              <p className="acc-text">{t(sub.cancel_at_period_end ? 'shop_ends_on' : 'shop_renews_on', { date: fmtDate(sub.period_end) })}</p>
            )}
            {sub.source === 'admin' && sub.period_end && <p className="acc-text">{t('shop_gift_until', { date: fmtDate(sub.period_end) })}</p>}
            {sub.source === 'admin' && !sub.period_end && <p className="acc-text">{t('shop_gift')}</p>}
            {sub.can_manage && !NATIVE && (
              <div className="shop-actions">
                <RetroButton onClick={manage} disabled={busy !== null}>
                  {busy === 'portal' ? <Spinner size={12} /> : t('shop_manage')}
                </RetroButton>
                <span className="cr-hint">{t('shop_manage_hint')}</span>
              </div>
            )}
          </Card.Body>
        </Card>

        {canBuy && (offers.tiers.length > 0 || offers.packs.length > 0) && (
          <label className="shop-terms">
            <input type="checkbox" checked={termsOk} onChange={e => setAccepted(e.target.checked)} />
            <span>{t('shop_terms_pre')} <a className="acc-link" href="#/terms" target="_blank" rel="noreferrer">{t('shop_terms_link')}</a>{t('shop_terms_post')}</span>
          </label>
        )}

        {/* Abonnements */}
        {offers.tiers.length > 0 && (
          <section className="shop-section" aria-labelledby="shop-subs">
            <div className="shop-section-head">
              <h2 id="shop-subs" className="cr-h">{t('shop_subs')}</h2>
              {hasMonth && hasYear && (
                <div className="shop-period" role="radiogroup" aria-label={t('shop_period')}>
                  {['month', 'year'].map(i => (
                    <button key={i} type="button" role="radio" aria-checked={interval === i} className="s-chip"
                            data-active={interval === i} onClick={() => setInterval_(i)}>
                      {t(i === 'month' ? 'shop_monthly' : 'shop_yearly')}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="shop-grid">
              {offers.tiers.map(tier => {
                const price = tier[shownInterval];
                const current = paying && sub.tier_id === tier.id;
                const saving = tier.month && tier.year
                  ? Math.round((1 - tier.year.amount / (tier.month.amount * 12)) * 100) : 0;
                return (
                  <article key={tier.id} className="shop-card" style={{ '--tier-color': tier.color }} data-current={current || undefined}>
                    <header className="shop-card-head">
                      <TierBadge tier={tier} withName />
                      {current && <span className="shop-current">{t('shop_current')}</span>}
                    </header>
                    <p className="acc-text">{(language === 'en' ? tier.description_en : tier.description_fr) || ''}</p>
                    {tier.monthly_credits > 0 && <p className="shop-perk">🪙 {t('shop_monthly_credits', { count: n(tier.monthly_credits) })}</p>}
                    {price ? (
                      <p className="shop-price">
                        <strong>{money(price)}</strong> / {t(shownInterval === 'month' ? 'shop_per_month' : 'shop_per_year')}
                        {shownInterval === 'year' && saving > 0 && <span className="shop-saving">{t('shop_saving', { pct: saving })}</span>}
                      </p>
                    ) : <p className="cr-hint">{t('shop_not_this_period')}</p>}
                    {canBuy && price && !current && (
                      paying
                        ? <p className="cr-hint">{t('shop_change_in_portal')}</p>
                        : (
                          <RetroButton variant="primary" disabled={!termsOk || busy !== null} onClick={() => buyTier(tier)}>
                            {busy === `tier-${tier.id}` ? <Spinner size={12} /> : t('shop_subscribe')}
                          </RetroButton>
                        )
                    )}
                  </article>
                );
              })}
            </div>
            <p className="cr-hint">{t('shop_subs_hint')}</p>
          </section>
        )}

        {/* Packs de crédits */}
        {offers.packs.length > 0 && (
          <section className="shop-section" aria-labelledby="shop-packs">
            <h2 id="shop-packs" className="cr-h">{t('shop_packs')}</h2>
            <div className="shop-grid shop-grid--packs">
              {offers.packs.map(pack => (
                <article key={pack.id} className="shop-card shop-pack">
                  <span className="shop-pack-credits">🪙 {n(pack.credits)}</span>
                  <span className="acc-text">{name(pack)}</span>
                  <p className="shop-price"><strong>{money(pack.price)}</strong></p>
                  {canBuy && (
                    <RetroButton variant="primary" disabled={!termsOk || busy !== null} onClick={() => buyPack(pack)}>
                      {busy === `pack-${pack.id}` ? <Spinner size={12} /> : t('shop_buy')}
                    </RetroButton>
                  )}
                </article>
              ))}
            </div>
            <p className="cr-hint">{t('shop_packs_hint')}</p>
          </section>
        )}

        {/* Mes achats */}
        {me.purchases.length > 0 && (
          <Card>
            <Card.Header><span className="cr-h">{t('shop_history')}</span></Card.Header>
            <Card.Body>
              <ul className="cr-history">
                {me.purchases.map(p => (
                  <li key={p.id} className="cr-tx">
                    <span>{p.description}{p.credits ? ` · +${n(p.credits)} 🪙` : ''}</span>
                    <span className="cr-hint">
                      {money({ amount: p.amount, currency: p.currency })} · {fmtDate(p.created_at)}
                      {p.status === 'refunded' && ` · ${t('shop_refunded')}`}
                    </span>
                  </li>
                ))}
              </ul>
            </Card.Body>
          </Card>
        )}

        <p className="cr-hint shop-legal">
          {t('shop_legal')} <a className="acc-link" href="#/terms">{t('shop_terms_link')}</a> · <a className="acc-link" href="#/privacy">{t('shop_privacy_link')}</a>
        </p>
      </div>
    </div>
  );
}
