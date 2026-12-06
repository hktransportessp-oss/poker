// backend/handlers/gameHandlers.js
import { getDealerMessage } from '../game/dealerMessages.js';
import * as wallet from '../wallet.js';
import * as tournaments from '../tournaments.js';

const VALID_ACTIONS = new Set(['fold', 'check', 'call', 'raise', 'allin']);
function safeAmount(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000_000) : 0;
}

export function handleResetLobby(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage, clearAllTimers) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  if (!lobbyManager.isAdmin(client.lobbyId, client.playerId)) {
    ws.send(JSON.stringify({ type: 'error', message: 'Somente o admin pode reiniciar a mesa.' }));
    return;
  }
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (lobby) {
    const isCash = lobby.settings.mode === 'cash';
    if (isCash) {
      // Resetting would otherwise hand out fresh chips: pay everyone out first.
      for (const p of lobby.game.players) lobbyManager.cashOut(lobby, p);
    }
    lobby.game.resetLobby();
    if (isCash) {
      for (const p of lobby.game.players) { p.isSpectator = true; p.chips = 0; p.ready = false; }
    }
    clearAllTimers(client.lobbyId, clients);
    const dealerMsg = getDealerMessage('reset', { name: client.name });
    broadcastGameState(client.lobbyId, dealerMsg);
  }
}

export function handleAction(msg, ws, clients, lobbyManager, broadcastGameState, broadcastAllInSound, stopTurnTimerBroadcast, ensureTurnTimer) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby || lobby.game.paused) return;
  const { action } = msg;
  if (!VALID_ACTIONS.has(action)) return;
  const amount = safeAmount(msg.amount);
  if (action === 'raise' && amount === 0) return;
  lobby.game.playerAction(client.playerId, action, amount);

  let dealerMsg = null;
  switch (action) {
    case 'fold':
      dealerMsg = getDealerMessage('fold', { name: client.name });
      break;
    case 'check':
      dealerMsg = getDealerMessage('check', { name: client.name });
      break;
    case 'call':
      dealerMsg = getDealerMessage('call', { name: client.name, amount: amount || 0 });
      break;
    case 'raise':
      dealerMsg = getDealerMessage('raise', { name: client.name, amount: amount || 0 });
      break;
    case 'allin':
      dealerMsg = getDealerMessage('allin', { name: client.name, amount: lobby.game.players.find(p => p.id === client.playerId)?.chips + (lobby.game.currentBet || 0) });
      break;
  }

  if (action === 'allin') {
    broadcastAllInSound(client.lobbyId);
  }
  broadcastGameState(client.lobbyId, dealerMsg);
  if (!lobby.game.handInProgress || lobby.game.winner) {
    stopTurnTimerBroadcast(client.lobbyId);
  } else {
    ensureTurnTimer(client.lobbyId, lobbyManager, clients, broadcastGameState);
  }
}

export function handleReady(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby) return;
  const result = lobby.game.toggleReady(client.playerId);
  if (result.success) {
    broadcastGameState(client.lobbyId);
    if (!lobby.game.handInProgress && lobby.game.getActivePlayers().length >= 2 && lobby.game.getActivePlayers().every(p => p.ready)) {
      broadcastSystemMessage(client.lobbyId, getDealerMessage('gameStarted'));
      broadcastGameState(client.lobbyId);
    }
  } else {
    ws.send(JSON.stringify({ type: 'error', message: result.message }));
  }
}

export function handleSitIn(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby) return;
  const err = (code, message) => ws.send(JSON.stringify({ type: 'error', code, message }));
  if (lobby.closing) return err('table_closing', 'Esta mesa está sendo encerrada: não é possível sentar.');
  const isCash = lobby.settings.mode === 'cash';
  const seat = lobby.game.players.find(p => p.id === client.playerId);
  const canSit = seat && seat.isSpectator && !lobby.game.handInProgress;
  // Torneio agendado: só inscritos sentam.
  if (lobby.tournamentId && seat && seat.isSpectator && !tournaments.isRegistered(lobby.tournamentId, client.userId)) {
    return err('not_registered', 'Você não está inscrito neste torneio. Inscreva-se na aba Torneios do lobby.');
  }
  const seated = lobby.game.players.filter(p => !p.isSpectator).length;
  if (canSit && seated >= lobby.settings.maxPlayers) return err('table_full', 'Mesa cheia: todas as vagas estão ocupadas.');
  let buyIn = lobby.settings.startingChips;
  if (isCash && canSit) {
    const { minBuyIn, maxBuyIn } = lobby.settings;
    buyIn = safeAmount(msg.amount) || minBuyIn;
    if (buyIn < minBuyIn || buyIn > maxBuyIn) {
      return err('buyin_range', `A entrada nesta mesa é de ${minBuyIn.toLocaleString('pt-BR')} a ${maxBuyIn.toLocaleString('pt-BR')} fichas.`);
    }
    const bought = wallet.buyIn(client.userId, client.lobbyId, buyIn);
    if (bought === 'already_seated') return err('already_seated', 'Você já está sentado em uma mesa Cash.');
    if (bought !== 'ok') return err('insufficient_funds', `Saldo insuficiente: a entrada escolhida é de ${buyIn.toLocaleString('pt-BR')} fichas.`);
  }
  const result = lobby.game.sitIn(client.playerId);
  if (!result.success && isCash && canSit) {
    // sitIn refused after we charged: give the buy-in back.
    wallet.refundStake(client.userId, 'cash_buy_in_refund');
  }
  if (result.success) {
    const player = lobby.game.players.find(p => p.id === client.playerId);
    if (player) player.chips = isCash ? buyIn : lobby.settings.startingChips;
    ws.send(JSON.stringify({ type: 'sitInSuccess' }));
    ws.send(JSON.stringify({ type: 'wallet', chips: wallet.getBalance(client.userId) }));
    const dealerMsg = getDealerMessage('sitIn', { name: client.name });
    broadcastGameState(client.lobbyId, dealerMsg);
  } else {
    ws.send(JSON.stringify({ type: 'error', message: result.message }));
  }
}

