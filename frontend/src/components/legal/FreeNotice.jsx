// src/components/legal/FreeNotice.jsx
//
// Mention « Verbatile est gratuit, mais pourra devenir payant » (FR/EN).
// Le préavis promis (FREE_NOTICE_DAYS) doit rester aligné avec la section
// « Gratuité » de src/i18n/terms.js. Minimum légal au Québec : 30 jours
// (Loi sur la protection du consommateur, art. 11.2) ; on promet le double.
//   <FreeNotice />          encadré complet (page Don)
//   <FreeNotice compact />  une phrase, pour une ligne de mentions légales
import React from 'react';
import PropTypes from 'prop-types';
import { useLanguage } from '../../context/LanguageContext';
import '../../styles/legal.css';

export const FREE_NOTICE_DAYS = 60;

export default function FreeNotice({ compact = false }) {
  const { t } = useLanguage();
  if (compact) return <span className="free-short">{t('free_short')}</span>;
  return (
    <aside className="free-notice" aria-labelledby="free-notice-title">
      <span className="free-notice-badge" aria-hidden="true">✓</span>
      <div className="free-notice-text">
        <strong id="free-notice-title" className="free-notice-title">{t('free_title')}</strong>
        <p className="free-notice-p">{t('free_text')}</p>
        <a className="acc-link free-notice-link" href="#/terms">{t('free_terms_link')}</a>
      </div>
    </aside>
  );
}

FreeNotice.propTypes = { compact: PropTypes.bool };
