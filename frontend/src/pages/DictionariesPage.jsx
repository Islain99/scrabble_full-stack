// src/pages/DictionariesPage.jsx
// Page « Dictionnaires » (#/dictionnaires) : recherche de mots, fiche complète,
// anagrammes d'un tirage et listes utiles, lues sur le service lexical public
// (src/api/lexiconService.js). La validité d'un mot dans la liste du jeu est
// montrée à tous ; l'administrateur peut réserver la page aux joueurs connectés
// (dashboard › Paramètres › Pages du site).
//
// Adresses partageables : #/dictionnaires?mot=eleve, ?fiche=123,
// ?q=chat&mode=prefix, ?tirage=AERST??&type=sub, ?liste=with-z ;
// langue du dictionnaire : &lang=en (défaut : langue de jeu, sinon de l'interface).
//
// Licence : les définitions viennent du Wiktionnaire / Wiktionary (CC BY-SA 4.0). Chaque
// fiche renvoie à sa page d'origine et le bloc « Sources et licences » en bas de
// page est obligatoire.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useAppConfigOptional } from '../context/AppConfigContext';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../hooks/useToast';
import { Toast } from '../components/Toast';
import { Card, PageHeader, MonoLabel, RetroButton, Spinner } from '../components/ui';
import {
  LEXICON_LANGUAGES, LIST_TYPES, LexiconError, findAnagrams, getLemma, getLexiconMeta, getWord, getWordList,
  lexiconErrorKey, searchWords,
} from '../api/lexiconService';

const LANGUAGE_NAMES = { fr: 'Français', en: 'English' };
// Sources de chaque base (préfixes des codes renvoyés par /v1/meta)
const SOURCES_BY_LANG = { fr: ['wiktionnaire-fr', 'lexique'], en: ['wiktionary-en', 'wordfreq-en'] };
const FALLBACK_SOURCES = [
  { code: 'wiktionnaire-fr', name: 'Wiktionnaire' }, { code: 'lexique', name: 'Lexique' },
  { code: 'wiktionary-en', name: 'Wiktionary' }, { code: 'wordfreq-en', name: 'wordfreq' },
];

// Langue du dictionnaire consulté (fr | en), distincte de la langue de l'interface
const DictLang = createContext('fr');
const useDictLang = () => useContext(DictLang);
const PAGE_SIZE = 50;
const MAX_PAGES = 20;
const SEARCH_MODES = ['exact', 'prefix', 'suffix', 'contains', 'pattern', 'definition'];
const KNOWN_POS = ['noun', 'verb', 'adj', 'adv', 'name', 'pron', 'prep', 'conj', 'intj', 'det', 'num',
  'article', 'particle', 'prefix', 'suffix', 'abbrev', 'phrase', 'contraction', 'symbol'];
const KNOWN_GENDERS = ['masculine', 'feminine', 'masculine-feminine', 'neuter'];
const KNOWN_FEATURES = ['plural', 'singular', 'masculine', 'feminine', 'first-person', 'second-person',
  'third-person', 'present', 'past', 'imperfect', 'future', 'conditional', 'subjunctive', 'indicative',
  'imperative', 'infinitive', 'participle', 'historic'];

// ── Adresse partageable ───────────────────────────────────────────

function readParams() {
  const hash = window.location.hash || '';
  const i = hash.indexOf('?');
  return new URLSearchParams(i >= 0 ? hash.slice(i + 1) : '');
}

