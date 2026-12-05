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
import { ensureAdminAccount } from './auth.js';
import * as official from './official.js';
import { ADMIN_USERNAME } from './config.js';
import { db } from './db.js';
import { roomsForUser } from './rooms.js';

const app = express();
// Atrás do proxy do Render o IP real vem em X-Forwarded-For; sem isto todos dividiriam o mesmo limite.
app.set("trust proxy", 1);
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
app.disable('x-powered-by');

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

const wss = new WebSocketServer({ server, maxPayload: WS_MAX_PAYLOAD });

const lobbyManager = new LobbyManager();
const clientRegistry = new ClientRegistry();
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
function closeOfficial(id, { force = false } = {}) {
  const lobbyId = officialLobbies.get(id);
  if (!lobbyId) return true;
  const lobby = lobbyManager.getLobby(lobbyId);
  if (lobby && lobby.players.size > 0 && !force) return false;
  if (lobby) {
    // Devolve as fichas de quem ainda está sentado (idempotente) e avisa as pessoas na mesa.
    for (const player of [...lobby.players.values()]) lobbyManager.cashOut(lobby, player);
    clientRegistry.forEach((ws, client) => {
      if (client.lobbyId === lobbyId && ws.readyState === 1) {
        client.lobbyId = null;
        ws.send(JSON.stringify({ type: 'error', code: 'lobby_not_found', message: 'Esta mesa foi encerrada pelo administrador.' }));
      }
    });
    lobbyManager.removeLobby(lobbyId);
  }
  officialLobbies.delete(id);
  broadcastLobbyList();
  return true;
}

const adminHooks = {
  openOfficial(id) { openOfficial(id); broadcastLobbyList(); },
  closeOfficial,
  officialStatus(id) {
    const lobbyId = officialLobbies.get(id);
    const lobby = lobbyId && lobbyManager.getLobby(lobbyId);
    if (!lobby) return { open: false };
    return {
      open: true, lobbyId, players: lobby.players.size,
      tournament: lobby.game.tournament ? lobby.game.tournament.status : null,
    };
  },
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

wss.on('connection', (ws) => {
  ws.isAlive = true;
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
      if (msg.type === 'join') resumeIfHeld(ws);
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
for (const o of official.listOfficial()) openOfficial(o.id);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  const protocol = useHttps ? 'wss' : 'ws';
  console.log(`Poker server running on ${protocol}://0.0.0.0:${PORT}`);
});