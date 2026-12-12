// backend/server.js
import express from 'express';
import { WebSocketServer } from 'ws';
import { viewFor } from './game/stateView.js';
import { createWsLimiter, WS_MAX_PAYLOAD } from './utils/wsLimiter.js';
import { RECONNECT_GRACE_MS } from './constants.js';
import http from 'http';
import https from 'https';
import fs from 'fs';
import cors from 'cors';
import { LobbyManager } from './LobbyManager.js';
import { ClientRegistry } from './ClientRegistry.js';
import { createMessageRouter } from './MessageRouter.js';
import { BroadcastScheduler } from './BroadcastScheduler.js';
import * as timerUtils from './utils/timerUtils.js';
import { getDealerMessage } from './game/dealerMessages.js';
import { MAX_NAME_LENGTH, CHAT_HISTORY_SIZE } from './constants.js';
import { logger } from './utils/logger.js';
import { createAuthRouter } from './authRoutes.js';
import { refundOrphanedStakes } from './wallet.js';
import * as purchasedWallet from './purchased/purchasedWallet.js';
import { ensureAdminAccount } from './auth.js';
import * as official from './official.js';
import * as tournaments from './tournaments.js';
import * as wallet from './wallet.js';
import { ADMIN_USERNAME } from './config.js';
import { db } from './db.js';
import { roomsForUser } from './rooms.js';
import { BotManager } from './bots/BotManager.js';
import { botsEligible, seatedBot, seatedHumans } from './bots/policy.js';
import * as gameHandlers from './handlers/gameHandlers.js';
import * as settings from './settings.js';
import * as house from './house.js';
import * as security from './security.js';
import * as rg from './rg.js';
import * as monitor from './monitor.js';
import * as withdrawals from './purchased/withdrawals.js';
import * as cardGames from './cardgames/manager.js';
import * as blackjack from './blackjack/manager.js';
import * as pwa from './pwa.js';

const app = express();
// Atrás do proxy do Render o IP real vem em X-Forwarded-For; sem isto todos dividiriam o mesmo limite.
app.set("trust proxy", 1);
// CORS: ALLOWED_ORIGINS lista os sites que podem chamar a API de outro domínio ("*" = qualquer um).
// Sem a variável: em produção só o próprio domínio (o app na VPS é servido pelo mesmo Nginx); em desenvolvimento, livre.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const corsOptions = allowedOrigins.includes('*') ? undefined
  : allowedOrigins.length ? { origin: allowedOrigins }
    : process.env.NODE_ENV === 'production'
      ? (req, cb) => {
        const origin = req.headers.origin;
        let same = !origin;
        try { same = same || new URL(origin).host === req.headers.host; } catch { same = false; }
        cb(null, { origin: same });
      }
      : undefined;
if (process.env.NODE_ENV === 'production' && !allowedOrigins.length) console.log('CORS: ALLOWED_ORIGINS não definido; a API só atende o próprio domínio.');
app.use(cors(corsOptions));
app.disable('x-powered-by');
// Cabeçalhos básicos também nas respostas da API (o Nginx acrescenta CSP e o resto no site)
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});

const useHttps = process.env.SSL_KEY_PATH && process.env.SSL_CERT_PATH;
let server;
if (useHttps) {
  const key = fs.readFileSync(process.env.SSL_KEY_PATH);
  const cert = fs.readFileSync(process.env.SSL_CERT_PATH);
  server = https.createServer({ key, cert }, app);
} else {
  server = http.createServer(app);
}

const refunded = refundOrphanedStakes();
if (refunded) console.log(`Refunded ${refunded} buy-in(s) left over from the previous run.`);
// Carteira de fichas compradas (desligada por padrão): devolve as pilhas da última mão, uma única vez, e reenvia o que ficou pendente.
const purchasedInfo = purchasedWallet.init();
if (purchasedInfo.enabled) {
  const rec = purchasedWallet.recoverAtBoot();
  console.log(`Fichas compradas ativas (${purchasedInfo.driver}). Reservas devolvidas no reinício: ${rec.stakes}.`);
}
// Saque por Pix (desligado por padrão; PAYOUTS_MODE=sandbox usa o provedor simulado).
const payoutInfo = withdrawals.init();
if (payoutInfo.enabled) console.log(`Saque ativo (provedor ${payoutInfo.provider}).`);

const wss = new WebSocketServer({ server, maxPayload: WS_MAX_PAYLOAD });

