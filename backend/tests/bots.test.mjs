// Bots por mesa, resumo/aviso/configurações do painel e auditoria. Só dados fictícios; fichas de demonstração.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { startServer, Client, sleep, setupUsers, balance } from './helpers.mjs';
import { todaySP } from '../registration.js';

const shiftYears = (iso, n) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;
const tableBody = (adm, roomId, over = {}) => ({ token: adm, roomId, name: 'Treino HU', mode: 'cash', capacity: 2, minBuy: 500, maxBuy: 500, smallBlind: 10, bigBlind: 20, ...over });

async function mkTable(srv, adm, roomId, over) {
  const r = await srv.api('/admin/official-save', tableBody(adm, roomId, over));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.id;
}
const status = async (srv, adm, id) => {
  const t = (await srv.api('/admin/official-list', { token: adm })).tables.find((x) => x.id === id);
  return t;
};
const lobbyOf = async (srv, adm, id) => (await status(srv, adm, id)).lobbyId;

async function enter(srv, token, roomId, lobbyId) {
  const c = new Client(srv.port, token); await c.ready;
  const joined = await c.wait('joined'); assert.ok(joined, 'join');
  c.send({ type: 'selectRoom', roomId }); await c.wait('roomSelected');
  c.send({ type: 'joinLobby', lobbyId }); assert.ok(await c.wait('joinedLobby'), 'entrou na mesa');
  c.me = joined.playerId;
  return c;
}
const st = (c) => c.last('gameState')?.state;
const botIn = (c) => st(c)?.players.find((p) => p.isBot && !p.isSpectator);
const seatedIds = (c) => (st(c)?.players || []).filter((p) => !p.isSpectator).map((p) => p.id);

/** Joga como humano: passa/paga sempre (ou all-in na primeira vez) até a mão terminar. */
async function playHand(c, { allIn = false } = {}) {
  let firstDone = false; const end = Date.now() + 20000;
  while (Date.now() < end) {
    const s = st(c);
    if (s && !s.handInProgress && s.winner) return s;
    if (s?.handInProgress && s.waitingForAction && s.currentPlayerId === c.me) {
      const me = s.players.find((p) => p.id === c.me);
      const toCall = s.currentBet - me.currentBet;
      const n = c.msgs.length;
      c.send({ type: 'action', action: allIn && !firstDone ? 'allin' : toCall > 0 ? 'call' : 'check' });
      firstDone = true;
      await c.waitFor((x) => x.msgs.length > n + 0 && JSON.stringify(st(x)) !== JSON.stringify(s), 1500);
    } else await sleep(20);
  }
  throw new Error('a mão não terminou');
}
const chipsOf = (s) => s.players.filter((p) => !p.isSpectator).reduce((a, p) => a + p.chips, 0);

// ---------------------------------------------------------------- configuração e permissões
test('permitir bots: desligado por padrão, só em mesa livre de 2 lugares, e só o admin altera', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana']);
    const id = await mkTable(srv, adm, room.id);
    assert.equal((await status(srv, adm, id)).allowBots, false, 'desligado por padrão');
    // combinações inválidas são recusadas, não ajustadas em silêncio
    assert.equal((await srv.api('/admin/official-save', tableBody(adm, room.id, { name: 'Seis', capacity: 6, allowBots: true }))).error, 'bots_need_heads_up_cash');
    assert.equal((await srv.api('/admin/official-save', tableBody(adm, room.id, { name: 'Torneio', mode: 'tournament', allowBots: true }))).error, 'bots_need_heads_up_cash');
    assert.equal((await srv.api('/admin/table-bots', { token: adm, id, allow: 'sim' })).error, 'invalid_value');
    // jogador comum não mexe em nada disso
    for (const [p, body] of [['/admin/table-bots', { id, allow: true }], ['/admin/summary', {}], ['/admin/settings', {}], ['/admin/settings-set', { manualApproval: true }],
      ['/admin/notice-publish', { text: 'oi' }], ['/admin/notice-clear', {}], ['/admin/audit', {}]]) {
      const r = await srv.api(p, { token: tokens.Ana, ...body });
      assert.equal(r.status, 403, `${p} deve ser restrito ao admin`);
    }
    assert.equal((await srv.api('/admin/table-bots', { id, allow: true })).status, 403, 'sem token também');
    assert.equal((await status(srv, adm, id)).allowBots, false);
    const on = await srv.api('/admin/table-bots', { token: adm, id, allow: true });
    assert.equal(on.allowBots, true);
    assert.equal((await status(srv, adm, id)).allowBots, true);
  } finally { await srv.stop(); }
});

