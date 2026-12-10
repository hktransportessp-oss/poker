// backend/pwa.js — app instalado (PWA), Web Push, caixa de mensagens e campanhas.
//
// Instalações detectadas: o app gera um id aleatório e avisa o servidor no evento de instalação (Android) ou na primeira
// abertura em modo standalone (Android e iPhone). Um id = um contexto instalado; repetir o aviso só atualiza a mesma linha.
// Acesso comum pelo navegador não conta. Não há fingerprinting e nada aqui guarda IP.
//
// Push: chaves VAPID persistentes (VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY no ambiente; sem elas, um arquivo ao lado do banco).
// Campanhas: caixa de mensagens (uma por conta e campanha) e/ou push (um envio por assinatura e campanha), numa fila
// persistente no SQLite processada em lotes. "Aceito" = o serviço de push aceitou; "exibida" = o app confirmou na tela.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { db, DB_PATH } from './db.js';

const now = () => Date.now();
const DAY = 24 * 3600_000;
const log = (...a) => console.log('[push]', ...a);
export const PLATFORMS = ['android', 'ios', 'other'];
const INSTALL_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

// Destinos internos aceitos no clique (o servidor nunca aceita URL livre).
export const ROUTES = {
  arena: { label: 'Arena (início)', url: '/' },
  salao: { label: 'Salão de mesas', url: '/lobby' },
  torneios: { label: 'Torneios', url: '/lobby?aba=torneios' },
  carteira: { label: 'Carteira', url: '/lobby?abrir=carteira' },
  mensagens: { label: 'Caixa de mensagens', url: '/lobby?abrir=mensagens' },
};
export const routeUrl = (key) => ROUTES[key]?.url || null;

// ---------------------------------------------------------------- VAPID

let vapid = null;
export function vapidKeys(env = process.env) {
  if (vapid) return vapid;
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, source: 'env' };
  } else {
    // Persistente entre deploys desde que a pasta do banco seja persistente. Em produção, prefira as variáveis.
    const f = path.join(path.dirname(DB_PATH), 'vapid.json');
    if (!fs.existsSync(f)) {
      fs.writeFileSync(f, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600 });
      log('VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY não definidas: chaves criadas em', f);
    }
    vapid = { ...JSON.parse(fs.readFileSync(f, 'utf8')), source: 'file' };
  }
  webpush.setVapidDetails(env.VAPID_SUBJECT || 'mailto:contato@submundo.poker', vapid.publicKey, vapid.privateKey);
  return vapid;
}
export const pushEnabled = (env = process.env) => env.PUSH_ENABLED !== 'off';

// ---------------------------------------------------------------- instalações

