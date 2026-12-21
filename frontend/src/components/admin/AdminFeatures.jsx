// src/components/admin/AdminFeatures.jsx
// Dashboard › Paramètres › Pages du site (phase 5) : page Dictionnaires ouverte
// à tous (défaut) ou réservée aux joueurs connectés. Enregistré à part de la
// politique des paramètres (clé « features » côté serveur).

import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { getFeatures, resetFeatures, saveFeatures } from '../../api/adminService';
import { RetroButton, Spinner } from '../ui';
import { errorOf, formatDate } from './adminUtils';

const ACCESS = ['public', 'logged_in'];

export default function AdminFeatures() {
  const { t, language } = useLanguage();
  const { reload } = useAppConfig();
  const [data, setData] = useState(null);
  const [access, setAccess] = useState('public');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getFeatures()
      .then(d => { if (!cancelled) { setData(d); setAccess(d.rules.dictionary_access); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [t]);

  const run = async (fn) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const d = await fn();
      setData(d); setAccess(d.rules.dictionary_access); setNotice(t('adm_feat_saved'));
      reload(true);
    } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  return (
    <section className="adm-panel" aria-labelledby="adm-feat-title">
      <div className="adm-set-head">
        <h3 id="adm-feat-title" className="adm-h3">{t('adm_feat_title')}</h3>
        {data && (
          <span className="adm-hint">
            {data.custom
              ? t('adm_set_saved_by', { date: formatDate(data.updated_at, language), name: data.updated_by_name ?? '—' })
              : t('adm_set_builtin')}
          </span>
        )}
      </div>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      {notice && <p className="st-note" data-tone="ok" role="status">{notice}</p>}
      {!data && !error && <div className="adm-loading"><Spinner size={18} /></div>}
      {data && (
        <>
          <div className="adm-table-wrap adm-table-wrap--flat">
            <table className="adm-table adm-set-table">
              <tbody>
                <tr>
                  <th scope="row" className="adm-set-name">{t('adm_feat_dictionary')}</th>
                  <td>
                    <div className="adm-seg" role="radiogroup" aria-label={t('adm_feat_dictionary')}>
                      {ACCESS.map(a => (
                        <button key={a} type="button" role="radio" aria-checked={access === a} className="adm-seg-btn"
                                onClick={() => setAccess(a)}>
                          {t(`adm_feat_access_${a}`)}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="adm-hint">{t('adm_feat_hint')}</p>
          <div className="adm-actions">
            <RetroButton variant="primary" disabled={busy || access === data.rules.dictionary_access}
                         onClick={() => run(() => saveFeatures({ dictionary_access: access }, ''))}>
              {t('adm_save')}
            </RetroButton>
            <RetroButton disabled={busy || !data.custom} onClick={() => run(resetFeatures)}>{t('adm_set_reset')}</RetroButton>
          </div>
        </>
      )}
    </section>
  );
}
