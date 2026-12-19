// src/components/AnnouncementBar.jsx
//
// Bandeau des annonces de l'administrateur (lot A4), sous la barre de navigation.
// Carte flottante aux couleurs du type d'annonce : pastille d'icône, étiquette du
// type, titre, aperçu du texte qu'on déplie sur place, bouton « Voir » et, s'il y a
// plusieurs annonces, flèches et points pour passer de l'une à l'autre.
// Fermée, une annonce ne revient plus sur cet appareil. Relu toutes les 5 minutes
// et à la connexion. Styles : styles/announcements.css.
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getAnnouncements } from '../api/announcementsService';
import '../styles/announcements.css';

const DISMISSED_KEY = 'scrabble-ann-dismissed';
const REFRESH_MS = 5 * 60 * 1000;
const LEAVE_MS = 220;                       // durée de l'animation de fermeture
const ICONS = { info: 'ℹ️', event: '🎉', update: '✨', maintenance: '🛠️', promo: '🎁' };
const KINDS = Object.keys(ICONS);

function readDismissed() {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY)) ?? []); } catch { return new Set(); }
}

function motionOff() {
  return document.documentElement.dataset.motion === 'none'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function AnnouncementBar() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const [items, setItems] = useState([]);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [clamped, setClamped] = useState(false);
  const bodyId = useId();
  const textRef = useRef(null);

  const load = useCallback(() => {
    getAnnouncements().then(list => setItems(Array.isArray(list) ? list : [])).catch(() => {});
  }, []);

  const userId = user?.id ?? null;
  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load, userId]);

  const visible = items.filter(a => !dismissed.has(a.id));
  const at = Math.min(index, Math.max(visible.length - 1, 0));
  const current = visible[at];
  const body = current ? ((language === 'en' ? current.body_en : current.body_fr) || '').trim() : '';

  // « Lire la suite » seulement si l'aperçu est coupé (texte trop long ou sur plusieurs lignes)
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || open) return undefined;
    const check = () => { if (el.isConnected) setClamped(body.includes('\n') || el.scrollWidth > el.clientWidth + 1); };
    check();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [body, open, clamped, current?.id]);

  if (!current) return null;
  const kind = KINDS.includes(current.kind) ? current.kind : 'info';
  const title = (language === 'en' ? current.title_en : current.title_fr) || current.title_fr;
  const many = visible.length > 1;

  const go = (step) => { setIndex((at + step + visible.length) % visible.length); setOpen(false); };

  const dismiss = () => {
    const next = new Set(dismissed).add(current.id);
    // On ne garde que les annonces encore en cours (la liste ne grossit pas indéfiniment)
    const keep = [...next].filter(id => items.some(a => a.id === id));
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify(keep)); } catch { /* stockage indisponible */ }
    const apply = () => { setDismissed(next); setOpen(false); setLeaving(false); };
    if (motionOff()) { apply(); return; }
    setLeaving(true);
    setTimeout(apply, LEAVE_MS);
  };

  const external = current.link && !current.link.startsWith('#/');

  return (
    <aside className="ann" data-kind={kind} data-leaving={leaving || undefined} aria-label={t('ann_region')}>
      {/* key : chaque annonce rejoue l'entrée */}
      <div key={current.id} className="ann-card" data-open={open || undefined}>
        <span className="ann-badge" aria-hidden="true">{ICONS[kind]}</span>

        <div className="ann-text">
          <div className="ann-head">
            <span className="ann-kind">{t(`adm_ann_kind_${kind}`)}</span>
            <strong className="ann-title">{title}</strong>
          </div>
          {body && (clamped || open ? (
            <button type="button" className="ann-body" onClick={() => setOpen(o => !o)}
                    aria-expanded={open} aria-controls={bodyId}>
              <span ref={textRef} id={bodyId} className="ann-body-text">{body}</span>
              <span className="ann-more">{open ? t('ann_less') : t('ann_read')}</span>
            </button>
          ) : (
            <p className="ann-body"><span ref={textRef} className="ann-body-text">{body}</span></p>
          ))}
        </div>

        <div className="ann-actions">
          {current.link && (
            <a className="ann-link" href={current.link} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
              {t('ann_open')}<span aria-hidden="true">{external ? ' ↗' : ' →'}</span>
            </a>
          )}
          {many && (
            <div className="ann-pager">
              <button type="button" className="ann-icon-btn" onClick={() => go(-1)} aria-label={t('ann_prev')}>‹</button>
              <span className="ann-dots" aria-live="polite">
                <span className="sr-only">{at + 1}/{visible.length}</span>
                {visible.map((a, i) => <span key={a.id} className="ann-dot" data-on={i === at || undefined} aria-hidden="true" />)}
              </span>
              <button type="button" className="ann-icon-btn" onClick={() => go(1)} aria-label={t('ann_next')}>›</button>
            </div>
          )}
          <button type="button" className="ann-icon-btn ann-close" onClick={dismiss} aria-label={t('ann_dismiss')}>✕</button>
        </div>
      </div>
    </aside>
  );
}
