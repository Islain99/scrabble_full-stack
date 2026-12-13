// src/components/admin/AdminPacks.jsx
// Dashboard › Crédits › Packs vendus : packs de crédits (nom FR/EN, crédits,
// prix Stripe), ventes des 30 derniers jours. Le montant d'un pack se règle
// dans Stripe ; ici, on relie le prix (price_…) au nombre de crédits versés.

import React, { useEffect, useState } from 'react';
import { createPack, deletePack, getAdminPacks, updatePack } from '../../api/adminService';
import { RetroButton, Spinner } from '../ui';
import { errorOf, formatNumber } from './adminUtils';

const EMPTY = { slug: '', name_fr: '', name_en: '', credits: 500, stripe_price_id: '', sort_order: 10, active: true };
const PRICE_PATTERN = 'price_[A-Za-z0-9]{6,58}';

function money(cents, currency, language) {
  try {
    return new Intl.NumberFormat(language === 'en' ? 'en-CA' : 'fr-CA', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function PackForm({ initial, isNew, onSave, onCancel, busy, t }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm(f => ({
    ...f, [k]: k === 'active' ? e.target.checked : (k === 'credits' || k === 'sort_order') ? Number(e.target.value) : e.target.value,
  }));
  const submit = (e) => {
    e.preventDefault();
    onSave(isNew ? form : Object.fromEntries(Object.entries(form).filter(([k, v]) => initial[k] !== v)));
  };
  return (
    <form className="adm-stack" onSubmit={submit}>
      <div className="adm-tier-grid">
        <label className="adm-field"><span className="adm-field-label">{t('adm_tier_name_fr')}</span>
          <input className="adm-input" value={form.name_fr} maxLength={40} required onChange={set('name_fr')} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_tier_name_en')}</span>
          <input className="adm-input" value={form.name_en} maxLength={40} required onChange={set('name_en')} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_tier_slug')}</span>
          <input className="adm-input" value={form.slug} pattern="[a-z0-9][a-z0-9\-]{1,31}" required
                 title={t('adm_tier_slug_hint')} onChange={set('slug')} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_pack_credits')}</span>
          <input type="number" className="adm-input adm-input--sm" value={form.credits} min={1} max={1000000} required onChange={set('credits')} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_pack_price')}</span>
          <input className="adm-input" value={form.stripe_price_id} pattern={PRICE_PATTERN} required placeholder="price_…"
                 title={t('adm_tier_price_hint')} onChange={set('stripe_price_id')} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_tier_order')}</span>
          <input type="number" className="adm-input adm-input--sm" value={form.sort_order} min={-1000} max={1000} onChange={set('sort_order')} /></label>
      </div>
      <label className="adm-check"><input type="checkbox" checked={form.active} onChange={set('active')} />{t('adm_pack_active')}</label>
      <div className="adm-actions" style={{ justifyContent: 'flex-end' }}>
        <RetroButton disabled={busy} onClick={onCancel}>{t('adm_cancel')}</RetroButton>
        <RetroButton type="submit" variant="primary" disabled={busy}>{isNew ? t('adm_pack_create') : t('adm_save')}</RetroButton>
      </div>
    </form>
  );
}

export default function AdminPacks({ t, language }) {
  const [page, setPage] = useState(null);
  const [editing, setEditing] = useState(null);        // id | 'new'
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getAdminPacks().then(p => { if (!cancelled) setPage(p); }).catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [t]);

  const run = async (fn) => {
    setBusy(true); setError(null);
    try { setPage(await fn()); setEditing(null); setConfirm(null); } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  if (error && !page) return <p className="st-note" data-tone="error">{error}</p>;
  if (!page) return <div className="adm-loading"><Spinner size={16} /></div>;

  const sales = Object.entries(page.sales_30d).map(([cur, cents]) => money(cents, cur, language)).join(' · ') || money(0, 'CAD', language);

  return (
    <section className="adm-panel adm-stack" aria-labelledby="adm-packs">
      <div className="adm-set-head">
        <h3 id="adm-packs" className="adm-h3">{t('adm_pack_title')}</h3>
        <span className="adm-hint">{t('adm_pack_sales', { amount: sales, count: formatNumber(page.purchases_30d, language) })}</span>
      </div>
      {!page.stripe_enabled && <p className="st-note" data-tone="warn">{t('adm_pack_stripe_off')}</p>}
      <p className="adm-hint">{t('adm_pack_intro')}</p>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

      {page.packs.length === 0 ? <p className="adm-empty">{t('adm_pack_none')}</p> : (
        <ul className="adm-log">
          {page.packs.map(p => (
            <li key={p.id} className="adm-pack-row" data-active={p.active}>
              {editing === p.id ? (
                <PackForm initial={{ ...EMPTY, ...p }} busy={busy} t={t} onCancel={() => setEditing(null)}
                          onSave={patch => run(() => updatePack(p.id, patch))} />
              ) : (
                <>
                  <div className="adm-pack-main">
                    <strong>{language === 'en' ? p.name_en : p.name_fr}</strong>
                    <span className="adm-hint">
                      {t('adm_pack_line', { credits: formatNumber(p.credits, language), sold: formatNumber(p.sold, language) })}
                      {' · '}<code>{p.stripe_price_id}</code>{!p.active && ` · ${t('adm_pack_inactive')}`}
                    </span>
                  </div>
                  {confirm === p.id ? (
                    <div className="adm-actions">
                      <span className="adm-hint">{t('adm_pack_delete_confirm')}</span>
                      <RetroButton variant="danger" disabled={busy} onClick={() => run(() => deletePack(p.id))}>{t('adm_tier_delete')}</RetroButton>
                      <RetroButton disabled={busy} onClick={() => setConfirm(null)}>{t('adm_cancel')}</RetroButton>
                    </div>
                  ) : (
                    <div className="adm-actions">
                      <RetroButton disabled={busy} onClick={() => setEditing(p.id)}>{t('adm_tier_edit')}</RetroButton>
                      <RetroButton variant="danger" disabled={busy} onClick={() => setConfirm(p.id)}>{t('adm_tier_delete')}</RetroButton>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing === 'new' ? (
        <PackForm initial={EMPTY} isNew busy={busy} t={t} onCancel={() => setEditing(null)} onSave={pack => run(() => createPack(pack))} />
      ) : (
        <div className="adm-actions"><RetroButton onClick={() => setEditing('new')}>+ {t('adm_pack_new')}</RetroButton></div>
      )}
    </section>
  );
}
