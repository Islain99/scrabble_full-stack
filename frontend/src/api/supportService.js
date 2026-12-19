// src/api/supportService.js
// Support technique : demandes des joueurs (connectés ou invités) et dashboard admin.

import { api } from './axiosInstance';

// ── Joueur ──
/** ticket : { category, subject, message, lang, email?, name? } → { id, status, email_sent, has_account } */
export const createTicket = async (ticket) => (await api.post('/support/tickets', ticket)).data;
export const listMyTickets = async () => (await api.get('/support/tickets')).data;
export const getMyTicket = async (id) => (await api.get(`/support/tickets/${id}`)).data;
export const replyMyTicket = async (id, body) => (await api.post(`/support/tickets/${id}/messages`, { body })).data;
export const closeMyTicket = async (id) => (await api.post(`/support/tickets/${id}/close`)).data;

// ── Administrateur ──
/** params : { status?: open|answered|closed|unread, q?, page?, page_size? } */
export const listSupportAdmin = async (params = {}) => (await api.get('/admin/support', { params })).data;
export const getSupportSummary = async () => (await api.get('/admin/support/summary')).data;
export const getSupportTicketAdmin = async (id) => (await api.get(`/admin/support/${id}`)).data;
/** → { ticket, email_sent } */
export const replySupportAdmin = async (id, body, close = false) =>
  (await api.post(`/admin/support/${id}/reply`, { body, close })).data;
export const setSupportStatus = async (id, status) => (await api.patch(`/admin/support/${id}`, { status })).data;

export const SUPPORT_CATEGORIES = ['account', 'payment', 'bug', 'game', 'suggestion', 'other'];
