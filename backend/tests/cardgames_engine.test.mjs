// Motores do Truco Paulista, Truco Mineiro e Pife: regras dos regulamentos e erros corrigidos do motor de origem.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../cardgames/truco/engine.js';
import * as P from '../cardgames/pife/engine.js';

const C = (v, s) => ({ value: v, suit: s });
// Mãos fixas: cards[seat] = 3 cartas; vira opcional
const fixed = (cards, vira = C('7', 'O')) => () => ({ cards, vira });
const mk = (variant, cards, vira, extra = {}) => T.createTruco({ variant, players: ['a', 'b', 'c', 'd'], deal: fixed(cards, vira), firstDealer: 3, ...extra });
const ids = (g, seat) => g.hand.hands[seat].map((c) => c.id);
const playFirst = (g, seat, covered = false) => T.play(g, seat, ids(g, seat)[0], covered);

// ----------------------------------------------------------------- Paulista

test('Paulista: manilha é a carta seguinte à vira, com naipes Paus > Copas > Espadas > Ouros', () => {
  assert.equal(T.manilhaValueForVira('7'), 'Q');
  assert.equal(T.manilhaValueForVira('3'), '4');
  const vira = C('7', 'O');
  assert.ok(T.cardPower(C('Q', 'P'), 'paulista', vira) > T.cardPower(C('Q', 'C'), 'paulista', vira));
  assert.ok(T.cardPower(C('Q', 'O'), 'paulista', vira) > T.cardPower(C('3', 'P'), 'paulista', vira));
  assert.ok(T.cardPower(C('J', 'O'), 'paulista', vira) > T.cardPower(C('K', 'O'), 'paulista', C('5', 'O')) === false);
  assert.equal(T.createDeck().length, 40);
});

