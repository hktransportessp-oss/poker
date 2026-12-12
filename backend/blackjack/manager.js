// backend/blackjack/manager.js — mesas de Blackjack 21 com fichas de treino.
//
// Individual: cada jogador abre a própria mesa e a rodada começa assim que ele aposta.
// Compartilhada: até 5 lugares contra o mesmo dealer. A rodada começa quando todos os sentados apostaram ou quando
// o tempo de apostas acaba (com pelo menos uma aposta). Cada um joga na sua vez e cada mão é liquidada contra o dealer.
//
// O servidor confere tudo: lugar, vez, aposta (limites, múltiplos de 10, saldo) e se a ação vale para a mão. O cliente
// recebe só a visão pública (sem a carta fechada do dealer e sem o sapato). Mesas e rodadas vivem na memória; o dinheiro
// vive no SQLite (store.js). Quem cai volta para o mesmo lugar e a mesma mão.
import crypto from 'node:crypto';
import * as BJ from './engine.js';
import * as store from './store.js';
import * as wallet from '../wallet.js';
import * as rg from '../rg.js';

export const TIMERS = {
  betShared: 15_000, // tempo de apostas da mesa compartilhada, a partir da primeira aposta
  turnShared: 30_000, // tempo de cada decisão na compartilhada
  turnSolo: 5 * 60_000, // individual: a mão espera o jogador (inclusive se ele cair) por 5 minutos
  offlineLeave: 2 * 60_000, // fora da rodada, quem caiu há mais de 2 minutos deixa o lugar
};
const ERR = {
  humans_only: 'Somente jogadores com conta jogam 21.', table_closed: 'Mesa pausada ou inexistente.', not_seated: 'Você não está sentado numa mesa de 21.',
  invalid_bet: 'Aposta inválida.', already_bet: 'Você já apostou nesta rodada.', round_closed: 'As apostas desta rodada já fecharam.',
  insufficient_funds: 'Saldo de treino insuficiente.', not_your_turn: 'Não é a sua vez.', not_playing: 'Agora não há decisão para tomar.',
  invalid_action: 'Essa ação não vale para esta mão agora.', stale: 'A mesa mudou. Confira a mão e tente de novo.', already_decided: 'Você já decidiu.',
  betting_closed: 'Espere a rodada atual terminar para apostar.',
};
const err = (code, extra = {}) => ({ error: code, message: ERR[code] || code, ...extra });
const now = () => Date.now();
const WAGER_KIND = { double: 'double', split: 'split', insurance: 'insurance' };

let send = () => {};
const instances = new Map(); // id → mesa viva
const byUser = new Map(); // userId → id da mesa
const seenActions = new Map(); // userId → Set(actionId) — ação repetida pela rede não vale duas vezes

export function init(deps = {}) {
  send = deps.send || send;
  const rec = store.recoverAtBoot();
  const t = setInterval(checkOffline, 5_000); t.unref?.();
  return rec;
}

export function rulesFor(t) {
  return BJ.sanitiseRules({ ...BJ.DEFAULT_RULES, minBet: t.min_bet, maxBet: t.max_bet });
}

/** Regras publicadas na mesa e no salão. */
export function publicRules(rules) {
  return {
    decks: rules.decks, dealerHitsSoft17: rules.dealerHitsSoft17, blackjackPayout: rules.blackjackPayout === 1.5 ? '3:2' : rules.blackjackPayout === 1.2 ? '6:5' : '1:1',
    dealerPeeks: rules.dealerPeeks, doubleAfterSplit: rules.doubleAfterSplit, maxSplitHands: rules.maxSplitHands, insurance: rules.insurance,
    surrender: rules.surrender !== 'none', minBet: rules.minBet, maxBet: rules.maxBet, betStep: rules.betStep,
  };
}

export function listTables() {
  return store.listTables().map((t) => {
    const live = [...instances.values()].filter((i) => i.tableId === t.id);
    return { id: t.id, name: t.name, mode: t.mode, seats: t.seats, minBet: t.min_bet, maxBet: t.max_bet, wallet: t.wallet,
      players: t.mode === 'shared' ? live.reduce((a, i) => a + i.seats.size, 0) : null, rules: publicRules(rulesFor(t)) };
  });
}

