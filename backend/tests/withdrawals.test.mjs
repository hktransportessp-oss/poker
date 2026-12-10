// Saque por Pix: identidade, limites, revisão do dono, provedor simulado, devolução, idempotência e conferência do dinheiro.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-saque-')), 'poker.db');
const { db } = await import('../db.js');
const pw = await import('../purchased/purchasedWallet.js');
const wd = await import('../purchased/withdrawals.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { acct } = await import('../purchased/ledgerDriver.js');
const { processWebhook, signBody } = await import('../purchased/payments.js');
const { signPayout, payoutConfig, PayoutError } = await import('../purchased/payouts.js');
const monitor = await import('../monitor.js');

const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'segredo' };
const WENV = { PAYOUTS_MODE: 'sandbox', PAYOUTS_WEBHOOK_SECRET: 'pix', PAYOUT_SANDBOX_DELAY_MS: '10', WITHDRAW_TICK_MS: '3600000',
  WITHDRAW_MIN_HANDS_AUTO: '1' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const d = new LocalLedgerDriver();
pw.init({ env: ENV, driverOverride: d });

async function player({ verified = true, hands = 50 } = {}) {
  const id = `w${++seq}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, verification, created_at) VALUES (?, ?, 'x', 0, ?, ?)")
    .run(id, `saq${seq}`, verified ? 'verified' : 'declared', Date.now());
  db.prepare("INSERT INTO user_identity (user_id, full_name, cpf, cpf_hash, birth_date, created_at) VALUES (?, ?, ?, ?, '1990-01-01', ?)")
    .run(id, `Pessoa ${seq}`, `5293876004${String(seq).padStart(1, '0')}`.slice(0, 11), `h${seq}`, Date.now());
  db.prepare('INSERT INTO user_flow (user_id, hands, updated_at) VALUES (?, ?, ?)').run(id, hands, Date.now());
  const { payment } = pw.createPurchase(id, 'pkg-exemplo'); // 10.000 fichas por R$ 10
  const raw = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: `e-${id}`, providerRef: payment.providerRef, amountCents: payment.amountCents }));
  await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
  return id;
}
const bal = (u) => d.balance(acct.available(u), 'SMCHIP');
const status = (id) => db.prepare('SELECT status FROM withdrawals WHERE id = ?').get(id).status;
const markPaidBefore = (u) => db.prepare("INSERT INTO withdrawals (id, user_id, chips, cents, chips_per_real, pix_key_masked, status, created_at, updated_at) VALUES (?, ?, 0, 0, 1000, 'x', 'paid', 0, 0)").run(`old-${u}`, u);

test('desligado por padrão; ligado só em modo de teste', async () => {
  wd.init({ env: {} });
  const u = await player();
  assert.equal((await wd.request(u, 5000)).error, 'withdrawals_disabled');
  wd.init({ env: { ...WENV, PAYOUTS_MODE: 'live' } });
  assert.equal(wd.enabled(), false);
  wd.init({ env: { ...WENV, NODE_ENV: 'production' } });
  assert.equal(wd.enabled(), false); // sandbox em produção só com confirmação explícita
});

test('exige cadastro conferido, valor mínimo, saldo e um saque por vez', async () => {
  wd.init({ env: WENV });
  const sem = await player({ verified: false });
  assert.equal((await wd.request(sem, 5000)).error, 'identity_required');
  const u = await player();
  assert.equal((await wd.request(u, 1000)).error, 'below_minimum');
  assert.equal((await wd.request(u, 1500_00)).error, 'insufficient_funds'); // R$ 1.500 = 1,5 milhão de fichas
  const info = await wd.info(u);
  assert.equal(info.chipsPerReal, 1000);
  assert.equal(info.availableCents, 1000); // 10.000 fichas = R$ 10,00
  assert.equal(info.identity.ok, true);
  assert.match(info.identity.pixKey, /^\*\*\*\.\*\*\*\.\*\*\*-\d\d$/);
});

test('primeiro saque vai para revisão; aprovado, o Pix sai e as fichas deixam de circular', async () => {
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500' } });
  const u = await player();
  const r = await wd.request(u, 600); // R$ 6 = 6.000 fichas
  assert.equal(r.ok, true);
  const id = r.withdrawal.id;
  assert.equal(status(id), 'review');
  assert.deepEqual(r.withdrawal.reasons.map((x) => x.code).includes('first') || wd.adminList({ status: 'review' }).withdrawals.find((w) => w.id === id).reasons.some((x) => x.code === 'first'), true);
  assert.equal(await bal(u), 4000);
  assert.equal(await d.balance(acct.withdrawHold(id), 'SMCHIP'), 6000);
  assert.equal((await wd.request(u, 500)).error, 'withdrawal_open');
  assert.equal(wd.approve(id, 'Dono').ok, true);
  assert.equal(wd.approve(id, 'Dono').error, 'not_in_review'); // aprovar duas vezes não faz nada
  await sleep(80);
  assert.equal(status(id), 'paid');
  assert.equal(await d.balance(acct.withdrawHold(id), 'SMCHIP'), 0);
  const st = db.prepare("SELECT status, chips, amount_cents FROM purchased_statement WHERE ref = ?").get(`wd:${id}`);
  assert.deepEqual({ ...st }, { status: 'completed', chips: -6000, amount_cents: 600 });
  const rep = await monitor.runChecks({ driver: d });
  assert.equal(rep.checks.every((c) => c.ok), true, JSON.stringify(rep.checks));
});

test('depois do primeiro saque pago, valor baixo sai sem revisão', async () => {
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500' } });
  const u = await player();
  markPaidBefore(u);
  const r = await wd.request(u, 500);
  await sleep(80);
  assert.equal(status(r.withdrawal.id), 'paid');
  assert.equal(await bal(u), 5000);
});

test('valor alto, alerta aberto ou pouco jogo pedem revisão', async () => {
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '100', WITHDRAW_REVIEW_ABOVE_CENTS: '300', WITHDRAW_MIN_HANDS_AUTO: '20' } });
  const u = await player({ hands: 5 });
  markPaidBefore(u);
  assert.deepEqual(wd.reviewReasons(u, 100), ['low_play']);
  assert.deepEqual(wd.reviewReasons(u, 300), ['above_limit', 'low_play']);
  db.prepare("INSERT INTO security_alerts (kind, severity, dedupe, users, title, created_at) VALUES ('x','warning','x',?, 't', 0)").run(JSON.stringify([u]));
  assert.ok(wd.reviewReasons(u, 100).includes('alerts'));
});

test('recusa e cancelamento devolvem as fichas uma única vez', async () => {
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500' } });
  const u = await player();
  const a = (await wd.request(u, 700)).withdrawal.id;
  assert.equal(await bal(u), 3000);
  assert.equal(wd.reject(a, 'Dono', 'Documento ilegível').ok, true);
  assert.equal(wd.reject(a, 'Dono').error, 'wrong_state');
  await sleep(30);
  assert.equal(await bal(u), 10000);
  assert.equal(status(a), 'rejected');
  const b = (await wd.request(u, 800)).withdrawal.id;
  assert.equal(wd.cancel('outro', b).error, 'not_found');
  assert.equal(wd.cancel(u, b).ok, true);
  assert.equal(wd.cancel(u, b).error, 'wrong_state');
  await sleep(30);
  assert.equal(await bal(u), 10000);
  const st = db.prepare('SELECT status FROM purchased_statement WHERE ref = ?').get(`wd:${b}`);
  assert.equal(st.status, 'failed');
});

test('Pix recusado pelo banco devolve as fichas e abre alerta', async () => {
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500', PAYOUT_SANDBOX_FAIL_CENTS: '513' } });
  const u = await player();
  markPaidBefore(u);
  const id = (await wd.request(u, 513)).withdrawal.id;
  await sleep(100);
  assert.equal(status(id), 'failed');
  assert.equal(await bal(u), 10000);
  assert.ok(db.prepare("SELECT 1 FROM security_alerts WHERE kind = 'payout_failed' AND users LIKE ?").get(`%${u}%`));
});

test('notificação: assinatura, repetição e evento desconhecido', async () => {
  const sent = [];
  const fake = { name: 'simulated', async send({ id }) { sent.push(id); return { providerRef: `ref-${id}` }; } };
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500' }, providerOverride: fake });
  const u = await player();
  markPaidBefore(u);
  const id = (await wd.request(u, 500)).withdrawal.id;
  await sleep(30);
  assert.equal(status(id), 'sent');
  const cfg = payoutConfig({ PAYOUTS_WEBHOOK_SECRET: 'pix' });
  const raw = Buffer.from(JSON.stringify({ eventId: 'ev1', type: 'payout.paid', providerRef: `ref-${id}` }));
  assert.equal((await wd.processPayoutWebhook('simulated', raw, 'ab')).status, 401);
  assert.equal((await wd.processPayoutWebhook('outro', raw, signPayout(raw, cfg))).status, 404);
  assert.equal((await wd.processPayoutWebhook('simulated', raw, signPayout(raw, cfg))).status, 200);
  const again = await wd.processPayoutWebhook('simulated', raw, signPayout(raw, cfg));
  assert.equal(again.body.duplicate, true);
  // "falhou" depois de pago não devolve nada
  const late = Buffer.from(JSON.stringify({ eventId: 'ev2', type: 'payout.failed', providerRef: `ref-${id}` }));
  await wd.processPayoutWebhook('simulated', late, signPayout(late, cfg));
  await sleep(30);
  assert.equal(status(id), 'paid');
  assert.equal(await bal(u), 5000);
  assert.equal(sent.length, 1);
});

test('falha temporária do provedor: reenvia com o mesmo id; falha definitiva devolve', async () => {
  let calls = 0;
  const flaky = { name: 'simulated', async send({ id }) { calls++; if (calls === 1) throw new Error('timeout'); return { providerRef: `r-${id}` }; } };
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500' }, providerOverride: flaky });
  const u = await player();
  markPaidBefore(u);
  const id = (await wd.request(u, 500)).withdrawal.id;
  await sleep(30);
  assert.equal(status(id), 'approved');
  await wd.tick();
  assert.equal(status(id), 'sent');
  const bad = { name: 'simulated', async send() { throw new PayoutError('Chave Pix inexistente', true); } };
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '500' }, providerOverride: bad });
  const u2 = await player();
  markPaidBefore(u2);
  const id2 = (await wd.request(u2, 500)).withdrawal.id;
  await sleep(40);
  assert.equal(status(id2), 'failed');
  assert.equal(await bal(u2), 10000);
});

test('limite diário', async () => {
  wd.init({ env: { ...WENV, WITHDRAW_MIN_CENTS: '100', WITHDRAW_DAY_MAX_CENTS: '700' } });
  const u = await player();
  markPaidBefore(u);
  const id = (await wd.request(u, 500)).withdrawal.id;
  await sleep(80);
  assert.equal(status(id), 'paid');
  assert.equal((await wd.request(u, 300)).error, 'day_limit');
  assert.equal((await wd.request(u, 200)).ok, true);
  wd.shutdown();
});