test('Paulista: truco só na própria vez; quem corre do Seis dá 3 pontos a quem pediu o Seis', () => {
  const g = mk('paulista', { 0: [C('4', 'P'), C('5', 'P'), C('6', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] });
  assert.equal(g.hand.turn, 0);
  assert.equal(T.askRaise(g, 1).error, 'not_your_turn'); // fora da vez
  assert.equal(T.askRaise(g, 0).to, 3);
  assert.equal(T.respond(g, 2, 'accept').error, 'not_your_team'); // parceiro não responde ao próprio pedido
  assert.equal(T.respond(g, 1, 'raise').to, 6); // dupla B sobe para Seis
  T.respond(g, 0, 'run'); // dupla A corre
  assert.deepEqual(g.score, [0, 3]);
});

test('Paulista: correr do Truco dá 1; do Nove dá 6; só quem aceitou pode aumentar depois', () => {
  const cards = { 0: [C('4', 'P'), C('5', 'P'), C('6', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] };
  const g = mk('paulista', cards);
  T.askRaise(g, 0); T.respond(g, 1, 'run');
  assert.deepEqual(g.score, [1, 0]);
  const h = mk('paulista', cards);
  T.askRaise(h, 0); T.respond(h, 3, 'accept'); // vale 3; agora só a dupla B pode pedir
  assert.equal(T.askRaise(h, 0).error, 'not_your_raise');
  playFirst(h, 0);
  assert.equal(T.askRaise(h, 1).to, 6);
  T.respond(h, 0, 'raise'); // Nove
  T.respond(h, 1, 'run');
  assert.deepEqual(h.score, [6, 0]);
});

test('Paulista: carta coberta proibida na 1.ª vaza, perde de tudo e fica escondida dos outros', () => {
  const vira = C('7', 'O');
  const g = mk('paulista', { 0: [C('3', 'P'), C('3', 'C'), C('4', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] }, vira);
  assert.equal(playFirst(g, 0, true).error, 'cover_not_allowed');
  playFirst(g, 0); playFirst(g, 1); playFirst(g, 2); playFirst(g, 3); // dupla A leva a 1.ª com o 3♣
  assert.equal(g.hand.turn, 0);
  const coveredId = ids(g, 0)[0]; // 3♥ coberto
  assert.equal(T.play(g, 0, coveredId, true).ok, true);
  const vOpp = T.viewFor(g, 1); const vOwner = T.viewFor(g, 0); const vMate = T.viewFor(g, 2);
  assert.equal(vOpp.current[0].card, null);
  assert.equal(vMate.current[0].card, null);
  assert.deepEqual(vOwner.current[0].card, { value: '3', suit: 'C' });
  assert.equal(JSON.stringify(vOpp).includes(coveredId), false);
  playFirst(g, 1); playFirst(g, 2); playFirst(g, 3); // 3♥ coberto não vale: o 5 de alguém vence
  assert.notEqual(g.hand.vazas[1].winnerSeat, 0);
  assert.equal(JSON.stringify(T.viewFor(g, 3).vazas[1]).includes('"value":"3","suit":"C"'), false);
});

test('Paulista: empate entre parceiros é vitória da dupla; empate entre adversários segue o art. 5 §2', () => {
  assert.equal(T.handWinner([null, 1]), 1);
  assert.equal(T.handWinner([0, null]), 0);
  assert.equal(T.handWinner([null, null]), undefined);
  assert.equal(T.handWinner([null, null, 1]), 1);
  assert.equal(T.handWinner([0, 1, null]), 0);
  assert.equal(T.handWinner([null, null, null]), null);
  const vira = C('5', 'O'); // manilha 6
  // parceiros 0 e 2 empatam com 3; adversários jogam 4 e 5
  const g = mk('paulista', { 0: [C('3', 'P'), C('4', 'P'), C('5', 'P')], 1: [C('4', 'C'), C('Q', 'C'), C('5', 'C')], 2: [C('3', 'E'), C('Q', 'E'), C('J', 'E')], 3: [C('4', 'O'), C('7', 'O'), C('K', 'O')] }, vira);
  playFirst(g, 0); playFirst(g, 1); playFirst(g, 2); playFirst(g, 3);
  assert.equal(g.hand.vazas[0].winnerTeam, 0);
  assert.equal(g.hand.turn, 0, 'abre a próxima quem jogou primeiro a carta vencedora');
  // empate entre adversários: 4♣ x 4♥ (os outros mais fracos? não há mais fraco que 4) → empate; abre quem jogou o primeiro 4
  playFirst(g, 0); // 4♣
  playFirst(g, 1); // Q♥
  assert.equal(g.hand.current.length, 2);
});

test('Paulista: vaza empatada entre adversários e quem abre a seguinte', () => {
  const vira = C('5', 'O'); // manilha 6
  const g = mk('paulista', { 0: [C('K', 'P'), C('4', 'P'), C('5', 'P')], 1: [C('K', 'C'), C('4', 'C'), C('5', 'C')], 2: [C('4', 'E'), C('7', 'E'), C('Q', 'E')], 3: [C('4', 'O'), C('7', 'O'), C('Q', 'O')] }, vira);
  playFirst(g, 0); playFirst(g, 1); playFirst(g, 2); playFirst(g, 3); // K x K empatam (A e B)
  assert.equal(g.hand.vazas[0].winnerTeam, null);
  assert.equal(g.hand.turn, 0, 'no empate abre quem jogou a primeira carta empatada');
});

test('Paulista: Mão de 11 — dupla vê as cartas do parceiro, decide em conjunto, vale 3 e não aceita truco', () => {
  const cards = { 0: [C('4', 'P'), C('5', 'P'), C('6', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] };
  const g = mk('paulista', cards);
  g.score = [11, 4]; T.startHand(g);
  assert.equal(g.phase, 'decide');
  assert.equal(T.viewFor(g, 0).partnerHand.length, 3);
  assert.equal(T.viewFor(g, 1).partnerHand, null, 'adversário não vê');
  assert.equal(T.decide(g, 1, 'play').error, 'not_your_team');
  T.decide(g, 0, 'play');
  assert.equal(g.phase, 'decide', 'espera o parceiro');
  T.decide(g, 2, 'play');
  assert.equal(g.phase, 'play'); assert.equal(g.hand.value, 3);
  assert.equal(T.askRaise(g, g.hand.turn).error, 'truco_blocked');
  const r = mk('paulista', cards); r.score = [4, 11]; T.startHand(r);
  T.decide(r, 1, 'run');
  assert.deepEqual(r.score, [5, 11], 'correr da Mão de 11 dá 1 ponto aos adversários');
});

test('Paulista: 11×11 é Mão de Ferro — cartas às cegas e quem vence a mão vence a partida', () => {
  const vira = C('5', 'O');
  const g = mk('paulista', { 0: [C('3', 'P'), C('3', 'C'), C('3', 'E')], 1: [C('4', 'C'), C('4', 'O'), C('5', 'C')], 2: [C('4', 'E'), C('7', 'E'), C('Q', 'E')], 3: [C('4', 'P'), C('7', 'O'), C('Q', 'O')] }, vira);
  g.score = [11, 11]; T.startHand(g);
  assert.equal(g.hand.special, 'ferro');
  assert.equal(T.viewFor(g, 0).myHand.every((c) => c.hidden && !c.value), true);
  assert.equal(T.askRaise(g, g.hand.turn).error, 'truco_blocked');
  for (let i = 0; i < 8; i++) playFirst(g, g.hand.turn);
  assert.equal(g.phase, 'matchOver'); assert.equal(g.winnerTeam, 0);
});

// ----------------------------------------------------------------- Mineiro

test('Mineiro: manilhas fixas 4♣ > 7♥ > A♠ > 7♦ (A♠, não 7♠)', () => {
  const p = (v, s) => T.cardPower(C(v, s), 'mineiro', null);
  assert.ok(p('4', 'P') > p('7', 'C') && p('7', 'C') > p('A', 'E') && p('A', 'E') > p('7', 'O'));
  assert.ok(p('7', 'O') > p('3', 'P'));
  assert.ok(p('7', 'E') < p('3', 'E'), '7♠ não é manilha');
  assert.ok(p('A', 'C') < p('2', 'C'), 'outros ases são cartas comuns');
});

test('Mineiro: mão vale 2, truco 4, seis 8, doze vale a partida; correr dá o valor anterior', () => {
  const cards = { 0: [C('4', 'P'), C('5', 'P'), C('6', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] };
  const g = mk('mineiro', cards, null);
  assert.equal(g.hand.value, 2);
  T.askRaise(g, 0); T.respond(g, 1, 'run');
  assert.deepEqual(g.score, [2, 0]);
  const h = mk('mineiro', cards, null);
  T.askRaise(h, 0); T.respond(h, 1, 'raise'); T.respond(h, 0, 'run');
  assert.deepEqual(h.score, [0, 4], 'correr do Seis (8) dá 4');
  const m = mk('mineiro', cards, null);
  T.askRaise(m, 0); T.respond(m, 1, 'raise'); assert.equal(T.respond(m, 0, 'raise').to, 'match');
  T.respond(m, 1, 'accept');
  assert.equal(m.hand.value, 'match');
  for (let i = 0; i < 12 && m.phase === 'play'; i++) playFirst(m, m.hand.turn);
  assert.equal(m.phase, 'matchOver', 'Doze aceito: quem vence a mão vence a partida');
  const run = mk('mineiro', cards, null);
  T.askRaise(run, 0); T.respond(run, 1, 'raise'); T.respond(run, 0, 'raise'); T.respond(run, 1, 'run');
  assert.deepEqual(run.score, [8, 0], 'correr do Doze dá 8');
});

test('Mineiro: Mão de 10 — decisão da dupla sem mostrar cartas, vale 4; recusar dá 2', () => {
  const cards = { 0: [C('4', 'P'), C('5', 'P'), C('6', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] };
  const g = mk('mineiro', cards, null);
  g.score = [10, 6]; T.startHand(g);
  assert.equal(g.phase, 'decide');
  assert.equal(T.viewFor(g, 0).partnerHand, null, 'no Mineiro a dupla não mostra cartas');
  T.decide(g, 0, 'play'); T.decide(g, 2, 'play');
  assert.equal(g.hand.value, 4);
  const r = mk('mineiro', cards, null); r.score = [10, 6]; T.startHand(r);
  T.decide(r, 2, 'run');
  assert.deepEqual(r.score, [10, 8]);
  const both = mk('mineiro', cards, null); both.score = [10, 10]; T.startHand(both);
  assert.equal(both.phase, 'play'); assert.equal(both.hand.value, 4);
  assert.equal(T.askRaise(both, both.hand.turn).error, 'truco_blocked');
});

test('Paulista e Mineiro pontuam separado: mesma mão, valores diferentes', () => {
  const cards = { 0: [C('3', 'P'), C('3', 'C'), C('2', 'P')], 1: [C('4', 'C'), C('5', 'C'), C('6', 'C')], 2: [C('4', 'E'), C('5', 'E'), C('6', 'E')], 3: [C('4', 'O'), C('5', 'O'), C('6', 'O')] };
  for (const [variant, expected] of [['paulista', 1], ['mineiro', 2]]) {
    const g = mk(variant, cards, C('K', 'O'));
    for (let i = 0; i < 8 && g.phase === 'play'; i++) playFirst(g, g.hand.turn);
    assert.deepEqual(g.score, [expected, 0], variant);
  }
});

test('Truco: partida completa até 12 com cartas aleatórias termina com um vencedor', () => {
  for (const variant of ['paulista', 'mineiro']) {
    const g = T.createTruco({ variant, players: ['a', 'b', 'c', 'd'] });
    for (let i = 0; i < 2000 && g.phase !== 'matchOver'; i++) {
      if (g.phase === 'handOver') T.startHand(g);
      else T.autoAct(g);
    }
    assert.equal(g.phase, 'matchOver', variant);
    assert.ok(g.score[g.winnerTeam] >= 12);
  }
});

// ----------------------------------------------------------------- Pife

const PC = (rank, suit, id) => ({ rank, suit, id: id || `${rank}${suit}${Math.random()}` });

test('Pife: trincas e sequências (A-2-3 e Q-K-A valem, K-A-2 não)', () => {
  assert.equal(P.isTrinca([PC(7, 'P'), PC(7, 'C'), PC(7, 'E')]), true);
  assert.equal(P.isTrinca([PC(7, 'P'), PC(7, 'C'), PC(7, 'E'), PC(7, 'O')]), false, 'quatro naipes não formam jogo');
  assert.equal(P.isTrinca([PC(7, 'P'), PC(7, 'C'), PC(7, 'E'), PC(7, 'C')]), true, '4.ª carta repetindo naipe');
  assert.equal(P.isTrinca([PC(7, 'P'), PC(7, 'P'), PC(7, 'C')]), false);
  assert.equal(P.isSequence([PC(1, 'C'), PC(2, 'C'), PC(3, 'C')]), true);
  assert.equal(P.isSequence([PC(12, 'C'), PC(13, 'C'), PC(1, 'C')]), true);
  assert.equal(P.isSequence([PC(13, 'C'), PC(1, 'C'), PC(2, 'C')]), false);
  assert.equal(P.isSequence([PC(5, 'C'), PC(6, 'C'), PC(6, 'C'), PC(7, 'C')]), false, 'sem carta repetida');
  assert.equal(P.isSequence([PC(5, 'C'), PC(6, 'C'), PC(7, 'O')]), false);
});

test('Pife: dois baralhos com id próprio por carta física, 9 cartas por jogador, descarte vazio', () => {
  const deck = P.createDecks();
  assert.equal(deck.length, 104);
  assert.equal(new Set(deck.map((c) => c.id)).size, 104);
  const g = P.createPife({ players: ['a', 'b'] });
  assert.equal(g.hands[0].length, 9); assert.equal(g.hands[1].length, 9);
  assert.equal(g.discard.length, 0); assert.equal(g.stock.length, 86);
  assert.equal(P.draw(g, 0, 'discard').error, 'discard_empty');
  assert.equal(P.viewFor(g, 1).myHand.length, 9);
  assert.equal(JSON.stringify(P.viewFor(g, 1)).includes(g.hands[0][0].id), false, 'mão do adversário não vai para o outro');
});

function rigged(hand0, nextCard) {
  // monte arrumado: o último a sair (pop) é o primeiro da mão; mão 0 recebe hand0, mão 1 recebe lixo
  const filler = []; let n = 0;
  for (const s of ['P', 'C', 'E', 'O']) for (let r = 1; r <= 13; r++) filler.push({ rank: r, suit: s, id: `f${n++}` });
  const deal = [];
  for (let i = 0; i < 9; i++) { deal.push(hand0[i]); deal.push(filler[i * 3 + 1]); }
  const stock = [...filler.slice(40), nextCard];
  return [...stock, ...deal.reverse()];
}

test('Pife: batida com 10 sem descartar e com 9 descartando; mesma carta em dois jogos é recusada', () => {
  const h = [PC(1, 'C', 'a1'), PC(2, 'C', 'a2'), PC(3, 'C', 'a3'), PC(7, 'P', 'b1'), PC(7, 'C', 'b2'), PC(7, 'E', 'b3'), PC(10, 'O', 'c1'), PC(11, 'O', 'c2'), PC(12, 'O', 'c3')];
  const g = P.createPife({ players: ['a', 'b'], deck: rigged(h, PC(13, 'O', 'k')) });
  assert.equal(P.knock(g, 0, [['a1', 'a2', 'a3']]).error, 'draw_first', 'bater só depois de comprar');
  P.draw(g, 0, 'stock');
  assert.equal(P.knock(g, 1, [['a1', 'a2', 'a3']]).error, 'not_your_turn');
  assert.equal(P.knock(g, 0, [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3'], ['a1', 'c1', 'c2']], 'k').error, 'card_reused');
  assert.equal(P.knock(g, 0, [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3']], 'k').error, 'cards_left_over');
  const ten = P.knock(g, 0, [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3'], ['c1', 'c2', 'c3', 'k']]);
  assert.equal(ten.winner, 0);
  const g2 = P.createPife({ players: ['a', 'b'], deck: rigged(h, PC(5, 'E', 'x')) });
  P.draw(g2, 0, 'stock');
  assert.equal(P.knock(g2, 0, [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3'], ['c1', 'c2', 'c3']], 'x').winner, 0);
  assert.deepEqual(P.findKnock(h.concat(PC(5, 'E', 'y'))).discardId, 'y');
});

test('Pife: monte acaba e o descarte vira monte, preservando a carta do topo', () => {
  const g = P.createPife({ players: ['a', 'b'] });
  g.discard = g.stock.splice(0, g.stock.length - 1); // quase tudo no descarte
  const top = g.discard.at(-1).id;
  P.draw(g, 0, 'stock'); // pega a última do monte
  P.discard(g, 0, g.hands[0][0].id);
  const topNow = g.discard.at(-1).id;
  P.draw(g, 1, 'stock'); // monte vazio → recicla
  assert.equal(g.recycles, 1);
  assert.equal(g.discard.length, 1); assert.equal(g.discard[0].id, topNow);
  assert.ok(top);
});

test('Pife: não descarta a carta que acabou de pegar do descarte; partida aleatória termina', () => {
  const g = P.createPife({ players: ['a', 'b'] });
  P.draw(g, 0, 'stock'); P.discard(g, 0, g.hands[0][0].id);
  P.draw(g, 1, 'discard');
  assert.equal(P.discard(g, 1, g.takenFromDiscard).error, 'cannot_discard_taken');
  const r = P.createPife({ players: ['a', 'b'] });
  for (let i = 0; i < 2000 && r.phase !== 'over'; i++) {
    if (r.phase === 'discard') { const k = P.findKnock(r.hands[r.turn]); if (k && k.discardId !== r.takenFromDiscard) { P.knock(r, r.turn, k.groups, k.discardId); break; } }
    P.autoAct(r);
  }
  assert.equal(r.phase, 'over');
});