// ---------------------------------------------------------------- sentar e sair

export function sit(client, tableId) {
  const userId = client?.userId;
  if (!userId || String(userId).startsWith('bot-')) return err('humans_only');
  const cur = byUser.get(userId);
  if (cur && instances.get(cur)) return { ok: true, instanceId: cur, already: true };
  const t = store.getTable(String(tableId || ''));
  if (!t || !t.active) return err('table_closed');
  const p = rg.canPlay(userId);
  if (p.error) return { error: p.error, message: p.message };
  let inst = t.mode === 'shared'
    ? [...instances.values()].find((i) => i.tableId === t.id && i.seats.size < i.maxSeats)
    : null;
  if (!inst) inst = createInstance(t);
  let seat = 0; while (inst.seats.has(seat)) seat++;
  inst.seats.set(seat, { seat, userId, name: String(client.name || 'Jogador').slice(0, 24), online: true, offlineSince: null, leaving: false });
  byUser.set(userId, inst.id);
  event(inst, `${String(client.name || 'Jogador').slice(0, 24)} sentou no lugar ${seat + 1}.`);
  broadcast(inst);
  return { ok: true, instanceId: inst.id };
}

function createInstance(t) {
  const id = 'bt' + crypto.randomBytes(8).toString('hex');
  const rules = rulesFor(t);
  const inst = {
    id, tableId: t.id, tableName: t.name, mode: t.mode, maxSeats: t.mode === 'shared' ? Math.min(5, t.seats) : 1, rules,
    shoe: BJ.createShoe(rules.decks, rules.penetration), seats: new Map(), phase: 'betting', roundId: null, bets: new Map(),
    round: null, last: null, timer: null, deadline: null, events: [], roundNo: 0,
  };
  instances.set(id, inst);
  return inst;
}

/** Sair: aposta ainda não distribuída volta; mão em jogo é parada automaticamente e liquidada normalmente. */
export function leave(userId) {
  const id = byUser.get(userId);
  const inst = id && instances.get(id);
  if (!inst) return err('not_seated');
  const p = [...inst.seats.values()].find((x) => x.userId === userId);
  byUser.delete(userId);
  if (!p) return { ok: true };
  let refunded = false;
  if (inst.phase === 'betting' && inst.bets.has(userId)) { refunded = store.refundBet(inst.roundId, userId, 'left'); inst.bets.delete(userId); }
  const inRound = inst.phase === 'playing' && inst.round?.seats.some((s) => s.seat === p.seat);
  if (inRound) {
    p.leaving = true; p.online = false;
    event(inst, `${p.name} saiu; a mão dele para no que tem.`);
    autoPlayAway(inst);
  } else {
    inst.seats.delete(p.seat);
    event(inst, `${p.name} saiu da mesa.`);
    if (!inst.seats.size) {
      clearTimer(inst);
      if (inst.roundId && inst.phase === 'betting') store.cancelRound(inst.roundId, 'empty');
      instances.delete(inst.id);
      return { ok: true, refunded };
    }
    if (inst.phase === 'betting' && inst.bets.size && everyoneBet(inst)) { deal(inst); return { ok: true, refunded }; }
  }
  afterChange(inst);
  return { ok: true, refunded };
}

// ---------------------------------------------------------------- apostas

