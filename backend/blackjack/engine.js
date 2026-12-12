// backend/blackjack/engine.js — regras do Blackjack 21 para uma rodada com um ou mais lugares contra o mesmo dealer.
//
// Adaptado de Afterhand (lib/games/blackjack/engine.ts e types.ts, commit 3e216eb), licença MIT,
// Copyright (c) 2026 Afterhand. Aviso completo em backend/blackjack/THIRD_PARTY_NOTICES.md.
//
// O que mudou em relação ao original (um simulador individual no navegador):
//   - a rodada tem vários lugares; cada lugar joga na sua vez e cada mão é liquidada contra o dealer;
//   - o motor não guarda saldo: quem chama informa o saldo disponível e cobra cada aposta extra (dobrar, dividir, seguro);
//   - o baralho é embaralhado com crypto.randomInt no servidor e nunca sai daqui;
//   - pagamentos em fichas inteiras: o 3:2 arredonda para baixo (com apostas em múltiplos de 10 nunca há fração);
//   - seguro e rendição continuam no motor, desligados na regra inicial da casa.
import crypto from 'node:crypto';
import { handValue, isBlackjack, isPair, createHand } from './hand.js';

export const DEFAULT_RULES = Object.freeze({
  decks: 6,
  dealerHitsSoft17: false, // dealer para no 17 suave (S17)
  blackjackPayout: 1.5, // 3:2
  dealerPeeks: true, // com Ás ou carta de 10 à mostra, o dealer confere o blackjack antes das decisões
  doubleAfterSplit: true,
  surrender: 'none', // 'none' | 'late'
  insurance: false,
  maxSplitHands: 4, // total de mãos depois de dividir, contando a original
  resplitAces: false,
  hitSplitAces: false, // ases divididos recebem uma carta cada
  minBet: 10,
  maxBet: 1000,
  betStep: 10, // apostas em múltiplos de 10: 3:2 sempre dá fichas inteiras
  penetration: 0.75, // embaralha de novo depois de 75% do sapato
});

/** Monta as regras a partir de valores não confiáveis (banco, painel). Só aceita o que tem o tipo e a faixa certos. */
export function sanitiseRules(input) {
  const rules = { ...DEFAULT_RULES };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return rules;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (whole(input.decks, 1, 8)) rules.decks = input.decks;
  if (whole(input.maxSplitHands, 1, 8)) rules.maxSplitHands = input.maxSplitHands;
  if (input.blackjackPayout === 1.5 || input.blackjackPayout === 1.2 || input.blackjackPayout === 1) rules.blackjackPayout = input.blackjackPayout;
  if (whole(input.betStep, 1, 1_000_000)) rules.betStep = input.betStep;
  if (whole(input.minBet, 1, 100_000_000)) rules.minBet = input.minBet;
  if (whole(input.maxBet, 1, 100_000_000)) rules.maxBet = input.maxBet;
  if (typeof input.penetration === 'number' && input.penetration > 0.1 && input.penetration <= 0.95) rules.penetration = input.penetration;
  for (const f of ['dealerHitsSoft17', 'dealerPeeks', 'doubleAfterSplit', 'insurance', 'resplitAces', 'hitSplitAces']) {
    if (typeof input[f] === 'boolean') rules[f] = input[f];
  }
  if (input.surrender === 'none' || input.surrender === 'late') rules.surrender = input.surrender;
  if (rules.maxBet < rules.minBet) { rules.minBet = DEFAULT_RULES.minBet; rules.maxBet = DEFAULT_RULES.maxBet; }
  return rules;
}

/** Aposta válida para a mesa: inteira, dentro dos limites e em múltiplos do passo. */
export function validBet(rules, amount) {
  return Number.isInteger(amount) && amount >= rules.minBet && amount <= rules.maxBet && amount % rules.betStep === 0;
}

// ---------------------------------------------------------------- sapato

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['S', 'H', 'D', 'C']; // espadas, copas, ouros, paus

