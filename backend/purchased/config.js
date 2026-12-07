// backend/purchased/config.js — configuração da carteira de fichas compradas (tudo por variável de ambiente).
// Nenhum segredo fica no código: FORMANCE_TOKEN e PAYMENTS_WEBHOOK_SECRET vêm só do ambiente do servidor.

/** Ativo do Formance para as fichas compradas: quantidades inteiras (sem casas decimais). */
export const CHIP_ASSET = 'SMCHIP';
/** Valor da cobrança, em centavos de real (BRL com 2 casas), registrado na mesma transação do crédito. */
export const CASH_ASSET = 'BRL/2';

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };

/** Lê o ambiente a cada chamada (os testes e o painel podem mudar as variáveis antes de subir o servidor). */
export function readConfig(env = process.env) {
  // off = recurso desligado | local = livro-razão simulado no SQLite (dev/sandbox) | formance = serviço Formance
  const driver = ['off', 'local', 'formance'].includes(env.PURCHASED_WALLET) ? env.PURCHASED_WALLET : 'off';
  const production = env.NODE_ENV === 'production';
  const sandboxRequested = env.PAYMENTS_MODE === 'sandbox';
  // Compra real continua desligada. Sandbox em produção só com confirmação explícita.
  const sandbox = sandboxRequested && (!production || env.PAYMENTS_SANDBOX_IN_PRODUCTION === 'yes');
  return {
    driver,
    production,
    formance: {
      url: String(env.FORMANCE_URL || 'http://127.0.0.1:9000').replace(/\/+$/, ''),
      ledger: String(env.FORMANCE_LEDGER || 'submundo'),
      token: env.FORMANCE_TOKEN || '',
      timeoutMs: num(env.FORMANCE_TIMEOUT_MS, 8000),
    },
    payments: {
      mode: sandbox ? 'sandbox' : 'disabled',
      sandboxBlockedInProduction: sandboxRequested && !sandbox,
      liveRequested: env.PAYMENTS_MODE === 'live',
      webhookSecret: env.PAYMENTS_WEBHOOK_SECRET || '',
    },
    reconcileMs: num(env.PURCHASED_RECONCILE_MS, 15_000),
  };
}

export const purchasedEnabled = (cfg) => cfg.driver !== 'off';
