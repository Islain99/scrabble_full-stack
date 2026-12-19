// src/components/admin/AdminSupport.jsx
// Dashboard › Support technique : demandes des joueurs et des invités.
//   #/admin/support        liste (non lues d'abord), filtres, recherche
//   #/admin/support/{id}   fil complet, réponse (cloche + push + courriel au joueur), statut
// Chaque demande arrive aussi par courriel à SUPPORT_EMAIL (ou ADMIN_EMAILS) si un
// transport est configuré sur le serveur (RESEND_API_KEY ou SMTP_HOST).

import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import {
  getSupportTicketAdmin, listSupportAdmin, replySupportAdmin, setSupportStatus,
} from '../../api/supportService';
import { RetroButton, Spinner } from '../ui';
import { StatusTag, Thread } from '../support/SupportParts';
import { errorOf, formatDate, formatNumber, formatRelative, goAdmin } from './adminUtils';
import '../../styles/support.css';

const FILTERS = ['all', 'unread', 'open', 'answered', 'closed'];
const PAGE_SIZE = 25;

/** Prévient le menu du dashboard (pastille) qu'un compteur a changé. */
export const SUPPORT_CHANGED_EVENT = 'verbatile:support-changed';
const changed = () => window.dispatchEvent(new Event(SUPPORT_CHANGED_EVENT));

function MailStatus({ page, t }) {
  if (page.mail_transport && page.support_emails.length) {
    return <p className="adm-hint">{t('adm_sup_mail_on', { to: page.support_emails.join(', '), via: page.mail_transport })}</p>;
  }
  return <p className="st-note" data-tone="warn">{t(page.mail_transport ? 'adm_sup_mail_no_inbox' : 'adm_sup_mail_off')}</p>;
}

