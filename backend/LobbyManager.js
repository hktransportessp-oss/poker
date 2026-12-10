import crypto from 'node:crypto';
import * as wallet from './wallet.js';
import * as purchased from './purchased/purchasedWallet.js';
import * as house from './house.js';
import * as security from './security.js';
import * as playerStats from './playerStats.js';
import { normalizeRake } from './game/Rake.js';
import { Game } from './game/Game.js';
import { Tournament } from './game/Tournament.js';
import { Player } from './game/Player.js';
import { avatarOf } from './auth.js';
import { botsEligible, seatedBot, seatedHumans } from './bots/policy.js';
import { addToWaitlist, promoteFromWaitlist } from './WaitlistManager.js';
import { addHandHistory, getHandHistory } from './HandHistoryStore.js';
import { addChatMessage, getChatMessages } from './LobbyChatStore.js';
import {
  MAX_PLAYERS,
  DEFAULT_STARTING_CHIPS,
  MAX_STARTING_CHIPS,
  DEFAULT_SMALL_BLIND,
  DEFAULT_BIG_BLIND,
} from './constants.js';

function clampInt(value, min, max, fallback) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

const MAX_MEMBERS = 40; // espectadores incluídos; as vagas para jogar são `maxPlayers`

export class LobbyManager {
  constructor() {
    this.lobbies = new Map();
    this.lobbyChat = new Map();
  }

