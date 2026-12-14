// src/components/GamePanel.jsx
//
// Panneau de l'écran de jeu ordinateur / tablette, partagé par le solo et le
// multijoueur (styles/game.css) :
//   GameStatus  : à qui de jouer, sac, minuteur, outils (historique, pause, aide…)
//   ScoreSheet  : la feuille de marque
//   WordPreview : le mot en cours et ses points (ou la consigne du moment)
//   PanelLegend : les cases bonus, en bas du panneau

import React from 'react';
import PropTypes from 'prop-types';
import { useLanguage } from '../context/LanguageContext';
import { useTutorialRef } from '../context/TutorialContext';

// ── GameStatus ────────────────────────────────────────────────────

export function GameStatus({ mine, thinking = false, playerName, bag = null, language = null, timer = null, tools = null }) {
  const { t, tp } = useLanguage();
  let label;
  if (thinking)  label = t('mg_ai_thinking', { name: playerName });
  else if (mine) label = t('gs_your_turn');
  else           label = t('gs_turn_of', { name: playerName });

  return (
    <div className="gs">
      <div className="gs-row">
        <p className={`gs-turn${mine ? ' gs-turn--mine' : ''}`} aria-live="polite">
          <span className={`gs-dot${thinking ? ' gs-dot--busy' : ''}`} aria-hidden="true" />
          <span className="gs-turn-text">{label}</span>
        </p>
        {tools && <div className="gs-tools" role="group" aria-label={t('gs_tools')}>{tools}</div>}
      </div>
      {bag !== null && (
        <p className="gs-bag">
          <span className="gs-bag-tile" aria-hidden="true">{bag}</span>
          <span>{bag > 0 ? tp('gs_bag', bag) : t('gs_bag_empty')}</span>
          {language && <span className="gs-lang" title={t('mg_bag')}>{language}</span>}
        </p>
      )}
      {timer && <div className="gs-timer">{timer}</div>}
    </div>
  );
}

GameStatus.propTypes = {
  mine: PropTypes.bool,
  thinking: PropTypes.bool,
  playerName: PropTypes.string,
  bag: PropTypes.number,
  language: PropTypes.string,
  timer: PropTypes.node,
  tools: PropTypes.node,
};

// ── ScoreSheet ────────────────────────────────────────────────────

export function ScoreSheet({ players, currentPlayerId, selfId = null }) {
  const ref = useTutorialRef('score-panel');
  const { t } = useLanguage();
  const best = Math.max(...players.map(p => p.score));
  const leaders = players.filter(p => p.score === best).length;

  return (
    <div ref={ref} className="ss" data-tutorial="score-panel">
      <h2 className="ss-title">{t('gs_scores')}</h2>
      <ol className="ss-list">
        {players.map(p => {
          const active = p.id === currentPlayerId;
          const self = selfId !== null && p.id === selfId;
          const lead = best > 0 && leaders === 1 && p.score === best;
          return (
            <li key={p.id} className={`ss-row${active ? ' ss-row--active' : ''}`} aria-current={active ? 'true' : undefined}>
              <span className="ss-name">
                <span className="ss-name-text">{p.name}</span>
                {self && <span className="ss-tag">{t('gs_you')}</span>}
                {lead && <span className="ss-tag ss-tag--lead">{t('gs_lead')}</span>}
              </span>
              <span className="ss-score">{p.score}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

ScoreSheet.propTypes = {
  players: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
    name: PropTypes.string.isRequired,
    score: PropTypes.number.isRequired,
  })).isRequired,
  currentPlayerId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  selfId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
};

// ── WordPreview ───────────────────────────────────────────────────
// Toujours présent (ancre du tutoriel) : le mot en cours et ses points, ou
// la consigne du moment quand rien n'est posé.

export const WordPreview = React.forwardRef(function WordPreview({ count, score = null, message }, ref) {
  const { t, tp } = useLanguage();
  const showWord = count > 0;
  return (
    <div ref={ref} className={`wp${showWord ? ' wp--word' : ''}`} data-tutorial="score-preview" aria-live="polite">
      {showWord ? (
        <>
          <span className="wp-text">
            <span className="wp-label">{t('ga_current_word')}</span>
            <span className="wp-count">{tp('game_tile', count)}</span>
          </span>
          {score !== null && <span className="wp-score">+{score}</span>}
        </>
      ) : (
        <span className="wp-hint">{message}</span>
      )}
    </div>
  );
});

WordPreview.propTypes = {
  count: PropTypes.number.isRequired,
  score: PropTypes.number,
  message: PropTypes.node,
};

// ── PanelLegend ───────────────────────────────────────────────────

const BONUSES = [
  { label: 'TM', cls: 'tm', key: 'legend_tw' },
  { label: 'DM', cls: 'dm', key: 'legend_dw' },
  { label: 'TL', cls: 'tl', key: 'legend_tl' },
  { label: 'DL', cls: 'dl', key: 'legend_dl' },
];

export const PanelLegend = React.forwardRef(function PanelLegend(_props, ref) {
  const { t } = useLanguage();
  return (
    <ul ref={ref} className="pl" aria-label={t('ga_legend')}>
      {BONUSES.map(b => (
        <li key={b.label} className="pl-item" title={t(b.key)}>
          <span className={`pl-chip pl-chip--${b.cls}`} aria-hidden="true">{b.label}</span>
          <span className="pl-text">{t(b.key)}</span>
        </li>
      ))}
    </ul>
  );
});
