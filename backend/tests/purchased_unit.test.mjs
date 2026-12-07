// Carteira de fichas compradas: regras de negócio sem servidor HTTP, com o livro-razão simulado (SQLite) e falhas injetadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-pw-')), 'poker.db');
const { db } = await import('../db.js');
const pw = await import('../purchased/purchasedWallet.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { LedgerError } = await import('../purchased/ledgerDriver.js');
const { processWebhook, signBody, sandboxConfirm } = await import('../purchased/payments.js');
const wallet = await import('../wallet.js');
// pacote de 55.000 fichas por R$ 50,00 (o pacote de 10.000 por R$ 10,00 já vem de exemplo no banco)
db.prepare("INSERT INTO chip_packages (id, name, chips, price_cents, sort_order, active, created_at, updated_at) VALUES ('p50','Pacote 50',55000,5000,2,1,1,1)").run();

/** Livro local com falhas sob demanda: 'unavailable' (nada aplicado) ou 'applyThenFail' (aplicou, mas a resposta se perde). */
class Flaky extends LocalLedgerDriver {
  constructor() { super(); this.faults = []; this.calls = 0; }
  async post(tx) {
    this.calls++;
    const f = this.faults.shift();
    if (f === 'unavailable') throw new LedgerError('unavailable', 'formance_unreachable: timeout');
    const r = await super.post(tx);
    if (f === 'applyThenFail') throw new LedgerError('unavailable', 'formance_unreachable: socket hang up');
    return r;
  }
}

let seq = 0;
function newUser(name = 'u') {
  const id = `${name}-${++seq}-${Math.random().toString(16).slice(2, 8)}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', 5000, ?)").run(id, `${name}${seq}`, Date.now());
  return id;
}
const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'segredo-de-teste' };
function fresh() {
  // cada teste começa sem reservas nem operações pendentes dos anteriores (o banco é compartilhado no arquivo)
  db.exec("DELETE FROM purchased_stakes; DELETE FROM purchased_ops WHERE status != 'posted';");
  const d = new Flaky(); pw.init({ env: ENV, driverOverride: d }); return d;
}

/** Compra e confirma um pacote; devolve o evento para repetir. */
async function buyPackage(uid, pkg = 'pkg-exemplo') {
  const { payment } = pw.createPurchase(uid, pkg);
  const ev = { type: 'payment.paid', eventId: `evt-${Math.random()}`, providerRef: payment.providerRef, amountCents: payment.amountCents };
  const raw = Buffer.from(JSON.stringify(ev));
  const r = await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
  return { payment, ev, raw, r };
}

test('compra pendente aparece como "pending" e não dá saldo', async () => {
  fresh(); const u = newUser();
  const { payment } = pw.createPurchase(u, 'pkg-exemplo');
  assert.equal(payment.status, 'pending');
  assert.equal(await pw.getAvailable(u), 0);
  const [row] = pw.listStatement(u);
  assert.equal(row.kind, 'purchase'); assert.equal(row.status, 'pending'); assert.equal(row.chips, 10000); assert.equal(row.cents, 1000);
});

test('compra confirmada duas vezes (mesma notificação, e outra com id novo) credita uma única vez', async () => {
  const d = fresh(); const u = newUser();
  const { payment, raw, r } = await buyPackage(u);
  assert.equal(r.status, 200); assert.equal(r.body.credited, true);
  assert.equal(await pw.getAvailable(u), 10000);
  // repetição exata
  const again = await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
  assert.equal(again.status, 200); assert.equal(again.body.duplicate, true);
  // o provedor reenvia com outro eventId
  const raw2 = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: 'outro-id', providerRef: payment.providerRef, amountCents: payment.amountCents }));
  const again2 = await processWebhook(raw2, signBody(raw2, ENV.PAYMENTS_WEBHOOK_SECRET));
  assert.equal(again2.body.duplicate, true);
  assert.equal(await pw.getAvailable(u), 10000, 'saldo não cresce com notificação repetida');
  const credits = db.prepare("SELECT COUNT(*) n FROM purchased_ops WHERE kind='purchase' AND user_id=?").get(u).n;
  assert.equal(credits, 1);
  const st = pw.listStatement(u).filter((e) => e.kind === 'purchase');
  assert.equal(st.length, 1); assert.equal(st[0].status, 'completed');
  assert.equal(db.prepare('SELECT status FROM payments WHERE id=?').get(payment.id).status, 'credited');
  // o valor cobrado (centavos) ficou registrado no livro, ligado à mesma referência
  assert.equal(await d.balance('treasury:brl:received', 'BRL/2') >= 1000, true);
  const tx = db.prepare('SELECT * FROM local_ledger_txs WHERE reference = ?').get(`purchase:${payment.id}`);
  assert.ok(tx); assert.equal(JSON.parse(tx.postings).length, 2);
});

test('notificação com assinatura errada, valor diferente ou cobrança desconhecida não credita', async () => {
  fresh(); const u = newUser();
  const { payment } = pw.createPurchase(u, 'pkg-exemplo');
  const mk = (o) => Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: `e-${Math.random()}`, providerRef: payment.providerRef, amountCents: payment.amountCents, ...o }));
  let raw = mk({});
  assert.equal((await processWebhook(raw, 'a'.repeat(64))).status, 401);
  assert.equal((await processWebhook(raw, undefined)).status, 401);
  raw = mk({ amountCents: 1 });
  assert.equal((await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET))).status, 400);
  raw = mk({ providerRef: 'sim_inexistente' });
  assert.equal((await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET))).status, 404);
  assert.equal(await pw.getAvailable(u), 0);
});

test('compra real/sandbox desligada: sem PAYMENTS_MODE=sandbox não cria cobrança', async () => {
  pw.init({ env: { PURCHASED_WALLET: 'local' }, driverOverride: new Flaky() });
  const u = newUser();
  assert.deepEqual(pw.createPurchase(u, 'pkg-exemplo'), { error: 'purchases_disabled' });
  // em produção, sandbox só com confirmação explícita
  pw.init({ env: { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', NODE_ENV: 'production' }, driverOverride: new Flaky() });
  assert.deepEqual(pw.createPurchase(u, 'pkg-exemplo'), { error: 'purchases_disabled' });
  pw.init({ env: { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'live' }, driverOverride: new Flaky() });
  assert.deepEqual(pw.createPurchase(u, 'pkg-exemplo'), { error: 'purchases_disabled' });
});

test('saldo insuficiente: não reserva, não debita e o extrato registra a falha', async () => {
  fresh(); const u = newUser();
  await buyPackage(u); // 10.000
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-1', amount: 10001 }), 'insufficient');
  assert.equal(await pw.getAvailable(u), 10000);
  assert.equal(pw.getInPlay(u), 0);
  assert.equal(pw.stakeOf(u), null);
  const e = pw.listStatement(u).find((x) => x.kind === 'buy_in');
  assert.equal(e.status, 'failed');
  // e o jogador pode tentar de novo com um valor possível
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-1', amount: 1000 }), 'ok');
});

test('entradas simultâneas do mesmo jogador: uma passa, a outra é recusada e o saldo cai uma única vez', async () => {
  fresh(); const u = newUser();
  await buyPackage(u);
  const rs = await Promise.all([
    pw.buyIn({ userId: u, lobbyId: 'mesa-A', amount: 4000 }),
    pw.buyIn({ userId: u, lobbyId: 'mesa-B', amount: 4000 }),
    pw.buyIn({ userId: u, lobbyId: 'mesa-C', amount: 4000 }),
  ]);
  assert.deepEqual(rs.slice().sort(), ['already_seated', 'already_seated', 'ok']);
  assert.equal(await pw.getAvailable(u), 6000);
  assert.equal(pw.getInPlay(u), 4000);
});

test('uma mesa por vez em qualquer carteira: quem está numa mesa de treino não senta na de fichas compradas', async () => {
  fresh(); const u = newUser();
  await buyPackage(u);
  assert.equal(wallet.buyIn(u, 'mesa-treino', 500), 'ok');
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-comprada', amount: 1000 }), 'already_seated');
  wallet.settleStake(u, 500, 'cash_out');
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-comprada', amount: 1000 }), 'ok');
  // e o contrário: com reserva comprada ativa, a carteira de treino recusa
  assert.equal(wallet.buyIn(u, 'mesa-treino', 500), 'already_seated');
});

test('saída com ganho e com perda: cada jogador recebe a pilha final, o pote da mesa fecha em zero', async () => {
  const d = fresh(); const a = newUser('a'); const b = newUser('b');
  await buyPackage(a); await buyPackage(b);
  assert.equal(await pw.buyIn({ userId: a, lobbyId: 'mesa-X', seat: 1, amount: 1000 }), 'ok');
  assert.equal(await pw.buyIn({ userId: b, lobbyId: 'mesa-X', seat: 2, amount: 1000 }), 'ok');
  assert.equal(await d.balance('tables:mesa-X:pool', 'SMCHIP'), 2000);
  assert.equal(pw.getInPlay(a), 1000);
  // A ganha 600 de B
  assert.equal(pw.closeStake(a, 1600, 'cash_out'), 1600);
  await pw.reconcile();
  assert.equal(await pw.getAvailable(a), 10000 - 1000 + 1600);
  assert.equal(pw.closeStake(b, 400, 'cash_out'), 400);
  await pw.reconcile();
  assert.equal(await pw.getAvailable(b), 10000 - 1000 + 400);
  assert.equal(await d.balance('tables:mesa-X:pool', 'SMCHIP'), 0, 'o pote da mesa fecha em zero');
  const ea = pw.listStatement(a).find((e) => e.kind === 'cash_out');
  assert.equal(ea.chips, 1600); assert.equal(ea.status, 'completed');
  assert.equal(ea.detail.buyIn, 1000); assert.equal(ea.detail.net, 600); assert.equal(ea.lobbyId, 'mesa-X');
  const eb = pw.listStatement(b).find((e) => e.kind === 'cash_out');
  assert.equal(eb.detail.net, -600);
  // no extrato a entrada mostra a mesa e a quantidade reservada
  const ein = pw.listStatement(a).find((e) => e.kind === 'buy_in');
  assert.equal(ein.chips, -1000); assert.equal(ein.lobbyName, '');
  assert.equal(ein.detail.reserved, 1000);
});

test('sair duas vezes (saída + queda de conexão + fechamento da mesa) devolve uma única vez', async () => {
  fresh(); const u = newUser(); const outro = newUser('o');
  await buyPackage(u); await buyPackage(outro);
  await pw.buyIn({ userId: u, lobbyId: 'mesa-Y', amount: 2000 });
  await pw.buyIn({ userId: outro, lobbyId: 'mesa-Y', amount: 1000 }); // as fichas ganhas vêm do que o outro levou à mesa
  assert.equal(pw.closeStake(u, 2500, 'cash_out'), 2500);
  assert.equal(pw.closeStake(u, 2500, 'cash_out'), 0);
  assert.equal(pw.refundStake(u), 0);
  await new Promise((r) => setTimeout(r, 40)); // o envio em segundo plano termina
  await pw.reconcile();
  await pw.reconcile();
  assert.equal(await pw.getAvailable(u), 10000 - 2000 + 2500);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM purchased_ops WHERE kind='cash_out' AND user_id=?").get(u).n, 1);
});

test('jogador que perde tudo: a reserva fecha sem devolução', async () => {
  fresh(); const u = newUser();
  await buyPackage(u);
  await pw.buyIn({ userId: u, lobbyId: 'mesa-Z', amount: 1000 });
  pw.bustStake(u);
  assert.equal(pw.stakeOf(u), null);
  assert.equal(await pw.getAvailable(u), 9000);
  const e = pw.listStatement(u).find((x) => x.kind === 'cash_out');
  assert.equal(e.chips, 0); assert.equal(e.status, 'completed');
});

test('reinício do servidor: devolve a pilha da última mão uma única vez e não duplica ao repetir', async () => {
  const d = fresh(); const a = newUser('a'); const b = newUser('b');
  await buyPackage(a); await buyPackage(b);
  await pw.buyIn({ userId: a, lobbyId: 'mesa-R', amount: 1000 });
  await pw.buyIn({ userId: b, lobbyId: 'mesa-R', amount: 1000 });
  // fim de mão: A tem 1300 e B 700 (somam o que foi para a mesa)
  pw.checkpoint([{ id: a, isSpectator: false, chips: 1300 }, { id: b, isSpectator: false, chips: 700 }]);
  // o servidor cai e sobe de novo (nova instância do serviço, mesmo banco e mesmo livro)
  pw.init({ env: ENV, driverOverride: d });
  assert.equal(pw.recoverAtBoot().stakes, 2);
  await pw.reconcile();
  assert.equal(await pw.getAvailable(a), 9000 + 1300);
  assert.equal(await pw.getAvailable(b), 9000 + 700);
  assert.equal(await d.balance('tables:mesa-R:pool', 'SMCHIP'), 0);
  // segunda subida: nada a devolver
  assert.equal(pw.recoverAtBoot().stakes, 0);
  await pw.reconcile();
  assert.equal(await pw.getAvailable(a), 10300);
  assert.equal(pw.getInPlay(a), 0);
});

test('livro fora do ar na saída: a devolução fica pendente e é feita uma única vez quando volta', async () => {
  const d = fresh(); const u = newUser(); const outro = newUser('o');
  await buyPackage(u); await buyPackage(outro);
  await pw.buyIn({ userId: u, lobbyId: 'mesa-N', amount: 1000 });
  await pw.buyIn({ userId: outro, lobbyId: 'mesa-N', amount: 1000 });
  d.faults.push('unavailable', 'unavailable');
  assert.equal(pw.closeStake(u, 1500, 'cash_out'), 1500);
  await pw.reconcile(); await pw.reconcile(); // ainda fora
  assert.equal(db.prepare("SELECT status FROM purchased_ops WHERE kind='cash_out' AND user_id=?").get(u).status, 'pending');
  assert.equal(pw.listStatement(u)[0].status, 'processing');
  await pw.reconcile(); // voltou
  assert.equal(await pw.getAvailable(u), 9000 + 1500);
  await pw.reconcile();
  assert.equal(await pw.getAvailable(u), 10500);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM local_ledger_txs WHERE reference LIKE 'cashout:%' AND metadata LIKE ?").get(`%${u}%`).n, 1);
});

test('rede cai DEPOIS do livro aplicar a entrada: o pedido é repetido e as fichas voltam uma única vez', async () => {
  const d = fresh(); const u = newUser();
  await buyPackage(u);
  d.faults.push('applyThenFail');
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-F', amount: 3000 }), 'unavailable');
  // o jogador não sentou; a reserva é abandonada. O livro já tinha aplicado o débito.
  assert.equal(await pw.getAvailable(u), 7000);
  await pw.reconcile(); // reenvia a entrada (referência repetida) e devolve
  await pw.reconcile();
  assert.equal(await pw.getAvailable(u), 10000);
  assert.equal(pw.stakeOf(u), null);
  assert.equal(await d.balance('tables:mesa-F:pool', 'SMCHIP'), 0);
});

test('rede cai ANTES do livro aplicar a entrada: nada se perde e o jogador pode tentar de novo', async () => {
  const d = fresh(); const u = newUser();
  await buyPackage(u);
  d.faults.push('unavailable');
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-G', amount: 3000 }), 'unavailable');
  assert.equal(await pw.getAvailable(u), 10000);
  await pw.reconcile(); // aplica a entrada que ficou pendente, e a devolve em seguida (ninguém sentou)
  await pw.reconcile();
  assert.equal(await pw.getAvailable(u), 10000);
  assert.equal(pw.stakeOf(u), null);
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'mesa-G', amount: 3000 }), 'ok');
});

test('crédito da compra com o livro fora do ar: fica pendente e credita uma vez na volta', async () => {
  const d = fresh(); const u = newUser();
  d.faults.push('unavailable');
  const { r, payment } = await buyPackage(u);
  assert.equal(r.body.credited, false);
  assert.equal(await pw.getAvailable(u), 0);
  assert.equal(pw.listStatement(u)[0].status, 'processing');
  await pw.reconcile();
  assert.equal(await pw.getAvailable(u), 10000);
  assert.equal(db.prepare('SELECT status FROM payments WHERE id=?').get(payment.id).status, 'credited');
  await pw.reconcile();
  assert.equal(await pw.getAvailable(u), 10000);
});

test('sandbox: confirmar a própria cobrança credita; cobrança de outro jogador não', async () => {
  fresh(); const a = newUser('a'); const b = newUser('b');
  const { payment } = pw.createPurchase(a, 'p50');
  assert.equal((await sandboxConfirm(b, payment.id)).status, 404);
  const ok = await sandboxConfirm(a, payment.id);
  assert.equal(ok.status, 200);
  assert.equal(await pw.getAvailable(a), 55000);
  const dup = await sandboxConfirm(a, payment.id);
  assert.equal(dup.body.duplicate, true);
  assert.equal(await pw.getAvailable(a), 55000);
});

test('livro simulado: nunca fica negativo e rejeita a mesma referência com conteúdo diferente', async () => {
  const d = new LocalLedgerDriver();
  const tx = (ref, amount) => ({ reference: ref, postings: [{ source: 'users:x:available', destination: 'tables:t:pool', asset: 'SMCHIP', amount }], metadata: {} });
  await assert.rejects(d.post(tx('r1', 1)), (e) => e.kind === 'insufficient');
  await d.post({ reference: 'm1', postings: [{ source: 'world', destination: 'users:x:available', asset: 'SMCHIP', amount: 100 }] });
  await assert.rejects(d.post(tx('r2', 101)), (e) => e.kind === 'insufficient');
  assert.equal((await d.post(tx('r3', 60))).duplicate, false);
  assert.equal((await d.post(tx('r3', 60))).duplicate, true);
  await assert.rejects(d.post(tx('r3', 61)), (e) => e.kind === 'rejected');
  assert.equal(await d.balance('users:x:available', 'SMCHIP'), 40);
});