  createLobby(adminId, settings = {}) {
    const lobbyId = crypto.randomUUID();
    const game = new Game();
    const smallBlind = clampInt(settings.smallBlind, 1, 100000, DEFAULT_SMALL_BLIND);
    const bigBlind = Math.max(smallBlind, clampInt(settings.bigBlind, 1, 200000, DEFAULT_BIG_BLIND));
    const lobby = {
      id: lobbyId,
      game,
      adminId,
      settings: {
        roomId: settings.roomId || null,
        name: settings.name || 'Nova mesa',
        description: settings.description || '',
        password: settings.password || null,
        startingChips: clampInt(settings.startingChips, 100, MAX_STARTING_CHIPS, DEFAULT_STARTING_CHIPS),
        smallBlind: smallBlind,
        bigBlind: bigBlind,
        mode: settings.mode === 'cash' ? 'cash' : 'tournament',
        maxPlayers: clampInt(settings.maxPlayers, 2, MAX_PLAYERS, MAX_PLAYERS),
        minBuyIn: null,
        maxBuyIn: null,
        isPrivate: !!settings.isPrivate,
        allowBots: !!settings.allowBots && settings.wallet !== 'purchased',
        // Carteira que a mesa aceita: 'training' (fichas de treino) ou 'purchased' (fichas compradas). Só mesa cash.
        wallet: settings.wallet === 'purchased' && settings.mode === 'cash' ? 'purchased' : 'training',
        // Taxa da casa (só mesa cash). null = padrão da carteira: compradas 10% com teto de 3 big blinds, treino sem taxa.
        rakePercent: settings.rakePercent ?? null,
        rakeCapBB: settings.rakeCapBB ?? null,
      },
      players: new Map(),
      waitingList: [],
      seatQueue: [], // humanos que querem a vaga ocupada por um bot (troca entre mãos)
      trainingMode: false,
      handHistory: [],
      createdAt: Date.now(),
    };
    lobby.game.smallBlind = lobby.settings.smallBlind;
    lobby.game.bigBlind = lobby.settings.bigBlind;
    lobby.game.startingChips = lobby.settings.startingChips;
    lobby.game.mode = lobby.settings.mode;
    lobby.game.wallet = lobby.settings.wallet;
    if (lobby.settings.mode === 'tournament') {
      const now = Date.now();
      let startAt = Number(settings.startAt);
      // Horário de início: no futuro e em até 14 dias; fora disso, ignora (início manual/todos prontos).
      if (!Number.isFinite(startAt) || startAt < now - 60_000 || startAt > now + 14 * 86_400_000) startAt = null;
      lobby.game.tournament = new Tournament({
        startAt,
        levelMinutes: clampInt(settings.levelMinutes, 1, 60, 5),
        baseSmallBlind: smallBlind,
      });
      lobby.settings.startAt = startAt;
      lobby.settings.levelMinutes = clampInt(settings.levelMinutes, 1, 60, 5);
    }
    {
      const sc = lobby.settings.startingChips;
      lobby.settings.minBuyIn = clampInt(settings.minBuyIn, 1, MAX_STARTING_CHIPS, sc);
      lobby.settings.maxBuyIn = Math.max(lobby.settings.minBuyIn, clampInt(settings.maxBuyIn, 1, MAX_STARTING_CHIPS, lobby.settings.minBuyIn));
    }
    if (settings.tournamentId) lobby.tournamentId = settings.tournamentId;
    lobby.game.tableName = lobby.settings.name;
    lobby.game.maxSeats = lobby.settings.maxPlayers;
    lobby.game.minBuyIn = lobby.settings.minBuyIn;
    lobby.game.maxBuyIn = lobby.settings.maxBuyIn;
    lobby.game.tournamentMin = clampInt(settings.minPlayers, 2, 10, 2);
    lobby.game.adminId = adminId;
    // Cash tables: a player who loses every chip is stood up (can re-buy via Sit In).
    lobby.game.onBust = (p) => (lobby.settings.wallet === 'purchased' ? purchased.bustStake(p.id) : wallet.clearStake(p.id));
    // Fim de mão: guarda a pilha de cada jogador (base da devolução correta se o servidor reiniciar).
    const def = house.defaultRake(lobby.settings.wallet);
    lobby.game.rake = lobby.settings.mode === 'cash'
      ? normalizeRake(lobby.settings.rakePercent ?? def.percent, lobby.settings.rakeCapBB ?? def.capBB) : null;
    lobby.game.onHandEnd = () => {
      const g = lobby.game;
      // Taxa da casa da mão (grava a receita e, na mesa de fichas compradas, a saída da conta da mesa). Antes do checkpoint.
      if (g.lastRake > 0) {
        try {
          house.recordHandRake({ lobbyId, lobbyName: lobby.settings.name, walletKind: lobby.settings.wallet, handId: g.handId, amount: g.lastRake, by: g.lastRakeBy });
        } catch (e) { console.error('[casa] falha ao gravar a taxa da mão:', e.message); }
      }
      try { playerStats.recordHand(g, lobby.settings.wallet); } catch (e) { console.error('[estatísticas] mão:', e.message); }
      if (lobby.settings.wallet === 'purchased') {
        purchased.checkpoint(g.players);
        // Segurança: quem perdeu para quem nesta mão (conluio e passagem de fichas)
        try {
          security.recordHandFlow({ bigBlind: g.bigBlind, players: g.players
            .filter((p) => p.inHandId === g.handId && Number.isFinite(p.handStartChips))
            .map((p) => ({ id: p.id, start: p.handStartChips, end: p.chips, totalBet: p.totalBet || 0, folded: !!p.folded })) });
        } catch (e) { console.error('[segurança] fluxo da mão:', e.message); }
      }
    };
    this.lobbies.set(lobbyId, lobby);
    this.lobbyChat.set(lobbyId, []);
    return lobbyId;
  }

  removeLobby(lobbyId) {
    const lobby = this.lobbies.get(lobbyId);
    if (lobby) {
      this.onRemove?.(lobbyId); // cancela o que estiver agendado para a mesa (ex.: jogada do bot)
      if (lobby.game._nextHandTimer) clearTimeout(lobby.game._nextHandTimer);
      this.lobbies.delete(lobbyId);
      this.lobbyChat.delete(lobbyId);
    }
  }

  /** Marca a mesa como "em encerramento": nenhuma mão nova começa e ninguém mais senta. */
  requestClose(lobbyId) {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return false;
    lobby.closing = true;
    lobby.game.closing = true;
    return true;
  }

  getLobby(lobbyId) {
    return this.lobbies.get(lobbyId);
  }

  roomHasTables(roomId) {
    for (const lobby of this.lobbies.values()) if (lobby.settings.roomId === roomId && !lobby.official) return true;
    return false;
  }

