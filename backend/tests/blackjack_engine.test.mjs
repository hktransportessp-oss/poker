// Motor do Blackjack 21: regras da casa (6 baralhos, S17, 3:2), ações, liquidação por mão e várias mãos contra o mesmo dealer.
// Parte dos casos foi adaptada dos testes do Afterhand (tests/blackjack-engine.test.ts, commit 3e216eb, licença MIT).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as BJ from '../blackjack/engine.js';
import { handValue } from '../blackjack/hand.js';

const card = (n) => ({ rank: n.slice(0, -1).toUpperCase(), suit: n.slice(-1).toUpperCase() });
const cards = (...ns) => ns.map(card);
/** Sapato que distribui as cartas na ordem dada. */
const shoe = (...ns) => ({ cards: cards(...ns), position: 0, decks: 6, penetration: 0.99, needsShuffle: false, shuffles: 1 });
/** Um lugar, aposta 100: ordem de distribuição jogador, dealer aberta, jogador, dealer fechada. */
const solo = (seq, { bet = 100, rules } = {}) => BJ.createRound({ rules: { ...BJ.DEFAULT_RULES, ...rules }, shoe: shoe(...seq), bets: [{ seat: 0, userId: 'u1', bet }] });
const ranks = (h) => h.cards.map((c) => c.rank);

test('regra inicial da casa: 6 baralhos, dealer para no 17 suave, 3:2, seguro e rendição desligados', () => {
  const r = BJ.DEFAULT_RULES;
  assert.equal(r.decks, 6); assert.equal(r.dealerHitsSoft17, false); assert.equal(r.blackjackPayout, 1.5);
  assert.equal(r.insurance, false); assert.equal(r.surrender, 'none');
  const s = BJ.createShoe(6);
  assert.equal(s.cards.length, 312);
  assert.equal(s.cards.filter((c) => c.rank === 'A' && c.suit === 'S').length, 6);
});

test('apostas: inteiras, dentro dos limites e em múltiplos de 10', () => {
  const r = BJ.DEFAULT_RULES;
  assert.equal(BJ.validBet(r, 100), true);
  assert.equal(BJ.validBet(r, 15), false);
  assert.equal(BJ.validBet(r, 0), false);
  assert.equal(BJ.validBet(r, 1010), false);
  assert.equal(BJ.validBet(r, 10.5), false);
});

test('ás suave: A+6 vale 17 suave; com mais cartas o ás passa a valer 1', () => {
  assert.deepEqual(handValue(cards('AH', '6C')), { total: 17, soft: true, busted: false, hardTotal: 7 });
  assert.deepEqual(handValue(cards('AH', '6C', '9D')), { total: 16, soft: false, busted: false, hardTotal: 16 });
  assert.equal(handValue(cards('AH', 'AD', '9C')).total, 21);
  assert.equal(handValue(cards('AH', 'AD', 'AC', 'AS')).total, 14);
  // dealer para no 17 suave (S17) e compra com H17 ligado
  assert.equal(BJ.shouldDealerDraw(cards('AH', '6C'), false), false);
  assert.equal(BJ.shouldDealerDraw(cards('AH', '6C'), true), true);
  assert.equal(BJ.shouldDealerDraw(cards('10H', '6C'), false), true);
  assert.equal(BJ.shouldDealerDraw(cards('10H', '7C'), false), false);
});

test('distribuição: duas cartas para cada lado; a carta fechada não aparece na visão pública', () => {
  const r = solo(['9H', '7C', '8D', '6S']);
  assert.deepEqual(ranks(r.seats[0].hands[0]), ['9', '8']);
  assert.deepEqual(r.dealer.cards.map((c) => c.rank), ['7', '6']);
  assert.equal(r.phase, 'player'); assert.equal(r.turn, 0);
  const v = BJ.publicView(r);
  assert.equal(v.dealer.cards[1], null);
  assert.equal(v.dealer.total, 7);
  assert.equal(JSON.stringify(v).includes('shoe'), false);
  assert.equal(v.seats[0].hands[0].total, 17);
});

test('blackjack natural paga 3:2 na hora', () => {
  const r = solo(['AH', '7C', 'KD', '6S']);
  assert.equal(r.phase, 'settled');
  const res = r.results[0].hands[0];
  assert.equal(res.outcome, 'blackjack');
  assert.equal(res.returned, 250); // 100 de volta + 150
  assert.equal(res.net, 150);
});

test('3:2 em fichas inteiras: aposta ímpar arredonda o ganho para baixo', () => {
  const r = solo(['AH', '7C', 'KD', '6S'], { bet: 15, rules: { betStep: 1, minBet: 1 } });
  assert.equal(r.results[0].hands[0].returned, 15 + 22); // 22,5 → 22
});