function TicketDetail({ id }) {
  const { t, language } = useLanguage();
  const [ticket, setTicket] = useState(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getSupportTicketAdmin(id).then(d => { if (!cancelled) { setTicket(d); changed(); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [id, t]);

  const send = async (close) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await replySupportAdmin(id, reply, close);
      setTicket(res.ticket); setReply(''); changed();
      setNotice({ tone: res.email_sent ? 'ok' : 'warn', text: t(res.email_sent ? 'adm_sup_replied_mail' : 'adm_sup_replied_no_mail') });
    } catch (err) {
      setError(errorOf(err, t));
    } finally {
      setBusy(false);
    }
  };
  const status = async (s) => {
    setBusy(true); setError(null); setNotice(null);
    try { setTicket(await setSupportStatus(id, s)); changed(); } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  return (
    <div className="adm-stack">
      <button type="button" className="adm-back" onClick={() => goAdmin('support')}>← {t('adm_sup_back')}</button>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      {notice && <p className="st-note" data-tone={notice.tone} role="status">{notice.text}</p>}
      {!ticket ? <div className="adm-loading"><Spinner size={18} /></div> : (
        <>
          <section className="adm-panel">
            <header className="sup-view-head">
              <div>
                <h3 className="adm-h2">{ticket.subject}</h3>
                <span className="adm-hint">#{ticket.id} · {t(`sup_cat_${ticket.category}`)} · {formatDate(ticket.created_at, language)}</span>
              </div>
              <StatusTag status={ticket.status} t={t} />
            </header>
            <dl className="adm-kvs">
              <div className="adm-kv"><dt>{t('adm_sup_from')}</dt><dd>
                {ticket.user_id
                  ? <a className="adm-link" href={`#/admin/users/${ticket.user_id}`}>{ticket.user_name || ticket.name}</a>
                  : <>{ticket.name || '—'} <span className="adm-tag">{t('sup_guest')}</span></>}
              </dd></div>
              <div className="adm-kv"><dt>{t('adm_col_email')}</dt><dd><a className="adm-link" href={`mailto:${ticket.email}`}>{ticket.email}</a></dd></div>
              <div className="adm-kv"><dt>{t('adm_sup_lang')}</dt><dd>{ticket.lang.toUpperCase()}</dd></div>
              {ticket.user_agent && <div className="adm-kv"><dt>{t('adm_sup_device')}</dt><dd className="sup-ua">{ticket.user_agent}</dd></div>}
            </dl>
          </section>

          <section className="adm-panel">
            <Thread messages={ticket.thread} t={t} language={language} staffView />
          </section>

          <section className="adm-panel">
            <label className="adm-field">
              <span className="adm-field-label">{t('adm_sup_reply')}</span>
              <textarea className="adm-input adm-textarea" rows={5} maxLength={5000} value={reply}
                        onChange={e => setReply(e.target.value)} placeholder={t('adm_sup_reply_ph')} />
            </label>
            <p className="adm-hint">{ticket.user_id ? t('adm_sup_reply_hint_account') : t('adm_sup_reply_hint_guest')}</p>
            <div className="adm-actions" style={{ justifyContent: 'flex-end' }}>
              {ticket.status === 'closed'
                ? <RetroButton disabled={busy} onClick={() => status('open')}>{t('adm_sup_reopen')}</RetroButton>
                : <RetroButton disabled={busy} onClick={() => status('closed')}>{t('adm_sup_close')}</RetroButton>}
              <RetroButton disabled={busy || reply.trim().length < 10} onClick={() => send(true)}>{t('adm_sup_send_close')}</RetroButton>
              <RetroButton variant="primary" disabled={busy || reply.trim().length < 10} onClick={() => send(false)}>{t('adm_sup_send')}</RetroButton>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function TicketList() {
  const { t, language } = useLanguage();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const id = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    listSupportAdmin({ ...(filter === 'all' ? {} : { status: filter }), q: query, page, page_size: PAGE_SIZE })
      .then(d => { if (!cancelled) { setData(d); setError(null); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [filter, query, page, t]);

  const n = (v) => formatNumber(v, language);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="adm-stack">
      {data && (
        <div className="adm-kpis">
          <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_sup_kpi_unread')}</span>
            <span className="adm-kpi-value">{n(data.counts.unread)}</span></div>
          <div className="adm-kpi"><span className="adm-kpi-label">{t('sup_status_open')}</span>
            <span className="adm-kpi-value">{n(data.counts.open)}</span></div>
          <div className="adm-kpi"><span className="adm-kpi-label">{t('sup_status_answered')}</span>
            <span className="adm-kpi-value">{n(data.counts.answered)}</span></div>
          <div className="adm-kpi"><span className="adm-kpi-label">{t('sup_status_closed')}</span>
            <span className="adm-kpi-value">{n(data.counts.closed)}</span></div>
        </div>
      )}
      {data && <MailStatus page={data} t={t} />}

      <div className="adm-filters">
        <label className="adm-field adm-field--grow">
          <span className="adm-field-label">{t('adm_sup_search')}</span>
          <input type="search" className="adm-input" value={search} onChange={e => setSearch(e.target.value)}
                 placeholder={t('adm_sup_search_ph')} maxLength={64} />
        </label>
      </div>
      <div className="adm-toolbar" role="group" aria-label={t('adm_sup_filter')}>
        {FILTERS.map(f => (
          <button key={f} type="button" className="s-chip" data-active={filter === f}
                  onClick={() => { setFilter(f); setPage(1); }}>
            {f === 'all' ? t('adm_sup_filter_all') : f === 'unread' ? t('adm_sup_kpi_unread') : t(`sup_status_${f}`)}
          </button>
        ))}
        {data && <span className="adm-toolbar-note">{t('adm_sup_count', { count: n(data.total) })}</span>}
      </div>

      {error && <p className="st-note" data-tone="error">{error}</p>}
      {!data ? <div className="adm-loading"><Spinner size={18} /></div> : data.items.length === 0 ? (
        <p className="adm-empty">{t('adm_sup_none')}</p>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table adm-table--rows">
            <thead>
              <tr>
                <th>{t('sup_subject')}</th>
                <th>{t('adm_sup_from')}</th>
                <th>{t('sup_category')}</th>
                <th>{t('adm_sup_status')}</th>
                <th>{t('adm_sup_last')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map(x => (
                <tr key={x.id} onClick={() => goAdmin(`support/${x.id}`)} data-unread={x.unread || undefined}>
                  <td>
                    <a className="adm-link sup-row-subject" href={`#/admin/support/${x.id}`} onClick={e => e.stopPropagation()}>
                      {x.unread && <span className="sup-dot" aria-label={t('adm_sup_kpi_unread')} />}
                      {x.subject}
                    </a>
                    <span className="adm-hint"> #{x.id} · {t('adm_sup_messages', { count: x.messages })}</span>
                  </td>
                  <td>
                    {x.user_name || x.name || '—'}
                    {!x.user_id && <> <span className="adm-tag">{t('sup_guest')}</span></>}
                    <div className="adm-muted">{x.email}</div>
                  </td>
                  <td className="adm-muted">{t(`sup_cat_${x.category}`)}</td>
                  <td><StatusTag status={x.status} t={t} /></td>
                  <td className="adm-muted">{formatRelative(x.last_message_at, language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && pages > 1 && (
        <nav className="adm-pager" aria-label={t('adm_pages')}>
          <button type="button" className="s-chip" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← {t('adm_prev')}</button>
          <span className="adm-toolbar-note">{t('adm_page_of', { page, pages })}</span>
          <button type="button" className="s-chip" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>{t('adm_next')} →</button>
        </nav>
      )}
    </div>
  );
}

export default function AdminSupport({ ticketId }) {
  return Number.isFinite(ticketId) && ticketId > 0 ? <TicketDetail key={ticketId} id={ticketId} /> : <TicketList />;
}