export function recordInstall({ installId, platform, source, userId = null, geo = null }) {
  if (!INSTALL_ID_RE.test(String(installId || ''))) return { error: 'invalid_install' };
  if (!['appinstalled', 'standalone'].includes(source)) return { error: 'invalid_source' };
  const plat = PLATFORMS.includes(platform) ? platform : 'other';
  const t = now();
  const cur = db.prepare('SELECT * FROM pwa_installs WHERE install_id = ?').get(installId);
  if (!cur) {
    db.prepare(`INSERT INTO pwa_installs (install_id, platform, source, city, region, region_code, country, first_seen, last_seen, opens, last_user_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
      .run(installId, plat, source, geo?.city ?? null, geo?.region ?? null, geo?.regionCode ?? null, geo?.country ?? null, t, t, userId);
  } else {
    // mesmo contexto: só atualiza (aberturas contam no máximo uma por 30 min, para não inflar com retornos do segundo plano)
    db.prepare(`UPDATE pwa_installs SET platform = ?, last_seen = ?, opens = opens + CASE WHEN ? - last_seen > 1800000 THEN 1 ELSE 0 END,
                city = COALESCE(?, city), region = COALESCE(?, region), region_code = COALESCE(?, region_code), country = COALESCE(?, country),
                last_user_id = COALESCE(?, last_user_id) WHERE install_id = ?`)
      .run(plat, t, t, geo?.city ?? null, geo?.region ?? null, geo?.regionCode ?? null, geo?.country ?? null, userId, installId);
  }
  if (userId) {
    db.prepare(`INSERT INTO pwa_install_users (install_id, user_id, first_seen, last_seen) VALUES (?, ?, ?, ?)
                ON CONFLICT(install_id, user_id) DO UPDATE SET last_seen = excluded.last_seen`).run(installId, userId, t, t);
  }
  return { ok: true, created: !cur };
}

export const touchUser = (userId) => { if (userId) db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now(), userId); };

// ---------------------------------------------------------------- assinaturas

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];
export function validEndpoint(endpoint) {
  try {
    const u = new URL(String(endpoint));
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname)) && endpoint.length < 1000;
  } catch { return false; }
}

export function subscribe({ subscription, userId = null, installId = null, platform = 'other' }) {
  const ep = subscription?.endpoint;
  const k = subscription?.keys || {};
  if (!validEndpoint(ep)) return { error: 'invalid_endpoint' };
  if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100) return { error: 'invalid_keys' };
  const plat = PLATFORMS.includes(platform) ? platform : 'other';
  const inst = INSTALL_ID_RE.test(String(installId || '')) ? installId : null;
  db.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_id, install_id, platform, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
              ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, user_id = COALESCE(excluded.user_id, user_id),
              install_id = COALESCE(excluded.install_id, install_id), platform = excluded.platform, status = 'active', failures = 0, invalid_reason = NULL,
              updated_at = excluded.updated_at`)
    .run(ep, k.p256dh, k.auth, userId, inst, plat, now(), now());
  return { ok: true };
}
export function unsubscribe(endpoint) {
  db.prepare("UPDATE push_subscriptions SET status = 'revoked', invalid_reason = 'unsubscribed', updated_at = ? WHERE endpoint = ?").run(now(), String(endpoint || ''));
  return { ok: true };
}
export function subscriptionStatus(endpoint) {
  const r = db.prepare('SELECT status FROM push_subscriptions WHERE endpoint = ?').get(String(endpoint || ''));
  return r?.status || 'none';
}

// ---------------------------------------------------------------- preferências e caixa de mensagens

export const promoOptIn = (userId) => !!db.prepare('SELECT marketing_opt_in FROM users WHERE id = ?').get(userId)?.marketing_opt_in;
export function setPromoOptIn(userId, on) { db.prepare('UPDATE users SET marketing_opt_in = ? WHERE id = ?').run(on ? 1 : 0, userId); return { ok: true, promo: !!on }; }

export function inbox(userId, limit = 50) {
  const rows = db.prepare(`SELECT m.id, m.created_at AS at, m.read_at AS readAt, c.title, c.body, c.route, c.kind FROM inbox_messages m
                           JOIN campaigns c ON c.id = m.campaign_id WHERE m.user_id = ? ORDER BY m.created_at DESC LIMIT ?`).all(userId, Math.min(100, limit));
  return { messages: rows.map((r) => ({ ...r, url: routeUrl(r.route) || '/' })), unread: unreadCount(userId) };
}
export const unreadCount = (userId) => Number(db.prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE user_id = ? AND read_at IS NULL').get(userId).n);
export function markRead(userId, ids = null) {
  if (Array.isArray(ids) && ids.length) {
    const st = db.prepare('UPDATE inbox_messages SET read_at = COALESCE(read_at, ?) WHERE user_id = ? AND id = ?');
    for (const id of ids.slice(0, 100)) st.run(now(), userId, Math.floor(Number(id)) || 0);
  } else db.prepare('UPDATE inbox_messages SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), userId);
  return { ok: true, unread: unreadCount(userId) };
}
export function inboxClick(userId, id) {
  db.prepare('UPDATE inbox_messages SET clicked_at = COALESCE(clicked_at, ?), read_at = COALESCE(read_at, ?) WHERE user_id = ? AND id = ?').run(now(), now(), userId, Math.floor(Number(id)) || 0);
  return { ok: true };
}

// ---------------------------------------------------------------- público das campanhas

/**
 * segment = { platform: 'all'|'android'|'ios'|'other', region: 'all'|'UF:SP'|'BR'..., activeDays: 0|7|30 }
 * Contas: aprovadas, não bloqueadas. Plataforma e região vêm das instalações ligadas à conta. Atividade: última atividade.
 * Promoção exige a preferência do jogador. Push exige assinatura ativa (e, em promoção, ligada a uma conta que aceitou).
 */
export function normalizeSegment(seg = {}) {
  const platform = ['all', ...PLATFORMS].includes(seg.platform) ? seg.platform : 'all';
  const region = typeof seg.region === 'string' && /^(all|[A-Z]{2}|[A-Z]{2}:[A-Z0-9]{1,8})$/.test(seg.region) ? seg.region : 'all';
  const activeDays = [0, 7, 30].includes(Number(seg.activeDays)) ? Number(seg.activeDays) : 0;
  return { platform, region, activeDays };
}

function installFilter(seg) {
  const conds = []; const args = [];
  if (seg.platform !== 'all') { conds.push('i.platform = ?'); args.push(seg.platform); }
  if (seg.region !== 'all') {
    const [country, code] = seg.region.split(':');
    conds.push('i.country = ?'); args.push(country);
    if (code) { conds.push('i.region_code = ?'); args.push(code); }
  }
  return { conds, args };
}

export function audience({ segment, kind, channels }) {
  const seg = normalizeSegment(segment);
  const t = now();
  const { conds, args } = installFilter(seg);
  const userConds = ["u.status = 'approved'"]; const userArgs = [];
  if (kind === 'promo') userConds.push('u.marketing_opt_in = 1');
  if (seg.activeDays) { userConds.push('u.last_active_at >= ?'); userArgs.push(t - seg.activeDays * DAY); }
  const needInstall = conds.length > 0;
  const users = db.prepare(`SELECT u.id FROM users u WHERE ${userConds.join(' AND ')}
    ${needInstall ? `AND EXISTS (SELECT 1 FROM pwa_install_users iu JOIN pwa_installs i ON i.install_id = iu.install_id WHERE iu.user_id = u.id AND ${conds.join(' AND ')})` : ''}`)
    .all(...userArgs, ...args).map((r) => r.id);
  let subs = [];
  if (channels !== 'inbox') {
    // assinaturas ativas das contas do público; em aviso de serviço, também as sem conta que casam com o filtro
    const subConds = ["s.status = 'active'"]; const subArgs = [];
    if (seg.platform !== 'all') { subConds.push('s.platform = ?'); subArgs.push(seg.platform); }
    const all = db.prepare(`SELECT s.id, s.user_id, s.install_id FROM push_subscriptions s WHERE ${subConds.join(' AND ')}`).all(...subArgs);
    const userSet = new Set(users);
    const regionOk = (installId) => {
      if (seg.region === 'all') return true;
      if (!installId) return false;
      const i = db.prepare('SELECT country, region_code FROM pwa_installs WHERE install_id = ?').get(installId);
      const [country, code] = seg.region.split(':');
      return !!i && i.country === country && (!code || i.region_code === code);
    };
    subs = all.filter((s) => (s.user_id ? userSet.has(s.user_id) : kind === 'service' && !seg.activeDays && regionOk(s.install_id))).map((s) => s.id);
  }
  return { users: channels === 'push' ? [] : users, subs, segment: seg };
}

// ---------------------------------------------------------------- campanhas

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function validateCampaign(input = {}) {
  const title = clean(input.title, 60);
  const body = clean(input.body, 180);
  if (title.length < 2) return { error: 'invalid_title' };
  if (body.length < 2) return { error: 'invalid_body' };
  if (!ROUTES[input.route]) return { error: 'invalid_route' };
  const channels = ['inbox', 'push', 'both'].includes(input.channels) ? input.channels : null;
  if (!channels) return { error: 'invalid_channels' };
  const kind = ['promo', 'service'].includes(input.kind) ? input.kind : null;
  if (!kind) return { error: 'invalid_kind' };
  return { ok: true, title, body, route: input.route, channels, kind, segment: normalizeSegment(input.segment) };
}

export function estimate(input) {
  const v = validateCampaign(input);
  if (v.error) return v;
  const a = audience(v);
  return { ok: true, users: a.users.length, subs: a.subs.length, segment: a.segment };
}

/** Cria a campanha e põe na fila (caixa de mensagens na hora; push no processamento em lotes). */
export function createCampaign(input, byName, { testUserId = null } = {}) {
  const v = validateCampaign(input);
  if (v.error) return v;
  let users; let subs;
  if (testUserId) {
    users = v.channels === 'push' ? [] : [testUserId];
    subs = v.channels === 'inbox' ? [] : db.prepare("SELECT id FROM push_subscriptions WHERE user_id = ? AND status = 'active'").all(testUserId).map((r) => r.id);
  } else ({ users, subs } = audience(v));
  if (!users.length && !subs.length) return { error: 'empty_audience' };
  db.exec('BEGIN IMMEDIATE');
  let id;
  try {
    const r = db.prepare(`INSERT INTO campaigns (title, body, route, kind, channels, segment, status, created_by, created_at, started_at, audience_users, audience_subs, is_test)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(v.title, v.body, v.route, v.kind, v.channels, JSON.stringify(v.segment), subs.length ? 'sending' : 'done', byName, now(), now(), users.length, subs.length, testUserId ? 1 : 0);
    id = Number(r.lastInsertRowid);
    const ins = db.prepare('INSERT OR IGNORE INTO inbox_messages (campaign_id, user_id, created_at) VALUES (?, ?, ?)');
    for (const u of users) ins.run(id, u, now());
    const dq = db.prepare('INSERT OR IGNORE INTO push_deliveries (campaign_id, subscription_id, token) VALUES (?, ?, ?)');
    for (const s of subs) dq.run(id, s, crypto.randomBytes(16).toString('hex'));
    if (!subs.length) db.prepare('UPDATE campaigns SET finished_at = ? WHERE id = ?').run(now(), id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (subs.length) kick();
  return { ok: true, id, users: users.length, subs: subs.length };
}

export function cancelCampaign(id) {
  const r = db.prepare("UPDATE campaigns SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'sending'").run(now(), Math.floor(Number(id)) || 0);
  if (Number(r.changes) !== 1) return { error: 'not_sending' };
  db.prepare("UPDATE push_deliveries SET status = 'cancelled' WHERE campaign_id = ? AND status = 'pending'").run(id);
  return { ok: true };
}

export function listCampaigns(limit = 50) {
  return db.prepare('SELECT * FROM campaigns ORDER BY id DESC LIMIT ?').all(Math.min(200, limit)).map((c) => {
    const d = db.prepare(`SELECT COUNT(*) AS total, SUM(status = 'accepted') AS accepted, SUM(status = 'failed') AS failed, SUM(status = 'invalid') AS invalid,
      SUM(status = 'pending') AS pending, SUM(displayed_at IS NOT NULL) AS displayed, SUM(clicked_at IS NOT NULL) AS clicked FROM push_deliveries WHERE campaign_id = ?`).get(c.id);
    const ib = db.prepare('SELECT COUNT(*) AS total, SUM(read_at IS NOT NULL) AS read, SUM(clicked_at IS NOT NULL) AS clicked FROM inbox_messages WHERE campaign_id = ?').get(c.id);
    return {
      id: c.id, title: c.title, body: c.body, route: c.route, routeLabel: ROUTES[c.route]?.label || c.route, kind: c.kind, channels: c.channels,
      segment: JSON.parse(c.segment), status: c.status, createdBy: c.created_by, createdAt: c.created_at, finishedAt: c.finished_at, test: !!c.is_test,
      push: { total: d.total || 0, accepted: d.accepted || 0, failed: d.failed || 0, invalid: d.invalid || 0, pending: d.pending || 0, displayed: d.displayed || 0, clicked: d.clicked || 0 },
      inbox: { total: ib.total || 0, read: ib.read || 0, clicked: ib.clicked || 0 },
    };
  });
}

// ---------------------------------------------------------------- fila de envio

const BATCH = 50;
const MAX_ATTEMPTS = 4;
let running = false;
let timer = null;
let sender = null; // testes trocam o envio
export const setSender = (fn) => { sender = fn; };
const send = (sub, payload) => (sender ? sender(sub, payload) : webpush.sendNotification(
  { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 24 * 3600, urgency: 'normal', timeout: 10_000 }));

/** Processa um lote. Seguro de repetir: cada (campanha, assinatura) é enviado no máximo uma vez com sucesso. */
export async function processQueue() {
  if (running || !pushEnabled()) return 0;
  running = true;
  let done = 0;
  try {
    if (!sender) vapidKeys();
    const rows = db.prepare(`SELECT d.*, s.endpoint, s.p256dh, s.auth, s.status AS sub_status, c.title, c.body, c.route, c.status AS camp_status
      FROM push_deliveries d JOIN push_subscriptions s ON s.id = d.subscription_id JOIN campaigns c ON c.id = d.campaign_id
      WHERE d.status = 'pending' AND d.next_try_at <= ? ORDER BY d.id LIMIT ?`).all(now(), BATCH);
    for (const d of rows) {
      if (d.camp_status !== 'sending') { db.prepare("UPDATE push_deliveries SET status = 'cancelled' WHERE id = ?").run(d.id); continue; }
      if (d.sub_status !== 'active') { db.prepare("UPDATE push_deliveries SET status = 'invalid', last_error = 'subscription_inactive' WHERE id = ?").run(d.id); continue; }
      // trava a linha antes de enviar: se outro processo pegou, não envia de novo
      const claim = db.prepare("UPDATE push_deliveries SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status = 'pending'").run(d.id);
      if (Number(claim.changes) !== 1) continue;
      const payload = JSON.stringify({ title: d.title, body: d.body, url: routeUrl(d.route) || '/', d: d.token, campaign: d.campaign_id });
      try {
        await send(d, payload);
        db.prepare("UPDATE push_deliveries SET status = 'accepted', accepted_at = ?, last_error = NULL WHERE id = ?").run(now(), d.id);
        db.prepare('UPDATE push_subscriptions SET last_ok_at = ?, failures = 0 WHERE id = ?').run(now(), d.subscription_id);
        done++;
      } catch (e) {
        const code = e?.statusCode || 0;
        if (code === 404 || code === 410) {
          // o serviço confirmou que a assinatura expirou ou foi revogada
          db.prepare("UPDATE push_deliveries SET status = 'invalid', last_error = ? WHERE id = ?").run(`http_${code}`, d.id);
          db.prepare("UPDATE push_subscriptions SET status = 'invalid', invalid_reason = ?, updated_at = ? WHERE id = ?").run(`http_${code}`, now(), d.subscription_id);
        } else if ((code === 429 || code >= 500 || !code) && d.attempts + 1 < MAX_ATTEMPTS) {
          const wait = Math.min(30 * 60_000, 30_000 * 4 ** d.attempts);
          db.prepare("UPDATE push_deliveries SET status = 'pending', next_try_at = ?, last_error = ? WHERE id = ?").run(now() + wait, String(code || e?.message || 'erro').slice(0, 120), d.id);
          db.prepare('UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?').run(d.subscription_id);
        } else {
          db.prepare("UPDATE push_deliveries SET status = 'failed', last_error = ? WHERE id = ?").run(String(code || e?.message || 'erro').slice(0, 120), d.id);
        }
      }
    }
    // campanhas sem nada pendente terminam
    for (const c of db.prepare("SELECT id FROM campaigns WHERE status = 'sending'").all()) {
      const left = db.prepare("SELECT COUNT(*) AS n FROM push_deliveries WHERE campaign_id = ? AND status IN ('pending','sending')").get(c.id).n;
      if (!left) db.prepare("UPDATE campaigns SET status = 'done', finished_at = ? WHERE id = ?").run(now(), c.id);
    }
  } finally { running = false; }
  return done;
}
const kick = () => setImmediate(() => { processQueue().catch((e) => log('fila:', e.message)); });

export function start(intervalMs = Number(process.env.PUSH_TICK_MS) || 15_000) {
  // envio interrompido por reinício: volta para a fila
  db.prepare("UPDATE push_deliveries SET status = 'pending' WHERE status = 'sending'").run();
  if (timer) clearInterval(timer);
  timer = setInterval(() => { processQueue().catch((e) => log('fila:', e.message)); }, intervalMs);
  timer.unref?.();
}
export function stop() { if (timer) clearInterval(timer); timer = null; }

/** O app confirma que mostrou (displayed) ou que o jogador tocou (clicked). Token aleatório por envio. */
export function deliveryEvent(token, kind) {
  if (!/^[0-9a-f]{32}$/.test(String(token || ''))) return { error: 'invalid_token' };
  const col = kind === 'clicked' ? 'clicked_at' : 'displayed_at';
  db.prepare(`UPDATE push_deliveries SET ${col} = COALESCE(${col}, ?)${kind === 'clicked' ? ', displayed_at = COALESCE(displayed_at, ?)' : ''} WHERE token = ?`)
    .run(...(kind === 'clicked' ? [now(), now(), token] : [now(), token]));
  return { ok: true };
}

// ---------------------------------------------------------------- painel

export function overview() {
  const t = now();
  const n = (sql, ...a) => Number(db.prepare(sql).get(...a).n) || 0;
  const platforms = Object.fromEntries(PLATFORMS.map((p) => [p, n('SELECT COUNT(*) AS n FROM pwa_installs WHERE platform = ?', p)]));
  return {
    installs: n('SELECT COUNT(*) AS n FROM pwa_installs'),
    active7: n('SELECT COUNT(*) AS n FROM pwa_installs WHERE last_seen >= ?', t - 7 * DAY),
    active30: n('SELECT COUNT(*) AS n FROM pwa_installs WHERE last_seen >= ?', t - 30 * DAY),
    pushActive: n("SELECT COUNT(*) AS n FROM push_subscriptions WHERE status = 'active'"),
    pushInvalid: n("SELECT COUNT(*) AS n FROM push_subscriptions WHERE status IN ('invalid','revoked')"),
    linkedAccounts: n('SELECT COUNT(DISTINCT user_id) AS n FROM pwa_install_users'),
    promoOptIn: n("SELECT COUNT(*) AS n FROM users WHERE marketing_opt_in = 1 AND status = 'approved'"),
    lastActivity: db.prepare('SELECT MAX(last_seen) AS t FROM pwa_installs').get().t || null,
    platforms,
    regions: db.prepare(`SELECT country, region_code AS regionCode, MAX(region) AS region, COUNT(*) AS n FROM pwa_installs
                         WHERE country IS NOT NULL GROUP BY country, region_code ORDER BY n DESC LIMIT 30`).all(),
    unknownLocation: n('SELECT COUNT(*) AS n FROM pwa_installs WHERE country IS NULL'),
    routes: Object.fromEntries(Object.entries(ROUTES).map(([k, v]) => [k, v.label])),
    vapidSource: pushEnabled() ? vapidKeys().source : 'off',
  };
}

export function listInstalls({ platform = 'all', region = 'all', activeDays = 0, limit = 100 } = {}) {
  const seg = normalizeSegment({ platform, region, activeDays });
  const { conds, args } = installFilter(seg);
  if (seg.activeDays) { conds.push('i.last_seen >= ?'); args.push(now() - seg.activeDays * DAY); }
  const rows = db.prepare(`SELECT i.* FROM pwa_installs i ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''} ORDER BY i.last_seen DESC LIMIT ?`).all(...args, Math.min(300, limit));
  return rows.map((i) => ({
    installId: `${i.install_id.slice(0, 6)}…`, platform: i.platform, source: i.source, firstSeen: i.first_seen, lastSeen: i.last_seen, opens: i.opens,
    location: i.country ? [i.city, i.region, i.country].filter(Boolean).join(', ') : null,
    accounts: db.prepare('SELECT u.username FROM pwa_install_users iu JOIN users u ON u.id = iu.user_id WHERE iu.install_id = ? ORDER BY iu.last_seen DESC LIMIT 5').all(i.install_id).map((r) => r.username),
    push: !!db.prepare("SELECT 1 FROM push_subscriptions WHERE install_id = ? AND status = 'active'").get(i.install_id),
  }));
}