const lobbyManager = new LobbyManager();
const clientRegistry = new ClientRegistry();
// Truco e Pife: partidas em espera ou em jogo no reinício são canceladas e devolvidas; as encerradas são liquidadas.
const cardRec = cardGames.init({
  send(userId, msg) {
    const s = JSON.stringify(msg);
    clientRegistry.forEach((ws, c) => { if (c.userId === userId && ws.readyState === 1) ws.send(s); });
  },
  peers(userId) {
    const out = [];
    clientRegistry.forEach((ws, c) => { if (c.userId === userId) out.push({ userId, ip: c.ip, deviceId: c.deviceId }); });
    return out;
  },
});
if (cardRec.settled || cardRec.cancelled) console.log(`Truco/Pife: ${cardRec.settled} partida(s) liquidada(s), ${cardRec.cancelled} devolvida(s) no reinício.`);
// Blackjack 21: rodadas com resultado gravado são pagas; as que estavam em aberto no reinício são devolvidas.
blackjack.init({
  send(userId, msg) {
    const s = JSON.stringify(msg);
    clientRegistry.forEach((ws, c) => { if (c.userId === userId && ws.readyState === 1) ws.send(s); });
  },
});
const generalChat = [];
const roomChats = new Map();
function getRoomChat(roomId) {
  if (!roomChats.has(roomId)) roomChats.set(roomId, []);
  return roomChats.get(roomId);
}

timerUtils.setTurnTimerRefs({ lobbyManager, clientRegistry, broadcastGameState });

function broadcastGameState(lobbyId, dealerMessage = null) {
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby) return;
  const state = lobby.game.getState();
  if (dealerMessage) state.dealerMessage = dealerMessage;
  // Cada jogador recebe uma versão do estado só com as cartas que pode ver.
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'gameState', state: viewFor(state, client.playerId) }));
    }
  });
}

function broadcastSystemMessage(lobbyId, message) {
  const msg = JSON.stringify({ type: 'system', text: message });
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) ws.send(msg);
  });
}

function broadcastDealerMessage(lobbyId, message) {
  if (!message) return;
  broadcastChat(lobbyId, 'Dealer', message);
}

function broadcastChat(lobbyId, senderName, message) {
  const chatMsg = JSON.stringify({ type: 'chat', sender: senderName, message, timestamp: Date.now() });
  lobbyManager.addChatMessage(lobbyId, senderName, message);
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) ws.send(chatMsg);
  });
}

function broadcastGeneralChat(senderName, message, roomId) {
  const chatMsg = JSON.stringify({ type: 'chat', sender: senderName, message, timestamp: Date.now() });
  const history = getRoomChat(roomId);
  history.push({ sender: senderName, message, timestamp: Date.now() });
  if (history.length > CHAT_HISTORY_SIZE) history.shift();
  clientRegistry.forEach((ws, client) => {
    if (!client.lobbyId && client.roomId === roomId && ws.readyState === 1) ws.send(chatMsg);
  });
}

function broadcastOnlinePlayers() {
  // Cada sala vê só os jogadores que estão no salão dela.
  const byRoom = new Map();
  clientRegistry.forEach((ws, client) => {
    if (!client.lobbyId && client.roomId && ws.readyState === 1) {
      if (!byRoom.has(client.roomId)) byRoom.set(client.roomId, []);
      byRoom.get(client.roomId).push(client.name);
    }
  });
  clientRegistry.forEach((ws, client) => {
    if (!client.lobbyId && client.roomId && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'onlinePlayers', players: byRoom.get(client.roomId) || [] }));
    }
  });
}

function broadcastAchievement(lobbyId, achievement) {
  const achMsg = JSON.stringify({ type: 'achievement', ...achievement });
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) ws.send(achMsg);
  });
}

function broadcastSideBetWin(lobbyId, bettorName, targetName, amount, profit, refunded) {
  const winMsg = JSON.stringify({ type: 'sideBetWin', bettorName, targetName, amount, profit, refunded });
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) ws.send(winMsg);
  });
}

function broadcastAllInSound(lobbyId) {
  const msg = JSON.stringify({ type: 'allInSound' });
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) ws.send(msg);
  });
}

function setupLobbyCallbacks(lobbyId) {
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby) return;
  lobby.game.onStateChange = () => {
    broadcastGameState(lobbyId);
    timerUtils.ensureTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState);
  };
  lobby.game._onTimerReset = () => {
    timerUtils.removeTurnTimer(lobbyId);
  };
}

