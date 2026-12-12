// Pix pelo Asaas: cobrança, QR Code, webhook com token, conferência na API antes de creditar, crédito único,
// aviso perdido recuperado pela conferência periódica, vencimento, estorno e configuração segura (dinheiro real desligado).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-asaas-')), 'poker.db');
const { db } = await import('../db.js');
const { readConfig } = await import('../purchased/config.js');
const pw = await import('../purchased/purchasedWallet.js');
const asaas = await import('../purchased/asaas.js');
const payments = await import('../purchased/payments.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { acct } = await import('../purchased/ledgerDriver.js');

const TOKEN = 'tok_' + 'x'.repeat(40);
const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'asaas', ASAAS_API_KEY: '$aact_hmlg_teste', ASAAS_WEBHOOK_TOKEN: TOKEN };

// ------------------------------------------------------------ Asaas falso (sandbox)
const fake = { customers: new Map(), payments: new Map(), calls: [], down: false, seq: 0 };
asaas._setFetch(async (url, init) => {
  fake.calls.push({ url, method: init.method, headers: init.headers, body: init.body });
  if (fake.down) throw new Error('ECONNREFUSED');
  assert.equal(init.headers.access_token, '$aact_hmlg_teste');
  assert.ok(init.headers['User-Agent']);
  assert.ok(url.startsWith('https://api-sandbox.asaas.com/v3/'), url);
  const p = url.replace('https://api-sandbox.asaas.com/v3', '');
  const json = (status, data) => ({ ok: status < 400, status, json: async () => data });
  if (init.method === 'GET') assert.equal(init.body, undefined, 'GET sem corpo');
  if (p === '/customers' && init.method === 'POST') {
    const b = JSON.parse(init.body); const id = `cus_${++fake.seq}`;
    fake.customers.set(id, b); return json(200, { id, ...b });
  }
  if (p === '/payments' && init.method === 'POST') {
    const b = JSON.parse(init.body);
    assert.equal(b.billingType, 'PIX');
    const id = `pay_${++fake.seq}`;
    fake.payments.set(id, { id, status: 'PENDING', ...b }); return json(200, { id, status: 'PENDING', invoiceUrl: `https://sandbox.asaas.com/i/${id}`, ...b });
  }
  let m = p.match(/^\/payments\/([^/]+)\/pixQrCode$/);
  if (m) return json(200, { encodedImage: 'iVBORw0KGgo=', payload: `00020126PIX-${m[1]}`, expirationDate: '2026-12-13 23:59:59' });
  m = p.match(/^\/payments\/([^/]+)$/);
  if (m && init.method === 'GET') { const x = fake.payments.get(m[1]); return x ? json(200, x) : json(404, { errors: [{ code: 'not_found', description: 'não encontrada' }] }); }
  return json(404, {});
});

