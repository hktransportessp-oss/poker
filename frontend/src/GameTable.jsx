import { loadCardBack, loadGamePref } from './utils/prefs.js';
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import ActionButtons from './components/ActionButtons.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import AnimatedChip from './components/AnimatedChip.jsx';
import PlayerSeat from './components/PlayerSeat.jsx';
import ExitSheet from './components/ExitSheet.jsx';
import Table from './components/Table.jsx';
import GameOverlays from './components/GameOverlays.jsx';
import ChipStack from './components/ChipStack.jsx';
import GameContext from './context/GameContext';
import useWallet from './hooks/useWallet.js';
import TableHeader from './components/TableHeader.jsx';
import TournamentPanel from './components/TournamentPanel.jsx';
import { IconChat, IconCheck, IconLogout } from './components/icons.jsx';
import { usePlayerPositions } from './hooks/usePlayerPositions';
import { useViewport, computeStageLayout } from './hooks/useViewport';
import { useGameActions } from './hooks/useGameActions';
import { useGameStateSync } from './hooks/useGameStateSync';
import { useTimerSync } from './hooks/useTimerSync';
import { useChatSync } from './hooks/useChatSync';
import { useHandHistorySync } from './hooks/useHandHistorySync';
import { chipLandSound } from './hooks/useSound';
import {
  MIN_RAISE,
  TIMER_COLOR_BREAKPOINTS,
  WINNER_CHIP_ANIMATION_COUNT,
  WINNER_CHIP_ANIMATION_INTERVAL,
  MAX_FLYING_CHIPS,
  WIN_CHIP_DURATION,
} from './constants.js';
import './styles/animations.css';

const cardBackOptions = [
  { id: 'submundo', name: 'Submundo' },
  { id: 'classic', name: 'Meia-noite' },
  { id: 'royal', name: 'Real' },
  { id: 'emerald', name: 'Esmeralda' },
  { id: 'sapphire', name: 'Safira' },
  { id: 'onyx', name: 'Ônix' },
  { id: 'pearl', name: 'Pérola' },
];

const ACTION_ANIMATION_WINDOW_MS = 5000;
const WINNER_ANIMATION_WINDOW_MS = 500;

