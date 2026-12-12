// backend/purchased/purchasedWallet.js — carteira de FICHAS COMPRADAS.
//
// O saldo vive no livro-razão (Formance). O SQLite guarda só o que o jogo precisa para não perder nem duplicar nada:
//   purchased_ops        diário de operações: cada uma tem uma referência única e o corpo exato que vai ao Formance
//   purchased_stakes     reserva ativa do jogador (uma por jogador, em qualquer carteira) com a pilha da última mão
//   purchased_statement  extrato mostrado ao jogador
//   payments             cobranças e seus eventos
//
// Regra de ouro: primeiro grava a operação (SQLite, atômico), depois envia ao Formance com a MESMA referência.
// Se a rede cair ou o servidor reiniciar no meio, a operação continua pendente e é reenviada; como a referência é única,
// o Formance aplica uma única vez. Nada é devolvido duas vezes.
//
// Contas no Formance (ativo SMCHIP, quantidades inteiras; BRL/2 em centavos):
//   world                      origem de toda ficha criada por compra confirmada
//   users:<id>:available       saldo disponível do jogador
//   tables:<mesa>:pool         fichas de todos os jogadores sentados na mesa (entradas entram, pilhas finais saem)
//   treasury:brl:received      valor cobrado, em centavos, na mesma transação do crédito
//   house:rake                 taxa da casa nas mesas (sai da conta da mesa a cada mão com taxa)
//   house:fees                 taxa da casa nas inscrições de torneio (sai da conta do torneio na liquidação)
//   withdrawals:<id>:hold      fichas separadas para um saque; pago o Pix, voltam para world (saem de circulação)
import crypto from 'node:crypto';
import * as asaas from './asaas.js';
import { db } from '../db.js';
import { readConfig, purchasedEnabled, CHIP_ASSET, CASH_ASSET } from './config.js';
import { FormanceDriver } from './formanceClient.js';
import { LocalLedgerDriver } from './localLedger.js';
import { LedgerError, acct } from './ledgerDriver.js';
import * as packagesDb from '../packages.js';

let cfg = readConfig();
let driver = null;
let timer = null;
let reconciling = false;
const inflight = new Set();
const log = (...a) => console.log('[fichas-compradas]', ...a);

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sem transação */ } throw e; }
}
const now = () => Date.now();
const json = (o) => JSON.stringify(o);

// ---------------------------------------------------------------- inicialização

/** Liga o recurso conforme o ambiente. `driverOverride` é usado nos testes. */
export function init({ env = process.env, driverOverride = null } = {}) {
  cfg = readConfig(env);
  if (timer) { clearInterval(timer); timer = null; }
  driver = null;
  if (cfg.payments.mode === 'asaas') log(`Pix pelo Asaas ativo (${cfg.asaas.env === 'production' ? 'PRODUÇÃO: dinheiro real' : 'ambiente de teste do Asaas'}).`);
  if (cfg.payments.asaasProblem === 'missing_keys') log('PAYMENTS_MODE=asaas ignorado: faltam ASAAS_API_KEY e ASAAS_WEBHOOK_TOKEN (32+ caracteres).');
  if (cfg.payments.asaasProblem === 'real_money_not_confirmed') log('ASAAS_ENV=production ignorado: confirme com PAYMENTS_REAL_MONEY=yes para cobrar dinheiro real.');
  if (cfg.payments.sandboxBlockedInProduction) log('PAYMENTS_MODE=sandbox ignorado em produção (defina PAYMENTS_SANDBOX_IN_PRODUCTION=yes para permitir).');
  if (cfg.payments.liveRequested) log('PAYMENTS_MODE=live não existe nesta versão: compra real segue desligada.');
  if (!purchasedEnabled(cfg)) return { enabled: false };
  driver = driverOverride
    || (cfg.driver === 'formance' ? new FormanceDriver(cfg.formance) : new LocalLedgerDriver());
  if (cfg.driver === 'local' && cfg.production) log('AVISO: PURCHASED_WALLET=local usa um livro simulado no SQLite. Use "formance" para o livro oficial.');
  driver.ensureLedger().catch((e) => log('Formance indisponível na partida; seguirei tentando:', e.message));
  timer = setInterval(() => { reconcile().catch((e) => log('reconcile:', e.message)); }, cfg.reconcileMs);
  timer.unref?.();
  return { enabled: true, driver: driver.name };
}

export const enabled = () => !!driver;
/** Driver do livro-razão em uso (conferência automática). null se desligado. */
export const ledgerDriver = () => driver;
export const settings = () => cfg;
/** Pacotes ativos cadastrados no painel, na ordem de exibição. */
export const packages = () => packagesDb.listActive().map((p) => ({ id: p.id, name: p.name, chips: p.chips, cents: p.priceCents }));
export const purchasesOpen = () => !!driver && cfg.payments.mode !== 'disabled';
export const paymentsMode = () => (driver ? cfg.payments.mode : 'disabled');
export const asaasConfig = () => cfg.asaas;

export function shutdown() { if (timer) { clearInterval(timer); timer = null; } }

// ---------------------------------------------------------------- extrato e saldo

