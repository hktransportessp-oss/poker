// Truco e Pife com fichas compradas e de treino: entrada, devolução, prêmio e taxa uma única vez,
// carteira definida pela mesa, saldo insuficiente, cancelamento, reinício durante a liquidação e privacidade das cartas.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-cards-')), 'poker.db');
const { db } = await import('../db.js');
const pw = await import('../purchased/purchasedWallet.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { acct, LedgerError } = await import('../purchased/ledgerDriver.js');
const { processWebhook, signBody } = await import('../purchased/payments.js');
const wallet = await import('../wallet.js');
const escrow = await import('../cardgames/escrow.js');
const cards = await import('../cardgames/manager.js');
const Truco = await import('../cardgames/truco/engine.js');

const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'segredo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const driver = new LocalLedgerDriver();
pw.init({ env: ENV, driverOverride: driver });
cards.init({});
db.prepare("UPDATE card_tables SET active = 1").run(); // ativa as mesas pagas para o teste
const bal = (u) => driver.balance(acct.available(u.id), 'SMCHIP');
const pot = (id) => driver.balance(acct.cardPot(id), 'SMCHIP');

let seq = 0;
function newUser(training = 5000) {
  const id = `u${++seq}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', ?, ?)").run(id, `jog${seq}`, training, Date.now());
  return { id, userId: id, name: `jog${seq}`, ip: `10.0.0.${seq}`, deviceId: `dev${seq}` };
}
async function buy(u, eventId = `e-${u.id}`) {
  const { payment } = pw.createPurchase(u.id, 'pkg-exemplo'); // 10.000 fichas por R$ 10 (sandbox)
  const raw = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId, providerRef: payment.providerRef, amountCents: payment.amountCents }));
  const r1 = await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
  const r2 = await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET)); // confirmação repetida do provedor
  return [r1.status, r2.status];
}
const entryOf = (matchId, u) => db.prepare('SELECT * FROM card_match_entries WHERE match_id = ? AND user_id = ?').get(matchId, u.id);

test('compra no sandbox com confirmação repetida credita uma vez; mesmo saldo entra nas três modalidades', async () => {
  const a = newUser();
  assert.deepEqual(await buy(a), [200, 200]);
  await sleep(20);
  assert.equal(await bal(a), 10000);
  for (const table of ['ct-paulista-paga', 'ct-mineiro-paga', 'ct-pife-paga']) {
    const r = await cards.join(a, table);
    assert.equal(r.ok, true, table);
    assert.equal(await bal(a), 5000, `entrada de 5.000 reservada em ${table}`);
    assert.equal(await pot(r.matchId), 5000);
    const l = cards.leave(a.id);
    assert.equal(l.refunded, true);
    await sleep(20);
    assert.equal(await bal(a), 10000, `entrada devolvida ao sair de ${table}`);
    assert.equal(await pot(r.matchId), 0);
    cards.leave(a.id); // repetir não devolve de novo
    escrow.cancelMatch(r.matchId, 'teste');
    await sleep(20);
    assert.equal(await bal(a), 10000);
  }
  const kinds = db.prepare("SELECT kind, COUNT(*) AS n FROM purchased_statement WHERE user_id = ? GROUP BY kind").all(a.id);
  assert.deepEqual(Object.fromEntries(kinds.map((k) => [k.kind, k.n])), { purchase: 1, cardgame_entry: 3, cardgame_refund: 3 });
});

test('saldo insuficiente e carteira errada são recusados pelo servidor', async () => {
  const b = newUser(0);
  const r = await cards.join(b, 'ct-pife-paga');
  assert.equal(r.error, 'insufficient_funds'); assert.equal(r.need, 5000); assert.equal(r.wallet, 'purchased');
  const r2 = await cards.join(b, 'ct-pife-gratis');
  assert.equal(r2.error, 'insufficient_funds'); assert.equal(r2.wallet, 'training');
  assert.equal((await cards.join(b, 'ct-pife-paga', 'training')).error, 'wrong_wallet');
  assert.equal((await cards.join(b, 'ct-pife-gratis', 'purchased')).error, 'wrong_wallet');
  assert.equal((await cards.join({ ...b, userId: 'bot-1' }, 'ct-pife-paga')).error, 'humans_only');
  db.prepare("UPDATE card_tables SET active = 0 WHERE id = 'ct-mineiro-paga'").run();
  assert.equal((await cards.join(b, 'ct-mineiro-paga')).error, 'table_closed');
  db.prepare("UPDATE card_tables SET active = 1 WHERE id = 'ct-mineiro-paga'").run();
});

test('Pife pago: W.O. paga 100% do prêmio líquido (95%) ao vencedor e 5% à casa, uma vez', async () => {
  const a = newUser(); const b = newUser();
  await buy(a); await buy(b); await sleep(20);
  const r = await cards.join(a, 'ct-pife-paga');
  const r2 = await cards.join(b, 'ct-pife-paga');
  assert.equal(r.matchId, r2.matchId);
  const m = cards._matches.get(r.matchId);
  assert.equal(m.status, 'running');
  // privacidade: a mão de um não aparece no estado do outro
  const va = cards.viewFor(m, a.id); const vb = cards.viewFor(m, b.id);
  for (const c of va.table.myHand) assert.equal(JSON.stringify(vb).includes(c.id), false);
  assert.equal((await cards.join(a, 'ct-pife-paga')).error, 'already_playing');
  const feeBefore = await driver.balance(acct.houseFees, 'SMCHIP');
  cards.leave(b.id); // desistência
  await sleep(30);
  assert.equal(await bal(a), 5000 + 9500);
  assert.equal(await bal(b), 5000);
  assert.equal(await driver.balance(acct.houseFees, 'SMCHIP') - feeBefore, 500);
  assert.equal(await pot(r.matchId), 0);
  assert.equal(escrow.settle(r.matchId), false, 'liquidar de novo não paga');
  escrow.recoverAtBoot();
  await sleep(30);
  assert.equal(await bal(a), 14500);
  assert.equal(db.prepare("SELECT status FROM house_revenue WHERE ref = ?").get(`cg:${r.matchId}:fee`).status, 'posted');
});

test('Truco pago com 4 sessões: dupla vencedora divide 50/50; reinício durante a liquidação paga uma vez', async () => {
  const ps = [newUser(), newUser(), newUser(), newUser()];
  for (const p of ps) await buy(p);
  await sleep(20);
  let matchId;
  for (const p of ps) matchId = (await cards.join(p, 'ct-paulista-paga')).matchId;
  const m = cards._matches.get(matchId);
  assert.equal(m.status, 'running');
  assert.deepEqual(m.players.map((p) => p.seat), [0, 1, 2, 3]);
  // privacidade: nenhum id de carta alheia aparece no estado de cada jogador
  for (const p of ps) {
    const v = JSON.stringify(cards.viewFor(m, p.id));
    for (const s of [0, 1, 2, 3]) if (s !== m.players.find((x) => x.userId === p.id).seat) for (const c of m.engine.hand.hands[s]) assert.equal(v.includes(c.id), false);
  }
  // a dupla 0 (lugares 0 e 2) vence; simula queda do servidor logo depois de gravar o resultado
  m.engine.winnerTeam = 0; m.engine.phase = 'matchOver';
  escrow.finish(matchId, [ps[0].id, ps[2].id], { game: 'truco_paulista' }, { settleNow: false });
  cards._resetMemory();
  assert.equal(db.prepare('SELECT status FROM card_matches WHERE id = ?').get(matchId).status, 'settling');
  const rec = escrow.recoverAtBoot();
  assert.equal(rec.settled, 1);
  escrow.recoverAtBoot(); escrow.settle(matchId);
  await sleep(40);
  // pote 20.000; taxa 1.000; líquido 19.000 → 9.500 para cada vencedor
  assert.equal(await bal(ps[0]), 5000 + 9500);
  assert.equal(await bal(ps[2]), 5000 + 9500);
  assert.equal(await bal(ps[1]), 5000);
  assert.equal(await bal(ps[3]), 5000);
  assert.equal(await pot(matchId), 0);
  assert.equal(entryOf(matchId, ps[0]).status, 'won'); assert.equal(entryOf(matchId, ps[1]).status, 'lost');
});

test('ficha ímpar do prêmio do Truco vai para quem entrou primeiro', () => {
  const s = escrow.prizeSplit({ entry: 1005, seats: 4, feePct: 5, winners: [{ userId: 'b', joinedAt: 20, seat: 2 }, { userId: 'a', joinedAt: 10, seat: 0 }] });
  assert.equal(s.pot, 4020); assert.equal(s.fee, 201); assert.equal(s.net, 3819);
  assert.equal(s.prizes.get('a'), 1910); assert.equal(s.prizes.get('b'), 1909);
});

test('reinício com partida em jogo cancela e devolve todas as entradas uma vez', async () => {
  const ps = [newUser(), newUser(), newUser(), newUser()];
  for (const p of ps) await buy(p);
  await sleep(20);
  let matchId;
  for (const p of ps) matchId = (await cards.join(p, 'ct-mineiro-paga')).matchId;
  assert.equal(cards._matches.get(matchId).status, 'running');
  cards._resetMemory();
  escrow.recoverAtBoot(); escrow.recoverAtBoot();
  await sleep(40);
  for (const p of ps) assert.equal(await bal(p), 10000);
  assert.equal(await pot(matchId), 0);
  assert.equal(db.prepare('SELECT status, cancel_reason FROM card_matches WHERE id = ?').get(matchId).cancel_reason, 'server_restart');
});

test('livro-razão fora do ar na entrada: lugar não vale e a cobrança confirmada depois volta sozinha', async () => {
  const a = newUser();
  await buy(a); await sleep(20);
  const realPost = driver.post.bind(driver);
  let down = true;
  driver.post = async (t) => { if (down && t.reference.startsWith('cg:')) { await realPost(t); throw new LedgerError('unavailable', 'timeout'); } return realPost(t); };
  const r = await cards.join(a, 'ct-pife-paga');
  assert.equal(r.error, 'ledger_unavailable');
  assert.equal(await bal(a), 5000, 'a cobrança chegou ao livro-razão, mas a resposta se perdeu');
  down = false;
  await pw.reconcile(); await sleep(30); await pw.reconcile(); await sleep(30);
  assert.equal(await bal(a), 10000, 'devolvida uma vez');
  driver.post = realPost;
  // sai da partida vazia que ficou
  for (const m of cards._matches.values()) if (m.status === 'waiting' && !m.players.length) escrow.cancelMatch(m.id, 'teste');
});

test('mesas grátis usam só o saldo de treino; prêmio sem taxa; partida inteira até 12 com jogadas do servidor', async () => {
  const ps = [newUser(3000), newUser(3000), newUser(3000), newUser(3000)];
  let matchId;
  for (const p of ps) matchId = (await cards.join(p, 'ct-paulista-gratis')).matchId;
  for (const p of ps) assert.equal(wallet.getBalance(p.id), 2000);
  const m = cards._matches.get(matchId);
  // jogadas válidas pela API do servidor até o fim; tentativas fora da vez são recusadas
  let guard = 0;
  while (m.status === 'running' && guard++ < 3000) {
    const g = m.engine;
    if (g.phase === 'handOver') { Truco.startHand(g); continue; }
    if (g.phase === 'decide') { const s = [g.hand.specialTeam, g.hand.specialTeam + 2].find((x) => !g.hand.votes[x]); cards.act(m.players[s].userId, 'decide', { choice: 'play' }); continue; }
    const turn = g.hand.turn;
    const other = m.players[(turn + 1) % 4].userId;
    if (g.phase === 'play') {
      assert.equal(cards.act(other, 'truco').error, 'not_your_turn');
      assert.equal(cards.act(m.players[turn].userId, 'play', { cardId: g.hand.hands[turn][0].id }).ok, true);
    }
  }
  assert.equal(m.status, 'settled');
  const winners = m.players.filter((p) => p.seat % 2 === m.engine.winnerTeam).map((p) => p.userId);
  for (const p of ps) assert.equal(wallet.getBalance(p.id), winners.includes(p.id) ? 2000 + 2000 : 2000);
  const purchasedStmt = db.prepare("SELECT COUNT(*) AS n FROM purchased_statement WHERE lobby_id = ?").get(matchId).n;
  assert.equal(purchasedStmt, 0, 'nada passou pela carteira de fichas compradas');
});

test('reconexão: jogador cai e volta à mesma partida com o estado dele', async () => {
  const sent = [];
  cards.init({ send: (userId, msg) => sent.push({ userId, msg }) });
  const a = newUser(); const b = newUser();
  const r = await cards.join(a, 'ct-pife-gratis'); await cards.join(b, 'ct-pife-gratis');
  cards.setOnline(a.id, false);
  const m = cards._matches.get(r.matchId);
  assert.equal(m.players.find((p) => p.userId === a.id).online, false);
  assert.equal(cards.currentMatchOf(a.id), r.matchId);
  sent.length = 0;
  assert.equal(cards.resync(a.id, null).matchId, r.matchId);
  const st = sent.find((s) => s.userId === a.id).msg.state;
  assert.equal(st.table.myHand.length, 9);
  assert.equal(m.players.find((p) => p.userId === a.id).online, true);
  cards.leave(a.id);
});