function broadcastLobbyList() {
  const all = lobbyManager.getLobbyList();
  const cache = new Map();
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId || ws.readyState !== 1) return;
    // Quem ainda não escolheu sala (ou não tem acesso) não recebe mesa nenhuma.
    if (!cache.has(client.roomId)) {
      cache.set(client.roomId, JSON.stringify({
        type: 'lobbyList',
        lobbies: client.roomId ? all.filter((l) => l.roomId === client.roomId) : [],
      }));
    }
    ws.send(cache.get(client.roomId));
  });
}

// ---- Ações do painel admin que afetam jogadores conectados ----
function pushRooms(ws, client) {
  const list = roomsForUser(client.userId, client.isAdmin);
  const allowed = new Set(list.map((r) => r.id));
  ws.send(JSON.stringify({ type: 'rooms', rooms: list }));

  if (client.lobbyId) {
    const lobby = lobbyManager.getLobby(client.lobbyId);
    if (lobby && !allowed.has(lobby.settings.roomId)) {
      const lobbyId = client.lobbyId;
      lobbyManager.leaveLobby(lobbyId, client.playerId);
      broadcastGameState(lobbyId);
      timerUtils.clearAllTimers(lobbyId, clientRegistry);
      client.lobbyId = null;
      client.roomId = null;
      ws.send(JSON.stringify({ type: 'leftLobby' }));
      ws.send(JSON.stringify({ type: 'error', message: 'O administrador removeu o seu acesso a esta sala.' }));
    }
  }
  if (client.roomId && !allowed.has(client.roomId)) {
    client.roomId = null;
    ws.send(JSON.stringify({ type: 'roomSelected', roomId: null }));
  }
}

// ---- Mesas oficiais: ficam abertas mesmo vazias; o painel do administrador cria/edita/fecha ----
const officialLobbies = new Map(); // officialId -> lobbyId
function adminUserId() {
  if (!ADMIN_USERNAME) return null;
  return db.prepare('SELECT id FROM users WHERE username = ?').get(ADMIN_USERNAME)?.id || null;
}
function openOfficial(id) {
  const settings = official.lobbySettings(id);
  if (!settings || officialLobbies.has(id)) return;
  const lobbyId = lobbyManager.createLobby(adminUserId(), settings);
  const lobby = lobbyManager.getLobby(lobbyId);
  lobby.official = id;
  officialLobbies.set(id, lobbyId);
  setupLobbyCallbacks(lobbyId);
}
/** Encerramento seguro: bloqueia novas mãos, espera a mão atual acabar, devolve o saldo da mesa (uma vez) e avisa a todos. */
const closingQueue = new Map(); // lobbyId -> { officialId, reopen, message }
function requestGracefulClose(lobbyId, opts = {}) {
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby) return false;
  lobbyManager.requestClose(lobbyId);
  closingQueue.set(lobbyId, opts);
  broadcastSystemMessage(lobbyId, 'Esta mesa será encerrada ao fim da mão atual. Suas fichas voltam para a carteira.');
  broadcastGameState(lobbyId);
  broadcastLobbyList();
  return true;
}
function finalizeClose(lobbyId, opts) {
  const lobby = lobbyManager.getLobby(lobbyId);
  if (lobby) {
    const users = new Set();
    for (const player of [...lobby.players.values()]) lobbyManager.cashOut(lobby, player); // idempotente
    clientRegistry.forEach((ws, client) => {
      if (client.lobbyId === lobbyId && ws.readyState === 1) {
        users.add(client);
        client.lobbyId = null;
        ws.send(JSON.stringify({ type: 'error', code: 'lobby_not_found', message: opts.message || 'Esta mesa foi encerrada. Suas fichas voltaram para a carteira.' }));
      }
    });
    lobbyManager.removeLobby(lobbyId);
    for (const client of users) {
      const ws = [...clientRegistry.entries()].find(([, c]) => c === client)?.[0];
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'wallet', chips: wallet.getBalance(client.userId) }));
    }
  }
  closingQueue.delete(lobbyId);
  if (opts.officialId) {
    officialLobbies.delete(opts.officialId);
    if (opts.reopen && official.getOfficialRaw(opts.officialId)?.enabled) openOfficial(opts.officialId);
  }
  broadcastLobbyList();
}
function closingTick() {
  for (const [lobbyId, opts] of [...closingQueue.entries()]) {
    const lobby = lobbyManager.getLobby(lobbyId);
    if (!lobby) { closingQueue.delete(lobbyId); continue; }
    const g = lobby.game;
    if (g.handInProgress || g._allInResolving || g._revealInProgress) continue;
    finalizeClose(lobbyId, opts);
  }
}
const closingTimer = setInterval(() => { try { closingTick(); } catch (e) { console.error('[encerramento]', e.message); } }, 1000);
closingTimer.unref?.();