// La langue du dictionnaire reste dans l'adresse quand le reste change
function writeParams(params) {
  const lang = readParams().get('lang');
  const qs = new URLSearchParams(Object.entries({ lang, ...params }).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    .toString();
  // replaceState : pas d'événement hashchange, la page ne se recharge pas
  window.history.replaceState(null, '', `#/dictionnaires${qs ? `?${qs}` : ''}`);
}

// ── Libellés ──────────────────────────────────────────────────────

function useLabels() {
  const { t } = useLanguage();
  return useMemo(() => ({
    pos: (p) => (KNOWN_POS.includes(p) ? t(`dict_pos_${p}`) : p),
    gender: (g) => (KNOWN_GENDERS.includes(g) ? t(`dict_gender_${g.replace('-', '_')}`) : g),
    features: (list) => (list ?? []).map(f => (KNOWN_FEATURES.includes(f) ? t(`dict_feat_${f.replace('-', '_')}`) : f)).join(', '),
  }), [t]);
}

// ── Petits éléments ───────────────────────────────────────────────

function Chips({ options, value, onChange, label }) {
  return (
    <div className="dict-chips" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v}
                className="s-chip" data-active={value === o.v} disabled={o.disabled}
                title={o.title} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

function SourceLine({ source }) {
  const { t } = useLanguage();
  if (!source) return null;
  return (
    <p className="dict-source">
      {t('dict_source')}{' '}
      {source.url
        ? <a className="acc-link" href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a>
        : source.name}
      {' — '}
      {source.license_url
        ? <a className="acc-link" href={source.license_url} target="_blank" rel="noopener noreferrer">{source.license}</a>
        : source.license}
    </p>
  );
}

function Pager({ page, total, onPage }) {
  const { t } = useLanguage();
  const pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  if (pages <= 1) return null;
  return (
    <nav className="dict-pager" aria-label={t('dict_pages')}>
      <button type="button" className="s-chip" disabled={page <= 1} onClick={() => onPage(page - 1)}>← {t('dict_prev')}</button>
      <span className="dict-muted">{t('dict_page_of', { page, pages })}</span>
      <button type="button" className="s-chip" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('dict_next')} →</button>
    </nav>
  );
}

function FormGrid({ forms, onOpen }) {
  const { t } = useLanguage();
  return (
    <ul className="dict-forms">
      {forms.map(f => (
        <li key={f.form}>
          <button type="button" className="dict-form" onClick={() => onOpen(f.form)}
                  title={f.has_definition === false ? t('dict_no_definition') : undefined}>
            <span className="dict-form-word">{f.form}</span>
            <span className="dict-form-pts">{t('dict_points_short', { count: f.points })}</span>
            {f.blanks ? <span className="dict-form-blank">{t('dict_blanks', { letters: f.blanks })}</span> : null}
            {f.has_definition === false && <span className="dict-form-nodef" aria-hidden="true">·</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Appel au service lexical, avec annulation et état chargement / erreur. */
function useLexicon(onRateLimit) {
  const [state, setState] = useState({ loading: false, error: null, data: null });
  const ctrl = useRef(null);
  const run = useCallback(async (fn) => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn(c.signal);
      if (!c.signal.aborted) setState({ loading: false, error: null, data });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (err instanceof LexiconError && err.code === 'rate_limited') onRateLimit?.(err);
      setState({ loading: false, error: err, data: null });
    }
  }, [onRateLimit]);
  const reset = useCallback(() => { ctrl.current?.abort(); setState({ loading: false, error: null, data: null }); }, []);
  useEffect(() => () => ctrl.current?.abort(), []);
  return [state, run, reset];
}

function Status({ state, empty }) {
  const { t } = useLanguage();
  if (state.loading) return <div className="dict-status"><Spinner size={18} /></div>;
  if (state.error) return <p className="st-note" data-tone="error" role="alert">{t(lexiconErrorKey(state.error))}</p>;
  if (empty) return <p className="dict-muted">{empty}</p>;
  return null;
}

// ── Fiche d'une forme ─────────────────────────────────────────────

function WordCard({ form, onLemma, onWord, onRateLimit }) {
  const { t } = useLanguage();
  const lang = useDictLang();
  const labels = useLabels();
  const [state, run] = useLexicon(onRateLimit);
  useEffect(() => { run(signal => getWord(lang, form, { signal })); }, [lang, form, run]);
  const w = state.data;

  return (
    <Card size="lg" className="dict-card">
      <Card.Body>
        <Status state={state} />
        {w && (
          <>
            <div className="dict-word-head">
              <h2 className="dict-word">{w.form}</h2>
              <span className="dict-valid" data-valid={w.valid}>
                {w.valid ? `✓ ${t('dict_valid')}` : `✗ ${t('dict_invalid')}`}
              </span>
            </div>
            <div className="dict-facts">
              <span><MonoLabel>{t('dict_letters')}</MonoLabel> {w.length}</span>
              {w.points != null && <span><MonoLabel>{t('dict_points')}</MonoLabel> {w.points}</span>}
              {w.valid && (
                <span>
                  <MonoLabel>{t('dict_hooks')}</MonoLabel>{' '}
                  {w.front_hooks || w.back_hooks
                    ? <>
                        {w.front_hooks && <span title={t('dict_hooks_front')}>{w.front_hooks}–</span>}
                        {w.front_hooks && w.back_hooks && ' '}
                        {w.back_hooks && <span title={t('dict_hooks_back')}>–{w.back_hooks}</span>}
                      </>
                    : '—'}
                </span>
              )}
            </div>
            {w.valid && (w.front_hooks || w.back_hooks) && (
              <p className="dict-hooks-words">
                {[...w.front_hooks].map(l => (
                  <button key={`f${l}`} type="button" className="dict-link" onClick={() => onWord(l + w.form)}>{l + w.form}</button>
                ))}
                {[...w.back_hooks].map(l => (
                  <button key={`b${l}`} type="button" className="dict-link" onClick={() => onWord(w.form + l)}>{w.form + l}</button>
                ))}
              </p>
            )}

            {w.lemmas.length === 0 && <p className="dict-muted">{t('dict_no_lemma')}</p>}
            {w.lemmas.map(l => (
              <section key={l.id} className="dict-lemma">
                <h3 className="dict-lemma-title">
                  {l.lemma}
                  <span className="dict-pos">{labels.pos(l.pos)}{l.gender ? `, ${labels.gender(l.gender)}` : ''}</span>
                  {l.ipa && <span className="dict-ipa">{l.ipa}</span>}
                </h3>
                {l.features?.length > 0 && l.lemma.toUpperCase() !== w.form && (
                  <p className="dict-muted">{t('dict_form_of', { features: labels.features(l.features), lemma: l.lemma })}</p>
                )}
                {l.definitions.length > 0
                  ? <ol className="dict-defs">{l.definitions.map((d, i) => <li key={i}>{d}</li>)}</ol>
                  : <p className="dict-muted">{t('dict_no_definition')}</p>}
                <div className="dict-lemma-foot">
                  <button type="button" className="dict-link" onClick={() => onLemma(l.id)}>{t('dict_full_sheet')} →</button>
                  <SourceLine source={l.source} />
                </div>
              </section>
            ))}
          </>
        )}
      </Card.Body>
    </Card>
  );
}

// ── Fiche complète d'un lemme ─────────────────────────────────────

function LemmaSheet({ id, onWord, onRateLimit }) {
  const { t } = useLanguage();
  const lang = useDictLang();
  const labels = useLabels();
  const [state, run] = useLexicon(onRateLimit);
  useEffect(() => { run(signal => getLemma(lang, id, { signal })); }, [lang, id, run]);
  const l = state.data;

  return (
    <Card size="lg" className="dict-card">
      <Card.Body>
        <Status state={state} />
        {l && (
          <>
            <div className="dict-word-head">
              <h2 className="dict-word dict-word--lemma">{l.lemma}</h2>
              <span className="dict-pos">{labels.pos(l.pos)}{l.gender ? `, ${labels.gender(l.gender)}` : ''}</span>
            </div>
            {l.pronunciations.length > 0 && (
              <p className="dict-facts"><MonoLabel>{t('dict_pronunciation')}</MonoLabel> <span className="dict-ipa">{l.pronunciations.join(' · ')}</span></p>
            )}

            <h3 className="dict-h3">{t('dict_senses')}</h3>
            {l.senses.length === 0 && <p className="dict-muted">{t('dict_no_definition')}</p>}
            <ol className="dict-senses">
              {l.senses.map(s => (
                <li key={s.id}>
                  {(s.tags.length > 0 || s.topics.length > 0) && (
                    <span className="dict-tags">
                      {[...s.tags, ...s.topics].map(tag => <span key={tag} className="dict-tag">{tag}</span>)}
                    </span>
                  )}
                  <span>{s.definition}</span>
                  {s.examples.length > 0 && (
                    <ul className="dict-examples">
                      {s.examples.map((e, i) => (
                        <li key={i}><q>{e.text}</q>{e.reference && <span className="dict-muted"> — {e.reference}</span>}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>

            {l.forms.length > 0 && (
              <>
                <h3 className="dict-h3">{t('dict_forms', { count: l.forms_total })}</h3>
                <p className="dict-hooks-words">
                  {l.forms.map(f => (
                    <button key={f.form} type="button" className="dict-link" title={labels.features(f.features) || undefined}
                            onClick={() => onWord(f.form)}>{f.form}</button>
                  ))}
                  {l.forms_total > l.forms.length && (
                    <span className="dict-muted">{t('dict_forms_more', { count: l.forms_total - l.forms.length })}</span>
                  )}
                </p>
              </>
            )}
            <SourceLine source={l.source} />
          </>
        )}
      </Card.Body>
    </Card>
  );
}

// ── Onglet « Rechercher » ─────────────────────────────────────────

function SearchTab({ initial, onOpen, onRateLimit }) {
  const { t } = useLanguage();
  const lang = useDictLang();
  const labels = useLabels();
  const [q, setQ] = useState(initial.q);
  const [mode, setMode] = useState(initial.mode);
  const [submitted, setSubmitted] = useState(initial.q && initial.mode !== 'exact' ? { q: initial.q, mode: initial.mode, page: 1 } : null);
  const [state, run, reset] = useLexicon(onRateLimit);

  useEffect(() => {
    if (!submitted) return;
    writeParams({ q: submitted.q, mode: submitted.mode, page: submitted.page > 1 ? submitted.page : undefined });
    run(signal => searchWords(lang, submitted, { signal }));
  }, [lang, submitted, run]);

  const onSubmit = (e) => {
    e.preventDefault();
    const text = q.trim();
    if (!text) return;
    if (mode === 'exact') { reset(); setSubmitted(null); onOpen({ type: 'word', form: text }); return; }
    setSubmitted({ q: text, mode, page: 1 });
  };

  const data = state.data;
  return (
    <div className="dict-stack">
      <form className="dict-search" onSubmit={onSubmit} role="search">
        <label className="dict-sr" htmlFor="dict-q">{t('dict_search_label')}</label>
        <input id="dict-q" className="dict-input" value={q} maxLength={60} autoComplete="off" spellCheck={false}
               placeholder={t(`dict_ph_${mode}_${lang}`)} onChange={e => setQ(e.target.value)} />
        <RetroButton variant="primary" type="submit">{t('dict_search')}</RetroButton>
      </form>
      <Chips label={t('dict_mode')} value={mode} onChange={setMode}
             options={SEARCH_MODES.map(m => ({ v: m, l: t(`dict_mode_${m}`) }))} />
      {mode === 'pattern' && <p className="dict-muted">{t('dict_pattern_help')}</p>}

      {submitted && (
        <>
          <Status state={state} empty={data && data.total === 0 ? t('dict_no_result') : null} />
          {data && data.total > 0 && (
            <>
              <p className="dict-muted">
                {data.total >= MAX_PAGES * PAGE_SIZE ? t('dict_results_capped', { count: data.total }) : t('dict_results', { count: data.total })}
              </p>
              {data.mode === 'definition'
                ? (
                  <ul className="dict-hits">
                    {data.lemmas.map(h => (
                      <li key={h.id}>
                        <button type="button" className="dict-hit" onClick={() => onOpen({ type: 'lemma', id: h.id })}>
                          <strong>{h.lemma}</strong> <span className="dict-pos">{labels.pos(h.pos)}</span>
                          <span className="dict-hit-def">{h.definition}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
                : <FormGrid forms={data.forms} onOpen={form => onOpen({ type: 'word', form })} />}
              <Pager page={data.page} total={data.total} onPage={page => setSubmitted(s => ({ ...s, page }))} />
            </>
          )}
        </>
      )}
    </div>
  );
}

// ── Onglet « Anagrammes » ─────────────────────────────────────────

function AnagramsTab({ initial, onOpen, onRateLimit }) {
  const { t } = useLanguage();
  const lang = useDictLang();
  const [letters, setLetters] = useState(initial.letters);
  const [mode, setMode] = useState(initial.mode);
  const [state, run] = useLexicon(onRateLimit);

  const go = useCallback((l, m) => {
    writeParams({ tirage: l, type: m });
    run(signal => findAnagrams(lang, { letters: l, mode: m }, { signal }));
  }, [lang, run]);

  useEffect(() => { if (initial.letters) go(initial.letters, initial.mode); }, [initial.letters, initial.mode, go]);

  const onSubmit = (e) => {
    e.preventDefault();
    const l = letters.replace(/\s+/g, '').toUpperCase();
    if (l.length >= 2) go(l, mode);
  };

  const groups = useMemo(() => {
    const out = new Map();
    for (const r of state.data?.results ?? []) {
      if (!out.has(r.length)) out.set(r.length, []);
      out.get(r.length).push(r);
    }
    return [...out.entries()];
  }, [state.data]);

  return (
    <div className="dict-stack">
      <form className="dict-search" onSubmit={onSubmit}>
        <label className="dict-sr" htmlFor="dict-rack">{t('dict_rack_label')}</label>
        <input id="dict-rack" className="dict-input dict-input--rack" value={letters} maxLength={20}
               autoComplete="off" spellCheck={false} placeholder="AERST??"
               onChange={e => setLetters(e.target.value.toUpperCase())} />
        <RetroButton variant="primary" type="submit">{t('dict_find')}</RetroButton>
      </form>
      <Chips label={t('dict_anagram_mode')} value={mode} onChange={setMode}
             options={[{ v: 'sub', l: t('dict_anagram_sub') }, { v: 'exact', l: t('dict_anagram_exact') }]} />
      <p className="dict-muted">{t('dict_anagram_help')}</p>

      <Status state={state} empty={state.data && state.data.total === 0 ? t('dict_no_result') : null} />
      {state.data && state.data.total > 0 && (
        <>
          <p className="dict-muted">
            {state.data.total > state.data.results.length
              ? t('dict_anagram_capped', { count: state.data.total, shown: state.data.results.length })
              : t('dict_results', { count: state.data.total })}
          </p>
          {groups.map(([len, items]) => (
            <section key={len} className="dict-group">
              <h3 className="dict-h3">{t('dict_length_group', { count: len })} <span className="dict-muted">({items.length})</span></h3>
              <FormGrid forms={items} onOpen={form => onOpen({ type: 'word', form })} />
            </section>
          ))}
        </>
      )}
    </div>
  );
}

// ── Onglet « Listes utiles » ──────────────────────────────────────

function ListsTab({ initial, onOpen, onRateLimit }) {
  const { t } = useLanguage();
  const lang = useDictLang();
  const [list, setList] = useState({ type: initial.type, page: 1 });
  const [state, run] = useLexicon(onRateLimit);

  useEffect(() => {
    writeParams({ liste: list.type, page: list.page > 1 ? list.page : undefined });
    run(signal => getWordList(lang, list.type, { page: list.page }, { signal }));
  }, [lang, list, run]);

  return (
    <div className="dict-stack">
      <Chips label={t('dict_tab_lists')} value={list.type} onChange={type => setList({ type, page: 1 })}
             options={LIST_TYPES.map(v => ({ v, l: t(`dict_list_${v.replaceAll('-', '_')}`) }))} />
      <Status state={state} empty={state.data && state.data.total === 0 ? t('dict_no_result') : null} />
      {state.data && state.data.total > 0 && (
        <>
          <p className="dict-muted">
            {state.data.total >= MAX_PAGES * PAGE_SIZE ? t('dict_results_capped', { count: state.data.total }) : t('dict_results', { count: state.data.total })}
          </p>
          <FormGrid forms={state.data.forms} onOpen={form => onOpen({ type: 'word', form })} />
          <Pager page={state.data.page} total={state.data.total} onPage={page => setList(l => ({ ...l, page }))} />
        </>
      )}
    </div>
  );
}

// ── Sources et licences (obligatoire) ─────────────────────────────

function LicenseBlock() {
  const { t, language } = useLanguage();
  const lang = useDictLang();
  const [meta, setMeta] = useState(null);
  useEffect(() => {
    const c = new AbortController();
    getLexiconMeta({ signal: c.signal }).then(setMeta).catch(() => { /* texte de repli ci-dessous */ });
    return () => c.abort();
  }, []);
  const notice = meta?.data_license?.notice?.[language] ?? meta?.data_license?.notice?.fr ?? t('dict_license_notice');
  const licenseUrl = meta?.data_license?.url ?? 'https://creativecommons.org/licenses/by-sa/4.0/';
  const current = meta?.languages?.find(l => l.language === lang);

  return (
    <footer className="dict-license" aria-labelledby="dict-license-title">
      <h2 id="dict-license-title" className="dict-h3">{t('dict_license_title')}</h2>
      <p>
        {notice}{' '}
        <a className="acc-link" href={licenseUrl} target="_blank" rel="noopener noreferrer">{t('dict_license_link')}</a>
      </p>
      <p>{t(`dict_license_attribution_${lang}`)}</p>
      <ul className="dict-sources">
        {(meta?.sources ?? FALLBACK_SOURCES.map(s => ({ ...s, license: 'CC BY-SA 4.0', license_url: licenseUrl })))
          .filter(s => SOURCES_BY_LANG[lang].some(prefix => s.code.startsWith(prefix)))
          .map(s => (
          <li key={`${s.code}-${s.version ?? ''}`}>
            <strong>{s.name}</strong>
            {s.version && <span className="dict-muted"> ({s.version})</span>}
            {' — '}
            {s.license_url
              ? <a className="acc-link" href={s.license_url} target="_blank" rel="noopener noreferrer">{s.license}</a>
              : s.license}
          </li>
        ))}
      </ul>
      {current && (
        <p className="dict-muted">
          {t(`dict_version_${lang}`, { version: current.version, forms: (current.game_forms ?? 0).toLocaleString(language), lemmas: (current.lemmas ?? 0).toLocaleString(language) })}
        </p>
      )}
      <p className="dict-muted">{t('dict_license_game_list')} <a className="acc-link" href="#/terms">{t('dict_terms_link')}</a></p>
    </footer>
  );
}

// ── Page ──────────────────────────────────────────────────────────

function initialState(fallbackLang) {
  const p = readParams();
  const lang = LEXICON_LANGUAGES.includes(p.get('lang')) ? p.get('lang') : fallbackLang;
  const mode = SEARCH_MODES.includes(p.get('mode')) ? p.get('mode') : 'exact';
  let tab = 'search';
  if (p.get('tirage')) tab = 'anagrams';
  else if (p.get('liste')) tab = 'lists';
  let selected = null;
  if (p.get('mot')) selected = { type: 'word', form: p.get('mot') };
  else if (/^\d+$/.test(p.get('fiche') ?? '')) selected = { type: 'lemma', id: Number(p.get('fiche')) };
  return {
    lang,
    tab,
    selected,
    search: { q: p.get('q') ?? p.get('mot') ?? '', mode: p.get('q') ? mode : 'exact' },
    anagrams: { letters: (p.get('tirage') ?? '').toUpperCase(), mode: p.get('type') === 'exact' ? 'exact' : 'sub' },
    lists: { type: LIST_TYPES.includes(p.get('liste')) ? p.get('liste') : 'two-letters' },
  };
}

const BLANK_START = {
  search: { q: '', mode: 'exact' },
  anagrams: { letters: '', mode: 'sub' },
  lists: { type: 'two-letters' },
};

function Dictionaries() {
  const { t, language } = useLanguage();
  const { settings } = useSettings();
  const { toasts, addToast, dismissToast } = useToast();
  // Par défaut : la langue de jeu, sinon celle de l'interface
  const [init] = useState(() => initialState(
    [settings?.gameLanguage, language].find(l => LEXICON_LANGUAGES.includes(l)) ?? 'fr'));
  const [lang, setLang] = useState(init.lang);
  // Après un changement de langue, les onglets repartent vides (pas l'adresse d'arrivée)
  const [start, setStart] = useState(init);
  const [tab, setTab] = useState(init.tab);
  const [selected, setSelected] = useState(init.selected);
  const detailRef = useRef(null);

  const onRateLimit = useCallback(() => addToast(t('dict_err_rate'), 'warn'), [addToast, t]);

  const open = useCallback((sel) => {
    setSelected(sel);
    writeParams(sel.type === 'word' ? { mot: sel.form.toLowerCase() } : { fiche: sel.id });
    // Sur téléphone, la fiche est au-dessus des résultats : on y remonte
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);

  const switchTab = (next) => { setTab(next); setSelected(null); writeParams({}); };

  const switchLang = (next) => {
    if (next === lang) return;
    setLang(next); setSelected(null); setStart(BLANK_START); writeParams({ lang: next });
  };

  // Adresse partageable : la langue y figure dès l'arrivée sur la page
  useEffect(() => {
    if (readParams().get('lang') !== init.lang) writeParams({ ...Object.fromEntries(readParams()), lang: init.lang });
  }, [init.lang]);

  return (
    <div className="s-page">
      <div className="dict-page">
        <PageHeader title={t('dict_title')} subtitle={t('dict_subtitle')} />

        <div className="dict-langs">
          <MonoLabel>{t('dict_language')}</MonoLabel>
          <Chips label={t('dict_language')} value={lang} onChange={switchLang}
                 options={LEXICON_LANGUAGES.map(v => ({ v, l: LANGUAGE_NAMES[v] ?? v }))} />
        </div>

        <div className="dict-tabs" role="tablist" aria-label={t('dict_title')}>
          {['search', 'anagrams', 'lists'].map(k => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className="dict-tab"
                    onClick={() => switchTab(k)}>
              {t(`dict_tab_${k}`)}
            </button>
          ))}
        </div>

        <DictLang.Provider value={lang}>
        {/* Changer de langue repart d'une page vierge (recherche, tirage, liste) */}
        <div key={lang} className="dict-layout" data-detail={selected ? '' : undefined}>
          <div className="dict-main" role="tabpanel">
            {tab === 'search' && <SearchTab initial={start.search} onOpen={open} onRateLimit={onRateLimit} />}
            {tab === 'anagrams' && <AnagramsTab initial={start.anagrams} onOpen={open} onRateLimit={onRateLimit} />}
            {tab === 'lists' && <ListsTab initial={start.lists} onOpen={open} onRateLimit={onRateLimit} />}
          </div>
          {selected && (
            <aside className="dict-detail" ref={detailRef} aria-live="polite">
              <button type="button" className="dict-link dict-close" onClick={() => setSelected(null)}>✕ {t('dict_close')}</button>
              {selected.type === 'word'
                ? <WordCard key={selected.form} form={selected.form} onRateLimit={onRateLimit}
                            onWord={form => open({ type: 'word', form })} onLemma={id => open({ type: 'lemma', id })} />
                : <LemmaSheet key={selected.id} id={selected.id} onRateLimit={onRateLimit}
                              onWord={form => open({ type: 'word', form })} />}
            </aside>
          )}
        </div>

        <LicenseBlock />
        </DictLang.Provider>
      </div>
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

/** Page réservée aux connectés si l'administrateur l'a décidé ; ouverte à tous sinon. */
export default function DictionariesPage() {
  const { t } = useLanguage();
  const { isAuthenticated, loading } = useAuth();
  const access = useAppConfigOptional()?.dictionaryAccess ?? 'public';
  // Lien vers une autre recherche (#/dictionnaires?mot=…) : la page relit l'adresse.
  // replaceState (writeParams) ne déclenche pas hashchange : pas de boucle.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const onHash = () => setVisit(v => v + 1);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (access === 'logged_in' && !isAuthenticated) {
    if (loading) return <div className="dict-status" style={{ minHeight: '50vh' }}><Spinner size={22} /></div>;
    return (
      <div className="s-page">
        <div className="dict-page dict-page--narrow">
          <PageHeader title={t('dict_title')} subtitle={t('dict_subtitle')} />
          <Card size="lg">
            <Card.Body>
              <p className="acc-text">{t('dict_login_required')}</p>
              <div className="dict-actions">
                <RetroButton variant="primary" onClick={() => { window.location.hash = '#/login'; }}>{t('nav_login')}</RetroButton>
                <RetroButton onClick={() => { window.location.hash = '#/register'; }}>{t('nav_register')}</RetroButton>
              </div>
            </Card.Body>
          </Card>
        </div>
      </div>
    );
  }
  return <Dictionaries key={visit} />;
}
