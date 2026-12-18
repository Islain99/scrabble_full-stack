// src/components/ScorePanel.jsx
import React from 'react';
import PropTypes from 'prop-types';
import { useTutorialRef } from '../context/TutorialContext';
import { useLanguage } from '../context/LanguageContext';
import { CountUp } from './ui/Motion';

// compact : version resserrée (écran de jeu ordinateur / tablette, où tout doit tenir sans défilement)
const ScorePanel = ({ players, currentPlayerId, localUserId = null, compact = false }) => {
  const panelRef = useTutorialRef('score-panel');
  const { t } = useLanguage();

  if (!players || players.length === 0) {
    return (
      <div style={{ padding: '1.2rem', border: '2px solid var(--tobacco)', borderRadius: '10px', color: 'var(--text-muted)', textAlign: 'center', fontFamily: "'Libre Baskerville', serif", fontStyle: 'italic', fontSize: '1rem' }}>
        {t('sp_empty')}
      </div>
    );
  }

  return (
    <div ref={panelRef} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-muted)', borderRadius: '18px', overflow: 'hidden', boxShadow: '0 12px 32px -16px color-mix(in srgb, var(--shadow-card) 40%, transparent)', transition: 'background 0.25s, border-color 0.25s' }}>
      {/* Header */}
      <div style={{ background: 'var(--bg-invert)', color: 'var(--text-invert)', padding: compact ? '7px 14px' : '10px 18px', display: 'flex', alignItems: 'baseline', gap: '12px' }}>
        <span style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: compact ? '0.95rem' : '1.1rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
          {t('sp_title')}
        </span>
        <span style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.7rem', color: 'var(--gold)', letterSpacing: '0.1em' }}>
          {t('sp_in_progress')}
        </span>
      </div>

      {/* Players */}
      <div style={{ padding: compact ? '8px' : '10px' }}>
        {players.map((player, idx) => {
          const isActive = player.id === currentPlayerId;
          const isLocal  = localUserId && player.userId === localUserId;

          return (
            <div key={player.id} style={{
              display: 'flex',
              alignItems: 'center',
              padding: compact ? '7px 12px' : '12px 14px',
              marginBottom: idx < players.length - 1 ? '6px' : 0,
              background: isActive ? 'var(--bg-invert)' : 'var(--bg-card-alt)',
              borderRadius: '10px',
              border: `2px solid ${isActive ? 'var(--gold)' : 'transparent'}`,
              transition: 'all 0.2s',
              boxShadow: isActive ? '0 3px 0 var(--tobacco)' : 'none',
            }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: isActive ? 'var(--gold)' : 'var(--text-muted)', marginRight: '12px', flexShrink: 0, boxShadow: isActive ? '0 0 8px var(--gold)' : 'none' }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '1rem', fontWeight: isActive ? 700 : 400, color: isActive ? 'var(--text-invert)' : 'var(--text-secondary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {player.name}
                </span>
                {isLocal && (
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.65rem', color: 'var(--tobacco)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>{t('sp_you')}</span>
                )}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <span style={{ fontFamily: "'DM Mono', monospace", fontSize: compact ? '1.3rem' : '1.6rem', fontWeight: 500, color: isActive ? 'var(--gold)' : 'var(--text-muted)', letterSpacing: '-0.02em' }}>
                  <CountUp value={player.score} />
                </span>
                <span style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.65rem', color: isActive ? 'var(--border-gold-dk)' : 'var(--text-muted)', display: 'block', textAlign: 'right', letterSpacing: '0.05em' }}>
                  {t('common_pts')}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {!compact && <div style={{ borderTop: '1px solid var(--border-gold)', padding: '8px 14px', fontFamily: "'DM Mono', monospace", fontSize: '0.68rem', color: 'var(--text-muted)', letterSpacing: '0.08em', textTransform: 'uppercase', textAlign: 'center' }}>
        {t('sp_active_player')}
      </div>}
    </div>
  );
};

ScorePanel.propTypes = {
  players: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
    name: PropTypes.string.isRequired,
    score: PropTypes.number.isRequired,
    rack: PropTypes.array.isRequired,
  })).isRequired,
  currentPlayerId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  localUserId: PropTypes.string,
  compact: PropTypes.bool,
};

export default ScorePanel;
