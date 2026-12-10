// backend/purchased/withdrawals.js — saque de fichas compradas por Pix.
//
// Fluxo (cada passo grava antes de agir; repetir ou reiniciar no meio nunca paga duas vezes):
//   1. pedido      checa identidade, limites e saldo; separa as fichas: available → withdrawals:<id>:hold
//   2. revisão     pedidos com risco (valor alto, primeiro saque, alerta aberto, pouco jogo) esperam o dono aprovar
//   3. envio       o Pix vai ao provedor com o id do saque como chave de idempotência
//   4. pago        o provedor confirma; as fichas separadas voltam para world (saem de circulação)
//   falhou / recusado / cancelado → as fichas separadas voltam para o saldo disponível
//
// O Pix só vai para a chave CPF do próprio jogador, com cadastro conferido. Saque real continua desligado:
// só funciona com PAYOUTS_MODE=sandbox (provedor simulado) até a casa escolher e ligar um provedor de verdade.
import crypto from 'node:crypto';
import { db } from '../db.js';
import * as pw from './purchasedWallet.js';
import { acct, LedgerError } from './ledgerDriver.js';
import { CHIP_ASSET } from './config.js';
import { payoutConfig, sandboxProvider, verifyPayoutSignature, PayoutError } from './payouts.js';
import { maskCpf } from '../registration.js';
import { raiseAlert } from '../security.js';
import { notify } from '../notify.js';

const now = () => Date.now();
const DAY = 24 * 3600_000;
const log = (...a) => console.log('[saque]', ...a);
const OPEN = ['holding', 'review', 'approved', 'sending', 'sent'];

let pcfg = payoutConfig();
let provider = null;
let timer = null;

const intEnv = (env, k, d) => { const n = Math.floor(Number(env[k])); return Number.isFinite(n) && n > 0 ? n : d; };
export function limits(env = process.env) {
  return {
    chipsPerReal: intEnv(env, 'WITHDRAW_CHIPS_PER_REAL', 1000),
    minCents: intEnv(env, 'WITHDRAW_MIN_CENTS', 2000),
    dayMaxCents: intEnv(env, 'WITHDRAW_DAY_MAX_CENTS', 500_000),
    monthMaxCents: intEnv(env, 'WITHDRAW_MONTH_MAX_CENTS', 2_000_000),
    reviewAboveCents: intEnv(env, 'WITHDRAW_REVIEW_ABOVE_CENTS', 50_000),
    minHandsAuto: intEnv(env, 'WITHDRAW_MIN_HANDS_AUTO', 20),
    reviewAll: env.WITHDRAW_REVIEW_ALL === 'yes',
  };
}
let lim = limits();

export const REASON_PT = {
  above_limit: 'Valor acima do limite de aprovação automática',
  first: 'Primeiro saque da conta',
  alerts: 'Há alerta de segurança aberto com este jogador',
  low_play: 'Jogou poucas mãos nas mesas pagas',
  review_all: 'A casa revisa todos os saques',
};

/** Liga o saque conforme o ambiente. `providerOverride` é usado nos testes. */
export function init({ env = process.env, providerOverride = null } = {}) {
  pcfg = payoutConfig(env);
  lim = limits(env);
  if (timer) { clearInterval(timer); timer = null; }
  provider = null;
  if (pcfg.requested !== 'disabled' && pcfg.mode === 'disabled') {
    log(pcfg.requested === 'sandbox' ? 'PAYOUTS_MODE=sandbox ignorado em produção (defina PAYOUTS_SANDBOX_IN_PRODUCTION=yes).'
      : `PAYOUTS_MODE=${pcfg.requested} ainda não existe: saque segue desligado até o provedor ser ligado.`);
  }
  if (pcfg.mode === 'disabled' && !providerOverride) return { enabled: false };
  provider = providerOverride || sandboxProvider(pcfg, processPayoutWebhook);
  timer = setInterval(() => { tick().catch((e) => log('tick:', e.message)); }, intEnv(env, 'WITHDRAW_TICK_MS', 30_000));
  timer.unref?.();
  return { enabled: true, provider: provider.name };
}
export const enabled = () => !!provider && pw.enabled();
export function shutdown() { if (timer) { clearInterval(timer); timer = null; } }

