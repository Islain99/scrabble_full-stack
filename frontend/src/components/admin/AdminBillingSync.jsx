// src/components/admin/AdminBillingSync.jsx
// Fiche joueur : rattrape chez Stripe l'abonnement et les paiements non versés.

import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { adminSyncUser } from '../../api/billingService';
import { RetroButton, Spinner } from '../ui';
import { errorOf } from './adminUtils';

export default function AdminBillingSync({ userId, t, onDone }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await adminSyncUser(userId);
      setMsg({ tone: 'ok', text: t('adm_pay_user_sync_done', { count: r.recovered, credits: r.credits }) });
      onDone?.();
    } catch (err) {
      setMsg({ tone: 'error', text: errorOf(err, t) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="adm-panel">
      <h3 className="adm-h3">{t('adm_nav_payments')}</h3>
      <p className="adm-muted">{t('adm_pay_user_sync_hint')}</p>
      <RetroButton onClick={run} disabled={busy}>{busy ? <Spinner size={12} /> : `↻ ${t('adm_pay_user_sync')}`}</RetroButton>
      {msg && <p className="st-note" data-tone={msg.tone} role="status">{msg.text}</p>}
    </section>
  );
}

AdminBillingSync.propTypes = { userId: PropTypes.number.isRequired, t: PropTypes.func.isRequired, onDone: PropTypes.func };
