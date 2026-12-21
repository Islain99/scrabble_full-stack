// src/components/DefinitionLink.jsx
//
// Lien « Définition » (phase 7) : ouvre la page Dictionnaires sur un mot, dans
// la langue de la partie, dans un nouvel onglet pour ne pas quitter la partie.
// Gratuit : rien à voir avec le prix du vérificateur de mot.
import React from 'react';
import { useLanguage } from '../context/LanguageContext';

const LANGS = ['fr', 'en'];

/** Adresse partageable de la page Dictionnaires : #/dictionnaires?lang=fr&mot=chat */
function dictionaryHref(word, language) {
  const lang = LANGS.includes(language) ? language : 'fr';
  const qs = new URLSearchParams({ lang, mot: String(word).toLowerCase() });
  return `${window.location.pathname}${window.location.search}#/dictionnaires?${qs}`;
}

export default function DefinitionLink({ word, language, showWord = false, className = '' }) {
  const { t } = useLanguage();
  if (!word) return null;
  return (
    <a className={`def-link ${className}`.trim()} href={dictionaryHref(word, language)} target="_blank"
       rel="noopener noreferrer" aria-label={t('dict_definition_aria', { word })} title={t('dict_definition_aria', { word })}>
      {t('dict_definition_link')}{showWord && ` · ${word}`}<span aria-hidden="true"> ↗</span>
    </a>
  );
}
