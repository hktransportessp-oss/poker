// Home pública: mesas abertas da sala pública, sala pública automática e ranking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setupUsers } from './helpers.mjs';

const get = (srv, path) => fetch(`http://127.0.0.1:${srv.port}/api${path}`).then((r) => r.json());

test('home mostra só mesas abertas da sala pública, sem nomes, e a sala pública libera quem entra', async () => {
  const srv = await startServer();
  try {
    const { adm, room } = await setupUsers(srv, []);
    const outra = (await srv.api('/admin/room-create', { token: adm, name: 'Sala Privada' })).room;
    const mk = (roomId, name, extra = {}) => srv.api('/admin/official-save', { token: adm, roomId, name, mode: 'cash', capacity: 6, minBuy: 500, maxBuy: 500, startingChips: 500, smallBlind: 5, bigBlind: 10, ...extra });
    await mk(room.id, 'Mesa Publica');
    await mk(room.id, 'Mesa Com Senha', { isPrivate: true, password: 'abc123' });
    await mk(outra.id, 'Mesa Da Outra Sala');

    // sem sala pública definida a home não mostra mesa nenhuma
    assert.deepEqual((await get(srv, '/arena')).tables, []);

    // valor inválido é recusado
    assert.equal((await srv.api('/admin/settings-set', { token: adm, publicRoomId: 'nao-existe' })).error, 'not_found');
    assert.equal((await srv.api('/admin/settings-set', { token: adm })).error, 'invalid_value');
    const r = await srv.api('/admin/settings-set', { token: adm, publicRoomId: room.id });
    assert.equal(r.publicRoomId, room.id);
    assert.equal((await srv.api('/admin/settings', { token: adm })).publicRoomId, room.id);

    const { tables } = await get(srv, '/arena');
    assert.equal(tables.length, 1, 'só a mesa livre da sala pública');
    const t = tables[0];
    assert.equal(t.maxPlayers, 6); assert.equal(t.seated, 0); assert.equal(t.minBuyIn, 500);
    assert.ok(t.id);
    assert.equal(JSON.stringify(tables).includes('Mesa'), false, 'nenhum nome de mesa ou sala vaza');

    // quem se cadastra depois entra na sala pública no login, sem liberação manual
    await srv.api('/register', { username: 'Novata', password: 'senha12345' });
    const login = await srv.api('/login', { username: 'Novata', password: 'senha12345' });
    assert.ok(login.token);
    const c = new Client(srv.port, login.token); await c.ready; await c.wait('joined');
    await c.waitFor((x) => x.last('rooms'), 4000);
    assert.ok(c.last('rooms').rooms.some((x) => x.id === room.id), 'novata enxerga a sala pública');
    c.close();

    // tirar a sala pública esvazia a vitrine
    await srv.api('/admin/settings-set', { token: adm, publicRoomId: null });
    assert.deepEqual((await get(srv, '/arena')).tables, []);
    const audit = (await srv.api('/admin/audit', { token: adm })).entries;
    assert.ok(audit.some((e) => e.action === 'public_room'), 'mudança fica na auditoria');
  } finally { await srv.stop(); }
});

test('ranking público: ordena por total, sem admin e sem dados pessoais', async () => {
  const srv = await startServer();
  try {
    const { adm, tokens } = await setupUsers(srv, ['Ana', 'Bia', 'Caio']);
    const u = (await srv.api('/admin/users', { token: adm })).users;
    const bia = u.find((x) => x.username === 'Bia');
    await srv.api('/admin/adjust-chips', { token: adm, userId: bia.id, amount: 5000 });
    const d = await get(srv, '/ranking');
    assert.ok(Array.isArray(d.ranking) && d.ranking.length >= 3);
    assert.equal(d.ranking[0].rank, 1);
    assert.equal(d.ranking[0].username, 'Bia', 'quem tem mais fichas vem primeiro');
    assert.equal(d.ranking.some((r) => r.username === 'Dono'), false, 'administrador fora do ranking');
    assert.deepEqual(Object.keys(d.ranking[0]).sort(), ['rank', 'total', 'username'], 'só nome e total');
  } finally { await srv.stop(); }
});
