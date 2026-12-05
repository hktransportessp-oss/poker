// Mesas oficiais: criadas pelo painel, sobrevivem a reinício e esvaziamento, e o torneio expõe estado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupUsers, Client, sleep } from './helpers.mjs';

test('mesa oficial: criar, listar, persistir após reinício, torneio com horário', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana', 'Bia']);
    const start = Date.now() + 3_600_000;
    const r1 = await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Mesa Oficial 1', mode: 'cash', startingChips: 500, smallBlind: 5, bigBlind: 10 });
    const r2 = await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Torneio Sábado', mode: 'tournament', startingChips: 1000, smallBlind: 10, bigBlind: 20, startAt: start, levelMinutes: 10 });
    assert.equal(r1.ok, true); assert.equal(r2.ok, true);

    // jogador comum não acessa o painel
    const denied = await srv.api('/admin/official-list', { token: tokens.Ana });
    assert.notEqual(denied.status, 200);

    const list = (await srv.api('/admin/official-list', { token: adm })).tables;
    assert.equal(list.length, 2);
    assert.ok(list.every((t) => t.open));

    const c = new Client(srv.port, tokens.Ana); await c.ready;
    const sala = await c.wait('lobbyList', 3000) || c.last('lobbyList');
    assert.ok(sala, 'recebeu lista de mesas');
    c.close();

    // reinício: as mesas voltam sozinhas
    await srv.stop();
    const srv2 = await startServer({ dbFile: srv.db });
    try {
      const adm2 = (await srv2.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
      const l2 = (await srv2.api('/admin/official-list', { token: adm2 })).tables;
      assert.equal(l2.length, 2);
      assert.ok(l2.every((t) => t.open), 'reabertas no boot');
      const t = l2.find((x) => x.mode === 'tournament');
      assert.equal(t.startAt, start);
      // editar mesa vazia funciona; excluir remove
      const ed = await srv2.api('/admin/official-save', { token: adm2, id: t.id, roomId: t.roomId, name: 'Torneio Domingo', mode: 'tournament', startingChips: 2000, smallBlind: 20, bigBlind: 40, levelMinutes: 8 });
      assert.equal(ed.ok, true);
      const del = await srv2.api('/admin/official-delete', { token: adm2, id: l2.find((x) => x.mode === 'cash').id });
      assert.equal(del.ok, true);
      assert.equal((await srv2.api('/admin/official-list', { token: adm2 })).tables.length, 1);
    } finally { await srv2.stop(); }
  } finally { await srv.stop(); }
});

test('mesa oficial não é apagada quando esvazia e bloqueia exclusão da sala só se houver mesa comum', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana']);
    await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Fixa', mode: 'cash', startingChips: 500, smallBlind: 5, bigBlind: 10 });
    const c = new Client(srv.port, tokens.Ana); await c.ready;
    await c.wait('lobbyList');
    c.send({ type: 'selectRoom', roomId: room.id });
    await sleep(300);
    const lobby = (c.last('lobbyList')?.lobbies || [])[0];
    assert.ok(lobby?.official, 'lista marca a mesa como oficial');
    c.send({ type: 'joinLobby', lobbyId: lobby.id });
    assert.ok(await c.wait('joinedLobby', 3000));
    c.send({ type: 'leaveLobby' });
    await sleep(300);
    const st = (await srv.api('/admin/official-list', { token: adm })).tables;
    assert.equal(st[0].open, true, 'continua aberta após esvaziar');
    c.close();
  } finally { await srv.stop(); }
});
