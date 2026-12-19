// src/api/billingService.js
// Paiements Stripe : offres, mon abonnement, ouverture du paiement et du portail.

import { api } from './axiosInstance';

/** { enabled, terms_version, tiers: [...], packs: [...] } (public) */
export const getOffers = async () => (await api.get('/billing/offers')).data;

/** { subscription, terms_accepted_version, purchases } */
export const getBillingMe = async () => (await api.get('/billing/me')).data;

/** Ouvre Stripe Checkout ; retourne l'adresse où envoyer le joueur. */
export const startCheckout = async (body) => (await api.post('/billing/checkout', body)).data.url;

/** Portail client Stripe (carte, résiliation, factures). */
export const openPortal = async () => (await api.post('/billing/portal')).data.url;

/** Retour de Stripe : confirme le paiement et verse ce qui est dû → { state, kind, purchase, credits, subscription } */
export const confirmCheckout = async (sessionId) =>
  (await api.get(`/billing/checkout/${encodeURIComponent(sessionId)}`)).data;

/** Relit mes achats chez Stripe (rattrapage) → { recovered, credits, subscription } */
export const syncPurchases = async () => (await api.post('/billing/sync')).data;

/** Adresse du reçu Stripe d'un achat. */
export const purchaseReceipt = async (id) => (await api.get(`/billing/purchases/${id}/receipt`)).data.url;

/** Admin : vérifications de la configuration Stripe → { mode, webhook_url, checks } */
export const getBillingHealth = async () => (await api.get('/billing/admin/health')).data;

/** Admin : rattrape les achats d'un joueur → { recovered, credits, subscription } */
export const adminSyncUser = async (userId) => (await api.post(`/billing/admin/users/${userId}/sync`)).data;

/** Don à montant libre (boutique fermée) ; amount en cents → adresse Stripe Checkout. */
export const startDonation = async (amount, language) =>
  (await api.post('/billing/donate', { amount, language })).data.url;

/** Admin : monétisation → { rules, custom, updated_at, updated_by_name, mode, limits, stats } */
export const getMonetization = async () => (await api.get('/billing/admin/monetization')).data;

/** Admin : enregistre les réglages de monétisation. */
export const saveMonetization = async (rules, note) =>
  (await api.put('/billing/admin/monetization', { ...rules, note: note || null })).data;

/** Admin (mode test Stripe) : tous les comptes au niveau gratuit → { result, state } */
export const resetAllTiers = async (confirm, forgetCustomers) =>
  (await api.post('/billing/admin/monetization/reset-tiers', { confirm, forget_customers: forgetCustomers })).data;
