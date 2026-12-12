// backend/MessageRouter.js
import * as lobbyHandlers from './handlers/lobbyHandlers.js';
import * as gameHandlers from './handlers/gameHandlers.js';
import * as cardHandlers from './handlers/cardHandlers.js';
import * as blackjackHandlers from './handlers/blackjackHandlers.js';

export function createMessageRouter(deps) {
  const {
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
    broadcastDealerMessage,
  } = deps;

  return function route(msg, ws) {
    const { type } = msg;
    if (type.startsWith('cg:')) {
      cardHandlers.handle(msg, ws, clientRegistry); // Truco e Pife
    } else if (type.startsWith('bj:')) {
      blackjackHandlers.handle(msg, ws, clientRegistry); // Blackjack 21
    } else if (type === 'join') {
      lobbyHandlers.handleJoin(msg, ws, clientRegistry, broadcastLobbyList, broadcastOnlinePlayers, generalChat);
    } else if (type === 'getRooms') {
      lobbyHandlers.handleGetRooms(ws, clientRegistry);
    } else if (type === 'selectRoom') {
      lobbyHandlers.handleSelectRoom(msg, ws, clientRegistry, getRoomChat, broadcastLobbyList, broadcastOnlinePlayers);
    } else if (type === 'createLobby') {
      lobbyHandlers.handleCreateLobby(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage, broadcastLobbyList, broadcastOnlinePlayers, setupLobbyCallbacks);
    } else if (type === 'joinLobby') {
      lobbyHandlers.handleJoinLobby(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage, broadcastLobbyList, broadcastOnlinePlayers, setupLobbyCallbacks);
    } else if (type === 'leaveLobby') {
      lobbyHandlers.handleLeaveLobby(ws, clientRegistry, lobbyManager, broadcastGameState, broadcastDealerMessage, broadcastLobbyList, broadcastOnlinePlayers);
    } else if (type === 'returnToLobby') {
      lobbyHandlers.handleReturnToLobby(ws, clientRegistry, lobbyManager, broadcastGameState, broadcastDealerMessage, broadcastLobbyList, broadcastOnlinePlayers, timerUtils.clearAllTimers);
    } else if (type === 'listLobbies') {
      lobbyHandlers.handleListLobbies(ws, clientRegistry, broadcastLobbyList, broadcastOnlinePlayers);
    } else if (type === 'lobbyChat') {
      lobbyHandlers.handleLobbyChat(msg, ws, clientRegistry, broadcastGeneralChat);
    } else if (type === 'resetLobby') {
      gameHandlers.handleResetLobby(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage, timerUtils.clearAllTimers, broadcastDealerMessage);
    } else if (type === 'action') {
      gameHandlers.handleAction(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastAllInSound, timerUtils.stopTurnTimerBroadcast, timerUtils.ensureTurnTimer);
    } else if (type === 'ready') {
      gameHandlers.handleReady(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage);
    } else if (type === 'sitIn') {
      gameHandlers.handleSitIn(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage);
    } else if (type === 'ping') {
      // o app confere se a conexão continua viva ao voltar do segundo plano ou trocar de rede
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
    } else if (type === 'sitOut') {
      gameHandlers.handleSitOut(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage);
    } else if (type === 'toggleBeginner') {
      gameHandlers.handleToggleBeginner(msg, ws, clientRegistry, broadcastSystemMessage);
    } else if (type === 'chat') {
      gameHandlers.handleChat(msg, ws, clientRegistry, broadcastChat);
    } else if (type === 'sideBet') {
      gameHandlers.handleSideBet(msg, ws, clientRegistry, lobbyManager, broadcastChat, broadcastGameState);
    } else if (type === 'reveal') {
      gameHandlers.handleReveal(msg, ws, clientRegistry, lobbyManager, broadcastGameState);
    } else if (type === 'pause') {
      gameHandlers.handlePause(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage, timerUtils.clearAllTimers);
    } else if (type === 'resume') {
      gameHandlers.handleResume(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage, timerUtils.ensureTurnTimer);
    } else if (type === 'kickPlayer') {
      lobbyHandlers.handleKickPlayer(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastSystemMessage, broadcastLobbyList, broadcastOnlinePlayers);
    } else if (type === 'setPassword') {
      lobbyHandlers.handleSetPassword(msg, ws, clientRegistry, lobbyManager);
    } else if (type === 'startTournament') {
      gameHandlers.handleStartTournament(msg, ws, clientRegistry, lobbyManager, broadcastGameState, broadcastLobbyList);
    } else if (type === 'getHandHistory') {
      lobbyHandlers.handleGetHandHistory(msg, ws, clientRegistry, lobbyManager);
    } else if (type === 'privateMessage') {
      gameHandlers.handlePrivateMessage(msg, ws, clientRegistry, lobbyManager);
    }
  };
}