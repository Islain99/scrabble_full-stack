// src/pages/ShopPage.jsx
// Boutique (#/shop) : abonnements (mensuel ou annuel) et packs de crédits, payés
// avec Stripe Checkout ; mon abonnement et mes achats ; portail client Stripe.
//
// Parcours (components/shop/CheckoutFlow.jsx) : récapitulatif → page Stripe →
// confirmation. Au retour, le serveur relit le paiement chez Stripe et verse
// crédits et niveau ; la page montre chaque étape. Dans l'app Android, aucun
// achat (règles de Google Play).
import React, { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useEconomy } from '../context/EconomyContext';
import { useLanguage } from '../context/LanguageContext';
import { getBillingMe, getOffers, openPortal, startCheckout } from '../api/billingService';
import { Card, PageHeader, RetroButton, Spinner } from '../components/ui';
import { CountUp } from '../components/ui/Motion';
import { CheckoutCanceled, CheckoutDialog, CheckoutReturn } from '../components/shop/CheckoutFlow';
import PurchaseList from '../components/shop/PurchaseList';
import { TERMS_VERSION } from '../i18n/terms';
import FreeNotice from '../components/legal/FreeNotice';

const LOCALES = { fr: 'fr-CA', en: 'en-CA' };
const NATIVE = Capacitor.isNativePlatform();
const SITE_URL = import.meta.env.VITE_PUBLIC_SITE_URL || '';

