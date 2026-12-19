// src/pages/PurchasesPage.jsx
// Mes achats (#/purchases) : mon abonnement, tous mes paiements avec leur reçu,
// et « Actualiser depuis Stripe », qui rattrape un paiement non encore versé.

import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useEconomy } from '../context/EconomyContext';
import { useShopOpen } from '../context/AppConfigContext';
import { getBillingMe, openPortal, syncPurchases } from '../api/billingService';
import { Card, PageHeader, RetroButton, Spinner } from '../components/ui';
import TierBadge from '../components/TierBadge';
import PurchaseList from '../components/shop/PurchaseList';
import { useMoney } from '../components/shop/money';

const LOCALES = { fr: 'fr-CA', en: 'en-CA' };
const NATIVE = Capacitor.isNativePlatform();

export default function PurchasesPage() {
  const { t, tp, language } = useLanguage();
  const { refreshUser } = useAuth();
  const { wallet, refreshWallet, tierOf } = useEconomy();
  const shopOpen = useShopOpen();
  const money = useMoney();
  const locale = LOCALES[language] ?? language;
  const fmtDate = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(iso));
  const n = (v) => new Intl.NumberFormat(locale).format(v ?? 0);

  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState(null);          // { tone, text }
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getBillingMe().then(m => { if (!cancelled) setMe(m); })
      .catch(() => { if (!cancelled) setError(t('shop_error_load')); });
    return () => { cancelled = true; };
  }, [t]);

  const sync = async () => {
    setSyncing(true); setSyncMsg(null);
    try {
      const r = await syncPurchases();
      setMe(await getBillingMe());
      refreshWallet(); refreshUser?.();
      setSyncMsg(r.recovered > 0
        ? { tone: 'ok', text: tp('purch_sync_found', r.recovered, { count: r.recovered }) }
        : { tone: 'ok', text: t('purch_sync_none') });
    } catch (err) {
      setSyncMsg({ tone: 'error', text: err?.response?.data?.detail || t('pay_error') });
    } finally {
      setSyncing(false);
    }
  };

  const manage = async () => {
    setOpening(true);
    try { window.location.assign(await openPortal()); } catch (err) {
      setSyncMsg({ tone: 'error', text: err?.response?.data?.detail || t('shop_error_pay') });
      setOpening(false);
    }
  };

  if (error) return <div className="s-page"><div className="s-container"><p className="st-note" data-tone="error">{error}</p></div></div>;
  if (!me) return <div className="s-page"><div className="s-container cr-loading"><Spinner size={20} /></div></div>;

  const sub = me.subscription;
  const subTier = sub.tier_id ? tierOf(sub.tier_id) : null;
  const paying = sub.source === 'stripe' && ['active', 'trialing', 'past_due'].includes(sub.status);
  const paid = me.purchases.filter(p => p.status === 'paid');
  const totals = Object.entries(paid.reduce((acc, p) => ({ ...acc, [p.currency]: (acc[p.currency] ?? 0) + p.amount }), {}));

  return (
    <div className="s-page">
      <div className="s-container purch">
        <PageHeader title={t('purch_title')} subtitle={t('purch_subtitle')} />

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
            {sub.source === 'admin' && <p className="acc-text">{sub.period_end ? t('shop_gift_until', { date: fmtDate(sub.period_end) }) : t('shop_gift')}</p>}
            <div className="shop-actions">
              {sub.can_manage && !NATIVE && (
                <RetroButton onClick={manage} disabled={opening}>{opening ? <Spinner size={12} /> : t('shop_manage')}</RetroButton>
              )}
              {!paying && !NATIVE && shopOpen && <a className="acc-link" href="#/shop">{t('purch_go_shop')}</a>}
            </div>
          </Card.Body>
        </Card>

        <Card>
          <Card.Header>
            <span className="cr-h">{t('shop_history')}</span>
            {totals.length > 0 && (
              <span className="cr-hint">{t('purch_total', { amount: totals.map(([currency, amount]) => money({ amount, currency })).join(' + ') })}</span>
            )}
          </Card.Header>
          <Card.Body>
            {me.purchases.length > 0
              ? <PurchaseList purchases={me.purchases} />
              : (
                <div className="purch-empty">
                  <p className="acc-text">{t('purch_empty')}</p>
                  {!NATIVE && shopOpen && <a className="acc-link" href="#/shop">{t('purch_go_shop')}</a>}
                </div>
              )}
          </Card.Body>
        </Card>

        {sub.can_manage && (
          <div className="purch-sync">
            <RetroButton onClick={sync} disabled={syncing}>
              {syncing ? <><Spinner size={12} /> {t('purch_syncing')}</> : `↻ ${t('purch_sync')}`}
            </RetroButton>
            <p className="cr-hint">{t('purch_sync_hint')}</p>
            {syncMsg && <p className="st-note" data-tone={syncMsg.tone} role="status">{syncMsg.text}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
