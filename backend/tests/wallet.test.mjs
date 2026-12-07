// Carteira: saldo disponível, fichas em mesa e extrato (tocar no saldo abre a carteira no lobby).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setupUsers } from './helpers.mjs';

test('/ledger devolve disponível, em mesa e total, e acompanha o buy-in e a saída', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana']);
    const mesa = await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Carteira', mode: 'cash', capacity: 6, minBuy: 100, maxBuy: 300, startingChips: 200, smallBlind: 5, bigBlind: 10 });
    assert.equal(mesa.ok, true);

    const w0 = await srv.api('/ledger', { token: tokens.Ana });
    assert.ok(w0.available > 0);
    assert.equal(w0.inPlay, 0);
    assert.equal(w0.total, w0.available);
    assert.equal(w0.chips, w0.available, 'campo antigo "chips" continua igual ao disponível');
    assert.ok(w0.entries.some((e) => e.reason === 'welcome_bonus'), 'extrato traz o bônus de boas-vindas');
    assert.equal(typeof w0.bonusReadyAt, 'number');

    const c = new Client(srv.port, tokens.Ana); await c.ready; await c.wait('joined');
    c.send({ type: 'selectRoom', roomId: room.id }); await c.wait('roomSelected');
    await c.waitFor((x) => x.last('lobbyList')?.lobbies.some((l) => l.name === 'Carteira'), 4000);
    const lobby = c.last('lobbyList').lobbies.find((l) => l.name === 'Carteira');
    c.send({ type: 'joinLobby', lobbyId: lobby.id }); await c.wait('joinedLobby');
    c.send({ type: 'sitIn', amount: 200 }); await c.wait('sitInSuccess');

    const w1 = await srv.api('/ledger', { token: tokens.Ana });
    assert.equal(w1.inPlay, 200);
    assert.equal(w1.available, w0.available - 200);
    assert.equal(w1.total, w0.total, 'sentar na mesa não muda o total');
    assert.equal(w1.entries[0].reason, 'cash_buy_in');
    assert.equal(w1.entries[0].delta, -200);

    c.close();
  } finally { await srv.stop(); }
});

test('/ledger exige sessão válida', async () => {
  const srv = await startServer();
  try {
    const r = await fetch(`http://127.0.0.1:${srv.port}/api/ledger`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'invalido' }) });
    assert.equal(r.status, 401);
  } finally { await srv.stop(); }
});
