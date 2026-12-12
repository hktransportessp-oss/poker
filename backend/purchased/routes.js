// backend/purchased/routes.js — rotas da carteira de fichas compradas. O frontend só fala com o backend do Submundo;
// o Formance nunca é exposto ao navegador.
import express from 'express';
import { userFromToken, rateLimit } from '../auth.js';
import { getBalance, bonusReadyAt, walletSummary } from '../wallet.js';
import * as pw from './purchasedWallet.js';
import * as rg from '../rg.js';
import * as kyc from '../kyc.js';
import * as packagesDb from '../packages.js';
import { processWebhook, sandboxConfirm, processAsaasWebhook } from './payments.js';
import * as withdrawals from './withdrawals.js';

const publicSummary = (s) => ({
  enabled: s.enabled, purchasesOpen: s.purchasesOpen, paymentsTest: s.paymentsTest, paymentsMode: s.paymentsMode, available: s.available, inPlay: s.inPlay, total: s.total, unavailable: s.unavailable,
});

/** Resumo da carteira comprada para as telas (nunca derruba a carteira de treino se o Formance cair). */
export async function purchasedView(userId, { entries = false, limit = 100 } = {}) {
  const s = await pw.summary(userId);
  return {
    ...publicSummary(s),
    packages: s.purchasesOpen ? pw.packages().map((p) => ({ id: p.id, name: p.name, chips: p.chips, cents: p.cents })) : [],
    ...(entries ? { entries: pw.listStatement(userId, limit) } : {}),
  };
}

const PURCHASE_MSG = {
  identity_required: 'Para comprar com Pix, complete o cadastro com nome completo e CPF.',
  provider_unavailable: 'O Pix não respondeu agora. Nada foi cobrado: tente de novo em instantes.',
  too_many_pending: 'Você já tem Pix em aberto. Pague ou espere eles vencerem antes de gerar outro.',
  package_changed: 'O pacote mudou. Confira o novo preço e confirme de novo.',
  invalid_package: 'Pacote indisponível.',
  purchases_disabled: 'A compra de fichas não está disponível agora.',
};