/** Fecha a mesa oficial. force = encerrar com segurança mesmo com gente sentada; sem force, só se estiver vazia. */
function closeOfficial(id, { force = false, reopen = false, keepClosed = false } = {}) {
  const lobbyId = officialLobbies.get(id);
  if (!lobbyId) return true;
  const lobby = lobbyManager.getLobby(lobbyId);
  if (lobby && lobby.players.size > 0 && !force) return false;
  if (!lobby) { officialLobbies.delete(id); return true; }
  const seated = lobby.game.players.some((p) => !p.isSpectator) || lobby.players.size > 0 || lobby.game.handInProgress;
  if (!seated) { finalizeClose(lobbyId, { officialId: id, reopen }); return true; }
  requestGracefulClose(lobbyId, { officialId: id, reopen, message: reopen ? 'A mesa foi reiniciada com novas regras. Suas fichas voltaram para a carteira.' : undefined });
  return true;
}

// ---- Torneios agendados: abre a mesa antes do horário, confere o mínimo, registra a classificação ----
function openTournamentLobby(t) {
  const lobbyId = lobbyManager.createLobby(adminUserId(), {
    roomId: t.room_id, name: t.name, description: 'Torneio agendado', mode: 'tournament',
    startingChips: t.starting_chips, smallBlind: t.small_blind, bigBlind: t.small_blind * 2,
    startAt: t.start_at, levelMinutes: t.level_minutes, maxPlayers: t.max_players, minPlayers: t.min_players, tournamentId: t.id,
  });
  setupLobbyCallbacks(lobbyId);
  tournaments.setStatus(t.id, 'open', { lobbyId });
  broadcastLobbyList();
  return lobbyId;
}

function cancelTournament(id, reason) {
  const t = tournaments.getRaw(id);
  if (!t || ['finished', 'cancelled'].includes(t.status)) return false;
  const lobby = t.lobby_id && lobbyManager.getLobby(t.lobby_id);
  if (lobby) {
    clientRegistry.forEach((ws, client) => {
      if (client.lobbyId === t.lobby_id && ws.readyState === 1) {
        client.lobbyId = null;
        ws.send(JSON.stringify({ type: 'error', code: 'lobby_not_found', message: `Torneio cancelado: ${reason}` }));
      }
    });
    lobbyManager.removeLobby(t.lobby_id);
  }
  tournaments.cancel(id, reason); // cancela e devolve as inscrições cobradas (uma única vez), numa transação
  broadcastLobbyList();
  return true;
}

