import React, { useContext, useMemo, useState, useEffect, useRef } from 'react';
import Card from './Card.jsx';
import HandInfo from './HandInfo.jsx';
import TimerRing from './TimerRing.jsx';
import GameContext from '../context/GameContext';
import { IconCrown, IconX } from './icons.jsx';
import Avatar from './Avatar.jsx';

function formatChips(amount) {
  if (amount >= 1000000) return (amount / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (amount >= 1000) return (amount / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  return amount.toString();
}

const PlayerSeat = React.memo(function PlayerSeat({ p, idx, pos, layout }) {
  const {
    gameState,
    playerId,
    isAdmin,
    currentPlayer,
    sendWs,
    cardBack,
    showHandInfo,
    activePlayersList,
    getTimerColor,
    turnRemainingSec,
    turnTotal = 20,
    turnBank = false,
    turnCurrentPlayerId,
    winnerIds,
    speechBubbles,
    sbId,
    bbId,
  } = useContext(GameContext);

  const cardRef = useRef(null);
  const [cardSize, setCardSize] = useState({ width: 200, height: 200 });

  useEffect(() => {
    if (!cardRef.current) return;
    const observer = new ResizeObserver(() => {
      if (cardRef.current) {
        const { width, height } = cardRef.current.getBoundingClientRect();
        setCardSize({ width, height });
      }
    });
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [gameState]);

  const isActive = gameState ? gameState.currentPlayerId === p.id : false;
  const isWinner = winnerIds && winnerIds.includes(p.id);
  const isSelf = p.id === playerId;
  const isReady = p.ready && !gameState?.firstHandStarted && !gameState?.handInProgress;
  const isTimerActive = turnCurrentPlayerId === p.id && turnRemainingSec > 0 && gameState?.handInProgress && !gameState?.winner;
  const showdownActive = p.revealed && !p.folded;
  const isSB = sbId === p.id;
  const isBB = bbId === p.id;

  const knownOpponentHands = useMemo(() => {
    if (!showdownActive) return null;
    return activePlayersList
      .filter(ap => ap.id !== p.id && !ap.folded && ap.revealed)
      .map(ap => ap.holeCards);
  }, [showdownActive, activePlayersList, p.id]);

  const opponentsCount = useMemo(() => {
    return knownOpponentHands
      ? knownOpponentHands.length
      : activePlayersList.filter(ap => ap.id !== playerId && !ap.folded).length;
  }, [knownOpponentHands, activePlayersList, playerId]);

  if (!pos) return null;

  const lastActionType = p.lastAction?.type;
  const actionLabel = lastActionType
    ? `${lastActionType.toUpperCase()}${p.lastAction.amount > 0 ? ` ${formatChips(p.lastAction.amount)}` : ''}`
    : null;
  const actionColor =
    lastActionType === 'fold' ? '#f08080'
    : lastActionType === 'check' ? '#9aa5b5'
    : lastActionType === 'call' ? 'var(--text-primary)'
    : lastActionType === 'raise' ? '#f5a860'
    : lastActionType === 'allin' ? '#ff6b6b'
    : 'var(--text-muted)';

  return (
    <div
      className="absolute transition-all duration-300 flex items-center"
      style={{ left: pos.x, top: pos.y, transform: 'translate(-50%, -50%)' }}
    >
      <div className="relative">
        {isWinner && (
          <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap z-30 pointer-events-none">
            <div className={`font-black drop-shadow-lg winner-themed ${layout?.mobile ? 'text-sm' : 'text-2xl'}`} style={{ color: 'var(--winner-text)' }}>
              VENCEDOR
            </div>
          </div>
        )}
        {speechBubbles
          .filter(b => b.playerId === p.id)
          .map(bubble => (
            <div
              key={bubble.id}
              className="absolute -top-20 left-1/2 -translate-x-1/2 z-[999]"
            >
              <div
                className="text-xs px-3 py-1.5 rounded-2xl shadow-xl max-w-[180px] break-words text-center"
                style={{ background: 'var(--panel-bg)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}
              >
                {bubble.text}
              </div>
            </div>
          ))}
        <div
          className={`seat2 ${layout?.mobile ? 'seat2--mobile compact-cards' : ''} ${p.folded ? 'seat2--folded' : ''}`}
          style={layout?.mobile ? { '--seat-w': `${layout.seatW}px`, '--card-w': `${layout.cardW}px`, '--card-h': `${layout.cardH}px` } : undefined}
          data-testid={`seat-${p.id}`}
        >
          <div className="seat2-chair" aria-hidden="true" />
          <span className={`seat2-avatar ${isSelf ? 'seat2-avatar--self' : ''}`}>
            <Avatar
              kind={p.avatar}
              size={layout?.mobile ? 58 : 72}
              mood={isWinner ? 'win' : p.folded ? 'fold' : p.isAllIn ? 'allin' : (isActive && gameState?.handInProgress && !gameState?.winner) ? 'turn' : 'idle'}
              delay={(String(p.id).charCodeAt(0) % 7) * 0.6}
            />
          </span>
          {/* Cartas: aparecem acima da placa; as do jogador local ficam maiores */}
          <div
            className={`seat2-cards ${isSelf ? 'seat2-cards--self' : ''}`}
            style={isSelf && layout?.mobile ? { '--card-w': `${Math.round(layout.cardW * (layout.selfScale || 1))}px`, '--card-h': `${Math.round(layout.cardH * (layout.selfScale || 1))}px` } : undefined}
          >
            {p.holeCards?.map((card, ci) => (
              <div key={ci} className="seat2-card">
                <Card
                  rank={isSelf || p.revealed ? card.rank : '?'}
                  suit={isSelf || p.revealed ? card.suit : '?'}
                  hidden={!(isSelf || p.revealed)}
                  cardBack={cardBack}
                  isSelf={isSelf}
                  revealAnim={p.revealed && !isSelf}
                />
              </div>
            ))}
          </div>
          {/* Placa: nome, fichas, marcadores e situação */}
          <div
            ref={cardRef}
            className={`seat2-plate ${isActive && gameState?.handInProgress && !gameState?.winner ? 'is-active' : ''} ${isSelf ? 'is-self' : ''}
              ${p.isAllIn ? 'ring-2 ring-red-500' : ''} ${isWinner ? 'ring-4 ring-yellow-400' : ''} ${isReady ? 'ready-glow ring-2' : ''}`}
          >
            {isTimerActive && (
              <TimerRing remainingSec={turnRemainingSec} totalSec={turnTotal} bank={turnBank} width={cardSize.width + 6} height={cardSize.height + 6} />
            )}
            <div className="seat2-name-row">
              <span className="seat-name seat2-name" style={{ color: 'var(--text-primary)' }}>{p.name}</span>
              {!p.isBot && (p.level || 1) > 1 && <span className="seat2-level" title={`Nível ${p.level} (experiência: mãos jogadas)`} aria-label={`nível ${p.level}`}>{p.level}</span>}
              {gameState?.adminId === p.id && (
                <span className="shrink-0" title="Admin" style={{ color: 'var(--accent)', display: 'flex' }}><IconCrown size={11} /></span>
              )}
              {isAdmin && !isSelf && (
                <button
                  onClick={(e) => { e.stopPropagation(); if (window.confirm(`Expulsar ${p.name} da mesa?`)) sendWs({ type: 'kickPlayer', targetId: p.id }); }}
                  className="text-red-400 hover:text-red-300 shrink-0" title="Expulsar jogador"
                ><IconX size={11} /></button>
              )}
            </div>
            <div className="seat2-chips-row">
              <span className="seat-chips seat2-chips" style={{ color: 'var(--ds-chips-text)' }}>{formatChips(p.chips)}</span>
              {p.sittingOut ? (
                <span className="seat-tag seat2-status" style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)', border: '1px solid var(--panel-border)' }}>AUSENTE</span>
              ) : p.folded ? (
                <span className="seat-tag seat2-status" style={{ background: 'rgba(220,70,70,0.18)', color: '#f08080', border: '1px solid rgba(220,70,70,0.4)' }}>DESISTIU</span>
              ) : p.isAllIn ? (
                <span className="seat-tag seat2-status animate-pulse" style={{ background: 'rgba(240,130,40,0.18)', color: '#f5a860', border: '1px solid rgba(240,130,40,0.45)' }}>ALL-IN</span>
              ) : actionLabel && !isTimerActive ? (
                <span className="seat-tag seat2-status" style={{ color: actionColor }}>{actionLabel}</span>
              ) : null}
            </div>
            {isTimerActive && <span className={`seat2-clock${turnBank ? ' seat2-clock--bank' : ''}`} aria-label={`${turnBank ? 'Banco de tempo: ' : ''}${Math.ceil(turnRemainingSec)} segundos`}>{turnBank ? '⏳ ' : ''}{Math.ceil(turnRemainingSec)}s</span>}
            {/* Marcadores */}
            <div className="seat2-markers">
              {(gameState?.handInProgress || gameState?.firstHandStarted) && gameState?.dealerIndex === p.id && (
                <span className="seat2-marker seat2-marker--dealer" title="Dealer" aria-label="Dealer">D</span>
              )}
              {isSB && <span className="seat2-marker seat2-marker--sb" title="Small blind" aria-label="Small blind">SB</span>}
              {isBB && <span className="seat2-marker seat2-marker--bb" title="Big blind" aria-label="Big blind">BB</span>}
            </div>
            {isSelf && isActive && gameState?.handInProgress && gameState?.waitingForAction && !gameState?.winner && !p.folded && !p.isAllIn && (
              <span className="seat2-turn" data-testid="sua-vez">Sua vez</span>
            )}
          </div>
          {showdownActive && !p.isSpectator && (
            <HandInfo
              holeCards={p.holeCards}
              communityCards={gameState?.communityCards}
              round={gameState?.currentRound}
              playerName={p.name}
              opponentsCount={opponentsCount}
              knownOpponentHands={knownOpponentHands}
              showEquity={true}
              simpleStrength={false}
              compact={!!layout?.mobile}
            />
          )}
          {isSelf && showHandInfo && !p.folded && !p.isSpectator && !showdownActive && (
            <HandInfo
              holeCards={p.holeCards}
              communityCards={gameState?.communityCards}
              round={gameState?.currentRound}
              playerName={p.name}
              opponentsCount={opponentsCount}
              knownOpponentHands={null}
              showEquity={true}
              simpleStrength={false}
              compact={!!layout?.mobile}
            />
          )}
        </div>
      </div>
    </div>
  );
}, (prevProps, nextProps) => {
  const prevP = prevProps.p;
  const nextP = nextProps.p;
  return (
    prevP.chips === nextP.chips &&
    prevP.avatar === nextP.avatar &&
    prevP.folded === nextP.folded &&
    prevP.isAllIn === nextP.isAllIn &&
    prevP.ready === nextP.ready &&
    prevP.revealed === nextP.revealed &&
    prevP.isSpectator === nextP.isSpectator &&
    prevP.currentBet === nextP.currentBet &&
    prevP.holeCards?.[0]?.rank === nextP.holeCards?.[0]?.rank &&
    prevP.holeCards?.[0]?.suit === nextP.holeCards?.[0]?.suit &&
    prevP.holeCards?.[1]?.rank === nextP.holeCards?.[1]?.rank &&
    prevP.holeCards?.[1]?.suit === nextP.holeCards?.[1]?.suit &&
    prevP.lastAction?.type === nextP.lastAction?.type &&
    prevP.lastAction?.amount === nextP.lastAction?.amount &&
    prevProps.pos?.x === nextProps.pos?.x &&
    prevProps.pos?.y === nextProps.pos?.y &&
    prevProps.layout === nextProps.layout &&
    prevProps.idx === nextProps.idx
  );
});

export default PlayerSeat;