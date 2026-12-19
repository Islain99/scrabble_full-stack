// src/components/admin/AdminJournal.jsx
// Journal du dashboard, en deux onglets :
//   #/admin/journal         « Administrateurs » : actions des administrateurs (dashboard, modération)
//   #/admin/journal/audit   « Audit » : actions des joueurs et du système (connexion, paiement…)
import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { listActions } from '../../api/adminService';
import { RetroButton, Spinner } from '../ui';
import ActionLine from './ActionLine';
import AdminAudit from './AdminAudit';
import { errorOf, goAdmin } from './adminUtils';

const PAGE = 50;

const tabFromHash = () => (/^#\/admin\/journal\/audit\b/.test(window.location.hash || '') ? 'audit' : 'admins');

function AdminActionsLog() {
  const { t } = useLanguage();
  const [items, setItems] = useState(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listActions({ limit: PAGE })
      .then(rows => { if (!cancelled) { setItems(rows); setMore(rows.length === PAGE); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [t]);

  const loadMore = async () => {
    setBusy(true);
    try {
      const rows = await listActions({ limit: PAGE, beforeId: items[items.length - 1].id });
      setItems(prev => [...prev, ...rows]);
      setMore(rows.length === PAGE);
    } catch (err) {
      setError(errorOf(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="adm-hint">{t('adm_journal_intro')}</p>
      {error && <p className="st-note" data-tone="error">{error}</p>}
      {items === null ? <div className="adm-loading"><Spinner size={18} /></div> : items.length === 0 ? (
        <p className="adm-empty">{t('adm_no_actions')}</p>
      ) : (
        <section className="adm-panel">
          <ul className="adm-log">{items.map(a => <ActionLine key={a.id} action={a} />)}</ul>
          {more && <div className="adm-actions"><RetroButton disabled={busy} onClick={loadMore}>{t('adm_load_more')}</RetroButton></div>}
        </section>
      )}
    </>
  );
}

export default function AdminJournal() {
  const { t } = useLanguage();
  const [tab, setTab] = useState(tabFromHash);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const choose = (next) => {
    setTab(next);
    goAdmin(next === 'audit' ? 'journal/audit' : 'journal');
  };

  return (
    <div className="adm-stack">
      <div className="adm-seg" role="tablist" aria-label={t('adm_nav_journal')}>
        {['admins', 'audit'].map(id => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} aria-checked={tab === id}
                  className="adm-seg-btn" onClick={() => choose(id)}>
            {t(id === 'audit' ? 'aud_tab' : 'aud_tab_admins')}
          </button>
        ))}
      </div>
      {tab === 'audit' ? <AdminAudit /> : <AdminActionsLog />}
    </div>
  );
}
