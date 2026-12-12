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
  // Asaas (Pix de verdade): PAYMENTS_MODE=asaas. Ambiente de teste do Asaas por padrão; o ambiente de produção do Asaas
  // (dinheiro real) exige ASAAS_ENV=production E PAYMENTS_REAL_MONEY=yes. Sem chave de API ou token do webhook, fica desligado.
  const asaasRequested = env.PAYMENTS_MODE === 'asaas';
  const asaasEnv = env.ASAAS_ENV === 'production' ? 'production' : 'sandbox';
  const asaasRealOk = asaasEnv === 'sandbox' || env.PAYMENTS_REAL_MONEY === 'yes';
  const asaasKeys = !!env.ASAAS_API_KEY && String(env.ASAAS_WEBHOOK_TOKEN || '').length >= 32;
  const asaas = asaasRequested && asaasRealOk && asaasKeys;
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
      mode: asaas ? 'asaas' : sandbox ? 'sandbox' : 'disabled',
      sandboxBlockedInProduction: sandboxRequested && !sandbox,
      asaasProblem: asaasRequested && !asaas ? (!asaasKeys ? 'missing_keys' : 'real_money_not_confirmed') : null,
      liveRequested: env.PAYMENTS_MODE === 'live',
      webhookSecret: env.PAYMENTS_WEBHOOK_SECRET || '',
    },
    asaas: {
      env: asaasEnv,
      baseUrl: String(env.ASAAS_BASE_URL || (asaasEnv === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3')).replace(/\/+$/, ''),
      apiKey: env.ASAAS_API_KEY || '',
      webhookToken: env.ASAAS_WEBHOOK_TOKEN || '',
      userAgent: env.ASAAS_USER_AGENT || 'SubmundoPoker/1.0 (Node.js)',
      timeoutMs: num(env.ASAAS_TIMEOUT_MS, 10_000),
    },
    reconcileMs: num(env.PURCHASED_RECONCILE_MS, 15_000),
  };
}

export const purchasedEnabled = (cfg) => cfg.driver !== 'off';
