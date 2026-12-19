// src/components/shop/PurchaseList.jsx
// Liste des achats du joueur (boutique : les 3 derniers ; « Mes achats » : tous),
// avec le reçu Stripe de chacun, ouvert dans un nouvel onglet.

import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useLanguage } from '../../context/LanguageContext';
import { purchaseReceipt } from '../../api/billingService';
import { Spinner } from '../ui';
import { useMoney } from './money';

const LOCALES = { fr: 'fr-CA', en: 'en-CA' };

export default function PurchaseList({ purchases, compact = false }) {
  const { t, language } = useLanguage();
  const money = useMoney();
  const locale = LOCALES[language] ?? language;
  const fmtDate = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: compact ? 'medium' : 'long' }).format(new Date(iso));
  const n = (v) => new Intl.NumberFormat(locale).format(v ?? 0);
  const [opening, setOpening] = useState(null);
  const [failed, setFailed] = useState(null);

  // L'onglet est ouvert tout de suite (clic du joueur), puis dirigé vers le reçu
  const openReceipt = async (p) => {
    setOpening(p.id); setFailed(null);
    const tab = window.open('', '_blank');
    try {
      const url = await purchaseReceipt(p.id);
      if (tab) { tab.opener = null; tab.location.href = url; } else window.location.assign(url);
    } catch {
      tab?.close();
      setFailed(p.id);
    } finally {
      setOpening(null);
    }
  };

  return (
    <ul className={`purch-list${compact ? ' purch-list--compact' : ''}`}>
      {purchases.map(p => (
        <li key={p.id} className="purch-row" data-status={p.status}>
          <span className="purch-icon" aria-hidden="true">{p.kind === 'subscription' ? '★' : p.kind === 'donation' ? '♥' : '🪙'}</span>
          <span className="purch-main">
            <span className="purch-desc">{p.description || t(`purch_kind_${p.kind}`)}</span>
            <span className="purch-meta">
              <time dateTime={p.created_at}>{fmtDate(p.created_at)}</time>
              {!compact && <> · {t(`purch_kind_${p.kind}`)}</>}
              {p.credits > 0 && <> · +{n(p.credits)} 🪙</>}
            </span>
            {failed === p.id && <span className="purch-error" role="alert">{t('purch_receipt_error')}</span>}
          </span>
          <span className="purch-side">
            <span className="purch-amount">{money({ amount: p.amount, currency: p.currency })}</span>
            <span className="purch-status" data-status={p.status}>
              {t(p.status === 'refunded' ? 'purch_status_refunded' : 'purch_status_paid')}
            </span>
            {!compact && (
              <button type="button" className="purch-receipt" onClick={() => openReceipt(p)} disabled={opening === p.id}
                      aria-label={t('purch_receipt_aria', { date: fmtDate(p.created_at) })}>
                {opening === p.id ? <Spinner size={10} /> : <>{t('purch_receipt')} ↗</>}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

PurchaseList.propTypes = {
  purchases: PropTypes.arrayOf(PropTypes.object).isRequired,
  compact: PropTypes.bool,
};
