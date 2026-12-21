// src/components/admin/AdminDictionaries.jsx
// Dashboard › Dictionnaires (phase 7) : qualité de la base lexicale, formes
// orphelines (jouables mais sans fiche), brouillons rédigés par IA à relire,
// correction des fiches. Tout passe par le backend (/admin/lexicon), qui relaie
// au service lexical ; chaque modification y est journalisée au nom de l'admin.
// Rien de ce que l'IA rédige n'est publié avant approbation.

import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import {
  addLink, approveDraft, createLemma, findLemmas, generateDrafts, getAdminLemma,
  getLexiconReport, listDrafts, listOrphans, rejectDraft, updateLemma,
} from '../../api/adminLexiconService';
import { RetroButton, Spinner } from '../ui';
import { errorOf, formatDate, formatNumber } from './adminUtils';

const LANGS = ['fr', 'en'];
const VIEWS = ['report', 'orphans', 'drafts', 'lemma'];
const POS = ['noun', 'verb', 'adj', 'adv', 'pron', 'prep', 'conj', 'intj', 'det', 'num', 'article',
  'particle', 'contraction', 'name'];
const GENDERS = ['', 'masculine', 'feminine', 'masculine-feminine'];
const DRAFT_STATUSES = ['pending', 'failed', 'approved', 'rejected'];

const lines = (text) => text.split('\n').map(s => s.trim()).filter(Boolean);
const list = (text) => text.split(',').map(s => s.trim()).filter(Boolean);

function useLabels() {
  const { t } = useLanguage();
  const known = (prefix, v) => {
    const key = `${prefix}${String(v).replace(/-/g, '_')}`;
    const s = t(key);
    return s === key ? v : s;
  };
  return { pos: (p) => known('dict_pos_', p), gender: (g) => (g ? known('dict_gender_', g) : '—') };
}

function Seg({ value, options, onChange, label }) {
  return (
    <div className="adm-seg" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} className="adm-seg-btn"
                onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

function Notes({ error, notice }) {
  return (
    <>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      {notice && <p className="st-note" data-tone="ok" role="status">{notice}</p>}
    </>
  );
}

function AiNotice() {
  const { t } = useLanguage();
  return <p className="st-note" data-tone="warn" role="note">{t('adm_dict_ai_notice')}</p>;
}

function PosSelect({ value, onChange, id }) {
  const { t } = useLanguage();
  const label = useLabels();
  const options = POS.includes(value) || !value ? POS : [value, ...POS];
  return (
    <select id={id} className="adm-input adm-input--sm" value={value} onChange={e => onChange(e.target.value)}
            aria-label={t('adm_dict_pos')}>
      {options.map(p => <option key={p} value={p}>{label.pos(p)}</option>)}
    </select>
  );
}

function GenderSelect({ value, onChange, id }) {
  const { t } = useLanguage();
  const label = useLabels();
  return (
    <select id={id} className="adm-input adm-input--sm" value={value ?? ''} onChange={e => onChange(e.target.value)}
            aria-label={t('adm_dict_gender')}>
      {GENDERS.map(g => <option key={g} value={g}>{g ? label.gender(g) : t('adm_dict_gender_none')}</option>)}
    </select>
  );
}

function Pager({ page, total, pageSize, onPage }) {
  const { t } = useLanguage();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="adm-pager">
      <RetroButton disabled={page <= 1} onClick={() => onPage(page - 1)}>{t('adm_prev')}</RetroButton>
      <span className="adm-toolbar-note">{t('adm_dict_page', { page, pages })}</span>
      <RetroButton disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('adm_next')}</RetroButton>
    </div>
  );
}

// ── Rapport ───────────────────────────────────────────────────────

