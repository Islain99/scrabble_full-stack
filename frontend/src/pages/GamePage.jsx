// src/pages/GamePage.jsx
import React from 'react';
import { useAuth }      from '../context/AuthContext';
import { useSettings }  from '../context/SettingsContext';
import { useLanguage }  from '../context/LanguageContext';
import { useGameLogic } from '../hooks/useGameLogic';

import Board       from '../components/Board';
import TileRack    from '../components/TileRack';
import ScorePanel  from '../components/ScorePanel';
import RetroButton from '../components/ui/RetroButton';
import { ConfirmDialog } from '../components/ui/Modal';
import { useToast } from '../hooks/useToast';
import { Toast }   from '../components/Toast';
import { useTutorialContext, useTutorialRef } from '../context/TutorialContext';
import TutorialOverlay       from '../components/TutorialOverlay';
import TutorialButton        from '../components/TutorialButton';
import JokerPicker           from '../components/JokerPicker';
import TurnTimer             from '../components/TurnTimer';
import { useIsMobile }       from '../hooks/useViewport';
import {
  MobileGameLayout, ScoreStrip, MobileRack, ActionButton, PlayButton, MoreMenu, StatusLine,
} from '../components/mobile/MobileGame';
import { outcomeFor } from '../utils/gameResult';
import DesktopGameLayout from '../components/DesktopGameLayout';
import { GameStatus, ScoreSheet, WordPreview, PanelLegend } from '../components/GamePanel';
import MoveHistory, { HistoryButton } from '../components/MoveHistory';
import { lastPlayedCells } from '../utils/gameState';
import { setPresenceActivity } from '../utils/presence';
import { GAME_LANGUAGES, languageTag, languageName } from '../utils/gameLanguage';
import { useAppConfig } from '../context/AppConfigContext';
import { useEconomy } from '../context/EconomyContext';
import { getHint } from '../api/economyService';
import { checkWord } from '../api/gameService';
import WordChecker, { WordCheckerButton } from '../components/WordChecker';
import { choosable } from '../utils/appConfig';
import { BrandMark, BrandMasthead } from '../components/ui/BrandLogo';
import { ConfettiBurst, FloatingDiamonds } from '../components/ui/Motion';

// ── Pause ─────────────────────────────────────────────────────────

const formatTime = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** Bouton rond ⏸ / ▶, à côté du bouton « ? » du tutoriel. */
function PauseButton({ paused, onToggle, t }) {
  return (
    <button
      type="button"
      className="pause-btn"
      onClick={onToggle}
      aria-pressed={paused}
      aria-label={paused ? t('pause_resume') : t('game_pause')}
      title={paused ? t('pause_resume') : t('game_pause')}
    >
      <span aria-hidden="true">{paused ? '▶' : '❚❚'}</span>
    </button>
  );
}

/** Écran de jeu flouté pendant la pause ; le minuteur et l'IA sont arrêtés. */
function PauseOverlay({ onResume, timerOn, remaining, t }) {
  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onResume(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onResume]);

  return (
    <div className="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
      <div className="pause-card">
        <div className="pause-icon" aria-hidden="true">❚❚</div>
        <h2 id="pause-title">{t('pause_title')}</h2>
        <p>{timerOn ? t('pause_desc_timer', { time: formatTime(remaining) }) : t('pause_desc')}</p>
        <RetroButton variant="primary" fullWidth onClick={onResume}>
          ▶ {t('pause_resume')}
        </RetroButton>
      </div>
    </div>
  );
}

// ── AbandonModal ──────────────────────────────────────────────────

function AbandonModal({ onConfirm, onCancel, t }) {
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(30,26,18,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,padding: '1rem',}}
      onClick={onCancel}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ background: 'var(--bg-page)', border: '3px solid var(--brick)', borderRadius: '10px', padding: '2rem 2.4rem', maxWidth: '420px', width: '100%', boxShadow: '0 18px 40px -18px color-mix(in srgb, var(--brick) 55%, transparent)', textAlign: 'center',}}
      >
        <div style={{ fontSize: '2.5rem', marginBottom: '12px' }}>🏳️</div>
        <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.6rem', fontWeight: 900, color: 'var(--brick)', margin: '0 0 8px', letterSpacing: '-0.02em',}}>
          {t('game_abandon_title')}
        </h2>
        <p style={{ fontFamily: "'Libre Baskerville', serif", fontSize: '0.95rem', color: 'var(--text-secondary)', fontStyle: 'italic', margin: '0 0 20px',}}>
          {t('game_abandon_desc')}
        </p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
          <RetroButton variant="default" onClick={onCancel}>
            {t('btn_cancel')}
          </RetroButton>
          <RetroButton variant="danger" onClick={onConfirm}>
            {t('game_abandon_confirm')}
          </RetroButton>
        </div>
      </div>
    </div>
  );
}