test('empate devolve a aposta (inclusive natural contra natural)', () => {
  const both = solo(['AH', 'KC', 'KD', 'AS']);
  assert.equal(both.results[0].hands[0].outcome, 'push');
  assert.equal(both.results[0].hands[0].returned, 100);
  let r = solo(['10H', '10C', '9D', '9S']);
  BJ.act(r, 0, 'stand');
  assert.equal(r.results[0].hands[0].outcome, 'push');
  assert.equal(r.results[0].returned, 100);
  assert.equal(r.results[0].net, 0);
});

test('dealer confere o blackjack com Ás ou 10 à mostra; com carta baixa, o jogo segue', () => {
  const peek = solo(['9H', 'KC', '8D', 'AS']);
  assert.equal(peek.phase, 'settled');
  assert.equal(peek.results[0].hands[0].outcome, 'lose');
  assert.equal(solo(['9H', '6C', '8D', '5S']).phase, 'player');
});

test('estouro perde a aposta e o dealer não compra quando todas as mãos morreram', () => {
  const r = solo(['10H', '6C', '6D', '5S', '10C', '9D']);
  BJ.act(r, 0, 'hit');
  assert.equal(r.phase, 'settled');
  assert.equal(r.results[0].hands[0].outcome, 'bust');
  assert.equal(r.results[0].returned, 0);
  assert.equal(r.dealer.cards.length, 2);
});

test('21 com mais cartas para sozinho', () => {
  const r = solo(['10H', '6C', '6D', '5S', '5C', '9D', '8H']);
  BJ.act(r, 0, 'hit');
  assert.equal(r.seats[0].hands[0].resolved, true);
  assert.equal(r.phase, 'settled');
});

test('ações aparecem só quando valem', () => {
  const pair = solo(['8H', '6C', '8D', '5S']);
  assert.deepEqual(BJ.availableActions(pair, 0).sort(), ['double', 'hit', 'split', 'stand']);
  assert.deepEqual(BJ.availableActions(pair, 1), [], 'outro lugar não age');
  const afterHit = solo(['5H', '6C', '4D', '5S', '3C']);
  BJ.act(afterHit, 0, 'hit');
  assert.deepEqual(BJ.availableActions(afterHit, 0).sort(), ['hit', 'stand']);
  const poor = solo(['8H', '6C', '8D', '5S']);
  assert.deepEqual(BJ.availableActions(poor, 0, { balance: 50 }).sort(), ['hit', 'stand'], 'sem saldo: nada de dobrar ou dividir');
  assert.equal(BJ.act(poor, 0, 'double', { balance: 50 }).error, 'insufficient_funds');
  const surr = solo(['10H', '10C', '6D', '7S'], { rules: { surrender: 'late' } });
  assert.ok(BJ.availableActions(surr, 0).includes('surrender'));
  assert.ok(!BJ.availableActions(solo(['10H', '10C', '6D', '7S']), 0).includes('surrender'), 'rendição desligada na regra da casa');
});

test('dobrar: uma carta só e aposta em dobro', () => {
  const r = solo(['6H', '6C', '5D', '5S', '9C', '10D']);
  const a = BJ.act(r, 0, 'double');
  assert.equal(a.wager, 100);
  const h = r.seats[0].hands[0];
  assert.equal(h.bet, 200); assert.equal(h.cards.length, 3);
  assert.equal(r.phase, 'settled');
  // jogador 20; dealer 6, 5 e 10 faz 21
  assert.equal(r.results[0].hands[0].outcome, 'lose');
  assert.equal(r.results[0].wagered, 200);
  const win = solo(['6H', '6C', '5D', '10S', '9C', '8D']);
  BJ.act(win, 0, 'double');
  // jogador 20; dealer 16 compra 8 = 24
  assert.equal(win.results[0].hands[0].outcome, 'dealer-bust');
  assert.equal(win.results[0].returned, 400);
});

test('dividir: duas mãos com uma carta nova cada, segunda aposta e vez passando de mão em mão', () => {
  const r = solo(['8H', '6C', '8D', '5S', '3C', '2D', '10H', '10C']);
  const a = BJ.act(r, 0, 'split');
  assert.equal(a.wager, 100);
  const s = r.seats[0];
  assert.equal(s.hands.length, 2);
  assert.deepEqual(ranks(s.hands[0]), ['8', '3']);
  assert.deepEqual(ranks(s.hands[1]), ['8', '2']);
  assert.equal(s.active, 0);
  BJ.act(r, 0, 'stand');
  assert.equal(s.active, 1); assert.equal(r.phase, 'player');
  assert.ok(BJ.availableActions(r, 0).includes('double'), 'dobrar depois de dividir vale');
});

test('ases divididos recebem uma carta cada e 21 depois de dividir não é blackjack', () => {
  const r = solo(['AH', '6C', 'AD', '5S', 'KC', '7D', '7H']);
  BJ.act(r, 0, 'split');
  assert.ok(r.seats[0].hands.every((h) => h.cards.length === 2));
  assert.equal(r.phase, 'settled');
  const first = r.results[0].hands[0];
  assert.equal(first.playerTotal, 21);
  assert.notEqual(first.outcome, 'blackjack');
  assert.equal(first.returned, 200, '21 comum paga 1:1');
});

