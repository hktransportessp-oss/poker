// PWA e notificações: instalações sem duplicar, localização só via proxy confiável, assinaturas, público, campanhas,
// fila com falhas temporárias e assinaturas vencidas, caixa de mensagens e permissões do painel.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-pwa-')), 'poker.db');
process.env.ADMIN_USERNAME = 'Dono';
process.env.ADMIN_PASSWORD = 'senhaAdmin1';
const { db } = await import('../db.js');
const pwa = await import('../pwa.js');
const geo = await import('../geo.js');
const auth = await import('../auth.js');
const perms = await import('../permissions.js');
const express = (await import('express')).default;
const { createAuthRouter } = await import('../authRoutes.js');

const ID = (n) => `inst_${String(n).padStart(20, '0')}`;
const user = (id, extra = {}) => {
  db.prepare("INSERT INTO users (id, username, password_hash, chips, status, created_at, marketing_opt_in, last_active_at) VALUES (?, ?, 'x', 0, 'approved', ?, ?, ?)")
    .run(id, id, Date.now(), extra.promo ? 1 : 0, extra.active ?? Date.now());
  return id;
};
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/abc${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } });

test('instalação: só eventos de instalação ou abertura instalada; o mesmo id não duplica', () => {
  assert.equal(pwa.recordInstall({ installId: 'curto', platform: 'android', source: 'standalone' }).error, 'invalid_install');
  assert.equal(pwa.recordInstall({ installId: ID(1), platform: 'android', source: 'browser' }).error, 'invalid_source');
  assert.equal(pwa.recordInstall({ installId: ID(1), platform: 'android', source: 'appinstalled' }).created, true);
  assert.equal(pwa.recordInstall({ installId: ID(1), platform: 'android', source: 'standalone' }).created, false);
  user('ana');
  pwa.recordInstall({ installId: ID(1), platform: 'android', source: 'standalone', userId: 'ana' });
  pwa.recordInstall({ installId: ID(2), platform: 'ios', source: 'standalone', userId: 'ana' }); // segundo aparelho da mesma conta
  const o = pwa.overview();
  assert.equal(o.installs, 2);
  assert.equal(o.platforms.android, 1); assert.equal(o.platforms.ios, 1);
  assert.equal(o.linkedAccounts, 1);
  assert.equal(db.prepare('SELECT opens FROM pwa_installs WHERE install_id = ?').get(ID(1)).opens, 1); // reaberturas seguidas não inflam
});

test('localização só com GEO_SOURCE=cloudflare e vinda de proxy confiável', () => {
  const headers = { 'cf-ipcity': 'S%C3%A3o%20Paulo', 'cf-region': 'Sao Paulo', 'cf-region-code': 'SP', 'cf-ipcountry': 'BR' };
  const off = geo.geoConfig({});
  const on = geo.geoConfig({ GEO_SOURCE: 'cloudflare' });
  const direct = { socket: { remoteAddress: '173.245.48.10' }, headers };
  const viaNginx = { socket: { remoteAddress: '127.0.0.1' }, headers: { ...headers, 'x-forwarded-for': '200.1.2.3, 162.158.1.1' } };
  const forged = { socket: { remoteAddress: '200.1.2.3' }, headers };
  const forgedViaNginx = { socket: { remoteAddress: '127.0.0.1' }, headers: { ...headers, 'x-forwarded-for': '200.1.2.3' } };
  assert.equal(geo.approxLocation(direct, off), null);
  assert.deepEqual(geo.approxLocation(direct, on), { city: 'São Paulo', region: 'Sao Paulo', regionCode: 'SP', country: 'BR' });
  assert.equal(geo.approxLocation(viaNginx, on).country, 'BR');
  assert.equal(geo.approxLocation(forged, on), null);
  assert.equal(geo.approxLocation(forgedViaNginx, on), null);
  assert.equal(geo.approxLocation({ socket: { remoteAddress: '173.245.48.10' }, headers: { 'cf-ipcountry': 'XX' } }, on), null);
});

test('assinatura: só serviços de push conhecidos; reassinar reativa', () => {
  assert.equal(pwa.subscribe({ subscription: { endpoint: 'http://127.0.0.1/x', keys: sub(0).keys } }).error, 'invalid_endpoint');
  assert.equal(pwa.subscribe({ subscription: { endpoint: 'https://evil.example.com/x', keys: sub(0).keys } }).error, 'invalid_endpoint');
  assert.equal(pwa.subscribe({ subscription: sub(1), userId: 'ana', installId: ID(1), platform: 'android' }).ok, true);
  pwa.unsubscribe(sub(1).endpoint);
  assert.equal(pwa.subscriptionStatus(sub(1).endpoint), 'revoked');
  pwa.subscribe({ subscription: sub(1), userId: 'ana', installId: ID(1), platform: 'android' });
  assert.equal(pwa.subscriptionStatus(sub(1).endpoint), 'active');
});