function ReportView({ lang, onOpenLemma }) {
  const { t, language } = useLanguage();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getLexiconReport(lang)
      .then(d => { if (!cancelled) setData(d); })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [lang, t]);

  if (error) return <Notes error={error} />;
  if (!data) return <div className="adm-loading"><Spinner size={18} /></div>;
  const n = (v) => formatNumber(v, language);
  const statuses = ['imported', 'reviewed', 'corrected', 'written'];
  return (
    <div className="adm-stack">
      <div className="adm-kpis">
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_dict_kpi_forms')}</span>
          <span className="adm-kpi-value">{n(data.game_forms)}</span></div>
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_dict_kpi_linked')}</span>
          <span className="adm-kpi-value">{data.linked_pct ?? '—'} %</span></div>
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_dict_kpi_orphans')}</span>
          <span className="adm-kpi-value">{n(data.orphans)}</span></div>
        <div className="adm-kpi"><span className="adm-kpi-label">{t('adm_dict_kpi_pending')}</span>
          <span className="adm-kpi-value">{n(data.drafts_by_status?.pending ?? 0)}</span>
          <span className="adm-kpi-hint">
            {t('adm_dict_kpi_drafts_hint', { approved: n(data.drafts_by_status?.approved ?? 0),
              rejected: n(data.drafts_by_status?.rejected ?? 0), failed: n(data.drafts_by_status?.failed ?? 0) })}
          </span></div>
      </div>

      <div className="adm-two">
        <section className="adm-panel">
          <h3 className="adm-h3">{t('adm_dict_lemmas_by_status')}</h3>
          <div className="adm-table-wrap adm-table-wrap--flat">
            <table className="adm-table">
              <tbody>
                {statuses.map(s => (
                  <tr key={s}><td>{t(`adm_dict_status_${s}`)}</td><td className="num">{n(data.lemmas_by_status?.[s] ?? 0)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="adm-hint">{t('adm_dict_status_hint')}</p>
        </section>
        <section className="adm-panel">
          <h3 className="adm-h3">{t('adm_dict_versions')}</h3>
          <div className="adm-table-wrap adm-table-wrap--flat">
            <table className="adm-table">
              <thead><tr><th>{t('adm_dict_version')}</th><th>{t('adm_dict_version_status')}</th>
                <th>{t('adm_dict_kpi_linked')}</th><th>{t('adm_dict_published_at')}</th></tr></thead>
              <tbody>
                {data.versions.map(v => (
                  <tr key={v.number}>
                    <td className="num">{v.number}</td>
                    <td>{t(`adm_dict_vstatus_${v.status}`)}</td>
                    <td className="num">{v.linked_pct ?? '—'} %</td>
                    <td className="adm-muted">{formatDate(v.published_at ?? v.created_at, language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="adm-panel">
        <h3 className="adm-h3">{t('adm_dict_recent_changes')}</h3>
        {data.recent_changes.length === 0
          ? <p className="adm-empty">{t('adm_dict_no_changes')}</p>
          : (
            <div className="adm-table-wrap adm-table-wrap--flat">
              <table className="adm-table">
                <thead><tr><th>{t('adm_dict_change_what')}</th><th>{t('adm_dict_change_who')}</th>
                  <th>{t('adm_dict_change_why')}</th><th>{t('adm_dict_change_when')}</th></tr></thead>
                <tbody>
                  {data.recent_changes.map(c => (
                    <tr key={c.id}>
                      <td>
                        {c.table_name === 'lemmas'
                          ? <button type="button" className="adm-link" onClick={() => onOpenLemma(c.row_id)}>{c.label ?? `#${c.row_id}`}</button>
                          : <span>{t('adm_dict_change_link', { label: c.label ?? '—' })}</span>}
                      </td>
                      <td>{c.author}</td>
                      <td className="adm-muted">{c.reason || '—'}</td>
                      <td className="adm-muted">{formatDate(c.created_at, language)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </div>
  );
}

// ── Orphelines ────────────────────────────────────────────────────

function WriteForm({ lang, form, onDone, onCancel }) {
  const { t } = useLanguage();
  const [lemma, setLemma] = useState(form.toLowerCase());
  const [pos, setPos] = useState('noun');
  const [gender, setGender] = useState('');
  const [defs, setDefs] = useState('');
  const [features, setFeatures] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      const created = await createLemma(lang, {
        lemma: lemma.trim(), pos, gender: gender || null, definitions: lines(defs),
        forms: [form], features: list(features), reason: reason.trim() || null,
      });
      onDone(t('adm_dict_written', { form, lemma: created.lemma }));
    } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  return (
    <div className="adm-dict-edit">
      <div className="adm-filters">
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_lemma')}</span>
          <input className="adm-input adm-input--sm" value={lemma} onChange={e => setLemma(e.target.value)} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_pos')}</span>
          <PosSelect value={pos} onChange={setPos} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_gender')}</span>
          <GenderSelect value={gender} onChange={setGender} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_features')}</span>
          <input className="adm-input adm-input--sm" value={features} placeholder={t('adm_dict_features_ph')}
                 onChange={e => setFeatures(e.target.value)} /></label>
      </div>
      <label className="adm-field"><span className="adm-field-label">{t('adm_dict_definitions')}</span>
        <textarea className="adm-input adm-dict-textarea" rows={3} value={defs} placeholder={t('adm_dict_definitions_ph')}
                  onChange={e => setDefs(e.target.value)} /></label>
      <label className="adm-field"><span className="adm-field-label">{t('adm_reason_ph_short')}</span>
        <input className="adm-input" value={reason} onChange={e => setReason(e.target.value)} /></label>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      <div className="adm-actions">
        <RetroButton variant="primary" disabled={busy || !lemma.trim() || lines(defs).length === 0} onClick={save}>
          {t('adm_dict_publish')}
        </RetroButton>
        <RetroButton disabled={busy} onClick={onCancel}>{t('adm_cancel')}</RetroButton>
      </div>
    </div>
  );
}

function LinkForm({ lang, form, onDone, onCancel }) {
  const { t } = useLanguage();
  const label = useLabels();
  const [q, setQ] = useState(form.toLowerCase().slice(0, Math.max(3, form.length - 2)));
  const [results, setResults] = useState(null);
  const [features, setFeatures] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const search = useCallback(async (query) => {
    if (!query.trim()) return;
    setError(null);
    try { setResults((await findLemmas(lang, query.trim())).lemmas); } catch (err) { setError(errorOf(err, t)); }
  }, [lang, t]);

  // Première recherche à l'ouverture, sur le début de la forme
  const [initialQ] = useState(q);
  useEffect(() => {
    let cancelled = false;
    findLemmas(lang, initialQ)
      .then(d => { if (!cancelled) setResults(d.lemmas); })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [lang, initialQ, t]);

  const link = async (l) => {
    setBusy(true); setError(null);
    try {
      await addLink(lang, form, l.id, list(features));
      onDone(t('adm_dict_linked', { form, lemma: l.lemma }));
    } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  return (
    <div className="adm-dict-edit">
      <form className="adm-filters" onSubmit={e => { e.preventDefault(); search(q); }}>
        <label className="adm-field adm-field--grow"><span className="adm-field-label">{t('adm_dict_find_lemma')}</span>
          <input className="adm-input" value={q} onChange={e => setQ(e.target.value)} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_features')}</span>
          <input className="adm-input adm-input--sm" value={features} placeholder={t('adm_dict_features_ph')}
                 onChange={e => setFeatures(e.target.value)} /></label>
        <RetroButton type="submit">{t('adm_dict_search')}</RetroButton>
        <RetroButton onClick={onCancel}>{t('adm_cancel')}</RetroButton>
      </form>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      {results && results.length === 0 && <p className="adm-empty">{t('adm_dict_no_lemma')}</p>}
      {results && results.length > 0 && (
        <ul className="adm-dict-picks">
          {results.map(l => (
            <li key={l.id}>
              <button type="button" className="adm-opt" disabled={busy} onClick={() => link(l)}>
                {t('adm_dict_link_to', { lemma: l.lemma, pos: label.pos(l.pos) })}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OrphansView({ lang, onDrafts }) {
  const { t, language } = useLanguage();
  const [filters, setFilters] = useState({ q: '', length: '' });
  const [applied, setApplied] = useState({ q: '', length: '', page: 1 });
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);           // { form, mode: 'write' | 'link' }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const requestKey = JSON.stringify([applied, reloadKey]);
  useEffect(() => {
    let cancelled = false;
    listOrphans(lang, { page: applied.page, ...(applied.q ? { q: applied.q } : {}),
                        ...(applied.length ? { length: applied.length } : {}) })
      .then(d => { if (!cancelled) setData({ ...d, requestKey }); })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [lang, applied, reloadKey, requestKey, t]);
  const current = data?.requestKey === requestKey ? data : null;

  const generate = async (forms) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await generateDrafts(lang, forms ? { forms, limit: forms.length } : { limit: 5 });
      const done = r.created.length;
      setNotice(done || r.failed.length
        ? t('adm_dict_generated', { count: done, failed: r.failed.length })
        : t('adm_dict_generated_none'));
      setReloadKey(k => k + 1);
    } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  const finish = (message) => { setOpen(null); setNotice(message); setReloadKey(k => k + 1); };

  return (
    <div className="adm-stack">
      <AiNotice />
      <form className="adm-filters" onSubmit={e => { e.preventDefault(); setApplied({ ...filters, page: 1 }); }}>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_starts_with')}</span>
          <input className="adm-input adm-input--sm" value={filters.q} onChange={e => setFilters(f => ({ ...f, q: e.target.value }))} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_length')}</span>
          <input className="adm-input adm-input--sm" type="number" min={2} max={15} value={filters.length}
                 onChange={e => setFilters(f => ({ ...f, length: e.target.value }))} /></label>
        <RetroButton type="submit">{t('adm_dict_filter')}</RetroButton>
        <RetroButton variant="primary" disabled={busy} onClick={() => generate(null)}>
          {busy ? t('adm_dict_generating') : t('adm_dict_next_five')}
        </RetroButton>
      </form>
      <Notes error={error} notice={notice} />
      {notice && <button type="button" className="adm-link" onClick={onDrafts}>{t('adm_dict_go_drafts')}</button>}
      {!current && !error && <div className="adm-loading"><Spinner size={18} /></div>}
      {current && (
        <>
          <p className="adm-hint">{t('adm_dict_orphans_total', { count: formatNumber(current.total, language) })}</p>
          {current.forms.length === 0 ? <p className="adm-empty">{t('adm_dict_no_orphans')}</p> : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead><tr><th>{t('adm_dict_form')}</th><th>{t('adm_dict_points')}</th>
                  <th>{t('adm_dict_draft')}</th><th>{t('adm_dict_actions')}</th></tr></thead>
                <tbody>
                  {current.forms.map(f => (
                    <React.Fragment key={f.form}>
                      <tr>
                        <td className="adm-dict-form">{f.form}</td>
                        <td className="num">{f.points}</td>
                        <td className="adm-muted">{f.draft ? t(`adm_dict_dstatus_${f.draft.status}`) : '—'}</td>
                        <td>
                          <div className="adm-actions adm-dict-row-actions">
                            <button type="button" className="adm-opt" disabled={busy || f.draft?.status === 'pending'}
                                    onClick={() => generate([f.form])}>{t('adm_dict_ai_draft')}</button>
                            <button type="button" className="adm-opt" onClick={() => setOpen({ form: f.form, mode: 'write' })}>
                              {t('adm_dict_write')}</button>
                            <button type="button" className="adm-opt" onClick={() => setOpen({ form: f.form, mode: 'link' })}>
                              {t('adm_dict_link')}</button>
                          </div>
                        </td>
                      </tr>
                      {open?.form === f.form && (
                        <tr><td colSpan={4}>
                          {open.mode === 'write'
                            ? <WriteForm lang={lang} form={f.form} onDone={finish} onCancel={() => setOpen(null)} />
                            : <LinkForm lang={lang} form={f.form} onDone={finish} onCancel={() => setOpen(null)} />}
                        </td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={current.page} total={current.total} pageSize={current.page_size}
                 onPage={page => setApplied(a => ({ ...a, page }))} />
        </>
      )}
    </div>
  );
}

// ── Brouillons à relire ───────────────────────────────────────────

function DraftCard({ draft, onDone }) {
  const { t } = useLanguage();
  const p = draft.proposal ?? {};
  const [lemma, setLemma] = useState(p.lemma ?? '');
  const [pos, setPos] = useState(p.pos ?? 'noun');
  const [gender, setGender] = useState(p.gender ?? '');
  const [defs, setDefs] = useState((p.definitions ?? []).join('\n'));
  const [features, setFeatures] = useState((p.features ?? []).join(', '));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const act = async (fn, message) => {
    setBusy(true); setError(null);
    try { await fn(); onDone(message); } catch (err) { setError(errorOf(err, t)); setBusy(false); }
  };

  return (
    <article className="adm-panel adm-dict-draft" data-confidence={p.confidence}>
      <div className="adm-set-head">
        <h3 className="adm-h3 adm-dict-form">{draft.form}</h3>
        <span className="adm-dict-confidence" data-level={p.confidence}>
          {t('adm_dict_confidence', { level: t(`adm_dict_conf_${p.confidence ?? 'low'}`) })}
        </span>
      </div>
      {p.notes && <p className="st-note" data-tone="warn"><strong>{t('adm_dict_ai_notes')}</strong> {p.notes}</p>}
      <div className="adm-filters">
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_lemma')}</span>
          <input className="adm-input adm-input--sm" value={lemma} onChange={e => setLemma(e.target.value)} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_pos')}</span>
          <PosSelect value={pos} onChange={setPos} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_gender')}</span>
          <GenderSelect value={gender} onChange={setGender} /></label>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_features')}</span>
          <input className="adm-input adm-input--sm" value={features} placeholder={t('adm_dict_features_ph')}
                 onChange={e => setFeatures(e.target.value)} /></label>
      </div>
      <label className="adm-field"><span className="adm-field-label">{t('adm_dict_definitions')}</span>
        <textarea className="adm-input adm-dict-textarea" rows={3} value={defs} onChange={e => setDefs(e.target.value)} /></label>
      <label className="adm-field"><span className="adm-field-label">{t('adm_reason_ph_short')}</span>
        <input className="adm-input" value={note} onChange={e => setNote(e.target.value)} /></label>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      <div className="adm-actions">
        <RetroButton variant="primary" disabled={busy || !lemma.trim() || lines(defs).length === 0}
                     onClick={() => act(() => approveDraft(draft.id, {
                       lemma: lemma.trim(), pos, gender: gender || null, definitions: lines(defs),
                       features: list(features), note: note.trim() || null,
                     }), t('adm_dict_approved', { form: draft.form }))}>
          {t('adm_dict_approve')}
        </RetroButton>
        <RetroButton variant="danger" disabled={busy}
                     onClick={() => act(() => rejectDraft(draft.id, note.trim() || null), t('adm_dict_rejected', { form: draft.form }))}>
          {t('adm_dict_reject')}
        </RetroButton>
      </div>
      {draft.model && <p className="adm-hint">{t('adm_dict_by_model', { model: draft.model })}</p>}
    </article>
  );
}

function DraftsView({ lang }) {
  const { t, language } = useLanguage();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const requestKey = `${status}-${page}-${reloadKey}`;
  useEffect(() => {
    let cancelled = false;
    listDrafts(lang, status, page)
      .then(d => { if (!cancelled) { setError(null); setData({ ...d, requestKey }); } })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [lang, status, page, reloadKey, requestKey, t]);
  const shown = data?.requestKey === requestKey ? data : null;

  return (
    <div className="adm-stack">
      <AiNotice />
      <Seg label={t('adm_dict_draft')} value={status} onChange={s => { setStatus(s); setPage(1); setNotice(null); }}
           options={DRAFT_STATUSES.map(s => ({ v: s, l: t(`adm_dict_dstatus_${s}`) }))} />
      <Notes error={error} notice={notice} />
      {!shown && !error && <div className="adm-loading"><Spinner size={18} /></div>}
      {shown && shown.drafts.length === 0 && <p className="adm-empty">{t('adm_dict_no_drafts')}</p>}
      {shown && status === 'pending' && shown.drafts.map(d => (
        <DraftCard key={d.id} draft={d} onDone={(m) => { setNotice(m); setReloadKey(k => k + 1); }} />
      ))}
      {shown && status !== 'pending' && shown.drafts.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead><tr><th>{t('adm_dict_form')}</th><th>{t('adm_dict_lemma')}</th>
              <th>{t('adm_dict_change_who')}</th><th>{t('adm_dict_change_why')}</th><th>{t('adm_dict_change_when')}</th></tr></thead>
            <tbody>
              {shown.drafts.map(d => (
                <tr key={d.id}>
                  <td className="adm-dict-form">{d.form}</td>
                  <td>{d.proposal?.lemma ?? '—'}</td>
                  <td>{d.reviewed_by ?? '—'}</td>
                  <td className="adm-muted">{d.review_note || '—'}</td>
                  <td className="adm-muted">{formatDate(d.reviewed_at ?? d.created_at, language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown && <Pager page={shown.page} total={shown.total} pageSize={shown.page_size} onPage={setPage} />}
    </div>
  );
}

// ── Fiche ─────────────────────────────────────────────────────────

function LemmaEditor({ lang, id, onBack }) {
  const { t, language } = useLanguage();
  const label = useLabels();
  const [sheet, setSheet] = useState(null);
  const [senses, setSenses] = useState([]);
  const [gender, setGender] = useState('');
  const [prons, setProns] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback((d) => {
    setSheet(d);
    setSenses(d.senses.filter(s => s.status === 'published').map(s => ({ id: s.id, definition: s.definition, origin: s.origin })));
    setGender(d.gender ?? '');
    setProns((d.pronunciations ?? []).join(', '));
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAdminLemma(lang, id).then(d => { if (!cancelled) load(d); })
      .catch(err => { if (!cancelled) setError(errorOf(err, t)); });
    return () => { cancelled = true; };
  }, [lang, id, load, t]);

  const move = (i, delta) => setSenses(list => {
    const next = [...list]; const j = i + delta;
    if (j < 0 || j >= next.length) return list;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const save = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const d = await updateLemma(lang, id, {
        gender: gender || null,
        senses: senses.filter(s => s.definition.trim()).map(s => ({ ...(s.id ? { id: s.id } : {}), definition: s.definition.trim() })),
        pronunciations: list(prons),
        reason: reason.trim() || null,
      });
      const full = await getAdminLemma(lang, id);
      load({ ...d, ...full }); setReason(''); setNotice(t('adm_dict_saved'));
    } catch (err) { setError(errorOf(err, t)); } finally { setBusy(false); }
  };

  if (error && !sheet) return <Notes error={error} />;
  if (!sheet) return <div className="adm-loading"><Spinner size={18} /></div>;
  return (
    <div className="adm-stack">
      <button type="button" className="adm-back" onClick={onBack}>← {t('adm_dict_back_search')}</button>
      <div className="adm-set-head">
        <h3 className="adm-h3">{sheet.lemma} <span className="adm-muted">· {label.pos(sheet.pos)}</span></h3>
        <span className="adm-hint">{t(`adm_dict_status_${sheet.status}`)}</span>
      </div>
      <Notes error={error} notice={notice} />
      <section className="adm-panel">
        <h3 className="adm-h3">{t('adm_dict_senses')}</h3>
        <ol className="adm-dict-senses">
          {senses.map((s, i) => (
            <li key={s.id ?? `new-${i}`}>
              <textarea className="adm-input adm-dict-textarea" rows={2} value={s.definition} aria-label={t('adm_dict_sense_n', { n: i + 1 })}
                        onChange={e => setSenses(list => list.map((x, k) => (k === i ? { ...x, definition: e.target.value } : x)))} />
              <div className="adm-actions adm-dict-row-actions">
                <button type="button" className="adm-opt" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('adm_dict_up')}>↑</button>
                <button type="button" className="adm-opt" disabled={i === senses.length - 1} onClick={() => move(i, 1)} aria-label={t('adm_dict_down')}>↓</button>
                <button type="button" className="adm-opt" onClick={() => setSenses(list => list.filter((_, k) => k !== i))}>{t('adm_dict_remove')}</button>
                {s.origin && s.origin !== 'import' && <span className="adm-hint">{t(`adm_dict_origin_${s.origin}`)}</span>}
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="adm-link" onClick={() => setSenses(list => [...list, { id: null, definition: '' }])}>
          + {t('adm_dict_add_sense')}
        </button>
        <div className="adm-filters">
          <label className="adm-field"><span className="adm-field-label">{t('adm_dict_gender')}</span>
            <GenderSelect value={gender} onChange={setGender} /></label>
          <label className="adm-field adm-field--grow"><span className="adm-field-label">{t('adm_dict_prons')}</span>
            <input className="adm-input" value={prons} onChange={e => setProns(e.target.value)} placeholder="/ʃa/" /></label>
        </div>
        <label className="adm-field"><span className="adm-field-label">{t('adm_dict_reason')}</span>
          <input className="adm-input" value={reason} onChange={e => setReason(e.target.value)} /></label>
        <p className="adm-hint">{t('adm_dict_protect_hint')}</p>
        <div className="adm-actions">
          <RetroButton variant="primary" disabled={busy || senses.every(s => !s.definition.trim())} onClick={save}>{t('adm_save')}</RetroButton>
        </div>
      </section>
      <div className="adm-two">
        <section className="adm-panel">
          <h3 className="adm-h3">{t('adm_dict_linked_forms')}</h3>
          <p className="adm-dict-forms">
            {sheet.forms.length === 0 ? '—' : sheet.forms.map(f => (
              <span key={f.form} className="adm-dict-chip" data-manual={f.method === 'manual' || undefined}
                    title={t('adm_dict_method', { method: f.method })}>{f.form}</span>
            ))}
          </p>
        </section>
        <section className="adm-panel">
          <h3 className="adm-h3">{t('adm_dict_history')}</h3>
          {sheet.history.length === 0 ? <p className="adm-empty">{t('adm_dict_no_changes')}</p> : (
            <ul className="adm-log">
              {sheet.history.map(h => (
                <li key={h.id} className="adm-log-row">
                  <span>{h.author}</span>
                  <span className="adm-muted"> · {formatDate(h.created_at, language)}{h.reason ? ` · ${h.reason}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function LemmaView({ lang, openId, onOpen }) {
  const { t } = useLanguage();
  const label = useLabels();
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);

  if (openId) return <LemmaEditor key={`${lang}-${openId}`} lang={lang} id={openId} onBack={() => onOpen(null)} />;

  const search = async (e) => {
    e.preventDefault();
    if (!q.trim()) return;
    setError(null);
    try { setResults((await findLemmas(lang, q.trim())).lemmas); } catch (err) { setError(errorOf(err, t)); }
  };

  return (
    <div className="adm-stack">
      <form className="adm-filters" onSubmit={search}>
        <label className="adm-field adm-field--grow"><span className="adm-field-label">{t('adm_dict_find_lemma')}</span>
          <input className="adm-input" value={q} onChange={e => setQ(e.target.value)} /></label>
        <RetroButton type="submit">{t('adm_dict_search')}</RetroButton>
      </form>
      {error && <p className="st-note" data-tone="error" role="alert">{error}</p>}
      {results && results.length === 0 && <p className="adm-empty">{t('adm_dict_no_lemma')}</p>}
      {results && results.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table adm-table--rows">
            <thead><tr><th>{t('adm_dict_lemma')}</th><th>{t('adm_dict_pos')}</th><th>{t('adm_dict_version_status')}</th></tr></thead>
            <tbody>
              {results.map(l => (
                <tr key={l.id} onClick={() => onOpen(l.id)}>
                  <td><button type="button" className="adm-link" onClick={() => onOpen(l.id)}>{l.lemma}</button></td>
                  <td>{label.pos(l.pos)}</td>
                  <td className="adm-muted">{t(`adm_dict_status_${l.status}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Section ───────────────────────────────────────────────────────

export default function AdminDictionaries() {
  const { t, language } = useLanguage();
  const [lang, setLang] = useState(LANGS.includes(language) ? language : 'fr');
  const [view, setView] = useState('report');
  const [lemmaId, setLemmaId] = useState(null);

  const openLemma = (id) => { setLemmaId(id); setView('lemma'); };

  return (
    <div className="adm-stack">
      <div className="adm-toolbar">
        <span className="adm-toolbar-label">{t('adm_dict_language')}</span>
        <Seg label={t('adm_dict_language')} value={lang} onChange={l => { setLang(l); setLemmaId(null); }}
             options={LANGS.map(l => ({ v: l, l: l === 'fr' ? 'Français' : 'English' }))} />
      </div>
      <div className="adm-toolbar" role="tablist" aria-label={t('adm_nav_dictionaries')}>
        {VIEWS.map(v => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className="adm-dict-tab"
                  onClick={() => { setView(v); if (v !== 'lemma') setLemmaId(null); }}>
            {t(`adm_dict_view_${v}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" key={`${lang}-${view}`}>
        {view === 'report' && <ReportView lang={lang} onOpenLemma={openLemma} />}
        {view === 'orphans' && <OrphansView lang={lang} onDrafts={() => setView('drafts')} />}
        {view === 'drafts' && <DraftsView lang={lang} />}
        {view === 'lemma' && <LemmaView lang={lang} openId={lemmaId} onOpen={setLemmaId} />}
      </div>
    </div>
  );
}
