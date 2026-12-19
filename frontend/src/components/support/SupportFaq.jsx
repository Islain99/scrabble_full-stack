// src/components/support/SupportFaq.jsx
// Questions fréquentes, en haut de la page Support (#/support).
// Gratuité et passage éventuel au payant : même promesse que terms.js (préavis de 60 jours).
import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import '../../styles/legal.css';

const QUESTIONS = ['free', 'paid', 'keep'];

export default function SupportFaq() {
  const { t } = useLanguage();
  return (
    <section className="faq" aria-labelledby="faq-title">
      <h2 id="faq-title" className="faq-title">{t('faq_title')}</h2>
      {QUESTIONS.map(q => (
        <details key={q} className="faq-item">
          <summary className="faq-q">{t(`faq_${q}_q`)}</summary>
          <p className="faq-a">{t(`faq_${q}_a`)}</p>
        </details>
      ))}
      <p className="faq-more"><a className="acc-link" href="#/terms">{t('free_terms_link')}</a></p>
    </section>
  );
}