function tournamentTick() {
  const now = Date.now();
  tournaments.settleCancelled(); // rede de segurança: inscrição de torneio cancelado sempre volta
  house.settlePending();         // rede de segurança: torneio terminado sempre paga o prêmio (uma vez)
  for (const t of tournaments.dueForOpen(now)) openTournamentLobby(t);
  for (const t of tournaments.activeWithLobby()) {
    const lobby = lobbyManager.getLobby(t.lobby_id);
    if (!lobby) {
      if (t.status === 'open' && now < t.start_at) openTournamentLobby(t);           // servidor reiniciou antes do início
      else cancelTournament(t.id, 'o servidor reiniciou durante o torneio');
      continue;
    }
    const g = lobby.game;
    if (t.status === 'open' && now >= t.start_at) {
      const seated = g.players.filter((p) => !p.isSpectator).length;
      if (seated < Math.max(2, t.min_players)) cancelTournament(t.id, `faltaram jogadores (mínimo ${t.min_players}, sentaram ${seated})`);
      else tournaments.setStatus(t.id, 'running');
    } else if (t.status === 'running' && g.tournament?.status === 'finished') {
      tournaments.saveStandings(t.id, g.tournament.standings);
      tournaments.setStatus(t.id, 'finished', { finishedAt: now });
      // Prêmio automático: a casa fica com a taxa (padrão 10%) e o resto é dividido pelos premiados.
      try { house.settleTournament(t.id); } catch (e) { console.error('[casa] prêmio do torneio', t.id, e.message); }
      broadcastLobbyList();
    }
  }
}
// ---- Jogo responsável: lembrete de tempo de jogo para quem está numa mesa ----
const realityTimer = setInterval(() => {
  clientRegistry.forEach((ws, c) => {
    if (!c.lobbyId || !c.connectedAt || ws.readyState !== 1 || !c.userId) return;
    try {
      const st = rg.status(c.userId);
      const every = Math.max(10, st.realityMinutes || rg.DEFAULT_REALITY_MINUTES) * 60_000;
      const elapsed = Date.now() - c.connectedAt;
      if (!c.nextReality) c.nextReality = every;
      if (elapsed >= c.nextReality) {
        c.nextReality = elapsed + every;
        ws.send(JSON.stringify({ type: 'realityCheck', minutes: Math.floor(elapsed / 60_000), lossToday: st.usage.lossDayChips }));
      }
      const over = rg.sessionExceeded(c.userId, c.connectedAt);
      if (over && !c.sessionWarned) { c.sessionWarned = true; ws.send(JSON.stringify({ type: 'realityCheck', minutes: Math.floor(elapsed / 60_000), lossToday: st.usage.lossDayChips, limitReached: true, message: over.message })); }
    } catch (e) { console.error('[jogo responsável]', e.message); }
  });
}, Number(process.env.REALITY_TICK_MS) || 60_000);
realityTimer.unref?.();
// ---- Ausente por muito tempo numa mesa cash: libera o assento (as fichas voltam para a carteira) ----
const SIT_OUT_MAX_MS = Number(process.env.SIT_OUT_MAX_MS) || 10 * 60_000;
const sitOutTimer = setInterval(() => {
  for (const { lobbyId, playerId } of lobbyManager.expiredSitOuts(SIT_OUT_MAX_MS)) {
    const name = lobbyManager.getLobby(lobbyId)?.game.players.find((p) => p.id === playerId)?.name;
    leaveForGood(lobbyId, playerId, name);
    clientRegistry.forEach((ws, c) => {
      if (c.playerId === playerId && c.lobbyId === lobbyId) {
        c.lobbyId = null;
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'leftLobby', reason: 'sit_out_expired' }));
          ws.send(JSON.stringify({ type: 'error', message: 'Você ficou ausente por muito tempo e saiu da mesa. Suas fichas voltaram para a carteira.' }));
        }
      }
    });
  }
}, 30_000);
sitOutTimer.unref?.();
monitor.start();
// Fila de notificações push (persistente; retoma o que ficou pela metade)
if (pwa.pushEnabled()) { pwa.vapidKeys(); pwa.start(); }

const tournamentTimer = setInterval(() => { try { tournamentTick(); } catch (e) { console.error('[torneios]', e.message); } }, 2000);
tournamentTimer.unref?.();

// ---- Aviso geral do lobby (publicado pelo painel; vai para todos os conectados e para quem entrar depois) ----
function sendNotice(ws) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'notice', notice: settings.getNotice() }));
}
function broadcastNotice() {
  clientRegistry.forEach((ws) => sendNotice(ws));
}

function notifyUser(userId, msg) {
  clientRegistry.forEach((ws, client) => {
    if (client.userId === userId && ws.readyState === 1) ws.send(JSON.stringify(msg));
  });
}

// ---- Bots das mesas de treino: jogam pelo mesmo caminho do humano e só entram/saem entre mãos ----
const botManager = new BotManager({
  lobbyManager,
  applyAction: (lobbyId, playerId, name, action, amount) => gameHandlers.applyPlayerAction(lobbyManager, lobbyId, playerId, name, action, amount, {
    clients: clientRegistry, broadcastGameState, broadcastAllInSound,
    stopTurnTimerBroadcast: timerUtils.stopTurnTimerBroadcast, ensureTurnTimer: timerUtils.ensureTurnTimer,
  }),
  broadcastGameState: (id) => broadcastGameState(id),
  broadcastLobbyList: () => broadcastLobbyList(),
  say: (lobbyId, text) => broadcastDealerMessage(lobbyId, text),
  notifyUser,
});
lobbyManager.onRemove = (lobbyId) => botManager.cancel(lobbyId);
botManager.start();

/** Números reais do servidor para o resumo do painel. */
function adminSummary() {
  const users = new Set();
  const atTables = new Set();
  clientRegistry.forEach((ws, client) => {
    if (ws.readyState !== 1) return;
    users.add(client.userId);
    if (client.lobbyId) atTables.add(client.userId);
  });
  let activeTables = 0, handsInProgress = 0, botsSeated = 0, botsInHand = 0, queued = 0, tables = 0;
  for (const lobby of lobbyManager.lobbies.values()) {
    tables++;
    const g = lobby.game;
    const humans = seatedHumans(g).length;
    if (humans > 0 || g.handInProgress) activeTables++;
    if (g.handInProgress) handsInProgress++;
    if (seatedBot(g)) { botsSeated++; if (g.handInProgress) botsInHand++; }
    queued += lobby.seatQueue.length + lobby.waitingList.length;
  }
  const authorized = db.prepare('SELECT COUNT(*) AS n FROM official_tables WHERE allow_bots = 1 AND enabled = 1').get().n;
  return {
    humansConnected: users.size, humansAtTables: atTables.size, tablesOpen: tables, tablesActive: activeTables,
    handsInProgress, botsSeated, botsInHand, queued, botTablesAuthorized: Number(authorized), at: Date.now(),
  };
}

