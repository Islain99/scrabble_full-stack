// src/api/lexiconService.js
//
// Service lexical Verbatile (dépôt verbatile-lexique) : définitions, formes,
// recherche, anagrammes et listes. API publique en lecture seule, sur un autre
// domaine que le backend du jeu : appels avec fetch, SANS le jeton du joueur.
//
// Adresse : VITE_LEXICON_API_URL (Vercel), figée au build.
// Erreurs : LexiconError { status, code } — code = rate_limited (429),
//   not_found (404), invalid (422), unavailable (503 / réseau), error (autre).

const DEFAULT_URL = 'https://verbatile-lex-api.up.railway.app';
export const LEXICON_API_URL = (import.meta.env.VITE_LEXICON_API_URL || DEFAULT_URL).replace(/\/+$/, '');

// Bases publiées : français (Wiktionnaire + Lexique), anglais (Wiktionary + wordfreq)
export const LEXICON_LANGUAGES = ['fr', 'en'];

export class LexiconError extends Error {
  constructor(status, code, message, retryAfter = null) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const CODES = { 404: 'not_found', 422: 'invalid', 429: 'rate_limited', 503: 'unavailable' };

async function get(path, params = {}, { signal } = {}) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
  }
  const qs = query.toString();
  let res;
  try {
    res = await fetch(`${LEXICON_API_URL}${path}${qs ? `?${qs}` : ''}`, {
      signal, headers: { Accept: 'application/json' },
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new LexiconError(0, 'unavailable', err?.message);
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.detail; } catch { /* corps vide ou non JSON */ }
    const retry = Number(res.headers.get('Retry-After')) || null;
    throw new LexiconError(res.status, CODES[res.status] ?? 'error', typeof detail === 'string' ? detail : '', retry);
  }
  return res.json();
}

const seg = (v) => encodeURIComponent(String(v));

/** Une forme : validité dans la liste du jeu, points, rallonges, lemmes reliés. */
export const getWord = (lang, form, opts) => get(`/v1/${seg(lang)}/words/${seg(form)}`, {}, opts);

/** Fiche complète d'un lemme : sens, exemples, formes, prononciations, source. */
export const getLemma = (lang, id, opts) => get(`/v1/${seg(lang)}/lemmas/${seg(id)}`, {}, opts);

/** mode : prefix | suffix | contains | pattern | definition — 50 résultats par page, 20 pages au plus. */
export const searchWords = (lang, { q, mode = 'prefix', length, page = 1 }, opts) =>
  get(`/v1/${seg(lang)}/search`, { q, mode, length, page }, opts);

/** letters : tirage, « ? » = joker (2 au plus) ; mode : sub | exact. */
export const findAnagrams = (lang, { letters, mode = 'sub' }, opts) =>
  get(`/v1/${seg(lang)}/anagrams`, { letters, mode }, opts);

export const LIST_TYPES = ['two-letters', 'three-letters', 'with-j', 'with-k', 'with-q', 'with-w',
  'with-x', 'with-y', 'with-z', 'q-without-u'];

export const getWordList = (lang, type, { page = 1, length } = {}, opts) =>
  get(`/v1/${seg(lang)}/lists/${seg(type)}`, { page, length }, opts);

/** Versions publiées, sources et licence des données (mentions obligatoires). */
export const getLexiconMeta = (opts) => get('/v1/meta', {}, opts);

/** Message à montrer pour une erreur (clé de traduction). */
export function lexiconErrorKey(err) {
  switch (err?.code) {
    case 'rate_limited': return 'dict_err_rate';
    case 'not_found':    return 'dict_err_not_found';
    case 'invalid':      return 'dict_err_invalid';
    case 'unavailable':  return 'dict_err_unavailable';
    default:             return 'dict_err_generic';
  }
}
