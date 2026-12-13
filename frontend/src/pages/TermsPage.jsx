// src/pages/TermsPage.jsx
// Conditions d'utilisation et de vente. Page publique : #/terms.
// Texte : src/i18n/terms.js (FR / EN), même mise en page que la politique de confidentialité.
import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { LEGAL_CONTACT, LEGAL_NAME, terms } from '../i18n/terms';

export default function TermsPage() {
  const { language } = useLanguage();
  const p = terms[language] ?? terms.fr;

  return (
    <div className="s-page">
      <article className="pv-page">
        <header className="pv-head">
          <h1 className="pv-title">{p.title}</h1>
          <p className="pv-updated">{p.updated}</p>
          <p className="pv-intro">{p.intro}</p>
        </header>

        {p.sections.map(section => (
          <section key={section.title} className="pv-section">
            <h2 className="pv-h2">{section.title}</h2>
            {section.paragraphs?.map((text, j) => <p key={j} className="pv-p">{text}</p>)}
            {section.items?.length > 0 && (
              <ul className="pv-list">{section.items.map((text, j) => <li key={j}>{text}</li>)}</ul>
            )}
            {section === p.sections[p.sections.length - 1] && (
              <p className="pv-p"><a className="acc-link" href="#/privacy">{language === 'en' ? 'Privacy policy' : 'Politique de confidentialité'}</a></p>
            )}
          </section>
        ))}

        <section className="pv-section">
          <h2 className="pv-h2">{p.sellerLabel}</h2>
          <p className="pv-p">
            {LEGAL_NAME && <>{LEGAL_NAME}<br /></>}
            {LEGAL_CONTACT ? <a className="acc-link" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a> : p.sellerFallback}
          </p>
        </section>
      </article>
    </div>
  );
}
