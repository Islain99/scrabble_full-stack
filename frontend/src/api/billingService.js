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
