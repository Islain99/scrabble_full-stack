// src/components/support/SupportParts.jsx
// Pièces partagées par la page Support (#/support) et le dashboard (#/admin/support).

import React from 'react';
import { formatDate } from '../admin/adminUtils';

export function StatusTag({ status, t }) {
  return <span className="sup-status" data-status={status}>{t(`sup_status_${status}`)}</span>;
}

/** Fil de messages (joueur et dashboard). staffView : montre le nom de l'administrateur. */
export function Thread({ messages, t, language, staffView = false }) {
  return (
    <ol className="sup-thread">
      {messages.map(m => (
        <li key={m.id} className="sup-msg" data-staff={m.from_staff || undefined}>
          <div className="sup-msg-meta">
            <strong>{m.from_staff
              ? (staffView && m.author_name ? `${m.author_name} · ${t('sup_team')}` : t('sup_team'))
              : (staffView ? (m.author_name || t('sup_guest')) : t('sup_you'))}</strong>
            <time dateTime={m.created_at}>{formatDate(m.created_at, language)}</time>
          </div>
          <p className="sup-msg-body">{m.body}</p>
        </li>
      ))}
    </ol>
  );
}