function statement(userId, { kind, chips, status, ref, lobbyId = null, lobbyName = null, detail = null, cents = null }) {
  db.prepare(`INSERT INTO purchased_statement (user_id, kind, chips, status, ref, lobby_id, lobby_name, detail, amount_cents, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, kind, chips, status, ref, lobbyId, lobbyName, detail ? json(detail) : null, cents, now(), now());
}
const setStatement = (ref, status, detailPatch = null) => {
  const row = db.prepare('SELECT detail FROM purchased_statement WHERE ref = ?').get(ref);
  const detail = detailPatch ? json({ ...(row?.detail ? JSON.parse(row.detail) : {}), ...detailPatch }) : row?.detail ?? null;
  db.prepare('UPDATE purchased_statement SET status = ?, detail = ?, updated_at = ? WHERE ref = ?').run(status, detail, now(), ref);
};

export function listStatement(userId, limit = 100) {
  limit = Math.min(Math.max(Math.floor(limit) || 100, 1), 300);
  return db.prepare(`SELECT id, kind, chips, status, lobby_id AS lobbyId, lobby_name AS lobbyName, detail, amount_cents AS cents, created_at AS at
                     FROM purchased_statement WHERE user_id = ? ORDER BY id DESC LIMIT ?`)
    .all(userId, limit).map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
}

export const getInPlay = (userId) =>
  Number(db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM purchased_stakes WHERE user_id = ?').get(userId)?.n) || 0;

/** Saldo disponível lido no livro-razão. Lança LedgerError('unavailable') se o serviço não responder. */
export async function getAvailable(userId) {
  if (!driver) return 0;
  return driver.balance(acct.available(userId), CHIP_ASSET);
}

/** Resumo para a tela. Se o Formance não responder, devolve available: null (a carteira de treino segue normal). */
export async function summary(userId) {
  const base = { enabled: !!driver, purchasesOpen: purchasesOpen(), paymentsMode: paymentsMode(), paymentsTest: paymentsMode() === 'sandbox' || (paymentsMode() === 'asaas' && cfg.asaas.env === 'sandbox'), inPlay: getInPlay(userId), available: 0, total: 0, unavailable: false };
  if (!driver) return base;
  try {
    const available = await getAvailable(userId);
    return { ...base, available, total: available + base.inPlay };
  } catch (e) {
    if (e instanceof LedgerError) return { ...base, available: null, total: null, unavailable: true };
    throw e;
  }
}

// ---------------------------------------------------------------- envio ao livro-razão

/** Outros módulos (saque) tratam os próprios tipos de operação. Os efeitos rodam dentro da mesma transação. */
const opHandlers = new Map();
export function registerOpHandler(kind, { posted, rejected }) { opHandlers.set(kind, { posted, rejected }); }

/** Efeitos locais quando o Formance confirma (ou já tinha) a operação. Roda uma única vez por operação. */
function onPosted(op, txId) {
  let followUp = false;
  tx(() => {
    const r = db.prepare("UPDATE purchased_ops SET status = 'posted', posted_at = ?, ledger_tx = ?, last_error = NULL WHERE id = ? AND status = 'pending'")
      .run(now(), txId || null, op.id);
    if (Number(r.changes) !== 1) return; // outra chamada já finalizou
    if (opHandlers.has(op.kind)) { opHandlers.get(op.kind).posted?.(op); return; }
    if (op.kind === 'purchase') {
      const pid = op.ref.slice('purchase:'.length);
      db.prepare("UPDATE payments SET status = 'credited', credited_at = ? WHERE id = ? AND status = 'paid'").run(now(), pid);
      setStatement(op.ref, 'completed');
    } else if (op.kind === 'buy_in') {
      const stakeId = op.ref.slice('buyin:'.length);
      const st = db.prepare('SELECT * FROM purchased_stakes WHERE id = ?').get(stakeId);
      setStatement(op.ref, 'completed');
      if (!st) return;
      if (st.status === 'abandoned') { closeStakeTx(st, st.amount, 'refund'); followUp = true; } // ninguém sentou: as fichas voltam
      else db.prepare("UPDATE purchased_stakes SET status = 'active', updated_at = ? WHERE id = ?").run(now(), stakeId);
    } else if (op.kind === 'cash_out') {
      setStatement(op.ref, 'completed');
    } else if (op.kind === 'tournament_fee') {
      const m = JSON.parse(op.payload).metadata;
      setStatement(op.ref, 'completed');
      const r2 = db.prepare("UPDATE tournament_entries SET fee_status = 'charged' WHERE tournament_id = ? AND user_id = ? AND round = ? AND fee_status = 'charging'")
        .run(m.tournamentId, m.userId, Number(m.round));
      if (Number(r2.changes) === 1) {
        // Torneio cancelado enquanto a cobrança estava pendente: a inscrição foi cobrada, então volta na hora (uma única vez).
        const t = db.prepare('SELECT name, status FROM tournaments WHERE id = ?').get(m.tournamentId);
        if (!t || t.status === 'cancelled') {
          const e = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(m.tournamentId, m.userId);
          if (e && refundEntryTx(e, t?.name || '', 'tournament_cancelled')) followUp = true;
        }
      }
    } else if (op.kind === 'rake' || op.kind === 'tournament_house') {
      db.prepare("UPDATE house_revenue SET status = 'posted' WHERE ref = ?").run(op.ref);
    } else if (op.kind === 'tournament_prize') {
      setStatement(op.ref, 'completed');
    } else if (op.kind === 'tournament_refund') {
      const m = JSON.parse(op.payload).metadata;
      setStatement(op.ref, 'completed');
      db.prepare("UPDATE tournament_entries SET fee_status = 'refunded' WHERE tournament_id = ? AND user_id = ? AND round = ? AND fee_status = 'refunding'")
        .run(m.tournamentId, m.userId, Number(m.round));
    }
  });
  if (followUp) setImmediate(() => { reconcile().catch(() => {}); });
}

/** A operação foi recusada de vez (ex.: saldo insuficiente). */
function onRejected(op, reason) {
  tx(() => {
    const r = db.prepare("UPDATE purchased_ops SET status = 'rejected', last_error = ? WHERE id = ? AND status = 'pending'").run(reason, op.id);
    if (Number(r.changes) !== 1) return;
    if (opHandlers.has(op.kind)) { opHandlers.get(op.kind).rejected?.(op, reason); return; }
    if (op.kind === 'purchase') {
      db.prepare("UPDATE payments SET status = 'failed', fail_reason = ? WHERE id = ?").run(reason, op.ref.slice('purchase:'.length));
      setStatement(op.ref, 'failed', { reason });
    } else if (op.kind === 'buy_in') {
      db.prepare('DELETE FROM purchased_stakes WHERE id = ?').run(op.ref.slice('buyin:'.length));
      setStatement(op.ref, 'failed', { reason });
    } else if (op.kind === 'tournament_fee') {
      // Cobrança recusada (ex.: saldo insuficiente): a inscrição não vale. Se era uma nova inscrição após devolução, volta ao estado anterior.
      const m = JSON.parse(op.payload).metadata;
      const round = Number(m.round);
      db.prepare("DELETE FROM tournament_entries WHERE tournament_id = ? AND user_id = ? AND round = ? AND fee_status = 'charging'").run(m.tournamentId, m.userId, round);
      setStatement(op.ref, 'failed', { reason });
    } else if (op.kind === 'rake' || op.kind === 'tournament_house') {
      db.prepare("UPDATE house_revenue SET status = 'failed' WHERE ref = ?").run(op.ref);
      console.error(`[fichas-compradas] ATENÇÃO: taxa ${op.ref} recusada (${reason}). Conferir no livro-razão.`);
    } else {
      setStatement(op.ref, 'failed', { reason });
      console.error(`[fichas-compradas] ATENÇÃO: operação ${op.ref} recusada (${reason}). Conferir no livro-razão.`);
    }
  });
}

/**
 * Envia uma operação pendente ao livro-razão. Devolve 'posted' | 'rejected' | 'unavailable' | 'busy'.
 * Seguro de repetir: mesma referência, mesmo corpo.
 */
export async function postOp(op) {
  if (!driver) return 'unavailable';
  if (inflight.has(op.ref)) return 'busy';
  inflight.add(op.ref);
  try {
    db.prepare('UPDATE purchased_ops SET attempts = attempts + 1 WHERE id = ?').run(op.id);
    const r = await driver.post(JSON.parse(op.payload));
    onPosted(op, r.id);
    return 'posted';
  } catch (e) {
    if (!(e instanceof LedgerError)) throw e;
    if (e.kind === 'unavailable') {
      db.prepare('UPDATE purchased_ops SET last_error = ? WHERE id = ?').run(e.message.slice(0, 200), op.id);
      return 'unavailable';
    }
    onRejected(op, e.kind === 'insufficient' ? 'insufficient_funds' : e.message.slice(0, 120));
    return 'rejected';
  } finally { inflight.delete(op.ref); }
}

const opByRef = (ref) => db.prepare('SELECT * FROM purchased_ops WHERE ref = ?').get(ref);

function newOp(kind, userId, ref, payload) {
  db.prepare('INSERT INTO purchased_ops (ref, kind, user_id, status, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(ref, kind, userId, 'pending', json(payload), now());
  return opByRef(ref);
}

/** Reenvia tudo o que ficou pendente (rede caiu, servidor reiniciou). */
export async function reconcile() {
  if (!driver || reconciling) return 0;
  reconciling = true;
  try {
    // cobranças que ninguém pagou em 24 h
    const stale = db.prepare("SELECT id, user_id FROM payments WHERE status = 'pending' AND created_at < ?").all(now() - 24 * 3600_000);
    for (const p of stale) {
      tx(() => {
        db.prepare("UPDATE payments SET status = 'failed', fail_reason = 'expired' WHERE id = ? AND status = 'pending'").run(p.id);
        setStatement(`purchase:${p.id}`, 'failed', { reason: 'expired' });
      });
    }
    const ops = db.prepare("SELECT * FROM purchased_ops WHERE status = 'pending' ORDER BY id LIMIT 100").all();
    let done = 0;
    for (const op of ops) { if ((await postOp(op)) === 'posted') done++; }
    return done;
  } finally { reconciling = false; }
}

// ---------------------------------------------------------------- compra de fichas

const trainingSeated = (userId) => !!db.prepare('SELECT 1 FROM table_stakes WHERE user_id = ?').get(userId);

/** Pacote confirmado pelo jogador (mesmo preço e quantidade da tela) e limite de cobranças em aberto. */
function preparePurchase(userId, packageId, expect) {
  const found = packagesDb.getById(packageId);
  if (!found || !found.active) return { error: 'invalid_package' };
  // O jogador confirmou um preço e uma quantidade na tela: se o pacote mudou nesse intervalo, recusa e pede nova confirmação.
  if (expect && ((expect.chips !== undefined && Number(expect.chips) !== found.chips) || (expect.cents !== undefined && Number(expect.cents) !== found.priceCents))) return { error: 'package_changed' };
  const pending = Number(db.prepare("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'pending'").get(userId).n);
  if (pending >= 5) return { error: 'too_many_pending' };
  return { pkg: { id: found.id, name: found.name, chips: found.chips, cents: found.priceCents } };
}

/** Cria a cobrança no provedor configurado: simulado (sandbox) ou Pix no Asaas. */
export async function startPurchase(userId, packageId, expect = null) {
  if (!driver) return { error: 'wallet_off' };
  if (cfg.payments.mode === 'asaas') return createAsaasPurchase(userId, packageId, expect);
  return createPurchase(userId, packageId, expect);
}

/** Cria a cobrança (provedor simulado). Só existe com PAYMENTS_MODE=sandbox. */
export function createPurchase(userId, packageId, expect = null) {
  if (!driver) return { error: 'wallet_off' };
  if (cfg.payments.mode !== 'sandbox') return { error: 'purchases_disabled' };
  const prep = preparePurchase(userId, packageId, expect);
  if (prep.error) return prep;
  const { pkg } = prep;
  const id = crypto.randomUUID();
  const providerRef = `sim_${crypto.randomBytes(9).toString('hex')}`;
  tx(() => {
    // Preço, quantidade e nome do pacote ficam gravados na cobrança: mudar o pacote depois não altera esta cobrança.
    db.prepare(`INSERT INTO payments (id, user_id, package_id, package_name, chips, amount_cents, currency, provider, provider_ref, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'BRL', 'simulated', ?, 'pending', ?)`)
      .run(id, userId, pkg.id, pkg.name, pkg.chips, pkg.cents, providerRef, now());
    statement(userId, { kind: 'purchase', chips: pkg.chips, status: 'pending', ref: `purchase:${id}`, cents: pkg.cents, detail: { packageId: pkg.id, packageName: pkg.name } });
  });
  return { payment: { id, providerRef, status: 'pending', packageName: pkg.name, chips: pkg.chips, amountCents: pkg.cents, currency: 'BRL', provider: 'simulated' } };
}

/** Pix pelo Asaas: cliente (nome + CPF do cadastro) → cobrança → QR Code. A cobrança local nasce antes da chamada. */
async function createAsaasPurchase(userId, packageId, expect) {
  const prep = preparePurchase(userId, packageId, expect);
  if (prep.error) return prep;
  const { pkg } = prep;
  const idn = db.prepare('SELECT full_name, cpf FROM user_identity WHERE user_id = ?').get(userId);
  if (!idn?.cpf || !idn?.full_name) return { error: 'identity_required' };
  const api = asaas.client(cfg.asaas);
  const env = cfg.asaas.env;
  let customer = db.prepare('SELECT customer_id FROM asaas_customers WHERE user_id = ? AND env = ?').get(userId, env)?.customer_id;
  try {
    if (!customer) {
      const email = db.prepare('SELECT email FROM users WHERE id = ?').get(userId)?.email || undefined;
      const c = await api.createCustomer({ name: idn.full_name, cpfCnpj: idn.cpf, email, externalReference: userId });
      customer = c.id;
      db.prepare('INSERT OR REPLACE INTO asaas_customers (user_id, env, customer_id, created_at) VALUES (?, ?, ?, ?)').run(userId, env, customer, now());
    }
  } catch (e) {
    log(`Asaas: não foi possível cadastrar o cliente (${e.message}).`);
    return { error: 'provider_unavailable' };
  }
  const id = crypto.randomUUID();
  tx(() => {
    db.prepare(`INSERT INTO payments (id, user_id, package_id, package_name, chips, amount_cents, currency, provider, provider_ref, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'BRL', 'asaas', ?, 'pending', ?)`)
      .run(id, userId, pkg.id, pkg.name, pkg.chips, pkg.cents, `asaas_pending:${id}`, now());
    statement(userId, { kind: 'purchase', chips: pkg.chips, status: 'pending', ref: `purchase:${id}`, cents: pkg.cents, detail: { packageId: pkg.id, packageName: pkg.name } });
  });
  let charge;
  try {
    charge = await api.createPixPayment({ customer, value: asaas.toReais(pkg.cents), dueDate: asaas.todaySaoPaulo(), description: `${pkg.name} — Submundo Poker`, externalReference: id });
  } catch (e) {
    log(`Asaas: cobrança não criada (${e.message}).`);
    tx(() => {
      db.prepare("UPDATE payments SET status = 'failed', fail_reason = 'provider_error' WHERE id = ? AND status = 'pending'").run(id);
      setStatement(`purchase:${id}`, 'failed', { reason: 'provider_error' });
    });
    return { error: 'provider_unavailable' };
  }
  try {
    db.prepare('UPDATE payments SET provider_ref = ?, invoice_url = ? WHERE id = ?').run(String(charge.id), charge.invoiceUrl || null, id);
  } catch (e) {
    // a mesma cobrança do Asaas já pertence a outra compra: não arrisca creditar duas vezes
    log(`Asaas: cobrança ${charge.id} repetida (${e.message}).`);
    tx(() => {
      db.prepare("UPDATE payments SET status = 'failed', fail_reason = 'provider_error' WHERE id = ? AND status = 'pending'").run(id);
      setStatement(`purchase:${id}`, 'failed', { reason: 'provider_error' });
    });
    return { error: 'provider_unavailable' };
  }
  const pix = await loadPix(id, String(charge.id));
  return { payment: { id, providerRef: String(charge.id), status: 'pending', packageName: pkg.name, chips: pkg.chips, amountCents: pkg.cents, currency: 'BRL', provider: 'asaas', pix } };
}

/** Busca o QR Code do Pix no Asaas e guarda o copia e cola (a imagem volta só para a tela). */
async function loadPix(paymentId, providerRef) {
  try {
    const qr = await asaas.client(cfg.asaas).pixQrCode(providerRef);
    db.prepare('UPDATE payments SET pix_payload = ?, pix_expires_at = ? WHERE id = ?').run(qr.payload || null, qr.expirationDate || null, paymentId);
    return { payload: qr.payload || null, image: qr.encodedImage || null, expiresAt: qr.expirationDate || null };
  } catch (e) {
    log(`Asaas: QR Code ainda indisponível (${e.message}).`);
    return null;
  }
}

/** Situação da cobrança para a tela do jogador; traz o QR Code de novo se ele ainda não tinha vindo. */
export async function purchaseStatus(userId, paymentId, { withQr = false } = {}) {
  const p = db.prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?').get(String(paymentId), userId);
  if (!p) return { error: 'not_found' };
  let pix = p.pix_payload ? { payload: p.pix_payload, image: null, expiresAt: p.pix_expires_at } : null;
  if (p.provider === 'asaas' && p.status === 'pending' && !p.provider_ref.startsWith('asaas_pending:') && (!pix || withQr)) {
    pix = (await loadPix(p.id, p.provider_ref)) || pix;
  }
  return { payment: { id: p.id, status: p.status, chips: p.chips, amountCents: p.amount_cents, provider: p.provider, failReason: p.fail_reason, pix: p.status === 'pending' ? pix : null } };
}

/** Cobranças Pix do Asaas ainda em aberto (para conferir se o aviso do webhook se perdeu). */
export function pendingAsaasPayments(olderThanMs = 60_000) {
  return db.prepare("SELECT id, provider_ref FROM payments WHERE provider = 'asaas' AND status = 'pending' AND provider_ref NOT LIKE 'asaas_pending:%' AND created_at < ? ORDER BY created_at LIMIT 50")
    .all(now() - olderThanMs);
}

export function paymentByProviderRef(provider, providerRef) {
  return db.prepare('SELECT * FROM payments WHERE provider = ? AND provider_ref = ?').get(String(provider), String(providerRef)) || null;
}

export function paymentOf(userId, paymentId) {
  return db.prepare('SELECT id, user_id, provider_ref AS providerRef, chips, amount_cents AS amountCents, status FROM payments WHERE id = ? AND user_id = ?').get(String(paymentId), userId) || null;
}

/**
 * Notificação do provedor (já com a assinatura conferida pela rota). Credita as fichas UMA vez:
 *  - evento repetido (mesmo event_id) → ignorado;
 *  - cobrança já paga/creditada (mesmo com outro event_id) → ignorada;
 *  - a operação de crédito tem referência única (purchase:<cobrança>), no SQLite e no Formance.
 */
export async function handleProviderEvent({ provider, eventId, providerRef, status, amountCents }) {
  if (!driver) return { error: 'wallet_off' };
  if (!eventId || !providerRef) return { error: 'invalid_event' };
  const out = tx(() => {
    if (db.prepare('SELECT 1 FROM payment_events WHERE event_id = ?').get(String(eventId))) return { duplicate: true };
    const p = db.prepare('SELECT * FROM payments WHERE provider_ref = ? AND provider = ?').get(String(providerRef), String(provider));
    db.prepare('INSERT INTO payment_events (event_id, provider, payment_id, received_at, outcome) VALUES (?, ?, ?, ?, ?)')
      .run(String(eventId), String(provider), p?.id ?? null, now(), p ? 'received' : 'unknown_payment');
    if (!p) return { error: 'unknown_payment' };
    if (p.status !== 'pending') return { duplicate: true, status: p.status };
    if (status !== 'paid') {
      db.prepare("UPDATE payments SET status = 'failed', fail_reason = ? WHERE id = ?").run(String(status).slice(0, 40), p.id);
      setStatement(`purchase:${p.id}`, 'failed', { reason: String(status).slice(0, 40) });
      return { ok: true, credited: false };
    }
    if (Number(amountCents) !== p.amount_cents) {
      db.prepare("UPDATE payments SET status = 'failed', fail_reason = 'amount_mismatch' WHERE id = ?").run(p.id);
      setStatement(`purchase:${p.id}`, 'failed', { reason: 'amount_mismatch' });
      return { error: 'amount_mismatch' };
    }
    db.prepare("UPDATE payments SET status = 'paid', paid_at = ? WHERE id = ?").run(now(), p.id);
    const op = newOp('purchase', p.user_id, `purchase:${p.id}`, {
      reference: `purchase:${p.id}`,
      postings: [
        { source: acct.world, destination: acct.available(p.user_id), asset: CHIP_ASSET, amount: p.chips },
        { source: acct.world, destination: acct.cashReceived, asset: CASH_ASSET, amount: p.amount_cents },
      ],
      metadata: { type: 'purchase', paymentId: p.id, provider: p.provider, providerRef: p.provider_ref, userId: p.user_id,
        packageId: p.package_id, packageName: p.package_name || '', chips: String(p.chips), chargeCents: String(p.amount_cents), currency: p.currency },
    });
    setStatement(op.ref, 'processing');
    return { ok: true, op };
  });
  if (out.op) {
    const r = await postOp(out.op).catch(() => 'unavailable');
    return { ok: true, credited: r === 'posted', pending: r !== 'posted' };
  }
  return out;
}

// ---------------------------------------------------------------- mesa: reserva e liquidação

/**
 * Entrada na mesa: move as fichas do saldo disponível para a conta da mesa.
 * Devolve 'ok' | 'insufficient' | 'rejected' | 'already_seated' | 'unavailable' | 'wallet_off'.
 */
export async function buyIn({ userId, lobbyId, lobbyName = '', seat = null, amount }) {
  if (!driver) return 'wallet_off';
  amount = Math.floor(amount);
  if (!(amount > 0)) return 'insufficient';
  const stakeId = crypto.randomUUID();
  const ref = `buyin:${stakeId}`;
  const op = tx(() => {
    if (trainingSeated(userId) || db.prepare('SELECT 1 FROM purchased_stakes WHERE user_id = ?').get(userId)) return null;
    db.prepare(`INSERT INTO purchased_stakes (id, user_id, lobby_id, lobby_name, seat, amount, stack, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'reserving', ?, ?)`).run(stakeId, userId, lobbyId, lobbyName, seat, amount, amount, now(), now());
    const o = newOp('buy_in', userId, ref, {
      reference: ref,
      postings: [{ source: acct.available(userId), destination: acct.pool(lobbyId), asset: CHIP_ASSET, amount }],
      metadata: { type: 'buy_in', userId, lobbyId, seat: String(seat ?? ''), stakeId, buyIn: String(amount) },
    });
    statement(userId, { kind: 'buy_in', chips: -amount, status: 'processing', ref, lobbyId, lobbyName, detail: { seat, reserved: amount } });
    return o;
  });
  if (!op) return 'already_seated';
  const r = await postOp(op).catch(() => 'unavailable');
  if (r === 'posted') return 'ok';
  if (r === 'rejected') return opByRef(ref)?.last_error === 'insufficient_funds' ? 'insufficient' : 'rejected';
  // Resultado desconhecido (rede caiu): ninguém vai sentar com esta reserva. Marca como abandonada; quando o
  // livro-razão confirmar, as fichas voltam sozinhas para o saldo (ou a reserva some se foi recusada).
  db.prepare("UPDATE purchased_stakes SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'reserving'").run(now(), stakeId);
  return 'unavailable';
}

export const stakeOf = (userId) => db.prepare('SELECT * FROM purchased_stakes WHERE user_id = ?').get(userId) || null;

/** Fecha a reserva e cria a operação de saída (dentro de uma transação já aberta). Devolve o valor a devolver. */
function closeStakeTx(st, finalAmount, reason) {
  db.prepare('DELETE FROM purchased_stakes WHERE id = ?').run(st.id);
  const amount = Number.isFinite(finalAmount) ? Math.max(0, Math.floor(finalAmount)) : 0;
  const ref = `cashout:${st.id}`;
  const detail = { buyIn: st.amount, finalStack: amount, net: amount - st.amount, reason, seat: st.seat };
  if (amount > 0) {
    newOp('cash_out', st.user_id, ref, {
      reference: ref,
      postings: [{ source: acct.pool(st.lobby_id), destination: acct.available(st.user_id), asset: CHIP_ASSET, amount }],
      metadata: { type: 'cash_out', userId: st.user_id, lobbyId: st.lobby_id, seat: String(st.seat ?? ''), stakeId: st.id,
        buyIn: String(st.amount), finalStack: String(amount), net: String(amount - st.amount), reason },
    });
    statement(st.user_id, { kind: 'cash_out', chips: amount, status: 'processing', ref, lobbyId: st.lobby_id, lobbyName: st.lobby_name, detail });
  } else {
    // saiu sem nada: nada a mover no livro-razão (a perda ficou com quem ganhou as fichas na mesa)
    statement(st.user_id, { kind: 'cash_out', chips: 0, status: 'completed', ref, lobbyId: st.lobby_id, lobbyName: st.lobby_name, detail });
  }
  return amount;
}

/**
 * Saída da mesa: liquida a pilha final (maior ou menor que a entrada). Idempotente: sem reserva, não faz nada.
 * Síncrono para os chamadores atuais; o envio ao livro-razão segue em segundo plano e é repetido se falhar.
 */
export function closeStake(userId, finalAmount, reason = 'cash_out') {
  if (!driver) return 0;
  let amount = 0; let created = null;
  tx(() => {
    const st = db.prepare('SELECT * FROM purchased_stakes WHERE user_id = ?').get(userId);
    if (!st) return;
    if (st.status !== 'active') {
      // A entrada ainda não foi confirmada no livro-razão: não dá para liquidar. Quando confirmar, as fichas voltam.
      db.prepare("UPDATE purchased_stakes SET status = 'abandoned', updated_at = ? WHERE id = ?").run(now(), st.id);
      return;
    }
    amount = closeStakeTx(st, finalAmount, reason);
    created = amount > 0 ? opByRef(`cashout:${st.id}`) : null;
  });
  if (created) setImmediate(() => { postOp(created).catch(() => {}); });
  return amount;
}

/** O assento não saiu (sentar foi recusado): devolve a entrada inteira. */
export const refundStake = (userId, reason = 'refund') => {
  const st = stakeOf(userId);
  return st ? closeStake(userId, st.amount, reason) : 0;
};

/** Jogador ficou sem fichas: a reserva acaba sem devolução. */
export const bustStake = (userId) => closeStake(userId, 0, 'bust');

/** Fim de mão: guarda a pilha confirmada de cada jogador sentado (base da devolução se o servidor cair). */
export function checkpoint(players) {
  if (!driver) return;
  const up = db.prepare("UPDATE purchased_stakes SET stack = ?, updated_at = ? WHERE user_id = ? AND status = 'active'");
  for (const p of players) {
    if (p.isSpectator || !Number.isFinite(p.chips)) continue;
    up.run(Math.max(0, Math.floor(p.chips)), now(), p.id);
  }
}

/**
 * Ao iniciar o servidor nenhuma mesa está aberta: toda reserva ativa devolve a pilha da última mão (uma única vez).
 * Reservas sem confirmação seguem o caminho de "abandonada". Depois reenvia o que estiver pendente.
 */
export function recoverAtBoot() {
  if (!driver) return { stakes: 0 };
  let n = 0;
  tx(() => {
    for (const st of db.prepare('SELECT * FROM purchased_stakes').all()) {
      if (st.status === 'active') { closeStakeTx(st, st.stack, 'restart'); n++; }
      else db.prepare("UPDATE purchased_stakes SET status = 'abandoned', updated_at = ? WHERE id = ?").run(now(), st.id);
    }
  });
  setImmediate(() => { reconcile().catch((e) => log('reconcile:', e.message)); });
  return { stakes: n };
}

// ---------------------------------------------------------------- inscrição em torneio (fichas compradas)

export const feeRef = (tournamentId, userId, round) => `tfee:${tournamentId}:${userId}:${round}`;
export const refundRef = (tournamentId, userId, round) => `trefund:${tournamentId}:${userId}:${round}`;

/**
 * Cobrança da inscrição: tira do saldo disponível e guarda na conta do torneio.
 * Chamar DENTRO da transação que cria a inscrição; depois da confirmação do SQLite, enviar com postOp(op).
 * A referência leva o número da rodada: inscrever de novo depois de uma devolução gera outra referência.
 */
export function chargeEntryTx({ userId, tournamentId, tournamentName = '', amount, round = 1 }) {
  const ref = feeRef(tournamentId, userId, round);
  const op = newOp('tournament_fee', userId, ref, {
    reference: ref,
    postings: [{ source: acct.available(userId), destination: acct.tournamentEntries(tournamentId), asset: CHIP_ASSET, amount }],
    metadata: { type: 'tournament_fee', userId, tournamentId, round: String(round), fee: String(amount) },
  });
  statement(userId, { kind: 'tournament_fee', chips: -amount, status: 'processing', ref, lobbyId: tournamentId, lobbyName: tournamentName, detail: { tournamentId, fee: amount } });
  return op;
}

/**
 * Devolução da inscrição para o saldo de origem. Só age se a inscrição está "charged" (a troca de estado é o que garante
 * a devolução única); devolve a operação criada ou null. Chamar dentro de uma transação aberta.
 */
export function refundEntryTx(entry, tournamentName = '', reason = 'refund') {
  const r = db.prepare("UPDATE tournament_entries SET fee_status = 'refunding' WHERE tournament_id = ? AND user_id = ? AND round = ? AND fee_status = 'charged'")
    .run(entry.tournament_id, entry.user_id, entry.round);
  if (Number(r.changes) !== 1) return null;
  const ref = refundRef(entry.tournament_id, entry.user_id, entry.round);
  const op = newOp('tournament_refund', entry.user_id, ref, {
    reference: ref,
    postings: [{ source: acct.tournamentEntries(entry.tournament_id), destination: acct.available(entry.user_id), asset: CHIP_ASSET, amount: entry.fee_amount }],
    metadata: { type: 'tournament_refund', userId: entry.user_id, tournamentId: entry.tournament_id, round: String(entry.round), fee: String(entry.fee_amount), reason },
  });
  statement(entry.user_id, { kind: 'tournament_refund', chips: entry.fee_amount, status: 'processing', ref, lobbyId: entry.tournament_id, lobbyName: tournamentName, detail: { tournamentId: entry.tournament_id, fee: entry.fee_amount, reason } });
  return op;
}

// ---------------------------------------------------------------- taxa da casa e prêmios

/**
 * Taxa de uma mão: sai da conta da mesa para house:rake. Chamar DENTRO de uma transação; a referência é única por mão,
 * então repetir (ou o servidor reiniciar no meio) nunca cobra duas vezes. Devolve a operação (enviar com sendLater).
 */
export function collectRakeTx({ lobbyId, handId, amount }) {
  const ref = `rake:${lobbyId}:${handId}`;
  if (opByRef(ref)) return null;
  return newOp('rake', 'house', ref, {
    reference: ref,
    postings: [{ source: acct.pool(lobbyId), destination: acct.houseRake, asset: CHIP_ASSET, amount }],
    metadata: { type: 'rake', lobbyId, handId, rake: String(amount) },
  });
}

/** Prêmio de torneio: da conta do torneio para o saldo do premiado. Dentro de uma transação. */
export function prizeTx({ tournamentId, tournamentName = '', userId, place, amount }) {
  const ref = `tprize:${tournamentId}:${userId}`;
  if (opByRef(ref)) return null;
  const op = newOp('tournament_prize', userId, ref, {
    reference: ref,
    postings: [{ source: acct.tournamentEntries(tournamentId), destination: acct.available(userId), asset: CHIP_ASSET, amount }],
    metadata: { type: 'tournament_prize', userId, tournamentId, place: String(place), prize: String(amount) },
  });
  statement(userId, { kind: 'tournament_prize', chips: amount, status: 'processing', ref, lobbyId: tournamentId, lobbyName: tournamentName, detail: { tournamentId, place } });
  return op;
}

/** Taxa da casa sobre as inscrições do torneio: da conta do torneio para house:fees. Dentro de uma transação. */
export function tournamentHouseTx({ tournamentId, amount }) {
  const ref = `thouse:${tournamentId}`;
  if (opByRef(ref)) return null;
  return newOp('tournament_house', 'house', ref, {
    reference: ref,
    postings: [{ source: acct.tournamentEntries(tournamentId), destination: acct.houseFees, asset: CHIP_ASSET, amount }],
    metadata: { type: 'tournament_house', tournamentId, fee: String(amount) },
  });
}

/** Saldo das contas da casa no livro-razão (relatório do painel). null se o serviço não responder. */
export async function houseBalances() {
  if (!driver) return null;
  try {
    return { rake: await driver.balance(acct.houseRake, CHIP_ASSET), fees: await driver.balance(acct.houseFees, CHIP_ASSET) };
  } catch (e) { if (e instanceof LedgerError) return null; throw e; }
}

/** Envia ao livro-razão, em segundo plano, operações criadas dentro de uma transação. */
export function sendLater(ops) {
  const list = (Array.isArray(ops) ? ops : [ops]).filter(Boolean);
  if (list.length) setImmediate(() => { for (const op of list) postOp(op).catch(() => {}); });
}
export const postNow = (op) => postOp(op).catch(() => 'unavailable');

// Peças para módulos que criam as próprias operações (saque). Sempre dentro de inTx.
export const inTx = tx;
export const createOp = (kind, userId, ref, payload) => newOp(kind, userId, ref, payload);
export const findOp = opByRef;
export const addStatement = statement;
export const updateStatement = setStatement;

// ---------------------------------------------------------------- saúde

export async function health() {
  const out = { driver: driver?.name || 'off', paymentsMode: cfg.payments.mode };
  if (!driver) return out;
  out.ledgerReachable = await driver.ping().catch(() => false);
  out.pendingOps = Number(db.prepare("SELECT COUNT(*) AS n FROM purchased_ops WHERE status = 'pending'").get().n);
  out.rejectedOps = Number(db.prepare("SELECT COUNT(*) AS n FROM purchased_ops WHERE status = 'rejected' AND kind = 'cash_out'").get().n);
  out.activeStakes = Number(db.prepare('SELECT COUNT(*) AS n FROM purchased_stakes').get().n);
  return out;
}
