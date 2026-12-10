// backend/handlers/gameHandlers.js
import { getDealerMessage } from '../game/dealerMessages.js';
import * as wallet from '../wallet.js';
import * as purchased from '../purchased/purchasedWallet.js';
import * as tournaments from '../tournaments.js';
import * as rg from '../rg.js';
import * as kyc from '../kyc.js';
import * as security from '../security.js';
import * as timerUtils from '../utils/timerUtils.js';
import { syncTrainingMode, seatedBot } from '../bots/policy.js';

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

/**
 * Caminho ÚNICO de uma jogada: humano (pela conexão) e bot (pelo servidor) passam por aqui,
 * e o motor (game.playerAction → validateAction) decide se ela vale.
 */
export function applyPlayerAction(lobbyManager, lobbyId, playerId, name, action, amount, deps) {
  const { clients, broadcastGameState, broadcastAllInSound, stopTurnTimerBroadcast, ensureTurnTimer } = deps;
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby || lobby.game.paused) return;
  if (!VALID_ACTIONS.has(action)) return;
  amount = safeAmount(amount);
  if (action === 'raise' && amount === 0) return;
  lobby.game.playerAction(playerId, action, amount);

  let dealerMsg = null;
  switch (action) {
    case 'fold':
      dealerMsg = getDealerMessage('fold', { name });
      break;
    case 'check':
      dealerMsg = getDealerMessage('check', { name });
      break;
    case 'call':
      dealerMsg = getDealerMessage('call', { name, amount: amount || 0 });
      break;
    case 'raise':
      dealerMsg = getDealerMessage('raise', { name, amount: amount || 0 });
      break;
    case 'allin':
      dealerMsg = getDealerMessage('allin', { name, amount: lobby.game.players.find(p => p.id === playerId)?.chips + (lobby.game.currentBet || 0) });
      break;
  }

  if (action === 'allin') {
    broadcastAllInSound(lobbyId);
  }
  broadcastGameState(lobbyId, dealerMsg);
  if (!lobby.game.handInProgress || lobby.game.winner) {
    stopTurnTimerBroadcast(lobbyId);
  } else {
    ensureTurnTimer(lobbyId, lobbyManager, clients, broadcastGameState);
  }
}

export function handleAction(msg, ws, clients, lobbyManager, broadcastGameState, broadcastAllInSound, stopTurnTimerBroadcast, ensureTurnTimer) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const { action } = msg;
  // Mesma jogada reenviada (reconexão, toque duplo): o id repetido é ignorado
  if (typeof msg.actionId === 'string' && msg.actionId.length <= 64) {
    // guardado no jogador (não na conexão): vale também para o reenvio feito depois de reconectar
    const me = lobbyManager.getLobby(client.lobbyId)?.game.players.find((p) => p.id === client.playerId);
    if (me) {
      if (me.lastActionId === msg.actionId) return;
      me.lastActionId = msg.actionId;
    }
  }
  // Tempo de decisão (só jogada humana, na própria vez): base do alerta de ritmo de robô
  const turn = timerUtils.turnInfo?.(client.lobbyId);
  if (turn && turn.playerId === client.playerId && turn.startedAt) {
    try { security.recordActionTiming(client.userId, Date.now() - turn.startedAt); } catch { /* não atrapalha a jogada */ }
  }
  if (turn && turn.playerId === client.playerId && turn.bank) {
    const me = lobbyManager.getLobby(client.lobbyId)?.game.players.find((p) => p.id === client.playerId);
    timerUtils.spendTimeBank(client.lobbyId, me);
  }
  applyPlayerAction(lobbyManager, client.lobbyId, client.playerId, client.name, action, msg.amount, {
    clients, broadcastGameState, broadcastAllInSound, stopTurnTimerBroadcast, ensureTurnTimer,
  });
}

