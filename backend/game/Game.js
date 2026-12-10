import crypto from 'node:crypto';
// backend/game/Game.js
import { Player } from './Player.js';
import { Deck } from './Deck.js';
import { HandEvaluator } from './HandEvaluator.js';
import * as BettingRound from './BettingRound.js';
import * as PotManager from './PotManager.js';
import { computeRake, attributeRake } from './Rake.js';
import { Tournament } from './Tournament.js';
import { checkAchievements } from './AchievementTracker.js';
import { startHand, postBlind } from './HandLifecycle.js';
import { validateAction } from './PlayerActionValidator.js';
import { DEFAULT_STARTING_CHIPS, DEFAULT_SMALL_BLIND, DEFAULT_BIG_BLIND, RESUME_HAND_START_DELAY_MS, AUTO_HAND_START_DELAY_MS } from '../constants.js';

export class Game {
  constructor() {
    this.players = [];
    this.deck = null;
    this.communityCards = [];
    this.pot = 0;
    this.currentRound = 'preflop';
    this.currentPlayerIndex = 0;
    this.smallBlind = DEFAULT_SMALL_BLIND;
    this.bigBlind = DEFAULT_BIG_BLIND;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.lastRaiseBy = null;
    this.waitingForAction = false;
    this.dealerIndex = 0;
    this.winner = null;
    this.handInProgress = false;
    this.actedPlayers = new Set();
    this.scores = {};
    this.sideBets = [];
    this.sideBetResults = [];
    this.firstHandStarted = false;
    this.paused = false;
    this._nextHandTimer = null;
    this._consecutiveWins = {};
    this._allInResolving = false;
    this._revealInProgress = false;
    this.startingChips = DEFAULT_STARTING_CHIPS;
    this.mode = 'tournament';
    this.onStateChange = null;
    this.adminId = null;
    this.tournament = null; // preenchido nas mesas de torneio (ver Tournament.js)
    this.rake = null;       // { percent, capBB } nas mesas cash com taxa da casa (ver Rake.js)
    this.lastRake = 0;      // taxa da última mão
    this.lastRakeBy = [];   // [{ id, amount }]: quem pagou a taxa da última mão
    this.handId = null;     // identificador único da mão (referência da taxa no livro-razão)
  }

  addPlayer(name, isSpectator = true) {
    const id = crypto.randomUUID();
    const player = new Player(id, name);
    player.isSpectator = isSpectator;
    player.ready = false;
    this.players.push(player);
    this.scores[id] = 0;
    console.log(`Player ${name} joined as ${isSpectator ? 'spectator' : 'player'}, total: ${this.players.length}`);
    return id;
  }

  removePlayer(id) {
    const leaving = this.players.find(p => p.id === id);
    if (this.handInProgress && leaving && !leaving.isSpectator && !leaving.folded) {
      const wasTurn = this.currentPlayerIndex === id && this.waitingForAction;
      if (wasTurn && !leaving.isAllIn) {
        this.playerAction(id, 'fold'); // desiste na vez dele; o motor avança ou premia o último
      } else {
        // Sai fora da vez: a aposta fica no pote como "dinheiro morto" e ele conta como desistente.
        leaving.folded = true;
        this.actedPlayers.add(id);
        if (wasTurn) {
          BettingRound.nextPlayer(this);
          if (this.onStateChange) this.onStateChange();
        } else {
          this.checkForSoloSurvivor();
          if (this.handInProgress) BettingRound.checkRoundComplete(this);
        }
      }
    }
    if (this.tournament && leaving) this.tournament.onLeave(this, leaving);
    this.players = this.players.filter(p => p.id !== id);
    delete this.scores[id];
    this.tournament?.checkFinish(this);
    const activePlayers = this.getActivePlayers();
    if (activePlayers.length < 2) {
      this.handInProgress = false;
      this.firstHandStarted = false;
    }
  }

  getActivePlayers() {
    return this.players.filter(p => !p.isSpectator && !p.sittingOut);
  }

