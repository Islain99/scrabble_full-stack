// src/components/admin/AdminAudit.jsx
// Onglet « Audit » du Journal : ce que font les joueurs et le système dans l'appli
// (inscriptions, connexions, paiements, suppressions de compte, signalements…),
// filtrable par catégorie, avec l'activité des dernières 24 h.
import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { getAuditSummary, listAudit } from '../../api/adminService';
import { RetroButton, Spinner } from '../ui';
import AuditLine from './AuditLine';
import { AUDIT_CATEGORIES, errorOf, formatNumber } from './adminUtils';

const PAGE = 50;

/** Liste paginée ; réutilisée par la fiche d'un joueur (userId). Changer de filtre = nouvelle `key`. */
export function AuditList({ category = null, userId = null, limit = PAGE, showActor = true, emptyKey = 'aud_empty' }) {
  const { t } = useLanguage();
  const [items, setItems] = useState(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listAudit({ limit, category, userId })
      .then(rows => { if (!cancelled) { setItems(rows); setMore(rows.length === limit); } })
      .catch(err => { if (!cancelled) { setItems([]); setError(errorOf(err, t)); } });
    return () => { cancelled = true; };
  }, [category, userId, limit, t]);

  const loadMore = useCallback(async () => {
    setBusy(true);
    try {
      const rows = await listAudit({ limit, category, userId, beforeId: items[items.length - 1].id });
      setItems(prev => [...prev, ...rows]);
      setMore(rows.length === limit);
    } catch (err) {
      setError(errorOf(err, t));
    } finally {
      setBusy(false);
    }
  }, [items, limit, category, userId, t]);

  if (items === null) return <div className="adm-loading"><Spinner size={18} /></div>;
  return (
    <>
      {error && <p className="st-note" data-tone="error">{error}</p>}
      {items.length === 0 && !error ? <p className="adm-empty">{t(emptyKey)}</p> : (
        <ul className="adm-log">{items.map(ev => <AuditLine key={ev.id} event={ev} showActor={showActor} />)}</ul>
      )}
      {more && <div className="adm-actions"><RetroButton disabled={busy} onClick={loadMore}>{t('adm_load_more')}</RetroButton></div>}
    </>
  );
}

export default function AdminAudit() {
  const { t, language } = useLanguage();
  const [category, setCategory] = useState(null);
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getAuditSummary().then(s => { if (!cancelled) setSummary(s); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const total = summary?.last_24h ? Object.values(summary.last_24h).reduce((a, b) => a + b, 0) : null;

  return (
    <>
      <p className="adm-hint">
        {t('aud_intro')}{summary && <> {t('aud_retention', { count: summary.retention_days })}</>}
      </p>
      <div className="adm-seg aud-filters" role="radiogroup" aria-label={t('aud_filter')}>
        {[null, ...AUDIT_CATEGORIES].map(c => {
          const count = summary?.last_24h ? (c ? summary.last_24h[c] : total) : null;
          return (
            <button key={c ?? 'all'} type="button" role="radio" aria-checked={category === c} className="adm-seg-btn"
                    onClick={() => setCategory(c)}>
              {t(c ? `aud_cat_${c}` : 'aud_cat_all')}
              {count ? <span className="aud-count" title={t('aud_last_24h')}>{formatNumber(count, language)}</span> : null}
            </button>
          );
        })}
      </div>
      <section className="adm-panel">
        <AuditList key={category ?? 'all'} category={category} />
      </section>
    </>
  );
}
