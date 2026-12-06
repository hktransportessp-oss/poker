// Mesas permanentes (capacidade, entrada mín/máx, acesso, encerramento seguro), torneios agendados e histórico de mãos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setupUsers, balance, sleep } from './helpers.mjs';

const myId = (c) => c.msgs.find((m) => m.type === 'joined')?.playerId;
async function connect(srv, token, roomId) {
  const c = new Client(srv.port, token); await c.ready; await c.wait('joined');
  c.send({ type: 'selectRoom', roomId }); await c.wait('roomSelected');
  return c;
}
async function findLobby(c, name) {
  await c.waitFor((x) => x.last('lobbyList')?.lobbies.some((l) => l.name === name), 4000);
  return c.last('lobbyList').lobbies.find((l) => l.name === name);
}
/** Todos pagam/dão all-in na vez até a mão acabar. */
async function playOut(clients, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    for (const c of clients) {
      const s = c.last('gameState')?.state;
      if (s?.handInProgress && s.currentPlayerId === myId(c)) c.send({ type: 'action', action: 'allin' });
    }
    if (clients.every((c) => c.last('gameState') && !c.last('gameState').state.handInProgress) && Date.now() - t0 > 300) return true;
    await sleep(120);
  }
  return false;
}
const cashOuts = async (srv, token) => (await srv.api('/ledger', { token })).entries.filter((e) => e.reason === 'cash_out').length;

test('mesa oficial: capacidade, entrada mínima/máxima, senha e vaga livre no lobby', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana', 'Bia', 'Caio']);
    // privada sem senha é recusada
    const bad = await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Priv', mode: 'cash', isPrivate: true });
    assert.equal(bad.error, 'password_required');
    const r = await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Oficial 2 lugares', mode: 'cash', capacity: 2, minBuy: 100, maxBuy: 300, smallBlind: 5, bigBlind: 10, startingChips: 200, isPrivate: true, password: 'abc123' });
    assert.equal(r.ok, true);
    const [A, B, C] = [];
    const cl = {};
    for (const n of ['Ana', 'Bia', 'Caio']) cl[n] = await connect(srv, tokens[n], room.id);
    const l = await findLobby(cl.Ana, 'Oficial 2 lugares');
    assert.equal(l.maxPlayers, 2); assert.equal(l.minBuyIn, 100); assert.equal(l.maxBuyIn, 300); assert.equal(l.isPrivate, true); assert.equal(l.freeSeats, 2);
    // senha obrigatória
    cl.Ana.send({ type: 'joinLobby', lobbyId: l.id });
    assert.equal((await cl.Ana.wait('error')).code, 'password_required');
    cl.Ana.send({ type: 'joinLobby', lobbyId: l.id, password: 'abc123' }); assert.ok(await cl.Ana.wait('joinedLobby'));
    // fora da faixa
    const b0 = await balance(srv, tokens.Ana);
    for (const amount of [50, 301]) {
      const from = cl.Ana.msgs.length; cl.Ana.send({ type: 'sitIn', amount });
      assert.equal((await cl.Ana.wait('error', 2000, from))?.code, 'buyin_range');
    }
    assert.equal(await balance(srv, tokens.Ana), b0, 'recusa não mexe no saldo');
    // dentro da faixa
    cl.Ana.send({ type: 'sitIn', amount: 250 }); assert.ok(await cl.Ana.wait('sitInSuccess'));
    assert.equal(await balance(srv, tokens.Ana), b0 - 250);
    for (const n of ['Bia', 'Caio']) { cl[n].send({ type: 'joinLobby', lobbyId: l.id, password: 'abc123' }); await cl[n].wait('joinedLobby'); }
    cl.Bia.send({ type: 'sitIn', amount: 100 }); assert.ok(await cl.Bia.wait('sitInSuccess'));
    // lotada: 2 vagas ocupadas
    const bC = await balance(srv, tokens.Caio);
    const from = cl.Caio.msgs.length; cl.Caio.send({ type: 'sitIn', amount: 100 });
    assert.equal((await cl.Caio.wait('error', 2000, from))?.code, 'table_full');
    assert.equal(await balance(srv, tokens.Caio), bC);
    await cl.Ana.waitFor((c) => c.last('lobbyList')?.lobbies.find((x) => x.id === l.id)?.freeSeats === 0, 4000);
    Object.values(cl).forEach((c) => c.close());
  } finally { await srv.stop(); }
});