  /** Aplica os pedidos de ausência (só entre mãos, para não mudar a lista de jogadores no meio de uma mão). Só em mesas cash. */
  applySitOut() {
    if (this.mode !== 'cash') { for (const p of this.players) { p.sittingOut = false; } return; }
    for (const p of this.players) {
      if (p.isSpectator) { p.sittingOut = false; continue; }
      if (p.wantSitOut && !p.sittingOut) { p.sittingOut = true; p.sitOutSince = Date.now(); }
      else if (!p.wantSitOut && p.sittingOut) { p.sittingOut = false; p.sitOutSince = null; }
      // fora da mão: nenhuma regra que olha "quem não desistiu" pode contar com ele
      if (p.sittingOut) { p.folded = true; p.holeCards = []; p.currentBet = 0; p.totalBet = 0; p.isAllIn = false; }
    }
  }

  sitIn(playerId) {
    const player = this.players.find(p => p.id === playerId);
    if (!player) return { success: false, message: 'Jogador não encontrado.' };
    if (!player.isSpectator) return { success: false, message: 'Você já está na partida.' };
    if (this.maxSeats && this.players.filter(p => !p.isSpectator).length >= this.maxSeats) return { success: false, message: 'Mesa cheia: todas as vagas estão ocupadas.' };
    if (this.tournament) {
      if (this.tournament.status === 'running') return { success: false, message: 'As inscrições deste torneio já foram encerradas.' };
      if (this.tournament.status === 'finished') return { success: false, message: 'Este torneio já terminou.' };
    }
    if (this.handInProgress) return { success: false, message: 'Não é possível sentar durante uma mão.' };
    player.isSpectator = false;
    player.chips = this.startingChips;
    player.ready = false;
    console.log(`${player.name} sat in the game.`);
    const active = this.getActivePlayers();
    if (this.canAutoStart() && active.length >= 2 && !this.handInProgress && !this.firstHandStarted && active.every(p => p.ready)) {
      this.firstHandStarted = true;
      this.startHand();
    }
    return { success: true };
  }

  toggleReady(playerId) {
    const player = this.players.find(p => p.id === playerId);
    if (!player || player.isSpectator) return { success: false, message: 'Você não é um jogador da partida.' };
    if (this.handInProgress) return { success: false, message: 'A partida já está em andamento.' };
    player.ready = !player.ready;
    console.log(`${player.name} is now ${player.ready ? 'ready' : 'not ready'}`);
    const active = this.getActivePlayers();
    if (this.canAutoStart() && active.length >= 2 && active.every(p => p.ready) && !this.handInProgress && !this.firstHandStarted) {
      console.log('All active players ready for first hand! Starting...');
      this.firstHandStarted = true;
      this.startHand();
    }
    return { success: true, ready: player.ready };
  }

  /** Torneio com horário marcado só começa no horário (ou pelo dono); os demais começam quando todos estão prontos. */
  canAutoStart() {
    return !(this.tournament && this.tournament.startAt != null);
  }

  /** Dono da mesa inicia o torneio antes do horário (mínimo 2 inscritos). */
  startTournament() {
    const t = this.tournament;
    if (!t || t.status !== 'registration') return { success: false, message: 'O torneio já começou ou terminou.' };
    const need = Math.max(2, this.tournamentMin || 2);
    if (t.registered(this).length < need) return { success: false, message: `São necessários pelo menos ${need} inscritos.` };
    if (this.handInProgress) return { success: false, message: 'Aguarde a mão atual.' };
    this.firstHandStarted = true;
    this.startHand();
    return { success: true };
  }

  startHand() {
    if (this._onTimerReset) this._onTimerReset();
    if (this.closing) return;
    if (this.tournament?.status === 'finished') return;
    if (this.tournament?.status === 'registration') this.tournament.begin(this);
    startHand(this);
    this._revealInProgress = false;
  }

  postBlind(player, amount) {
    postBlind(this, player, amount);
  }

