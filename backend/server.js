// backend/server.js
import express from 'express';
import { WebSocketServer } from 'ws';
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

const wss = new WebSocketServer({ server });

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
  const msg = JSON.stringify({ type: 'gameState', state });
  clientRegistry.forEach((ws, client) => {
    if (client.lobbyId === lobbyId && ws.readyState === 1) ws.send(msg);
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

const adminHooks = {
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

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      messageRouter(msg, ws);
    } catch (err) {
      console.error('Non‑JSON message received:', data.toString().slice(0, 80));
    }
  });

  ws.on('close', () => {
    const client = clientRegistry.get(ws);
    if (client) {
      if (client.lobbyId) {
        lobbyManager.leaveLobby(client.lobbyId, client.playerId);
        broadcastGameState(client.lobbyId);
        const msg = getDealerMessage('playerLeft', { name: client.name || 'A player' });
        broadcastDealerMessage(client.lobbyId, msg);
        timerUtils.clearAllTimers(client.lobbyId, clientRegistry);
      }
      timerUtils.clearTimer(ws, clientRegistry);
      clientRegistry.remove(ws);
      broadcastLobbyList();
      broadcastOnlinePlayers();
    }
  });
});

ensureAdminAccount();

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  const protocol = useHttps ? 'wss' : 'ws';
  console.log(`Poker server running on ${protocol}://0.0.0.0:${PORT}`);
});