// ---------------------------------------------------------------- mão completa, treino e dinheiro
test('mão completa contra o bot: ele senta sozinho, joga pelo motor, fichas de demonstração e fora do ranking', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana']);
    const id = await mkTable(srv, adm, room.id, { allowBots: true });
    const c = await enter(srv, tokens.Ana, room.id, await lobbyOf(srv, adm, id));
    const before = await balance(srv, tokens.Ana);
    assert.equal(botIn(c), undefined, 'sem humano sentado não há bot');
    c.send({ type: 'sitIn' });
    assert.ok(await c.waitFor((x) => botIn(x)), 'o bot senta quando o humano senta e há vaga');
    const s0 = st(c);
    assert.equal(s0.training, true);
    assert.equal(s0.players.filter((p) => p.isBot).length, 1, 'no máximo 1 bot');
    assert.equal(await balance(srv, tokens.Ana), before, 'treino não debita a carteira');
    c.send({ type: 'ready' });
    assert.ok(await c.waitFor((x) => st(x)?.handInProgress), 'a mão começa');
    // o humano nunca recebe as cartas do bot enquanto estão fechadas
    const view = st(c);
    assert.ok(botIn(c).holeCards.every((k) => k.rank === '?'), 'cartas do bot ocultas para o humano');
    const total = chipsOf(view) + view.totalPot;
    const end = await playHand(c);
    assert.ok(end.winner, 'mão terminou com vencedor');
    assert.equal(chipsOf(end), total, 'nenhuma ficha criada ou perdida');
    assert.equal(await balance(srv, tokens.Ana), before, 'carteira intacta depois da mão de treino');
    // mão gravada como treino
    await c.waitFor(() => false, 800);
    const hands = (await srv.api('/admin/hands', { token: adm })).hands;
    assert.ok(hands.length >= 1 && hands.every((h) => h.training === true), 'mão de treino marcada');
    const ledger = (await srv.api('/admin/ledger', { token: adm, userId: undefined })).entries.filter((e) => e.username === 'Ana');
    assert.ok(!ledger.some((e) => e.reason.startsWith('cash_')), 'nenhum movimento de mesa no extrato');
    c.close();
  } finally { await srv.stop(); }
});

test('all-in contra o bot: o motor resolve, as fichas se conservam e a mão fecha', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Bia']);
    const id = await mkTable(srv, adm, room.id, { allowBots: true });
    const c = await enter(srv, tokens.Bia, room.id, await lobbyOf(srv, adm, id));
    c.send({ type: 'sitIn' }); assert.ok(await c.waitFor((x) => botIn(x)));
    c.send({ type: 'ready' }); assert.ok(await c.waitFor((x) => st(x)?.handInProgress));
    const total = chipsOf(st(c)) + st(c).totalPot;
    const end = await playHand(c, { allIn: true });
    assert.ok(end.winner);
    assert.equal(chipsOf(end), total);
    c.close();
  } finally { await srv.stop(); }
});

// ---------------------------------------------------------------- sair ao fim da mão / troca por humano
test('desativar no meio da mão: a mão termina e o bot sai antes da próxima', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Caio']);
    const id = await mkTable(srv, adm, room.id, { allowBots: true });
    const c = await enter(srv, tokens.Caio, room.id, await lobbyOf(srv, adm, id));
    c.send({ type: 'sitIn' }); assert.ok(await c.waitFor((x) => botIn(x)));
    c.send({ type: 'ready' }); assert.ok(await c.waitFor((x) => st(x)?.handInProgress));
    await srv.api('/admin/table-bots', { token: adm, id, allow: false });
    await sleep(150);
    assert.ok(botIn(c), 'durante a mão o bot continua na mesa');
    assert.equal(st(c).handInProgress, true);
    const end = await playHand(c);
    assert.ok(end.winner, 'a mão em curso terminou normalmente');
    assert.ok(await c.waitFor((x) => !st(x).players.some((p) => p.isBot && !p.isSpectator), 3000), 'o bot saiu depois da mão');
    await sleep(300);
    assert.equal(st(c).handInProgress, false, 'nenhuma mão nova com bot');
    const t = await status(srv, adm, id);
    assert.equal(t.botSeated, false);
    c.close();
  } finally { await srv.stop(); }
});

