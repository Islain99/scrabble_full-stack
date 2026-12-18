// src/components/Board.jsx
import React, { useState, useCallback, useMemo } from 'react';
import { useTutorialRef } from '../context/TutorialContext';
import { useLanguage } from '../context/LanguageContext';
import { BONUS_MAP } from '../data/constants';
import { ConfettiBurst } from './ui/Motion';

const BONUS_STYLES = {
  TM:      { bg: 'var(--bonus-tm)',    label: '3M', text: 'var(--bonus-tm-text)' },
  DM:      { bg: 'var(--bonus-dm)',    label: '2M', text: 'var(--bonus-dm-text)' },
  TL:      { bg: 'var(--bonus-tl)',    label: '3L', text: 'var(--bonus-tl-text)' },
  DL:      { bg: 'var(--bonus-dl)',    label: '2L', text: 'var(--bonus-dl-text)' },
  START:   { bg: 'var(--bonus-start)', label: '◆',  text: 'var(--bonus-start-text)' },
  DEFAULT: { bg: null, label: '', text: '' },
};

// Plateau sur téléphone : bordure et ombre allégées, pas de rivets
const COMPACT_BOARD_STYLE = {
  maxWidth: '100%',
  padding: '3px',
  borderWidth: '2px',
  borderRadius: '4px',
  boxShadow: '3px 3px 0 var(--board-shadow)',
};

// Case bonus d'une case du plateau ; la disposition vient de BONUS_MAP (miroir du backend)
const getBonus = (r, c) => {
  if (r === 7 && c === 7) return 'START';
  return BONUS_MAP[`${r}-${c}`] || 'DEFAULT';
};

