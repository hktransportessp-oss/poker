// backend/authRoutes.js
import express from 'express';
import { register, login, logout, userFromToken, rateLimit } from './auth.js';
import { createAdminRouter } from './adminRoutes.js';
import { claimDailyBonus, bonusReadyAt, getBalance, listLedger } from './wallet.js';

export function createAuthRouter(hooks = {}) {
  const router = express.Router();
  router.use('/admin', createAdminRouter(hooks));
  router.use(express.json({ limit: '4kb' }));

  router.post('/register', rateLimit(5, 60_000), (req, res) => {
    const r = register(req.body?.username, req.body?.password);
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/login', rateLimit(10, 60_000), (req, res) => {
    const r = login(req.body?.username, req.body?.password);
    res.status(r.error ? 401 : 200).json(r);
  });
  router.post('/logout', (req, res) => {
    logout(req.body?.token);
    res.json({ ok: true });
  });
  router.post('/me', rateLimit(60, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    res.json({ username: u.username, chips: getBalance(u.id), bonusReadyAt: bonusReadyAt(u.id), isAdmin: u.isAdmin });
  });
  // Extrato: o jogador consulta as próprias movimentações de fichas.
  router.post('/ledger', rateLimit(30, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    res.json({ chips: getBalance(u.id), entries: listLedger(u.id, req.body?.limit) });
  });
  router.post('/bonus', rateLimit(10, 60_000), (req, res) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(401).json({ error: 'invalid_session' });
    const r = claimDailyBonus(u.id);
    res.status(r.error ? 400 : 200).json(r);
  });
  return router;
}