// ---------------------------------------------------------------- leitura

const byId = (id) => db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(String(id || ''));
const reasonsOf = (w) => JSON.parse(w.review_reasons || '[]');
const view = (w) => w && ({
  id: w.id, chips: w.chips, cents: w.cents, status: w.status, pixKey: w.pix_key_masked, holderName: w.holder_name,
  reasons: reasonsOf(w).map((code) => ({ code, label: REASON_PT[code] || code })), failReason: w.fail_reason, note: w.decision_note,
  createdAt: w.created_at, updatedAt: w.updated_at, sentAt: w.sent_at, paidAt: w.paid_at,
});
const sumCents = (userId, since) => Number(db.prepare(
  "SELECT COALESCE(SUM(cents), 0) AS s FROM withdrawals WHERE user_id = ? AND created_at >= ? AND status NOT IN ('rejected','cancelled','failed')").get(userId, since).s) || 0;
const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const startOfMonth = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(1); return d.getTime(); };

/** Cadastro apto: conferido (Datavalid) e com nome e CPF guardados. O Pix vai só para a chave CPF do titular. */
function identityOf(userId) {
  const r = db.prepare('SELECT u.verification, i.full_name, i.cpf FROM users u LEFT JOIN user_identity i ON i.user_id = u.id WHERE u.id = ?').get(userId);
  if (!r) return { ok: false, reason: 'not_found' };
  if (r.verification !== 'verified' || !r.cpf || !r.full_name) return { ok: false, reason: 'identity_required' };
  return { ok: true, cpf: r.cpf, name: r.full_name, cpfMasked: maskCpf(r.cpf) };
}

export const chipsFor = (cents) => Math.ceil((cents * lim.chipsPerReal) / 100);

/** Tudo o que a tela de saque precisa. */
export async function info(userId) {
  const id = identityOf(userId);
  let available = null;
  if (pw.enabled()) { try { available = await pw.getAvailable(userId); } catch (e) { if (!(e instanceof LedgerError)) throw e; } }
  const open = db.prepare(`SELECT * FROM withdrawals WHERE user_id = ? AND status IN (${OPEN.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 1`).get(userId, ...OPEN);
  return {
    enabled: enabled(), mode: provider ? pcfg.mode : 'disabled',
    chipsPerReal: lim.chipsPerReal, minCents: lim.minCents,
    dayMaxCents: lim.dayMaxCents, dayUsedCents: sumCents(userId, startOfDay()),
    monthMaxCents: lim.monthMaxCents, monthUsedCents: sumCents(userId, startOfMonth()),
    reviewAboveCents: lim.reviewAboveCents,
    available, availableCents: available == null ? null : Math.floor((available * 100) / lim.chipsPerReal),
    identity: id.ok ? { ok: true, name: id.name, pixKey: id.cpfMasked } : { ok: false, reason: id.reason },
    open: view(open),
    recent: db.prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 10').all(userId).map(view),
  };
}

/** Por que este saque precisa de revisão humana (lista vazia = aprovação automática). */
export function reviewReasons(userId, cents) {
  const out = [];
  if (lim.reviewAll) out.push('review_all');
  if (cents >= lim.reviewAboveCents) out.push('above_limit');
  if (!db.prepare("SELECT 1 FROM withdrawals WHERE user_id = ? AND status = 'paid'").get(userId)) out.push('first');
  if (db.prepare("SELECT 1 FROM security_alerts WHERE status = 'open' AND users LIKE ?").get(`%"${userId}"%`)) out.push('alerts');
  const hands = Number(db.prepare('SELECT hands FROM user_flow WHERE user_id = ?').get(userId)?.hands) || 0;
  if (hands < lim.minHandsAuto) out.push('low_play');
  return out;
}

