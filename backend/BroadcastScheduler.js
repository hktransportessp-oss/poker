// backend/BroadcastScheduler.js
import { getDealerMessage } from './game/dealerMessages.js';
import { handNamePt } from './game/handNames.js';
import { recordHand } from './handLog.js';

export class BroadcastScheduler {
  constructor(lobbyManager, clientRegistry, broadcastFns, timerUtils) {
    this.lobbyManager = lobbyManager;
    this.clientRegistry = clientRegistry;
    this.broadcastGameState = broadcastFns.broadcastGameState;
    this.broadcastChat = broadcastFns.broadcastChat;
    this.broadcastSystemMessage = broadcastFns.broadcastSystemMessage;
    this.broadcastAchievement = broadcastFns.broadcastAchievement;
    this.broadcastSideBetWin = broadcastFns.broadcastSideBetWin;
    this.broadcastLobbyList = broadcastFns.broadcastLobbyList;
    this.broadcastOnlinePlayers = broadcastFns.broadcastOnlinePlayers;
    this.broadcastDealerMessage = broadcastFns.broadcastDealerMessage;
    this.timerUtils = timerUtils;

    this.lastWinnerMessageMap = new Map();
    this.lastSideBetMessageMap = new Map();
    this.broadcastedAchievementKeys = new Map();
  }

  start() {
    this._winnerCheckInterval = setInterval(() => this._checkWinners(), 500);
    this._boardcastInterval = setInterval(() => this._broadcastPeriodic(), 2000);
    this._tournamentInterval = setInterval(() => this._tournamentTick(), 1000);
    this._tournamentInterval.unref?.();
  }

  /** Relógio dos torneios: início por horário, subida de nível e aviso de encerramento. */
  _tournamentTick() {
    if (!this.lastTournamentStatus) this.lastTournamentStatus = new Map();
    for (const [lobbyId, lobby] of this.lobbyManager.lobbies.entries()) {
      const game = lobby.game;
      const t = game.tournament;
      if (!t) continue;
      let changed = false;
      if (t.shouldAutoStart(game) && !game.paused) {
        game.firstHandStarted = true;
        game.startHand();
        this.broadcastDealerMessage(lobbyId, 'O torneio começou! Boa sorte a todos.');
        changed = true;
      }
      if (t.tick(game)) {
        this.broadcastDealerMessage(lobbyId, `Nível ${t.level + 1}: blinds ${t.blinds.smallBlind}/${t.blinds.bigBlind} a partir da próxima mão.`);
        changed = true;
      }
      const last = this.lastTournamentStatus.get(lobbyId);
      if (last && last !== t.status && t.status === 'finished') {
        const champ = t.standings.find((s) => s.place === 1);
        this.broadcastDealerMessage(lobbyId, champ ? `Torneio encerrado! Campeão: ${champ.name}.` : 'Torneio encerrado.');
        changed = true;
      }
      this.lastTournamentStatus.set(lobbyId, t.status);
      if (changed) {
        this.broadcastGameState(lobbyId);
        this.timerUtils.ensureTurnTimer(lobbyId, this.lobbyManager, this.clientRegistry, this.broadcastGameState);
        this.broadcastLobbyList();
      }
    }
  }

  stop() {
    if (this._winnerCheckInterval) {
      clearInterval(this._winnerCheckInterval);
      this._winnerCheckInterval = null;
    }
    if (this._tournamentInterval) clearInterval(this._tournamentInterval);
    if (this._boardcastInterval) {
      clearInterval(this._boardcastInterval);
      this._boardcastInterval = null;
    }
  }

  _checkWinners() {
    for (const [lobbyId, lobby] of this.lobbyManager.lobbies.entries()) {
      const state = lobby.game.getState();
      const lastWinner = this.lastWinnerMessageMap.get(lobbyId);
      if (state.winner && state.winner !== lastWinner) {
        this.timerUtils.stopTurnTimerBroadcast(lobbyId);
        this.lastWinnerMessageMap.set(lobbyId, state.winner);
        const msg = getDealerMessage('handComplete', {
          names: state.winner.names,
          winnings: state.winner.winnings,
          hand: handNamePt(state.winner.handName)
        });
        if (msg) this.broadcastDealerMessage(lobbyId, msg);

        // Mão de treino (com bot): sem conquistas e fora do ranking competitivo.
        const training = !!lobby.game.lastHandTraining;
        const newAchievements = training ? [] : lobby.game.checkAchievements();
        for (const ach of newAchievements) {
          const key = `${lobbyId}-${ach.playerId || ach.playerName}-${ach.name}`;
          if (!this.broadcastedAchievementKeys.has(key)) {
            this.broadcastedAchievementKeys.set(key, true);
            this.broadcastAchievement(lobbyId, ach);
            const achMsg = getDealerMessage('achievementEarned', {
              player: ach.playerName,
              name: ach.name,
              desc: ach.desc
            });
            if (achMsg) this.broadcastDealerMessage(lobbyId, achMsg);
          }
        }

        const handId = recordHand({ id: lobbyId, settings: lobby.settings }, { ...state, training });
        const historyEntry = `Mão${handId ? ' #' + handId : ''}${training ? ' (treino)' : ''}: ${handNamePt(state.winner.handName)} - Vencedor: ${state.winner.names} (Pote: ${Number(state.winner.winnings).toLocaleString('pt-BR')})`;
        this.lobbyManager.addHandHistory(lobbyId, historyEntry);
      }

      const lastSide = this.lastSideBetMessageMap.get(lobbyId);
      if (state.sideBetResults && state.sideBetResults !== lastSide) {
        this.lastSideBetMessageMap.set(lobbyId, state.sideBetResults);
        for (let res of state.sideBetResults) {
          let msg = null;
          if (res.refunded) {
            msg = getDealerMessage('sideBetRefund', {
              bettor: res.bettorName,
              amount: res.amount
            });
          } else {
            msg = getDealerMessage('sideBetWin', {
              bettor: res.bettorName,
              target: res.targetName,
              amount: res.amount,
              profit: res.profit
            });
          }
          if (msg) this.broadcastDealerMessage(lobbyId, msg);
          this.broadcastSideBetWin(lobbyId, res.bettorName, res.targetName, res.amount, res.profit, res.refunded || false);
        }
      }

      this.timerUtils.ensureTurnTimer(lobbyId, this.lobbyManager, this.clientRegistry, this.broadcastGameState);
    }
  }

  _broadcastPeriodic() {
    this.broadcastLobbyList();
    this.broadcastOnlinePlayers();
    for (const [lobbyId] of this.lobbyManager.lobbies.entries()) {
      this.broadcastGameState(lobbyId);
    }
  }
}