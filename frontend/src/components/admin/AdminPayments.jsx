// src/components/admin/AdminPayments.jsx
// Dashboard › Paiements : vérifie la configuration Stripe (clé, webhook, secret,
// événements reçus, prix collés dans les niveaux et les packs) et dit, pour
// chaque problème, quoi corriger.

import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { getBillingHealth } from '../../api/billingService';
import { RetroButton, Spinner } from '../ui';
import { errorOf } from './adminUtils';

const ICON = { ok: '✓', warn: '!', error: '✕' };

export default function AdminPayments() {
  const { t, tp } = useLanguage();
  const [health, setHealth] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setHealth(await getBillingHealth()); } catch (err) { setError(errorOf(err, t)); }
    finally { setLoading(false); }
  }, [t]);

  useEffect(() => {
    const id = setTimeout(load, 0);
    return () => clearTimeout(id);
  }, [load]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(health.webhook_url); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { /* le texte reste sélectionnable */ }
  };

  const problems = health ? health.checks.filter(c => c.level !== 'ok').length : 0;

  return (
    <div className="adm-stack">
      <section className="adm-panel">
        <div className="adm-pay-head">
          <h2 className="adm-h2">{t('adm_pay_title')}</h2>
          {health?.mode && <span className="adm-pay-mode" data-mode={health.mode}>{t(health.mode === 'live' ? 'adm_pay_mode_live' : 'adm_pay_mode_test')}</span>}
          <RetroButton onClick={load} disabled={loading}>{loading ? <Spinner size={12} /> : `↻ ${t('adm_pay_recheck')}`}</RetroButton>
        </div>
        <p className="adm-muted adm-pay-intro">{t('adm_pay_intro')}</p>
        {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

        {health && (
          <>
            <p className="adm-pay-summary" data-ok={problems === 0 || undefined} role="status">
              {problems === 0 ? t('adm_pay_all_ok') : tp('adm_pay_problems', problems, { count: problems })}
            </p>
            <ul className="adm-pay-checks">
              {health.checks.map(c => (
                <li key={c.key} className="adm-pay-check" data-level={c.level}>
                  <span className="adm-pay-icon" aria-hidden="true">{ICON[c.level]}</span>
                  <span className="adm-pay-text">
                    <span className="adm-pay-title">
                      {c.title}
                      <span className="sr-only"> — {t(`adm_pay_level_${c.level}`)}</span>
                    </span>
                    {c.detail && <span className="adm-pay-detail">{c.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="adm-pay-url">
              <span className="adm-field-label">{t('adm_pay_webhook_url')}</span>
              <div className="adm-pay-url-row">
                <code>{health.webhook_url}</code>
                <RetroButton onClick={copy}>{copied ? `✓ ${t('adm_pay_copied')}` : t('adm_pay_copy')}</RetroButton>
              </div>
            </div>
          </>
        )}
        {!health && loading && <div className="adm-loading"><Spinner size={20} /></div>}
      </section>
    </div>
  );
}