export function bet(userId, amount) {
  const inst = instances.get(byUser.get(userId));
  if (!inst) return err('not_seated');
  const p = [...inst.seats.values()].find((x) => x.userId === userId);
  if (!p) return err('not_seated');
  if (inst.phase !== 'betting') return err('betting_closed');
  amount = Number(amount);
  if (!BJ.validBet(inst.rules, amount)) {
    return err('invalid_bet', { message: `Aposte de ${inst.rules.minBet.toLocaleString('pt-BR')} a ${inst.rules.maxBet.toLocaleString('pt-BR')} fichas, em múltiplos de ${inst.rules.betStep}.` });
  }
  if (inst.bets.has(userId)) return err('already_bet');
  const ok = rg.canPlay(userId);
  if (ok.error) return { error: ok.error, message: ok.message };
  if (!inst.roundId) inst.roundId = store.openRound(inst.tableId, inst.id);
  const r = store.placeBet(inst.roundId, userId, p.seat, amount);
  if (r.error) {
    if (r.error === 'insufficient_funds') return err('insufficient_funds', { need: amount, have: wallet.getBalance(userId), message: `Saldo de treino insuficiente: você tem ${wallet.getBalance(userId).toLocaleString('pt-BR')} fichas.` });
    return err(r.error);
  }
  inst.bets.set(userId, amount);
  if (inst.mode === 'solo' || everyoneBet(inst)) deal(inst);
  else {
    if (!inst.timer) schedule(inst, TIMERS.betShared, () => { if (inst.phase === 'betting' && inst.bets.size) deal(inst); });
    broadcast(inst);
  }
  return { ok: true };
}

const everyoneBet = (inst) => [...inst.seats.values()].filter((p) => p.online && !p.leaving).every((p) => inst.bets.has(p.userId));

function deal(inst) {
  clearTimer(inst);
  const bets = [...inst.bets.entries()].map(([userId, b]) => ({ userId, bet: b, seat: [...inst.seats.values()].find((p) => p.userId === userId)?.seat }))
    .filter((b) => b.seat !== undefined);
  if (!bets.length) { if (inst.roundId) store.cancelRound(inst.roundId, 'no_players'); inst.roundId = null; inst.bets.clear(); return broadcast(inst); }
  store.markDealt(inst.roundId);
  inst.round = BJ.createRound({ rules: inst.rules, shoe: inst.shoe, bets });
  inst.phase = 'playing';
  inst.roundNo += 1;
  event(inst, `Rodada ${inst.roundNo}: cartas na mesa.`);
  afterChange(inst);
}

// ---------------------------------------------------------------- decisões

/**
 * Ação do jogador: hit | stand | double | split | insurance | no_insurance.
 * handId e cards (quantas cartas o jogador via) evitam que um toque atrasado valha para outra mão.
 */
export function act(userId, action, { handId, cards, actionId } = {}) {
  const inst = instances.get(byUser.get(userId));
  if (!inst) return err('not_seated');
  if (actionId) {
    let s = seenActions.get(userId);
    if (!s) { s = new Set(); seenActions.set(userId, s); }
    if (s.has(actionId)) return { ok: true, duplicate: true };
    s.add(actionId); if (s.size > 50) s.delete(s.values().next().value);
  }
  const round = inst.round;
  const p = [...inst.seats.values()].find((x) => x.userId === userId);
  if (!round || inst.phase !== 'playing' || !p) return err('not_playing');
  const rs = round.seats.find((s) => s.seat === p.seat);
  if (!rs) return err('not_playing');
  if (round.phase === 'player') {
    if (round.turn !== p.seat) return err('not_your_turn');
    const h = rs.hands[rs.active];
    if ((handId !== undefined && handId !== h.id) || (cards !== undefined && Number(cards) !== h.cards.length)) return err('stale');
  }
  const balance = wallet.getBalance(userId);
  const allowed = BJ.availableActions(round, p.seat, { balance });
  if (!allowed.includes(action)) {
    const anyBalance = BJ.availableActions(round, p.seat).includes(action);
    return err(anyBalance ? 'insufficient_funds' : round.phase === 'player' || round.phase === 'insurance' ? 'invalid_action' : 'not_playing');
  }
  // Cobra a aposta extra antes de mexer na mão: se a cobrança falhar, a mão fica como estava.
  const extra = action === 'double' || action === 'split' ? rs.hands[rs.active].bet : action === 'insurance' ? Math.floor(rs.hands[0].bet / 2) : 0;
  if (extra > 0) {
    const c = store.chargeExtra(inst.roundId, userId, extra, WAGER_KIND[action]);
    if (c.error) return err(c.error);
  }
  const r = BJ.act(round, p.seat, action, { balance: Infinity });
  if (r.error) { console.error('[21] ação validada e recusada pelo motor', action, r.error); return err(r.error); }
  const label = { hit: 'pediu carta', stand: 'parou', double: 'dobrou', split: 'dividiu', insurance: 'fez seguro', no_insurance: 'recusou o seguro' }[action];
  event(inst, `${p.name} ${label}.`);
  afterChange(inst);
  return { ok: true };
}

