// Cliente do Formance (HTTP) contra um servidor de teste que imita a API REST /v3. Prova o contrato usado pelo jogo
// (caminhos, cabeçalhos, corpo, respostas e erros) e o fluxo completo da carteira passando pelo cliente.
// Não substitui o teste contra o Formance de verdade: veja docs/CARTEIRA_FICHAS_COMPRADAS.md ("Testar com o Formance real").
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { startFakeFormance } from './fakeFormance.mjs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-fm-')), 'poker.db');
const { db } = await import('../db.js');
const pw = await import('../purchased/purchasedWallet.js');
const { FormanceDriver } = await import('../purchased/formanceClient.js');
const { processWebhook, signBody } = await import('../purchased/payments.js');

const tx = (ref, amount = 10, extra = {}) => ({
  reference: ref, metadata: { type: 't' },
  postings: [{ source: 'users:a:available', destination: 'tables:t:pool', asset: 'SMCHIP', amount }], ...extra,
});
const credit = (ref, amount) => ({ reference: ref, metadata: {}, postings: [{ source: 'world', destination: 'users:a:available', asset: 'SMCHIP', amount }] });

test('cria o ledger uma vez, envia reference, Idempotency-Key e postings no formato do contrato', async () => {
  const f = await startFakeFormance({ token: 'tk-teste' });
  try {
    const d = new FormanceDriver({ url: f.url, ledger: 'submundo', token: 'tk-teste' });
    await d.ensureLedger(); await d.ensureLedger();
    assert.equal(f.requests.filter((r) => r.method === 'POST' && r.path === '/v3/submundo').length, 1);
    const r = await d.post(credit('c1', 500));
    assert.equal(r.duplicate, false); assert.ok(r.id);
    const req = f.requests.find((x) => x.path === '/v3/submundo/transactions' && x.method === 'POST');
    assert.equal(req.headers['idempotency-key'], 'c1');
    assert.equal(req.headers.authorization, 'Bearer tk-teste');
    assert.equal(req.headers['content-type'], 'application/json');
    assert.deepEqual(req.body, { reference: 'c1', metadata: {}, postings: [{ source: 'world', destination: 'users:a:available', asset: 'SMCHIP', amount: 500 }] });
    assert.equal(await d.balance('users:a:available', 'SMCHIP'), 500);
    assert.equal(await d.balance('users:ninguem:available', 'SMCHIP'), 0, 'conta que nunca existiu tem saldo 0');
    assert.equal(await d.ping(), true);
  } finally { await f.close(); }
});

test('sem a credencial o Formance recusa e o cliente trata como indisponível (a operação não se perde)', async () => {
  const f = await startFakeFormance({ token: 'certo' });
  try {
    const d = new FormanceDriver({ url: f.url, ledger: 'submundo', token: 'errado' });
    await assert.rejects(d.ensureLedger(), (e) => e.kind === 'unavailable' && /auth_401/.test(e.message));
  } finally { await f.close(); }
});

test('saldo insuficiente vira "insufficient"; referência repetida vira "duplicate"; ledger some e é recriado', async () => {
  const f = await startFakeFormance();
  try {
    const d = new FormanceDriver({ url: f.url, ledger: 'submundo' });
    await d.ensureLedger();
    await assert.rejects(d.post(tx('t1', 10)), (e) => e.kind === 'insufficient');
    await d.post(credit('c1', 100));
    assert.equal((await d.post(tx('t2', 40))).duplicate, false);
    assert.equal((await d.post(tx('t2', 40))).duplicate, false, 'mesma chave: o Formance devolve o resultado original (201)');
    assert.equal(await d.balance('users:a:available', 'SMCHIP'), 60, 'a repetição com a mesma chave não aplica de novo');
    // mesma referência com outra chave de idempotência: 409 TRANSACTION_REFERENCE_CONFLICT
    f.ledgers.get('submundo').byKey.clear();
    assert.equal((await d.post(tx('t2', 40))).duplicate, true);
    assert.equal(await d.balance('users:a:available', 'SMCHIP'), 60, 'aplicou uma vez só');
    // mesma chave com conteúdo diferente nunca é aceita
    await assert.rejects(d.post(tx('t2', 41)), (e) => e.kind === 'rejected');
    // ledger apagado no servidor: cria de novo e repete
    f.ledgers.clear();
    const d2 = new FormanceDriver({ url: f.url, ledger: 'submundo' });
    assert.equal((await d2.post(credit('c9', 5))).duplicate, false);
  } finally { await f.close(); }
});

test('409 genérico (modificação concorrente) consulta a referência antes de repetir', async () => {
  const f = await startFakeFormance();
  try {
    const d = new FormanceDriver({ url: f.url, ledger: 'submundo' });
    await d.ensureLedger();
    f.faults.push('conflict409');
    // nada gravado ainda: o cliente avisa que deve repetir
    await assert.rejects(d.post(credit('c1', 5)), (e) => e.kind === 'unavailable');
    assert.equal(f.txCount('submundo'), 0);
    // já gravada (o 409 veio de uma corrida): é tratada como aplicada
    await d.post(credit('c2', 5));
    f.faults.push('conflict409');
    const r = await d.post(credit('c2', 5));
    assert.equal(r.duplicate, true);
    assert.equal(f.txCount('submundo'), 1);
  } finally { await f.close(); }
});

