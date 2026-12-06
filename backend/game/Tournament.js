// Torneio: inscrição, horário de início, níveis de blinds e classificação final.
// Fichas são virtuais; a inscrição é gratuita.

/** Estrutura de blinds a partir do small blind inicial (multiplicadores clássicos). */
const MULTIPLIERS = [1, 1.5, 2.5, 4, 6, 10, 15, 25, 40, 60, 100, 150, 250];

export function buildBlindLevels(baseSmallBlind) {
  const base = Math.max(1, Math.floor(baseSmallBlind) || 10);
  const seen = new Set();
  const levels = [];
  for (const m of MULTIPLIERS) {
    const sb = Math.max(1, Math.round(base * m));
    if (seen.has(sb)) continue;
    seen.add(sb);
    levels.push({ smallBlind: sb, bigBlind: sb * 2 });
  }
  return levels;
}

export class Tournament {
  constructor({ startAt = null, levelMinutes = 5, baseSmallBlind = 10, now = Date.now } = {}) {
    this.now = now;
    this.status = 'registration'; // registration | running | finished
    this.startAt = startAt;       // ms epoch ou null (começa quando o dono iniciar ou todos estiverem prontos)
    this.levelMs = Math.max(1, Math.floor(levelMinutes)) * 60_000;
    this.levels = buildBlindLevels(baseSmallBlind);
    this.level = 0;
    this.startedAt = null;
    this.nextLevelAt = null;
    this.finishedAt = null;
    this.standings = []; // { id, name, place }
  }

  /** Mesma configuração, inscrições reabertas (usado ao reiniciar a mesa). */
  fresh() {
    const t = new Tournament({ startAt: null, levelMinutes: this.levelMs / 60_000, baseSmallBlind: this.levels[0].smallBlind, now: this.now });
    return t;
  }

  get blinds() { return this.levels[Math.min(this.level, this.levels.length - 1)]; }
  get nextBlinds() { return this.levels[this.level + 1] || null; }

  registered(game) { return game.players.filter((p) => !p.isSpectator); }

  /** Chamado quando a primeira mão sai: inscrições encerram e o relógio dos níveis começa. */
  begin(game) {
    if (this.status !== 'registration') return;
    this.status = 'running';
    this.startedAt = this.now();
    this.nextLevelAt = this.startedAt + this.levelMs;
    this.level = 0;
    this._applyBlinds(game);
  }

  _applyBlinds(game) {
    game.smallBlind = this.blinds.smallBlind;
    game.bigBlind = this.blinds.bigBlind;
    game.minRaise = Math.max(game.minRaise || 0, game.bigBlind);
  }

  /** Avança o relógio. Retorna true se o nível mudou. */
  tick(game) {
    if (this.status !== 'running' || this.nextLevelAt == null) return false;
    let changed = false;
    while (this.now() >= this.nextLevelAt && this.level < this.levels.length - 1) {
      this.level += 1;
      this.nextLevelAt += this.levelMs;
      changed = true;
    }
    if (changed) this._applyBlinds(game); // vale a partir da próxima mão
    return changed;
  }

  /** Hora de começar por horário marcado? */
  shouldAutoStart(game) {
    return this.status === 'registration' && this.startAt != null && this.now() >= this.startAt
      && this.registered(game).length >= Math.max(2, game.tournamentMin || 2) && !game.handInProgress;
  }

  /**
   * Fim de mão: eliminados (0 fichas) ganham a posição pelo que sobrou na mesa;
   * quem tinha mais fichas no começo da mão fica melhor colocado.
   */
  afterHand(game) {
    if (this.status !== 'running') return;
    const busted = game.players.filter((p) => !p.isSpectator && p.chips === 0);
    const alive = game.players.filter((p) => !p.isSpectator && p.chips > 0);
    busted.sort((a, b) => (b.handStartChips || 0) - (a.handStartChips || 0));
    busted.forEach((p, i) => {
      this.standings.push({ id: p.id, name: p.name, place: alive.length + 1 + i });
      p.isSpectator = true;
      p.ready = false;
    });
    this._finishIfDone(game, alive);
  }

  /** Jogador saiu da mesa durante o torneio: está eliminado na pior posição ainda livre. */
  onLeave(game, player) {
    if (this.status !== 'running' || !player || player.isSpectator) return;
    const aliveCount = game.players.filter((p) => !p.isSpectator).length; // inclui quem está saindo
    this.standings.push({ id: player.id, name: player.name, place: aliveCount });
  }

  /** Depois de remover quem saiu: se sobrou um só, ele é o campeão. */
  checkFinish(game) {
    if (this.status !== 'running') return;
    this._finishIfDone(game, game.players.filter((p) => !p.isSpectator && p.chips > 0));
  }

  _finishIfDone(game, alive) {
    if (alive.length > 1 || this.status !== 'running') return;
    if (alive.length === 1) {
      this.standings.push({ id: alive[0].id, name: alive[0].name, place: 1 });
      game.scores[alive[0].id] = (game.scores[alive[0].id] || 0) + 1;
    }
    this.status = 'finished';
    this.finishedAt = this.now();
    this.standings.sort((a, b) => a.place - b.place);
    clearTimeout(game._nextHandTimer);
    game._nextHandTimer = null;
  }

  view(game) {
    return {
      status: this.status,
      startAt: this.startAt,
      level: this.level + 1,
      levels: this.levels.length,
      smallBlind: this.blinds.smallBlind,
      bigBlind: this.blinds.bigBlind,
      next: this.nextBlinds,
      nextLevelAt: this.status === 'running' ? this.nextLevelAt : null,
      levelMinutes: Math.round(this.levelMs / 60_000),
      registered: this.registered(game).map((p) => p.name),
      standings: this.standings,
      finishedAt: this.finishedAt,
    };
  }
}