export function handleToggleBeginner(msg, ws, clients, broadcastSystemMessage) {
  const client = clients.get(ws);
  if (client && client.lobbyId) {
    broadcastSystemMessage(client.lobbyId, `🐶 ${client.name} ativou o Modo Noob.`);
  }
}

export function handleChat(msg, ws, clients, broadcastChat) {
  const client = clients.get(ws);
  if (client && client.lobbyId && typeof msg.message === 'string' && msg.message.trim()) {
    broadcastChat(client.lobbyId, client.name, msg.message.substring(0, 200));
  }
}

export function handleSideBet(msg, ws, clients, lobbyManager, broadcastChat, broadcastGameState) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby || lobby.game.paused) return;
  const { targetId } = msg;
  const amount = safeAmount(msg.amount);
  if (!amount) {
    ws.send(JSON.stringify({ type: 'error', message: 'Valor de aposta inválido.' }));
    return;
  }
  const result = lobby.game.placeSideBet(client.playerId, targetId, amount);
  if (result.success) {
    const dealerMsg = getDealerMessage('sideBetPlaced', {
      bettor: result.bettorName,
      target: result.targetName,
      amount: result.amount
    });
    broadcastGameState(client.lobbyId, dealerMsg);
  } else {
    ws.send(JSON.stringify({ type: 'sideBetResult', message: result.message, success: false }));
  }
}

export function handleReveal(msg, ws, clients, lobbyManager, broadcastGameState) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby) return;
  const player = lobby.game.players.find(p => p.id === client.playerId);
  if (player && !lobby.game.handInProgress && lobby.game.winner) {
    player.revealed = true;
    broadcastGameState(client.lobbyId);
  }
}

export function handleStartTournament(msg, ws, clients, lobbyManager, broadcastGameState, broadcastLobbyList) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby) return;
  if (!lobbyManager.isAdmin(client.lobbyId, client.playerId) && !client.isAdmin) {
    ws.send(JSON.stringify({ type: 'error', message: 'Só o dono da mesa pode iniciar o torneio.' }));
    return;
  }
  const r = lobby.game.startTournament();
  if (!r.success) {
    ws.send(JSON.stringify({ type: 'error', message: r.message }));
    return;
  }
  broadcastGameState(client.lobbyId, 'O torneio começou! Boa sorte a todos.');
  broadcastLobbyList();
}

export function handlePause(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage, clearAllTimers) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby || lobby.game.paused) return;
  // Só o dono da mesa (ou o administrador do clube) pausa; antes qualquer jogador podia.
  if (!lobbyManager.isAdmin(client.lobbyId, client.playerId) && !client.isAdmin) return;
  lobby.game.pause();
  clearAllTimers(client.lobbyId, clients);
  const dealerMsg = getDealerMessage('pause', { name: client.name });
  broadcastGameState(client.lobbyId, dealerMsg);
}

export function handleResume(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage, ensureTurnTimer) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  if (!lobby || !lobby.game.paused) return;
  if (!lobbyManager.isAdmin(client.lobbyId, client.playerId) && !client.isAdmin) return;
  lobby.game.resume();
  const dealerMsg = getDealerMessage('resume', { name: client.name });
  broadcastGameState(client.lobbyId, dealerMsg);
  if (lobby.game.waitingForAction) {
    ensureTurnTimer(client.lobbyId, lobbyManager, clients, broadcastGameState);
  }
}

export function handlePrivateMessage(msg, ws, clients, lobbyManager) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const { targetName, message } = msg;
  if (!targetName || !message || !message.trim()) return;
  const senderName = client.name;
  const lobbyId = client.lobbyId;

  let targetClient = null;
  let targetWs = null;
  for (const [sock, cl] of clients.entries()) {
    if (cl.lobbyId === lobbyId && cl.name === targetName) {
      targetClient = cl;
      targetWs = sock;
      break;
    }
  }
  if (!targetClient) {
    ws.send(JSON.stringify({ type: 'error', message: 'Jogador não encontrado.' }));
    return;
  }

  const now = Date.now();
  const privateMsg = JSON.stringify({
    type: 'privateMessage',
    sender: senderName,
    message: message.substring(0, 200),
    timestamp: now,
  });
  if (targetWs.readyState === 1) targetWs.send(privateMsg);

  const senderMsg = JSON.stringify({
    type: 'privateMessage',
    sender: 'You',
    target: targetName,
    message: message.substring(0, 200),
    timestamp: now,
    sent: true,
  });
  if (ws.readyState === 1) ws.send(senderMsg);
}