// ── Langue de la partie ───────────────────────────────────────────
// Lot A2 : seules les langues que l'administrateur propose ; une seule
// (ou réglage masqué) → pas de sélecteur.
function GameLanguagePicker({ value, onChange, t }) {
  const { policy } = useAppConfig();
  if (policy?.gameLanguage?.mode === 'hidden') return null;
  const allowed = choosable(policy, 'gameLanguage', GAME_LANGUAGES.map(l => l.value));
  const options = GAME_LANGUAGES.filter(l => allowed.includes(l.value));
  if (options.length < 2) return null;
  return (
    <div className="gl-field" role="radiogroup" aria-label={t('gl_label')}>
      <div className="gl-label">{t('gl_label')}</div>
      <div className="rr-chips">
        {options.map(opt => (
          <button
            key={opt.value}
            type="button"
            role="radio"
            lang={opt.value}
            aria-checked={value === opt.value}
            className="rr-chip"
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <div className="gl-hint">{t('gl_hint')}</div>
    </div>
  );
}

// ── GamePage ──────────────────────────────────────────────────────

export default function GamePage() {
  const { isAuthenticated, user } = useAuth();
  const { settings, update: updateSetting, DIFFICULTY_META } = useSettings();
  const { t, tp }              = useLanguage();
  const { toasts, dismissToast, addToast } = useToast();
  // Avant : seul addToast était passé → partie au nom de « Joueur » et
  // statistiques jamais enregistrées (isAuthenticated restait indéfini).
  const game = useGameLogic({
    isAuthenticated,
    user,
    autoSortRack: settings.autoSortRack,
    turnDuration: settings.turnDuration,
    addToast,
  });
  const isMobile = useIsMobile();

  // ── Indice (lot A3) ───────────────────────────────────────────
  const economy = useEconomy();
  const hintRules = economy.rules;
  const hintAvailable = isAuthenticated && hintRules?.enabled !== false;
  const hintPrice = hintRules?.hint_price ?? 0;
  const [hintBusy, setHintBusy] = React.useState(false);
  const hintLabel = hintPrice ? t('hint_btn_price', { price: hintPrice }) : t('hint_btn_free');
  const handleHint = async () => {
    if (!game.gameId || hintBusy) return;
    setHintBusy(true);
    try {
      const res = await getHint(game.gameId, game.activePlayerId);
      economy.setCredits(res.credits);
      if (!res.hint) {
        addToast(t('hint_none'), 'info');
        return;
      }
      const placed = game.applySuggestion(res.hint.placements);
      const cost = res.charged ? t('hint_cost', { price: res.charged }) : '';
      const left = res.hints_left == null ? '' : t('hint_left', { count: res.hints_left });
      addToast(
        `${t(placed ? 'hint_placed' : 'hint_found', { word: res.hint.word, score: res.hint.score })}${cost}${left}`,
        'success',
      );
    } catch (err) {
      addToast(err?.response?.data?.detail || t('hint_error'), 'error');
    } finally {
      setHintBusy(false);
    }
  };

  // Fin de partie : le solde a pu changer (victoire) → portefeuille relu
  const soloFinished = game.gameState?.status === 'FINISHED';
  const { refreshWallet } = economy;
  React.useEffect(() => {
    if (!soloFinished || !isAuthenticated) return undefined;
    const id = setTimeout(refreshWallet, 2500);
    return () => clearTimeout(id);
  }, [soloFinished, isAuthenticated, refreshWallet]);

  // Présence (lot 4) : « en partie » pour les amis tant qu'une partie est en cours
  const soloPlaying = game.gameState?.status === 'ACTIVE';
  React.useEffect(() => {
    if (!soloPlaying) return undefined;
    setPresenceActivity('playing');
    return () => setPresenceActivity('online');
  }, [soloPlaying]);

  // Sélection « toucher une lettre, puis une case » (écrans tactiles)
  // La sélection est liée à l'état de partie courant : elle s'annule d'elle-même
  // quand le plateau change (coup joué, tour de l'IA) ou en mode échange.
  const [rackSelection, setRackSelection] = React.useState(null); // { index, state }
  const [showHistory, setShowHistory] = React.useState(false);
  const [showChecker, setShowChecker] = React.useState(false);   // vérificateur de mot
  const closeChecker = React.useCallback(() => setShowChecker(false), []);
  const [askPlay, setAskPlay] = React.useState(false);   // confirmation avant de valider (réglage)
  const closeHistory = React.useCallback(() => setShowHistory(false), []);
  const selectedRackIndex =
    rackSelection && rackSelection.state === game.gameState && !game.isSwapMode
      ? rackSelection.index
      : null;
  const handleSelectRackTile = (index) =>
    setRackSelection(selectedRackIndex === index ? null : { index, state: game.gameState });
  const handleCellPress = (r, c) => {
    if (selectedRackIndex === null) return;
    game.handleDropTile(selectedRackIndex, r, c);
    setRackSelection(null);
  };
  const { notifyGameState } = useTutorialContext();
  const scorePreviewRef = useTutorialRef('score-preview');
  const btnValidateRef  = useTutorialRef('btn-validate');
  const btnPassRef      = useTutorialRef('btn-pass');
  const legendRef       = useTutorialRef('board-legend');

    // ── Synchronisation état jeu → tutoriel ──────────────────
  const validatedTurnsRef = React.useRef(0);
  const prevPlayerIndexRef = React.useRef(null);

  const tutoGameState   = game.gameState;
  const tutoPlacedCount = game.placements.length;
  React.useEffect(() => {
    if (!tutoGameState || !tutoGameState.players?.length) return;

    const idx = tutoGameState.current_player_index;
    if (prevPlayerIndexRef.current !== null && prevPlayerIndexRef.current !== idx) {
      validatedTurnsRef.current += 1;
    }
    prevPlayerIndexRef.current = idx;

    notifyGameState({
      placementsCount: tutoPlacedCount,
      validatedTurns:  validatedTurnsRef.current,
    });
  }, [tutoGameState, tutoPlacedCount, notifyGameState]);
  
  // ── Écran de démarrage ────────────────────────────────────────
  if (!game.gameState || game.gameState.status === 'SETUP') {
    const meta = DIFFICULTY_META?.[settings.difficulty] ?? {
      label: settings.difficulty,
      emoji: '🎮',
      desc:  '',
    };

    return (
      <div className="screen-center" style={{ minHeight: '100vh', background: 'var(--bg-page)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', position: 'relative', overflow: 'hidden',}}>
        <FloatingDiamonds />
        <div className="screen-card fx-pop" style={{ position: 'relative', zIndex: 1, background: 'var(--bg-card)', border: '1px solid var(--border-muted)', borderRadius: '22px', padding: '3rem 2.5rem', maxWidth: '480px', width: '100%', boxShadow: 'var(--shadow-soft)', textAlign: 'center',}}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.6rem', color: 'var(--text-muted)', letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: '6px',}}>
            {t('start_edition')}
          </div>
          <BrandMasthead />
          <div style={{ height: '3px', background: 'var(--gold)', margin: '8px auto 12px', width: '60px',}} />
          <p style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.7rem', color: 'var(--text-muted)', letterSpacing: '0.1em', marginBottom: '2rem',}}>
            {t('start_subtitle')}
          </p>

          {/* Difficulté courante */}
          <div style={{ background: 'var(--bg-page-alt)', border: '1px solid var(--border-muted)', borderRadius: '10px', padding: '12px 16px', marginBottom: '1.5rem', textAlign: 'left',}}>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.6rem', color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: '6px',}}>
              {t('row_difficulty')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.4rem' }}>{meta.emoji}</span>
              <div>
                <div style={{ fontFamily: "'Playfair Display', serif", fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)',}}>
                  {t(`diff_${settings.difficulty}_label`)}
                </div>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.62rem', color: 'var(--text-muted)',}}>
                  {t(`diff_${settings.difficulty}_desc`)}
                </div>
              </div>
            </div>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.6rem', color: 'var(--text-muted)', marginTop: '8px',}}>
              {t('start_change_in')}{' '}
              <a href="#/settings" style={{ color: 'var(--tobacco)' }}>
                {t('nav_settings')}
              </a>
            </div>
          </div>

          {/* Langue de la partie : dictionnaire, sac et valeurs des lettres */}
          <GameLanguagePicker value={settings.gameLanguage ?? 'fr'} onChange={v => updateSetting('gameLanguage', v)} t={t} />

          {/* Partie non terminée : on propose de la reprendre */}
          {game.resumeOffer ? (() => {
            const gs    = game.resumeOffer.gameState;
            const human = gs.players.find(p => !p.is_ai);
            const ai    = gs.players.find(p => p.is_ai);
            const left  = game.resumeOffer.saved.remaining;
            return (
              <div className="resume-card">
                <div className="resume-title">{t('resume_title')}</div>
                <div className="resume-score">
                  <span>{human?.name}</span><b>{human?.score ?? 0}</b>
                  <span className="resume-dash">—</span>
                  <b>{ai?.score ?? 0}</b><span>{ai?.name}</span>
                </div>
                <div className="resume-meta">
                  {languageName(gs.language)} · {tp('resume_bag', gs.remaining_tiles?.length ?? 0)}
                  {settings.turnDuration > 0 && left > 0 && ` · ${t('resume_time_left', { time: formatTime(Math.min(left, settings.turnDuration)) })}`}
                </div>
                <RetroButton variant="primary" fullWidth onClick={game.resumeGame}>
                  ▶ {t('resume_btn')}
                </RetroButton>
                <RetroButton
                  variant="default"
                  fullWidth
                  disabled={game.isLoading}
                  onClick={() => game.startGame(settings.difficulty, settings.gameLanguage)}
                  style={{ marginTop: '12px' }}
                >
                  {game.isLoading ? t('start_loading') : t('resume_new')}
                </RetroButton>
                <div className="resume-hint">{t('resume_new_hint')}</div>
              </div>
            );
          })() : (
            <RetroButton
              variant="primary"
              fullWidth
              disabled={game.isLoading}
              onClick={() => game.startGame(settings.difficulty, settings.gameLanguage)}
            >
              {game.isLoading ? t('start_loading') : `▶ ${t('start_btn')}`}
            </RetroButton>
          )}
        </div>
      </div>
    );
  }

  const pauseButton  = <PauseButton paused={game.paused} onToggle={game.togglePause} t={t} />;
  const lastMove     = lastPlayedCells(game.gameState);
  const historyModal = (
    <MoveHistory
      open={showHistory}
      onClose={closeHistory}
      moves={game.gameState.moves}
      players={game.gameState.players}
      language={game.gameState.language}
    />
  );
  // Vérificateur de mot (payé en crédits) : chevalet du joueur humain, même pendant le tour de l'IA
  const humanPlayer = game.gameState.players.find(p => !p.is_ai);
  const humanRack = humanPlayer?.rack ?? [];
  const wordChecker = (
    <WordChecker
      open={showChecker}
      onClose={closeChecker}
      rack={humanRack}
      language={game.gameState.language}
      onCheck={(word) => checkWord(game.gameId, humanPlayer?.id, word)}
    />
  );
  const pauseOverlay = game.paused && (
    <PauseOverlay onResume={game.togglePause} timerOn={game.timerOn} remaining={game.turnRemaining} t={t} />
  );

  // ── Écran de fin ──────────────────────────────────────────────
  if (game.gameState.status === 'FINISHED') {
    const humanPlayer = game.gameState.players.find(p => !p.is_ai);
    const outcome     = outcomeFor(game.gameState, humanPlayer);
    const won         = outcome === 'win';
    const draw        = outcome === 'draw';

    return (
      <div className="screen-center" style={{ minHeight: 'calc(100vh - 60px)', background: 'var(--bg-page)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem',}}>
        <div className="screen-card fx-pop" style={{ position: 'relative', background:   'var(--bg-card)', border: '1px solid var(--border-muted)', borderRadius: '22px', padding:      '3rem', maxWidth:     '480px', width:        '100%', boxShadow:    'var(--shadow-soft)', textAlign:    'center',}}>
          {won && <div className="fx-end-burst" aria-hidden="true"><ConfettiBurst x="0" y="0" count={28} spread={170} /></div>}
          <div className="fx-pop" style={{ fontSize: '3rem', marginBottom: '12px', animationDelay: '.2s' }}>
            {won ? '🏆' : draw ? '🤝' : '🎩'}
          </div>
          <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '2rem', fontWeight: 900, color: won ? 'var(--olive)' : draw ? 'var(--gold)' : 'var(--brick)', margin: '0 0 6px', }}>
            {won ? t('game_win_title') : draw ? t('game_draw_title') : t('game_lose_title')}
          </h2>
          <p style={{ fontFamily: "'DM Mono', monospace", fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '2rem',}}>
            {draw ? t('game_draw_sentence') : `${game.gameState.winner_name} ${t('game_wins_sentence')}`}
          </p>

          <ScorePanel
            players={game.gameState.players}
            currentPlayerId={-1}
          />

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '2rem', }}>
            <RetroButton
              onClick={() => game.startGame(settings.difficulty, settings.gameLanguage)}
              variant="primary"
            >
              {t('game_replay')}
            </RetroButton>
            {isAuthenticated && (
              <RetroButton
                onClick={() => { window.location.hash = '#/profile'; }}
                variant="default"
              >
                {t('game_my_profile')}
              </RetroButton>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Valider le coup (avec confirmation si l'option est activée)
  const handleValidate = async () => {
    if (settings.confirmValidation && game.placements.length > 0) {
      setAskPlay(true);
      return;
    }
    await game.handleValidateWord();
  };
  const playConfirm = askPlay && (
    <ConfirmDialog
      icon="✓"
      title={`${t('game_confirm_play')} ?`}
      text={tp('game_tile', game.placements.length)}
      cancelLabel={t('btn_cancel')}
      confirmLabel={t('btn_validate')}
      onCancel={() => setAskPlay(false)}
      onConfirm={() => { setAskPlay(false); game.handleValidateWord(); }}
    />
  );

  // ── Écran de jeu : téléphone (portrait ou paysage) ────────────
  if (isMobile) {
    const players     = game.gameState.players;
    const activeIndex = game.gameState.current_player_index;
    const placed      = game.placements.length;
    const showPoints  = settings.showScorePreview && placed > 0;
    const busy        = game.isAITurn;

    let statusText;
    if (busy)                           statusText = t('mg_ai_thinking', { name: players[activeIndex]?.name ?? '' });
    else if (game.isSwapMode)           statusText = tp('game_swap_count', game.selectedTilesToSwap.length);
    else if (placed > 0)                statusText = tp('game_tile', placed);
    else if (selectedRackIndex !== null) statusText = t('mg_tap_square');
    else                                statusText = t('mg_tap_letter');

    return (
      <>
        <Toast toasts={toasts} onDismiss={dismissToast} />
        <JokerPicker open={!!game.pendingJoker} onPick={game.chooseJokerLetter} onCancel={game.cancelJoker} />
      {playConfirm}
        {playConfirm}
        <TutorialOverlay t={t} />

        <MobileGameLayout
          top={
            <ScoreStrip
              players={players}
              activeIndex={activeIndex}
              selfIndex={players.findIndex(p => !p.is_ai)}
              selfLabel={t('gs_you_cap')}
              bagCount={settings.showRemainingTiles ? (game.gameState.remaining_tiles?.length ?? 0) : null}
              bagLabel={`${t('mg_bag')} · ${languageTag(game.gameState.language)}`}
              extra={<>{pauseButton}<TutorialButton t={t} inline /></>}
              below={settings.turnDuration > 0 ? (
                <TurnTimer
                  duration={settings.turnDuration}
                  remaining={game.turnRemaining}
                  paused={game.paused}
                />
              ) : null}
            />
          }
          board={
            <Board
              compact
              gameState={game.gameState}
              placements={game.placements}
              onDropTile={game.handleDropTile}
              onMoveTile={game.handleMoveTile}
              onReturnTile={game.handleReturnTile}
              onCellPress={handleCellPress}
              canPress={selectedRackIndex !== null && !game.isSwapMode}
              highlight={lastMove}
              myTurn={!game.gameState.players[game.gameState.current_player_index]?.is_ai}
            />
          }
          status={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <StatusLine thinking={busy} points={showPoints ? game.previewScore : null} text={statusText} />
            </span>
          }
          dock={
            <>
              <MobileRack
                tiles={game.rackTilesForDisplay}
                mode={game.isSwapMode ? 'swap' : 'place'}
                disabled={busy}
                isPressed={(tile, i) => game.isSwapMode
                  ? game.selectedTilesToSwap.includes(tile.letter)
                  : selectedRackIndex === i}
                onPress={(tile, i) => game.isSwapMode
                  ? game.toggleTileForSwap(tile.letter)
                  : handleSelectRackTile(i)}
                labelFor={tile => tile.letter === '*' ? t('mg_joker') : `${tile.letter}, ${tile.score}`}
              />

              <div className="mg-actions">
                {game.isSwapMode ? (
                  <>
                    <ActionButton icon="✕" label={t('btn_cancel')} onClick={() => game.clearSwapMode()} />
                    <ActionButton
                      variant="wide"
                      icon="⇄"
                      label={`${t('btn_exchange')} (${game.selectedTilesToSwap.length})`}
                      disabled={game.selectedTilesToSwap.length === 0}
                      onClick={game.handleSwapTiles}
                    />
                  </>
                ) : (
                  <>
                    {placed > 0 ? (
                      <ActionButton icon="↺" label={t('mg_recall')} onClick={game.handleClearPlacements} />
                    ) : (
                      <ActionButton icon="→" label={t('btn_pass')} disabled={busy} onClick={game.handlePassTurn} buttonRef={btnPassRef} />
                    )}
                    <ActionButton icon="⇅" label={t('mg_shuffle')} disabled={busy || placed > 0} onClick={game.handleShuffleRack} />
                    <ActionButton icon="⇄" label={t('mg_swap')} disabled={busy || placed > 0} onClick={() => game.initSwapMode()} />
                    <MoreMenu
                      label={t('mg_more')}
                      items={[
                        { icon: '☰', label: t('mh_open'), onSelect: () => setShowHistory(true) },
                        ...(isAuthenticated
                          ? [{ icon: '🔎', label: t('wc_open'), onSelect: () => setShowChecker(true) }] : []),
                        ...(hintAvailable && placed === 0 && !busy && !hintBusy
                          ? [{ icon: '💡', label: hintLabel, onSelect: handleHint }] : []),
                        { icon: '✕', label: t('game_abandon'), danger: true, onSelect: () => game.setShowAbandonModal(true) },
                      ]}
                    />
                    <PlayButton
                      label={t('mg_play')}
                      points={showPoints ? game.previewScore : null}
                      disabled={placed === 0 || busy}
                      onClick={handleValidate}
                      buttonRef={btnValidateRef}
                    />
                  </>
                )}
              </div>
            </>
          }
        />

        {game.showAbandonModal && (
          <AbandonModal
            onConfirm={game.handleAbandonConfirm}
            onCancel={() => game.setShowAbandonModal(false)}
            t={t}
          />
        )}
        {historyModal}
        {wordChecker}
        {pauseOverlay}
      </>
    );
  }

  // ── Écran de jeu : ordinateur et tablette ─────────────────────
  // Tout tient dans la fenêtre, sans défilement (styles/game.css) :
  //   - paysage : plateau + chevalet à gauche, panneau de la partie à droite ;
  //   - portrait (tablette verticale) : plateau en haut, panneau dessous.
  const currentPlayer = game.gameState.players[game.gameState.current_player_index];
  const humanId = game.gameState.players.find(p => !p.is_ai)?.id ?? null;
  const placed = game.placements.length;
  const busyTurn = game.isAITurn;

  return (
    <DesktopGameLayout>
      {pauseOverlay}
      {historyModal}
      {wordChecker}

      <Toast toasts={toasts} onDismiss={dismissToast} />
      <JokerPicker open={!!game.pendingJoker} onPick={game.chooseJokerLetter} onCancel={game.cancelJoker} />
      {playConfirm}
      <TutorialOverlay t={t} />

      <div className="dg-main">

        {/* ── Plateau + chevalet ────────────────────────────── */}
        <div className="dg-play">
          <div className="dg-board" data-tutorial="board">
            <Board
              fit
              gameState={game.gameState}
              placements={game.placements}
              onDropTile={game.handleDropTile}
              onMoveTile={game.handleMoveTile}
              onReturnTile={game.handleReturnTile}
              onCellPress={handleCellPress}
              canPress={selectedRackIndex !== null && !game.isSwapMode}
              highlight={lastMove}
              myTurn={!game.gameState.players[game.gameState.current_player_index]?.is_ai}
            />
          </div>
          <div className="dg-rack" data-tutorial="tile-rack">
            <TileRack
              tiles={game.rackTilesForDisplay}
              playerId={game.activePlayerId}
              onTileClick={game.isSwapMode ? game.toggleTileForSwap : undefined}
              selectedTiles={game.selectedTilesToSwap}
              selectedIndex={selectedRackIndex}
              onSelectTile={handleSelectRackTile}
            />
          </div>
        </div>

        {/* ── Panneau de la partie ──────────────────────────── */}
        <aside className="game-sidebar dg-side">
          <GameStatus
            mine={!busyTurn}
            thinking={busyTurn}
            playerName={currentPlayer?.name}
            bag={settings.showRemainingTiles ? (game.gameState.remaining_tiles?.length ?? 0) : null}
            language={languageTag(game.gameState.language)}
            timer={settings.turnDuration > 0 && (
              <TurnTimer duration={settings.turnDuration} remaining={game.turnRemaining ?? settings.turnDuration} paused={game.paused} />
            )}
            tools={<><HistoryButton onClick={() => setShowHistory(true)} />{pauseButton}<TutorialButton t={t} inline /></>}
          />

          <ScoreSheet players={game.gameState.players} currentPlayerId={game.activePlayerId} selfId={humanId} />

          <section className="ga" aria-label={t('ga_actions')}>
            <WordPreview
              ref={scorePreviewRef}
              count={game.isSwapMode ? 0 : placed}
              score={settings.showScorePreview ? game.previewScore : null}
              message={game.isSwapMode
                ? (game.selectedTilesToSwap.length ? tp('game_swap_count', game.selectedTilesToSwap.length) : t('game_swap_hint'))
                : t('game_drag_hint')}
            />

            {game.isSwapMode ? (
              <div className="ga-stack">
                <button type="button" className="ga-play ga-play--swap"
                  disabled={game.selectedTilesToSwap.length === 0 || placed > 0}
                  onClick={game.handleSwapTiles}>
                  ⇄ {game.selectedTilesToSwap.length
                    ? tp('ga_exchange_confirm', game.selectedTilesToSwap.length)
                    : t('ga_exchange')}
                </button>
                <button type="button" className="ga-btn" onClick={() => game.clearSwapMode()}>
                  {t('game_swap_cancel')}
                </button>
              </div>
            ) : (
              <>
                <span ref={btnValidateRef} data-tutorial="btn-validate" style={{ display: 'contents' }}>
                  <button type="button" className="ga-play"
                    disabled={placed === 0 || busyTurn}
                    onClick={handleValidate}>
                    ✓ {t('ga_play')}
                  </button>
                </span>
                <div className="ga-row">
                  <span ref={btnPassRef} data-tutorial="btn-pass" style={{ display: 'contents' }}>
                    <button type="button" className="ga-btn" disabled={placed > 0 || busyTurn} onClick={game.handlePassTurn}>
                      <span className="ga-ico" aria-hidden="true">→</span>{t('btn_pass')}
                    </button>
                  </span>
                  <button type="button" className="ga-btn" disabled={placed > 0 || busyTurn} onClick={game.handleShuffleRack}>
                    <span className="ga-ico" aria-hidden="true">⇅</span>{t('ga_shuffle')}
                  </button>
                  <button type="button" className="ga-btn" disabled={placed > 0 || busyTurn} onClick={() => game.initSwapMode()}>
                    <span className="ga-ico" aria-hidden="true">⇄</span>{t('ga_exchange')}
                  </button>
                </div>
                {hintAvailable && (
                  <button type="button" className="ga-hint"
                    disabled={hintBusy || placed > 0 || busyTurn}
                    onClick={handleHint} title={t('hint_title')}>
                    <span aria-hidden="true">💡</span> {hintBusy ? t('hint_busy') : hintLabel}
                  </button>
                )}
                {isAuthenticated && <WordCheckerButton onClick={() => setShowChecker(true)} />}
              </>
            )}
          </section>

          <div className="dg-foot">
            <PanelLegend ref={legendRef} />
            <button type="button" className="ga-resign" onClick={() => game.setShowAbandonModal(true)}>
              {t('game_abandon')}
            </button>
          </div>
        </aside>
      </div>

      {/* Modal abandon */}
      {game.showAbandonModal && (
        <AbandonModal
          onConfirm={game.handleAbandonConfirm}
          onCancel={() => game.setShowAbandonModal(false)}
          t={t}
        />
      )}
    </DesktopGameLayout>
  );
}