test('503, conexão derrubada e tempo esgotado são "unavailable"', async () => {
  const f = await startFakeFormance();
  try {
    const d = new FormanceDriver({ url: f.url, ledger: 'submundo', timeoutMs: 300 });
    await d.ensureLedger();
    f.faults.push('http503');
    await assert.rejects(d.post(credit('c1', 5)), (e) => e.kind === 'unavailable');
    f.faults.push('dropBeforeApply');
    await assert.rejects(d.post(credit('c1', 5)), (e) => e.kind === 'unavailable');
    assert.equal(f.txCount('submundo'), 0);
    const off = new FormanceDriver({ url: 'http://127.0.0.1:1', ledger: 'x', timeoutMs: 300 });
    await assert.rejects(off.balance('users:a:available', 'SMCHIP'), (e) => e.kind === 'unavailable');
  } finally { await f.close(); }
});

test('pedido inválido é recusado antes de sair do servidor (endereço, valor, ativo, metadado)', async () => {
  const f = await startFakeFormance();
  try {
    const d = new FormanceDriver({ url: f.url, ledger: 'submundo' });
    const bad = [
      { reference: 'x', postings: [{ source: 'users:a b', destination: 'w', asset: 'SMCHIP', amount: 1 }] },
      { reference: 'x', postings: [{ source: 'world', destination: 'users:a', asset: 'SMCHIP', amount: 0 }] },
      { reference: 'x', postings: [{ source: 'world', destination: 'users:a', asset: 'SMCHIP', amount: 1.5 }] },
      { reference: 'x', postings: [{ source: 'world', destination: 'users:a', asset: 'smchip', amount: 1 }] },
      { reference: 'x', postings: [{ source: 'world', destination: 'users:a', asset: 'SMCHIP', amount: 1 }], metadata: { n: 5 } },
      { reference: '', postings: [{ source: 'world', destination: 'users:a', asset: 'SMCHIP', amount: 1 }] },
    ];
    for (const b of bad) await assert.rejects(d.post(b), (e) => e.kind === 'rejected');
    assert.equal(f.requests.filter((r) => r.path.endsWith('/transactions')).length, 0);
  } finally { await f.close(); }
});

test('fluxo completo pelo cliente HTTP: compra, entrada, saída com ganho, e a resposta perdida não duplica', async () => {
  const f = await startFakeFormance();
  try {
    const driver = new FormanceDriver({ url: f.url, ledger: 'submundo', timeoutMs: 500 });
    const env = { PURCHASED_WALLET: 'formance', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 's3gredo-teste' };
    pw.init({ env, driverOverride: driver });
    const mk = (n) => { const id = `fm-${n}-${Math.random().toString(16).slice(2, 6)}`; db.prepare("INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, 'x', ?)").run(id, id.slice(0, 14), Date.now()); return id; };
    const a = mk('a'); const b = mk('b');
    for (const u of [a, b]) {
      const { payment } = pw.createPurchase(u, 'pkg-exemplo');
      const raw = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: `e-${u}`, providerRef: payment.providerRef, amountCents: payment.amountCents }));
      assert.equal((await processWebhook(raw, signBody(raw, env.PAYMENTS_WEBHOOK_SECRET))).body.credited, true);
    }
    // a compra foi gravada com fichas (SMCHIP) e valor cobrado em centavos (BRL/2) na MESMA transação
    const purchase = f.ledgers.get('submundo').txs.find((t) => t.reference.startsWith('purchase:'));
    assert.deepEqual(purchase.postings.map((p) => [p.asset, p.amount]), [['SMCHIP', 10000], ['BRL/2', 1000]]);
    assert.equal(purchase.metadata.chargeCents, '1000'); assert.equal(purchase.metadata.currency, 'BRL');
    assert.ok(purchase.metadata.paymentId && purchase.metadata.providerRef);

    assert.equal(await pw.buyIn({ userId: a, lobbyId: 'mesa-1', seat: 1, amount: 2000 }), 'ok');
    assert.equal(await pw.buyIn({ userId: b, lobbyId: 'mesa-1', seat: 2, amount: 2000 }), 'ok');
    const bi = f.ledgers.get('submundo').txs.find((t) => t.reference.startsWith('buyin:'));
    assert.equal(bi.metadata.userId, a); assert.equal(bi.metadata.seat, '1'); assert.equal(bi.metadata.lobbyId, 'mesa-1');
    assert.equal(bi.postings[0].destination, 'tables:mesa-1:pool');

    // a resposta da saída do A se perde depois de o Formance aplicar: o reenvio não duplica
    f.faults.push('dropAfterApply');
    assert.equal(pw.closeStake(a, 3000, 'cash_out'), 3000);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(await driver.balance('users:' + a + ':available', 'SMCHIP'), 8000 + 3000, 'já aplicado no livro');
    assert.equal(pw.listStatement(a)[0].status, 'processing', 'a resposta se perdeu: ainda "processando" para o jogador');
    await pw.reconcile(); await pw.reconcile();
    assert.equal(pw.listStatement(a)[0].status, 'completed');
    assert.equal(await driver.balance('users:' + a + ':available', 'SMCHIP'), 11000);
    assert.equal(f.txCount('submundo'), 2 + 2 + 1, 'duas compras, duas entradas, uma saída');
    const co = f.ledgers.get('submundo').txs.find((t) => t.reference.startsWith('cashout:'));
    assert.deepEqual([co.metadata.buyIn, co.metadata.finalStack, co.metadata.net], ['2000', '3000', '1000']);

    pw.closeStake(b, 1000, 'cash_out'); await new Promise((r) => setTimeout(r, 120)); await pw.reconcile();
    assert.equal(f.balance('submundo', 'tables:mesa-1:pool', 'SMCHIP'), 0);
    assert.equal(await driver.balance('users:' + b + ':available', 'SMCHIP'), 8000 + 1000);
  } finally { pw.init({ env: {} }); await f.close(); }
});
