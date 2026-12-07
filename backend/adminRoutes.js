// backend/adminRoutes.js — API do painel de administração (somente conta admin)
import express from 'express';
import { db } from './db.js';
import { userFromToken, rateLimit, deleteSessionsFor, ledger, identitySummary, retryVerification } from './auth.js';
import { registrationMode } from './registration.js';
import { isAdminName } from './config.js';
import * as rooms from './rooms.js';
import * as wallet from './wallet.js';
import * as official from './official.js';
import * as tournaments from './tournaments.js';
import * as handLog from './handLog.js';
import * as settings from './settings.js';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const MAX_ADJUST = 1_000_000_000;

export function createAdminRouter(hooks = {}) {
  const router = express.Router();
  router.use(express.json({ limit: '4kb' }));
  router.use(rateLimit(120, 60_000));

  // Toda rota de admin passa por aqui: token válido + conta de administrador.
  router.use((req, res, next) => {
    const u = userFromToken(req.body?.token);
    if (!u || !u.isAdmin) return res.status(403).json({ error: 'forbidden' });
    req.admin = u;
    next();
  });

  const ok = (res, body = {}) => res.json({ ok: true, ...body });
  const fail = (res, error, status = 400) => res.status(status).json({ error });
  const auditBots = (admin, tableId, tableName, allow, via) => settings.logAudit(admin, allow ? 'bots_enabled' : 'bots_disabled', {
    targetType: 'official_table', targetId: tableId, targetName: tableName, detail: { allowBots: allow, via },
  });
  const targetUser = (id) => db.prepare('SELECT id, username, status FROM users WHERE id = ?').get(String(id || ''));

  router.post('/users', (req, res) => {
    const users = db.prepare('SELECT id, username, status, verification, chips, created_at FROM users ORDER BY created_at DESC').all();
    const links = db.prepare('SELECT user_id, room_id FROM room_members').all();
    const byUser = new Map();
    for (const l of links) { if (!byUser.has(l.user_id)) byUser.set(l.user_id, []); byUser.get(l.user_id).push(l.room_id); }
    res.json({
      mode: registrationMode(),
      // Só nome e CPF mascarado; nascimento e CPF completo nunca saem do servidor.
      users: users.map((u) => ({ ...u, isAdmin: isAdminName(u.username), rooms: byUser.get(u.id) || [], identity: identitySummary(u.id) })),
    });
  });

  router.post('/approve', (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    db.prepare("UPDATE users SET status = 'approved' WHERE id = ?").run(u.id);
    // Já pode liberar salas na mesma ação.
    for (const roomId of Array.isArray(req.body.roomIds) ? req.body.roomIds : []) rooms.addMember(String(roomId), u.id);
    hooks.onMembershipChanged?.(u.id);
    ok(res);
  });

  // Refaz a consulta cadastral (ex.: o provedor estava fora do ar). Não aprova ninguém.
  router.post('/verify', async (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    const r = await retryVerification(u.id);
    if (r.error) return fail(res, r.error);
    ok(res, { verification: r.verification });
  });

  // Recusar = apagar um cadastro que ainda está pendente.
  router.post('/reject', (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    if (u.status !== 'pending') return fail(res, 'not_pending');
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
    ok(res);
  });

  router.post('/block', (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    if (isAdminName(u.username)) return fail(res, 'cannot_block_admin');
    db.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").run(u.id);
    deleteSessionsFor(u.id);
    hooks.onUserBlocked?.(u.id);
    ok(res);
  });

  router.post('/unblock', (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    db.prepare("UPDATE users SET status = 'approved' WHERE id = ? AND status = 'blocked'").run(u.id);
    ok(res);
  });

  // Ajuste manual de fichas (positivo ou negativo), sempre registrado.
  router.post('/adjust-chips', (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    const amount = Math.trunc(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > MAX_ADJUST) return fail(res, 'invalid_amount');
    const done = amount > 0 ? wallet.credit(u.id, amount, 'admin_adjust') : wallet.debit(u.id, -amount, 'admin_adjust');
    if (!done) return fail(res, 'insufficient_funds');
    ok(res, { chips: wallet.getBalance(u.id) });
  });

  // Extrato de qualquer jogador (ou de todos, sem userId).
  router.post('/ledger', (req, res) => {
    const limit = Math.min(Math.max(Math.floor(Number(req.body.limit)) || 100, 1), 500);
    if (req.body.userId) {
      const u = targetUser(req.body.userId);
      if (!u) return fail(res, 'user_not_found', 404);
      return res.json({ entries: wallet.listLedger(u.id, limit) });
    }
    const entries = db.prepare(`SELECT l.id, u.username, l.delta, l.reason, l.ref, l.balance_after AS balance, l.created_at AS at
                                FROM chip_ledger l JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT ?`).all(limit);
    res.json({ entries });
  });

  // Cópia de segurança do banco inteiro (contas, fichas, extrato). Só o admin baixa.
  router.post('/backup', (req, res) => {
    const file = path.join(os.tmpdir(), `spc-backup-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    try {
      db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      res.download(file, `submundo-poker-backup-${stamp}.db`, () => fs.rm(file, { force: true }, () => {}));
    } catch (e) {
      console.error('backup falhou:', e.message);
      fs.rm(file, { force: true }, () => {});
      res.status(500).json({ error: 'backup_failed' });
    }
  });

  // ---- Mesas oficiais ----
  router.post('/official-list', (req, res) => {
    const list = official.listOfficial().map((o) => ({ ...o, ...(hooks.officialStatus?.(o.id) || { open: false }) }));
    res.json({ tables: list });
  });

  router.post('/official-save', (req, res) => {
    const n = official.normalize(req.body);
    if (n.error) return fail(res, n.error);
    const id = req.body.id ? String(req.body.id) : null;
    const before = id ? official.getOfficialRaw(id) : null;
    const r = official.saveOfficial(id, n.data);
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
    const wasAllowed = !!before?.allow_bots;
    if (n.data.allowBots !== wasAllowed) auditBots(req.admin, r.id, n.data.name, n.data.allowBots, 'formulario');
    // A permissão de bots vale na hora, mesmo com gente sentada (não depende de reiniciar a mesa).
    hooks.botSettingChanged?.(r.id);
    // Mesa nova abre na hora; ao editar, reabre (mesa vazia) para aplicar as novas regras.
    let applied = true;
    if (id) applied = hooks.closeOfficial?.(id) !== false;
    if (applied) hooks.openOfficial?.(r.id);
    ok(res, { id: r.id, applied });
  });

  // Reiniciar: aplica as regras salvas. Com gente sentada, a mesa fecha ao fim da mão e reabre limpa.
  router.post('/official-reopen', (req, res) => {
    const id = String(req.body.id || '');
    if (!official.getOfficialRaw(id)) return fail(res, 'not_found', 404);
    if (!official.getOfficialRaw(id).enabled) { hooks.enableOfficial?.(id); return ok(res); }
    hooks.closeOfficial?.(id, { force: true, reopen: true });
    hooks.openOfficial?.(id); // abre se estava fechada; não faz nada se o fechamento está pendente
    ok(res);
  });

  // Encerrar: a mão ativa termina, o saldo da mesa volta uma única vez e a mesa fica fechada até ser reaberta.
  router.post('/official-close', (req, res) => {
    const id = String(req.body.id || '');
    if (!official.getOfficialRaw(id)) return fail(res, 'not_found', 404);
    hooks.disableOfficial?.(id);
    ok(res);
  });

  router.post('/official-delete', (req, res) => {
    const id = String(req.body.id || '');
    if (!official.getOfficialRaw(id)) return fail(res, 'not_found', 404);
    hooks.closeOfficial?.(id, { force: true });
    official.deleteOfficial(id);
    ok(res);
  });

  // ---- Bots por mesa (liga/desliga sem reiniciar a mesa) ----
  router.post('/table-bots', (req, res) => {
    const id = String(req.body.id || '');
    const allow = req.body.allow === true;
    if (typeof req.body.allow !== 'boolean') return fail(res, 'invalid_value');
    const before = official.getOfficialRaw(id);
    if (!before) return fail(res, 'not_found', 404);
    const r = official.setAllowBots(id, allow);
    if (r.error) return fail(res, r.error);
    if (!!before.allow_bots !== allow) auditBots(req.admin, id, r.name, allow, 'lista');
    hooks.botSettingChanged?.(id);
    ok(res, { allowBots: allow });
  });

  // ---- Resumo, configurações, aviso do lobby e registro de alterações ----
  router.post('/summary', (req, res) => res.json({ summary: hooks.summary?.() || {} }));

  router.post('/settings', (req, res) => res.json({
    manualApproval: settings.manualApproval(),
    registrationMode: registrationMode(), // só leitura aqui: a maioridade continua vindo do servidor (REGISTRATION_MODE)
    notice: settings.getNotice(),
    publicRoomId: settings.publicRoomId(),
    rooms: rooms.listRooms().map((r) => ({ id: r.id, name: r.name })),
  }));

  router.post('/settings-set', (req, res) => {
    const hasManual = req.body.manualApproval !== undefined;
    const hasPublic = req.body.publicRoomId !== undefined;
    if (!hasManual && !hasPublic) return fail(res, 'invalid_value');
    if (hasManual && typeof req.body.manualApproval !== 'boolean') return fail(res, 'invalid_value');
    if (hasPublic && req.body.publicRoomId !== null && !rooms.getRoom(String(req.body.publicRoomId))) return fail(res, 'not_found');
    if (hasManual) {
      const was = settings.manualApproval();
      const now = req.body.manualApproval;
      if (was !== now) {
        settings.setSetting('manual_approval', now ? '1' : '0', req.admin.username);
        settings.logAudit(req.admin, 'manual_approval', { targetType: 'setting', targetId: 'manual_approval', targetName: 'Aprovação manual de novos cadastros', detail: { from: was, to: now } });
      }
    }
    let added = 0;
    if (hasPublic) {
      const was = settings.publicRoomId();
      const now = req.body.publicRoomId === null ? null : String(req.body.publicRoomId);
      if (was !== now) {
        if (now) { settings.setSetting('public_room', now, req.admin.username); added = rooms.addAllApproved(now); }
        else settings.deleteSetting('public_room');
        settings.logAudit(req.admin, 'public_room', { targetType: 'setting', targetId: 'public_room', targetName: 'Sala pública', detail: { from: was, to: now, added } });
        hooks.publicRoomChanged?.();
      }
    }
    ok(res, { manualApproval: settings.manualApproval(), publicRoomId: settings.publicRoomId(), added });
  });

  router.post('/notice-publish', (req, res) => {
    const r = settings.publishNotice(req.body.text, req.admin.username);
    if (r.error) return fail(res, r.error);
    settings.logAudit(req.admin, 'notice_published', { targetType: 'setting', targetId: 'lobby_notice', targetName: 'Aviso do lobby', detail: { text: r.notice.text } });
    hooks.noticeChanged?.();
    ok(res, { notice: r.notice });
  });
  router.post('/notice-clear', (req, res) => {
    if (settings.getNotice()) {
      settings.clearNotice();
      settings.logAudit(req.admin, 'notice_cleared', { targetType: 'setting', targetId: 'lobby_notice', targetName: 'Aviso do lobby' });
      hooks.noticeChanged?.();
    }
    ok(res);
  });

  router.post('/audit', (req, res) => res.json({ entries: settings.listAudit(req.body.limit) }));

  // ---- Torneios agendados ----
  router.post('/tournament-list', (req, res) => {
    const rows = tournaments.list({ roomIds: null });
    res.json({ tournaments: rows.map((t) => ({ ...t, entries: tournaments.entries(t.id) })) });
  });
  router.post('/tournament-save', (req, res) => {
    const n = tournaments.normalize(req.body);
    if (n.error) return fail(res, n.error);
    if (req.body.id) {
      const r = tournaments.update(String(req.body.id), n.data);
      if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
      return ok(res, { id: r.id });
    }
    const id = tournaments.create(n.data);
    hooks.tournamentChanged?.();
    ok(res, { id });
  });
  router.post('/tournament-cancel', (req, res) => {
    const id = String(req.body.id || '');
    if (!tournaments.getRaw(id)) return fail(res, 'not_found', 404);
    const done = hooks.cancelTournament?.(id, String(req.body.reason || 'cancelado pelo administrador').slice(0, 120));
    if (!done) return fail(res, 'tournament_closed');
    ok(res);
  });

  // ---- Histórico de mãos (consulta por ID) ----
  router.post('/hand', (req, res) => {
    const h = handLog.getHand(req.body.id);
    if (!h) return fail(res, 'not_found', 404);
    res.json({ hand: h });
  });
  router.post('/hands', (req, res) => res.json({ hands: handLog.listHands({ q: req.body.q, limit: req.body.limit }) }));

  router.post('/rooms', (req, res) => res.json({ rooms: rooms.listRooms() }));

  router.post('/room-create', (req, res) => {
    const r = rooms.createRoom(req.body.name, req.body.description);
    if (r.error) return fail(res, r.error);
    ok(res, r);
  });

  router.post('/room-update', (req, res) => {
    const r = rooms.updateRoom(String(req.body.roomId || ''), req.body.name, req.body.description);
    if (r.error) return fail(res, r.error);
    hooks.onRoomsChanged?.();
    ok(res, r);
  });

  router.post('/room-delete', (req, res) => {
    const roomId = String(req.body.roomId || '');
    if (hooks.roomHasTables?.(roomId)) return fail(res, 'room_has_tables');
    for (const oid of official.officialForRoom(roomId)) hooks.closeOfficial?.(oid, { force: true });
    const members = rooms.roomMemberIds(roomId);
    const r = rooms.deleteRoom(roomId);
    if (r.error) return fail(res, r.error, 404);
    for (const id of members) hooks.onMembershipChanged?.(id);
    ok(res);
  });

  router.post('/room-members', (req, res) => {
    const roomId = String(req.body.roomId || '');
    if (!rooms.getRoom(roomId)) return fail(res, 'not_found', 404);
    const members = db.prepare(`SELECT u.id, u.username, u.status FROM room_members m
      JOIN users u ON u.id = m.user_id WHERE m.room_id = ? ORDER BY u.username COLLATE NOCASE`).all(roomId);
    res.json({ members });
  });

  router.post('/member-add', (req, res) => {
    const userId = String(req.body.userId || '');
    const r = rooms.addMember(String(req.body.roomId || ''), userId);
    if (r.error) return fail(res, r.error, 404);
    hooks.onMembershipChanged?.(userId);
    ok(res);
  });

  router.post('/member-remove', (req, res) => {
    const userId = String(req.body.userId || '');
    rooms.removeMember(String(req.body.roomId || ''), userId);
    hooks.onMembershipChanged?.(userId);
    ok(res);
  });

  return router;
}