/** Quem saiu (ou caiu na individual além do prazo) para no que tem quando chega a vez dele. */
function autoPlayAway(inst) {
  const round = inst.round;
  let guard = 0;
  while (round && inst.phase === 'playing' && guard++ < 40) {
    if (round.phase === 'insurance') {
      const away = round.seats.find((s) => s.insurance === null && inst.seats.get(s.seat)?.leaving);
      if (!away) break;
      BJ.autoAct(round, away.seat);
      continue;
    }
    if (round.phase !== 'player') break;
    const p = inst.seats.get(round.turn);
    if (!p || !p.leaving) break;
    BJ.autoAct(round, round.turn);
  }
}

function afterChange(inst) {
  const round = inst.round;
  if (inst.phase === 'playing' && round) {
    autoPlayAway(inst);
    if (round.phase === 'settled') return settle(inst);
    // relógio da vez (ou do seguro)
    const ms = inst.mode === 'shared' ? TIMERS.turnShared : TIMERS.turnSolo;
    const key = round.phase === 'insurance' ? 'ins' : `${round.turn}:${round.seats.find((s) => s.seat === round.turn)?.active}:${round.seats.find((s) => s.seat === round.turn)?.hands.map((h) => h.cards.length).join(',')}`;
    if (inst.timerKey !== key) {
      inst.timerKey = key;
      schedule(inst, ms, () => {
        if (inst.phase !== 'playing') return;
        if (round.phase === 'insurance') { for (const s of round.seats) if (s.insurance === null) BJ.autoAct(round, s.seat); }
        else if (round.phase === 'player') {
          const p = inst.seats.get(round.turn);
          BJ.autoAct(round, round.turn);
          if (p) event(inst, `${p.name}: tempo esgotado, parou.`);
        }
        inst.timerKey = null;
        afterChange(inst);
      });
    }
  }
  broadcast(inst);
}

function settle(inst) {
  clearTimer(inst); inst.timerKey = null;
  const round = inst.round;
  store.finishRound(inst.roundId, round.results);
  for (const res of round.results) {
    const p = inst.seats.get(res.seat);
    const name = p?.name || 'Jogador';
    const word = res.net > 0 ? `ganhou ${res.net.toLocaleString('pt-BR')}` : res.net < 0 ? `perdeu ${(-res.net).toLocaleString('pt-BR')}` : 'empatou';
    event(inst, `${name} ${word}.`);
  }
  inst.last = { roundNo: inst.roundNo, view: BJ.publicView(round) };
  inst.round = null; inst.roundId = null; inst.bets.clear(); inst.phase = 'betting';
  for (const p of [...inst.seats.values()]) if (p.leaving) inst.seats.delete(p.seat);
  if (!inst.seats.size) { instances.delete(inst.id); return; }
  broadcast(inst);
}

// ---------------------------------------------------------------- tempo e conexão

function schedule(inst, ms, fn) {
  clearTimer(inst);
  inst.deadline = now() + ms;
  inst.timer = setTimeout(() => { inst.timer = null; inst.deadline = null; fn(); }, ms);
  inst.timer.unref?.();
}
function clearTimer(inst) { clearTimeout(inst.timer); inst.timer = null; inst.deadline = null; }

export function setOnline(userId, online) {
  const inst = instances.get(byUser.get(userId));
  const p = inst && [...inst.seats.values()].find((x) => x.userId === userId);
  if (!p) return;
  p.online = online; p.offlineSince = online ? null : (p.offlineSince || now());
  broadcast(inst);
  // compartilhada: se todos os que continuam online já apostaram, não espera quem caiu
  if (!online && inst.phase === 'betting' && inst.mode === 'shared' && inst.bets.size && everyoneBet(inst)) deal(inst);
}