const adminHooks = {
  // O jogador trocou de retrato: atualiza o assento (se estiver sentado) e avisa a mesa.
  avatarChanged(userId, avatar) {
    for (const [lobbyId, lobby] of lobbyManager.lobbies) {
      const p = lobby.game.players.find((x) => x.id === userId);
      if (p) { p.avatar = avatar; broadcastGameState(lobbyId); }
    }
  },
  cancelTournament,
  tournamentChanged() { tournamentTick(); broadcastLobbyList(); },
  openOfficial(id) { openOfficial(id); broadcastLobbyList(); },
  enableOfficial(id) { official.setEnabled(id, true); openOfficial(id); broadcastLobbyList(); },
  disableOfficial(id) { official.setEnabled(id, false); closeOfficial(id, { force: true }); },
  closeOfficial,
  requestGracefulClose,
  cardLive: () => cardGames.liveSummary(),
  blackjackLive: () => blackjack.liveSummary(),
  publicCardTables: () => cardGames.listTables().map((t) => ({ game: t.game, wallet: t.wallet, entry: t.entry, prize: t.prize, feePct: t.feePct })),
  officialStatus(id) {
    const lobbyId = officialLobbies.get(id);
    const lobby = lobbyId && lobbyManager.getLobby(lobbyId);
    if (!lobby) return { open: false };
    return {
      open: true, lobbyId, players: lobby.players.size,
      tournament: lobby.game.tournament ? lobby.game.tournament.status : null,
      seated: lobby.game.players.filter((p) => !p.isSpectator).length,
      capacity: lobby.settings.maxPlayers,
      queue: lobby.seatQueue.length + lobby.waitingList.length,
      handInProgress: !!lobby.game.handInProgress,
      botSeated: !!seatedBot(lobby.game),
      botsEligible: botsEligible(lobby),
      training: !!lobby.trainingMode,
    };
  },
  /** A permissão de bots mudou no banco: aplica na mesa aberta na hora (sem reiniciar). Quem está jogando termina a mão; o bot sai/entra entre mãos. */
  botSettingChanged(id) {
    const lobbyId = officialLobbies.get(id);
    const lobby = lobbyId && lobbyManager.getLobby(lobbyId);
    if (lobby) {
      lobby.settings.allowBots = !!official.getOfficialRaw(id)?.allow_bots;
      botManager.service(lobbyId, lobby);
    }
    broadcastLobbyList();
  },
  summary: adminSummary,
  noticeChanged: broadcastNotice,
  // Vitrine pública da home: só mesas oficiais abertas da sala pública, sem nome de sala, mesa ou jogador.
  publicTables: () => {
    const rid = settings.publicRoomId();
    if (!rid) return [];
    return lobbyManager.getLobbyList()
      .filter((l) => l.roomId === rid && l.official && l.mode === 'cash' && !l.isPrivate && !l.closing)
      .slice(0, 24)
      .map((l) => ({ id: l.id, roomId: l.roomId, maxPlayers: l.maxPlayers, seated: l.seatedCount, minBuyIn: l.minBuyIn, maxBuyIn: l.maxBuyIn, training: !!l.training || !!l.allowBots, wallet: l.wallet }));
  },
  publicRoomChanged: () => { try { broadcastLobbyList(); } catch { /* sem clientes */ } },
  onUserBlocked(userId) {
    clientRegistry.forEach((ws, client) => {
      if (client.userId === userId) ws.close(4001, 'blocked');
    });
  },
  onMembershipChanged(userId) {
    clientRegistry.forEach((ws, client) => {
      if (client.userId === userId && ws.readyState === 1) pushRooms(ws, client);
    });
    broadcastLobbyList();
    broadcastOnlinePlayers();
  },
  onRoomsChanged() {
    clientRegistry.forEach((ws, client) => {
      if (ws.readyState === 1) pushRooms(ws, client);
    });
  },
  roomHasTables(roomId) {
    return lobbyManager.roomHasTables(roomId);
  },
};
app.get('/health', (req, res) => res.json({ ok: true }));
// Versão realmente no ar: só o identificador da release (SHA), gravado pelo deploy em ../VERSION.json. Sem dados sensíveis.
const RELEASE = (() => {
  try {
    const v = JSON.parse(fs.readFileSync(new URL('../VERSION.json', import.meta.url), 'utf8'));
    return { sha: String(v.sha || '').slice(0, 40), builtAt: String(v.builtAt || '') };
  } catch { return { sha: 'dev', builtAt: '' }; }
})();
app.get('/api/version', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(RELEASE); });
app.use('/api', createAuthRouter(adminHooks));