test('encerrar mesa com segurança: a mão termina, o saldo volta uma única vez e a mesa fecha', async () => {
  const srv = await startServer();
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana', 'Bia']);
    const r = await srv.api('/admin/official-save', { token: adm, roomId: room.id, name: 'Fechar', mode: 'cash', capacity: 6, minBuy: 200, maxBuy: 200, startingChips: 200, smallBlind: 5, bigBlind: 10 });
    assert.equal(r.ok, true);
    const total0 = (await balance(srv, tokens.Ana)) + (await balance(srv, tokens.Bia));
    const A = await connect(srv, tokens.Ana, room.id), B = await connect(srv, tokens.Bia, room.id);
    const l = await findLobby(A, 'Fechar');
    for (const c of [A, B]) { c.send({ type: 'joinLobby', lobbyId: l.id }); await c.wait('joinedLobby'); c.send({ type: 'sitIn' }); await c.wait('sitInSuccess'); }
    A.send({ type: 'ready' }); B.send({ type: 'ready' });
    assert.ok(await A.waitFor((c) => c.last('gameState')?.state.handInProgress, 5000), 'mão começou');
    const id = (await srv.api('/admin/official-list', { token: adm })).tables[0].id;
    assert.equal((await srv.api('/admin/official-close', { token: adm, id })).ok, true);
    // a mesa continua até a mão acabar
    await sleep(500);
    assert.ok(A.last('gameState').state.handInProgress, 'mão ativa segue');
    assert.equal(A.msgs.some((m) => m.type === 'error' && m.code === 'lobby_not_found'), false);
    assert.ok(await playOut([A, B]), 'mão concluída');
    assert.ok(await A.wait('error', 8000), 'jogadores avisados do encerramento');
    assert.equal(A.msgs.filter((m) => m.type === 'error').pop().code, 'lobby_not_found');
    await sleep(300);
    const total1 = (await balance(srv, tokens.Ana)) + (await balance(srv, tokens.Bia));
    assert.equal(total1, total0, 'fichas conservadas: nada se perdeu nem duplicou');
    assert.ok((await cashOuts(srv, tokens.Ana)) <= 1 && (await cashOuts(srv, tokens.Bia)) <= 1, 'devolução no máximo uma vez por jogador');
    const st = (await srv.api('/admin/official-list', { token: adm })).tables[0];
    assert.equal(st.open, false); assert.equal(st.enabled, false);
    // reabrir
    assert.equal((await srv.api('/admin/official-reopen', { token: adm, id })).ok, true);
    assert.equal((await srv.api('/admin/official-list', { token: adm })).tables[0].open, true);
    A.close(); B.close();
  } finally { await srv.stop(); }
});