const driver = new LocalLedgerDriver();
pw.init({ env: ENV, driverOverride: driver });
const bal = (id) => driver.balance(acct.available(id), 'SMCHIP');
let n = 0;
function user({ identity = true } = {}) {
  const id = `u${++n}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', 0, ?)").run(id, `jog${n}`, Date.now());
  if (identity) db.prepare("INSERT INTO user_identity (user_id, full_name, cpf, cpf_hash, birth_date, created_at) VALUES (?, ?, ?, ?, '1990-01-01', ?)").run(id, `Jogador ${n} Silva`, String(52998224725 + n).padStart(11, '0'), `h${n}`, Date.now());
  return id;
}
const hook = (event, payId, evId = `evt_${Math.random().toString(36).slice(2)}`, token = TOKEN) =>
  payments.processAsaasWebhook(Buffer.from(JSON.stringify({ id: evId, event, payment: { id: payId, value: 10, status: 'RECEIVED' } })), token);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('configuração: sem chaves ou sem confirmar dinheiro real, o Asaas fica desligado', () => {
  assert.equal(readConfig({ PAYMENTS_MODE: 'asaas' }).payments.mode, 'disabled');
  assert.equal(readConfig({ PAYMENTS_MODE: 'asaas', ASAAS_API_KEY: 'k', ASAAS_WEBHOOK_TOKEN: 'curto' }).payments.asaasProblem, 'missing_keys');
  const prod = readConfig({ ...ENV, ASAAS_ENV: 'production' });
  assert.equal(prod.payments.mode, 'disabled'); assert.equal(prod.payments.asaasProblem, 'real_money_not_confirmed');
  const real = readConfig({ ...ENV, ASAAS_ENV: 'production', PAYMENTS_REAL_MONEY: 'yes' });
  assert.equal(real.payments.mode, 'asaas'); assert.equal(real.asaas.baseUrl, 'https://api.asaas.com/v3');
  assert.equal(readConfig(ENV).asaas.baseUrl, 'https://api-sandbox.asaas.com/v3');
});

test('compra: precisa de nome e CPF; cria o cliente uma vez e a cobrança Pix com QR Code', async () => {
  const semCpf = user({ identity: false });
  assert.equal((await pw.startPurchase(semCpf, 'pkg-exemplo')).error, 'identity_required');
  const u = user();
  const r = await pw.startPurchase(u, 'pkg-exemplo', { chips: 10000, cents: 1000 });
  assert.equal(r.payment.provider, 'asaas');
  assert.ok(r.payment.pix.payload.startsWith('00020126'));
  assert.ok(r.payment.pix.image);
  const charge = fake.payments.get(r.payment.providerRef);
  assert.equal(charge.value, 10); assert.equal(charge.externalReference, r.payment.id);
  assert.match(charge.dueDate, /^\d{4}-\d{2}-\d{2}$/);
  const customersBefore = fake.customers.size;
  await pw.startPurchase(u, 'pkg-exemplo');
  assert.equal(fake.customers.size, customersBefore, 'cliente reaproveitado');
  const st = await pw.purchaseStatus(u, r.payment.id);
  assert.equal(st.payment.status, 'pending'); assert.ok(st.payment.pix.payload);
});

test('webhook: token errado é recusado; Pix pago credita uma vez, mesmo com avisos repetidos', async () => {
  const u = user();
  const { payment } = await pw.startPurchase(u, 'pkg-exemplo');
  assert.equal((await hook('PAYMENT_RECEIVED', payment.providerRef, 'evt_a', 'token-errado')).status, 401);
  fake.payments.get(payment.providerRef).status = 'RECEIVED';
  const r1 = await hook('PAYMENT_RECEIVED', payment.providerRef, 'evt_1');
  assert.equal(r1.status, 200); assert.equal(r1.body.credited, true);
  await hook('PAYMENT_RECEIVED', payment.providerRef, 'evt_1');
  await hook('PAYMENT_CONFIRMED', payment.providerRef, 'evt_2');
  await sleep(20);
  assert.equal(await bal(u), 10000);
  assert.equal((await pw.purchaseStatus(u, payment.id)).payment.status !== 'pending', true);
});

test('aviso falso (cobrança ainda não paga no Asaas) não credita nada', async () => {
  const u = user();
  const { payment } = await pw.startPurchase(u, 'pkg-exemplo');
  const r = await hook('PAYMENT_RECEIVED', payment.providerRef, 'evt_falso');
  assert.equal(r.body.notPaid, true);
  assert.equal(await bal(u), 0);
});

test('valor pago diferente do pacote: não credita e marca a cobrança como falha', async () => {
  const u = user();
  const { payment } = await pw.startPurchase(u, 'pkg-exemplo');
  Object.assign(fake.payments.get(payment.providerRef), { status: 'RECEIVED', value: 1 });
  await hook('PAYMENT_RECEIVED', payment.providerRef);
  assert.equal(await bal(u), 0);
  assert.equal(db.prepare('SELECT fail_reason FROM payments WHERE id = ?').get(payment.id).fail_reason, 'amount_mismatch');
});

test('Asaas fora do ar ao criar: nada fica cobrando; na conferência do webhook responde 503 para o Asaas reenviar', async () => {
  const u = user();
  const ok = await pw.startPurchase(u, 'pkg-exemplo');
  fake.down = true;
  const r = await pw.startPurchase(u, 'pkg-exemplo');
  assert.equal(r.error, 'provider_unavailable');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'failed' AND fail_reason = 'provider_error'").get(u).n, 1);
  assert.equal((await hook('PAYMENT_RECEIVED', ok.payment.providerRef)).status, 503);
  fake.down = false;
});

test('aviso perdido: a conferência periódica acha o Pix pago e credita uma vez', async () => {
  const u = user();
  const { payment } = await pw.startPurchase(u, 'pkg-exemplo');
  db.prepare('UPDATE payments SET created_at = created_at - 120000 WHERE id = ?').run(payment.id);
  fake.payments.get(payment.providerRef).status = 'RECEIVED';
  await payments.pollAsaasPending();
  await payments.pollAsaasPending();
  await hook('PAYMENT_RECEIVED', payment.providerRef); // o aviso chega atrasado: não credita de novo
  await sleep(20);
  assert.equal(await bal(u), 10000);
});

test('Pix vencido falha a cobrança; estorno depois do crédito gera alerta no painel; cobrança de fora é ignorada', async () => {
  const u = user();
  const { payment } = await pw.startPurchase(u, 'pkg-exemplo');
  await hook('PAYMENT_OVERDUE', payment.providerRef);
  assert.equal(db.prepare('SELECT status FROM payments WHERE id = ?').get(payment.id).status, 'failed');
  const v = user();
  const pago = (await pw.startPurchase(v, 'pkg-exemplo')).payment;
  fake.payments.get(pago.providerRef).status = 'RECEIVED';
  await hook('PAYMENT_RECEIVED', pago.providerRef);
  const r = await hook('PAYMENT_REFUNDED', pago.providerRef);
  assert.equal(r.body.alerted, true);
  assert.ok(db.prepare("SELECT 1 FROM security_alerts WHERE kind = 'payment_reversal' AND users LIKE ?").get(`%${v}%`));
  assert.equal((await hook('PAYMENT_RECEIVED', 'pay_de_outro_sistema')).status, 200);
  assert.equal((await hook('PAYMENT_CREATED', pago.providerRef)).body.ignored, true);
});

test('Asaas devolve um id de cobrança já usado: a compra nova falha sem derrubar nada nem creditar em dobro', async () => {
  const u = user();
  const first = (await pw.startPurchase(u, 'pkg-exemplo')).payment;
  const seqBefore = fake.seq;
  fake.seq = Number(first.providerRef.replace('pay_', '')) - 1; // o próximo id criado repete o da primeira cobrança
  const r = await pw.startPurchase(u, 'pkg-exemplo');
  assert.equal(r.error, 'provider_unavailable');
  fake.seq = seqBefore + 10;
  assert.equal(db.prepare('SELECT status FROM payments WHERE id = ?').get(first.id).status, 'pending');
});