  playerAction(playerId, action, amount = 0) {
    if (this._revealInProgress) return;
    // O servidor nunca confia no valor recebido: só números inteiros finitos e não negativos.
    if (typeof amount !== 'number' || !Number.isFinite(amount)) amount = 0;
    amount = Math.max(0, Math.min(Math.floor(amount), Number.MAX_SAFE_INTEGER));
    if (!['fold', 'check', 'call', 'raise', 'allin'].includes(action)) return;
    const validation = validateAction(this, playerId);
    if (!validation) return;
    const { player, toCall } = validation;

    console.log(`${player.name} action: ${action}, toCall=${toCall}, chips=${player.chips}`);

    player.lastAction = { type: action, amount: amount || 0, timestamp: Date.now() };
    player.missedTurns = 0;
    if (this.currentRound === 'preflop' && (action === 'call' || action === 'raise' || action === 'allin')) {
      player.vpipHand = true;
      if (action !== 'call') player.pfrHand = true;
    }

    if (action === 'fold') {
      player.folded = true;
      this.actedPlayers.add(playerId);
      this.checkForSoloSurvivor();
      if (!this.handInProgress) return;
      BettingRound.nextPlayer(this);
    } else if (action === 'check' && toCall === 0) {
      this.actedPlayers.add(playerId);
      BettingRound.nextPlayer(this);
    } else if (action === 'call') {
      let callAmount = Math.min(toCall, player.chips);
      player.chips -= callAmount;
      player.currentBet += callAmount;
      player.totalBet += callAmount;
      this.pot += callAmount;
      if (player.chips === 0) player.isAllIn = true;
      this.actedPlayers.add(playerId);
      BettingRound.nextPlayer(this);
    } else if (action === 'raise') {
      let raiseAmount = Math.max(amount, this.bigBlind);
      let totalNeeded = toCall + raiseAmount;
      if (totalNeeded > player.chips) {
        totalNeeded = player.chips;
        raiseAmount = totalNeeded - toCall;
      }
      const totalBetAfter = player.currentBet + totalNeeded;
      if (totalBetAfter <= this.currentBet) return;
      if (raiseAmount < this.minRaise && totalBetAfter - this.currentBet < this.minRaise) {
        return;
      }
      const added = totalNeeded;
      player.chips -= added;
      player.currentBet += added;
      player.totalBet += added;
      this.pot += added;
      if (player.chips === 0) player.isAllIn = true;
      this.minRaise = player.currentBet - this.currentBet;
      this.currentBet = player.currentBet;
      this.lastRaiseBy = playerId;
      this.actedPlayers.clear();
      this.actedPlayers.add(playerId);
      BettingRound.nextPlayer(this);
    } else if (action === 'allin') {
      let total = player.chips;
      player.chips = 0;
      player.currentBet += total;
      player.totalBet += total;
      this.pot += total;
      player.isAllIn = true;
      if (player.currentBet > this.currentBet) {
        this.minRaise = player.currentBet - this.currentBet;
        this.currentBet = player.currentBet;
        this.lastRaiseBy = playerId;
      }
      this.actedPlayers.clear();
      this.actedPlayers.add(playerId);
      BettingRound.nextPlayer(this);
    }

    if (!this.handInProgress) return;
    BettingRound.checkRoundComplete(this);
  }

  checkForSoloSurvivor() {
    const activeInHand = this.getActivePlayers().filter(p => !p.folded);
    if (activeInHand.length === 1) {
      const winner = activeInHand[0];
      const isHeadsUp = this.getActivePlayers().length === 2;
      // Taxa da casa (só se o flop saiu): o vencedor leva o pote menos a taxa.
      this.lastRake = computeRake(this);
      this.lastRakeBy = attributeRake(this.getActivePlayers(), this.lastRake);
      winner.chips += this.pot - this.lastRake;
      const handName = this.evaluatePlayerHand(winner);
      this.winner = {
        names: winner.name,
        winnings: this.pot - this.lastRake,
        rake: this.lastRake,
        handName: handName,
        players: [{ name: winner.name, cards: winner.holeCards }],
        timestamp: Date.now()
      };
      console.log(`Winner by fold: ${winner.name}`);

      if (isHeadsUp && this.sideBets.length > 0) {
        this.sideBetResults = PotManager.resolveSideBets(this, [winner], true);
      } else if (this.sideBets.length > 0) {
        this.sideBetResults = PotManager.resolveSideBets(this, [winner], false);
      }

      this.endHand();
    }
  }

