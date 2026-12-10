// Taxa da casa: rake por pote (10%, teto, sem flop sem taxa, potes paralelos), livro-razão, apostas paralelas
// bloqueadas em mesa paga, prêmio automático de torneio (treino e compradas) e relatórios.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-house-')), 'poker.db');
const { db } = await import('../db.js');
const pw = await import('../purchased/purchasedWallet.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { acct } = await import('../purchased/ledgerDriver.js');
const { processWebhook, signBody } = await import('../purchased/payments.js');
const house = await import('../house.js');
const wallet = await import('../wallet.js');
const { Game } = await import('../game/Game.js');
const { Player } = await import('../game/Player.js');
const Rake = await import('../game/Rake.js');
const PotManager = await import('../game/PotManager.js');

const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'segredo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = (rank, suit) => ({ rank, suit });
let seq = 0;
const newUser = (chips = 5000) => {
  const id = `u${++seq}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', ?, ?)").run(id, `jog${seq}`, chips, Date.now());
  return { id, username: `jog${seq}` };
};
db.prepare("INSERT INTO rooms (id, name, created_at) VALUES ('r1','Sala',1)").run();

/** Mesa cash com taxa e jogadores com apostas já feitas (totalBet) e cartas definidas. */
function table({ rake = { percent: 10, capBB: 3 }, bigBlind = 20, board = 5, players }) {
  const g = new Game();
  g.mode = 'cash'; g.bigBlind = bigBlind; g.smallBlind = bigBlind / 2; g.rake = rake;
  g.communityCards = [c('2', '♣'), c('7', '♦'), c('9', '♠'), c('J', '♥'), c('4', '♣')].slice(0, board);
  for (const p of players) {
    const pl = new Player(p.id, p.id);
    pl.isSpectator = false; pl.chips = p.chips ?? 0; pl.totalBet = p.bet; pl.folded = !!p.folded; pl.holeCards = p.cards || [c('3', '♠'), c('8', '♥')];
    g.players.push(pl);
  }
  g.pot = players.reduce((s, p) => s + p.bet, 0);
  g.dealerIndex = players[0].id;
  return g;
}
const chips = (g, id) => g.players.find((p) => p.id === id).chips;

test('10% do pote com teto de 3 big blinds; sem flop, sem taxa', () => {
  const g = table({ players: [{ id: 'a', bet: 50 }, { id: 'b', bet: 50 }] });
  assert.equal(Rake.computeRake(g), 10);                 // 10% de 100
  g.pot = 1000; assert.equal(Rake.computeRake(g), 60);   // 10% = 100, teto 3 × 20 = 60
  g.rake = { percent: 10, capBB: 0 }; assert.equal(Rake.computeRake(g), 100); // sem teto
  g.communityCards = []; assert.equal(Rake.computeRake(g), 0); // sem flop
  g.communityCards = [c('2', '♣'), c('7', '♦'), c('9', '♠')]; assert.equal(Rake.computeRake(g), 100);
  g.mode = 'tournament'; assert.equal(Rake.computeRake(g), 0); // torneio não tem rake
  g.mode = 'cash'; g.rake = null; assert.equal(Rake.computeRake(g), 0); // mesa sem taxa
  assert.equal(Rake.computeRake({ ...g, rake: { percent: 10, capBB: 3 }, pot: 7 }), 0); // pote pequeno arredonda para baixo
});

test('vitória por desistência: vencedor leva pote menos a taxa; antes do flop não paga', () => {
  const g = table({ players: [{ id: 'a', bet: 100, chips: 0 }, { id: 'b', bet: 100, folded: true }] });
  g.endHand = () => {};
  g.checkForSoloSurvivor();
  assert.equal(chips(g, 'a'), 180);
  assert.equal(g.lastRake, 20);
  assert.equal(g.winner.winnings, 180);
  assert.deepEqual(g.lastRakeBy.sort((x, y) => x.id.localeCompare(y.id)), [{ id: 'a', amount: 10 }, { id: 'b', amount: 10 }]);
  const g2 = table({ board: 0, players: [{ id: 'a', bet: 100, chips: 0 }, { id: 'b', bet: 100, folded: true }] });
  g2.endHand = () => {};
  g2.checkForSoloSurvivor();
  assert.equal(chips(g2, 'a'), 200);
  assert.equal(g2.lastRake, 0);
});

test('showdown com potes paralelos: a taxa sai na proporção e a soma fecha com o pote', () => {
  // a all-in com 100 (melhor mão), b e c com 300 cada; b tem a segunda melhor mão
  const g = table({ rake: { percent: 10, capBB: 0 }, players: [
    { id: 'a', bet: 100, cards: [c('J', '♠'), c('J', '♣')] },   // trinca de valetes
    { id: 'b', bet: 300, cards: [c('9', '♥'), c('9', '♦')] },   // trinca de noves
    { id: 'c', bet: 300, cards: [c('K', '♠'), c('Q', '♣')] },
  ] });
  g.runShowdown();
  assert.equal(g.lastRake, 70);                       // 10% de 700
  assert.equal(chips(g, 'a') + chips(g, 'b') + chips(g, 'c') + g.lastRake, 700);
  assert.equal(chips(g, 'a'), 270);                   // pote principal 300 − 30
  assert.equal(chips(g, 'b'), 360);                   // pote paralelo 400 − 40
  assert.equal(g.winner.rake, 70);
  assert.equal(g.lastRakeBy.reduce((s, x) => s + x.amount, 0), 70);
});

test('takeFromPots e attributeRake sempre somam exatamente a taxa', () => {
  for (let i = 0; i < 300; i++) {
    const pots = Array.from({ length: 1 + (i % 4) }, () => ({ amount: 1 + Math.floor(Math.random() * 500) }));
    const total = pots.reduce((s, p) => s + p.amount, 0);
    const rake = Math.floor(total * Math.random() * 0.2);
    assert.equal(Rake.takeFromPots(pots, rake), rake);
    assert.equal(pots.reduce((s, p) => s + p.amount, 0), total - rake);
    assert.ok(pots.every((p) => p.amount >= 0));
    const players = Array.from({ length: 2 + (i % 5) }, (_, k) => ({ id: `p${k}`, totalBet: Math.floor(Math.random() * 300) }));
    const by = Rake.attributeRake(players, players.some((p) => p.totalBet) ? rake : 0);
    assert.equal(by.reduce((s, x) => s + x.amount, 0), players.some((p) => p.totalBet) ? rake : 0);
  }
});

test('mesa de fichas compradas: sem apostas paralelas', () => {
  const g = table({ players: [{ id: 'a', bet: 10, chips: 500, folded: true }, { id: 'b', bet: 10, chips: 500 }] });
  g.wallet = 'purchased';
  const r = g.placeSideBet('a', 'b', 50);
  assert.equal(r.success, false);
  assert.equal(chips(g, 'a'), 500);
  g.wallet = 'training';
  assert.equal(g.placeSideBet('a', 'b', 50).success, true);
});

test('taxa de mesa paga vai da conta da mesa para house:rake, uma vez só; treino só registra', async () => {
  const d = new LocalLedgerDriver(); pw.init({ env: ENV, driverOverride: d });
  const u1 = newUser(); const u2 = newUser();
  for (const u of [u1, u2]) {
    const { payment } = pw.createPurchase(u.id, 'pkg-exemplo');
    const raw = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: `e-${u.id}`, providerRef: payment.providerRef, amountCents: payment.amountCents }));
    await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
    assert.equal(await pw.buyIn({ userId: u.id, lobbyId: 'mesa1', amount: 1000 }), 'ok');
  }
  const args = { lobbyId: 'mesa1', lobbyName: 'Mesa paga', walletKind: 'purchased', handId: 'h1', amount: 60, by: [{ id: u1.id, amount: 30 }, { id: u2.id, amount: 30 }, { id: 'bot-x', amount: 0 }] };
  house.recordHandRake(args);
  house.recordHandRake(args); // repetido: nada muda
  await sleep(30);
  assert.equal(await d.balance(acct.houseRake, 'SMCHIP'), 60);
  assert.equal(await d.balance(acct.pool('mesa1'), 'SMCHIP'), 1940);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM house_revenue WHERE ref = 'rake:mesa1:h1'").get().n, 1);
  assert.equal(db.prepare("SELECT status FROM house_revenue WHERE ref = 'rake:mesa1:h1'").get().status, 'posted');
  // pilhas finais somam o que sobrou na mesa: saídas fecham sem erro
  pw.closeStake(u1.id, 1300); pw.closeStake(u2.id, 640);
  await sleep(30);
  assert.equal(await d.balance(acct.pool('mesa1'), 'SMCHIP'), 0);
  // mesa de treino: grava receita e quem pagou, sem livro-razão
  house.recordHandRake({ lobbyId: 'treino1', walletKind: 'training', handId: 'h9', amount: 12, by: [{ id: u1.id, amount: 12 }] });
  const r = db.prepare("SELECT * FROM house_revenue WHERE ref = 'rake:treino1:h9'").get();
  assert.equal(r.wallet, 'training'); assert.equal(r.status, 'recorded');
  const me = house.playerRake(u1.id);
  assert.equal(me.totals.purchased, 30); assert.equal(me.totals.training, 12);
  const rep = await house.report({ days: 7 });
  assert.equal(rep.totals.purchased.rake, 60); assert.equal(rep.totals.training.rake, 12);
  assert.equal(rep.ledger.rake, 60);
});

test('tabela de premiação soma 100% e o prêmio fecha com a arrecadação', () => {
  for (let n = 1; n <= 60; n++) {
    const sh = house.payoutShares(n);
    assert.equal(sh.reduce((a, b) => a + b, 0), 100, `n=${n}`);
    assert.ok(sh.length <= n);
    const b = house.prizeBreakdown(n * 137, n, 10);
    assert.equal(b.fee + b.places.reduce((s, p) => s + p.amount, 0), n * 137);
  }
  const b = house.prizeBreakdown(2000, 20, 10);
  assert.equal(b.fee, 200);
  assert.deepEqual(b.places.map((p) => p.amount), [720, 450, 270, 216, 144]);
});

function finishedTournament({ walletKind, fee, players }) {
  const id = `t${++seq}`;
  db.prepare(`INSERT INTO tournaments (id, room_id, name, start_at, min_players, max_players, starting_chips, small_blind, level_minutes, status, created_at, entry_wallet, entry_fee, finished_at)
              VALUES (?, 'r1', ?, ?, 2, 10, 1500, 10, 5, 'finished', ?, ?, ?, ?)`).run(id, `Torneio ${seq}`, Date.now() - 3600_000, Date.now(), walletKind, fee, Date.now());
  players.forEach((u, i) => db.prepare(`INSERT INTO tournament_entries (tournament_id, user_id, username, registered_at, fee_wallet, fee_amount, fee_status, round, place)
                                         VALUES (?, ?, ?, ?, ?, ?, 'charged', 1, ?)`).run(id, u.id, u.username, Date.now(), walletKind, fee, i + 1));
  return id;
}

test('torneio de treino: 10% para a casa, prêmio pago no saldo, uma vez só', () => {
  const ps = Array.from({ length: 7 }, () => newUser(0));
  const t = finishedTournament({ walletKind: 'training', fee: 1000, players: ps });
  const r = house.settleTournament(t);
  assert.equal(r.fee, 700); assert.equal(r.pool, 6300);
  assert.deepEqual(ps.map((u) => wallet.getBalance(u.id)), [3150, 1890, 1260, 0, 0, 0, 0]);
  assert.equal(house.settleTournament(t).skipped, true); // repetir não paga de novo
  house.settlePending();
  assert.equal(wallet.getBalance(ps[0].id), 3150);
  const row = db.prepare('SELECT prize_status, prize_pool, house_fee FROM tournaments WHERE id = ?').get(t);
  assert.deepEqual({ ...row }, { prize_status: 'settled', prize_pool: 6300, house_fee: 700 });
  assert.equal(db.prepare("SELECT amount FROM house_revenue WHERE ref = ?").get(`thouse:${t}`).amount, 700);
  assert.equal(db.prepare("SELECT SUM(amount) AS s FROM rake_paid WHERE revenue_ref = ?").get(`thouse:${t}`).s, 700);
});

test('torneio de fichas compradas: prêmios e taxa saem da conta do torneio no livro-razão', async () => {
  const d = new LocalLedgerDriver(); pw.init({ env: ENV, driverOverride: d });
  const ps = [newUser(), newUser(), newUser(), newUser()];
  const t = finishedTournament({ walletKind: 'purchased', fee: 500, players: ps });
  // simula as inscrições já cobradas no livro-razão
  await d.post({ reference: `seed:${t}`, postings: [{ source: 'world', destination: acct.tournamentEntries(t), asset: 'SMCHIP', amount: 2000 }], metadata: {} });
  const r = house.settleTournament(t);
  assert.equal(r.fee, 200); assert.equal(r.pool, 1800);
  await sleep(40);
  assert.equal(await d.balance(acct.tournamentEntries(t), 'SMCHIP'), 0);
  assert.equal(await d.balance(acct.houseFees, 'SMCHIP'), 200);
  assert.equal(await d.balance(acct.available(ps[0].id), 'SMCHIP'), 1170); // 65% de 1800
  assert.equal(await d.balance(acct.available(ps[1].id), 'SMCHIP'), 630);
  assert.equal(pw.listStatement(ps[0].id).find((x) => x.kind === 'tournament_prize').status, 'completed');
});

test('torneio gratuito e torneio sem colocação gravada não pagam nada nem quebram', () => {
  const ps = [newUser(0), newUser(0)];
  const free = finishedTournament({ walletKind: 'free', fee: 0, players: ps });
  assert.equal(house.settleTournament(free).settled, true);
  const t = finishedTournament({ walletKind: 'training', fee: 100, players: ps });
  db.prepare('UPDATE tournament_entries SET place = NULL WHERE tournament_id = ?').run(t);
  assert.equal(house.settleTournament(t).error, 'no_winner');
  assert.equal(db.prepare('SELECT prize_status FROM tournaments WHERE id = ?').get(t).prize_status, 'none');
  assert.equal(wallet.getBalance(ps[0].id), 0);
});

test('PotManager sem taxa continua igual (mesa de treino e torneio)', () => {
  const g = table({ rake: null, players: [{ id: 'a', bet: 100, cards: [c('J', '♠'), c('J', '♣')] }, { id: 'b', bet: 100, cards: [c('3', '♥'), c('5', '♦')] }] });
  PotManager.runShowdown(g);
  assert.equal(chips(g, 'a'), 200); assert.equal(g.lastRake, 0);
});
