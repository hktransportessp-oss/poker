// backend/purchased/payments.js — provedor de pagamento SIMULADO (sandbox) e assinatura das notificações.
// Nenhum provedor real foi escolhido. Esta camada existe para ensaiar o fluxo completo (cobrança → notificação → crédito)
// sem dinheiro. A compra real continua desligada: só funciona com PAYMENTS_MODE=sandbox.
import crypto from 'node:crypto';
import * as pw from './purchasedWallet.js';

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
  if (!pw.purchasesOpen()) return { status: 403, body: { error: 'purchases_disabled' } };
  const p = pw.paymentOf(userId, paymentId);
  if (!p) return { status: 404, body: { error: 'not_found' } };
  const raw = Buffer.from(JSON.stringify({
    type: 'payment.paid', eventId: `sim_evt_${crypto.randomBytes(8).toString('hex')}`, providerRef: p.providerRef, amountCents: p.amountCents,
  }));
  return processWebhook(raw, signBody(raw));
}
