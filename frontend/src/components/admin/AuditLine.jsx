// src/components/admin/AuditLine.jsx
// Une ligne du journal d'audit : « Alice s'est connectée — 203.0.113.7 ».
import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { formatDate } from './adminUtils';

const money = (amount, currency, language) => {
  if (typeof amount !== 'number') return null;
  try {
    return new Intl.NumberFormat(language === 'en' ? 'en-CA' : 'fr-CA', { style: 'currency', currency: currency || 'CAD' })
      .format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency || ''}`.trim();
  }
};

function detailText(ev, t, tp, language) {
  const d = ev.details || {};
  const parts = [];
  if (d.to) parts.push(t('adm_detail_rename', { from: d.from, to: d.to }));
  if (Array.isArray(d.fields)) {
    const others = d.fields.filter(f => f !== 'display_name');
    if (others.length) parts.push(others.map(f => t(`aud_field_${f}`) === `aud_field_${f}` ? f : t(`aud_field_${f}`)).join(', '));
  }
  if (Array.isArray(d.changed)) parts.push(d.changed.join(', '));
  if (d.provider) parts.push(d.provider);
  if (d.description) parts.push(`« ${d.description} »`);
  const price = money(d.amount, d.currency, language);
  if (price) parts.push(price);
  if (d.credits) parts.push(tp('aud_credits', d.credits));
  if (d.item) parts.push(d.price != null ? `${d.item} (${d.price})` : d.item);
  if (d.status) parts.push(d.previous ? `${d.previous} → ${d.status}` : d.status);
  if (d.tier) parts.push(d.tier);
  if (d.cancel_at_period_end) parts.push(t('aud_cancel_at_end'));
  if (d.room) parts.push(t('aud_room', { room: d.room }));
  if (d.visibility) parts.push(t(`aud_visibility_${d.visibility}`));
  if (d.category && ev.action === 'support.ticket') parts.push(t(`sup_cat_${d.category}`));
  if (d.message) parts.push(t('aud_message', { id: d.message }));
  if (d.route) parts.push(d.route);
  if (d.source) parts.push(d.source);
  if (d.subscription_cancelled) parts.push(t('aud_sub_cancelled'));
  if (d.reason) parts.push(`« ${d.reason} »`);
  return parts.join(' · ');
}

function Who({ ev, t }) {
  if (ev.actor_id) {
    return <a className="adm-link" href={`#/admin/users/${ev.actor_id}`}><strong>{ev.actor_name || `#${ev.actor_id}`}</strong></a>;
  }
  if (ev.action === 'account.delete') return <strong>{t('aud_deleted_account', { id: ev.target_id })}</strong>;
  if (ev.action === 'support.ticket') return <strong>{t('sup_guest')}</strong>;
  return null;                                  // événement du système : la phrase se suffit
}

// Le libellé se termine par « de » / « contre » : la cible suit sans séparateur
const INLINE_TARGET = new Set(['chat.report', 'game.resign', 'game.claim_win']);

export default function AuditLine({ event, showActor = true }) {
  const { t, tp, language } = useLanguage();
  const key = `aud_act_${event.action.replaceAll('.', '_')}`;
  const label = t(key) === key ? event.action : t(key);
  const extra = detailText(event, t, tp, language);
  const actor = Who({ ev: event, t });
  const showTarget = event.target_type === 'user' && event.target_id && event.target_id !== event.actor_id
    && event.action !== 'account.delete';
  return (
    <li className="adm-log-row">
      <time className="adm-muted" dateTime={event.created_at}>{formatDate(event.created_at, language)}</time>
      <span>
        <span className="aud-cat" data-cat={event.category}>{t(`aud_cat_${event.category}`)}</span>{' '}
        {showActor && actor && <>{actor}{' '}</>}{showActor && !actor ? label.charAt(0).toUpperCase() + label.slice(1) : label}
        {showTarget && (
          <>{INLINE_TARGET.has(event.action) ? ' ' : ' · '}<a className="adm-link" href={`#/admin/users/${event.target_id}`}>{event.target_name || `#${event.target_id}`}</a></>
        )}
        {extra && <span className="adm-muted"> — {extra}</span>}
        {event.ip && <span className="adm-muted aud-ip" title={event.user_agent || undefined}> · IP {event.ip}</span>}
      </span>
    </li>
  );
}