// highlight : cases du dernier coup joué ([[r, c], …]), mises en évidence
// fit : le parent fixe la taille du plateau (écran de jeu plein écran) ; sinon il se limite à la hauteur de la fenêtre
// myTurn : le joueur local a la main (un bandeau « À toi de jouer » tombe quand il la reprend)
const Board = ({ gameState, placements, onDropTile, onMoveTile, onReturnTile, onCellPress, canPress = false, compact = false, fit = false, highlight = null, myTurn = null }) => {
  const [hoverCell, setHoverCell] = useState(null);
  const [dragSource, setDragSource] = useState(null);
  const boardRef       = useTutorialRef('board');
  const boardCenterRef = useTutorialRef('board-center');
  const { t } = useLanguage();

  const grid = gameState?.board?.grid ?? null;
  const tempMap = useMemo(() => {
    const map = {};
    if (grid && placements) placements.forEach(p => { map[`${p.r}-${p.c}`] = p; });
    return map;
  }, [grid, placements]);

  // Cases du dernier coup → leur rang dans le coup (chute des tuiles en cascade)
  const highlightOrder = useMemo(
    () => new Map((highlight ?? []).map(([r, c], i) => [`${r}-${c}`, i])),
    [highlight]
  );

  // Effets du dernier coup (score qui jaillit, bingo) : seulement pour les coups
  // joués pendant que le plateau est affiché, pas pour celui trouvé à l'ouverture.
  const movesLen = gameState?.moves?.length ?? null;
  const [seenLen, setSeenLen] = useState(movesLen);
  if (seenLen === null && movesLen !== null) setSeenLen(movesLen);
  const lastMove = gameState?.moves?.at?.(-1);
  const moveFx = movesLen !== null && seenLen !== null && movesLen > seenLen
    && lastMove?.kind === 'play' && Array.isArray(lastMove.cells) && lastMove.cells.length > 0
    ? {
        key: movesLen,
        score: lastMove.score ?? 0,
        bingo: lastMove.cells.length === 7,
        x: `${((lastMove.cells.reduce((a, [, c]) => a + c, 0) / lastMove.cells.length) + 0.5) / 15 * 100}%`,
        y: `${((lastMove.cells.reduce((a, [r]) => a + r, 0) / lastMove.cells.length) + 0.5) / 15 * 100}%`,
      }
    : null;

  // Bandeau « À toi de jouer » quand la main revient au joueur local
  const [prevMyTurn, setPrevMyTurn] = useState(myTurn);
  const [turnBanner, setTurnBanner] = useState(0);
  if (myTurn !== prevMyTurn) {
    setPrevMyTurn(myTurn);
    if (myTurn && prevMyTurn === false) setTurnBanner(n => n + 1);
  }

  const handleDragOver = useCallback((e, r, c) => {
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setHoverCell(`${r}-${c}`);
  }, []);

  const handleDragLeave = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setHoverCell(null);
  }, []);

  const handleDrop = useCallback((e, r, c) => {
    e.preventDefault(); setHoverCell(null); setDragSource(null);
    if (!grid || grid[r][c] !== null || tempMap[`${r}-${c}`]) return;
    let info; try { info = JSON.parse(e.dataTransfer.getData('application/json')); } catch { return; }
    if (info.source === 'board') { onMoveTile(info.fromR, info.fromC, r, c); }
    else { if (info.rackIndex === undefined) return; onDropTile(info.rackIndex, r, c); }
  }, [grid, tempMap, onDropTile, onMoveTile]);

  const handleBoardDragEnd = useCallback(() => { setHoverCell(null); setDragSource(null); }, []);

  const handleBoardTileDragStart = useCallback((e, r, c) => {
    const placement = tempMap[`${r}-${c}`];
    if (!placement) return;
    e.dataTransfer.setData('application/json', JSON.stringify({ source: 'board', fromR: r, fromC: c, letter: placement.letter }));
    e.dataTransfer.effectAllowed = 'move';
    setDragSource({ type: 'board', fromR: r, fromC: c });
  }, [tempMap]);

  if (!gameState || !grid) return (
    <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '1.4rem', color: 'var(--olive)', padding: '3rem', textAlign: 'center' }}>
      {t('board_loading')}
    </div>
  );

  const tempGrid = grid.map(row => [...row]);
  placements.forEach(p => {
    // Joker posé ce tour-ci : on affiche la lettre choisie (p.letter, en minuscule)
    tempGrid[p.r][p.c] = p.originalTile?.letter === '*'
      ? { letter: p.letter.toUpperCase(), score: 0, is_joker: true }
      : p.originalTile;
  });

  return (
    <div
      ref={boardRef}
      className={compact ? 'board board--compact' : 'board'}
      style={{ width: '100%', maxWidth: fit ? '100%' : 'min(100%, calc(100vh - 160px))', aspectRatio: '1/1', background: 'var(--board-bg)', borderRadius: '6px', padding: 'clamp(6px, 1.5%, 14px)', boxShadow: '6px 6px 0 var(--board-shadow)', border: '3px solid var(--board-border)', position: 'relative', userSelect: 'none', boxSizing: 'border-box', margin: '0 auto', ...(compact ? COMPACT_BOARD_STYLE : null) }}
      onDragEnd={handleBoardDragEnd}
    >
      {!compact && [{ top:'5px',left:'5px'},{top:'5px',right:'5px'},{bottom:'5px',left:'5px'},{bottom:'5px',right:'5px'}].map((pos,i) => (
        <div key={i} style={{ position:'absolute', width:'16px', height:'16px', background:'var(--board-rivet)', borderRadius:'50%', boxShadow:'2px 2px 0 var(--board-shadow)', zIndex:2, ...pos }} />
      ))}

      <div style={{ display:'grid', gridTemplateColumns:'repeat(15,1fr)', gridTemplateRows:'repeat(15,1fr)', gap:'1px', backgroundColor:'var(--board-grid-bg)', width:'100%', height:'100%' }}>
        {tempGrid.map((row, r) => row.map((tile, c) => {
          const bonusKey = getBonus(r, c);
          const bonus    = BONUS_STYLES[bonusKey];
          const cellKey  = `${r}-${c}`;
          const isTemp   = !!tempMap[cellKey];
          const isPerm   = grid[r][c] !== null;
          const isHovered = hoverCell === cellKey;
          const isDraggingFrom = dragSource?.type==='board' && dragSource.fromR===r && dragSource.fromC===c;
          const isPressable = canPress && !tile;

          let cellBg;
          if (tile)                      cellBg = 'transparent';
          else if (isHovered && !isPerm) cellBg = 'var(--board-cell-hover)';
          else if (bonus.bg)             cellBg = bonus.bg;
          else                           cellBg = 'var(--board-cell-empty)';

          // Attributs data-tutorial pour le tutoriel
          const tutorialAttr = {};
          const cellRef = (r === 7 && c === 7) ? boardCenterRef : undefined;
          if (r === 7 && c === 7)  tutorialAttr['data-tutorial'] = 'board-center';
          if (r === 0 && c === 0)  tutorialAttr['data-tutorial'] = 'board-bonus';

          return (
            <div
              key={cellKey}
              ref={cellRef}
              {...tutorialAttr}
              style={{ display:'flex', justifyContent:'center', alignItems:'center', backgroundColor:cellBg, borderRadius:'1px', transition:'background 0.08s', position:'relative', outline: isHovered&&!isPerm&&!isTemp?'2px solid color-mix(in srgb, var(--gold) 80%, transparent)':'none', outlineOffset:'-1px', opacity:isDraggingFrom?0.35:1, overflow:'hidden' }}
              className={isPressable ? 'board-cell-pressable' : undefined}
              onDragOver={(e) => handleDragOver(e, r, c)}
              onDragLeave={handleDragLeave}
              onDrop={(e) => handleDrop(e, r, c)}
              onClick={!tile && onCellPress ? () => onCellPress(r, c) : undefined}
            >
              {tile ? (
                <TileBoardCell tile={tile} isTemp={isTemp} isLast={!isTemp && highlightOrder.has(cellKey)} order={highlightOrder.get(cellKey) ?? 0} count={highlightOrder.size} r={r} c={c} onReturnTile={onReturnTile} onDragStart={handleBoardTileDragStart} />
              ) : (
                bonus.label && (
                  <span className="bc-bonus" style={{ fontSize:'clamp(0.4rem,1.1vw,0.65rem)', fontWeight:700, color:bonus.text, fontFamily:"'DM Mono', monospace", textAlign:'center', lineHeight:1, letterSpacing:'-0.02em', pointerEvents:'none' }}>
                    {bonus.label}
                  </span>
                )
              )}
            </div>
          );
        }))}
      </div>

      {/* Effets : score du dernier coup, bingo, bandeau du tour (styles/motion.css) */}
      <div className="fx-layer" aria-hidden="true">
        {moveFx && (
          <React.Fragment key={`move-${moveFx.key}`}>
            {moveFx.bingo && <ConfettiBurst x={moveFx.x} y={moveFx.y} burstKey={moveFx.key} spread={compact ? 90 : 150} />}
            <span className={moveFx.bingo ? 'fx-score fx-score--bingo' : 'fx-score'} style={{ left: moveFx.x, top: moveFx.y }}>
              {moveFx.bingo ? `${t('fx_bingo')} +${moveFx.score}` : `+${moveFx.score}`}
            </span>
          </React.Fragment>
        )}
        {turnBanner > 0 && <span key={`turn-${turnBanner}`} className="fx-banner">{t('fx_your_turn')}</span>}
      </div>
    </div>
  );
};