const messageRouter = createMessageRouter({
  lobbyManager,
  clientRegistry,
  broadcastGameState,
  broadcastSystemMessage,
  broadcastChat,
  broadcastGeneralChat,
  broadcastOnlinePlayers,
  broadcastLobbyList,
  broadcastAchievement,
  broadcastSideBetWin,
  broadcastAllInSound,
  setupLobbyCallbacks,
  generalChat,
  getRoomChat,
  timerUtils,
  MAX_NAME_LENGTH,
  CHAT_HISTORY_SIZE,
  broadcastDealerMessage,
  getDealerMessage,
});

const scheduler = new BroadcastScheduler(lobbyManager, clientRegistry, {
  broadcastGameState,
  broadcastChat,
  broadcastSystemMessage,
  broadcastAchievement,
  broadcastSideBetWin,
  broadcastLobbyList,
  broadcastOnlinePlayers,
  broadcastDealerMessage,
}, timerUtils);

scheduler.start();

// Mantém a conexão viva atrás do proxy do Render e detecta conexões mortas.
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 25_000);
heartbeat.unref();

/** Conexão nova do mesmo jogador: se havia assento guardado, devolve a mesa e o estado da mão. */
function resumeIfHeld(ws) {
  const client = clientRegistry.get(ws);
  if (!client || client.lobbyId) return;
  const lobbyId = lobbyManager.resumeSeat(client.playerId);
  if (!lobbyId) return;
  const lobby = lobbyManager.getLobby(lobbyId);
  if (!lobby) return;
  client.lobbyId = lobbyId;
  client.roomId = lobby.settings.roomId;
  ws.send(JSON.stringify({ type: 'joinedLobby', lobbyId, resumed: true, isAdmin: lobbyManager.isAdmin(lobbyId, client.playerId) }));
  timerUtils.removeTurnTimer(lobbyId);
  broadcastGameState(lobbyId);
  timerUtils.ensureTurnTimer(lobbyId, lobbyManager, clientRegistry, broadcastGameState);
  broadcastLobbyList();
  broadcastOnlinePlayers();
}