// Retour de Stripe : ?checkout_session=cs_… (avant le #) et #/shop?checkout=success|canceled
function checkoutReturn() {
  const query = window.location.hash.split('?')[1] ?? '';
  const result = new URLSearchParams(query).get('checkout');
  const session = new URLSearchParams(window.location.search).get('checkout_session');
  if (!result && !session) return null;
  return { result: result || 'success', session: session && session.startsWith('cs_') ? session : null };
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
  const [dialogError, setDialogError] = useState(null);
  const [selected, setSelected] = useState(null);               // achat en cours de récapitulatif
  const [back] = useState(checkoutReturn);                      // retour de Stripe
  const [showBack, setShowBack] = useState(!!back);

  const locale = LOCALES[language] ?? language;
  const money = (price) => new Intl.NumberFormat(locale, { style: 'currency', currency: price.currency }).format(price.amount / 100);
  const fmtDate = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(iso));
  const n = (v) => new Intl.NumberFormat(locale).format(v ?? 0);
  const name = (x) => (language === 'en' ? x.name_en : x.name_fr);
  const saving = (tier) => (tier.month && tier.year ? Math.round((1 - tier.year.amount / (tier.month.amount * 12)) * 100) : 0);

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

  // Retour de Stripe : on nettoie l'adresse (la confirmation s'affiche dans une fenêtre)
  useEffect(() => {
    if (back) window.history.replaceState(null, '', `${window.location.pathname}#/shop`);
  }, [back]);

  const reload = useCallback(() => getBillingMe().then(setMe).catch(() => {}), []);
  const closeBack = () => { setShowBack(false); reload(); refreshWallet(); };

  const go = async (key, fn) => {
    setBusy(key); setError(null); setDialogError(null);
    try {
      window.location.assign(await fn());
    } catch (err) {
      const message = err?.response?.data?.detail || t('shop_error_pay');
      if (selected) setDialogError(message); else setError(message);
      setBusy(null);
    }
  };

  const pay = () => go('checkout', () => (selected.kind === 'subscription'
    ? startCheckout({ kind: 'subscription', tier_id: selected.tier.id, interval: selected.interval,
                      terms_version: TERMS_VERSION, language })
    : startCheckout({ kind: 'credits', pack_id: selected.pack.id, terms_version: TERMS_VERSION, language })));
  const choose = (item) => { setDialogError(null); setSelected(item); };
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
  const bestSaving = Math.max(0, ...offers.tiers.map(saving));
  // Meilleure offre : le pack au plus petit prix par crédit (s'il y en a plusieurs)
  const bestPack = offers.packs.length > 1
    ? offers.packs.reduce((a, b) => (b.price.amount / b.credits < a.price.amount / a.credits ? b : a)).id
    : null;

  return (
    <div className="s-page">
      <div className="s-container shop">
        <PageHeader title={t('shop_title')} subtitle={t('shop_subtitle')} />

        {showBack && back.session && <CheckoutReturn sessionId={back.session} onClose={closeBack} onSettled={reload} />}
        {showBack && !back.session && back.result === 'canceled' && <CheckoutCanceled onClose={closeBack} />}
        {selected && (
          <CheckoutDialog item={selected} termsAccepted={termsOk} onTerms={setAccepted}
                          busy={busy === 'checkout'} error={dialogError}
                          onConfirm={pay} onClose={() => setSelected(null)} />
        )}

        {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

        {!offers.enabled && <Card><Card.Body><p className="acc-text">{t('shop_closed')}</p></Card.Body></Card>}
        {offers.enabled && NATIVE && (
          <Card><Card.Body>
            <p className="acc-text">{t('shop_native')}</p>
            {SITE_URL && <p className="acc-text"><a className="acc-link" href={`${SITE_URL}/#/shop`} target="_blank" rel="noreferrer">{SITE_URL.replace(/^https?:\/\//, '')}</a></p>}
          </Card.Body></Card>
        )}

        {/* Mon abonnement : bandeau aux couleurs de la marque, solde animé */}
        <section className="shop-hero fx-pop" aria-labelledby="shop-mine-title">
          <span className="shop-hero-deco" aria-hidden="true" />
          <div className="shop-hero-main">
            <h2 id="shop-mine-title" className="shop-hero-label">{t('shop_my_sub')}</h2>
            <div className="shop-hero-tier">
              {subTier
                ? <><span className="shop-hero-gem" aria-hidden="true">{subTier.badge || '◆'}</span>
                    <span className="shop-hero-name">{name(subTier)}</span></>
                : <span className="shop-hero-none">{t('shop_no_sub')}</span>}
            </div>
            {paying && sub.status === 'past_due' && <p className="st-note" data-tone="warn">{t('shop_past_due')}</p>}
            {paying && sub.period_end && (
              <p className="shop-hero-text">{t(sub.cancel_at_period_end ? 'shop_ends_on' : 'shop_renews_on', { date: fmtDate(sub.period_end) })}</p>
            )}
            {sub.source === 'admin' && sub.period_end && <p className="shop-hero-text">{t('shop_gift_until', { date: fmtDate(sub.period_end) })}</p>}
            {sub.source === 'admin' && !sub.period_end && <p className="shop-hero-text">{t('shop_gift')}</p>}
            {sub.can_manage && !NATIVE && (
              <div className="shop-actions">
                <RetroButton onClick={manage} disabled={busy !== null}>
                  {busy === 'portal' ? <Spinner size={12} /> : t('shop_manage')}
                </RetroButton>
                <span className="shop-hero-hint">{t('shop_manage_hint')}</span>
              </div>
            )}
          </div>
          <div className="shop-hero-wallet" aria-label={t('nav_credits_aria', { count: wallet?.credits ?? 0 })}>
            <span className="shop-hero-coin" aria-hidden="true">🪙</span>
            <span className="shop-hero-credits"><CountUp value={wallet?.credits ?? 0} /></span>
            <span className="shop-hero-unit">{t('shop_credits_word')}</span>
          </div>
        </section>

        {/* Abonnements */}
        {offers.tiers.length > 0 && (
          <section className="shop-section" aria-labelledby="shop-subs">
            <div className="shop-section-head">
              <h2 id="shop-subs" className="shop-h2">{t('shop_subs')}</h2>
              {hasMonth && hasYear && (
                <div className="shop-toggle" role="radiogroup" aria-label={t('shop_period')} data-pos={interval}>
                  <span className="shop-toggle-thumb" aria-hidden="true" />
                  {['month', 'year'].map(i => (
                    <button key={i} type="button" role="radio" aria-checked={interval === i} className="shop-toggle-btn"
                            onClick={() => setInterval_(i)}>
                      {t(i === 'month' ? 'shop_monthly' : 'shop_yearly')}
                      {i === 'year' && bestSaving > 0 && <span className="shop-toggle-save">{t('shop_saving', { pct: bestSaving })}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="shop-grid">
              {offers.tiers.map((tier, idx) => {
                const price = tier[shownInterval];
                const current = paying && sub.tier_id === tier.id;
                const pct = saving(tier);
                const desc = (language === 'en' ? tier.description_en : tier.description_fr) || '';
                return (
                  <article key={tier.id} className="shop-card shop-tier fx-rise" data-current={current || undefined}
                           style={{ '--tier-color': tier.color || 'var(--olive)', '--i': idx }}>
                    <span className="shop-shine" aria-hidden="true" />
                    <header className="shop-card-head">
                      <span className="shop-gem" aria-hidden="true">{tier.badge || '◆'}</span>
                      <h3 className="shop-tier-name">{name(tier)}</h3>
                      {current && <span className="shop-current">{t('shop_current')}</span>}
                    </header>
                    {price ? (
                      <p className="shop-price" key={shownInterval}>
                        <strong>{money(price)}</strong>
                        <span>/ {t(shownInterval === 'month' ? 'shop_per_month' : 'shop_per_year')}</span>
                        {shownInterval === 'year' && pct > 0 && <span className="shop-saving">{t('shop_saving', { pct })}</span>}
                      </p>
                    ) : <p className="cr-hint shop-price">{t('shop_not_this_period')}</p>}
                    <ul className="shop-perks">
                      {tier.monthly_credits > 0 && <li>🪙 {t('shop_monthly_credits', { count: n(tier.monthly_credits) })}</li>}
                      {tier.badge && <li>{tier.badge} {t('shop_perk_badge')}</li>}
                    </ul>
                    {desc && <p className="acc-text">{desc}</p>}
                    {canBuy && price && !current && (
                      paying
                        ? <p className="cr-hint">{t('shop_change_in_portal')}</p>
                        : (
                          <RetroButton variant="primary" disabled={busy !== null}
                            onClick={() => choose({ kind: 'subscription', tier, interval: shownInterval, price, saving: pct })}>
                            {t('shop_subscribe')}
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

        {/* Packs de crédits : la pile de pièces grandit avec le pack */}
        {offers.packs.length > 0 && (
          <section className="shop-section" aria-labelledby="shop-packs">
            <h2 id="shop-packs" className="shop-h2">{t('shop_packs')}</h2>
            <div className="shop-grid shop-grid--packs">
              {offers.packs.map((pack, idx) => (
                <article key={pack.id} className="shop-card shop-pack fx-rise" style={{ '--i': idx + 1 }}
                         data-best={pack.id === bestPack || undefined}>
                  {pack.id === bestPack && <span className="shop-ribbon">{t('shop_best_value')}</span>}
                  <span className="shop-coins" aria-hidden="true" data-size={Math.min(idx, 3)}>
                    {Array.from({ length: Math.min(idx, 3) + 1 }, (_, k) => (
                      <span key={k} className="shop-coin" style={{ '--k': k }}>🪙</span>
                    ))}
                  </span>
                  <span className="shop-pack-credits">{n(pack.credits)}</span>
                  <span className="shop-pack-unit">{t('shop_credits_word')}</span>
                  <span className="acc-text">{name(pack)}</span>
                  <p className="shop-price"><strong>{money(pack.price)}</strong></p>
                  {canBuy && (
                    <RetroButton variant="primary" disabled={busy !== null}
                      onClick={() => choose({ kind: 'credits', pack, price: pack.price })}>
                      {t('shop_buy')}
                    </RetroButton>
                  )}
                </article>
              ))}
            </div>
            <p className="cr-hint">{t('shop_packs_hint')}</p>
          </section>
        )}

        {/* Derniers achats */}
        {me.purchases.length > 0 && (
          <Card>
            <Card.Header><span className="cr-h">{t('purch_recent')}</span></Card.Header>
            <Card.Body>
              <PurchaseList purchases={me.purchases.slice(0, 3)} compact />
              <p className="shop-more"><a className="acc-link" href="#/purchases">{t('purch_see_all')}</a></p>
            </Card.Body>
          </Card>
        )}

        <p className="cr-hint shop-legal">
          <FreeNotice compact /> {t('shop_legal')} <a className="acc-link" href="#/terms">{t('shop_terms_link')}</a> · <a className="acc-link" href="#/privacy">{t('shop_privacy_link')}</a>
        </p>
      </div>
    </div>
  );
}