test('limite de mãos ao dividir', () => {
  const r = solo(['8H', '6C', '8D', '5S', '8C', '8S', '8H', '8D', '8C', '8S', '2H', '3D'], { rules: { maxSplitHands: 2 } });
  BJ.act(r, 0, 'split');
  assert.ok(!BJ.availableActions(r, 0).includes('split'));
});

test('dois ou mais vencedores na mesma rodada, cada mão liquidada contra o dealer', () => {
  // ordem: 1ª carta de cada lugar (0,1,2), dealer aberta, 2ª de cada lugar, dealer fechada
  const r = BJ.createRound({ shoe: shoe('10H', '10C', '9D', '7S', '9H', '10D', '7C', '10S'), bets: [
    { seat: 0, userId: 'a', bet: 100 }, { seat: 1, userId: 'b', bet: 50 }, { seat: 2, userId: 'c', bet: 200 },
  ] });
  assert.equal(r.turn, 0);
  assert.equal(BJ.act(r, 1, 'stand').error, 'not_your_turn');
  BJ.act(r, 0, 'stand'); assert.equal(r.turn, 1);
  BJ.act(r, 1, 'stand'); assert.equal(r.turn, 2);
  BJ.act(r, 2, 'stand');
  // dealer 7+10 = 17 e para. a: 19 ganha, b: 20 ganha, c: 16 perde
  assert.equal(r.phase, 'settled');
  const [a, b, c] = r.results;
  assert.equal(a.hands[0].outcome, 'win'); assert.equal(a.returned, 200);
  assert.equal(b.hands[0].outcome, 'win'); assert.equal(b.returned, 100);
  assert.equal(c.hands[0].outcome, 'lose'); assert.equal(c.returned, 0);
});

test('natural de um jogador não encerra a rodada dos outros', () => {
  const r = BJ.createRound({ shoe: shoe('AH', '9C', '6D', 'KD', '8S', '10S', '5H'), bets: [
    { seat: 0, userId: 'a', bet: 100 }, { seat: 1, userId: 'b', bet: 100 },
  ] });
  assert.equal(r.phase, 'player');
  assert.equal(r.turn, 1, 'quem tem natural não decide nada');
  BJ.act(r, 1, 'stand');
  assert.equal(r.results[0].hands[0].outcome, 'blackjack');
  assert.equal(r.results[0].returned, 250);
});

test('seguro no motor (desligado na casa): paga 2:1 contra natural do dealer', () => {
  const rules = { ...BJ.DEFAULT_RULES, insurance: true };
  const r = BJ.createRound({ rules, shoe: shoe('9H', 'AC', '8D', 'KS'), bets: [{ seat: 0, userId: 'a', bet: 100 }] });
  assert.equal(r.phase, 'insurance');
  assert.equal(BJ.act(r, 0, 'insurance').wager, 50);
  assert.equal(r.phase, 'settled');
  assert.equal(r.results[0].wagered, 150);
  assert.equal(r.results[0].returned, 150);
  assert.equal(r.results[0].net, 0);
  const off = solo(['9H', 'AC', '8D', '5S']);
  assert.equal(off.phase, 'player', 'casa sem seguro: segue direto para as decisões');
});

test('rendição no motor (desligada na casa) devolve metade', () => {
  const r = solo(['10H', '10C', '6D', '7S'], { rules: { surrender: 'late' } });
  BJ.act(r, 0, 'surrender');
  assert.equal(r.results[0].hands[0].outcome, 'surrender');
  assert.equal(r.results[0].returned, 50);
});

test('tempo esgotado para a mão; ação repetida depois do fim não muda nada', () => {
  const r = solo(['10H', '5C', '8D', '2S', '9C', '6D']);
  assert.equal(BJ.autoAct(r, 0), true);
  assert.equal(r.results[0].hands[0].outcome, 'dealer-bust');
  const before = JSON.stringify(r.results);
  assert.equal(BJ.act(r, 0, 'stand').error, 'not_playing');
  assert.equal(BJ.act(r, 0, 'double').error, 'not_playing');
  assert.equal(JSON.stringify(r.results), before);
});

test('conservação: em mil rodadas aleatórias nenhuma mão paga mais que a regra permite', () => {
  const sh = BJ.createShoe(6);
  for (let i = 0; i < 1000; i++) {
    const r = BJ.createRound({ shoe: sh, bets: [{ seat: 0, userId: 'a', bet: 100 }, { seat: 3, userId: 'b', bet: 20 }] });
    let guard = 0;
    while (r.phase === 'player' && guard++ < 50) {
      const acts = BJ.availableActions(r, r.turn);
      BJ.act(r, r.turn, acts[Math.floor(Math.random() * acts.length)]);
    }
    assert.equal(r.phase, 'settled');
    for (const s of r.results) for (const h of s.hands) {
      assert.ok(h.returned >= 0 && h.returned <= h.bet * 2.5, `mão ${h.outcome} ${h.returned}/${h.bet}`);
      assert.ok(Number.isInteger(h.returned));
    }
  }
});
