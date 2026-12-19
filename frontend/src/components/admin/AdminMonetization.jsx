// src/components/admin/AdminMonetization.jsx
// Dashboard › Monétisation :
//   - interrupteur : boutique ouverte (abonnements, packs) ou page « Faire un don »
//   - réglages de la page Don : montants suggérés, message FR / EN, lien externe
//   - mode test de Stripe seulement : remettre tous les comptes au niveau gratuit
// Le serveur applique aussi la règle (offres vides, paiement refusé boutique fermée).

import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { getMonetization, resetAllTiers, saveMonetization } from '../../api/billingService';
import { useMoney } from '../shop/money';
import { RetroButton, Spinner } from '../ui';
import { errorOf, formatDate, formatNumber } from './adminUtils';

const FORM_KEYS = ['enabled', 'donation_amounts', 'donation_message_fr', 'donation_message_en', 'donation_url'];

// Montants : cents ↔ « 3, 5, 10 » (dollars) dans le champ texte
const toText = (cents) => cents.map(c => (c % 100 ? (c / 100).toFixed(2) : String(c / 100))).join(', ');
const fromText = (text) => text.split(/[;,\s]+/).filter(Boolean).map(x => Math.round(Number(x.replace(',', '.')) * 100));

function formOf(rules) {
  const form = Object.fromEntries(FORM_KEYS.map(k => [k, rules[k]]));
  return { ...form, amountsText: toText(rules.donation_amounts) };
}

