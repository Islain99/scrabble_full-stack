// src/pages/SettingsPage.jsx
import React, { useEffect, useState } from 'react';
import { useSettings }  from '../context/SettingsContext';
import { useTheme }     from '../context/ThemeContext';
import { useLanguage }  from '../context/LanguageContext';
import { useAuth }      from '../context/AuthContext';
import { LANGUAGES }    from '../i18n/translations';
import { Card, PageHeader, MonoLabel, RetroButton, Spinner, ScrollFade } from '../components/ui';
import { Row, Toggle, SectionTitle } from '../components/settings/SettingsParts';
import NotificationsCard from '../components/settings/NotificationsCard';
import AccountCard from '../components/settings/AccountCard';
import PrivacyCard from '../components/settings/PrivacyCard';
import PalettePicker from '../components/settings/PalettePicker';
import { Managed, RowList } from '../components/settings/Managed';
import { useAppConfig } from '../context/AppConfigContext';
import { choosable } from '../utils/appConfig';

// ── Composants internes ───────────────────────────────────────────

/** Groupe de chips sélectionnables */
const ChipGroup = ({ options, value, onChange }) => (
  <div className="st-chips">
    {options.map(opt => {
      const key = opt.value ?? opt.key;
      return (
        <button key={key} type="button" className="st-chip" aria-pressed={key === value} onClick={() => onChange(key)}>
          {opt.emoji && <span aria-hidden="true">{opt.emoji}</span>}
          {opt.short ?? opt.label}
        </button>
      );
    })}
  </div>
);

// ── Tableau de bord : sections et adresse ─────────────────────────
// #/settings            vue d'ensemble (réglages en cours, en un coup d'œil)
// #/settings?s=game     une section (apparence, partie, affichage, …)

const SECTION_ICONS = {
  overview: '◧', appearance: '◐', game: '♟', display: '◉',
  behavior: '⚙', notifications: '✦', privacy: '§', account: '☺',
};

function readSection() {
  const query = (window.location.hash || '').split('?')[1] ?? '';
  return new URLSearchParams(query).get('s') || 'overview';
}

