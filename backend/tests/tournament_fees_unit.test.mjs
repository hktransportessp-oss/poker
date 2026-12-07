// Inscrição paga em torneio: cobrança única, devolução única (cancelamento e desistência), falha de rede, reinício e prêmios.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-tf-')), 'poker.db');
const { db } = await import('../db.js');
const pw = await import('../purchased/purchasedWallet.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { LedgerError } = await import('../purchased/ledgerDriver.js');
const { processWebhook, signBody } = await import('../purchased/payments.js');
const T = await import('../tournaments.js');
const F = await import('../finance.js');
const wallet = await import('../wallet.js');

class Flaky extends LocalLedgerDriver {
  constructor() { super(); this.faults = []; }
  async post(tx) {
    const f = this.faults.shift();
    if (f === 'unavailable') throw new LedgerError('unavailable', 'formance_unreachable: timeout');
    const r = await super.post(tx);
    if (f === 'applyThenFail') throw new LedgerError('unavailable', 'formance_unreachable: socket hang up');
    return r;
  }
}
const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'segredo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const newUser = (chips = 5000) => {
  const id = `u${++seq}-${Math.random().toString(16).slice(2, 7)}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', ?, ?)").run(id, `jog${seq}`, chips, Date.now());
  return { id, username: `jog${seq}` };
};
db.prepare("INSERT INTO rooms (id, name, created_at) VALUES ('r1','Sala',1)").run();
function newTournament({ wallet: w = 'training', fee = 2000, max = 9, status = 'scheduled' } = {}) {
  const id = `t${++seq}`;
  db.prepare(`INSERT INTO tournaments (id, room_id, name, start_at, min_players, max_players, starting_chips, small_blind, level_minutes, status, created_at, entry_wallet, entry_fee)
              VALUES (?, 'r1', ?, ?, 2, ?, 10000, 10, 5, ?, ?, ?, ?)`).run(id, `Torneio ${seq}`, Date.now() + 3600_000, max, status, Date.now(), w, fee);
  return id;
}
function fresh() { const d = new Flaky(); pw.init({ env: ENV, driverOverride: d }); return d; }
async function fund(u, pkg = 'pkg-exemplo') {
  const { payment } = pw.createPurchase(u.id, pkg);
  const raw = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: `e-${Math.random()}`, providerRef: payment.providerRef, amountCents: payment.amountCents }));
  await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
}
const entry = (t, u) => db.prepare('SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(t, u.id);
const ledgerRows = (u, reason) => wallet.listLedger(u.id).filter((r) => r.reason === reason);

// ---------------------------------------------------------------- carteira de treino

test('treino: inscrição cobra uma vez; repetir (inclusive ao mesmo tempo) não cobra de novo', async () => {
  fresh(); const u = newUser(5000); const t = newTournament({ wallet: 'training', fee: 2000 });
  const rs = await Promise.all([T.register(t, u), T.register(t, u), T.register(t, u)]);
  assert.equal(rs.filter((r) => r.ok).length, 1);
  assert.ok(rs.filter((r) => r.error).every((r) => r.error === 'already_registered'));
  assert.equal(wallet.getBalance(u.id), 3000);
  assert.equal(ledgerRows(u, 'tournament_entry').length, 1);
  assert.equal(entry(t, u).fee_status, 'charged'); assert.equal(entry(t, u).fee_amount, 2000);
  assert.equal(T.isRegistered(t, u.id), true);
});

test('treino: saldo insuficiente recusa e não inscreve nem mexe no saldo', async () => {
  fresh(); const u = newUser(1500); const t = newTournament({ wallet: 'training', fee: 2000 });
  assert.deepEqual(await T.register(t, u), { error: 'insufficient_funds' });
  assert.equal(wallet.getBalance(u.id), 1500); assert.equal(entry(t, u), undefined);
});

test('treino: o valor cobrado é o do momento; preço mudou depois da tela → terms_changed', async () => {
  fresh(); const u = newUser(9000); const t = newTournament({ wallet: 'training', fee: 2000 });
  assert.deepEqual(await T.register(t, u, { fee: 1000, wallet: 'training' }), { error: 'terms_changed' });
  assert.deepEqual(await T.register(t, u, { fee: 2000, wallet: 'purchased' }), { error: 'terms_changed' });
  assert.equal(wallet.getBalance(u.id), 9000);
  assert.equal((await T.register(t, u, { fee: 2000, wallet: 'training' })).ok, true);
  db.prepare('UPDATE tournaments SET entry_fee = 500 WHERE id = ?').run(t);
  assert.equal(entry(t, u).fee_amount, 2000, 'inscrição guarda o valor cobrado');
  T.cancel(t, 'teste');
  assert.equal(wallet.getBalance(u.id), 9000, 'devolve o que foi cobrado (2000), não o preço atual');
});

test('treino: cancelar devolve cada inscrição uma única vez, mesmo cancelando e conferindo de novo', async () => {
  fresh(); const a = newUser(5000); const b = newUser(5000); const t = newTournament({ wallet: 'training', fee: 2000 });
  await T.register(t, a); await T.register(t, b);
  T.cancel(t, 'faltou gente'); T.cancel(t, 'de novo'); T.settleCancelled(); T.settleCancelled();
  assert.equal(wallet.getBalance(a.id), 5000); assert.equal(wallet.getBalance(b.id), 5000);
  assert.equal(ledgerRows(a, 'tournament_refund').length, 1);
  assert.equal(entry(t, a).fee_status, 'refunded');
  assert.equal(db.prepare('SELECT status FROM tournaments WHERE id = ?').get(t).status, 'cancelled');
});

test('treino: desistir antes do início devolve uma vez; inscrever de novo cobra de novo; torneio gratuito não cobra', async () => {
  fresh(); const u = newUser(5000); const t = newTournament({ wallet: 'training', fee: 2000 });
  await T.register(t, u);
  assert.equal(T.unregister(t, u.id).ok, true);
  assert.deepEqual(T.unregister(t, u.id), { error: 'not_registered' });
  assert.equal(wallet.getBalance(u.id), 5000);
  assert.equal((await T.register(t, u)).ok, true);
  assert.equal(wallet.getBalance(u.id), 3000);
  assert.equal(entry(t, u).round, 2);
  const free = newTournament({ wallet: 'free', fee: 0 });
  assert.equal((await T.register(free, u)).ok, true);
  assert.equal(wallet.getBalance(u.id), 3000);
  T.unregister(free, u.id); assert.equal(entry(free, u), undefined);
});

test('lotação conta só inscrição que vale; devolvida libera a vaga', async () => {
  fresh(); const a = newUser(); const b = newUser(); const c = newUser();
  const t = newTournament({ wallet: 'training', fee: 100, max: 2 });
  await T.register(t, a); await T.register(t, b);
  assert.deepEqual(await T.register(t, c), { error: 'tournament_full' });
  T.unregister(t, a.id);
  assert.equal((await T.register(t, c)).ok, true);
});

// ---------------------------------------------------------------- fichas compradas

test('compradas: inscrição cobra uma vez no livro-razão, extrato mostra, cancelar devolve uma vez', async () => {
  const d = fresh(); const u = newUser(); await fund(u);
  const t = newTournament({ wallet: 'purchased', fee: 4000 });
  const rs = await Promise.all([T.register(t, u), T.register(t, u)]);
  assert.equal(rs.filter((r) => r.ok).length, 1);
  assert.equal(await pw.getAvailable(u.id), 6000);
  assert.equal(entry(t, u).fee_status, 'charged');
  const st = pw.listStatement(u.id).find((r) => r.kind === 'tournament_fee');
  assert.equal(st.status, 'completed'); assert.equal(st.chips, -4000); assert.match(st.lobbyName, /Torneio/);
  T.cancel(t, 'cancelado'); T.cancel(t, 'cancelado'); T.settleCancelled();
  await pw.reconcile(); await pw.reconcile();
  assert.equal(await pw.getAvailable(u.id), 10000, 'voltou tudo, uma vez');
  assert.equal(entry(t, u).fee_status, 'refunded');
  const refunds = pw.listStatement(u.id).filter((r) => r.kind === 'tournament_refund');
  assert.equal(refunds.length, 1); assert.equal(refunds[0].status, 'completed'); assert.equal(refunds[0].chips, 4000);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM purchased_ops WHERE kind = 'tournament_refund'").get().n) >= 1, true);
  void d;
});

test('compradas: saldo insuficiente é recusado e a vaga é liberada', async () => {
  fresh(); const u = newUser(); await fund(u);
  const t = newTournament({ wallet: 'purchased', fee: 20000 });
  assert.deepEqual(await T.register(t, u), { error: 'insufficient_funds' });
  assert.equal(entry(t, u), undefined);
  assert.equal(await pw.getAvailable(u.id), 10000);
});

test('compradas: não usa o saldo de treino (e o contrário): carteira vem do torneio', async () => {
  fresh(); const u = newUser(50000); // muitas fichas de treino, nenhuma comprada
  const t = newTournament({ wallet: 'purchased', fee: 1000 });
  assert.deepEqual(await T.register(t, u), { error: 'insufficient_funds' });
  assert.equal(wallet.getBalance(u.id), 50000);
  const tt = newTournament({ wallet: 'training', fee: 1000 });
  const v = newUser(0); await fund(v);
  assert.deepEqual(await T.register(tt, v), { error: 'insufficient_funds' });
  assert.equal(await pw.getAvailable(v.id), 10000);
});

test('compradas: livro-razão fora do ar na cobrança → fica pendente, não senta, e conclui sozinho sem cobrar em dobro', async () => {
  const d = fresh(); const u = newUser(); await fund(u);
  const t = newTournament({ wallet: 'purchased', fee: 3000 });
  d.faults.push('applyThenFail'); // aplicou no livro, mas a resposta se perdeu
  const r = await T.register(t, u);
  assert.deepEqual(r, { ok: true, pending: true });
  assert.equal(entry(t, u).fee_status, 'charging');
  assert.equal(T.isRegistered(t, u.id), false, 'só senta depois de cobrada');
  assert.deepEqual(await T.register(t, u), { error: 'already_registered' });
  await pw.reconcile(); await pw.reconcile();
  assert.equal(entry(t, u).fee_status, 'charged'); assert.equal(T.isRegistered(t, u.id), true);
  assert.equal(await pw.getAvailable(u.id), 7000, 'cobrado uma vez só');
});

test('compradas: cancelado enquanto a cobrança estava pendente → depois de cobrar, devolve sozinho', async () => {
  const d = fresh(); const u = newUser(); await fund(u);
  const t = newTournament({ wallet: 'purchased', fee: 3000 });
  d.faults.push('unavailable');
  assert.equal((await T.register(t, u)).pending, true);
  T.cancel(t, 'cancelado agora');
  assert.equal(entry(t, u).fee_status, 'charging');
  await pw.reconcile(); await pw.reconcile(); await pw.reconcile();
  assert.equal(entry(t, u).fee_status, 'refunded');
  assert.equal(await pw.getAvailable(u.id), 10000);
});

test('compradas: devolução com o livro fora do ar é repetida e aplicada uma única vez (inclusive após "reiniciar")', async () => {
  const d = fresh(); const u = newUser(); await fund(u);
  const t = newTournament({ wallet: 'purchased', fee: 3000 });
  await T.register(t, u);
  d.faults.push('unavailable', 'unavailable', 'applyThenFail');
  T.cancel(t, 'cancelado'); await sleep(30);
  assert.equal(entry(t, u).fee_status, 'refunding');
  await pw.reconcile(); await pw.reconcile(); await pw.reconcile();
  // "reinício": o estado está todo no SQLite; reiniciar o módulo e conferir de novo não devolve outra vez
  pw.init({ env: ENV, driverOverride: d }); T.settleCancelled(); await pw.reconcile(); await pw.reconcile();
  assert.equal(entry(t, u).fee_status, 'refunded');
  assert.equal(await pw.getAvailable(u.id), 10000);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM purchased_ops WHERE kind = 'tournament_refund' AND ref LIKE ?").get(`trefund:${t}:%`).n), 1);
});

test('compradas: desistir devolve uma vez; nova inscrição usa nova referência', async () => {
  fresh(); const u = newUser(); await fund(u);
  const t = newTournament({ wallet: 'purchased', fee: 2500 });
  await T.register(t, u);
  assert.equal(T.unregister(t, u.id).ok, true); assert.deepEqual(T.unregister(t, u.id), { error: 'not_registered' });
  await pw.reconcile(); await sleep(30); await pw.reconcile();
  assert.equal(await pw.getAvailable(u.id), 10000);
  assert.equal((await T.register(t, u)).ok, true);
  assert.equal(await pw.getAvailable(u.id), 7500);
  assert.equal(entry(t, u).round, 2);
});

test('compradas: com a carteira desligada no servidor, a inscrição é recusada', async () => {
  pw.init({ env: { PURCHASED_WALLET: 'off' } });
  const u = newUser(); const t = newTournament({ wallet: 'purchased', fee: 100 });
  assert.deepEqual(await T.register(t, u), { error: 'purchased_wallet_off' });
  assert.equal(T.normalize({ roomId: 'r1', name: 'Novo', startAt: Date.now() + 3600_000, entryWallet: 'purchased', entryFee: 100 }).error, 'purchased_wallet_off');
  fresh();
});

test('normalize: inscrição em fichas exige valor inteiro positivo; pilha inicial é outro campo', () => {
  fresh();
  const base = { roomId: 'r1', name: 'Torneio X', startAt: Date.now() + 3600_000 };
  assert.equal(T.normalize({ ...base, entryWallet: 'training', entryFee: 0 }).error, 'invalid_entry_fee');
  assert.equal(T.normalize({ ...base, entryWallet: 'training', entryFee: 12.5 }).error, 'invalid_entry_fee');
  assert.equal(T.normalize({ ...base, entryWallet: 'training', entryFee: '-3' }).error, 'invalid_entry_fee');
  const ok = T.normalize({ ...base, entryWallet: 'purchased', entryFee: 2000, startingChips: 10000 });
  assert.equal(ok.data.entryFee, 2000); assert.equal(ok.data.startingChips, 10000); assert.equal(ok.data.entryWallet, 'purchased');
  const free = T.normalize({ ...base, entryWallet: 'free', entryFee: 999, startingChips: 1500 });
  assert.equal(free.data.entryFee, 0, 'gratuita ignora valor');
});

test('editar: com inscritos, carteira e valor da inscrição não mudam', async () => {
  fresh(); const u = newUser(); const t = newTournament({ wallet: 'training', fee: 1000 });
  await T.register(t, u);
  const n = T.normalize({ roomId: 'r1', name: 'Torneio Y', startAt: Date.now() + 3600_000, entryWallet: 'training', entryFee: 1500 });
  assert.deepEqual(T.update(t, n.data), { error: 'entries_exist' });
  const same = T.normalize({ roomId: 'r1', name: 'Torneio Y', startAt: Date.now() + 3600_000, entryWallet: 'training', entryFee: 1000, startingChips: 20000 });
  assert.equal(T.update(t, same.data).id, t);
});

// ---------------------------------------------------------------- prêmios (Financeiro)

function finishedTournament(winner) {
  const t = newTournament({ wallet: 'free', fee: 0, status: 'finished' });
  db.prepare('INSERT INTO tournament_entries (tournament_id, user_id, username, registered_at, place) VALUES (?,?,?,?,1)').run(t, winner.id, winner.username, Date.now());
  return t;
}
test('prêmio: só de torneio terminado e para quem terminou naquela colocação; um por colocação', () => {
  const w = newUser(); const other = newUser();
  const open = newTournament({ wallet: 'free', fee: 0 });
  assert.equal(F.registerPrize({ tournamentId: open, userId: w.id, place: 1, amountCents: 5000 }, 'Dono').error, 'tournament_not_finished');
  const t = finishedTournament(w);
  assert.equal(F.registerPrize({ tournamentId: t, userId: other.id, place: 1, amountCents: 5000 }, 'Dono').error, 'not_the_winner');
  assert.equal(F.registerPrize({ tournamentId: t, userId: w.id, place: 2, amountCents: 5000 }, 'Dono').error, 'not_the_winner');
  assert.equal(F.registerPrize({ tournamentId: t, userId: w.id, place: 1, amountCents: 0 }, 'Dono').error, 'invalid_prize_amount');
  assert.equal(F.registerPrize({ tournamentId: t, userId: w.id, place: 1, amountCents: 10.5 }, 'Dono').error, 'invalid_prize_amount');
  const r = F.registerPrize({ tournamentId: t, userId: w.id, place: 1, amountCents: 5000, description: '1º lugar' }, 'Dono');
  assert.equal(r.prize.status, 'registered'); assert.equal(r.prize.username, w.username); assert.equal(r.prize.tournamentId, t);
  assert.equal(F.registerPrize({ tournamentId: t, userId: w.id, place: 1, amountCents: 7000 }, 'Dono').error, 'prize_exists');
});

test('prêmio: pagamento simulado acontece uma vez, não toca em fichas e vai para o resumo', () => {
  const w = newUser(1234); const t = finishedTournament(w);
  const { prize } = F.registerPrize({ tournamentId: t, userId: w.id, place: 1, amountCents: 5000 }, 'Dono');
  const p1 = F.paySimulated(prize.id, 'Dono'); assert.equal(p1.prize.status, 'paid_simulated'); assert.match(p1.prize.payRef, /^sim_pay_/);
  assert.equal(F.paySimulated(prize.id, 'Dono').error, 'prize_not_payable');
  assert.equal(F.cancelPrize(prize.id).error, 'prize_not_cancellable');
  assert.equal(wallet.getBalance(w.id), 1234, 'prêmio em reais não mexe nas fichas');
  const sum = F.summary();
  assert.equal(sum.simulated, true);
  assert.ok(sum.prizes.find((x) => x.status === 'paid_simulated').cents >= 5000);
});