export default function GameTable({
  ws,
  playerId,
  lobbyId,
  isAdmin,
  theme,
  onThemeChange,
  onReturnToLobby,
  onLeaveLobby,
}) {
  const [showHandInfo, setShowHandInfo] = useState(false);
  // A mesa só tem chat e "Encerrar partida". Aparência e preferências (som, animações, visão da mesa, dicas)
  // são escolhidas na área do cliente e lidas aqui ao abrir a mesa.
  const [showExit, setShowExit] = useState(false);
  const setShowSettings = setShowExit; // useGameActions fecha o menu depois de pausar/reiniciar
  const [resetConfirm, setResetConfirm] = useState(false);
  const [soundEnabled] = useState(() => loadGamePref('sound'));
  const [cardBack] = useState(() => loadCardBack());
  const [seatViewFixed] = useState(() => loadGamePref('seatViewFixed'));
  const walletBalances = useWallet(ws);
  const [showHistory, setShowHistory] = useState(false);
  const [animatingChips, setAnimatingChips] = useState([]);
  const [performanceMode] = useState(() => loadGamePref('performance'));

  const tableContainerRef = useRef(null);
  const playerRefs = useRef({});
  const soundEnabledRef = useRef(true);
  const prevActionsRef = useRef({});
  const runningCountRef = useRef(0);
  const queueRef = useRef([]);
  const pendingActionsRef = useRef([]);
  const maxFlyingChipsRef = useRef(MAX_FLYING_CHIPS);
  const winnerChipCountRef = useRef(WINNER_CHIP_ANIMATION_COUNT);
  const performanceModeRef = useRef(performanceMode);
  const winLandCountRef = useRef(0);
  const nextChipIdRef = useRef(0);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    performanceModeRef.current = performanceMode;
    maxFlyingChipsRef.current = performanceMode ? 2 : MAX_FLYING_CHIPS;
    winnerChipCountRef.current = performanceMode ? 3 : WINNER_CHIP_ANIMATION_COUNT;
  }, [performanceMode]);

  const {
    gameState,
    winnerEffect,
    winningHandName,
    newCardIndices,
    isPaused,
  } = useGameStateSync(ws, soundEnabledRef);

  const { turnRemainingSec, turnCurrentPlayerId, turnTotal, turnBank } = useTimerSync(ws, soundEnabledRef, gameState);

  const {
    chatMessages,
    showChat,
    setShowChat,
    openChatTemporarily,
    speechBubbles,
    systemMessage,
    achievementToast,
    sideBetWin,
  } = useChatSync(ws, gameState);

  const { handHistory } = useHandHistorySync(ws);

  const viewport = useViewport();
  const seatCount = gameState ? gameState.players.filter((p) => !p.isSpectator).length : 2;
  const layout = useMemo(
    () => computeStageLayout(viewport, seatCount),
    [viewport.width, viewport.stableHeight, viewport.safe.top, viewport.safe.bottom, viewport.safe.left, viewport.safe.right, seatCount]
  );

  const { playerPositions, tableRef, setContainerRef, orderedPlayerIds } = usePlayerPositions(
    gameState,
    playerId,
    seatViewFixed,
    layout
  );

  const themes = [
    { id: 'clube', name: 'Clube Verde (padrão)', swatch: 'linear-gradient(135deg, #0e3d1d 0%, #2f9a4f 60%, #1d1e21 100%)' },
    { id: 'submundo', name: 'Submundo (grafite e prata)', swatch: 'linear-gradient(135deg, #2b2e34 0%, #d3d7dc 100%)' },
    { id: 'midnight', name: 'Meia-noite Dourada', swatch: 'linear-gradient(135deg, #0b0f1c 0%, #c9a227 100%)' },
    { id: 'emerald', name: 'Esmeralda Real', swatch: 'linear-gradient(135deg, #051d13 0%, #b08d3e 100%)' },
    { id: 'crimson', name: 'Dinastia Carmesim', swatch: 'linear-gradient(135deg, #17060b 0%, #caa04a 100%)' },
    { id: 'frost', name: 'Gelo Ártico', swatch: 'linear-gradient(135deg, #0a111c 0%, #9fb4c7 100%)' },
    { id: 'neon', name: 'Circuito Neon', swatch: 'linear-gradient(135deg, #030509 0%, #2de2ff 55%, #b04df0 100%)' },
    { id: 'aurora', name: 'Aurora', swatch: 'linear-gradient(135deg, #070512 0%, #8b5cf6 50%, #2dd4bf 100%)' },
  ];

  const sendWs = useCallback((msg) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, [ws]);

  const playLandSound = useCallback(() => {
    if (soundEnabledRef.current) {
      chipLandSound();
    }
  }, []);

  const processQueue = useCallback(() => {
    if (runningCountRef.current >= maxFlyingChipsRef.current) return;
    if (queueRef.current.length === 0) return;

    const item = queueRef.current.shift();
    runningCountRef.current++;
    nextChipIdRef.current += 1;

    const newChip = {
      id: `chip-${nextChipIdRef.current}`,
      value: item.value,
      from: item.from,
      to: item.to,
      duration: item.duration || 800,
      type: item.type || 'bet',
    };

    setAnimatingChips((prev) => [...prev, newChip]);
  }, []);

  const enqueueAnimation = useCallback((item) => {
    if (!item.from || !item.to) return;
    if (typeof item.from.x !== 'number' || typeof item.from.y !== 'number') return;
    if (typeof item.to.x !== 'number' || typeof item.to.y !== 'number') return;
    if (performanceModeRef.current) {
      playLandSound();
      return;
    }
    queueRef.current.push(item);
    processQueue();
  }, [processQueue, playLandSound]);

  const removeChipAnimation = useCallback((id) => {
    setAnimatingChips((prev) => prev.filter((c) => c.id !== id));
    runningCountRef.current = Math.max(0, runningCountRef.current - 1);
    setTimeout(() => processQueue(), 50);
  }, [processQueue]);

  const toScreenCoords = useCallback((relativeX, relativeY) => {
    if (!tableContainerRef.current) {
      return { x: relativeX, y: relativeY };
    }
    const rect = tableContainerRef.current.getBoundingClientRect();
    return {
      x: rect.left + relativeX,
      y: rect.top + relativeY,
    };
  }, []);

  const getPotScreenPos = useCallback(() => {
    if (!tableContainerRef.current) {
      return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    }
    const rect = tableContainerRef.current.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }, []);

  const activePlayersList = gameState
    ? gameState.players.filter((p) => !p.isSpectator)
    : [];

  const blindIds = useMemo(() => {
    if (!gameState || !orderedPlayerIds || orderedPlayerIds.length < 2) return { sbId: null, bbId: null };
    const active = orderedPlayerIds.filter(id => activePlayersList.some(p => p.id === id));
    if (active.length < 2) return { sbId: null, bbId: null };
    const dealerIdx = active.indexOf(gameState.dealerIndex);
    const startIdx = dealerIdx >= 0 ? dealerIdx : active.length - 1;
    const sbIdx = (startIdx + 1) % active.length;
    const bbIdx = (startIdx + 2) % active.length;
    return {
      sbId: active[sbIdx] || null,
      bbId: active[bbIdx] || null,
    };
  }, [gameState, orderedPlayerIds, activePlayersList]);

  const chipStacks = useMemo(() => {
    if (!playerPositions || !orderedPlayerIds || !gameState) return [];
    const container = tableContainerRef.current;
    const cx = container ? container.clientWidth / 2 : 0;
    const cy = container ? container.clientHeight / 2 : 0;
    /* Bet chips sit on the felt, 58% of the way from table center to each seat,
       but never past 72% of the felt ellipse (seats far from the table used to put the chip on the rim). */
    const t = layout?.mobile ? 0.5 : 0.58;
    const ex = layout?.mobile ? layout.a : (container ? container.clientWidth * 0.31 : 0);
    const ey = layout?.mobile ? layout.b : (container ? container.clientHeight * 0.24 : 0);
    const ox = layout?.mobile ? layout.cx : cx, oy = layout?.mobile ? layout.cy : cy;
    return orderedPlayerIds.map((id) => {
      const p = activePlayersList.find(ap => ap.id === id);
      if (!p) return null;
      const pos = playerPositions[id];
      if (!pos) return null;
      const dx = pos.x - ox, dy = pos.y - oy;
      const reach = ex > 0 && ey > 0 ? Math.hypot(dx / ex, dy / ey) : 0;
      const k = reach > 0 ? Math.min(t, 0.72 / reach) : t;
      return {
        id,
        chips: p.chips,
        currentBet: p.folded ? 0 : (p.currentBet || 0),
        x: ox + dx * k,
        y: oy + dy * k,
      };
    }).filter(Boolean);
  }, [playerPositions, orderedPlayerIds, gameState, activePlayersList, layout]);

  const chipStackPositionsMap = useMemo(() => {
    const map = {};
    chipStacks.forEach(cs => {
      map[cs.id] = { x: cs.x, y: cs.y };
    });
    return map;
  }, [chipStacks]);

  const getChipStackScreenPos = useCallback((pid) => {
    const relPos = chipStackPositionsMap[pid];
    if (!relPos) {
      const seatPos = playerPositions?.[pid];
      if (seatPos) return toScreenCoords(seatPos.x, seatPos.y);
      return getPotScreenPos();
    }
    return toScreenCoords(relPos.x, relPos.y);
  }, [chipStackPositionsMap, playerPositions, toScreenCoords, getPotScreenPos]);

  const flushPendingActions = useCallback(() => {
    if (pendingActionsRef.current.length === 0) return;
    const now = Date.now();
    const actions = pendingActionsRef.current.filter(item => {
      return !item.timestamp || (now - item.timestamp) < ACTION_ANIMATION_WINDOW_MS;
    });
    pendingActionsRef.current = [];
    actions.forEach(item => {
      enqueueAnimation(item);
    });
  }, [enqueueAnimation]);

  useEffect(() => {
    if (!gameState || !gameState.players) return;

    requestAnimationFrame(() => {
      const hasChipStackPositions = Object.keys(chipStackPositionsMap).length > 0;
      const now = Date.now();

      gameState.players.forEach((p) => {
        const prevAction = prevActionsRef.current[p.id];
        const newAction = p.lastAction;
        if (
          newAction &&
          newAction.type &&
          (!prevAction ||
            prevAction.type !== newAction.type ||
            prevAction.amount !== newAction.amount)
        ) {
          if (
            (newAction.type === 'call' ||
              newAction.type === 'raise' ||
              newAction.type === 'allin') &&
            newAction.amount > 0
          ) {
            const actionAge = newAction.timestamp ? now - newAction.timestamp : 0;
            if (actionAge > ACTION_ANIMATION_WINDOW_MS) {
              prevActionsRef.current[p.id] = newAction;
              return;
            }

            const fromPos = getChipStackScreenPos(p.id);
            const toPos = getPotScreenPos();
            const animItem = {
              value: newAction.amount,
              from: fromPos,
              to: toPos,
              type: newAction.type,
              timestamp: newAction.timestamp,
            };

            if (hasChipStackPositions) {
              enqueueAnimation(animItem);
            } else {
              pendingActionsRef.current.push(animItem);
            }
          }
        }
        prevActionsRef.current[p.id] = newAction;
      });
    });
  }, [gameState, getChipStackScreenPos, getPotScreenPos, enqueueAnimation, chipStackPositionsMap]);

  useEffect(() => {
    if (Object.keys(chipStackPositionsMap).length > 0) {
      requestAnimationFrame(() => {
        flushPendingActions();
      });
    }
  }, [chipStackPositionsMap, flushPendingActions]);

  useEffect(() => {
    requestAnimationFrame(() => {
      flushPendingActions();
    });
  }, [gameState, flushPendingActions]);

  useEffect(() => {
    const winnerIdsList = winnerEffect?.winnerIds;
    if (winnerIdsList && winnerIdsList.length > 0 && gameState?.winner?.timestamp) {
      const winnerAge = Date.now() - gameState.winner.timestamp;
      if (winnerAge > WINNER_ANIMATION_WINDOW_MS) return;

      queueRef.current = [];
      runningCountRef.current = 0;
      winLandCountRef.current = 0;

      const count = performanceModeRef.current ? 2 : winnerChipCountRef.current;
      setTimeout(() => {
        const fromPos = getPotScreenPos();
        winnerIdsList.forEach((winnerId) => {
          const winnerStackPos = getChipStackScreenPos(winnerId);
          for (let i = 0; i < count; i++) {
            setTimeout(() => {
              enqueueAnimation({
                value: Math.floor(gameState.totalPot / (count * winnerIdsList.length || 1)),
                from: { ...fromPos },
                to: { ...winnerStackPos },
                type: 'win',
                duration: WIN_CHIP_DURATION,
              });
            }, i * WINNER_CHIP_ANIMATION_INTERVAL);
          }
        });
      }, 150);
    }
  }, [winnerEffect, gameState, getPotScreenPos, getChipStackScreenPos, enqueueAnimation]);

  useEffect(() => {
    if (gameState && gameState.winner) {
      const timeout = setTimeout(() => {
        setAnimatingChips([]);
        runningCountRef.current = 0;
        queueRef.current = [];
      }, 3000);
      return () => clearTimeout(timeout);
    }
  }, [gameState?.winner]);

  const getTimerColor = (sec) => {
    if (sec > TIMER_COLOR_BREAKPOINTS.BLUE) return '#3b82f6';
    if (sec > TIMER_COLOR_BREAKPOINTS.GREEN) return '#22c55e';
    if (sec > TIMER_COLOR_BREAKPOINTS.YELLOW) return '#eab308';
    return '#ef4444';
  };

  // Modo Noob (chance de vitória e dicas), ligado na área do cliente.
  const beginnerSent = useRef(false);
  useEffect(() => {
    if (beginnerSent.current || !gameState || !loadGamePref('beginner')) return;
    beginnerSent.current = true;
    setShowHandInfo(true);
    sendWs({ type: 'toggleBeginner' });
  }, [gameState, sendWs]);

  const handleSendChat = (data) => {
    if (data.type === 'private') {
      sendWs({ type: 'privateMessage', targetName: data.targetName, message: data.message });
    } else {
      sendWs({ type: 'chat', message: data.message });
    }
  };

  const handleChatToggle = () => setShowChat((prev) => !prev);

  const currentPlayer = gameState?.players?.find((p) => p.id === playerId);

  const {
    handleAction,
    handleRevealCards,
    toggleReady,
    sitIn,
    resetLobby,
    togglePause,
    requestHandHistory,
  } = useGameActions(
    ws,
    isPaused,
    soundEnabled,
    setShowSettings,
    setResetConfirm,
    gameState,
    playerId,
    currentPlayer,
    sendWs,
    enqueueAnimation,
    getChipStackScreenPos,
    getPotScreenPos,
    setShowHistory
  );

  const contextValue = useMemo(() => ({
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
    turnCurrentPlayerId,
    turnTotal,
    turnBank,
    winnerIds: winnerEffect?.winnerIds || [],
    speechBubbles,
    playerRefs,
    setAnimatingChips,
    enqueueAnimation,
    getChipStackScreenPos,
    getPotScreenPos,
    sbId: blindIds.sbId,
    bbId: blindIds.bbId,
  }), [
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
    turnCurrentPlayerId,
    turnTotal,
    turnBank,
    winnerEffect,
    speechBubbles,
    enqueueAnimation,
    getChipStackScreenPos,
    getPotScreenPos,
    blindIds,
  ]);

  if (!gameState)
    return (
      <GameContext.Provider value={contextValue}>
        <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-gradient)' }}>
          <div className="flex flex-col items-center gap-3" style={{ color: 'var(--text-muted)' }}>
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
            <span className="text-sm tracking-widest uppercase">Aguardando</span>
          </div>
        </div>
      </GameContext.Provider>
    );

  const myTurn =
    gameState.currentPlayerId === playerId &&
    gameState.waitingForAction &&
    !gameState.winner &&
    currentPlayer &&
    !currentPlayer.isAllIn &&
    !currentPlayer.isSpectator;
  const toCall =
    myTurn && currentPlayer
      ? gameState.currentBet - (currentPlayer.currentBet || 0)
      : 0;
  const canReveal =
    !gameState.handInProgress &&
    gameState.winner &&
    currentPlayer &&
    currentPlayer.folded;

  return (
    <GameContext.Provider value={contextValue}>
      <div
        ref={(el) => {
          tableContainerRef.current = el;
          setContainerRef(el);
        }}
        className="fixed left-0 right-0 overflow-hidden"
        style={{ background: 'var(--bg-gradient)', top: 'var(--vv-top, 0px)', height: 'var(--vvh, 100dvh)', ...(layout.mobile && !layout.landscape ? { '--notice-top': `${(viewport.safe?.top || 0) + layout.headerH - 22}px` } : {}) }}
      >
        <button
          onClick={handleChatToggle}
          className="absolute rounded-full shadow-lg flex items-center justify-center transition-all hover:brightness-110"
          title={showChat ? 'Fechar chat' : 'Abrir chat'}
          aria-label="Chat"
          style={{
            zIndex: 70,
            width: '44px',
            height: '44px',
            ...(layout.mobile ? { right: `calc(10px + ${viewport.safe.right}px)`, top: `calc(${viewport.safe.top}px + ${layout.landscape ? 2 : 50}px)` } : { left: 16 }),
            bottom: layout.mobile ? undefined : 16,
            background: 'var(--panel-bg)',
            border: '1px solid var(--panel-border)',
            color: 'var(--accent)',
          }}
        >
          <IconChat />
        </button>

        {!gameState.firstHandStarted &&
          !gameState.handInProgress &&
          currentPlayer &&
          !currentPlayer.isSpectator && (
            <div
              className="absolute z-50 backdrop-blur-md rounded-2xl p-2 shadow-xl"
              style={{ right: 16, bottom: layout.mobile ? `calc(${viewport.safe.bottom}px + 12px)` : 16, background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' }}
            >
              <button
                onClick={toggleReady}
                className={`action-btn ${currentPlayer.ready ? 'action-btn--fold' : 'action-btn--call'}`}
              >
                <IconCheck size={14} />
                {currentPlayer.ready ? 'Cancelar pronto' : 'Pronto'}
              </button>
            </div>
          )}

        {/* Encerrar partida: no celular é a seta do cabeçalho; no desktop, este botão no canto */}
        {!layout.mobile && (
          <button
            type="button"
            onClick={() => setShowExit(true)}
            className="table-exit-btn absolute"
            style={{ zIndex: 70, right: 12, top: 10 }}
            data-testid="exit-button"
          >
            <IconLogout /> Encerrar partida
          </button>
        )}
        <ExitSheet
          open={showExit}
          onClose={() => setShowExit(false)}
          onConfirm={() => { setShowExit(false); onReturnToLobby(); }}
          seated={!!currentPlayer && !currentPlayer.isSpectator}
          inTournament={gameState.tournament?.status === 'running'}
          isAdmin={isAdmin}
          isPaused={isPaused}
          togglePause={togglePause}
          onReset={() => setResetConfirm(true)}
          canSitOut={gameState.mode === 'cash' && !!currentPlayer && !currentPlayer.isSpectator}
          sitOutRequested={!!currentPlayer?.wantSitOut}
          onSitOut={(on) => sendWs({ type: 'sitOut', on })}
        />
        {gameState.mode === 'cash' && currentPlayer && !currentPlayer.isSpectator && currentPlayer.wantSitOut && (
          <div className="sitout-bar" role="status" data-testid="sitout-bar">
            <span className="text-sm">{currentPlayer.sittingOut ? 'Você está ausente. Seu lugar fica guardado por 10 minutos.' : 'Você fica ausente a partir da próxima mão.'}</span>
            <button type="button" onClick={() => sendWs({ type: 'sitOut', on: false })} data-testid="sitout-back">Voltar ao jogo</button>
          </div>
        )}

        {layout.mobile && (
          <TableHeader layout={layout} safe={viewport.safe} tableName={gameState.tableName} smallBlind={gameState.smallBlind} bigBlind={gameState.bigBlind}
            level={gameState.tournament?.status === 'running' ? gameState.tournament.level : null} onBack={() => setShowExit(true)} />
        )}
        <TournamentPanel
          topOffset={layout.mobile ? (viewport.safe?.top || 0) + layout.headerH + 4 : undefined}
          tournament={gameState.tournament}
          isOwner={isAdmin}
          safeTop={viewport.safe?.top || 0}
          safeRight={viewport.safe?.right || 0}
          onStart={() => sendWs({ type: 'startTournament' })}
        />
        {gameState.training
          ? <div className="training-badge" data-testid="training-badge" role="status">Treino · fichas de demonstração · sem ranking</div>
          : <Leaderboard
              layout={layout}
              safe={viewport.safe}
              players={gameState.players}
              currentRound={gameState.currentRound}
            />}

        <Table
          layout={layout}
          tableContainerRef={tableContainerRef}
          tableRef={tableRef}
          gameState={gameState}
          newCardIndices={newCardIndices}
          prevCommunityLengthRef={{
            current: newCardIndices.length
              ? gameState.communityCards.length - newCardIndices.length
              : 0,
          }}
        />

        {chipStacks.map((stack) => (
          <div
            key={stack.id}
            style={{
              position: 'absolute',
              left: stack.x,
              top: stack.y,
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'none',
            }}
          >
            {stack.currentBet > 0 && <div className="bet-marker" data-testid="bet-marker"><i /> {Number(stack.currentBet).toLocaleString('pt-BR')}</div>}
          </div>
        ))}

        {activePlayersList.map((p, idx) => (
          <PlayerSeat
            layout={layout}
            key={p.id}
            p={p}
            idx={idx}
            pos={playerPositions[p.id]}
          />
        ))}

        {animatingChips.map((chip) => (
          <AnimatedChip
            key={chip.id}
            value={chip.value}
            from={chip.from}
            to={chip.to}
            duration={chip.duration}
            onComplete={() => removeChipAnimation(chip.id)}
          />
        ))}

        {(myTurn || canReveal) && (
          <ActionButtons
            layout={layout}
            safe={viewport.safe}
            onFold={() => handleAction('fold')}
            onCheck={() => handleAction('check')}
            onCall={() => handleAction('call')}
            onRaise={(amt) => handleAction('raise', amt)}
            onAllIn={() => handleAction('allin')}
            toCall={toCall}
            minRaise={MIN_RAISE}
            playerChips={currentPlayer?.chips || 0}
            currentPot={gameState.totalPot}
            myTurn={myTurn && !isPaused}
            canReveal={canReveal}
            onReveal={handleRevealCards}
          />
        )}

        {layout.mobile && !layout.landscape && !myTurn && !canReveal && gameState.handInProgress && !gameState.winner && currentPlayer && !currentPlayer.isSpectator && (
          <div className="wait-bar" data-testid="wait-bar" style={{ bottom: `calc(${viewport.safe.bottom}px + 8px)` }}>
            {currentPlayer.folded ? 'Você desistiu desta mão' : `Vez de ${gameState.players.find((x) => x.id === gameState.currentPlayerId)?.name || '…'}`}
          </div>
        )}

        <GameOverlays
          closeChat={() => setShowChat(false)}
          gameState={gameState}
          currentPlayer={currentPlayer}
          isPaused={isPaused}
          winningHandName={winningHandName}
          systemMessage={systemMessage}
          sideBetWin={sideBetWin}
          achievementToast={achievementToast}
          showChat={showChat}
          chatMessages={chatMessages}
          handleSendChat={handleSendChat}
          showHistory={showHistory}
          setShowHistory={setShowHistory}
          handHistory={handHistory}
          requestHandHistory={requestHandHistory}
          resetConfirm={resetConfirm}
          setResetConfirm={setResetConfirm}
          resetLobby={resetLobby}
          ws={ws}
          playerId={playerId}
          sitIn={sitIn}
          wallet={walletBalances[gameState?.wallet === 'purchased' ? 'purchased' : 'training']}
          walletKind={gameState?.wallet === 'purchased' ? 'purchased' : 'training'}
          dealerMessage={gameState?.dealerMessage}
        />
      </div>
    </GameContext.Provider>
  );
}