function leaveForGood(lobbyId, playerId, name) {
  lobbyManager.leaveLobby(lobbyId, playerId);
  broadcastGameState(lobbyId);
  broadcastDealerMessage(lobbyId, getDealerMessage('playerLeft', { name: name || 'A player' }));
  timerUtils.clearAllTimers(lobbyId, clientRegistry);
  broadcastLobbyList();
  broadcastOnlinePlayers();
}

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  // IP de quem conectou (atrás do Nginx: último endereço do X-Forwarded-For, o que o proxy viu). Usado contra várias contas na mesma mesa.
  const xff = String(req?.headers?.['x-forwarded-for'] || '');
  ws._ip = (xff ? xff.split(',').map((s) => s.trim()).filter(Boolean).at(-1) : req?.socket?.remoteAddress) || '';
  // Sem este tratador, uma mensagem acima do limite derrubava o servidor inteiro.
  ws.on('error', (err) => console.warn('Erro de conexão WebSocket:', err.message));
  ws.on('pong', () => { ws.isAlive = true; });
  const limiter = createWsLimiter();
  // Quem não se identifica em 10 s é desconectado.
  const authTimer = setTimeout(() => { if (!clientRegistry.get(ws)) ws.close(4003, 'auth_timeout'); }, 10_000);
  authTimer.unref();

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    if (msg.type !== 'join' && !clientRegistry.get(ws)) return; // só "join" antes de autenticar
    const verdict = limiter(msg.type);
    if (verdict === 'abuse') return ws.close(4008, 'rate_limited');
    if (verdict === 'limited') {
      ws.send(JSON.stringify({ type: 'error', code: 'rate_limited', message: 'Muitas mensagens seguidas. Devagar um pouco.' }));
      return;
    }
    try {
      messageRouter(msg, ws);
      if (msg.type === 'join') {
        const c = clientRegistry.get(ws);
        if (c && !c.connectedAt) {
          c.ip = ws._ip; c.deviceId = String(msg.device || '').slice(0, 64); c.connectedAt = Date.now(); pwa.touchUser(c.userId);
          try { security.recordSeen({ userId: c.userId, ip: c.ip, deviceId: c.deviceId }); } catch (e) { console.error('[segurança]', e.message); }
        }
        resumeIfHeld(ws); if (c) sendNotice(ws);
        if (c) { const cm = cardGames.currentMatchOf(c.userId); if (cm) { cardGames.setOnline(c.userId, true); ws.send(JSON.stringify({ type: 'cg:resume', matchId: cm })); } }
        if (c) { const bt = blackjack.currentTableOf(c.userId); if (bt) { blackjack.setOnline(c.userId, true); ws.send(JSON.stringify({ type: 'bj:resume', instanceId: bt })); } }
      }
      else if (msg.type === 'getRooms') sendNotice(ws);
    } catch (err) {
      console.error('Erro ao tratar mensagem', msg.type, err.message);
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    const client = clientRegistry.get(ws);
    if (!client) return;
    timerUtils.clearTimer(ws, clientRegistry);
    clientRegistry.remove(ws);
    { let still = false; clientRegistry.forEach((w2, c2) => { if (c2.userId === client.userId && w2.readyState === 1) still = true; }); if (!still) { cardGames.setOnline(client.userId, false); blackjack.setOnline(client.userId, false); } }
    if (client.lobbyId) {
      // Outra conexão do mesmo jogador já está ativa (troca de rede/aba): ela assume o assento.
      let other = null;
      clientRegistry.forEach((ws2, c2) => { if (c2.playerId === client.playerId && c2.lobbyId == null && ws2.readyState === 1) other = ws2; });
      if (other) {
        const c2 = clientRegistry.get(other);
        c2.lobbyId = client.lobbyId;
        c2.roomId = client.roomId;
        other.send(JSON.stringify({ type: 'joinedLobby', lobbyId: c2.lobbyId, resumed: true, isAdmin: lobbyManager.isAdmin(c2.lobbyId, c2.playerId) }));
        broadcastGameState(c2.lobbyId);
        return;
      }
      const lobbyId = client.lobbyId;
      const held = lobbyManager.holdSeat(lobbyId, client.playerId, RECONNECT_GRACE_MS, () => leaveForGood(lobbyId, client.playerId, client.name));
      if (held) {
        // Assento guardado: mesa continua; se for a vez dele, o servidor joga por ele.
        broadcastGameState(lobbyId);
        const lobby = lobbyManager.getLobby(lobbyId);
        if (lobby?.game.getState().currentPlayerId === client.playerId) {
          timerUtils.setHeldAutoAction(lobbyId, client.playerId, lobbyManager, broadcastGameState);
        }
      } else {
        leaveForGood(lobbyId, client.playerId, client.name);
      }
    }
    broadcastLobbyList();
    broadcastOnlinePlayers();
  });
});

ensureAdminAccount();
for (const o of official.listOfficial()) if (o.enabled) openOfficial(o.id);

const PORT = process.env.PORT || 3000;
// HOST: na VPS use 127.0.0.1 (só o nginx acessa); no Render o padrão 0.0.0.0 continua valendo.
const HOST = process.env.HOST || '0.0.0.0';
// Desligamento seguro: deploy ou `systemctl restart` não corta mão em andamento.
// Para de aceitar conexões novas, espera as mãos acabarem (até SHUTDOWN_GRACE_MS, padrão 60 s) e sai.
let shuttingDown = false;
const handsRunning = () => { let n = 0; for (const l of lobbyManager.lobbies.values()) if (l.game?.handInProgress) n++; return n; };
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  const grace = process.env.SHUTDOWN_GRACE_MS !== undefined ? Number(process.env.SHUTDOWN_GRACE_MS) : (process.env.POKER_FAST_TEST ? 0 : 60_000);
  console.log(`[${signal}] encerrando; ${handsRunning()} mão(s) em andamento, espera máxima ${Math.round(grace / 1000)} s.`);
  server.close();
  const started = Date.now();
  const timer = setInterval(() => {
    if (handsRunning() > 0 && Date.now() - started < grace) return;
    clearInterval(timer);
    for (const c of wss.clients) { try { c.close(1001, 'servidor reiniciando'); } catch { /* já fechado */ } }
    console.log('Servidor encerrado.');
    process.exit(0);
  }, 250);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, HOST, () => {
  const protocol = useHttps ? 'wss' : 'ws';
  console.log(`Poker server running on ${protocol}://${HOST}:${PORT}`);
});