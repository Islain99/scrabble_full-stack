// src/pages/SupportPage.jsx
// Support technique (#/support, #/support?ticket=12).
//   - tout le monde peut écrire (un invité laisse son adresse et reçoit la réponse par courriel) ;
//   - un joueur connecté suit ses demandes ici : fil de messages avec l'équipe,
//     relance, « Marquer comme résolue ». Les réponses arrivent aussi dans la cloche.
// Chaque demande arrive dans le dashboard admin (#/admin/support) et par courriel.

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { Card, PageHeader, RetroButton, Spinner } from '../components/ui';
import {
  SUPPORT_CATEGORIES, closeMyTicket, createTicket, getMyTicket, listMyTickets, replyMyTicket,
} from '../api/supportService';
import { errorOf, formatDate, formatRelative } from '../components/admin/adminUtils';
import { StatusTag, Thread } from '../components/support/SupportParts';
import SupportFaq from '../components/support/SupportFaq';
import '../styles/support.css';

const EMPTY = { category: 'bug', subject: '', message: '', email: '', name: '' };

function ticketFromHash() {
  const query = (window.location.hash || '').split('?')[1] ?? '';
  const id = Number(new URLSearchParams(query).get('ticket'));
  return Number.isFinite(id) && id > 0 ? id : null;
}

function NewTicketForm({ isAuthenticated, onCreated }) {
  const { t, language } = useLanguage();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null); setDone(null);
    try {
      const res = await createTicket({
        category: form.category, subject: form.subject, message: form.message, lang: language,
        ...(isAuthenticated ? {} : { email: form.email, name: form.name || null }),
      });
      setForm(f => ({ ...EMPTY, category: f.category }));
      setDone(res);
      onCreated?.(res);
    } catch (err) {
      setError(errorOf(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sup-form" onSubmit={submit}>
      {done && (
        <p className="st-note" data-tone="ok" role="status">
          {t('sup_sent', { id: done.id })} {done.has_account ? t('sup_sent_account') : t('sup_sent_guest')}
        </p>
      )}
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}

      <label className="sup-field">
        <span className="sup-label">{t('sup_category')}</span>
        <select className="sup-input" value={form.category} onChange={set('category')}>
          {SUPPORT_CATEGORIES.map(c => <option key={c} value={c}>{t(`sup_cat_${c}`)}</option>)}
        </select>
      </label>
      <label className="sup-field">
        <span className="sup-label">{t('sup_subject')}</span>
        <input className="sup-input" value={form.subject} onChange={set('subject')} required minLength={3} maxLength={120}
               placeholder={t('sup_subject_ph')} />
      </label>
      <label className="sup-field">
        <span className="sup-label">{t('sup_message')}</span>
        <textarea className="sup-input sup-textarea" rows={6} value={form.message} onChange={set('message')}
                  required minLength={10} maxLength={5000} placeholder={t('sup_message_ph')} />
        <span className="sup-hint">{form.message.length} / 5000</span>
      </label>
      {!isAuthenticated && (
        <div className="sup-row">
          <label className="sup-field">
            <span className="sup-label">{t('sup_email')}</span>
            <input type="email" className="sup-input" value={form.email} onChange={set('email')} required maxLength={255}
                   autoComplete="email" />
          </label>
          <label className="sup-field">
            <span className="sup-label">{t('sup_name')}</span>
            <input className="sup-input" value={form.name} onChange={set('name')} maxLength={64} autoComplete="name" />
          </label>
        </div>
      )}
      <p className="sup-hint">{isAuthenticated ? t('sup_hint_account') : t('sup_hint_guest')}</p>
      <div className="sup-actions">
        <RetroButton type="submit" variant="primary" disabled={busy}>
          {busy ? <Spinner size={12} /> : t('sup_send')}
        </RetroButton>
      </div>
    </form>
  );
}