export default function AdminMonetization() {
  const { t, language } = useLanguage();
  const { reload: reloadConfig } = useAppConfig();
  const money = useMoney();
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  // Remise au niveau gratuit (mode test)
  const [resetOpen, setResetOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [forget, setForget] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getMonetization().then(d => { if (!cancelled) { setData(d); setDraft(formOf(d.rules)); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [t]);

  if (error && !data) return <p className="st-note" data-tone="error">{error}</p>;
  if (!data || !draft) return <div className="adm-loading"><Spinner size={18} /></div>;

  const n = (v) => formatNumber(v, language);
  const dollars = (cents) => money({ amount: cents, currency: data.limits.currency });
  const amounts = fromText(draft.amountsText);
  const amountsOk = amounts.length > 0 && amounts.length <= 6
    && amounts.every(a => Number.isFinite(a) && a >= data.limits.min && a <= data.limits.max);
  const payload = {
    enabled: draft.enabled,
    donation_amounts: amountsOk ? [...new Set(amounts)].sort((a, b) => a - b) : data.rules.donation_amounts,
    donation_message_fr: draft.donation_message_fr,
    donation_message_en: draft.donation_message_en,
    donation_url: draft.donation_url.trim(),
  };
  const dirty = FORM_KEYS.some(k => JSON.stringify(payload[k]) !== JSON.stringify(data.rules[k])) || !amountsOk
    || draft.amountsText !== toText(data.rules.donation_amounts);
  const set = (key) => (value) => setDraft(d => ({ ...d, [key]: value }));
  const st = data.stats;
  const closing = data.rules.enabled && !draft.enabled;

  const save = async () => {
    if (!amountsOk) { setError(t('adm_mon_bad_amounts', { min: dollars(data.limits.min), max: dollars(data.limits.max) })); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      const d = await saveMonetization(payload, note.trim());
      setData(d); setDraft(formOf(d.rules)); setNote('');
      setNotice(t('adm_mon_saved'));
      reloadConfig(true);                  // le menu de l'admin change tout de suite
    } catch (err) {
      setError(errorOf(err, t));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const { result, state } = await resetAllTiers(confirmText.trim(), forget);
      setData(state); setResetOpen(false); setConfirmText('');
      const parts = [t('adm_mon_reset_done', { accounts: n(result.accounts), canceled: n(result.stripe_canceled), forgotten: n(result.customers_forgotten) })];
      if (result.stripe_failed) parts.push(t('adm_mon_reset_failed', { count: n(result.stripe_failed) }));
      setNotice(parts.join(' '));
    } catch (err) {
      setError(errorOf(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-stack">
      <div className="adm-panel adm-intro">
        <p className="acc-text">{t('adm_mon_intro')}</p>
        <p className="adm-hint">
          {data.custom ? t('adm_set_saved_by', { date: formatDate(data.updated_at, language), name: data.updated_by_name ?? '—' })
            : t('adm_mon_builtin')}
          {data.mode && <> · <span className="adm-pay-mode" data-mode={data.mode}>{t(data.mode === 'live' ? 'adm_pay_mode_live' : 'adm_pay_mode_test')}</span></>}
        </p>
      </div>

      {notice && <p className="st-note" data-tone="ok" role="status">{notice}</p>}
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

      {/* Interrupteur */}
      <section className="adm-panel">
        <h2 className="adm-h2">{t('adm_mon_state')}</h2>
        <div className="adm-actions">
          <div className="adm-seg" role="radiogroup" aria-label={t('adm_mon_state')}>
            {[true, false].map(on => (
              <button key={String(on)} type="button" role="radio" aria-checked={draft.enabled === on} className="adm-seg-btn"
                      data-mode={on ? 'free' : 'hidden'} onClick={() => set('enabled')(on)}>
                {t(on ? 'adm_mon_on' : 'adm_mon_off')}
              </button>
            ))}
          </div>
          <span className="adm-hint">{t(draft.enabled ? 'adm_mon_on_text' : 'adm_mon_off_text')}</span>
        </div>
        {!draft.enabled && st.paid_subscriptions > 0 && (
          <p className="st-note" data-tone={closing ? 'warn' : undefined}>{t('adm_mon_paid_warning', { count: n(st.paid_subscriptions) })}</p>
        )}
        {!draft.enabled && !data.mode && <p className="adm-hint">{t('adm_mon_no_stripe')}</p>}
      </section>

      {/* Chiffres */}
      <div className="adm-kpis">
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_mon_stat_paid')}</span>
          <span className="adm-kpi-value">{n(st.paid_subscriptions)}</span></div>
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_mon_stat_admin')}</span>
          <span className="adm-kpi-value">{n(st.admin_tiers)}</span>
          <span className="adm-kpi-hint">{t('adm_mon_stat_tier')} : {n(st.with_tier)}</span></div>
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_mon_stat_customers')}</span>
          <span className="adm-kpi-value">{n(st.stripe_customers)}</span></div>
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_mon_stat_donations')}</span>
          <span className="adm-kpi-value">
            {st.donations.length ? st.donations.map(d => money({ amount: d.amount, currency: d.currency })).join(' + ') : '—'}
          </span>
          <span className="adm-kpi-hint">
            {st.donations.length ? t('adm_mon_donations_count', { count: n(st.donations.reduce((s, d) => s + d.count, 0)) }) : t('adm_mon_donations_none')}
          </span></div>
      </div>

      {/* Page Don */}
      <section className="adm-panel adm-mon-form">
        <h2 className="adm-h2">{t('adm_mon_donation')}</h2>
        <label className="adm-field"><span className="adm-field-label">{t('adm_mon_amounts')}</span>
          <input className="adm-input" value={draft.amountsText} maxLength={60} aria-invalid={!amountsOk || undefined}
                 onChange={e => set('amountsText')(e.target.value)} placeholder="3, 5, 10, 20" /></label>
        <p className="adm-hint">{t('adm_mon_amounts_hint', { min: dollars(data.limits.min), max: dollars(data.limits.max) })}</p>
        <div className="adm-pp-row adm-pp-row--even">
          <label className="adm-field"><span className="adm-field-label">{t('adm_mon_message_fr')}</span>
            <textarea className="adm-input adm-textarea" rows={3} maxLength={600} value={draft.donation_message_fr}
                      onChange={e => set('donation_message_fr')(e.target.value)} /></label>
          <label className="adm-field"><span className="adm-field-label">{t('adm_mon_message_en')}</span>
            <textarea className="adm-input adm-textarea" rows={3} maxLength={600} value={draft.donation_message_en}
                      onChange={e => set('donation_message_en')(e.target.value)} /></label>
        </div>
        <p className="adm-hint">{t('adm_mon_message_hint')}</p>
        <label className="adm-field"><span className="adm-field-label">{t('adm_mon_url')}</span>
          <input className="adm-input" type="url" value={draft.donation_url} maxLength={300} placeholder="https://"
                 onChange={e => set('donation_url')(e.target.value)} /></label>
        <p className="adm-hint">{t('adm_mon_url_hint')}</p>
      </section>

      {/* Mode test : tout le monde au niveau gratuit */}
      {data.rules.enabled && data.mode && (
        <div className="adm-panel adm-reset adm-mon-form">
          <h2 className="adm-h2">{t('adm_mon_reset_title')}</h2>
          {data.mode !== 'test' ? (
            <p className="adm-hint">{t('adm_mon_reset_live')}</p>
          ) : (
            <>
              <p className="acc-text">{t('adm_mon_reset_text')}</p>
              {resetOpen ? (
                <>
                  <label className="adm-check">
                    <input type="checkbox" checked={forget} onChange={e => setForget(e.target.checked)} />
                    {t('adm_mon_reset_forget')}
                  </label>
                  <label className="adm-field"><span className="adm-field-label">{t('adm_mon_reset_confirm')}</span>
                    <input className="adm-input adm-input--sm" value={confirmText} maxLength={20} autoComplete="off"
                           onChange={e => setConfirmText(e.target.value)} placeholder="GRATUIT" /></label>
                  <div className="adm-actions">
                    <RetroButton variant="danger" disabled={busy || confirmText.trim().toUpperCase() !== 'GRATUIT'} onClick={reset}>
                      {busy ? <Spinner size={12} /> : t('adm_mon_reset_button')}
                    </RetroButton>
                    <RetroButton disabled={busy} onClick={() => { setResetOpen(false); setConfirmText(''); }}>{t('adm_cancel')}</RetroButton>
                  </div>
                </>
              ) : (
                <div className="adm-actions">
                  <RetroButton variant="danger" disabled={busy} onClick={() => setResetOpen(true)}>{t('adm_mon_reset_button')}</RetroButton>
                  <span className="adm-hint">{t('adm_mon_stat_tier')} : {n(st.with_tier)}</span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {dirty && (
        <div className="adm-savebar" role="region" aria-label={t('adm_mon_unsaved')}>
          <span className="adm-savebar-text">{t('adm_mon_unsaved')}</span>
          <input className="adm-input adm-input--sm" value={note} maxLength={200} onChange={e => setNote(e.target.value)}
                 placeholder={t('adm_reason_ph_short')} aria-label={t('adm_reason')} />
          <RetroButton disabled={busy} onClick={() => { setDraft(formOf(data.rules)); setError(null); }}>{t('adm_cancel')}</RetroButton>
          <RetroButton variant="primary" disabled={busy} onClick={save}>{t('adm_save')}</RetroButton>
        </div>
      )}
    </div>
  );
}
