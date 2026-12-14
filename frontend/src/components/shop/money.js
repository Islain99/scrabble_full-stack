// src/components/shop/money.js
// Montants en dollars canadiens (ou autre devise) dans la langue du joueur.
import { useCallback } from 'react';
import { useLanguage } from '../../context/LanguageContext';

const LOCALES = { fr: 'fr-CA', en: 'en-CA' };

export function useMoney() {
  const { language } = useLanguage();
  const locale = LOCALES[language] ?? language;
  return useCallback(
    (price) => new Intl.NumberFormat(locale, { style: 'currency', currency: price.currency }).format(price.amount / 100),
    [locale],
  );
}
