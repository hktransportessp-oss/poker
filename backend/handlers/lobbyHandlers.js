import { getDealerMessage } from '../game/dealerMessages.js';
import { permissionsOf } from '../permissions.js';
import { userFromToken } from '../auth.js';
import { roomsForUser, canAccess } from '../rooms.js';

export function handleJoin(msg, ws, clients, broadcastLobbyList, broadcastOnlinePlayers, generalChat) {
  const user = userFromToken(msg.token);
  if (!user) {
    ws.send(JSON.stringify({ type: 'error', code: 'auth_required', message: 'Sessão inválida. Faça login novamente.' }));
    return;
  }
  // Prevent the same account from holding two live connections.
  clients.forEach((ws2, c) => {
    if (c.userId === user.id && ws2 !== ws) ws2.close(4000, 'duplicate_session');
  });
  const playerId = user.id;
  clients.set(ws, { playerId, userId: user.id, isAdmin: !!user.isAdmin, roomId: null, name: user.username, lobbyId: null, timeoutId: null });
  ws.send(JSON.stringify({ type: 'joined', playerId, username: user.username, chips: user.chips, isAdmin: !!user.isAdmin, adminPermissions: user.isAdmin ? [] : permissionsOf(user.id) }));
  ws.send(JSON.stringify({ type: 'rooms', rooms: roomsForUser(user.id, !!user.isAdmin) }));
}

/** O salão pede a lista de salas ao abrir (a mensagem automática do join pode chegar antes da tela estar pronta). */
export function handleGetRooms(ws, clients) {
  const client = clients.get(ws);
  if (!client) return;
  ws.send(JSON.stringify({ type: 'rooms', rooms: roomsForUser(client.userId, client.isAdmin), current: client.roomId }));
}

/** O jogador escolhe em qual sala quer ficar no salão. Só salas liberadas para ele. */
export function handleSelectRoom(msg, ws, clients, getRoomChat, broadcastLobbyList, broadcastOnlinePlayers) {
  const client = clients.get(ws);
  if (!client) return;
  const roomId = msg.roomId;
  if (!canAccess(client.userId, client.isAdmin, roomId)) {
    client.roomId = null;
    ws.send(JSON.stringify({ type: 'roomSelected', roomId: null }));
    ws.send(JSON.stringify({ type: 'error', message: 'Você não tem acesso a esta sala.' }));
    return;
  }
  client.roomId = roomId;
  ws.send(JSON.stringify({ type: 'roomSelected', roomId }));
  ws.send(JSON.stringify({ type: 'generalChatHistory', messages: getRoomChat(roomId) }));
  broadcastLobbyList();
  broadcastOnlinePlayers();
}

export function handleCreateLobby(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage, broadcastLobbyList, broadcastOnlinePlayers, setupLobbyCallbacks) {
  const client = clients.get(ws);
  if (!client) return;
  if (!canAccess(client.userId, client.isAdmin, client.roomId)) {
    ws.send(JSON.stringify({ type: 'error', message: 'Escolha uma sala liberada para você antes de criar uma mesa.' }));
    return;
  }
  // Mesa criada por jogador é sempre de treino: a carteira de fichas compradas só existe em mesas oficiais do painel.
  // Taxa da casa também não vem do jogador: mesa de jogador segue o padrão do treino (sem taxa).
  const settings = { ...(msg.settings || {}), roomId: client.roomId, wallet: 'training', allowBots: false, rakePercent: null, rakeCapBB: null };
  const lobbyId = lobbyManager.createLobby(client.playerId, settings);
  const joinResult = lobbyManager.joinLobby(lobbyId, client.playerId, client.name, settings.password);
  if (joinResult.success) {
    client.lobbyId = lobbyId;
    ws.send(JSON.stringify({ type: 'lobbyCreated', lobbyId, isAdmin: true }));
    setupLobbyCallbacks(lobbyId);
    const dealerMsg = getDealerMessage('lobbyCreated', { name: client.name });
    broadcastGameState(lobbyId, dealerMsg);
    broadcastLobbyList();
    broadcastOnlinePlayers();
  } else {
    lobbyManager.removeLobby(lobbyId);
    ws.send(JSON.stringify({ type: 'error', message: joinResult.message }));
  }
}

