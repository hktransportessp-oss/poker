// backend/purchased/payments.js — notificações dos provedores de pagamento.
//   simulated  provedor SIMULADO (PAYMENTS_MODE=sandbox): ensaia cobrança → notificação → crédito sem dinheiro
//   asaas      Pix pelo Asaas (PAYMENTS_MODE=asaas): ambiente de teste do Asaas por padrão; dinheiro real só com
//              ASAAS_ENV=production e PAYMENTS_REAL_MONEY=yes
import crypto from 'node:crypto';
import * as pw from './purchasedWallet.js';
import * as asaas from './asaas.js';
import * as security from '../security.js';

let ephemeralSecret = null;
/** Segredo das notificações. Sem PAYMENTS_WEBHOOK_SECRET, usa um segredo aleatório só desta execução (só o sandbox interno assina). */
const secret = () => pw.settings().payments.webhookSecret || (ephemeralSecret ||= crypto.randomBytes(32).toString('hex'));

export const signBody = (raw, key = secret()) => crypto.createHmac('sha256', key).update(raw).digest('hex');

export function verifySignature(raw, signature) {
  if (!signature || typeof signature !== 'string') return false;
  const a = Buffer.from(signBody(raw), 'hex');
  let b; try { b = Buffer.from(signature.trim(), 'hex'); } catch { return false; }
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Formato do evento do provedor simulado. */
export const eventTypeToStatus = { 'payment.paid': 'paid', 'payment.failed': 'failed', 'payment.expired': 'expired' };

/** Processa uma notificação: confere a assinatura e o formato, depois credita (uma única vez). */
export async function processWebhook(raw, signature) {
  if (!pw.enabled()) return { status: 404, body: { error: 'wallet_off' } };
  if (!verifySignature(raw, signature)) return { status: 401, body: { error: 'invalid_signature' } };
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return { status: 400, body: { error: 'invalid_json' } }; }
  const status = eventTypeToStatus[ev?.type];
  if (!status || typeof ev.eventId !== 'string' || typeof ev.providerRef !== 'string') return { status: 400, body: { error: 'invalid_event' } };
  const r = await pw.handleProviderEvent({
    provider: 'simulated', eventId: ev.eventId, providerRef: ev.providerRef, status, amountCents: ev.amountCents,
  });
  if (r.error === 'unknown_payment') return { status: 404, body: { error: 'unknown_payment' } };
  if (r.error) return { status: 400, body: { error: r.error } };
  // 200 também para repetição: o provedor não precisa reenviar.
  return { status: 200, body: { ok: true, duplicate: !!r.duplicate, credited: !!r.credited } };
}

/** Sandbox: "o provedor confirma o pagamento" da cobrança do próprio jogador, pelo mesmo caminho da notificação real. */
export async function sandboxConfirm(userId, paymentId) {
  if (pw.paymentsMode() !== 'sandbox') return { status: 403, body: { error: 'purchases_disabled' } };
  const p = pw.paymentOf(userId, paymentId);
  if (!p) return { status: 404, body: { error: 'not_found' } };
  const raw = Buffer.from(JSON.stringify({
    type: 'payment.paid', eventId: `sim_evt_${crypto.randomBytes(8).toString('hex')}`, providerRef: p.providerRef, amountCents: p.amountCents,
  }));
  return processWebhook(raw, signBody(raw));
}

// ---------------------------------------------------------------- Asaas

/** Confere no Asaas se a cobrança está paga e credita pelo caminho único (um crédito por cobrança). */
async function creditIfPaid(providerRef, eventId) {
  const remote = await asaas.client(pw.asaasConfig()).getPayment(providerRef);
  if (!asaas.PAID_STATUSES.has(remote?.status)) return { ok: true, notPaid: true, remoteStatus: remote?.status };
  return pw.handleProviderEvent({ provider: 'asaas', eventId, providerRef, status: 'paid', amountCents: asaas.toCents(remote.value) });
}

/**
 * Webhook do Asaas. O token vem no cabeçalho asaas-access-token (o Asaas não assina o corpo).
 * Respostas: 200 para tudo que foi tratado ou não interessa (o Asaas pausa a fila se receber erros seguidos);
 * 401 para token errado; 503 quando o Asaas não respondeu à conferência (ele reenvia depois).
 */
export async function processAsaasWebhook(raw, tokenHeader) {
  if (pw.paymentsMode() !== 'asaas') return { status: 404, body: { error: 'asaas_off' } };
  if (!asaas.tokenOk(tokenHeader, pw.asaasConfig().webhookToken)) return { status: 401, body: { error: 'invalid_token' } };
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return { status: 400, body: { error: 'invalid_json' } }; }
  const kind = asaas.classifyEvent(ev?.event);
  const ref = ev?.payment?.id;
  if (kind === 'ignore' || typeof ref !== 'string' || typeof ev.id !== 'string') return { status: 200, body: { ok: true, ignored: true } };
  // cobrança que não nasceu no jogo (outra venda na mesma conta do Asaas): não interessa
  if (!pw.paymentByProviderRef('asaas', ref)) return { status: 200, body: { ok: true, ignored: true } };
  try {
    if (kind === 'paid') {
      const r = await creditIfPaid(ref, ev.id);
      if (r.error) return { status: 200, body: { ok: false, error: r.error } };
      return { status: 200, body: { ok: true, credited: !!r.credited, duplicate: !!r.duplicate, notPaid: !!r.notPaid } };
    }
    if (kind === 'failed') {
      const r = await pw.handleProviderEvent({ provider: 'asaas', eventId: ev.id, providerRef: ref, status: ev.event === 'PAYMENT_OVERDUE' ? 'expired' : 'cancelled' });
      return { status: 200, body: { ok: true, duplicate: !!r.duplicate } };
    }
    // estorno ou contestação depois do Pix: avisa o painel; tirar fichas é decisão do dono (podem já ter sido usadas)
    const local = pw.paymentByProviderRef('asaas', ref);
    if (local) {
      security.raiseAlert({
        kind: 'payment_reversal', severity: 'critical', users: [local.user_id], dedupe: `payment_reversal:${ref}:${ev.event}`,
        title: `Asaas avisou ${ev.event === 'PAYMENT_REFUNDED' ? 'estorno' : ev.event.includes('CHARGEBACK') ? 'contestação' : 'reversão'} de um Pix de fichas (${(local.amount_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}). Confira o saldo do jogador.`,
        detail: { paymentId: local.id, providerRef: ref, event: ev.event, chips: local.chips },
      });
    }
    return { status: 200, body: { ok: true, alerted: !!local } };
  } catch (e) {
    if (e instanceof asaas.AsaasError) return { status: 503, body: { error: 'provider_unavailable' } };
    throw e;
  }
}

/** Se um aviso do Asaas se perdeu, a conferência periódica encontra o Pix pago e credita (uma vez). */
export async function pollAsaasPending() {
  if (pw.paymentsMode() !== 'asaas') return 0;
  let credited = 0;
  for (const p of pw.pendingAsaasPayments()) {
    try {
      const r = await creditIfPaid(p.provider_ref, `poll:${p.provider_ref}`);
      if (r.credited || r.pending) credited++;
    } catch { /* Asaas fora do ar: tenta na próxima rodada */ }
  }
  return credited;
}

export function startAsaasPolling(intervalMs = 120_000) {
  if (pw.paymentsMode() !== 'asaas') return null;
  const t = setInterval(() => { pollAsaasPending().catch(() => {}); }, intervalMs);
  t.unref?.();
  return t;
}
