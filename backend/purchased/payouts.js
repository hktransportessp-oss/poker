// backend/purchased/payouts.js — envio de Pix para saques, por provedor.
//
// A casa ainda não escolheu o provedor. Esta camada define o contrato que qualquer provedor precisa cumprir e traz um
// provedor SIMULADO (sandbox) para ensaiar o fluxo inteiro sem dinheiro. Saque real continua desligado.
//
// Contrato de um provedor:
//   name                                   nome curto, usado na rota de notificação /api/payouts/webhook/<name>
//   async send({ id, cents, pixKey, holderName, holderCpf })
//        → { providerRef }                 aceito; o resultado chega depois pela notificação
//        → lança PayoutError(permanent)    recusado de vez (chave inválida, conta bloqueada...): as fichas voltam
//        → lança PayoutError(!permanent)   falha temporária: o saque é reenviado com o MESMO id (chave de idempotência)
//   Notificação: corpo JSON { eventId, type: 'payout.paid' | 'payout.failed', providerRef, reason? },
//   assinado com HMAC-SHA256 do corpo cru no cabeçalho x-signature (PAYOUTS_WEBHOOK_SECRET).
import crypto from 'node:crypto';

export class PayoutError extends Error {
  constructor(message, permanent = false) { super(message); this.permanent = permanent; }
}

export function payoutConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const requested = env.PAYOUTS_MODE || 'disabled';
  const sandbox = requested === 'sandbox' && (!production || env.PAYOUTS_SANDBOX_IN_PRODUCTION === 'yes');
  return {
    mode: sandbox ? 'sandbox' : 'disabled',
    requested,
    webhookSecret: env.PAYOUTS_WEBHOOK_SECRET || env.PAYMENTS_WEBHOOK_SECRET || '',
    sandboxDelayMs: Math.max(0, Number(env.PAYOUT_SANDBOX_DELAY_MS ?? 4000) || 0),
    sandboxFailCents: Number(env.PAYOUT_SANDBOX_FAIL_CENTS) || null,
  };
}

let ephemeral = null;
const secret = (cfg) => cfg.webhookSecret || (ephemeral ||= crypto.randomBytes(32).toString('hex'));
export const signPayout = (raw, cfg = payoutConfig()) => crypto.createHmac('sha256', secret(cfg)).update(raw).digest('hex');
export function verifyPayoutSignature(raw, signature, cfg = payoutConfig()) {
  if (!signature || typeof signature !== 'string') return false;
  const a = Buffer.from(signPayout(raw, cfg), 'hex');
  let b; try { b = Buffer.from(signature.trim(), 'hex'); } catch { return false; }
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Provedor simulado. Guarda o providerRef por id: reenviar o mesmo saque devolve a mesma referência (como um provedor
 * real faria com a chave de idempotência). Depois de `sandboxDelayMs`, "o banco confirma" pela mesma rota de notificação.
 */
export function sandboxProvider(cfg, deliver) {
  const refs = new Map();
  return {
    name: 'simulated',
    async send({ id, cents }) {
      if (refs.has(id)) return { providerRef: refs.get(id) };
      const providerRef = `simpo_${crypto.randomBytes(9).toString('hex')}`;
      refs.set(id, providerRef);
      const fail = cfg.sandboxFailCents && cents === cfg.sandboxFailCents;
      const t = setTimeout(() => {
        const raw = Buffer.from(JSON.stringify({
          eventId: `simpo_evt_${crypto.randomBytes(8).toString('hex')}`, type: fail ? 'payout.failed' : 'payout.paid', providerRef,
          ...(fail ? { reason: 'Conta de destino recusou o Pix (simulação).' } : {}),
        }));
        deliver('simulated', raw, signPayout(raw, cfg)).catch(() => {});
      }, cfg.sandboxDelayMs);
      t.unref?.();
      return { providerRef };
    },
  };
}