function useSettingsSection() {
  const [section, setSection] = useState(readSection);
  useEffect(() => {
    const onHash = () => setSection(readSection());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return section;
}

const sectionHref = (id) => (id === 'overview' ? '#/settings' : `#/settings?s=${id}`);

/** Tuile de la vue d'ensemble : un réglage en cours, un clic mène à sa section. */
function SettingTile({ label, value, icon, href, index, edit }) {
  return (
    <a className="st-tile fx-rise" href={href} style={{ '--i': index }}>
      <span className="st-tile-label">{label}</span>
      <span className="st-tile-value">
        {icon && <span className="st-tile-icon" aria-hidden="true">{icon}</span>}
        <span>{value}</span>
      </span>
      <span className="st-tile-edit">{edit} →</span>
    </a>
  );
}

// ── Page principale ───────────────────────────────────────────────

// Badge d'état de synchronisation des préférences (défini hors de la page :
// un composant créé pendant le rendu serait recréé, et remonté, à chaque fois)
function SyncBadge({ syncing, lastSynced, label }) {
  return (
    <div style={{
      display:    'inline-flex',
      alignItems: 'center',
      gap:        '6px',
      marginTop:  '8px',
      padding:    '4px 10px',
      background: syncing
        ? 'var(--bg-card-alt)'
        : lastSynced
          ? 'color-mix(in srgb, var(--olive) 12%, transparent)'
          : 'var(--bg-card-alt)',
      border: `1px solid ${
        syncing   ? 'var(--border-muted)' :
        lastSynced ? 'var(--olive)'       :
                     'var(--border-muted)'
      }`,
      borderRadius: '10px',
    }}>
      {syncing && <Spinner size={10} />}
      <MonoLabel color={lastSynced && !syncing ? 'var(--olive)' : 'var(--text-muted)'}>
        {label}
      </MonoLabel>
    </div>
  );
}

export default function SettingsPage() {
  const {
    settings, update, updateMany, reset,
    TURN_OPTIONS, DIFFICULTY_META,
    syncing, lastSynced, currentUid,
  } = useSettings();

  const { user } = useAuth();
  const { preference, setTheme, THEMES, palette } = useTheme();
  const requested = useSettingsSection();
  const { language, setLanguage, availableLanguages, t } = useLanguage();
  const { policy, isHidden, isLocked } = useAppConfig();
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Lot A2 : réglage masqué → ligne absente ; verrouillé → visible, grisé, « fixé »
  const shown = (key) => !isHidden(key);

  // ── Options traduites (seulement celles que l'administrateur propose) ──

  const themeOptions = [
    { value: 'light',  emoji: '☀️', label: t('theme_light')  },
    { value: 'dark',   emoji: '🌙', label: t('theme_dark')   },
    { value: 'system', emoji: '⚙️', label: t('theme_system') },
  ].filter(o => THEMES.includes(o.value));

  const langOptions = LANGUAGES.filter(l => availableLanguages.includes(l.value)).map(l => ({
    value: l.value,
    label: l.label,
    emoji: l.emoji,
  }));

  // Difficultés avec labels/descs traduits
  const allowedDiffs = choosable(policy, 'difficulty', Object.keys(DIFFICULTY_META));
  const diffOptions = Object.entries(DIFFICULTY_META).filter(([key]) => allowedDiffs.includes(key)).map(([key, meta]) => ({
    key,
    emoji: meta.emoji,
    label: t(`diff_${key}_label`),
    desc:  t(`diff_${key}_desc`),
  }));

  // Durées de tour traduites
  const turnKeys = ['turn_unlimited', 'turn_1min', 'turn_2min', 'turn_3min', 'turn_5min'];
  const turnValues = [0, 60, 120, 180, 300];
  const allowedTurns = choosable(policy, 'turnDuration', turnValues);
  const turnOptions = TURN_OPTIONS.map((o, i) => ({
    value: o.value,
    label: t(turnKeys[i]),
    short: i === 0 ? '∞' : `${turnValues[i] / 60} min`,
  })).filter(o => allowedTurns.includes(o.value));

  // Interrupteurs des sections Affichage et Comportement
  const toggleRow = (key, label) => shown(key) && (
    <Row key={key} label={t(label)} desc={t(`${label}_desc`)}>
      <Managed locked={isLocked(key)}>
        <Toggle value={settings[key]} onChange={v => update(key, v)} label={t(label)} />
      </Managed>
    </Row>
  );
  const displayRows = [
    toggleRow('showScorePreview', 'row_score_preview'),
    toggleRow('showRemainingTiles', 'row_remaining_tiles'),
    toggleRow('showBonusLabels', 'row_bonus_labels'),
    // Animations : complètes, réduites (fondus seulement) ou aucune
    shown('animationsEnabled') && (
      <Row key="motion" label={t('row_animations')} desc={t('row_animations_desc')}>
        <Managed locked={isLocked('animationsEnabled')}>
          <ChipGroup
            options={['full', 'reduced', 'none'].map(v => ({ value: v, label: t(`motion_${v}`) }))}
            value={settings.animationsEnabled === false ? 'none' : (settings.motionLevel ?? 'full')}
            onChange={v => updateMany({ motionLevel: v, animationsEnabled: v !== 'none' })}
          />
        </Managed>
      </Row>
    ),
  ].filter(Boolean);
  const behaviorRows = [
    toggleRow('autoSortRack', 'row_auto_sort'),
    toggleRow('confirmValidation', 'row_confirm_validation'),
  ].filter(Boolean);
  const showAppearance = ['themeMode', 'colorPalette', 'language'].some(shown);
  const showGame = ['difficulty', 'turnDuration'].some(shown);

  // ── Badge de synchronisation ──────────────────────────────────

  const syncLabel = syncing
    ? t('sync_syncing')
    : lastSynced
      ? `${t('sync_saved')} ${lastSynced.toLocaleTimeString(language === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}`
      : currentUid
        ? t('sync_not_synced')
        : t('sync_guest');

  // ── Sections disponibles (selon la politique de l'administrateur) ──

  const sections = [
    'overview',
    showAppearance && 'appearance',
    showGame && 'game',
    displayRows.length > 0 && 'display',
    behaviorRows.length > 0 && 'behavior',
    user && 'notifications',
    user && 'privacy',
    'account',
  ].filter(Boolean);
  const section = sections.includes(requested) ? requested : 'overview';
  const sectionLabel = (id) => (id === 'overview' ? t('st_overview') : t(`section_${id}`));

  // ── Valeurs affichées dans la vue d'ensemble ─────────────────

  const motionValue = settings.animationsEnabled === false ? 'none' : (settings.motionLevel ?? 'full');
  const currentTheme = themeOptions.find(o => o.value === preference);
  const currentLang = langOptions.find(o => o.value === language);
  const currentDiff = diffOptions.find(d => d.key === settings.difficulty);
  const currentTurn = turnOptions.find(o => o.value === settings.turnDuration);
  const tiles = [
    shown('themeMode') && currentTheme && { k: 'theme', s: 'appearance', label: t('row_theme'), icon: currentTheme.emoji, value: currentTheme.label },
    shown('colorPalette') && { k: 'palette', s: 'appearance', label: t('row_palette'), icon: '◆', value: t(`palette_${palette}`) },
    shown('language') && currentLang && { k: 'lang', s: 'appearance', label: t('row_language'), icon: currentLang.emoji, value: currentLang.label },
    shown('difficulty') && currentDiff && { k: 'diff', s: 'game', label: t('row_difficulty'), icon: currentDiff.emoji, value: currentDiff.label },
    shown('turnDuration') && currentTurn && { k: 'turn', s: 'game', label: t('row_turn_duration'), icon: '⏱', value: currentTurn.label },
    shown('animationsEnabled') && { k: 'motion', s: 'display', label: t('row_animations'), icon: '✧', value: t(`motion_${motionValue}`) },
  ].filter(Boolean);

  const sectionCard = (emoji, id, rows) => (
    <Card>
      <Card.Header>
        <SectionTitle emoji={emoji} label={t(`section_${id}`)} />
      </Card.Header>
      <Card.Body style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <RowList>{rows}</RowList>
      </Card.Body>
    </Card>
  );

  // ── Contenu de la section ouverte ────────────────────────────

  let body = null;
  if (section === 'overview') {
    body = (
      <div className="st-stack">
        <div className="st-tiles">
          {tiles.map((tile, i) => (
            <SettingTile key={tile.k} index={i} href={sectionHref(tile.s)} label={tile.label}
                         icon={tile.icon} value={tile.value} edit={t('st_edit')} />
          ))}
        </div>

        <h3 className="st-h3">{t('st_sections')}</h3>
        <div className="st-shortcuts">
          {sections.filter(id => id !== 'overview').map((id, i) => (
            <a key={id} href={sectionHref(id)} className="st-shortcut fx-rise" style={{ '--i': i + tiles.length }}>
              <span className="st-shortcut-icon" aria-hidden="true">{SECTION_ICONS[id]}</span>
              <span className="st-shortcut-name">{sectionLabel(id)}</span>
              <span className="st-shortcut-go" aria-hidden="true">→</span>
            </a>
          ))}
        </div>

        {/* ── Réinitialiser ──────────────────────────────── */}
        <div className="st-reset">
          {showResetConfirm ? (
            <>
              <MonoLabel>{t('confirm_reset')}</MonoLabel>
              <RetroButton variant="default" onClick={() => setShowResetConfirm(false)}>
                {t('btn_cancel')}
              </RetroButton>
              <RetroButton variant="danger" onClick={() => { reset(); setShowResetConfirm(false); }}>
                {t('btn_confirm_reset')}
              </RetroButton>
            </>
          ) : (
            <RetroButton variant="default" onClick={() => setShowResetConfirm(true)}>
              {t('btn_reset')}
            </RetroButton>
          )}
        </div>
      </div>
    );
  } else if (section === 'appearance') {
    body = (
      <Card>
        <Card.Header>
          <SectionTitle emoji="🎨" label={t('section_appearance')} />
        </Card.Header>
        <Card.Body style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <RowList>
            {shown('themeMode') && (
              <Row key="theme" label={t('row_theme')} desc={t('row_theme_desc')}>
                <Managed locked={isLocked('themeMode')}>
                  <ChipGroup options={themeOptions} value={preference} onChange={setTheme} />
                </Managed>
              </Row>
            )}
            {shown('colorPalette') && (
              <div key="palette" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <Row label={t('row_palette')} desc={t('row_palette_desc')} />
                <Managed locked={isLocked('colorPalette')}>
                  <PalettePicker />
                </Managed>
              </div>
            )}
            {shown('language') && (
              <Row key="language" label={t('row_language')} desc={t('row_language_desc')}>
                <Managed locked={isLocked('language')}>
                  <ChipGroup options={langOptions} value={language} onChange={setLanguage} />
                </Managed>
              </Row>
            )}
          </RowList>
        </Card.Body>
      </Card>
    );
  } else if (section === 'game') {
    body = (
      <Card>
        <Card.Header>
          <SectionTitle emoji="🎮" label={t('section_game')} />
        </Card.Header>
        <Card.Body style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <RowList>
            {shown('difficulty') && (
              <Row key="difficulty" label={t('row_difficulty')} desc={t('row_difficulty_desc')}>
                <Managed locked={isLocked('difficulty')}>
                  <div className="st-diffs">
                    {diffOptions.map(d => {
                      const active = d.key === settings.difficulty;
                      return (
                        <button key={d.key} type="button" className="st-diff" aria-pressed={active}
                                onClick={() => update('difficulty', d.key)}>
                          <span className="st-diff-emoji" aria-hidden="true">{d.emoji}</span>
                          <span className="st-diff-text">
                            <span className="st-diff-name">{d.label}</span>
                            <span className="st-diff-desc">{d.desc}</span>
                          </span>
                          {active && <span className="st-diff-check" aria-hidden="true">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </Managed>
              </Row>
            )}
            {shown('turnDuration') && (
              <Row key="turn" label={t('row_turn_duration')} desc={t('row_turn_duration_desc')}>
                <Managed locked={isLocked('turnDuration')}>
                  <ChipGroup
                    options={turnOptions}
                    value={settings.turnDuration}
                    onChange={v => update('turnDuration', v)}
                  />
                </Managed>
              </Row>
            )}
          </RowList>
        </Card.Body>
      </Card>
    );
  } else if (section === 'display') {
    body = sectionCard('👁️', 'display', displayRows);
  } else if (section === 'behavior') {
    body = sectionCard('⚙️', 'behavior', behaviorRows);
  } else if (section === 'notifications') {
    body = <NotificationsCard settings={settings} update={update} />;
  } else if (section === 'privacy') {
    body = <PrivacyCard />;
  } else {
    body = <AccountCard />;
  }

  // ── Render ────────────────────────────────────────────────────

  return (
    <div className="s-page">
      <div className="st-page">

        <PageHeader
          title={t('settings_title')}
          subtitle={t('settings_subtitle')}
        >
          <SyncBadge syncing={syncing} lastSynced={lastSynced} label={syncLabel} />
        </PageHeader>

        <div className="st-layout">
          <ScrollFade className="st-nav-wrap" as="nav" innerClassName="st-nav"
                      innerProps={{ 'aria-label': t('settings_title') }}
                      prevLabel={t('nav_scroll_prev')} nextLabel={t('nav_scroll_next')} deps={[sections.length]}>
            {sections.map(id => (
              <a key={id} href={sectionHref(id)} className="st-nav-link"
                 aria-current={id === section ? 'page' : undefined}>
                <span className="st-nav-icon" aria-hidden="true">{SECTION_ICONS[id]}</span>
                <span>{sectionLabel(id)}</span>
              </a>
            ))}
          </ScrollFade>

          <section className="st-content" aria-label={sectionLabel(section)}>
            {/* Les sections ont déjà leur titre dans le bandeau de leur carte */}
            {section === 'overview' && <h2 className="st-section-title">{sectionLabel(section)}</h2>}
            <div key={section} className="st-panel">{body}</div>
          </section>
        </div>
      </div>
    </div>
  );
}