test('torneio agendado: inscrição, duplicidade, lotação, cancelamento, início, classificação e histórico de mãos', async () => {
  const srv = await startServer({ env: { TOURNAMENT_OPEN_MIN: '60', TOURNAMENT_MIN_LEAD_MS: '1000', POKER_FAST_TEST: '1' } });
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana', 'Bia', 'Caio']);
    const startAt = Date.now() + 9000;
    const mk = await srv.api('/admin/tournament-save', { token: adm, roomId: room.id, name: 'Torneio IT', startAt, minPlayers: 2, maxPlayers: 2, startingChips: 200, smallBlind: 50, levelMinutes: 5 });
    assert.equal(mk.ok, true);
    const tid = mk.id;
    const reg = (n) => srv.api('/tournaments/register', { token: tokens[n], id: tid });
    assert.equal((await reg('Ana')).tournaments[0].registered, 1);
    assert.equal((await reg('Ana')).error, 'already_registered');
    const un = await srv.api('/tournaments/unregister', { token: tokens.Ana, id: tid });
    assert.equal(un.tournaments[0].registeredByMe, false);
    assert.equal((await reg('Ana')).tournaments[0].registered, 1);
    assert.equal((await reg('Bia')).tournaments[0].registered, 2);
    assert.equal((await reg('Caio')).error, 'tournament_full');
    // jogador sem inscrição não senta
    const [A, B, C] = [await connect(srv, tokens.Ana, room.id), await connect(srv, tokens.Bia, room.id), await connect(srv, tokens.Caio, room.id)];
    const l = await findLobby(A, 'Torneio IT');
    assert.equal(l.tournamentId, tid);
    for (const c of [A, B, C]) { c.send({ type: 'joinLobby', lobbyId: l.id }); await c.wait('joinedLobby'); }
    const f = C.msgs.length; C.send({ type: 'sitIn' });
    assert.equal((await C.wait('error', 2000, f))?.code, 'not_registered');
    for (const c of [A, B]) { c.send({ type: 'sitIn' }); await c.wait('sitInSuccess'); }
    // não começa antes da hora (mesmo que todos estejam sentados)
    await sleep(1500);
    assert.equal(A.last('gameState')?.state.handInProgress ?? false, false);
    // na hora: começa sozinho
    assert.ok(await A.waitFor((c) => c.last('gameState')?.state.handInProgress, 14000), 'torneio começou no horário');
    assert.ok(await playOut([A, B], 25000));
    assert.ok(await A.waitFor((c) => c.last('gameState')?.state.tournament?.status === 'finished', 20000), 'torneio terminou');
    const standings = A.last('gameState').state.tournament.standings;
    assert.deepEqual(standings.map((s) => s.place), [1, 2]);
    await sleep(2500);
    const list = (await srv.api('/admin/tournament-list', { token: adm })).tournaments.find((t) => t.id === tid);
    assert.equal(list.status, 'finished');
    assert.deepEqual(list.entries.map((e) => e.place).sort(), [1, 2], 'classificação final gravada');
    // histórico de mãos: busca por ID
    const hands = (await srv.api('/admin/hands', { token: adm })).hands;
    assert.ok(hands.length >= 1);
    const h = (await srv.api('/admin/hand', { token: adm, id: hands[0].id })).hand;
    assert.equal(h.id, hands[0].id); assert.ok(h.players.length >= 2); assert.ok(h.players[0].cards.length === 2);
    assert.equal((await srv.api('/admin/hand', { token: adm, id: 999999 })).error, 'not_found');
    assert.equal((await srv.api('/admin/hand', { token: tokens.Ana, id: hands[0].id })).error, 'forbidden');
    [A, B, C].forEach((c) => c.close());
  } finally { await srv.stop(); }
});

test('torneio sem o mínimo de jogadores é cancelado e avisa; inscrição fecha no horário', async () => {
  const srv = await startServer({ env: { TOURNAMENT_OPEN_MIN: '60', TOURNAMENT_MIN_LEAD_MS: '1000' } });
  try {
    const { adm, room, tokens } = await setupUsers(srv, ['Ana', 'Bia']);
    const mk = await srv.api('/admin/tournament-save', { token: adm, roomId: room.id, name: 'Vazio', startAt: Date.now() + 5000, minPlayers: 3, maxPlayers: 6, startingChips: 200, smallBlind: 10, levelMinutes: 5 });
    const tid = mk.id;
    for (const n of ['Ana', 'Bia']) assert.equal((await srv.api('/tournaments/register', { token: tokens[n], id: tid })).error, undefined);
    const A = await connect(srv, tokens.Ana, room.id), B = await connect(srv, tokens.Bia, room.id);
    const l = await findLobby(A, 'Vazio');
    for (const c of [A, B]) { c.send({ type: 'joinLobby', lobbyId: l.id }); await c.wait('joinedLobby'); c.send({ type: 'sitIn' }); await c.wait('sitInSuccess'); }
    const err = await A.wait('error', 12000);
    assert.equal(err?.code, 'lobby_not_found'); assert.match(err.message, /cancelado/i);
    const t = (await srv.api('/admin/tournament-list', { token: adm })).tournaments.find((x) => x.id === tid);
    assert.equal(t.status, 'cancelled'); assert.match(t.cancelReason, /mínimo/);
    assert.equal((await srv.api('/tournaments/register', { token: tokens.Ana, id: tid })).error, 'tournament_cancelled');
    // jogador comum não cria nem cancela
    assert.equal((await srv.api('/admin/tournament-save', { token: tokens.Ana, roomId: room.id, name: 'X', startAt: Date.now() + 99999 })).error, 'forbidden');
    A.close(); B.close();
  } finally { await srv.stop(); }
});