test('público: promoção respeita a preferência; filtros de plataforma, região e atividade', () => {
  user('bia', { promo: true }); user('caio', { promo: true, active: Date.now() - 40 * 86400_000 });
  pwa.recordInstall({ installId: ID(3), platform: 'ios', source: 'standalone', userId: 'bia', geo: { country: 'BR', regionCode: 'RJ', region: 'Rio de Janeiro', city: 'Rio' } });
  pwa.subscribe({ subscription: sub(3), userId: 'bia', installId: ID(3), platform: 'ios' });
  pwa.subscribe({ subscription: sub(9), platform: 'android' }); // sem conta
  const base = { title: 'Jogue agora', body: 'O Submundo Poker te espera na Arena.', route: 'arena', channels: 'both' };
  const promo = pwa.audience({ ...base, kind: 'promo', segment: {} });
  assert.deepEqual(promo.users.sort(), ['bia', 'caio']); // ana não aceitou promoções
  assert.equal(promo.subs.length, 1); // só a assinatura da bia
  const service = pwa.audience({ ...base, kind: 'service', segment: {} });
  assert.equal(service.users.length >= 3, true);
  assert.equal(service.subs.length, 3); // ana, bia e a sem conta
  assert.deepEqual(pwa.audience({ ...base, kind: 'promo', segment: { platform: 'ios', region: 'BR:RJ' } }).users, ['bia']);
  assert.deepEqual(pwa.audience({ ...base, kind: 'promo', segment: { activeDays: 30 } }).users, ['bia']);
  assert.equal(pwa.validateCampaign({ ...base, kind: 'promo', route: 'https://golpe.example' }).error, 'invalid_route');
});

test('campanha: uma mensagem por conta; push aceito, falha temporária, assinatura vencida e sem reenvio', async () => {
  const calls = [];
  let fail500 = true;
  pwa.setSender(async (s, payload) => {
    calls.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
    if (s.endpoint.endsWith('abc9')) { const e = new Error('gone'); e.statusCode = 410; throw e; }
    if (s.endpoint.endsWith('abc3') && fail500) { fail500 = false; const e = new Error('busy'); e.statusCode = 503; throw e; }
    return { statusCode: 201 };
  });
  const c = pwa.createCampaign({ title: 'Jogue agora', body: 'O Submundo Poker te espera na Arena.', route: 'arena', channels: 'both', kind: 'service', segment: {} }, 'Dono');
  assert.equal(c.ok, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE campaign_id = ?').get(c.id).n, c.users);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM inbox_messages WHERE campaign_id = ? AND user_id = 'ana'").get(c.id).n, 1);
  await new Promise((r) => setTimeout(r, 30));
  await pwa.processQueue();
  let st = pwa.listCampaigns().find((x) => x.id === c.id);
  assert.equal(st.push.accepted, 1); assert.equal(st.push.invalid, 1); assert.equal(st.push.pending, 1);
  assert.equal(pwa.subscriptionStatus(sub(9).endpoint), 'invalid');
  assert.equal(calls[0].payload.url, '/');
  db.prepare('UPDATE push_deliveries SET next_try_at = 0').run();
  await pwa.processQueue();
  await pwa.processQueue(); // de novo: nada é reenviado
  st = pwa.listCampaigns().find((x) => x.id === c.id);
  assert.equal(st.push.accepted, 2); assert.equal(st.status, 'done');
  assert.equal(calls.filter((x) => x.endpoint.endsWith('abc1')).length, 1);
  const tok = db.prepare("SELECT token FROM push_deliveries WHERE campaign_id = ? AND status = 'accepted' LIMIT 1").get(c.id).token;
  pwa.deliveryEvent(tok, 'clicked');
  st = pwa.listCampaigns().find((x) => x.id === c.id);
  assert.equal(st.push.clicked, 1); assert.equal(st.push.displayed, 1);
  // caixa de mensagens funciona sem push
  const box = pwa.inbox('caio');
  assert.equal(box.unread, 1); assert.equal(box.messages[0].url, '/');
  assert.equal(pwa.markRead('caio').unread, 0);
});

test('painel: sem permissão não dispara; permissão de ver não basta para enviar', async () => {
  auth.ensureAdminAccount();
  const app = express(); app.use('/api', createAuthRouter({}));
  const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
  try {
    await post('/register', { username: 'moderador', password: 'senha12345' });
    const modId = db.prepare("SELECT id FROM users WHERE username = 'moderador'").get().id;
    db.prepare("UPDATE users SET status = 'approved' WHERE id = ?").run(modId);
    const mod = (await post('/login', { username: 'moderador', password: 'senha12345' })).body.token;
    const campaign = { title: 'Jogue agora', body: 'Teste', route: 'arena', channels: 'inbox', kind: 'service', segment: {} };
    assert.equal((await post('/admin/campaign-send', { token: mod, campaign, confirm: true })).status, 403);
    perms.setPermission(modId, 'notifications', true, 'Dono');
    assert.equal((await post('/admin/pwa-overview', { token: mod })).status, 200);
    assert.equal((await post('/admin/campaign-send', { token: mod, campaign, confirm: true })).status, 403);
    const owner = (await post('/login', { username: 'Dono', password: 'senhaAdmin1' })).body.token;
    assert.equal((await post('/admin/campaign-send', { token: owner, campaign })).body.error, 'confirm_required');
    const ok = await post('/admin/campaign-send', { token: owner, campaign, confirm: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    // jogador lê a mensagem sem push
    const box = await post('/inbox', { token: mod });
    assert.equal(box.body.messages[0].title, 'Jogue agora');
    // instalação pela rota pública, sem login
    assert.equal((await post('/pwa/seen', { installId: ID(7), platform: 'android', source: 'appinstalled' })).status, 200);
  } finally { await new Promise((r) => server.close(r)); pwa.stop(); }
});
