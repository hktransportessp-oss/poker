import { TURN_TIMEOUT_MS, TIMER_BROADCAST_INTERVAL_MS, DISCONNECTED_ACTION_MS } from '../constants.js';

const lobbyTimers = new Map();

export function broadcastTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState) {
  const timerData = lobbyTimers.get(lobbyId);
  if (!timerData || !timerData.turnStartTime) return;
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby || lobby.game.paused) return;
  const deadline = timerData.deadline || timerData.turnStartTime + TURN_TIMEOUT_MS;
  const remaining = Math.max(0, (deadline - Date.now()) / 1000);
  const currentPlayerId = lobby.game.getState().currentPlayerId;
  const msg = JSON.stringify({ type: 'turnTimer', remaining, currentPlayerId, total: timerData.total || TURN_TIMEOUT_MS / 1000, bank: !!timerData.bank });
  for (const [ws, client] of clientRegistry.entries()) {
    if (client.lobbyId === lobbyId && ws.readyState === 1) {
      ws.send(msg);
    }
  }
  if (remaining <= 0) {
    stopTurnTimerBroadcast(lobbyId);
  }
}

export function startTurnTimerBroadcast(lobbyId, playerId, startTime = null) {
  const existing = lobbyTimers.get(lobbyId);
  if (existing?.interval) {
    clearInterval(existing.interval);
  }
  const t0 = startTime || Date.now();
  lobbyTimers.set(lobbyId, {
    turnStartTime: t0,
    deadline: t0 + TURN_TIMEOUT_MS,
    total: TURN_TIMEOUT_MS / 1000,
    bank: false,
    bankStartedAt: null,
    lastTurnPlayerId: playerId,
    interval: setInterval(() => {
      const { lobbyManager, clientRegistry, broadcastGameState } = startTurnTimerBroadcast.refs || {};
      if (lobbyManager) broadcastTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState);
    }, TIMER_BROADCAST_INTERVAL_MS),
  });
}

/** Vez atual da mesa: quem joga e desde quando (ms). null se não há vez em andamento. */
export function turnInfo(lobbyId) {
  const t = lobbyTimers.get(lobbyId);
  return t && t.turnStartTime ? { playerId: t.lastTurnPlayerId, startedAt: t.turnStartTime, bank: !!t.bank, bankStartedAt: t.bankStartedAt } : null;
}

/**
 * Banco de tempo: quando o relógio da vez acaba e o jogador ainda tem segundos guardados, a vez continua com eles.
 * Devolve true se estendeu. O que ele gastar é descontado quando jogar (spendTimeBank) ou zera se o banco acabar.
 */
export function extendWithTimeBank(lobbyId, player) {
  const t = lobbyTimers.get(lobbyId);
  if (!t || t.bank || !player || (player.timeBank || 0) < 1) return false;
  const now = Date.now();
  t.bank = true; t.bankStartedAt = now; t.deadline = now + player.timeBank * 1000; t.total = player.timeBank;
  if (!t.interval) {
    t.interval = setInterval(() => {
      const { lobbyManager, clientRegistry, broadcastGameState } = startTurnTimerBroadcast.refs || {};
      if (lobbyManager) broadcastTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState);
    }, TIMER_BROADCAST_INTERVAL_MS);
  }
  return true;
}

/** Desconta do banco o tempo usado nesta vez (chamar quando o jogador age). */
export function spendTimeBank(lobbyId, player) {
  const t = lobbyTimers.get(lobbyId);
  if (!t || !t.bank || !player || t.lastTurnPlayerId !== player.id) return;
  player.timeBank = Math.max(0, (player.timeBank || 0) - (Date.now() - t.bankStartedAt) / 1000);
}

export function stopTurnTimerBroadcast(lobbyId) {
  const timerData = lobbyTimers.get(lobbyId);
  if (timerData?.interval) {
    clearInterval(timerData.interval);
    timerData.interval = null;
  }
}

export function removeTurnTimer(lobbyId) {
  const timerData = lobbyTimers.get(lobbyId);
  if (timerData?.interval) {
    clearInterval(timerData.interval);
  }
  lobbyTimers.delete(lobbyId);
}

export function setTurnTimerRefs(refs) {
  startTurnTimerBroadcast.refs = refs;
}

export function clearTimer(ws, clientRegistry) {
  const client = clientRegistry.get(ws);
  if (client?.timeoutId) {
    clearTimeout(client.timeoutId);
    client.timeoutId = null;
  }
}