/** Ausente / voltar: vale a partir da próxima mão. Só em mesas cash (em torneio as fichas seguem pagando os blinds). */
export function handleSitOut(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const lobby = lobbyManager.getLobby(client.lobbyId);
  const p = lobby?.game.players.find((x) => x.id === client.playerId);
  if (!lobby || !p || p.isSpectator) return;
  if (lobby.settings.mode !== 'cash') { ws.send(JSON.stringify({ type: 'error', message: 'Em torneio não dá para ficar ausente: as fichas seguem na mesa.' })); return; }
  const on = !!msg.on;
  p.wantSitOut = on;
  p.missedTurns = 0;
  // entre mãos, a troca vale na hora
  if (!lobby.game.handInProgress) lobby.game.applySitOut();
  broadcastGameState(client.lobbyId);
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
  const training = syncTrainingMode(lobby); // mesa de treino: fichas de demonstração, sem carteira
  // Vaga ocupada por um bot: o humano entra na fila e assume a vaga quando a mão acabar.
  if (seat && seat.isSpectator && training && seatedBot(lobby.game)
      && lobby.game.players.filter(p => !p.isSpectator).length >= lobby.settings.maxPlayers) {
    if (!lobby.seatQueue.includes(client.playerId)) lobby.seatQueue.push(client.playerId);
    ws.send(JSON.stringify({ type: 'seatQueued', position: lobby.seatQueue.indexOf(client.playerId) + 1, message: 'O bot sai ao fim da mão e você assume a vaga.' }));
    return;
  }
  const canSit = seat && seat.isSpectator && !lobby.game.handInProgress;
  // Torneio agendado: só inscritos sentam.
  if (lobby.tournamentId && seat && seat.isSpectator && !tournaments.isRegistered(lobby.tournamentId, client.userId)) {
    return err('not_registered', 'Você não está inscrito neste torneio. Inscreva-se na aba Torneios do lobby.');
  }
  // Jogo responsável: pausa, autoexclusão e limite de tempo por sessão valem para qualquer mesa.
  if (seat && seat.isSpectator) {
    const play = rg.canPlay(client.userId);
    if (play.error) return err(play.error, play.message);
    const over = rg.sessionExceeded(client.userId, client.connectedAt);
    if (over) return err(over.error, over.message);
  }
  const seated = lobby.game.players.filter(p => !p.isSpectator).length;
  if (canSit && seated >= lobby.settings.maxPlayers) return err('table_full', 'Mesa cheia: todas as vagas estão ocupadas.');
  let buyIn = lobby.settings.startingChips;
  // Carteira da mesa: quem decide é a mesa, nunca o cliente. Se o cliente indicar outra carteira, recusa.
  const tableWallet = lobby.settings.wallet === 'purchased' ? 'purchased' : 'training';
  if (msg.wallet !== undefined && msg.wallet !== tableWallet) {
    return err('wrong_wallet', tableWallet === 'purchased'
      ? 'Esta mesa usa fichas compradas. As fichas de treino não podem ser usadas aqui.'
      : 'Esta mesa usa fichas de treino. As fichas compradas não podem ser usadas aqui.');
  }
  if (isCash && canSit) {
    const { minBuyIn, maxBuyIn } = lobby.settings;
    buyIn = safeAmount(msg.amount) || minBuyIn;
    if (buyIn < minBuyIn || buyIn > maxBuyIn) {
      return err('buyin_range', `A entrada nesta mesa é de ${minBuyIn.toLocaleString('pt-BR')} a ${maxBuyIn.toLocaleString('pt-BR')} fichas.`);
    }
    if (tableWallet === 'purchased') {
      // Cadastro completo (documento com selfie, e-mail e celular) antes de jogar com fichas compradas
      const ready = kyc.moneyReady(client.userId);
      if (ready.error) return err(ready.error, ready.message);
      // Limite de perda do dia escolhido pelo jogador
      const lossOk = rg.canBuyIn(client.userId, buyIn);
      if (lossOk.error) return err(lossOk.error, lossOk.message);
      // Duas contas do mesmo IP ou do mesmo aparelho não sentam juntas numa mesa paga
      const seatedNow = [];
      clients.forEach((c) => { if (c.lobbyId === lobby.id && lobby.game.players.some((p) => p.id === c.playerId && !p.isSpectator)) seatedNow.push({ userId: c.userId, ip: c.ip, deviceId: c.deviceId }); });
      const conflict = security.seatConflict({ userId: client.userId, ip: client.ip, deviceId: client.deviceId }, seatedNow);
      if (conflict) {
        security.raiseAlert({ kind: 'seat_conflict', severity: 'warning', users: [client.userId, conflict.with], dedupe: `seat_conflict:${[client.userId, conflict.with].sort().join(',')}`,
          title: `Tentativa de sentar na mesma mesa paga ${conflict.reason === 'same_ip' ? 'pelo mesmo IP' : 'pelo mesmo aparelho'} (${client.name})`, detail: { lobby: lobby.settings.name, reason: conflict.reason } });
        return err('same_origin', conflict.reason === 'same_ip'
          ? 'Já existe outro jogador desta mesma conexão de internet sentado nesta mesa. Nas mesas de fichas compradas, cada conexão senta uma vez.'
          : 'Este aparelho já foi usado por outro jogador que está sentado nesta mesa. Nas mesas de fichas compradas isso não é permitido.');
      }
      // Fichas compradas: a reserva passa pelo livro-razão (assíncrono); o assento só é ocupado depois da confirmação.
      sitInPurchased({ ws, client, clients, lobby, lobbyManager, buyIn, err, broadcastGameState })
        .catch((e) => { console.error('sitInPurchased:', e); err('wallet_error', 'Não foi possível concluir a entrada agora. Nenhuma ficha foi perdida.'); });
      return;
    }
    if (!training) {
      const bought = wallet.buyIn(client.userId, client.lobbyId, buyIn);
      if (bought === 'already_seated') return err('already_seated', 'Você já está sentado em uma mesa Cash.');
      if (bought !== 'ok') return err('insufficient_funds', `Saldo insuficiente: a entrada escolhida é de ${buyIn.toLocaleString('pt-BR')} fichas.`);
    }
  }
  const result = lobby.game.sitIn(client.playerId);
  if (!result.success && isCash && canSit && !training) {
    // sitIn refused after we charged: give the buy-in back.
    wallet.refundStake(client.userId, 'cash_buy_in_refund');
  }
  if (result.success) {
    const player = lobby.game.players.find(p => p.id === client.playerId);
    if (player) player.chips = isCash ? buyIn : lobby.settings.startingChips;
    ws.send(JSON.stringify({ type: 'sitInSuccess' }));
    ws.send(JSON.stringify({ type: 'wallet', wallet: 'training', chips: wallet.getBalance(client.userId) }));
    const dealerMsg = getDealerMessage('sitIn', { name: client.name });
    broadcastGameState(client.lobbyId, dealerMsg);
  } else {
    ws.send(JSON.stringify({ type: 'error', message: result.message }));
  }
}

