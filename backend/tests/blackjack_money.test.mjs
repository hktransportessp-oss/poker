// Blackjack 21 com fichas de treino: aposta, dobrar e dividir cobrados uma vez, pagamento por mão, dois vencedores,
// saldo insuficiente, vez e aposta validadas no servidor, carta fechada fora do estado, reconexão, ação repetida,
// saída, reinício no meio da rodada e liquidação duplicada.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-bj-')), 'poker.db');
const { db } = await import('../db.js');
const wallet = await import('../wallet.js');
const store = await import('../blackjack/store.js');
const bj = await import('../blackjack/manager.js');

const sent = [];
bj.init({ send: (userId, msg) => sent.push({ userId, msg }) });

let seq = 0;
function newUser(chips = 10000) {
  const id = `b${++seq}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', ?, ?)").run(id, `bj${seq}`, chips, Date.now());
  return { id, userId: id, name: `Jogador ${seq}` };
}
const card = (n) => ({ rank: n.slice(0, -1), suit: n.slice(-1) });
const stack = (inst, ...ns) => bj._stackShoe(inst, ns.map(card));
const bal = (u) => wallet.getBalance(u.id);
const lastState = (u) => [...sent].reverse().find((s) => s.userId === u.id && s.msg.type === 'bj:state')?.msg.state;
const myHand = (u) => { const st = bj.stateFor(u.id); return st.round.seats.find((s) => s.seat === st.mySeat).hands[st.round.seats.find((s) => s.seat === st.mySeat).active]; };
const ledger = (u, reason) => db.prepare('SELECT COALESCE(SUM(delta),0) n, COUNT(*) c FROM chip_ledger WHERE user_id = ? AND reason = ?').get(u.id, reason);

test('mesas iniciais publicadas com a regra da casa', () => {
  const ts = bj.listTables();
  const solo = ts.find((t) => t.id === 'bj-individual');
  const shared = ts.find((t) => t.id === 'bj-compartilhada');
  assert.equal(solo.mode, 'solo'); assert.equal(shared.mode, 'shared'); assert.equal(shared.seats, 5);
  assert.deepEqual({ decks: solo.rules.decks, s17: !solo.rules.dealerHitsSoft17, pay: solo.rules.blackjackPayout, ins: solo.rules.insurance, sur: solo.rules.surrender, step: solo.rules.betStep },
    { decks: 6, s17: true, pay: '3:2', ins: false, sur: false, step: 10 });
});

test('individual: aposta cobrada uma vez, natural paga 3:2 e a carta fechada não sai do servidor antes da hora', () => {
  const u = newUser();
  const r = bj.sit(u, 'bj-individual');
  assert.equal(r.ok, true);
  stack(r.instanceId, 'AH', '7C', 'KD', '6S');
  assert.equal(bj.bet(u.id, 100).ok, true);
  assert.equal(bal(u), 10000 - 100 + 250);
  assert.equal(ledger(u, 'blackjack_bet').c, 1);
  assert.equal(ledger(u, 'blackjack_payout').n, 250);
  // rodada em jogo: carta fechada escondida
  stack(r.instanceId, '9H', '7C', '8D', '6S');
  bj.bet(u.id, 100);
  const st = bj.stateFor(u.id);
  assert.equal(st.phase, 'playing');
  assert.equal(st.round.dealer.cards[1], null);
  assert.equal(st.round.dealer.total, 7);
  const wire = JSON.stringify(lastState(u));
  assert.ok(!wire.includes('"6S"') && !/"rank":"6","suit":"S"/.test(wire), 'a carta fechada (6♠) não está no estado enviado');
  assert.ok(!wire.includes('shoe') && !wire.includes('position'), 'o sapato não vai para o cliente');
  assert.deepEqual(st.actions.sort(), ['double', 'hit', 'stand']);
  bj.act(u.id, 'stand');
  assert.equal(bj.stateFor(u.id).phase, 'betting');
  bj.leave(u.id);
});

test('aposta validada no servidor: limites, múltiplos de 10, uma por rodada e saldo insuficiente', () => {
  const u = newUser(50);
  const r = bj.sit(u, 'bj-individual');
  assert.equal(bj.bet(u.id, 5).error, 'invalid_bet');
  assert.equal(bj.bet(u.id, 15).error, 'invalid_bet');
  assert.equal(bj.bet(u.id, 5000).error, 'invalid_bet');
  const poor = bj.bet(u.id, 100);
  assert.equal(poor.error, 'insufficient_funds');
  assert.equal(poor.have, 50);
  assert.equal(bal(u), 50, 'nada foi cobrado');
  stack(r.instanceId, '8H', '6C', '8D', '5S', '3C', '2D');
  assert.equal(bj.bet(u.id, 50).ok, true);
  assert.equal(bal(u), 0);
  // sem saldo para dobrar ou dividir: as ações nem aparecem e o servidor recusa se forçadas
  assert.deepEqual(bj.stateFor(u.id).actions.sort(), ['hit', 'stand']);
  assert.equal(bj.act(u.id, 'double').error, 'insufficient_funds');
  assert.equal(bj.act(u.id, 'split').error, 'insufficient_funds');
  assert.equal(myHand(u).cards.length, 2, 'a mão ficou como estava');
  bj.act(u.id, 'stand');
  bj.leave(u.id);
});

test('dobrar e dividir cobram a aposta extra uma vez; toque repetido (mesmo actionId) não vale duas vezes', () => {
  const u = newUser();
  const r = bj.sit(u, 'bj-individual');
  stack(r.instanceId, '6H', '6C', '5D', '10S', '9C', '8D');
  bj.bet(u.id, 100);
  const h = myHand(u);
  assert.equal(bj.act(u.id, 'double', { handId: h.id, cards: 2, actionId: 'x1' }).ok, true);
  assert.equal(bj.act(u.id, 'double', { handId: h.id, cards: 2, actionId: 'x1' }).duplicate, true);
  // jogador 20, dealer 6+10+8 estoura: dobrou 200 e recebe 400
  assert.equal(ledger(u, 'blackjack_double').c, 1);
  assert.equal(bal(u), 10000 - 200 + 400);
  // dividir: 8,8 contra 6; mãos 8+3 e 8+2, ambas param; dealer 6+10 compra 10 = 26
  stack(r.instanceId, '8H', '6C', '8D', '10S', '3C', '2D', '10H');
  const before = bal(u);
  bj.bet(u.id, 100);
  assert.equal(bj.act(u.id, 'split', { actionId: 'y1' }).ok, true);
  assert.equal(bal(u), before - 200);
  assert.equal(bj.act(u.id, 'stand', { actionId: 'y2' }).ok, true);
  // mão velha (cartas que o jogador via antes) não vale para a mão nova
  assert.equal(bj.act(u.id, 'stand', { handId: '0a', cards: 2, actionId: 'y3' }).error, 'stale');
  assert.equal(bj.act(u.id, 'stand', { actionId: 'y4' }).ok, true);
  assert.equal(bal(u), before - 200 + 400, 'duas mãos ganhas contra o estouro do dealer');
  const bet = db.prepare("SELECT * FROM bj_bets WHERE user_id = ? ORDER BY created_at DESC LIMIT 1").get(u.id);
  assert.equal(bet.wagered, 200); assert.equal(bet.returned, 400); assert.equal(bet.status, 'settled');
  bj.leave(u.id);
});

test('compartilhada: dois vencedores e um perdedor na mesma rodada, vez de cada um e rodada com lugares vagos', () => {
  const a = newUser(); const b = newUser(); const c = newUser();
  const ra = bj.sit(a, 'bj-compartilhada');
  const rb = bj.sit(b, 'bj-compartilhada');
  const rc = bj.sit(c, 'bj-compartilhada');
  assert.equal(ra.instanceId, rb.instanceId); assert.equal(rb.instanceId, rc.instanceId);
  // lugares 0,1,2: 1ª carta de cada, dealer aberta, 2ª de cada, dealer fechada
  stack(ra.instanceId, '10H', '10C', '9D', '7S', '9H', '10D', '7C', '10S');
  bj.bet(a.id, 100); bj.bet(b.id, 50);
  assert.equal(bj.stateFor(a.id).phase, 'betting', 'espera todos apostarem (ou o tempo)');
  bj.bet(c.id, 200);
  assert.equal(bj.stateFor(a.id).phase, 'playing');
  assert.equal(bj.act(b.id, 'stand').error, 'not_your_turn');
  assert.equal(bj.act(a.id, 'stand').ok, true);
  assert.equal(bj.act(b.id, 'stand').ok, true);
  assert.equal(bj.act(c.id, 'stand').ok, true);
  assert.equal(bal(a), 10100); assert.equal(bal(b), 10050); assert.equal(bal(c), 9800);
  const st = bj.stateFor(a.id);
  assert.equal(st.myResult.net, 100);
  assert.equal(st.round.results.length, 3);
  assert.ok(st.round.results.every((x) => x.userId === undefined), 'o cliente não recebe ids de outros jogadores');
  // próxima rodada com só dois dos três: começa pelo tempo de apostas
  bj.leave(c.id);
  stack(ra.instanceId, '10H', '9D', '9H', '10D');
  bj.bet(a.id, 100);
  assert.equal(bj.stateFor(a.id).phase, 'betting');
  bj.bet(b.id, 100);
  assert.equal(bj.stateFor(a.id).phase, 'playing');
  bj.act(a.id, 'stand'); bj.act(b.id, 'stand');
  bj.leave(a.id); bj.leave(b.id);
});

test('compartilhada começa sozinha pelo tempo de apostas com menos lugares', async () => {
  const old = bj.TIMERS.betShared; bj.TIMERS.betShared = 30;
  try {
    const a = newUser(); const b = newUser();
    const r = bj.sit(a, 'bj-compartilhada'); bj.sit(b, 'bj-compartilhada');
    stack(r.instanceId, '10H', '7S', '9H', '10S');
    bj.bet(a.id, 100);
    await new Promise((res) => setTimeout(res, 80));
    const st = bj.stateFor(a.id);
    assert.equal(st.phase, 'playing');
    assert.equal(st.round.seats.length, 1, 'só quem apostou recebe cartas');
    bj.act(a.id, 'stand');
    bj.leave(a.id); bj.leave(b.id);
  } finally { bj.TIMERS.betShared = old; }
});

test('reconexão: quem cai volta para o mesmo lugar e a mesma mão', () => {
  const u = newUser();
  const r = bj.sit(u, 'bj-individual');
  stack(r.instanceId, '10H', '6C', '5D', '10S', '4C', '9H');
  bj.bet(u.id, 100);
  bj.setOnline(u.id, false);
  assert.equal(bj.currentTableOf(u.id), r.instanceId);
  // reconectou: sentar de novo devolve a mesma mesa; resync manda a mesma mão
  assert.equal(bj.sit(u, 'bj-individual').already, true);
  sent.length = 0;
  assert.equal(bj.resync(u.id).ok, true);
  const st = lastState(u);
  assert.equal(st.instanceId, r.instanceId);
  assert.deepEqual(st.round.seats[0].hands[0].cards.map((c) => c.rank), ['10', '5']);
  assert.equal(st.seats[0].online, true);
  bj.act(u.id, 'hit'); // 19
  bj.act(u.id, 'stand');
  assert.equal(bj.stateFor(u.id).myResult.hands[0].outcome, 'dealer-bust'); // dealer 6+10 = 16, compra 9 = 25
  bj.leave(u.id);
});

test('sair na fase de apostas devolve a aposta uma vez; sair com a mão em jogo para no que tem e liquida', () => {
  const a = newUser(); const b = newUser();
  const r = bj.sit(a, 'bj-compartilhada'); bj.sit(b, 'bj-compartilhada');
  bj.bet(a.id, 100);
  assert.equal(bal(a), 9900);
  assert.equal(bj.leave(a.id).refunded, true);
  assert.equal(bal(a), 10000);
  assert.equal(bj.leave(a.id).error, 'not_seated');
  assert.equal(ledger(a, 'blackjack_refund').c, 1);
  // b sozinho: entra c, ambos apostam; b sai no meio e a mão dele para no que tem
  const c = newUser(); bj.sit(c, 'bj-compartilhada');
  stack(r.instanceId, '10H', '10C', '7S', '9H', '8D', '10S');
  bj.bet(b.id, 100); bj.bet(c.id, 100);
  bj.leave(b.id);
  assert.equal(bj.stateFor(c.id).round.turn, bj.stateFor(c.id).mySeat, 'a vez passou para c');
  bj.act(c.id, 'stand');
  // dealer 17: b com 19 ganha mesmo tendo saído; c com 18 ganha
  assert.equal(bal(b), 10100); assert.equal(bal(c), 10100);
  bj.leave(c.id);
});

test('reinício no meio da rodada: apostas devolvidas uma vez; rodada já decidida é paga uma vez', () => {
  const u = newUser(); const v = newUser();
  const r = bj.sit(u, 'bj-individual');
  stack(r.instanceId, '8H', '6C', '8D', '5S', '3C', '2D');
  bj.bet(u.id, 100); bj.act(u.id, 'split');
  assert.equal(bal(u), 9800);
  // v teve a rodada decidida mas o processo caiu antes do pagamento
  const roundId = store.openRound('bj-individual', 'x');
  store.placeBet(roundId, v.id, 0, 100);
  store.finishRound(roundId, [{ seat: 0, userId: v.id, wagered: 100, returned: 200, hands: [{ outcome: 'win', bet: 100, returned: 200, playerTotal: 20, dealerTotal: 18 }] }], { settleNow: false });
  bj._resetMemory();
  const rec = store.recoverAtBoot();
  assert.ok(rec.cancelled >= 1 && rec.settled >= 1);
  assert.equal(bal(u), 10000, 'aposta e divisão devolvidas');
  assert.equal(bal(v), 10100, 'rodada decidida paga');
  const again = store.recoverAtBoot();
  assert.deepEqual(again, { settled: 0, cancelled: 0 });
  assert.equal(store.settleRound(roundId), false, 'liquidação duplicada não paga de novo');
  assert.equal(store.finishRound(roundId, []), false);
  assert.equal(store.cancelRound(roundId, 'x'), 0);
  assert.equal(bal(u), 10000); assert.equal(bal(v), 10100);
  assert.equal(ledger(v, 'blackjack_payout').c, 1);
  assert.equal(bj.currentTableOf(u.id), null);
});

test('liquidação duplicada pela mesa: a mesma rodada nunca paga duas vezes', () => {
  const u = newUser();
  const r = bj.sit(u, 'bj-individual');
  stack(r.instanceId, 'AH', '7C', 'KD', '6S');
  bj.bet(u.id, 100);
  const roundId = db.prepare("SELECT round_id FROM bj_bets WHERE user_id = ?").get(u.id).round_id;
  assert.equal(store.settleRound(roundId), false);
  assert.equal(store.refundBet(roundId, u.id), false, 'aposta paga não volta também');
  assert.equal(bal(u), 10150);
  bj.leave(u.id);
});

test('bots não jogam; mesa pausada não aceita', () => {
  assert.equal(bj.sit({ userId: 'bot-1', name: 'b' }, 'bj-individual').error, 'humans_only');
  db.prepare("UPDATE bj_tables SET active = 0 WHERE id = 'bj-compartilhada'").run();
  assert.equal(bj.sit(newUser(), 'bj-compartilhada').error, 'table_closed');
  db.prepare("UPDATE bj_tables SET active = 1 WHERE id = 'bj-compartilhada'").run();
});

test('compartilhada: tempo da vez esgotado para a mão e passa a vez', async () => {
  const old = bj.TIMERS.turnShared; bj.TIMERS.turnShared = 200;
  try {
    const a = newUser(); const b = newUser();
    const r = bj.sit(a, 'bj-compartilhada'); bj.sit(b, 'bj-compartilhada');
    stack(r.instanceId, '10H', '10C', '7S', '9H', '8D', '10S');
    bj.bet(a.id, 100); bj.bet(b.id, 100);
    const st = bj.stateFor(a.id);
    assert.equal(st.round.turn, st.mySeat);
    assert.ok(st.deadline > st.now, 'relógio da vez publicado');
    await new Promise((res) => setTimeout(res, 300));
    const after = bj.stateFor(b.id);
    assert.equal(after.round.turn, after.mySeat, 'a vez passou para b');
    bj.act(b.id, 'stand');
    assert.equal(bal(a), 10100, 'a parou no 19 e ganhou do 17');
    bj.leave(a.id); bj.leave(b.id);
  } finally { bj.TIMERS.turnShared = old; }
});
