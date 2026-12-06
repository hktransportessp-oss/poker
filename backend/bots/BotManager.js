// backend/bots/BotManager.js — coloca, joga e retira o bot das mesas de treino.
// Regras: no máximo 1 bot por mesa; ele só entra ou sai ENTRE mãos; as jogadas passam pelo mesmo
// caminho do jogador humano (applyAction → game.playerAction → validateAction); toda ação agendada
// é cancelada quando o turno muda ou a mesa fecha.
import crypto from 'node:crypto';
import { Player } from '../game/Player.js';
import { buildView, decide } from './strategy.js';
import { botsEligible, seatedHumans, seatedBot, anyBot, syncTrainingMode } from './policy.js';

const FAST = process.env.POKER_FAST_TEST === '1';
export const TICK_MS = FAST ? 40 : 500;
const THINK_MIN_MS = FAST ? 20 : 900;
const THINK_MAX_MS = FAST ? 60 : 2200;

// Nomes com espaço: ninguém consegue se cadastrar com um deles (usuário só aceita letras, números e "_").
const PERSONAS = [
  { name: 'Bot Aurora', avatar: 'ruiva' },
  { name: 'Bot Cadu', avatar: 'capitao' },
  { name: 'Bot Dora', avatar: 'madame' },
  { name: 'Bot Gil', avatar: 'banqueiro' },
];

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export class BotManager {
  /**
   * @param deps.lobbyManager
   * @param deps.applyAction(lobbyId, playerId, name, action, amount)  mesmo fluxo do jogador humano
   * @param deps.broadcastGameState(lobbyId) / broadcastLobbyList() / say(lobbyId, text) / notifyUser(userId, msg)
   * @param deps.rng  () => [0,1) para testes
   */
  constructor(deps) {
    this.d = deps;
    this.rng = deps.rng || Math.random;
    this.pending = new Map(); // lobbyId -> { key, handle }
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { try { this.tick(); } catch (e) { console.error('[bots]', e.message); } }, TICK_MS);
    this.timer.unref?.();
  }
  stop() {
    clearInterval(this.timer); this.timer = null;
    for (const id of [...this.pending.keys()]) this.cancel(id);
  }

  cancel(lobbyId) {
    const p = this.pending.get(lobbyId);
    if (p) { clearTimeout(p.handle); this.pending.delete(lobbyId); }
  }

  tick() {
    const lm = this.d.lobbyManager;
    for (const id of [...this.pending.keys()]) if (!lm.getLobby(id)) this.cancel(id); // mesa fechou
    for (const [lobbyId, lobby] of lm.lobbies) this.service(lobbyId, lobby);
  }

  /** Mesmo teste do motor para "há uma mão acontecendo": o bot não entra nem sai durante ela. */
  static busy(game) { return game.handInProgress || game._allInResolving || game._revealInProgress || game.paused; }

  service(lobbyId, lobby) {
    const game = lobby.game;
    if (!lobby.official) return;
    syncTrainingMode(lobby);
    if (!lobby.settings.allowBots && !anyBot(game)) { this.cancel(lobbyId); return; }
    if (!BotManager.busy(game)) { this.cancel(lobbyId); this.reconcile(lobbyId, lobby); }
    else this.maybeAct(lobbyId, lobby);
  }

  // ---------- entrar e sair (só entre mãos) ----------

  reconcile(lobbyId, lobby) {
    const game = lobby.game;
    let changed = false;
    const eligible = botsEligible(lobby) && !lobby.closing;
    this.cleanQueue(lobby);

    const bot = anyBot(game);
    if (bot) {
      const humans = seatedHumans(game);
      const queued = lobby.seatQueue.length > 0;
      const leave = !botsEligible(lobby) || !lobby.trainingMode || humans.length === 0 || humans.length > 1 || queued || bot.isSpectator || bot.chips <= 0;
      if (leave) { this.removeBot(lobbyId, lobby, bot, queued ? 'outro jogador está na fila' : 'fim do treino'); changed = true; }
    }

    // Vaga livre + gente na fila: o humano da fila senta (troca entre mãos).
    while (lobby.seatQueue.length && game.players.filter((p) => !p.isSpectator).length < lobby.settings.maxPlayers && !lobby.closing) {
      const userId = lobby.seatQueue.shift();
      if (this.seatQueued(lobbyId, lobby, userId)) changed = true;
    }

    if (eligible && lobby.trainingMode && !anyBot(game) && lobby.seatQueue.length === 0) {
      const humans = seatedHumans(game);
      const free = lobby.settings.maxPlayers - game.players.filter((p) => !p.isSpectator).length;
      if (humans.length === 1 && free >= 1) { this.addBot(lobbyId, lobby, humans[0]); changed = true; }
    }
    if (changed) { this.d.broadcastGameState(lobbyId); this.d.broadcastLobbyList(); }
  }

  cleanQueue(lobby) {
    lobby.seatQueue = lobby.seatQueue.filter((uid, i, a) => {
      const p = lobby.game.players.find((x) => x.id === uid);
      return a.indexOf(uid) === i && p && p.isSpectator && lobby.players.has(uid);
    });
  }

  addBot(lobbyId, lobby, human) {
    const game = lobby.game;
    const used = new Set(game.players.map((p) => p.name));
    const persona = PERSONAS.find((x) => !used.has(x.name)) || PERSONAS[0];
    const bot = new Player(`bot-${crypto.randomUUID().slice(0, 8)}`, persona.name);
    bot.isBot = true;
    bot.avatar = persona.avatar;
    bot.isSpectator = false;
    bot.ready = true;
    // Fichas de demonstração: mesma pilha do humano (dentro da faixa da mesa), sem carteira nenhuma.
    bot.chips = clamp(human.chips, lobby.settings.minBuyIn, lobby.settings.maxBuyIn);
    game.players.push(bot);
    game.scores[bot.id] = 0;
    this.d.say(lobbyId, `${bot.name} sentou na mesa de treino (fichas de demonstração).`);
    // Mesmo gatilho do "Pronto": se todos já estavam prontos, a mão começa.
    const active = game.getActivePlayers();
    if (game.canAutoStart() && active.length >= 2 && !game.firstHandStarted && active.every((p) => p.ready)) {
      game.firstHandStarted = true;
      game.startHand();
    }
  }

  removeBot(lobbyId, lobby, bot, why) {
    this.cancel(lobbyId);
    lobby.game.removePlayer(bot.id); // entre mãos: só tira da mesa (não há aposta para desistir)
    lobby.players.delete(bot.id);
    this.d.say(lobbyId, `${bot.name} saiu da mesa (${why}).`);
  }

  seatQueued(lobbyId, lobby, userId) {
    const game = lobby.game;
    const seat = game.players.find((p) => p.id === userId);
    if (!seat || !seat.isSpectator) return false;
    const r = game.sitIn(userId);
    if (!r.success) return false;
    seat.chips = lobby.settings.minBuyIn; // mesa de treino: fichas de demonstração, sem carteira
    this.d.notifyUser(userId, { type: 'sitInSuccess' });
    this.d.say(lobbyId, `${seat.name} assumiu a vaga que estava na fila.`);
    return true;
  }

  // ---------- jogar ----------

  turnKey(game, bot) {
    return [game.handNumber || 0, game.currentRound, game.communityCards.length, game.currentBet, game.pot, bot.currentBet, bot.chips].join('|');
  }

  maybeAct(lobbyId, lobby) {
    const game = lobby.game;
    const bot = seatedBot(game);
    const myTurn = bot && game.handInProgress && game.waitingForAction && !game.paused && !game._allInResolving
      && game.currentPlayerIndex === bot.id && !bot.folded && !bot.isAllIn;
    if (!myTurn) { this.cancel(lobbyId); return; } // o turno mudou: nada de ação velha
    const key = this.turnKey(game, bot);
    const cur = this.pending.get(lobbyId);
    if (cur && cur.key === key) return;
    this.cancel(lobbyId);
    const delay = THINK_MIN_MS + this.rng() * (THINK_MAX_MS - THINK_MIN_MS);
    const handle = setTimeout(() => { this.pending.delete(lobbyId); this.act(lobbyId, key); }, delay);
    handle.unref?.();
    this.pending.set(lobbyId, { key, handle });
  }

  act(lobbyId, key) {
    const lobby = this.d.lobbyManager.getLobby(lobbyId);
    if (!lobby) return;
    const game = lobby.game;
    const bot = seatedBot(game);
    if (!bot || game.paused || !game.handInProgress || game.currentPlayerIndex !== bot.id || this.turnKey(game, bot) !== key) return;
    const view = buildView(game, bot.id);
    const choice = decide(view, this.rng);
    this.d.applyAction(lobbyId, bot.id, bot.name, choice.action, choice.amount || 0);
    // O motor recusou (jogada ilegal)? Cai para a jogada segura, também pelo motor.
    if (game.handInProgress && game.currentPlayerIndex === bot.id && this.turnKey(game, bot) === key) {
      this.d.applyAction(lobbyId, bot.id, bot.name, view.toCall === 0 ? 'check' : 'fold', 0);
      if (game.handInProgress && game.currentPlayerIndex === bot.id && this.turnKey(game, bot) === key) {
        console.error('[bots] o motor recusou todas as jogadas do bot; mão deixada para o temporizador da mesa');
      }
    }
  }

  // ---------- números do painel ----------
  botsSeated() {
    let n = 0;
    for (const lobby of this.d.lobbyManager.lobbies.values()) if (seatedBot(lobby.game)) n++;
    return n;
  }
}
