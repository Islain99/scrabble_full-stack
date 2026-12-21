// src/api/adminLexiconService.js
// Dashboard › Dictionnaires (phase 7). Le backend du jeu vérifie l'administrateur
// puis relaie vers le service lexical avec la clé de service (jamais vue ici).
// lang ∈ 'fr' | 'en'. Les erreurs axios sont propagées.

import { api } from './axiosInstance';

const base = (lang) => `/admin/lexicon/${lang}`;

/** Formes, orphelines, % relié, lemmes par statut, brouillons, versions, dernières modifications. */
export const getLexiconReport = async (lang) => (await api.get(`${base(lang)}/report`)).data;

/** { page, page_size, total, forms: [{ form, length, points, draft }] } — q, length, without_draft, page. */
export const listOrphans = async (lang, params = {}) => (await api.get(`${base(lang)}/orphans`, { params })).data;

/** Lemmes dont la graphie commence par q : { lemmas: [{ id, lemma, pos, gender, status }] }. */
export const findLemmas = async (lang, q) => (await api.get(`${base(lang)}/lemmas`, { params: { q } })).data;

/** Fiche complète : sens (même non publiés), prononciations, formes reliées, historique. */
export const getAdminLemma = async (lang, id) => (await api.get(`${base(lang)}/lemmas/${id}`)).data;

/** patch : { gender?, senses?: [{ id?, definition }], pronunciations?, reason? } → fiche à jour. */
export const updateLemma = async (lang, id, patch) => (await api.put(`${base(lang)}/lemmas/${id}`, patch)).data;

/** body : { lemma, pos, gender?, definitions, forms, features?, pronunciations?, reason? } → fiche créée. */
export const createLemma = async (lang, body) => (await api.post(`${base(lang)}/lemmas`, body)).data;

export const addLink = async (lang, form, lemmaId, features = []) =>
  (await api.post(`${base(lang)}/links`, { form, lemma_id: lemmaId, features })).data;

export const deleteLink = async (lang, form, lemmaId) =>
  (await api.delete(`${base(lang)}/links`, { params: { form, lemma_id: lemmaId } })).data;

/** forms vide = prochaines orphelines sans brouillon. Peut prendre une minute. */
export const generateDrafts = async (lang, { forms = [], limit = 5 } = {}) =>
  (await api.post(`${base(lang)}/drafts/generate`, { forms, limit }, { timeout: 130000 })).data;

/** status ∈ pending | approved | rejected | failed. */
export const listDrafts = async (lang, status = 'pending', page = 1) =>
  (await api.get(`${base(lang)}/drafts`, { params: { status, page } })).data;

/** values : champs relus (lemma, pos, gender, definitions, features, note) ; absents = proposition de l'IA. */
export const approveDraft = async (id, values) => (await api.post(`/admin/lexicon/drafts/${id}/approve`, values)).data;

export const rejectDraft = async (id, note) => (await api.post(`/admin/lexicon/drafts/${id}/reject`, { note })).data;