  nextPlayer() {
    if (this._revealInProgress) return;
    BettingRound.nextPlayer(this);
  }

  handleAllAllIn() {
    BettingRound.handleAllAllIn(this);
  }

  advanceRound() {
    if (this._revealInProgress) return;
    BettingRound.advanceRound(this);
  }

  runShowdown() {
    PotManager.runShowdown(this);
  }

  compareHandNames(a, b) {
    const order = ['Royal Flush','Straight Flush','Four of a Kind','Full House','Flush','Straight','Three of a Kind','Two Pair','One Pair','High Card'];
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  }

  evaluatePlayerHand(player) {
    const evaluator = new HandEvaluator();
    if (this.communityCards.length === 0) {
      const [c1, c2] = player.holeCards;
      if (c1.rank === c2.rank) return 'Pair';
      if (c1.rank === 'A' || c2.rank === 'A') return 'Ace High';
      return 'High Card';
    }
    return evaluator.evaluate(player.holeCards, this.communityCards).name;
  }

  placeSideBet(bettorId, targetId, amount) {
    // Mesa de fichas compradas: sem apostas paralelas (seriam aposta sobre o resultado e um jeito de passar fichas).
    if (this.wallet === 'purchased') return { success: false, message: 'Apostas paralelas não existem nas mesas de fichas compradas.' };
    const bettor = this.players.find(p => p.id === bettorId);
    if (!bettor) return { success: false, message: 'Apostador não encontrado.' };
    if (!bettor.folded) return { success: false, message: 'Você ainda está na mão!' };
    if (this.currentRound === 'river' || this.currentRound === 'showdown') {
      return { success: false, message: 'Apostas encerradas após o river.' };
    }
    const target = this.players.find(p => p.id === targetId);
    if (!target || target.folded || target.isAllIn) return { success: false, message: 'O jogador escolhido não está ativo na mão.' };
    if (this.sideBets.some(b => b.bettorId === bettorId)) {
      return { success: false, message: 'Você já fez uma aposta nesta mão.' };
    }
    const maxBet = Math.floor(bettor.chips * 0.5);
    if (amount < 10 || amount > maxBet) return { success: false, message: `A aposta deve ser de 10 a ${maxBet} fichas.` };
    if (bettor.chips < amount) return { success: false, message: 'Fichas insuficientes.' };

    bettor.chips -= amount;
    this.sideBets.push({ bettorId, targetPlayerId: targetId, amount });
    console.log(`${bettor.name} placed side bet ${amount} on ${target.name}`);
    return { success: true, bettorName: bettor.name, targetName: target.name, amount };
  }

  checkAchievements() {
    return checkAchievements(this);
  }

  resetLobby() {
    if (this.tournament) this.tournament = this.tournament.fresh();
    for (let p of this.players) {
      p.chips = this.startingChips;
      p.isSpectator = false;
      p.ready = false;
      p.resetForNewHand();
      p.revealed = false;
      this.scores[p.id] = 0;
      p.stats = { handsPlayed: 0, potsWon: 0, losses: 0, biggestPot: 0, bestHand: '' };
      p.achievements = [];
    }
    this.handInProgress = false;
    this.firstHandStarted = false;
    this.currentRound = 'preflop';
    this.communityCards = [];
    this.pot = 0;
    this.winner = null;
    this.dealerIndex = 0;
    this.paused = false;
    this._allInResolving = false;
    this._revealInProgress = false;
    this.waitingForAction = false;
    if (this._nextHandTimer) {
      clearTimeout(this._nextHandTimer);
      this._nextHandTimer = null;
    }
    console.log('Lobby reset by admin.');
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    if (this._nextHandTimer) {
      clearTimeout(this._nextHandTimer);
      this._nextHandTimer = null;
    }
    console.log('Game paused.');
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    console.log('Game resumed.');
    if (!this.handInProgress) {
      const active = this.getActivePlayers();
      if (active.length >= 2) {
        console.log('Scheduling hand start after resume...');
        this._nextHandTimer = setTimeout(() => {
          if (this.getActivePlayers().length >= 2 && !this.handInProgress) {
            console.log('Auto-starting next hand after resume.');
            this.startHand();
          }
          this._nextHandTimer = null;
        }, RESUME_HAND_START_DELAY_MS);
      }
    }
  }