test('humano na fila: o bot sai ao fim da mão e o humano assume a vaga; depois o bot pode voltar', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Davi', 'Eva']);
    const id = await mkTable(srv, adm, room.id, { allowBots: true });
    const lobbyId = await lobbyOf(srv, adm, id);
    const a = await enter(srv, tokens.Davi, room.id, lobbyId);
    const b = await enter(srv, tokens.Eva, room.id, lobbyId);
    a.send({ type: 'sitIn' }); assert.ok(await a.waitFor((x) => botIn(x)));
    a.send({ type: 'ready' }); assert.ok(await a.waitFor((x) => st(x)?.handInProgress));
    b.send({ type: 'sitIn' });
    const q = await b.wait('seatQueued'); assert.ok(q, 'Eva entra na fila'); assert.equal(q.position, 1);
    assert.equal((await status(srv, adm, id)).queue, 1, 'painel mostra a fila');
    assert.ok(!seatedIds(b).includes(b.me), 'ainda não sentou: a mão do bot não é interrompida');
    await playHand(a);
    assert.ok(await b.waitFor((x) => seatedIds(x).includes(x.me), 4000), 'Eva assumiu a vaga entre as mãos');
    assert.ok(!botIn(b), 'o bot saiu');
    assert.ok(b.msgs.some((m) => m.type === 'sitInSuccess'), 'Eva foi avisada');
    assert.equal((await status(srv, adm, id)).queue, 0);
    // Davi sai: Eva fica sozinha e o bot volta (há 1 humano, vaga livre e ninguém na fila)
    a.send({ type: 'leaveLobby' });
    assert.ok(await b.waitFor((x) => botIn(x), 4000), 'bot disponível de novo para quem ficou');
    a.close(); b.close();
  } finally { await srv.stop(); }
});

// ---------------------------------------------------------------- reinício, resumo, aviso e auditoria
test('configuração sobrevive ao reinício; resumo usa dados reais; aviso e auditoria registram quem/quando/qual mesa', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spc-bots-'));
  const dbFile = path.join(dir, 'poker.db');
  let srv = await startServer({ dbFile });
  const { adm, room, tokens } = await setupUsers(srv, ['Fabi']);
  const id = await mkTable(srv, adm, room.id, { allowBots: true });
  const lobbyId = await lobbyOf(srv, adm, id);
  const c = await enter(srv, tokens.Fabi, room.id, lobbyId);
  c.send({ type: 'sitIn' }); assert.ok(await c.waitFor((x) => botIn(x)));
  c.send({ type: 'ready' }); assert.ok(await c.waitFor((x) => st(x)?.handInProgress));
  let sum = (await srv.api('/admin/summary', { token: adm })).summary;
  assert.equal(sum.humansConnected, 1); assert.equal(sum.handsInProgress, 1); assert.equal(sum.botsSeated, 1); assert.equal(sum.botsInHand, 1);
  assert.equal(sum.tablesActive, 1); assert.equal(sum.botTablesAuthorized, 1);
  const lst = (await srv.api('/admin/official-list', { token: adm })).tables[0];
  assert.deepEqual([lst.seated, lst.capacity, lst.botSeated, lst.allowBots, lst.queue], [2, 2, true, true, 0]);

  // aviso: quem está conectado recebe na hora; quem entra depois recebe ao entrar
  const n0 = c.msgs.length;
  const pub = await srv.api('/admin/notice-publish', { token: adm, text: '  Manutenção às 23h  ' });
  assert.equal(pub.notice.text, 'Manutenção às 23h');
  assert.equal((await c.wait('notice', 2000, n0)).notice.text, 'Manutenção às 23h');
  assert.equal((await srv.api('/admin/notice-publish', { token: adm, text: '   ' })).error, 'invalid_notice');
  assert.equal((await srv.api('/admin/notice-publish', { token: adm, text: 'x'.repeat(300) })).error, 'notice_too_long');
  const late = new Client(srv.port, tokens.Fabi); await late.ready; // segunda conexão da mesma conta derruba a primeira; basta para ver o aviso
  assert.equal((await late.wait('notice')).notice.text, 'Manutenção às 23h');
  late.close();
  await srv.api('/admin/settings-set', { token: adm, manualApproval: true });
  await srv.api('/admin/settings-set', { token: adm, manualApproval: true }); // repetir não gera nova linha de auditoria
  c.close();

  const audit = (await srv.api('/admin/audit', { token: adm })).entries;
  const by = (a) => audit.filter((e) => e.action === a);
  assert.equal(by('bots_enabled').length, 1);
  assert.equal(by('bots_enabled')[0].adminName, 'Dono'); assert.equal(by('bots_enabled')[0].targetName, 'Treino HU'); assert.equal(by('bots_enabled')[0].targetId, id);
  assert.ok(Math.abs(by('bots_enabled')[0].at - Date.now()) < 60_000, 'data e hora registradas');
  assert.equal(by('manual_approval').length, 1); assert.deepEqual(by('manual_approval')[0].detail, { from: false, to: true });
  assert.equal(by('notice_published').length, 1);

  // reinício do servidor: tudo volta do SQLite, com a mesa já reaberta e o bot ainda permitido
  await srv.stop();
  srv = await startServer({ dbFile });
  try {
    const adm2 = (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
    const t = await status(srv, adm2, id);
    assert.equal(t.allowBots, true, 'permissão de bots recuperada');
    assert.equal((await srv.api('/admin/settings', { token: adm2 })).manualApproval, true);
    assert.equal((await srv.api('/admin/settings', { token: adm2 })).notice.text, 'Manutenção às 23h');
    const c2 = await enter(srv, (await srv.api('/login', { username: 'Fabi', password: 'senha12345' })).token, room.id, t.lobbyId);
    c2.send({ type: 'sitIn' });
    assert.ok(await c2.waitFor((x) => botIn(x)), 'bot volta a ser oferecido depois do reinício');
    c2.close();
    await srv.api('/admin/notice-clear', { token: adm2 });
    assert.equal((await srv.api('/admin/settings', { token: adm2 })).notice, null);
    assert.equal((await srv.api('/admin/audit', { token: adm2 })).entries.some((e) => e.action === 'notice_cleared'), true);
  } finally { await srv.stop(); }
});

