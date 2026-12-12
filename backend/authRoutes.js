// backend/authRoutes.js
import express from 'express';
import { register, login, logout, userFromToken, rateLimit, avatarOf, setAvatar, correctIdentity, retryVerification, finishTwoFactorLogin } from './auth.js';
import * as twoFactor from './twoFactor.js';
import { registrationMode } from './registration.js';
import { createAdminRouter } from './adminRoutes.js';
import * as tournaments from './tournaments.js';
import * as house from './house.js';
import * as security from './security.js';
import * as rg from './rg.js';
import * as kyc from './kyc.js';
import * as pwa from './pwa.js';
import { approxLocation } from './geo.js';
import * as playerStats from './playerStats.js';
import * as rakeback from './rakeback.js';
import * as support from './support.js';
import { permissionsOf } from './permissions.js';
import { topRanking } from './ranking.js';
import * as rooms from './rooms.js';
import { claimDailyBonus, bonusReadyAt, getBalance, listLedger, walletSummary } from './wallet.js';
import { createPurchasedRouters, purchasedView } from './purchased/routes.js';

export function createAuthRouter(hooks = {}) {
  const router = express.Router();
  router.use('/admin', createAdminRouter(hooks));
  const purchased = createPurchasedRouters();
  router.use('/payments/webhook', purchased.webhook); // corpo cru: antes do express.json
  router.use('/payouts/webhook', purchased.payoutWebhook);
  // Fotos do documento e selfie: corpo maior, só nesta rota
  router.post('/account/documents/upload', rateLimit(20, 60_000), express.json({ limit: '8mb' }), (req, res) => {
    const u = userFromToken(req.body?.token); if (!u) return res.status(401).json({ error: 'invalid_session' });
    const r = kyc.uploadDocument(u.id, { kind: req.body?.kind, docType: req.body?.docType, data: req.body?.data });
    res.status(r.error ? 400 : 200).json(r);
  });
  router.use(express.json({ limit: '4kb' }));
  router.use(purchased.api);

  // O formulário pergunta aqui quais campos pedir (só o modo; nenhum segredo).
  router.get('/registration-config', (req, res) => res.json({ mode: registrationMode() }));
  router.post('/registration-config', (req, res) => res.json({ mode: registrationMode() }));
  router.post('/register', rateLimit(5, 60_000), async (req, res) => {
    const r = await register({
      username: req.body?.username, password: req.body?.password, avatar: req.body?.avatar,
      fullName: req.body?.fullName, cpf: req.body?.cpf, birthDate: req.body?.birthDate,
      email: req.body?.email, phone: req.body?.phone, address: req.body?.address, declarations: req.body?.declarations,
    });
    res.status(r.error ? (['cpf_taken', 'email_taken', 'phone_taken'].includes(r.error) ? 409 : 400) : 200).json(r);
  });
  router.post('/verification/correct', rateLimit(5, 60_000), async (req, res) => {
    const r = await correctIdentity({
      username: req.body?.username, password: req.body?.password,
      fullName: req.body?.fullName, cpf: req.body?.cpf, birthDate: req.body?.birthDate,
    });
    res.status(r.error ? (r.error === 'invalid_credentials' ? 401 : r.error === 'cpf_taken' ? 409 : 400) : 200).json(r);
  });
  const loginOk = (req, r) => { try { security.recordSeen({ userId: r.userId, ip: req.ip, deviceId: req.body?.device }); pwa.touchUser(r.userId); } catch { /* não impede o login */ } };
  router.post('/login', rateLimit(10, 60_000), async (req, res) => {
    const r = login(req.body?.username, req.body?.password, req.ip, { trustToken: typeof req.body?.trustToken === 'string' ? req.body.trustToken : undefined });
    if (r.needsTwoFactor) {
      // senha certa: a sessão só abre com o código do e-mail
      const c = await twoFactor.startLogin(r.userId, req.ip);
      return res.status(c.error ? 503 : 200).json(c);
    }
    if (r.userId) loginOk(req, r);
    res.status(r.error === 'account_locked' ? 429 : r.error ? 401 : 200).json(r);
  });
  router.post('/login/code', rateLimit(15, 60_000), (req, res) => {
    const v = twoFactor.verifyLogin(req.body?.challenge, req.body?.code, { remember: req.body?.remember === true });
    if (v.error) return res.status(v.error === 'too_many_attempts' ? 429 : 401).json(v);
    const r = finishTwoFactorLogin(v.userId);
    if (r.error) return res.status(401).json(r);
    loginOk(req, r);
    res.json({ ...r, ...(v.trustToken ? { trustToken: v.trustToken } : {}) });
  });
  router.post('/login/code/resend', rateLimit(5, 60_000), async (req, res) => {
    const r = await twoFactor.resendLogin(req.body?.challenge);
    res.status(r.error ? (r.error === 'wait' || r.error === 'too_many_codes' ? 429 : r.error === 'challenge_expired' ? 401 : 503) : 200).json(r);
  });
  router.post('/logout', (req, res) => {
    logout(req.body?.token);
    res.json({ ok: true });
  });
  router.post('/me', rateLimit(60, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    res.json({ username: u.username, chips: getBalance(u.id), bonusReadyAt: bonusReadyAt(u.id), isAdmin: u.isAdmin, adminPermissions: u.isAdmin ? [] : permissionsOf(u.id), avatar: avatarOf(u.id) });
  });
  // O jogador troca o próprio personagem (contas antigas começam como neutro).
  router.post('/avatar', rateLimit(20, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    const avatar = setAvatar(u.id, req.body?.avatar);
    hooks.avatarChanged?.(u.id, avatar);
    res.json({ avatar });
  });
  // Extrato: o jogador consulta as próprias movimentações de fichas.
  // Carteira de treino (como sempre) + resumo da carteira de fichas compradas no campo `purchased`.
  router.post('/ledger', rateLimit(30, 60_000), async (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    res.json({ chips: getBalance(u.id), ...walletSummary(u.id), bonusReadyAt: bonusReadyAt(u.id), entries: listLedger(u.id, req.body?.limit), purchased: await purchasedView(u.id) });
  });
  // ---- Jogo responsável: o próprio jogador consulta e define limites, pausa e autoexclusão ----
  const rgUser = (req, res) => { const u = userFromToken(req.body?.token); if (!u) res.status(401).json({ error: 'invalid_session' }); return u; };
  // App instalado e notificações (o jogador pode estar sem login: a assinatura e a instalação valem do mesmo jeito)
  const optUser = (req) => (req.body?.token ? userFromToken(req.body.token) : null);
  router.post('/pwa/seen', rateLimit(30, 60_000), (req, res) => {
    const u = optUser(req);
    const r = pwa.recordInstall({ installId: req.body?.installId, platform: req.body?.platform, source: req.body?.source, userId: u?.id || null, geo: approxLocation(req) });
    if (u) pwa.touchUser(u.id);
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/push/config', rateLimit(30, 60_000), (req, res) => {
    if (!pwa.pushEnabled()) return res.json({ enabled: false });
    const u = optUser(req);
    res.json({ enabled: true, publicKey: pwa.vapidKeys().publicKey, status: req.body?.endpoint ? pwa.subscriptionStatus(req.body.endpoint) : null, promo: u ? pwa.promoOptIn(u.id) : null });
  });
  router.post('/push/subscribe', rateLimit(10, 60_000), (req, res) => {
    if (!pwa.pushEnabled()) return res.status(503).json({ error: 'push_disabled' });
    const u = optUser(req);
    const r = pwa.subscribe({ subscription: req.body?.subscription, userId: u?.id || null, installId: req.body?.installId, platform: req.body?.platform });
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/push/unsubscribe', rateLimit(10, 60_000), (req, res) => res.json(pwa.unsubscribe(req.body?.endpoint)));
  router.post('/push/event', rateLimit(120, 60_000), (req, res) => {
    const r = pwa.deliveryEvent(req.body?.d, req.body?.kind === 'clicked' ? 'clicked' : 'displayed');
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/me/notification-prefs', rateLimit(20, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token); if (!u) return res.status(401).json({ error: 'invalid_session' });
    if (typeof req.body?.promo === 'boolean') return res.json(pwa.setPromoOptIn(u.id, req.body.promo));
    res.json({ promo: pwa.promoOptIn(u.id) });
  });
  router.post('/inbox', rateLimit(60, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token); if (!u) return res.status(401).json({ error: 'invalid_session' });
    pwa.touchUser(u.id);
    res.json(req.body?.countOnly ? { unread: pwa.unreadCount(u.id) } : pwa.inbox(u.id));
  });
  router.post('/inbox/read', rateLimit(60, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token); if (!u) return res.status(401).json({ error: 'invalid_session' });
    if (req.body?.clicked) return res.json(pwa.inboxClick(u.id, req.body.clicked));
    res.json(pwa.markRead(u.id, req.body?.ids));
  });

  // Meu cadastro: situação, contato, códigos, endereço/declarações, dados pessoais e envio dos documentos
  const acc = (req, res) => { const u = userFromToken(req.body?.token); if (!u) res.status(401).json({ error: 'invalid_session' }); return u; };
  const reply = (res, r) => res.status(r.error ? (['email_taken', 'phone_taken', 'cpf_taken'].includes(r.error) ? 409 : 400) : 200).json(r);
  router.post('/account/status', rateLimit(60, 60_000), (req, res) => { const u = acc(req, res); if (u) res.json(kyc.status(u.id)); });
  // verificação em duas etapas por e-mail
  router.post('/account/2fa/status', rateLimit(60, 60_000), (req, res) => { const u = acc(req, res); if (u) res.json(twoFactor.status(u.id)); });
  router.post('/account/2fa/start', rateLimit(6, 60_000), async (req, res) => { const u = acc(req, res); if (u) reply(res, await twoFactor.startChange(u.id, req.body?.purpose)); });
  router.post('/account/2fa/confirm', rateLimit(15, 60_000), (req, res) => { const u = acc(req, res); if (u) reply(res, twoFactor.confirmChange(u.id, req.body?.purpose, req.body?.code)); });
  router.post('/account/2fa/forget-devices', rateLimit(10, 60_000), (req, res) => { const u = acc(req, res); if (u) res.json({ ok: true, removed: twoFactor.forgetDevices(u.id) }); });
  router.post('/account/contact', rateLimit(10, 60_000), (req, res) => { const u = acc(req, res); if (u) reply(res, kyc.setContact(u.id, { email: req.body?.email, phone: req.body?.phone })); });
  router.post('/account/send-code', rateLimit(6, 60_000), async (req, res) => { const u = acc(req, res); if (u) reply(res, await kyc.sendCode(u.id, req.body?.channel)); });
  router.post('/account/confirm-code', rateLimit(15, 60_000), (req, res) => { const u = acc(req, res); if (u) reply(res, kyc.confirmCode(u.id, req.body?.channel, req.body?.code)); });
  router.post('/account/profile', rateLimit(10, 60_000), (req, res) => { const u = acc(req, res); if (u) reply(res, kyc.saveProfile(u.id, { address: req.body?.address, declarations: req.body?.declarations })); });
  router.post('/account/identity', rateLimit(5, 60_000), async (req, res) => {
    const u = acc(req, res); if (!u) return;
    const r = kyc.saveIdentity(u.id, { fullName: req.body?.fullName, cpf: req.body?.cpf, birthDate: req.body?.birthDate });
    if (r.error) return reply(res, r);
    const v = await retryVerification(u.id).catch(() => ({}));
    res.json({ ok: true, verification: v.verification || 'pending' });
  });
  router.post('/account/documents/submit', rateLimit(5, 60_000), (req, res) => { const u = acc(req, res); if (u) reply(res, kyc.submitDocuments(u.id)); });

  // Estatísticas, rakeback e suporte do próprio jogador
  const me = (req, res) => { const u = userFromToken(req.body?.token); if (!u) res.status(401).json({ error: 'invalid_session' }); return u; };
  router.post('/me/stats', rateLimit(40, 60_000), (req, res) => { const u = me(req, res); if (u) res.json(playerStats.statsOf(u.id)); });
  router.post('/rakeback/status', rateLimit(40, 60_000), (req, res) => { const u = me(req, res); if (u) res.json(rakeback.status(u.id)); });
  router.post('/rakeback/claim', rateLimit(10, 60_000), async (req, res) => {
    const u = me(req, res); if (!u) return;
    const r = await rakeback.claim(u.id, req.body?.wallet);
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/support/mine', rateLimit(40, 60_000), (req, res) => {
    const u = me(req, res); if (!u) return;
    const out = support.mine(u.id);
    if (req.body?.markRead) support.markRead(u.id);
    res.json(out);
  });
  router.post('/support/open', rateLimit(5, 60_000), (req, res) => {
    const u = me(req, res); if (!u) return;
    const r = support.open(u, { topic: req.body?.topic, text: req.body?.text, lobbyId: req.body?.lobbyId, handId: req.body?.handId });
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/support/reply', rateLimit(10, 60_000), (req, res) => {
    const u = me(req, res); if (!u) return;
    const r = support.reply(req.body?.id, { author: u.username, fromHouse: false, text: req.body?.text, userId: u.id });
    res.status(r.error ? (r.error === 'not_found' ? 404 : 400) : 200).json(r);
  });
  router.post('/rg/status', rateLimit(30, 60_000), (req, res) => { const u = rgUser(req, res); if (u) res.json(rg.status(u.id)); });
  router.post('/rg/limits', rateLimit(20, 60_000), (req, res) => {
    const u = rgUser(req, res); if (!u) return;
    const r = rg.setLimits(u.id, req.body?.limits && typeof req.body.limits === 'object' ? req.body.limits : {});
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/rg/block', rateLimit(10, 60_000), (req, res) => {
    const u = rgUser(req, res); if (!u) return;
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'confirm_required' });
    const r = rg.block(u.id, req.body?.kind, req.body?.period);
    if (r.ok) hooks.rgBlocked?.(u.id);
    res.status(r.error ? 400 : 200).json(r);
  });
  // Taxa da casa paga pelo jogador (mesas e inscrições), por dia e carteira.
  router.post('/rake', rateLimit(30, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    res.json(house.playerRake(u.id, { days: req.body?.days }));
  });
  // Vitrine pública da Arena (home): sem login, só contagens.
  const arena = (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ tournaments: tournaments.publicList(), tables: hooks.publicTables?.() || [], cardTables: hooks.publicCardTables?.() || [] }); };
  // Ranking público de fichas virtuais (só nome de usuário e total).
  const rankingRoute = (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ ranking: topRanking(30) }); };
  router.get('/ranking', rateLimit(30, 60_000), rankingRoute);
  router.post('/ranking', rateLimit(30, 60_000), rankingRoute);
  router.get('/arena', rateLimit(60, 60_000), arena);
  router.post('/arena', rateLimit(60, 60_000), arena);
  // ---- Torneios: lista, inscrição e cancelamento da inscrição ----
  const tourUser = (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) { res.status(401).json({ error: 'invalid_session' }); return null; }
    return u;
  };
  const sendTours = (u, res) => {
    const roomIds = rooms.roomsForUser(u.id, u.isAdmin).map((r) => r.id);
    res.json({ tournaments: tournaments.list({ userId: u.id, roomIds }) });
  };
  router.post('/tournaments', rateLimit(60, 60_000), (req, res) => { const u = tourUser(req, res); if (u) sendTours(u, res); });
  router.post('/tournaments/register', rateLimit(30, 60_000), async (req, res) => {
    const u = tourUser(req, res); if (!u) return;
    const t = tournaments.getRaw(String(req.body.id || ''));
    if (!t) return res.status(404).json({ error: 'not_found' });
    if (!rooms.canAccess(u.id, u.isAdmin, t.room_id)) return res.status(403).json({ error: 'no_room_access' });
    const play = rg.canPlay(u.id);
    if (play.error) return res.status(403).json({ error: play.error, message: play.message });
    if (t.entry_wallet === 'purchased') {
      const ready = kyc.moneyReady(u.id);
      if (ready.error) return res.status(403).json({ error: ready.error, message: ready.message });
    }
    const r = await tournaments.register(t.id, u, req.body.expect && typeof req.body.expect === 'object' ? req.body.expect : null);
    if (r.error) return res.status(400).json({ error: r.error });
    hooks.tournamentChanged?.();
    sendTours(u, res);
  });
  router.post('/tournaments/unregister', rateLimit(30, 60_000), (req, res) => {
    const u = tourUser(req, res); if (!u) return;
    const r = tournaments.unregister(String(req.body.id || ''), u.id);
    if (r.error) return res.status(400).json({ error: r.error });
    hooks.tournamentChanged?.();
    sendTours(u, res);
  });
  router.post('/bonus', rateLimit(10, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    const r = claimDailyBonus(u.id);
    res.status(r.error ? 400 : 200).json(r);
  });
  return router;
}