export function setAutoActionTimer(ws, playerId, lobbyId, lobbyManager, clientRegistry, broadcastGameState) {
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby || lobby.game.paused) return;
  clearTimer(ws, clientRegistry);
  const client = clientRegistry.get(ws);
  if (!client) return;

  startTurnTimerBroadcast(lobbyId, playerId);

  const onTimeout = () => {
    const lobbyNow = lobbyManager.getLobby(lobbyId);
    if (!lobbyNow || lobbyNow.game.paused) return;
    const player = lobbyNow.game.players.find(p => p.id === playerId);
    if (!player || player.folded || player.isAllIn) {
      stopTurnTimerBroadcast(lobbyId);
      return;
    }
    const currentTurnPlayer = lobbyNow.game.getState().currentPlayerId;
    if (currentTurnPlayer !== playerId) {
      stopTurnTimerBroadcast(lobbyId);
      return;
    }
    // relógio acabou: usa o banco de tempo, se houver
    if (extendWithTimeBank(lobbyId, player)) {
      broadcastTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState);
      client.timeoutId = setTimeout(onTimeout, player.timeBank * 1000);
      return;
    }
    const usedBank = lobbyTimers.get(lobbyId)?.bank;
    if (usedBank) player.timeBank = 0;
    const toCall = lobbyNow.game.currentBet - player.currentBet;
    lobbyNow.game.playerAction(playerId, toCall === 0 ? 'check' : 'fold');
    // duas vezes seguidas sem jogar numa mesa cash: fica ausente a partir da próxima mão
    player.missedTurns = (player.missedTurns || 0) + 1;
    if (player.missedTurns >= 2 && lobbyNow.game.mode === 'cash') player.wantSitOut = true;
    broadcastGameState(lobbyId);
    stopTurnTimerBroadcast(lobbyId);
    client.timeoutId = null;
  };
  client.timeoutId = setTimeout(onTimeout, TURN_TIMEOUT_MS);
}

export function clearAllTimers(lobbyId, clientRegistry) {
  for (const [ws, client] of clientRegistry.entries()) {
    if (client.lobbyId === lobbyId && client.timeoutId) {
      clearTimeout(client.timeoutId);
      client.timeoutId = null;
    }
  }
  stopTurnTimerBroadcast(lobbyId);
}

export function ensureTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState) {
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby) return;
  const state = lobby.game.getState();
  if (!state.handInProgress || state.winner || state.paused || !state.waitingForAction) {
    stopTurnTimerBroadcast(lobbyId);
    return;
  }
  const currentId = state.currentPlayerId;
  if (!currentId) return;
  const timerData = lobbyTimers.get(lobbyId);
  if (!timerData || timerData.lastTurnPlayerId !== currentId) {
    removeTurnTimer(lobbyId);
    const targetWs = [...clientRegistry.entries()].find(([_, c]) => c.playerId === currentId && c.lobbyId === lobbyId)?.[0];
    if (targetWs) {
      setAutoActionTimer(targetWs, currentId, lobbyId, lobbyManager, clientRegistry, broadcastGameState);
    } else if (lobbyManager.isHeld(lobbyId, currentId)) {
      startTurnTimerBroadcast(lobbyId, currentId);
      setHeldAutoAction(lobbyId, currentId, lobbyManager, broadcastGameState);
    } else {
      startTurnTimerBroadcast(lobbyId, currentId);
    }
  } else if (!timerData.interval) {
    startTurnTimerBroadcast(lobbyId, currentId, timerData.turnStartTime);
  }
}
/**
 * Jogador desconectado (assento guardado) na vez dele: o servidor passa se der, senão desiste,
 * depois de uma espera curta. Não depende de nenhuma conexão aberta.
 */
export function setHeldAutoAction(lobbyId, playerId, lobbyManager, broadcastGameState) {
  const lobby = lobbyManager.getLobby(lobbyId);
  const held = lobby?.held?.get(playerId);
  if (!held) return;
  clearTimeout(held.actionTimer);
  held.actionTimer = setTimeout(() => {
    const lobbyNow = lobbyManager.getLobby(lobbyId);
    if (!lobbyNow || lobbyNow.game.paused || !lobbyNow.held?.has(playerId)) return;
    const player = lobbyNow.game.players.find((p) => p.id === playerId);
    if (!player || player.folded || player.isAllIn) return;
    if (lobbyNow.game.getState().currentPlayerId !== playerId) return;
    const toCall = lobbyNow.game.currentBet - player.currentBet;
    lobbyNow.game.playerAction(playerId, toCall === 0 ? 'check' : 'fold');
    broadcastGameState(lobbyId);
  }, DISCONNECTED_ACTION_MS);
  held.actionTimer.unref?.();
}