function checkOffline() {
  for (const inst of [...instances.values()]) {
    for (const p of [...inst.seats.values()]) {
      if (p.online || !p.offlineSince || now() - p.offlineSince < TIMERS.offlineLeave) continue;
      // em jogo, a mão espera (o relógio da vez decide); fora da rodada, o lugar é liberado e a aposta volta
      if (inst.phase === 'betting' && byUser.get(p.userId) === inst.id) leave(p.userId);
    }
  }
}

export const currentTableOf = (userId) => (instances.get(byUser.get(userId)) ? byUser.get(userId) : null);

export function resync(userId) {
  const inst = instances.get(byUser.get(userId));
  if (!inst) return err('not_seated');
  setOnline(userId, true);
  send(userId, { type: 'bj:state', state: strip(viewFor(inst, userId)) });
  return { ok: true, instanceId: inst.id };
}

// ---------------------------------------------------------------- o que cada um vê

export function viewFor(inst, userId) {
  const me = [...inst.seats.values()].find((p) => p.userId === userId);
  const round = inst.round;
  const balance = wallet.getBalance(userId);
  const actions = round && me ? BJ.availableActions(round, me.seat, { balance }) : [];
  const view = round ? BJ.publicView(round) : inst.last?.view || null;
  return {
    instanceId: inst.id, tableId: inst.tableId, tableName: inst.tableName, mode: inst.mode, maxSeats: inst.maxSeats,
    rules: publicRules(inst.rules), phase: inst.phase, deadline: inst.deadline, now: now(), roundNo: inst.roundNo,
    showingLast: !round && !!inst.last, mySeat: me ? me.seat : null, myBet: inst.bets.get(userId) || null, balance, actions,
    seats: [...inst.seats.values()].sort((a, b) => a.seat - b.seat).map((p) => ({
      seat: p.seat, name: p.name, online: p.online, me: p.userId === userId, leaving: p.leaving,
      bet: inst.phase === 'betting' ? inst.bets.get(p.userId) || null : null,
    })),
    round: view,
    myResult: !round && inst.last && me ? (inst.last.view.results || []).find((r) => r.seat === me.seat && r.userId === userId) || null : null,
    events: inst.events.slice(-10),
  };
}
// O resultado guardado leva o userId para achar "o meu"; o cliente não precisa dele.
function strip(state) {
  if (state.round?.results) state.round = { ...state.round, results: state.round.results.map(({ userId: _u, ...r }) => r) };
  if (state.myResult) { const { userId: _u, ...r } = state.myResult; state.myResult = r; }
  return state;
}

function event(inst, text) { inst.events.push({ at: now(), text }); if (inst.events.length > 30) inst.events.shift(); }

function broadcast(inst) {
  for (const p of inst.seats.values()) if (!p.leaving) send(p.userId, { type: 'bj:state', state: strip(viewFor(inst, p.userId)) });
}
export const stateFor = (userId) => { const inst = instances.get(byUser.get(userId)); return inst ? strip(viewFor(inst, userId)) : null; };

// ---------------------------------------------------------------- painel e testes

export const liveSummary = () => [...instances.values()].map((i) => ({ id: i.id, table: i.tableName, mode: i.mode, phase: i.phase, players: [...i.seats.values()].map((p) => p.name) }));
export const _instances = instances;
export const _byUser = byUser;
/** Testes: simula reinício do processo (memória some, banco fica). */
export function _resetMemory() { for (const i of instances.values()) clearTimeout(i.timer); instances.clear(); byUser.clear(); seenActions.clear(); }
/** Testes: troca o sapato de uma mesa por cartas na ordem dada. */
export function _stackShoe(instanceId, cards) { const i = instances.get(instanceId); i.shoe = { cards, position: 0, decks: 6, penetration: 0.99, needsShuffle: false, shuffles: 1 }; }