// ---------------------------------------------------------------- pedido do jogador

export async function request(userId, cents) {
  if (!enabled()) return { error: 'withdrawals_disabled' };
  cents = Math.floor(Number(cents));
  if (!Number.isFinite(cents) || cents <= 0) return { error: 'invalid_amount' };
  if (cents < lim.minCents) return { error: 'below_minimum' };
  const id = identityOf(userId);
  if (!id.ok) return { error: id.reason };
  const hasOpen = () => !!db.prepare(`SELECT 1 FROM withdrawals WHERE user_id = ? AND status IN (${OPEN.map(() => '?').join(',')})`).get(userId, ...OPEN);
  if (hasOpen()) return { error: 'withdrawal_open' };
  if (sumCents(userId, startOfDay()) + cents > lim.dayMaxCents) return { error: 'day_limit' };
  if (sumCents(userId, startOfMonth()) + cents > lim.monthMaxCents) return { error: 'month_limit' };
  const chips = chipsFor(cents);
  let available;
  try { available = await pw.getAvailable(userId); } catch (e) { if (e instanceof LedgerError) return { error: 'ledger_unavailable' }; throw e; }
  if (available < chips) return { error: 'insufficient_funds' };
  const reasons = reviewReasons(userId, cents);
  const wid = crypto.randomUUID();
  let op;
  try {
    op = pw.inTx(() => {
      if (hasOpen()) throw new Error('withdrawal_open');
      db.prepare(`INSERT INTO withdrawals (id, user_id, chips, cents, chips_per_real, pix_key_masked, holder_name, status, review_reasons, created_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, 'holding', ?, ?, ?)`).run(wid, userId, chips, cents, lim.chipsPerReal, id.cpfMasked, id.name, JSON.stringify(reasons), now(), now());
      pw.addStatement(userId, { kind: 'withdrawal', chips: -chips, status: 'processing', ref: `wd:${wid}`, cents, detail: { withdrawalId: wid, stage: 'holding' } });
      return pw.createOp('withdraw_hold', userId, `wdhold:${wid}`, {
        reference: `wdhold:${wid}`,
        postings: [{ source: acct.available(userId), destination: acct.withdrawHold(wid), asset: CHIP_ASSET, amount: chips }],
        metadata: { type: 'withdraw_hold', userId, withdrawalId: wid, cents: String(cents) },
      });
    });
  } catch (e) {
    if (e.message === 'withdrawal_open') return { error: 'withdrawal_open' };
    throw e;
  }
  await pw.postNow(op);
  return { ok: true, withdrawal: view(byId(wid)) };
}

/** O jogador desiste enquanto o saque espera revisão: as fichas voltam. */
export function cancel(userId, wid) {
  const w = byId(wid);
  if (!w || w.user_id !== userId) return { error: 'not_found' };
  return releaseFrom(w, 'review', 'cancelled', { reason: 'Cancelado por você.' });
}

// ---------------------------------------------------------------- decisão do dono

export function approve(wid, byName) {
  const r = db.prepare("UPDATE withdrawals SET status = 'approved', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'review'")
    .run(byName, now(), now(), String(wid || ''));
  if (Number(r.changes) !== 1) return { error: 'not_in_review' };
  pw.updateStatement(`wd:${wid}`, 'processing', { stage: 'approved' });
  setImmediate(() => { send(wid).catch((e) => log('envio:', e.message)); });
  return { ok: true };
}

export function reject(wid, byName, note = '') {
  const w = byId(wid);
  if (!w) return { error: 'not_found' };
  const clean = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return releaseFrom(w, 'review', 'rejected', { reason: clean || 'Saque recusado pela casa.', decidedBy: byName });
}

