// backend/purchased/asaas.js — compra de fichas por Pix no Asaas (https://docs.asaas.com).
//
// Fluxo:
//   1. cliente no Asaas (nome + CPF do cadastro conferido; um por jogador, guardado em asaas_customers)
//   2. cobrança Pix: POST /payments { billingType: 'PIX', value, dueDate, externalReference: <id da cobrança no Submundo> }
//   3. QR Code: GET /payments/{id}/pixQrCode → { encodedImage, payload (copia e cola), expirationDate }
//   4. o Asaas avisa pelo webhook (/api/payments/webhook/asaas) com o token no cabeçalho asaas-access-token;
//      PAYMENT_RECEIVED (Pix pago) → antes de creditar, o servidor CONSULTA a cobrança no Asaas e só credita se ela estiver
//      paga com o mesmo valor. Assim, mesmo um aviso falso com o token vazado não gera fichas.
// Autenticação: cabeçalho access_token (não é Bearer) + User-Agent identificando a aplicação.
import crypto from 'node:crypto';

export class AsaasError extends Error {
  constructor(message, { status = 0, code = '', retryable = false } = {}) { super(message); this.status = status; this.code = code; this.retryable = retryable; }
}

let fetchImpl = (...a) => fetch(...a);
/** Testes: troca o fetch por um falso. */
export function _setFetch(fn) { fetchImpl = fn || ((...a) => fetch(...a)); }

export function client(cfg) {
  async function call(method, path, body) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
    let res;
    try {
      res = await fetchImpl(`${cfg.baseUrl}${path}`, {
        method,
        headers: { access_token: cfg.apiKey, 'User-Agent': cfg.userAgent, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, // GET vai sem corpo (o Asaas recusa GET com corpo)
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new AsaasError(`Asaas não respondeu (${e.name === 'AbortError' ? 'tempo esgotado' : e.message})`, { retryable: true });
    } finally { clearTimeout(t); }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const err = data?.errors?.[0];
      throw new AsaasError(err?.description || `Asaas respondeu ${res.status}`, { status: res.status, code: err?.code || '', retryable: res.status >= 500 || res.status === 429 });
    }
    return data;
  }
  return {
    createCustomer: ({ name, cpfCnpj, email, externalReference }) =>
      call('POST', '/customers', { name, cpfCnpj, ...(email ? { email } : {}), externalReference, notificationDisabled: true }),
    createPixPayment: ({ customer, value, dueDate, description, externalReference }) =>
      call('POST', '/payments', { customer, billingType: 'PIX', value, dueDate, description, externalReference }),
    pixQrCode: (id) => call('GET', `/payments/${encodeURIComponent(id)}/pixQrCode`),
    getPayment: (id) => call('GET', `/payments/${encodeURIComponent(id)}`),
    deletePayment: (id) => call('DELETE', `/payments/${encodeURIComponent(id)}`),
  };
}

/** Compara o token do webhook em tempo constante. */
export function tokenOk(header, expected) {
  if (!header || !expected || typeof header !== 'string') return false;
  const a = crypto.createHash('sha256').update(header).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Valor em reais (number com 2 casas) → centavos inteiros, sem erro de ponto flutuante. */
export const toCents = (value) => Math.round(Number(value) * 100);
export const toReais = (cents) => Math.round(cents) / 100;

/**
 * Evento do Asaas → o que o Submundo faz com ele.
 *   paid     PAYMENT_RECEIVED / PAYMENT_CONFIRMED (Pix pago)
 *   failed   PAYMENT_OVERDUE / PAYMENT_DELETED (QR vencido ou cobrança apagada antes do pagamento)
 *   reversal estorno ou contestação DEPOIS do crédito: alerta para o painel (as fichas não são tiradas sozinhas)
 *   ignore   o resto (criada, atualizada, visualizada...)
 */
export function classifyEvent(event) {
  if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED') return 'paid';
  if (event === 'PAYMENT_OVERDUE' || event === 'PAYMENT_DELETED') return 'failed';
  if (['PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE', 'PAYMENT_RECEIVED_IN_CASH_UNDONE'].includes(event)) return 'reversal';
  return 'ignore';
}

export const PAID_STATUSES = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);

/** Data de hoje em São Paulo (AAAA-MM-DD): vencimento da cobrança Pix. */
export function todaySaoPaulo(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