export function handleJoinLobby(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage, broadcastLobbyList, broadcastOnlinePlayers, setupLobbyCallbacks) {
  const client = clients.get(ws);
  if (!client) return;
  const { lobbyId, password } = msg;
  const target = lobbyManager.getLobby(lobbyId);
  if (!target) {
    ws.send(JSON.stringify({ type: 'error', code: 'lobby_not_found', message: 'Esta mesa foi encerrada ou não existe.' }));
    return;
  }
  if (!canAccess(client.userId, client.isAdmin, target.settings.roomId)) {
    ws.send(JSON.stringify({ type: 'error', code: 'no_room_access', message: 'Você não tem acesso à sala desta mesa. Peça ao administrador para liberar.' }));
    return;
  }
  if (target.settings.password && !password && !target.players.has(client.playerId)) {
    ws.send(JSON.stringify({ type: 'error', code: 'password_required', message: 'Esta mesa tem senha.' }));
    return;
  }
  if (client.lobbyId === lobbyId && target.players.has(client.playerId)) {
    // Já está sentado nesta mesa (reconexão): só confirma e reenvia o estado.
    ws.send(JSON.stringify({ type: 'joinedLobby', lobbyId, resumed: true, isAdmin: lobbyManager.isAdmin(lobbyId, client.playerId) }));
    broadcastGameState(lobbyId);
    return;
  }
  const joinResult = lobbyManager.joinLobby(lobbyId, client.playerId, client.name, password);
  if (joinResult.success) {
    if (client.lobbyId) {
      lobbyManager.leaveLobby(client.lobbyId, client.playerId);
    }
    client.lobbyId = lobbyId;
    client.roomId = target.settings.roomId;
    ws.send(JSON.stringify({ type: 'joinedLobby', lobbyId, isAdmin: lobbyManager.isAdmin(lobbyId, client.playerId) }));
    setupLobbyCallbacks(lobbyId);
    const dealerMsg = getDealerMessage('playerJoined', { name: client.name });
    broadcastGameState(lobbyId, dealerMsg);
    broadcastLobbyList();
    broadcastOnlinePlayers();
  } else if (joinResult.waitlisted) {
    ws.send(JSON.stringify({ type: 'waitlisted', lobbyId }));
  } else {
    const code = joinResult.message === 'Senha incorreta.' ? 'wrong_password' : undefined;
    ws.send(JSON.stringify({ type: 'error', code, message: joinResult.message }));
  }
}

export function handleLeaveLobby(ws, clients, lobbyManager, broadcastGameState, broadcastDealerMessage, broadcastLobbyList, broadcastOnlinePlayers) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  lobbyManager.leaveLobby(client.lobbyId, client.playerId);
  const dealerMsg = getDealerMessage('playerLeft', { name: client.name });
  broadcastGameState(client.lobbyId, dealerMsg);
  client.lobbyId = null;
  ws.send(JSON.stringify({ type: 'leftLobby' }));
  broadcastLobbyList();
  broadcastOnlinePlayers();
}

export function handleReturnToLobby(ws, clients, lobbyManager, broadcastGameState, broadcastDealerMessage, broadcastLobbyList, broadcastOnlinePlayers, clearAllTimers) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  clearAllTimers(client.lobbyId, clients);
  lobbyManager.leaveLobby(client.lobbyId, client.playerId);
  const dealerMsg = getDealerMessage('playerLeft', { name: client.name });
  broadcastGameState(client.lobbyId, dealerMsg);
  client.lobbyId = null;
  ws.send(JSON.stringify({ type: 'leftLobby' }));
  broadcastLobbyList();
  broadcastOnlinePlayers();
}

export function handleListLobbies(ws, clients, broadcastLobbyList, broadcastOnlinePlayers) {
  broadcastLobbyList();
  broadcastOnlinePlayers();
}

export function handleLobbyChat(msg, ws, clients, broadcastGeneralChat) {
  const client = clients.get(ws);
  if (client && client.roomId && typeof msg.message === 'string' && msg.message.trim()) {
    broadcastGeneralChat(client.name, msg.message.substring(0, 200), client.roomId);
  }
}

export function handleKickPlayer(msg, ws, clients, lobbyManager, broadcastGameState, broadcastSystemMessage, broadcastLobbyList, broadcastOnlinePlayers) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const { targetId } = msg;
  const result = lobbyManager.kickPlayer(client.lobbyId, targetId, client.playerId);
  if (result.success) {
    const dealerMsg = getDealerMessage('playerKicked', { name: '' });
    broadcastGameState(client.lobbyId, dealerMsg);
    broadcastLobbyList();
    broadcastOnlinePlayers();
  } else {
    ws.send(JSON.stringify({ type: 'error', message: result.message }));
  }
}

export function handleSetPassword(msg, ws, clients, lobbyManager) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const { password } = msg;
  const result = lobbyManager.setPassword(client.lobbyId, password, client.playerId);
  if (result.success) {
    ws.send(JSON.stringify({ type: 'passwordSet', message: 'Senha atualizada.' }));
  } else {
    ws.send(JSON.stringify({ type: 'error', message: result.message }));
  }
}

export function handleGetHandHistory(msg, ws, clients, lobbyManager) {
  const client = clients.get(ws);
  if (!client || !client.lobbyId) return;
  const history = lobbyManager.getHandHistory(client.lobbyId);
  ws.send(JSON.stringify({ type: 'handHistory', history }));
}