/** Troca o estado (só se ainda estiver em `from`) e devolve as fichas separadas ao saldo disponível. */
function releaseFrom(w, from, to, { reason, decidedBy = null }) {
  const fromList = Array.isArray(from) ? from : [from];
  const op = pw.inTx(() => {
    const r = db.prepare(`UPDATE withdrawals SET status = ?, fail_reason = ?, decided_by = COALESCE(?, decided_by), decided_at = CASE WHEN ? IS NULL THEN decided_at ELSE ? END,
                          decision_note = CASE WHEN ? = 'rejected' THEN ? ELSE decision_note END, updated_at = ?
                          WHERE id = ? AND status IN (${fromList.map(() => '?').join(',')})`)
      .run(to, reason, decidedBy, decidedBy, now(), to, reason, now(), w.id, ...fromList);
    if (Number(r.changes) !== 1) return null;
    pw.updateStatement(`wd:${w.id}`, 'processing', { stage: to, reason });
    return pw.createOp('withdraw_release', w.user_id, `wdback:${w.id}`, {
      reference: `wdback:${w.id}`,
      postings: [{ source: acct.withdrawHold(w.id), destination: acct.available(w.user_id), asset: CHIP_ASSET, amount: w.chips }],
      metadata: { type: 'withdraw_release', userId: w.user_id, withdrawalId: w.id, reason: to },
    });
  });
  if (!op) return { error: 'wrong_state' };
  pw.sendLater(op);
  return { ok: true };
}

// ---------------------------------------------------------------- envio ao provedor

/** Envia o Pix. Só um envio por vez (a troca approved → sending é a trava); a chave de idempotência é o id do saque. */
export async function send(wid) {
  if (!provider) return 'disabled';
  const claim = db.prepare("UPDATE withdrawals SET status = 'sending', updated_at = ? WHERE id = ? AND status = 'approved'").run(now(), wid);
  if (Number(claim.changes) !== 1) return 'skipped';
  const w = byId(wid);
  const id = identityOf(w.user_id);
  if (!id.ok) { releaseFrom(w, 'sending', 'failed', { reason: 'Cadastro não está mais conferido.' }); return 'failed'; }
  try {
    const r = await provider.send({ id: w.id, cents: w.cents, pixKey: id.cpf, holderName: id.name, holderCpf: id.cpf });
    db.prepare("UPDATE withdrawals SET status = 'sent', provider = ?, provider_ref = ?, sent_at = ?, fail_reason = NULL, updated_at = ? WHERE id = ? AND status = 'sending'")
      .run(provider.name, r.providerRef, now(), now(), wid);
    pw.updateStatement(`wd:${wid}`, 'processing', { stage: 'sent' });
    return 'sent';
  } catch (e) {
    if (e instanceof PayoutError && e.permanent) {
      releaseFrom(byId(wid), 'sending', 'failed', { reason: e.message.slice(0, 200) });
      return 'failed';
    }
    // falha temporária: volta para a fila e o tick reenvia com o mesmo id
    db.prepare("UPDATE withdrawals SET status = 'approved', fail_reason = ?, updated_at = ? WHERE id = ? AND status = 'sending'").run(String(e.message).slice(0, 200), now(), wid);
    return 'retry';
  }
}

