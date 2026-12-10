// backend/purchased/routes.js — rotas da carteira de fichas compradas. O frontend só fala com o backend do Submundo;
// o Formance nunca é exposto ao navegador.
import express from 'express';
import { userFromToken, rateLimit } from '../auth.js';
import { getBalance, bonusReadyAt, walletSummary } from '../wallet.js';
import * as pw from './purchasedWallet.js';
import * as rg from '../rg.js';
import * as packagesDb from '../packages.js';
import { processWebhook, sandboxConfirm } from './payments.js';

const publicSummary = (s) => ({
  enabled: s.enabled, purchasesOpen: s.purchasesOpen, available: s.available, inPlay: s.inPlay, total: s.total, unavailable: s.unavailable,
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

export function createPurchasedRouters() {
  // Notificações do provedor: corpo CRU, porque a assinatura vale sobre os bytes recebidos.
  const webhook = express.Router();
  webhook.post('/:provider', rateLimit(120, 60_000), express.raw({ type: '*/*', limit: '8kb' }), async (req, res) => {
    if (req.params.provider !== 'simulated') return res.status(404).json({ error: 'unknown_provider' });
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const r = await processWebhook(raw, req.get('x-signature'));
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
  api.post('/purchases/create', rateLimit(10, 60_000), (req, res) => {
    const u = user(req, res); if (!u) return;
    // Jogo responsável: pausa, autoexclusão e limites de compra do próprio jogador
    const pkg = packagesDb.getById(req.body?.packageId);
    const ok = rg.canBuy(u.id, pkg?.priceCents || 0);
    if (ok.error) return res.status(403).json({ error: ok.error, message: ok.message });
    const r = pw.createPurchase(u.id, req.body?.packageId, req.body?.expect && typeof req.body.expect === 'object' ? req.body.expect : null);
    if (r.error) return res.status(r.error === 'purchases_disabled' ? 403 : r.error === 'too_many_pending' ? 429 : 400).json({ error: r.error });
    res.json(r);
  });
  api.post('/purchases/sandbox-confirm', rateLimit(10, 60_000), async (req, res) => {
    const u = user(req, res); if (!u) return;
    const r = await sandboxConfirm(u.id, req.body?.paymentId);
    res.status(r.status).json(r.body);
  });
  return { webhook, api };
}