export function createPurchasedRouters() {
  // Notificações do provedor: corpo CRU, porque a assinatura vale sobre os bytes recebidos.
  const webhook = express.Router();
  webhook.post('/:provider', rateLimit(240, 60_000), express.raw({ type: '*/*', limit: '64kb' }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (req.params.provider === 'asaas') {
      // Asaas: token no cabeçalho asaas-access-token; corpo até 64 KB (o evento traz a cobrança inteira)
      try {
        const r = await processAsaasWebhook(raw, req.get('asaas-access-token'));
        return res.status(r.status).json(r.body);
      } catch (e) {
        console.error('[asaas] erro no aviso:', e.message);
        return res.status(500).json({ error: 'internal' }); // o Asaas reenvia
      }
    }
    if (req.params.provider !== 'simulated') return res.status(404).json({ error: 'unknown_provider' });
    const r = await processWebhook(raw, req.get('x-signature'));
    res.status(r.status).json(r.body);
  });

  // Notificações do provedor de Pix de saque (mesmo cuidado: corpo cru e assinatura).
  const payoutWebhook = express.Router();
  payoutWebhook.post('/:provider', rateLimit(120, 60_000), express.raw({ type: '*/*', limit: '8kb' }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const r = await withdrawals.processPayoutWebhook(req.params.provider, raw, req.get('x-signature'));
    res.status(r.status).json(r.body);
  });

  const api = express.Router();
  const user = (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) { res.status(401).json({ error: 'invalid_session' }); return null; }
    return u;
  };

  // As duas carteiras de uma vez (tela "Minha carteira").
  api.post('/wallets', rateLimit(40, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    res.json({
      training: { ...walletSummary(u.id), chips: getBalance(u.id), bonusReadyAt: bonusReadyAt(u.id) },
      purchased: await purchasedView(u.id),
    });
  });
  // Extrato da carteira comprada (status: pending | processing | completed | failed).
  api.post('/wallet/purchased', rateLimit(40, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    res.json(await purchasedView(u.id, { entries: true, limit: req.body?.limit }));
  });
  api.post('/purchases/create', rateLimit(10, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    // Jogo responsável: pausa, autoexclusão e limites de compra do próprio jogador
    const ready = kyc.moneyReady(u.id);
    if (ready.error) return res.status(403).json({ error: ready.error, message: ready.message });
    const pkg = packagesDb.getById(req.body?.packageId);
    const ok = rg.canBuy(u.id, pkg?.priceCents || 0);
    if (ok.error) return res.status(403).json({ error: ok.error, message: ok.message });
    let r;
    try {
      r = await pw.startPurchase(u.id, req.body?.packageId, req.body?.expect && typeof req.body.expect === 'object' ? req.body.expect : null);
    } catch (e) {
      console.error('[compra] erro ao criar a cobrança:', e.message);
      r = { error: 'provider_unavailable' };
    }
    if (r.error) {
      const code = r.error === 'purchases_disabled' || r.error === 'identity_required' ? 403 : r.error === 'too_many_pending' ? 429 : r.error === 'provider_unavailable' ? 503 : 400;
      return res.status(code).json({ error: r.error, message: PURCHASE_MSG[r.error] });
    }
    res.json(r);
  });
  // Situação da cobrança (a tela do Pix pergunta até o pagamento chegar)
  api.post('/purchases/status', rateLimit(60, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    const r = await pw.purchaseStatus(u.id, req.body?.paymentId, { withQr: !!req.body?.withQr }).catch(() => ({ error: 'not_found' }));
    if (r.error) return res.status(404).json(r);
    res.json(r);
  });
  api.post('/purchases/sandbox-confirm', rateLimit(10, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    const r = await sandboxConfirm(u.id, req.body?.paymentId);
    res.status(r.status).json(r.body);
  });
  // Saque: o Pix vai só para a chave CPF do titular, com cadastro conferido.
  const WD_MSG = {
    withdrawals_disabled: 'O saque ainda não está disponível.',
    identity_required: 'Para sacar, seu cadastro precisa estar conferido (nome completo e CPF).',
    invalid_amount: 'Informe um valor válido.',
    below_minimum: 'O valor está abaixo do mínimo para saque.',
    day_limit: 'Este saque passa do limite de saques de hoje.',
    month_limit: 'Este saque passa do limite de saques do mês.',
    insufficient_funds: 'Você não tem fichas compradas disponíveis suficientes. Fichas que estão numa mesa só contam depois que você sai dela.',
    withdrawal_open: 'Você já tem um saque em andamento. Espere ele terminar.',
    ledger_unavailable: 'A carteira está fora do ar agora. Tente de novo em alguns minutos.',
    not_found: 'Saque não encontrado.',
    wrong_state: 'Este saque não pode mais ser cancelado.',
  };
  const wdFail = (res, r, code = 400) => res.status(code).json({ error: r.error, message: WD_MSG[r.error] || 'Não foi possível concluir.' });
  api.post('/withdrawals/info', rateLimit(40, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    res.json(await withdrawals.info(u.id));
  });
  api.post('/withdrawals/request', rateLimit(6, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    const ready = kyc.moneyReady(u.id);
    if (ready.error) return res.status(403).json({ error: ready.error, message: ready.message });
    const r = await withdrawals.request(u.id, req.body?.cents);
    if (r.error) return wdFail(res, r, r.error === 'withdrawals_disabled' || r.error === 'identity_required' ? 403 : r.error === 'ledger_unavailable' ? 503 : 400);
    res.json(r);
  });
  api.post('/withdrawals/cancel', rateLimit(10, 60_000), (req, res) => {
    const u = user(req, res); if (!u) return;
    const r = withdrawals.cancel(u.id, req.body?.id);
    if (r.error) return wdFail(res, r, r.error === 'not_found' ? 404 : 409);
    res.json(r);
  });
  return { webhook, payoutWebhook, api };
}