/** Notificação do provedor: confere a assinatura, processa uma única vez e liquida ou devolve. */
export async function processPayoutWebhook(providerName, raw, signature) {
  if (!provider || providerName !== provider.name) return { status: 404, body: { error: 'unknown_provider' } };
  if (!verifyPayoutSignature(raw, signature, pcfg)) return { status: 401, body: { error: 'invalid_signature' } };
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return { status: 400, body: { error: 'invalid_json' } }; }
  if (typeof ev?.eventId !== 'string' || typeof ev.providerRef !== 'string' || !['payout.paid', 'payout.failed'].includes(ev.type)) {
    return { status: 400, body: { error: 'invalid_event' } };
  }
  const w = db.prepare('SELECT * FROM withdrawals WHERE provider = ? AND provider_ref = ?').get(providerName, ev.providerRef);
  if (!w) return { status: 404, body: { error: 'unknown_payout' } };
  const seen = db.prepare('INSERT OR IGNORE INTO payout_events (provider, event_id, withdrawal_id, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(providerName, ev.eventId, w.id, ev.type, now());
  if (Number(seen.changes) !== 1) return { status: 200, body: { ok: true, duplicate: true } };
  if (ev.type === 'payout.failed') {
    const reason = typeof ev.reason === 'string' && ev.reason ? ev.reason.slice(0, 200) : 'O banco recusou o Pix.';
    const r = releaseFrom(w, ['sent', 'sending'], 'failed', { reason });
    if (r.ok) {
      raiseAlert({ kind: 'payout_failed', severity: 'warning', dedupe: `payout_failed:${w.id}`, users: [w.user_id],
        title: `Pix de saque de ${brl(w.cents)} falhou: ${reason}`, detail: { withdrawalId: w.id } });
    }
    return { status: 200, body: { ok: true } };
  }
  const op = pw.inTx(() => {
    const r = db.prepare("UPDATE withdrawals SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND status IN ('sent','sending')").run(now(), now(), w.id);
    if (Number(r.changes) !== 1) return null;
    pw.updateStatement(`wd:${w.id}`, 'processing', { stage: 'paid' });
    return pw.createOp('withdraw_settle', w.user_id, `wdpay:${w.id}`, {
      reference: `wdpay:${w.id}`,
      postings: [{ source: acct.withdrawHold(w.id), destination: acct.world, asset: CHIP_ASSET, amount: w.chips }],
      metadata: { type: 'withdraw_settle', userId: w.user_id, withdrawalId: w.id, cents: String(w.cents), providerRef: ev.providerRef },
    });
  });
  if (op) await pw.postNow(op);
  return { status: 200, body: { ok: true } };
}

const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// ---------------------------------------------------------------- efeitos das operações no livro-razão

const statusFromOp = (op) => JSON.parse(op.payload).metadata.withdrawalId;
pw.registerOpHandler('withdraw_hold', {
  posted(op) {
    const wid = statusFromOp(op);
    const w = byId(wid);
    if (!w) return;
    const next = reasonsOf(w).length ? 'review' : 'approved';
    const r = db.prepare('UPDATE withdrawals SET status = ?, updated_at = ? WHERE id = ? AND status = \'holding\'').run(next, now(), wid);
    if (Number(r.changes) !== 1) return;
    pw.updateStatement(`wd:${wid}`, 'processing', { stage: next });
    if (next === 'approved') setImmediate(() => { send(wid).catch((e) => log('envio:', e.message)); });
    else {
      const name = db.prepare('SELECT username FROM users WHERE id = ?').get(w.user_id)?.username || w.user_id;
      notify(`Saque de ${brl(w.cents)} de ${name} aguardando revisão no painel.`).catch?.(() => {});
    }
  },
  rejected(op, reason) {
    const wid = statusFromOp(op);
    db.prepare("UPDATE withdrawals SET status = 'failed', fail_reason = ?, updated_at = ? WHERE id = ? AND status = 'holding'")
      .run(reason === 'insufficient_funds' ? 'Saldo insuficiente.' : reason, now(), wid);
    pw.updateStatement(`wd:${wid}`, 'failed', { stage: 'failed', reason });
  },
});
pw.registerOpHandler('withdraw_settle', {
  posted(op) { pw.updateStatement(`wd:${statusFromOp(op)}`, 'completed', { stage: 'paid' }); },
  rejected(op, reason) {
    const wid = statusFromOp(op);
    console.error(`[saque] ATENÇÃO: Pix ${wid} pago, mas o livro-razão recusou a baixa das fichas (${reason}).`);
    raiseAlert({ kind: 'ops_rejected', severity: 'critical', dedupe: `withdraw_settle:${wid}`, users: [op.user_id],
      title: `Saque ${wid.slice(0, 8)} foi pago, mas a baixa das fichas foi recusada pelo livro-razão. Conferir.` });
  },
});
pw.registerOpHandler('withdraw_release', {
  posted(op) {
    const wid = statusFromOp(op);
    const w = byId(wid);
    pw.updateStatement(`wd:${wid}`, 'failed', { stage: w?.status || 'failed', reason: w?.fail_reason || null });
  },
  rejected(op, reason) {
    const wid = statusFromOp(op);
    console.error(`[saque] ATENÇÃO: devolução do saque ${wid} recusada (${reason}).`);
    raiseAlert({ kind: 'ops_rejected', severity: 'critical', dedupe: `withdraw_release:${wid}`, users: [op.user_id],
      title: `A devolução das fichas do saque ${wid.slice(0, 8)} foi recusada pelo livro-razão. Conferir.` });
  },
});