function TicketView({ id, onBack, onChanged }) {
  const { t, language } = useLanguage();
  const [ticket, setTicket] = useState(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getMyTicket(id).then(d => { if (!cancelled) { setTicket(d); onChanged?.(); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [id, t, onChanged]);

  const act = async (fn) => {
    setBusy(true); setError(null);
    try { setTicket(await fn()); onChanged?.(); return true; } catch (err) { setError(errorOf(err, t)); return false; } finally { setBusy(false); }
  };
  const send = async (e) => {
    e.preventDefault();
    if (await act(() => replyMyTicket(id, reply))) setReply('');
  };

  return (
    <div className="sup-view">
      <button type="button" className="adm-back" onClick={onBack}>← {t('sup_back')}</button>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      {!ticket ? <div className="sup-loading"><Spinner size={18} /></div> : (
        <>
          <header className="sup-view-head">
            <div>
              <h3 className="sup-view-title">{ticket.subject}</h3>
              <span className="sup-hint">#{ticket.id} · {t(`sup_cat_${ticket.category}`)} · {formatDate(ticket.created_at, language)}</span>
            </div>
            <StatusTag status={ticket.status} t={t} />
          </header>
          <Thread messages={ticket.messages} t={t} language={language} />
          {ticket.status === 'closed' && <p className="sup-hint">{t('sup_closed_hint')}</p>}
          <form className="sup-form" onSubmit={send}>
            <label className="sup-field">
              <span className="sup-label">{t('sup_reply')}</span>
              <textarea className="sup-input sup-textarea" rows={4} value={reply} onChange={e => setReply(e.target.value)}
                        required minLength={10} maxLength={5000} />
            </label>
            <div className="sup-actions">
              {ticket.status !== 'closed' && (
                <RetroButton disabled={busy} onClick={() => act(() => closeMyTicket(id))}>{t('sup_mark_solved')}</RetroButton>
              )}
              <RetroButton type="submit" variant="primary" disabled={busy || reply.trim().length < 10}>{t('sup_send_reply')}</RetroButton>
            </div>
          </form>
        </>
      )}
    </div>
  );
}

export default function SupportPage() {
  const { isAuthenticated } = useAuth();
  const { t, language } = useLanguage();
  const [openId, setOpenId] = useState(ticketFromHash);
  const [tickets, setTickets] = useState(null);
  const [listError, setListError] = useState(null);

  useEffect(() => {
    const onHash = () => setOpenId(ticketFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refresh = useCallback(() => {
    if (!isAuthenticated) return;
    listMyTickets().then(list => { setTickets(list); setListError(null); })
      .catch(err => setListError(errorOf(err, t)));
  }, [isAuthenticated, t]);
  useEffect(() => { refresh(); }, [refresh]);

  const open = (id) => { window.location.hash = id ? `#/support?ticket=${id}` : '#/support'; };

  return (
    <div className="s-page">
      <div className="s-container sup-page">
        <PageHeader title={t('sup_title')} subtitle={t('sup_subtitle')} />

        {isAuthenticated && openId ? (
          <Card>
            <Card.Header><span className="cr-h sup-card-h">{t('sup_my_tickets')}</span></Card.Header>
            <Card.Body><TicketView key={openId} id={openId} onBack={() => open(null)} onChanged={refresh} /></Card.Body>
          </Card>
        ) : (
          <>
            <Card>
              <Card.Header><span className="cr-h sup-card-h">{t('sup_new')}</span></Card.Header>
              <Card.Body><NewTicketForm isAuthenticated={isAuthenticated} onCreated={refresh} /></Card.Body>
            </Card>

            {isAuthenticated && (
              <Card>
                <Card.Header><span className="cr-h sup-card-h">{t('sup_my_tickets')}</span></Card.Header>
                <Card.Body>
                  {listError && <p className="st-note" data-tone="error">{listError}</p>}
                  {!tickets ? <div className="sup-loading"><Spinner size={16} /></div> : tickets.length === 0 ? (
                    <p className="sup-hint">{t('sup_none')}</p>
                  ) : (
                    <ul className="sup-list">
                      {tickets.map(x => (
                        <li key={x.id}>
                          <a className="sup-item" href={`#/support?ticket=${x.id}`} data-unread={x.unread || undefined}>
                            <span className="sup-item-main">
                              {x.unread && <span className="sup-dot" aria-label={t('sup_new_reply')} />}
                              <span className="sup-item-subject">{x.subject}</span>
                              <span className="sup-hint">#{x.id} · {t(`sup_cat_${x.category}`)} · {formatRelative(x.last_message_at, language)}</span>
                            </span>
                            <StatusTag status={x.status} t={t} />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card.Body>
              </Card>
            )}

            <SupportFaq />
          </>
        )}
      </div>
    </div>
  );
}
