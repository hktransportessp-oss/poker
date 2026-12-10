export const TIME_BANK_START = Number(process.env.TIME_BANK_START_S) || 30;
export const TIME_BANK_MAX = Number(process.env.TIME_BANK_MAX_S) || 60;
export class Player {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    this.avatar = 'sombra'; // retrato da mesa (ver AVATARS em auth.js)
    this.chips = 1000;
    this.holeCards = [];
    this.folded = false;
    this.currentBet = 0;
    this.isAllIn = false;
    this.ready = false;
    this.totalBet = 0;
    this.isSpectator = true;
    this.lastAction = { type: '', amount: 0 };
    this.stats = {
      handsPlayed: 0,
      potsWon: 0,
      losses: 0,
      biggestPot: 0,
      bestHand: '',
    };
    this.achievements = [];
    this.revealed = false;
    this.isBot = false; // jogador automático das mesas de treino
    // Ausente: pedido vale a partir da próxima mão (sittingOut só muda entre mãos)
    this.wantSitOut = false;
    this.sittingOut = false;
    this.sitOutSince = null;
    this.missedTurns = 0;
    // Banco de tempo (segundos extras quando o relógio da vez acaba)
    this.timeBank = TIME_BANK_START;
    this.handsSinceBank = 0;
    // Nesta mão: entrou no pote voluntariamente (VPIP) / aumentou antes do flop (PFR)
    this.vpipHand = false;
    this.pfrHand = false;
    this.level = 1;
  }

  resetForNewHand() {
    this.vpipHand = false;
    this.pfrHand = false;
    this.holeCards = [];
    this.folded = false;
    this.currentBet = 0;
    this.isAllIn = false;
    this.totalBet = 0;
    this.lastAction = { type: '', amount: 0 };
  }
}