// ---------------------------------------------------------------- rotina

/** Reenvia o que ficou para trás (servidor reiniciou, provedor fora do ar) e avisa de Pix parado. */
export async function tick() {
  if (!provider) return;
  // envio interrompido no meio (o servidor caiu): volta para a fila; o provedor reconhece o mesmo id
  db.prepare("UPDATE withdrawals SET status = 'approved', updated_at = ? WHERE status = 'sending' AND updated_at < ?").run(now(), now() - 2 * 60_000);
  for (const w of db.prepare("SELECT id FROM withdrawals WHERE status = 'approved' ORDER BY created_at LIMIT 20").all()) await send(w.id);
  for (const w of db.prepare("SELECT * FROM withdrawals WHERE status = 'sent' AND sent_at < ?").all(now() - DAY)) {
    raiseAlert({ kind: 'payout_stuck', severity: 'warning', dedupe: `payout_stuck:${w.id}`, users: [w.user_id],
      title: `Pix de saque de ${brl(w.cents)} enviado há mais de 24 h sem confirmação do provedor.`, detail: { withdrawalId: w.id, providerRef: w.provider_ref } });
  }
}

// ---------------------------------------------------------------- painel

export function adminList({ status = 'review', limit = 100 } = {}) {
  const lim2 = Math.min(300, Math.max(1, Math.floor(limit) || 100));
  const rows = status === 'all'
    ? db.prepare('SELECT w.*, u.username FROM withdrawals w JOIN users u ON u.id = w.user_id ORDER BY w.created_at DESC LIMIT ?').all(lim2)
    : status === 'open'
      ? db.prepare(`SELECT w.*, u.username FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.status IN (${OPEN.map(() => '?').join(',')}) ORDER BY w.created_at LIMIT ?`).all(...OPEN, lim2)
      : db.prepare('SELECT w.*, u.username FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.status = ? ORDER BY w.created_at LIMIT ?').all(status, lim2);
  const totals = (since) => db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(cents), 0) AS cents FROM withdrawals WHERE status = 'paid' AND paid_at >= ?").get(since);
  return {
    enabled: enabled(), mode: provider ? pcfg.mode : 'disabled', limits: lim,
    withdrawals: rows.map((w) => ({ ...view(w), userId: w.user_id, username: w.username, decidedBy: w.decided_by, provider: w.provider, providerRef: w.provider_ref })),
    counts: Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM withdrawals GROUP BY status').all().map((r) => [r.status, r.n])),
    paidToday: totals(startOfDay()), paidMonth: totals(startOfMonth()),
  };
}

/** Para a conferência do dinheiro: fichas separadas em saques e fichas que já saíram de circulação por saque pago. */
export function ledgerFigures() {
  const holding = db.prepare('SELECT id FROM withdrawals').all().map((r) => r.id);
  const burnt = Number(db.prepare("SELECT COALESCE(SUM(w.chips), 0) AS s FROM withdrawals w JOIN purchased_ops o ON o.ref = 'wdpay:' || w.id WHERE o.status = 'posted'").get().s) || 0;
  return { holdIds: holding, burnt };
}