  getLobbyList() {
    const list = [];
    for (const [id, lobby] of this.lobbies.entries()) {
      const game = lobby.game;
      const state = game.getState();
      list.push({
        id,
        roomId: lobby.settings.roomId,
        name: lobby.settings.name,
        description: lobby.settings.description,
        playerCount: lobby.players.size,
        maxPlayers: lobby.settings.maxPlayers,
        seatedCount: game.players.filter((p) => !p.isSpectator).length,
        freeSeats: Math.max(0, lobby.settings.maxPlayers - game.players.filter((p) => !p.isSpectator).length),
        minBuyIn: lobby.settings.minBuyIn,
        maxBuyIn: lobby.settings.maxBuyIn,
        isPrivate: lobby.settings.isPrivate,
        tournamentId: lobby.tournamentId || null,
        closing: !!lobby.closing,
        hasPassword: !!lobby.settings.password,
        mode: lobby.settings.mode,
        topScore: this.getTopScore(lobby),
        waitingCount: lobby.waitingList.length,
        smallBlind: lobby.settings.smallBlind,
        bigBlind: lobby.settings.bigBlind,
        // Taxa da casa da mesa (cash): percentual e teto em fichas (0 = sem teto)
        rake: game.rake ? { percent: game.rake.percent, cap: game.rake.capBB > 0 ? Math.floor(game.rake.capBB * game.bigBlind) : 0 } : null,
        startingChips: lobby.settings.startingChips,
        totalPot: game.pot,
        currentRound: game.currentRound,
        handInProgress: game.handInProgress,
        activePlayerCount: game.getActivePlayers().length,
        official: lobby.official || null,
        allowBots: !!lobby.settings.allowBots,
        wallet: lobby.settings.wallet,
        botsEligible: botsEligible(lobby),
        botsSeated: seatedBot(game) ? 1 : 0,
        training: !!lobby.trainingMode,
        humansSeated: seatedHumans(game).length,
        queueCount: lobby.seatQueue.length + lobby.waitingList.length,
        tournament: game.tournament ? { status: game.tournament.status, startAt: game.tournament.startAt, level: game.tournament.level + 1, registered: game.getActivePlayers().length } : null,
      });
    }
    return list;
  }

  getTopScore(lobby) {
    let top = { name: '', score: 0 };
    for (const player of lobby.players.values()) {
      const score = lobby.game.scores[player.id] || 0;
      if (score > top.score) {
        top = { name: player.name, score };
      }
    }
    return top;
  }

  joinLobby(lobbyId, playerId, playerName, password = null) {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { success: false, message: 'Mesa não encontrada.' };
    if (lobby.players.has(playerId)) return { success: false, message: 'Você já está nesta mesa.' };
    if (lobby.settings.password && lobby.settings.password !== password) {
      return { success: false, message: 'Senha incorreta.' };
    }

    const nameExists = Array.from(lobby.players.values()).some(p => p.name.toLowerCase() === playerName.toLowerCase());
    if (nameExists) {
      return { success: false, message: 'Já há um jogador com esse nome nesta mesa.' };
    }

    if (lobby.players.size >= MAX_MEMBERS) {
      addToWaitlist(lobby, playerId, playerName);
      return { success: false, message: 'Mesa cheia. Você entrou na lista de espera.', waitlisted: true };
    }

    const player = new Player(playerId, playerName);
    try { player.level = playerStats.levelOf(playerId); } catch { /* sem estatística ainda */ }
    player.chips = lobby.settings.startingChips;
    player.avatar = avatarOf(playerId);
    player.isSpectator = true;
    player.ready = false;
    lobby.game.players.push(player);
    lobby.game.scores[playerId] = 0;
    lobby.players.set(playerId, player);
    return { success: true, playerObj: player };
  }

  /**
   * Conexão caiu: guarda o assento por `graceMs`. Retorna true se guardou
   * (só quem está sentado); false → o chamador deve simplesmente sair da mesa.
   */
  holdSeat(lobbyId, playerId, graceMs, onExpire) {
    const lobby = this.lobbies.get(lobbyId);
    const player = lobby?.players.get(playerId);
    if (!lobby || !player || player.isSpectator) return false;
    if (!lobby.held) lobby.held = new Map();
    this.releaseHold(lobby, playerId);
    player.disconnected = true;
    const timer = setTimeout(() => {
      lobby.held?.delete(playerId);
      onExpire();
    }, graceMs);
    timer.unref?.();
    lobby.held.set(playerId, { timer, actionTimer: null, since: Date.now() });
    return true;
  }

