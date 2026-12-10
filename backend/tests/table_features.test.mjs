// Recursos de mesa: ausente, banco de tempo, estatísticas e nível, rakeback e suporte.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-mesa-')), 'poker.db');
const { db } = await import('../db.js');
const { Game } = await import('../game/Game.js');
const { Player } = await import('../game/Player.js');
const { startHand } = await import('../game/HandLifecycle.js');
const timerUtils = await import('../utils/timerUtils.js');
const stats = await import('../playerStats.js');
const rakeback = await import('../rakeback.js');
const support = await import('../support.js');
const pw = await import('../purchased/purchasedWallet.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { acct } = await import('../purchased/ledgerDriver.js');

const user = (id) => { db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', 1000, ?)").run(id, `n${id}`, Date.now()); return { id, username: `n${id}` }; };
function cashGame(n = 3) {
  const g = new Game();
  g.mode = 'cash'; g.smallBlind = 10; g.bigBlind = 20; g.startingChips = 1000;
  for (let i = 1; i <= n; i++) { const p = new Player(`p${i}`, `P${i}`); p.isSpectator = false; p.chips = 1000; g.players.push(p); }
  return g;
}

test('ausente: vale na próxima mão, fica fora das cartas e volta quando pede', () => {
  const g = cashGame(3);
  startHand(g);
  assert.equal(g.players.every((p) => p.holeCards.length === 2), true);
  g.players[2].wantSitOut = true;
  assert.equal(g.getActivePlayers().length, 3); // a mão atual não muda
  g.handInProgress = false;
  startHand(g);
  const out = g.players[2];
  assert.equal(out.sittingOut, true);
  assert.equal(out.holeCards.length, 0);
  assert.equal(out.folded, true);
  assert.equal(g.getActivePlayers().length, 2);
  assert.equal(g.getState().players[2].sittingOut, true);
  out.wantSitOut = false;
  g.handInProgress = false;
  startHand(g);
  assert.equal(out.sittingOut, false);
  assert.equal(out.holeCards.length, 2);
});

test('ausente não existe em torneio', () => {
  const g = cashGame(2); g.mode = 'tournament';
  g.players[0].wantSitOut = true;
  startHand(g);
  assert.equal(g.players[0].sittingOut, false);
  assert.equal(g.players[0].holeCards.length, 2);
});

test('VPIP e PFR contam só ações voluntárias antes do flop', () => {
  const g = cashGame(3);
  startHand(g);
  const first = g.players.find((p) => p.id === g.currentPlayerIndex);
  g.playerAction(first.id, 'raise', 60);
  assert.equal(first.vpipHand, true); assert.equal(first.pfrHand, true);
  const second = g.players.find((p) => p.id === g.currentPlayerIndex);
  g.playerAction(second.id, 'call');
  assert.equal(second.vpipHand, true); assert.equal(second.pfrHand, false);
});

test('estatísticas e nível por mão jogada', () => {
  for (const id of ['p1', 'p2']) user(id);
  const g = cashGame(2);
  g.handId = 'h1';
  for (const p of g.players) { p.inHandId = 'h1'; p.handStartChips = 1000; }
  g.players[0].chips = 1100; g.players[0].vpipHand = true; g.players[0].pfrHand = true;
  g.players[1].chips = 900; g.players[1].folded = true;
  for (let i = 0; i < 10; i++) stats.recordHand(g, i < 4 ? 'purchased' : 'training');
  const s1 = stats.statsOf('p1');
  assert.equal(s1.hands, 10); assert.equal(s1.vpip, 100); assert.equal(s1.pfr, 100); assert.equal(s1.winRate, 100);
  assert.equal(s1.netPurchased, 400); assert.equal(s1.netTraining, 600); assert.equal(s1.biggestWin, 100);
  assert.equal(s1.level, 2);
  assert.equal(stats.statsOf('p2').vpip, 0);
  assert.equal(g.players[0].level, 2);
});

test('banco de tempo: estende uma vez e desconta o tempo usado', async () => {
  const p = new Player('tb', 'TB'); p.timeBank = 30;
  timerUtils.startTurnTimerBroadcast('mesa-tb', 'tb');
  assert.equal(timerUtils.extendWithTimeBank('mesa-tb', p), true);
  assert.equal(timerUtils.extendWithTimeBank('mesa-tb', p), false); // já está usando
  assert.equal(timerUtils.turnInfo('mesa-tb').bank, true);
  await new Promise((r) => setTimeout(r, 120));
  timerUtils.spendTimeBank('mesa-tb', p);
  assert.ok(p.timeBank < 30 && p.timeBank > 29);
  timerUtils.removeTurnTimer('mesa-tb');
  const empty = new Player('x', 'X'); empty.timeBank = 0;
  timerUtils.startTurnTimerBroadcast('mesa-x', 'x');
  assert.equal(timerUtils.extendWithTimeBank('mesa-x', empty), false);
  timerUtils.removeTurnTimer('mesa-x');
});

test('rakeback: desligado por padrão; resgata a parte da taxa uma vez por período', async () => {
  const u = user('rb1');
  const add = (ref, w, amount) => db.prepare('INSERT INTO rake_paid (revenue_ref, user_id, wallet, amount, created_at) VALUES (?, ?, ?, ?, ?)').run(ref, u.id, w, amount, Date.now() - 1000);
  add('r1', 'training', 300); add('r2', 'training', 200);
  assert.equal((await rakeback.claim(u.id, 'training')).error, 'rakeback_off');
  assert.equal(rakeback.setPercent(80).error, 'invalid_percent');
  rakeback.setPercent(20, 'Dono');
  assert.equal(rakeback.status(u.id).wallets.training.available, 100);
  const before = db.prepare('SELECT chips FROM users WHERE id = ?').get(u.id).chips;
  assert.equal((await rakeback.claim(u.id, 'training')).amount, 100);
  assert.equal(db.prepare('SELECT chips FROM users WHERE id = ?').get(u.id).chips, before + 100);
  assert.equal((await rakeback.claim(u.id, 'training')).error, 'below_minimum');
  // fichas compradas saem da conta da casa
  const d = new LocalLedgerDriver(); pw.init({ env: { PURCHASED_WALLET: 'local' }, driverOverride: d });
  await d.post({ reference: 'seed-rake', postings: [{ source: 'world', destination: acct.houseRake, asset: 'SMCHIP', amount: 1000 }], metadata: {} });
  add('r3', 'purchased', 500);
  const r = await rakeback.claim(u.id, 'purchased');
  assert.equal(r.amount, 100);
  assert.equal(await d.balance(acct.available(u.id), 'SMCHIP'), 100);
  assert.equal(await d.balance(acct.houseRake, 'SMCHIP'), 900);
  rakeback.setPercent(0, 'Dono');
});

test('suporte: abre, a casa responde, o jogador vê como não lido', () => {
  const u = user('sp1');
  assert.equal(support.open(u, { topic: 'xx', text: 'oi oi oi' }).error, 'invalid_topic');
  assert.equal(support.open(u, { topic: 'table', text: 'oi' }).error, 'too_short');
  const t = support.open(u, { topic: 'table', text: 'A mesa travou na minha vez.', lobbyId: 'm1' }).ticket;
  assert.equal(support.adminList().open >= 1, true);
  assert.equal(support.reply(t.id, { author: 'outro', text: 'x', userId: 'zz' }).error, 'not_found');
  support.reply(t.id, { author: 'Dono', fromHouse: true, text: 'Já conferimos, as fichas voltaram.' });
  support.setStatus(t.id, 'closed');
  const mine = support.mine(u.id);
  assert.equal(mine.unread, 1);
  assert.equal(mine.tickets[0].messages.length, 2);
  assert.equal(mine.tickets[0].status, 'closed');
  support.reply(t.id, { author: u.username, text: 'Obrigado!', userId: u.id });
  assert.equal(support.mine(u.id).tickets[0].status, 'open'); // escrever de novo reabre
});