  endHand() {
    // Mão com bot na mesa é treino: fica fora do ranking competitivo (marcado antes de o bot poder sair).
    this.lastHandTraining = this.players.some((p) => p.isBot && !p.isSpectator);
    this.waitingForAction = false;
    this.handInProgress = false;
    console.log('Hand ended.');

    if (this.mode === 'tournament') {
      if (this.tournament) this.tournament.afterHand(this);
    } else if (this.mode === 'cash') {
      for (const p of this.players) {
        if (!p.isSpectator && p.chips === 0) {
          p.isSpectator = true;
          p.ready = false;
          if (this.onBust) this.onBust(p);
        }
      }
    }
    if (this.onHandEnd) this.onHandEnd();

    if (this.onStateChange) this.onStateChange();

    if (!this.paused) {
      this._nextHandTimer = setTimeout(() => {
        const active = this.players.filter(p => !p.isSpectator);
        if (active.length >= 2 && !this.handInProgress) {
          console.log('Auto-starting next hand...');
          this.startHand();
        } else if (active.length === 1 && this.players.length > 1) {
          console.log('Only one player left. Waiting for more players or reset.');
        }
        this._nextHandTimer = null;
      }, AUTO_HAND_START_DELAY_MS);
    }
  }

  getState() {
    return {
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar || 'sombra',
        chips: p.chips,
        folded: p.folded,
        currentBet: p.currentBet,
        holeCards: p.holeCards,
        isAllIn: p.isAllIn,
        score: this.scores[p.id] || 0,
        ready: p.ready,
        isSpectator: p.isSpectator,
        lastAction: p.lastAction,
        revealed: p.revealed,
        disconnected: !!p.disconnected,
        isBot: !!p.isBot,
        sittingOut: !!p.sittingOut,
        wantSitOut: !!p.wantSitOut,
        timeBank: Math.round(p.timeBank || 0),
        level: p.level || 1,
        stats: {
          ...p.stats,
          winRate: p.stats.handsPlayed > 0 ? Math.round((p.stats.potsWon / p.stats.handsPlayed) * 100) : 0
        }
      })),
      communityCards: this.communityCards,
      totalPot: this.pot,
      handNumber: this.handNumber || 0,
      currentRound: this.currentRound,
      currentPlayerId: this.currentPlayerIndex,
      waitingForAction: this.waitingForAction,
      dealerIndex: this.dealerIndex,
      winner: this.winner,
      currentBet: this.currentBet,
      sideBetResults: this.sideBetResults,
      handInProgress: this.handInProgress,
      firstHandStarted: this.firstHandStarted,
      paused: this.paused,
      startingChips: this.startingChips,
      adminId: this.adminId,
      tournament: this.tournament ? this.tournament.view(this) : null,
      mode: this.mode,
      tableName: this.tableName || null,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      minBuyIn: this.minBuyIn ?? this.startingChips,
      maxBuyIn: this.maxBuyIn ?? this.startingChips,
      maxSeats: this.maxSeats || 10,
      closing: !!this.closing,
      training: !!this.training,
      wallet: this.wallet === 'purchased' ? 'purchased' : 'training',
      rake: this.rake ? { percent: this.rake.percent, cap: this.rake.capBB > 0 ? Math.floor(this.rake.capBB * this.bigBlind) : 0 } : null,
      lastRake: this.lastRake || 0,
    };
  }
}