// backend/purchased/config.js — configuração da carteira de fichas compradas (tudo por variável de ambiente).
// Nenhum segredo fica no código: FORMANCE_TOKEN e PAYMENTS_WEBHOOK_SECRET vêm só do ambiente do servidor.

/** Ativo do Formance para as fichas compradas: quantidades inteiras (sem casas decimais). */
export const CHIP_ASSET = 'SMCHIP';
/** Valor da cobrança, em centavos de real (BRL com 2 casas), registrado na mesma transação do crédito. */
export const CASH_ASSET = 'BRL/2';

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };

// Pacotes de exemplo: os valores são só para a sandbox. Defina os reais (CHIP_PACKAGES) antes de vender de verdade.
const DEFAULT_PACKAGES = [
  { id: 'p10', chips: 10_000, cents: 1_000 },
  { id: 'p50', chips: 55_000, cents: 5_000 },
  { id: 'p100', chips: 120_000, cents: 10_000 },
];

function parsePackages(raw) {
  if (!raw) return DEFAULT_PACKAGES;
  try {
    const list = JSON.parse(raw);
    const ok = Array.isArray(list) && list.length > 0 && list.every((p) =>
      /^[a-z0-9_-]{1,20}$/i.test(String(p.id)) && Number.isSafeInteger(p.chips) && p.chips > 0 && Number.isSafeInteger(p.cents) && p.cents > 0);
    return ok ? list.map((p) => ({ id: String(p.id), chips: p.chips, cents: p.cents })) : DEFAULT_PACKAGES;
  } catch { return DEFAULT_PACKAGES; }
}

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
      packages: parsePackages(env.CHIP_PACKAGES),
    },
    reconcileMs: num(env.PURCHASED_RECONCILE_MS, 15_000),
  };
}

export const purchasedEnabled = (cfg) => cfg.driver !== 'off';
