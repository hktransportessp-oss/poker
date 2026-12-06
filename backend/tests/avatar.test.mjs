// Personagem da mesa: escolhido no cadastro, validado no servidor e enviado no estado da mesa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client } from './helpers.mjs';

test('cadastro guarda o personagem; valor inválido vira neutro; troca depois do login', async () => {
  const srv = await startServer();
  try {
    const adm = (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
    const room = (await srv.api('/admin/room-create', { token: adm, name: 'Sala AV' })).room;
    const nomes = { Ana: 'mulher', Beto: 'cartola', Cris: 'qualquer-coisa', Dani: undefined };
    const tokens = {};
    for (const [n, av] of Object.entries(nomes)) {
      const r = await srv.api('/register', { username: n, password: 'senha12345', avatar: av });
      assert.equal(r.pending, true);
      const u = (await srv.api('/admin/users', { token: adm })).users.find((x) => x.username === n);
      await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [room.id] });
      tokens[n] = (await srv.api('/login', { username: n, password: 'senha12345' })).token;
    }
    const av = async (n) => (await srv.api('/me', { token: tokens[n] })).avatar;
    assert.equal(await av('Ana'), 'dama'); // valor antigo vira o retrato correspondente
    assert.equal(await av('Beto'), 'cartola');
    assert.equal(await av('Cris'), 'sombra');
    assert.equal(await av('Dani'), 'sombra');
    assert.equal((await srv.api('/avatar', { token: tokens.Dani, avatar: 'blefadora' })).avatar, 'blefadora');
    assert.equal(await av('Dani'), 'blefadora');
    // a escolha vale depois de logar de novo (salva na conta)
    const t2 = (await srv.api('/login', { username: 'Dani', password: 'senha12345' })).token;
    assert.equal((await srv.api('/me', { token: t2 })).avatar, 'blefadora');
    assert.equal((await srv.api('/avatar', { token: 'x', avatar: 'homem' })).status, 401);

    // o personagem aparece para todos no estado da mesa
    const A = new Client(srv.port, tokens.Ana), B = new Client(srv.port, tokens.Beto);
    await Promise.all([A.ready, B.ready]);
    for (const c of [A, B]) { c.send({ type: 'selectRoom', roomId: room.id }); await c.wait('roomSelected'); }
    A.send({ type: 'createLobby', settings: { name: 'AV', mode: 'cash', startingChips: 1000, smallBlind: 10, bigBlind: 20 } });
    const lobbyId = (await A.wait('lobbyCreated')).lobbyId;
    B.send({ type: 'joinLobby', lobbyId }); await B.wait('joinedLobby');
    await A.waitFor((c) => (c.last('gameState')?.state.players || []).length === 2, 3000);
    const ps = A.last('gameState').state.players;
    assert.equal(ps.find((p) => p.name === 'Ana').avatar, 'dama');
    assert.equal(ps.find((p) => p.name === 'Beto').avatar, 'cartola');
    // trocar de retrato com a mesa aberta atualiza o assento para os outros jogadores
    await srv.api('/avatar', { token: tokens.Beto, avatar: 'veterano' });
    await A.waitFor((c) => c.last('gameState')?.state.players.find((p) => p.name === 'Beto')?.avatar === 'veterano', 3000);
    A.ws.close(); B.ws.close();
  } finally { await srv.stop(); }
});