const TileBoardCell = ({ tile, isTemp, isLast, order = 0, count = 1, r, c, onReturnTile, onDragStart }) => {
  const { t } = useLanguage();
  const [isOver, setIsOver] = useState(false);

  if (isTemp) {
    return (
      <div
        draggable onDragStart={(e) => onDragStart(e, r, c)}
        onClick={() => onReturnTile(r, c)}
        onMouseEnter={() => setIsOver(true)} onMouseLeave={() => setIsOver(false)}
        title={t('board_temp_tile_title')}
        className="bt-temp-in"
        style={{ width:'100%', height:'100%', display:'flex', flexDirection:'column', justifyContent:'center', alignItems:'center', position:'relative', background: isOver ? 'var(--tile-temp-shadow)' : 'var(--tile-temp-bg)', border:'2px solid var(--tile-temp-border)', boxShadow:'2px 2px 0 var(--tile-temp-shadow)', cursor:'grab', borderRadius:'2px', transition:'background 0.1s, transform 0.1s', transform: isOver ? 'scale(1.05)' : 'none' }}
      >
        <span className="bt-letter" style={{ fontSize:'clamp(0.7rem,1.8vw,1.1rem)', fontWeight:700, color:'var(--tile-temp-text)', fontFamily:"'Playfair Display', Georgia, serif", lineHeight:1, pointerEvents:'none' }}>
          {tile.letter === '*' ? '★' : tile.letter}
        </span>
        {tile.is_joker && <JokerMark />}
        {tile.score > 0 && (
          <span className="bt-score" style={{ position:'absolute', bottom:'2px', right:'3px', fontSize:'clamp(0.35rem,0.8vw,0.5rem)', color:'var(--tile-temp-text)', fontFamily:"'DM Mono', monospace", lineHeight:1, pointerEvents:'none', opacity:0.8 }}>
            {tile.score}
          </span>
        )}
        {isOver && (
          <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', background:'rgba(0,0,0,0.1)', borderRadius:'2px', pointerEvents:'none' }}>
            <span style={{ fontSize:'clamp(0.5rem,1.2vw,0.8rem)', color:'var(--tile-temp-text)' }}>↩</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={isLast ? 'bt-last bt-fresh' : undefined}
      style={{ '--i': order, '--n': count, width:'100%', height:'100%', display:'flex', flexDirection:'column', justifyContent:'center', alignItems:'center', position:'relative', background: (tile.is_joker||tile.letter==='*')?'var(--tile-joker-bg)':'var(--tile-bg)', border:`2px solid ${isLast ? 'var(--gold)' : (tile.is_joker||tile.letter==='*')?'var(--tile-joker-border)':'var(--tile-border)'}`, boxShadow: isLast ? 'inset 0 0 0 1px var(--gold), 2px 2px 0 var(--tile-shadow)' : '2px 2px 0 var(--tile-shadow)', borderRadius:'2px' }}
    >
      <span className="bt-letter" style={{ fontSize:'clamp(0.7rem,1.8vw,1.1rem)', fontWeight:700, color:'var(--tile-text)', fontFamily:"'Playfair Display', Georgia, serif", lineHeight:1 }}>
        {tile.letter === '*' ? '★' : tile.letter}
      </span>
      {tile.is_joker && <JokerMark />}
        {tile.score > 0 && (
        <span className="bt-score" style={{ position:'absolute', bottom:'2px', right:'3px', fontSize:'clamp(0.35rem,0.8vw,0.5rem)', color:'var(--tile-score)', fontFamily:"'DM Mono', monospace", lineHeight:1 }}>
          {tile.score}
        </span>
      )}
    </div>
  );
};

// Petit ★ en coin : la tuile est un joker (0 point)
const JokerMark = () => (
  <span
    aria-label="joker"
    className="bt-score"
    style={{ position:'absolute', bottom:'1px', right:'2px', fontSize:'clamp(0.35rem,0.8vw,0.5rem)', color:'var(--tile-score)', lineHeight:1, pointerEvents:'none' }}
  >
    ★
  </span>
);

export default Board;