/** Entrada numa mesa de fichas compradas: reserva no livro-razão, confirma e só então senta. Qualquer falha devolve a reserva. */
async function sitInPurchased({ ws, client, clients, lobby, lobbyManager, buyIn, err, broadcastGameState }) {
  const lobbyId = lobby.id;
  const seat = lobby.game.players.filter((p) => !p.isSpectator).length + 1; // ordem de entrada
  const r = await purchased.buyIn({ userId: client.userId, lobbyId, lobbyName: lobby.settings.name, seat, amount: buyIn });
  if (r === 'already_seated') return err('already_seated', 'Você já está sentado em uma mesa Cash.');
  if (r === 'insufficient') return err('insufficient_funds', `Saldo insuficiente de fichas compradas: a entrada escolhida é de ${buyIn.toLocaleString('pt-BR')} fichas.`);
  if (r === 'wallet_off') return err('wallet_off', 'A carteira de fichas compradas está desligada.');
  if (r === 'unavailable') return err('wallet_unavailable', 'A carteira de fichas compradas está indisponível agora. Tente de novo em instantes. Nenhuma ficha foi perdida.');
  if (r !== 'ok') return err('wallet_error', 'Não foi possível reservar as fichas. Tente de novo.');
  // Passou tempo desde o pedido: o jogador ainda está aqui e a mesa continua a mesma?
  const here = clients.get(ws);
  const stillHere = !!here && here.lobbyId === lobbyId && lobbyManager.getLobby(lobbyId) === lobby && lobby.players.has(client.playerId) && !lobby.closing;
  if (!stillHere) { purchased.refundStake(client.userId, 'refund'); return; }
  const result = lobby.game.sitIn(client.playerId);
  if (!result.success) {
    purchased.refundStake(client.userId, 'refund');
    return err('sit_failed', result.message);
  }
  const player = lobby.game.players.find((p) => p.id === client.playerId);
  if (player) player.chips = buyIn;
  ws.send(JSON.stringify({ type: 'sitInSuccess' }));
  const available = await purchased.getAvailable(client.userId).catch(() => null);
  ws.send(JSON.stringify({ type: 'wallet', wallet: 'purchased', chips: available }));
  broadcastGameState(lobbyId, getDealerMessage('sitIn', { name: client.name }));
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