function freshCards(decks) {
  const cards = [];
  for (let d = 0; d < decks; d++) for (const suit of SUITS) for (const rank of RANKS) cards.push({ rank, suit });
  for (let i = cards.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  return cards;
}

export function createShoe(decks = DEFAULT_RULES.decks, penetration = DEFAULT_RULES.penetration) {
  return { cards: freshCards(decks), position: 0, decks, penetration, needsShuffle: false, shuffles: 1 };
}
export function reshuffle(shoe) {
  shoe.cards = freshCards(shoe.decks); shoe.position = 0; shoe.needsShuffle = false; shoe.shuffles += 1;
  return shoe;
}
export const cutCardReached = (shoe) => shoe.position >= shoe.cards.length * shoe.penetration;
export const cardsRemaining = (shoe) => shoe.cards.length - shoe.position;
/** Tira uma carta. Se o sapato acabar no meio de uma rodada, embaralha de novo em vez de falhar. */
export function draw(shoe) {
  if (shoe.position >= shoe.cards.length) reshuffle(shoe);
  const c = shoe.cards[shoe.position];
  shoe.position += 1;
  return { rank: c.rank, suit: c.suit };
}

// ---------------------------------------------------------------- rodada

/**
 * Abre uma rodada e distribui: uma carta para cada lugar, a carta aberta do dealer, a segunda de cada lugar
 * e a carta fechada do dealer. bets = [{ seat, userId, bet }].
 */
export function createRound({ rules = DEFAULT_RULES, shoe, bets }) {
  if (shoe.needsShuffle || cutCardReached(shoe)) reshuffle(shoe);
  const seats = [...bets].sort((a, b) => a.seat - b.seat).map((b) => ({
    seat: b.seat, userId: b.userId, active: 0, insurance: null, insuranceBet: 0,
    hands: [createHand({ id: `${b.seat}a`, bet: b.bet })], nextHand: 1,
  }));
  const round = { rules, shoe, phase: 'dealing', dealer: { cards: [], holeRevealed: false }, seats, turn: null, results: null };
  for (const s of seats) s.hands[0].cards.push(draw(shoe));
  round.dealer.cards.push(draw(shoe));
  for (const s of seats) s.hands[0].cards.push(draw(shoe));
  round.dealer.cards.push(draw(shoe));
  if (rules.insurance && round.dealer.cards[0].rank === 'A') { round.phase = 'insurance'; return round; }
  return resolveNaturals(round);
}

const seatOf = (round, seat) => round.seats.find((s) => s.seat === seat);
const isTen = (rank) => rank === '10' || rank === 'J' || rank === 'Q' || rank === 'K';
export const dealerNatural = (cards) => cards.length === 2 && handValue(cards).total === 21;

/** O dealer confere a carta fechada quando mostra Ás ou carta de 10. Naturais dos jogadores não decidem mais nada. */
function resolveNaturals(round) {
  const up = round.dealer.cards[0];
  const peeks = round.rules.dealerPeeks && (up.rank === 'A' || isTen(up.rank));
  if (peeks && dealerNatural(round.dealer.cards)) {
    for (const s of round.seats) for (const h of s.hands) h.resolved = true;
    return finish(round);
  }
  for (const s of round.seats) {
    const h = s.hands[0];
    if (isBlackjack(h)) { h.resolved = true; h.stood = true; }
  }
  round.phase = 'player';
  return advance(round);
}

/** Próxima mão sem decisão, na ordem dos lugares; sem nenhuma, é a vez do dealer. */
function advance(round) {
  for (const s of round.seats) {
    const i = s.hands.findIndex((h) => !h.resolved);
    if (i !== -1) { s.active = i; round.turn = s.seat; return round; }
  }
  round.turn = null;
  return playDealer(round);
}

export function shouldDealerDraw(cards, hitsSoft17) {
  const v = handValue(cards);
  if (v.total < 17) return true;
  return v.total === 17 && v.soft && hitsSoft17;
}

function playDealer(round) {
  round.phase = 'dealer';
  // Só compra se alguma mão ainda depende do resultado do dealer (não estourou, não desistiu e não é natural).
  const live = round.seats.some((s) => s.hands.some((h) => !h.surrendered && !handValue(h.cards).busted && !isBlackjack(h)));
  if (live) while (shouldDealerDraw(round.dealer.cards, round.rules.dealerHitsSoft17)) round.dealer.cards.push(draw(round.shoe));
  return finish(round);
}

function finish(round) {
  round.dealer.holeRevealed = true;
  round.phase = 'settled';
  round.turn = null;
  for (const s of round.seats) for (const h of s.hands) h.resolved = true;
  round.results = settleRound(round);
  round.shoe.needsShuffle = cutCardReached(round.shoe);
  return round;
}

// ---------------------------------------------------------------- ações

/** Ações válidas agora para o lugar. balance = fichas disponíveis para cobrir dobrar, dividir ou seguro. */
export function availableActions(round, seat, { balance = Infinity } = {}) {
  const s = seatOf(round, seat);
  if (!s) return [];
  if (round.phase === 'insurance') {
    if (s.insurance !== null) return [];
    const cost = Math.floor(s.hands[0].bet / 2);
    return cost > 0 && balance >= cost ? ['insurance', 'no_insurance'] : ['no_insurance'];
  }
  if (round.phase !== 'player' || round.turn !== seat) return [];
  const h = s.hands[s.active];
  if (!h || h.resolved) return [];
  if (handValue(h.cards).total >= 21) return [];
  if (h.fromSplitAces && !round.rules.hitSplitAces) return [];
  const out = ['hit', 'stand'];
  const two = h.cards.length === 2;
  const afford = balance >= h.bet;
  if (two && afford && (!h.fromSplit || round.rules.doubleAfterSplit)) out.push('double');
  if (two && afford && isPair(h.cards) && s.hands.length < round.rules.maxSplitHands && (!h.fromSplitAces || round.rules.resplitAces)) out.push('split');
  if (round.rules.surrender === 'late' && two && !h.fromSplit && s.hands.length === 1) out.push('surrender');
  return out;
}

/**
 * Executa uma ação. Devolve { ok, wager } (fichas extras a cobrar: dobrar, dividir, seguro) ou { error }.
 * Quem chama cobra o wager ANTES de aplicar (ver dryRun em manager.js) — o motor nunca deixa o saldo negativo.
 */
export function act(round, seat, action, { balance = Infinity } = {}) {
  const s = seatOf(round, seat);
  if (!s) return { error: 'not_seated' };
  if (round.phase === 'insurance') {
    if (!availableActions(round, seat, { balance }).includes(action)) return { error: s.insurance !== null ? 'already_decided' : 'invalid_action' };
    let wager = 0;
    if (action === 'insurance') { s.insurance = true; s.insuranceBet = Math.floor(s.hands[0].bet / 2); wager = s.insuranceBet; } else s.insurance = false;
    if (round.seats.every((x) => x.insurance !== null)) resolveNaturals(round);
    return { ok: true, wager };
  }
  if (round.phase !== 'player') return { error: 'not_playing' };
  if (round.turn !== seat) return { error: 'not_your_turn' };
  if (!availableActions(round, seat, { balance }).includes(action)) return { error: action === 'double' || action === 'split' ? (balance < s.hands[s.active].bet ? 'insufficient_funds' : 'invalid_action') : 'invalid_action' };
  const h = s.hands[s.active];
  const resolve = (patch = {}) => { Object.assign(h, patch, { resolved: true }); advance(round); };
  switch (action) {
    case 'hit': {
      h.cards.push(draw(round.shoe));
      const v = handValue(h.cards);
      if (v.total >= 21) resolve({ stood: v.total === 21 });
      return { ok: true, wager: 0 };
    }
    case 'stand': resolve({ stood: true }); return { ok: true, wager: 0 };
    case 'double': {
      const wager = h.bet;
      h.bet *= 2; h.doubled = true;
      h.cards.push(draw(round.shoe));
      resolve();
      return { ok: true, wager };
    }
    case 'surrender': resolve({ surrendered: true }); return { ok: true, wager: 0 };
    case 'split': {
      const wager = h.bet;
      const aces = h.cards[0].rank === 'A';
      const left = { ...h, cards: [h.cards[0], draw(round.shoe)], fromSplit: true, fromSplitAces: aces, splitDepth: h.splitDepth + 1 };
      const right = createHand({ id: `${seat}${'abcdefgh'[s.nextHand++] || s.nextHand}`, bet: h.bet, cards: [h.cards[1], draw(round.shoe)], fromSplit: true, fromSplitAces: aces, splitDepth: h.splitDepth + 1 });
      s.hands.splice(s.active, 1, left, right);
      for (const x of s.hands) {
        if (x.resolved) continue;
        if (x.fromSplitAces && !round.rules.hitSplitAces) { x.resolved = true; x.stood = true; } // ases divididos: uma carta cada
        else if (handValue(x.cards).total === 21) { x.resolved = true; x.stood = true; }
      }
      advance(round);
      return { ok: true, wager };
    }
    default: return { error: 'invalid_action' };
  }
}

/** Tempo esgotado ou jogador saiu: para a mão atual (ou recusa o seguro). Devolve true se algo mudou. */
export function autoAct(round, seat) {
  if (round.phase === 'insurance') { const s = seatOf(round, seat); if (s && s.insurance === null) { act(round, seat, 'no_insurance'); return true; } return false; }
  if (round.phase !== 'player' || round.turn !== seat) return false;
  return !!act(round, seat, 'stand').ok;
}

// ---------------------------------------------------------------- liquidação

/** Resultado de uma mão contra o dealer. returned = fichas que voltam (aposta + ganho). Fichas inteiras: 3:2 arredonda para baixo. */
export function settleHand(hand, dealerCards, rules) {
  const p = handValue(hand.cards);
  const d = handValue(dealerCards);
  const dNat = dealerNatural(dealerCards);
  const pNat = isBlackjack(hand);
  const base = { handId: hand.id, bet: hand.bet, playerTotal: p.total, dealerTotal: d.total };
  const out = (outcome, returned) => ({ ...base, outcome, returned, net: returned - hand.bet });
  if (hand.surrendered) return out('surrender', Math.floor(hand.bet / 2));
  if (p.busted) return out('bust', 0);
  if (pNat && dNat) return out('push', hand.bet);
  if (pNat) return out('blackjack', hand.bet + Math.floor(hand.bet * rules.blackjackPayout));
  if (dNat) return out('lose', 0);
  if (d.busted) return out('dealer-bust', hand.bet * 2);
  if (p.total > d.total) return out('win', hand.bet * 2);
  if (p.total === d.total) return out('push', hand.bet);
  return out('lose', 0);
}

/** Liquida cada lugar separadamente: vários jogadores podem ganhar (ou perder) na mesma rodada. */
export function settleRound(round) {
  const dNat = dealerNatural(round.dealer.cards);
  return round.seats.map((s) => {
    const hands = s.hands.map((h) => settleHand(h, round.dealer.cards, round.rules));
    const insurance = s.insuranceBet > 0 ? { bet: s.insuranceBet, won: dNat, returned: dNat ? s.insuranceBet * 3 : 0 } : null;
    const wagered = hands.reduce((a, r) => a + r.bet, 0) + (insurance?.bet || 0);
    const returned = hands.reduce((a, r) => a + r.returned, 0) + (insurance?.returned || 0);
    return { seat: s.seat, userId: s.userId, hands, insurance, wagered, returned, net: returned - wagered };
  });
}

// ---------------------------------------------------------------- o que o cliente vê

/** Visão pública da rodada: a carta fechada do dealer só aparece depois de revelada; o sapato nunca sai. */
export function publicView(round) {
  if (!round) return null;
  const shown = round.dealer.holeRevealed ? round.dealer.cards : round.dealer.cards.slice(0, 1);
  const dv = handValue(shown);
  return {
    phase: round.phase,
    turn: round.turn,
    dealer: {
      cards: round.dealer.holeRevealed ? round.dealer.cards.map((c) => ({ ...c })) : [{ ...round.dealer.cards[0] }, null],
      total: dv.total, soft: dv.soft && !dv.busted, busted: dv.busted, blackjack: round.dealer.holeRevealed && dealerNatural(round.dealer.cards),
    },
    seats: round.seats.map((s) => ({
      seat: s.seat, active: s.active, insurance: s.insurance, insuranceBet: s.insuranceBet,
      hands: s.hands.map((h) => {
        const v = handValue(h.cards);
        return { id: h.id, cards: h.cards.map((c) => ({ ...c })), bet: h.bet, total: v.total, soft: v.soft && !v.busted, busted: v.busted,
          blackjack: isBlackjack(h), doubled: h.doubled, surrendered: h.surrendered, resolved: h.resolved, fromSplit: h.fromSplit };
      }),
    })),
    results: round.results,
  };
}
