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
import * as twoFactor from './twoFactor.js';
import * as mailSettings from './mailSettings.js';
import * as packages from './packages.js';
import * as perms from './permissions.js';
import * as finance from './finance.js';
import * as house from './house.js';
import * as security from './security.js';
import * as rg from './rg.js';
import * as monitor from './monitor.js';
import * as withdrawals from './purchased/withdrawals.js';
import * as support from './support.js';
import * as kyc from './kyc.js';
import * as pwa from './pwa.js';
import * as rakeback from './rakeback.js';
import * as cardAdmin from './cardgames/admin.js';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const MAX_ADJUST = 1_000_000_000;

export function createAdminRouter(hooks = {}) {
  const router = express.Router();
  router.use(express.json({ limit: '4kb' }));
  router.use(rateLimit(120, 60_000));

  // Toda rota de admin passa por aqui: token válido + proprietário (conta de administrador) OU alguém com permissão delegada.
  // Quem tem só permissões delegadas alcança apenas as rotas da sua permissão; o resto é do proprietário.
  const ROUTE_PERMISSION = {
    '/package-list': 'packages_edit', '/package-save': 'packages_edit', '/package-toggle': 'packages_edit',
    '/official-list': 'tables_config', '/official-save': 'tables_config',
    '/card-tables': 'tables_config', '/card-table-save': 'tables_config',
    '/tournament-list': 'tournaments_config', '/tournament-save': 'tournaments_config', '/tournament-cancel': 'tournaments_config',
    '/pwa-overview': 'notifications', '/pwa-installs': 'notifications', '/campaigns': 'notifications',
    '/campaign-estimate': 'notifications_send', '/campaign-test': 'notifications_send', '/campaign-send': 'notifications_send', '/campaign-cancel': 'notifications_send',
    '/rooms': '*', '/my-permissions': '*',
  };
  router.use((req, res, next) => {
    const u = userFromToken(req.body?.token);
    if (!u) return res.status(403).json({ error: 'forbidden' });
    if (u.isAdmin) { req.admin = u; req.owner = true; req.perms = Object.keys(perms.PERMISSIONS); return next(); }
    const mine = perms.permissionsOf(u.id);
    const need = ROUTE_PERMISSION[req.path];
    if (!mine.length || need === undefined || (need !== '*' && !mine.includes(need))) return res.status(403).json({ error: 'forbidden' });
    req.admin = u; req.owner = false; req.perms = mine;
    next();
  });

  const ok = (res, body = {}) => res.json({ ok: true, ...body });
  const fail = (res, error, status = 400) => res.status(status).json({ error });
  const auditBots = (admin, tableId, tableName, allow, via) => settings.logAudit(admin, allow ? 'bots_enabled' : 'bots_disabled', {
    targetType: 'official_table', targetId: tableId, targetName: tableName, detail: { allowBots: allow, via },
  });
  const targetUser = (id) => db.prepare('SELECT id, username, status FROM users WHERE id = ?').get(String(id || ''));

  router.post('/users', (req, res) => {
    const users = db.prepare('SELECT id, username, status, verification, chips, created_at, two_factor AS twoFactor FROM users ORDER BY created_at DESC').all();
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

  // Envio de e-mail (códigos do cadastro e da verificação em duas etapas). Só o dono. A chave nunca volta para a tela.
  router.post('/mail-config', (req, res) => res.json(mailSettings.summary()));
  router.post('/mail-config-save', (req, res) => {
    const r = mailSettings.save({ provider: String(req.body?.provider || ''), from: req.body?.from, apiKey: req.body?.apiKey }, req.admin.username);
    if (r.error) return fail(res, r.error);
    settings.logAudit(req.admin, 'mail_config_saved', { targetType: 'setting', targetId: 'mail_config', targetName: 'Envio de e-mail', detail: { provider: r.provider, from: r.from, keyEnding: r.keyEnding } });
    ok(res, r);
  });
  router.post('/mail-config-clear', (req, res) => {
    const r = mailSettings.clear();
    settings.logAudit(req.admin, 'mail_config_cleared', { targetType: 'setting', targetId: 'mail_config', targetName: 'Envio de e-mail' });
    ok(res, r);
  });
  let lastMailTest = 0;
  router.post('/mail-test', async (req, res) => {
    if (Date.now() - lastMailTest < 15_000) return fail(res, 'wait', 429);
    lastMailTest = Date.now();
    const r = await mailSettings.test(req.body?.to);
    return r.error ? fail(res, r.error, r.error === 'invalid_email' ? 400 : 503) : ok(res);
  });

  // Suporte: jogador que perdeu o acesso ao e-mail. Desliga a verificação em duas etapas, encerra as sessões e
  // esquece os aparelhos lembrados. Só o dono; nunca na conta do admin (essa se recupera pelo terminal da VPS).
  router.post('/user-2fa-off', (req, res) => {
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    if (isAdminName(u.username)) return fail(res, 'cannot_change_admin');
    twoFactor.setOff(u.id);
    deleteSessionsFor(u.id);
    settings.logAudit(req.admin, 'two_factor_off', { targetType: 'user', targetId: u.id, targetName: u.username, detail: { by: 'admin' } });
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
    // Entradas e regras da mesa: quem mudou, valor anterior, valor novo e data (a data é a do registro).
    settings.logChanges(req.admin, id ? 'table_updated' : 'table_created', { targetType: 'official_table', targetId: r.id, targetName: n.data.name },
      before ? { wallet: before.wallet || 'training', minBuy: before.min_buy ?? before.starting_chips, maxBuy: before.max_buy ?? before.starting_chips, smallBlind: before.small_blind, bigBlind: before.big_blind, capacity: before.capacity, mode: before.mode, name: before.name } : null,
      { wallet: n.data.wallet, minBuy: n.data.minBuy, maxBuy: n.data.maxBuy, smallBlind: n.data.smallBlind, bigBlind: n.data.bigBlind, capacity: n.data.capacity, mode: n.data.mode, name: n.data.name },
      ['wallet', 'minBuy', 'maxBuy', 'smallBlind', 'bigBlind', 'capacity', 'mode', 'name']);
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
  const TOUR_FIELDS = ['name', 'entryWallet', 'entryFee', 'startingChips', 'maxPlayers', 'minPlayers', 'startAt', 'smallBlind', 'levelMinutes'];
  const tourSnap = (t) => t && { name: t.name, entryWallet: t.entry_wallet || 'free', entryFee: t.entry_fee || 0, startingChips: t.starting_chips, maxPlayers: t.max_players, minPlayers: t.min_players, startAt: t.start_at, smallBlind: t.small_blind, levelMinutes: t.level_minutes };
  router.post('/tournament-save', (req, res) => {
    const n = tournaments.normalize(req.body);
    if (n.error) return fail(res, n.error);
    if (req.body.id) {
      const before = tourSnap(tournaments.getRaw(String(req.body.id)));
      const r = tournaments.update(String(req.body.id), n.data);
      if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
      settings.logChanges(req.admin, 'tournament_updated', { targetType: 'tournament', targetId: r.id, targetName: n.data.name }, before, tourSnap(tournaments.getRaw(r.id)), TOUR_FIELDS);
      return ok(res, { id: r.id });
    }
    const id = tournaments.create(n.data);
    settings.logChanges(req.admin, 'tournament_created', { targetType: 'tournament', targetId: id, targetName: n.data.name }, null, tourSnap(tournaments.getRaw(id)), TOUR_FIELDS);
    hooks.tournamentChanged?.();
    ok(res, { id });
  });
  router.post('/tournament-cancel', (req, res) => {
    const id = String(req.body.id || '');
    const t = tournaments.getRaw(id);
    if (!t) return fail(res, 'not_found', 404);
    const done = hooks.cancelTournament?.(id, String(req.body.reason || 'cancelado pelo administrador').slice(0, 120));
    if (!done) return fail(res, 'tournament_closed');
    settings.logAudit(req.admin, 'tournament_cancelled', { targetType: 'tournament', targetId: id, targetName: t.name, detail: { reason: String(req.body.reason || 'cancelado pelo administrador').slice(0, 120), refund: t.entry_wallet !== 'free' ? { wallet: t.entry_wallet, fee: t.entry_fee } : null } });
    ok(res);
  });

  // ---- Pacotes de fichas (permissão: packages_edit) ----
  const PKG_ERR_STATUS = (e) => (e === 'not_found' ? 404 : 400);
  router.post('/package-list', (req, res) => res.json({ packages: packages.listAll() }));
  router.post('/package-save', (req, res) => {
    const n = packages.normalize(req.body);
    if (n.error) return fail(res, n.error);
    if (req.body.id) {
      const r = packages.update(String(req.body.id), n.data, req.admin.username);
      if (r.error) return fail(res, r.error, PKG_ERR_STATUS(r.error));
      settings.logChanges(req.admin, 'package_updated', { targetType: 'package', targetId: r.after.id, targetName: r.after.name }, r.before, r.after, packages.AUDIT_FIELDS);
      return ok(res, { package: r.after });
    }
    const p = packages.create(n.data, req.admin.username);
    settings.logChanges(req.admin, 'package_created', { targetType: 'package', targetId: p.id, targetName: p.name }, null, p, packages.AUDIT_FIELDS);
    ok(res, { package: p });
  });
  router.post('/package-toggle', (req, res) => {
    if (typeof req.body.active !== 'boolean') return fail(res, 'invalid_value');
    const r = packages.setActive(String(req.body.id || ''), req.body.active, req.admin.username);
    if (r.error) return fail(res, r.error, PKG_ERR_STATUS(r.error));
    settings.logChanges(req.admin, r.after.active ? 'package_activated' : 'package_deactivated', { targetType: 'package', targetId: r.after.id, targetName: r.after.name }, r.before, r.after, ['active']);
    ok(res, { package: r.after });
  });

  // ---- Permissões (só o proprietário decide quem usa cada uma) ----
  router.post('/my-permissions', (req, res) => res.json({ owner: !!req.owner, permissions: req.perms }));
  router.post('/permissions-list', (req, res) => {
    if (!req.owner) return fail(res, 'forbidden', 403);
    res.json({ available: Object.entries(perms.PERMISSIONS).map(([id, label]) => ({ id, label })), grants: perms.listGrants() });
  });
  router.post('/permission-set', (req, res) => {
    if (!req.owner) return fail(res, 'forbidden', 403);
    if (typeof req.body.allowed !== 'boolean') return fail(res, 'invalid_value');
    if (!perms.isPermission(req.body.permission)) return fail(res, 'invalid_permission');
    const u = targetUser(req.body.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    if (isAdminName(u.username)) return fail(res, 'owner_has_all');
    if (req.body.allowed && u.status !== 'approved') return fail(res, 'user_not_active');
    const r = perms.setPermission(u.id, req.body.permission, req.body.allowed, req.admin.username);
    if (r.changed) settings.logChanges(req.admin, req.body.allowed ? 'permission_granted' : 'permission_revoked', { targetType: 'user', targetId: u.id, targetName: u.username },
      { [req.body.permission]: !req.body.allowed }, { [req.body.permission]: req.body.allowed }, [req.body.permission]);
    ok(res, { grants: perms.listGrants() });
  });

  // ---- Financeiro (só o proprietário): prêmios e resumo. Pagamentos em reais são SIMULADOS nesta etapa. ----
  const ownerOnly = (req, res) => { if (req.owner) return true; fail(res, 'forbidden', 403); return false; };
  // ---- Segurança: alertas de conluio, várias contas, ritmo de robô e conferência do dinheiro ----
  router.post('/security-alerts', (req, res) => {
    if (!ownerOnly(req, res)) return;
    res.json({ alerts: security.listAlerts({ status: req.body?.status || 'open' }), open: security.openAlertCount(), lastCheck: monitor.lastReport(), rgBlocks: rg.activeBlocks() });
  });
  router.post('/security-review', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = security.reviewAlert(req.body?.id, req.body?.status, req.admin.username, req.body?.note);
    if (r.ok) settings.logAudit(req.admin, 'security_review', { targetType: 'alert', targetId: String(req.body?.id), detail: req.body?.status });
    res.status(r.error ? 400 : 200).json(r);
  });
  router.post('/security-user', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const u = targetUser(req.body?.userId);
    if (!u) return fail(res, 'user_not_found', 404);
    res.json({ profile: security.userProfile(u.id), rg: rg.status(u.id) });
  });
  router.post('/security-check', async (req, res) => {
    if (!ownerOnly(req, res)) return;
    try { res.json({ report: await monitor.runChecks() }); } catch (e) { res.status(500).json({ error: 'server_error' }); }
  });

  // PWA e notificações: instalações detectadas, público, campanhas (caixa de mensagens e push)
  router.post('/pwa-overview', (req, res) => res.json(pwa.overview()));
  router.post('/pwa-installs', (req, res) => res.json({ installs: pwa.listInstalls(req.body || {}) }));
  router.post('/campaigns', (req, res) => res.json({ campaigns: pwa.listCampaigns() }));
  router.post('/campaign-estimate', (req, res) => { const r = pwa.estimate(req.body?.campaign || {}); if (r.error) return fail(res, r.error, 400); res.json(r); });
  router.post('/campaign-test', (req, res) => {
    // teste: só para a conta de quem dispara (caixa e/ou os aparelhos dela com push ativo)
    const r = pwa.createCampaign(req.body?.campaign || {}, req.admin.username, { testUserId: req.admin.id });
    if (r.error) return fail(res, r.error, 400);
    res.json(r);
  });
  router.post('/campaign-send', (req, res) => {
    if (req.body?.confirm !== true) return fail(res, 'confirm_required', 400);
    const r = pwa.createCampaign(req.body?.campaign || {}, req.admin.username);
    if (r.error) return fail(res, r.error, 400);
    settings.logAudit(req.admin, 'campaign_send', { targetType: 'campaign', targetId: String(r.id), detail: `${r.users} contas, ${r.subs} assinaturas` });
    res.json(r);
  });
  router.post('/campaign-cancel', (req, res) => {
    const r = pwa.cancelCampaign(req.body?.id);
    if (r.error) return fail(res, r.error, 409);
    settings.logAudit(req.admin, 'campaign_cancel', { targetType: 'campaign', targetId: String(req.body?.id) });
    res.json(r);
  });

  // Cadastros: documentos com selfie aguardando revisão
  router.post('/kyc-queue', (req, res) => { if (!ownerOnly(req, res)) return; res.json({ users: kyc.adminQueue(req.body?.status || 'submitted') }); });
  router.post('/kyc-document', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const d = kyc.readDocument(req.body?.id);
    if (!d) return fail(res, 'not_found', 404);
    settings.logAudit(req.admin, 'kyc_view_document', { targetType: 'document', targetId: String(req.body?.id) });
    res.set('Cache-Control', 'no-store').json({ mime: d.mime, data: d.data.toString('base64') });
  });
  router.post('/kyc-review', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = kyc.review(String(req.body?.userId || ''), req.body?.decision, req.admin.username, req.body?.reason);
    if (r.error) return fail(res, r.error, 400);
    settings.logAudit(req.admin, `kyc_${req.body.decision}`, { targetType: 'user', targetId: String(req.body.userId), detail: String(req.body?.reason || '').slice(0, 200) });
    res.json(r);
  });

  // Suporte: chamados dos jogadores
  router.post('/support-list', (req, res) => { if (!ownerOnly(req, res)) return; res.json(support.adminList(req.body?.status || 'open')); });
  router.post('/support-reply', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = support.reply(req.body?.id, { author: req.admin.username, fromHouse: true, text: req.body?.text });
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
    if (req.body?.close) support.setStatus(req.body.id, 'closed');
    res.json(r);
  });
  router.post('/support-status', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = support.setStatus(req.body?.id, req.body?.status);
    if (r.error) return fail(res, r.error, 400);
    res.json(r);
  });
  // Rakeback: percentual devolvido da taxa paga (0 = desligado)
  router.post('/rakeback-settings', (req, res) => {
    if (!ownerOnly(req, res)) return;
    if (req.body?.percent !== undefined) {
      const r = rakeback.setPercent(req.body.percent, req.admin.username);
      if (r.error) return fail(res, r.error, 400);
      settings.logAudit(req.admin, 'rakeback_percent', { detail: String(r.percent) });
    }
    res.json({ percent: rakeback.percent() });
  });

  // ---- Truco e Pife: mesas por modalidade e carteira, ativar/pausar e consulta de partidas ----
  router.post('/card-tables', (req, res) => res.json({ tables: cardAdmin.listTables(), live: hooks.cardLive?.() || [], owner: !!req.owner }));
  router.post('/card-table-save', (req, res) => {
    const n = cardAdmin.normalize(req.body);
    if (n.error) return fail(res, n.error);
    const id = req.body.id ? String(req.body.id) : null;
    const before = id ? db.prepare('SELECT * FROM card_tables WHERE id = ?').get(id) : null;
    // Mesa de fichas compradas: carteira e ativação são decisão do proprietário (dinheiro real)
    const touchesMoney = n.data.wallet === 'purchased' || before?.wallet === 'purchased';
    if (!req.owner && touchesMoney && (n.data.wallet !== (before?.wallet || n.data.wallet) || (n.data.active !== null && n.data.active !== !!before?.active) || !before)) {
      return fail(res, 'forbidden', 403);
    }
    const r = cardAdmin.saveTable(id, n.data, req.admin.username);
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
    settings.logChanges(req.admin, id ? 'card_table_updated' : 'card_table_created', { targetType: 'card_table', targetId: r.id, targetName: n.data.name },
      before ? { wallet: before.wallet, entry: before.entry, feePct: before.fee_pct, active: !!before.active, name: before.name } : null,
      { wallet: n.data.wallet, entry: n.data.entry, feePct: n.data.feePct, active: n.data.active === null ? !!before?.active : n.data.active, name: n.data.name },
      ['wallet', 'entry', 'feePct', 'active', 'name']);
    ok(res, { id: r.id });
  });
  router.post('/card-game-active', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = cardAdmin.setGameActive(String(req.body?.game || ''), String(req.body?.wallet || ''), !!req.body?.active, req.admin.username);
    if (r.error) return fail(res, r.error);
    settings.logAudit(req.admin, req.body?.active ? 'card_game_activated' : 'card_game_paused', { targetType: 'card_game', targetId: `${req.body.game}:${req.body.wallet}` });
    ok(res, r);
  });
  router.post('/card-matches', (req, res) => {
    if (!ownerOnly(req, res)) return;
    res.json({ matches: cardAdmin.listMatches(req.body || {}), totals: cardAdmin.totals({ days: req.body?.days }) });
  });

  // Saques: fila de revisão, aprovação e recusa (as fichas voltam ao jogador).
  router.post('/withdrawals', (req, res) => {
    if (!ownerOnly(req, res)) return;
    res.json(withdrawals.adminList({ status: req.body?.status || 'review' }));
  });
  router.post('/withdrawal-approve', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = withdrawals.approve(req.body?.id, req.admin.username);
    if (r.error) return fail(res, r.error, 409);
    settings.logAudit(req.admin, 'withdrawal_approve', { targetType: 'withdrawal', targetId: String(req.body?.id) });
    res.json(r);
  });
  router.post('/withdrawal-reject', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = withdrawals.reject(req.body?.id, req.admin.username, req.body?.note);
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 409);
    settings.logAudit(req.admin, 'withdrawal_reject', { targetType: 'withdrawal', targetId: String(req.body?.id), detail: String(req.body?.note || '').slice(0, 200) });
    res.json(r);
  });

  // Receita da casa: taxa das mesas e das inscrições, por dia e por mesa, e saldo das contas da casa no livro-razão.
  router.post('/house-report', async (req, res) => {
    if (!ownerOnly(req, res)) return;
    try { res.json(await house.report({ days: req.body?.days })); } catch (e) { res.status(500).json({ error: 'server_error' }); }
  });
  router.post('/finance-summary', (req, res) => { if (ownerOnly(req, res)) res.json({ summary: finance.summary(), prizes: finance.listPrizes() }); });
  router.post('/prize-save', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = finance.registerPrize(req.body, req.admin.username);
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
    settings.logAudit(req.admin, 'prize_registered', { targetType: 'prize', targetId: r.prize.id, targetName: r.prize.tournamentName,
      detail: { tournamentId: r.prize.tournamentId, winner: r.prize.username, place: r.prize.place, amountCents: r.prize.amountCents } });
    ok(res, { prize: r.prize });
  });
  router.post('/prize-pay', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = finance.paySimulated(String(req.body.id || ''), req.admin.username);
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
    settings.logChanges(req.admin, 'prize_paid_simulated', { targetType: 'prize', targetId: r.prize.id, targetName: `${r.prize.tournamentName} · ${r.prize.username}` }, { status: 'registered' }, { status: 'paid_simulated' }, ['status']);
    ok(res, { prize: r.prize });
  });
  router.post('/prize-cancel', (req, res) => {
    if (!ownerOnly(req, res)) return;
    const r = finance.cancelPrize(String(req.body.id || ''));
    if (r.error) return fail(res, r.error, r.error === 'not_found' ? 404 : 400);
    settings.logChanges(req.admin, 'prize_cancelled', { targetType: 'prize', targetId: r.prize.id, targetName: `${r.prize.tournamentName} · ${r.prize.username}` }, { status: 'registered' }, { status: 'cancelled' }, ['status']);
    ok(res, { prize: r.prize });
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