  releaseHold(lobby, playerId) {
    const h = lobby.held?.get(playerId);
    if (!h) return false;
    clearTimeout(h.timer);
    clearTimeout(h.actionTimer);
    lobby.held.delete(playerId);
    const p = lobby.players.get(playerId);
    if (p) p.disconnected = false;
    return true;
  }

  /** Jogador voltou: devolve o id da mesa onde o assento estava guardado (ou null). */
  resumeSeat(playerId) {
    for (const [lobbyId, lobby] of this.lobbies.entries()) {
      if (lobby.held?.has(playerId)) {
        this.releaseHold(lobby, playerId);
        return lobbyId;
      }
    }
    return null;
  }

  isHeld(lobbyId, playerId) {
    return !!this.lobbies.get(lobbyId)?.held?.has(playerId);
  }

  leaveLobby(lobbyId, playerId) {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return;
    this.releaseHold(lobby, playerId);
    const player = lobby.players.get(playerId);
    if (player) {
      this.cashOut(lobby, player);
      lobby.game.removePlayer(player.id);
      lobby.players.delete(playerId);
      promoteFromWaitlist(lobby);
    } else {
      lobby.waitingList = lobby.waitingList.filter(w => w.playerId !== playerId);
    }
    lobby.seatQueue = lobby.seatQueue.filter((id) => id !== playerId);
    if (lobby.players.size === 0 && lobby.waitingList.length === 0 && !lobby.official) {
      this.removeLobby(lobbyId);
    }
  }

  /** Cash tables only: return a seated player's remaining stack to their wallet. Idempotent. */
  cashOut(lobby, player) {
    if (lobby.settings.mode !== 'cash') return 0;
    if (player.isSpectator) return 0;
    const amount = Number.isFinite(player.chips) ? Math.floor(player.chips) : 0;
    // Keep isSpectator untouched: removePlayer() may still need to fold this player.
    player.chips = 0;
    // Devolve o saldo e encerra o escrow numa só transação; repetir não paga duas vezes.
    if (lobby.settings.wallet === 'purchased') return purchased.closeStake(player.id, amount, 'cash_out');
    return wallet.settleStake(player.id, amount, 'cash_out');
  }

  /** Jogadores ausentes há mais que `maxMs` numa mesa cash (para liberar o assento). */
  expiredSitOuts(maxMs) {
    const out = [];
    for (const [lobbyId, lobby] of this.lobbies) {
      if (lobby.settings.mode !== 'cash') continue;
      for (const p of lobby.game.players) {
        if (p.sittingOut && p.sitOutSince && Date.now() - p.sitOutSince > maxMs && !(lobby.game.handInProgress && !p.folded)) out.push({ lobbyId, playerId: p.id });
      }
    }
    return out;
  }

  kickPlayer(lobbyId, targetPlayerId, requesterId) {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { success: false, message: 'Mesa não encontrada.' };
    if (lobby.adminId !== requesterId) return { success: false, message: 'Somente o admin pode expulsar jogadores.' };
    this.leaveLobby(lobbyId, targetPlayerId);
    return { success: true };
  }

  setPassword(lobbyId, password, requesterId) {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { success: false, message: 'Mesa não encontrada.' };
    if (lobby.adminId !== requesterId) return { success: false, message: 'Somente o admin pode alterar a senha.' };
    lobby.settings.password = password || null;
    return { success: true };
  }

  addChatMessage(lobbyId, sender, message) {
    addChatMessage(this.lobbyChat, lobbyId, sender, message);
  }

  getChatMessages(lobbyId) {
    return getChatMessages(this.lobbyChat, lobbyId);
  }

  addHandHistory(lobbyId, entry) {
    const lobby = this.lobbies.get(lobbyId);
    if (lobby) addHandHistory(lobby, entry);
  }

  getHandHistory(lobbyId) {
    const lobby = this.lobbies.get(lobbyId);
    return lobby ? getHandHistory(lobby) : [];
  }

  isAdmin(lobbyId, playerId) {
    const lobby = this.lobbies.get(lobbyId);
    return lobby ? lobby.adminId === playerId : false;
  }
}