// ---------------------------------------------------------------- cadastro: aprovação manual × maioridade
for (const mode of ['off', 'declared']) {
  test(`cadastro (modo ${mode}): aprovação manual desligada libera, ligada envia para a fila; maioridade não muda`, async () => {
    const srv = await startServer({ env: { REGISTRATION_MODE: mode } });
    try {
      const adm = (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
      const today = todaySP();
      const adult = mode === 'off' ? {} : { birthDate: shiftYears(today, -30) };
      const minor = mode === 'off' ? null : { birthDate: shiftYears(today, -15) };
      const cfg = async () => (await srv.api('/registration-config', {})).mode;
      assert.equal((await srv.api('/admin/settings', { token: adm })).manualApproval, false, 'desligada por padrão');
      assert.equal(await cfg(), mode);

      // desligada: conta liberada na hora (as verificações do modo já foram cumpridas no cadastro)
      const r1 = await srv.api('/register', { username: 'LivreUm', password: 'senha12345', ...adult });
      assert.equal(r1.approved, true);
      assert.ok((await srv.api('/login', { username: 'LivreUm', password: 'senha12345' })).token, 'entra sem fila');
      if (minor) assert.equal((await srv.api('/register', { username: 'Menor', password: 'senha12345', ...minor })).error, 'underage');

      // ligada: cadastro novo vai para a aprovação
      await srv.api('/admin/settings-set', { token: adm, manualApproval: true });
      assert.equal(await cfg(), mode, 'ligar a aprovação manual não muda o modo de maioridade');
      const r2 = await srv.api('/register', { username: 'FilaUm', password: 'senha12345', ...adult });
      assert.equal(r2.approved, false);
      assert.equal((await srv.api('/login', { username: 'FilaUm', password: 'senha12345' })).error, 'pending_approval');
      if (minor) assert.equal((await srv.api('/register', { username: 'Menor2', password: 'senha12345', ...minor })).error, 'underage', 'menor continua barrado');
      const users = (await srv.api('/admin/users', { token: adm })).users;
      assert.equal(users.find((u) => u.username === 'FilaUm').status, 'pending');
      assert.equal(users.find((u) => u.username === 'LivreUm').status, 'approved', 'conta atual preservada');

      // desligar de novo: pendência existente é preservada (não é aprovada em massa); novos entram direto
      await srv.api('/admin/settings-set', { token: adm, manualApproval: false });
      assert.equal(await cfg(), mode);
      assert.equal((await srv.api('/login', { username: 'FilaUm', password: 'senha12345' })).error, 'pending_approval', 'pendência existente continua pendente');
      assert.equal((await srv.api('/admin/users', { token: adm })).users.find((u) => u.username === 'FilaUm').status, 'pending');
      const r3 = await srv.api('/register', { username: 'LivreDois', password: 'senha12345', ...adult });
      assert.equal(r3.approved, true);
      assert.ok((await srv.api('/login', { username: 'LivreDois', password: 'senha12345' })).token);
      // o admin ainda aprova a pendência manualmente
      const fila = (await srv.api('/admin/users', { token: adm })).users.find((u) => u.username === 'FilaUm');
      await srv.api('/admin/approve', { token: adm, userId: fila.id, roomIds: [] });
      assert.ok((await srv.api('/login', { username: 'FilaUm', password: 'senha12345' })).token);
    } finally { await srv.stop(); }
  });
}
