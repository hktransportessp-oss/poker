// frontend/src/hooks/useGameActions.js
import { chipClick, allInSound as allInSoundFunc } from './useSound';
import { isSynced } from '../pwa/sync.js';

let lastAction = { key: null, at: 0 };

export function useGameActions(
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
  getSeatPosition,
  getPotPosition,
  setShowHistory
) {
  const addChipToQueue = (amount) => {
    const fromPos = getSeatPosition(playerId);
    const toPos = getPotPosition();
    enqueueAnimation({
      value: amount,
      from: fromPos,
      to: toPos,
      type: 'bet',
    });
  };

  const handleAction = (type, amount = 0) => {
    if (isPaused) return;
    // depois de uma queda, só joga quando a mesa estiver sincronizada com o servidor
    if (!isSynced()) return;
    // um ponto de decisão = uma jogada: toque duplo ou reenvio após reconectar leva o mesmo id e o servidor ignora a cópia
    const key = gameState ? `${gameState.handNumber ?? ''}|${gameState.currentRound}|${gameState.totalPot ?? gameState.pot}|${gameState.currentBet}|${playerId}|${type}|${amount || 0}` : null;
    if (key && key === lastAction.key && Date.now() - lastAction.at < 4000) return;
    lastAction = { key, at: Date.now() };
    const send = (msg) => sendWs({ ...msg, actionId: key ? key.slice(0, 64) : undefined });
    if (type === 'fold' || type === 'check') {
      send({ type: 'action', action: type });
    } else if (type === 'call') {
      const toCallVal = gameState && gameState.currentPlayerId === playerId && !currentPlayer?.isSpectator
        ? gameState.currentBet - (currentPlayer?.currentBet || 0)
        : 0;
      if (toCallVal > 0) {
        addChipToQueue(toCallVal);
        if (soundEnabled) chipClick();
      }
      send({ type: 'action', action: 'call' });
    } else if (type === 'raise') {
      addChipToQueue(amount);
      if (soundEnabled) chipClick();
      send({ type: 'action', action: 'raise', amount });
    } else if (type === 'allin') {
      addChipToQueue(currentPlayer?.chips || 0);
      if (soundEnabled) {
        chipClick();
        allInSoundFunc();
      }
      send({ type: 'action', action: 'allin' });
    }
  };

  const handleRevealCards = () => sendWs({ type: 'reveal' });
  const toggleReady = () => sendWs({ type: 'ready' });
  const sitIn = (amount) => sendWs(amount ? { type: 'sitIn', amount } : { type: 'sitIn' });

  const resetLobby = () => {
    sendWs({ type: 'resetLobby' });
    setResetConfirm(false);
    setShowSettings(false);
  };

  const togglePause = () =>
    sendWs({ type: isPaused ? 'resume' : 'pause' });

  const requestHandHistory = () => {
    sendWs({ type: 'getHandHistory' });
    if (setShowHistory) setShowHistory(true);
  };

  return {
    handleAction,
    handleRevealCards,
    toggleReady,
    sitIn,
    resetLobby,
    togglePause,
    requestHandHistory,
  };
}