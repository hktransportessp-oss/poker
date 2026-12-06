// Vitrine pública da Arena: sem login, só contagens, nada de nomes de sala, torneio ou jogador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

test('/api/arena é pública, lista só torneios ativos e não expõe nomes', async () => {
  const srv = await startServer();
  try {
    const adm = (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
    const room = (await srv.api('/admin/room-create', { token: adm, name: 'Sala Secreta' })).room;
    const start = Date.now() + 3_600_000;
    const mk = (name, max, chips) => srv.api('/admin/tournament-save', { token: adm, roomId: room.id, name, startAt: start, minPlayers: 2, maxPlayers: max, startingChips: chips, smallBlind: 10, levelMinutes: 5 });
    const a = await mk('Torneio Segredo A', 2, 100);
    const b = await mk('Torneio Segredo B', 6, 5000);
    const c = await mk('Torneio Cancelado', 6, 250);
    await srv.api('/admin/tournament-cancel', { token: adm, id: c.id });
    // um jogador inscrito no torneio B
    await srv.api('/register', { username: 'Jogador1', password: 'senha12345' });
    const u = (await srv.api('/admin/users', { token: adm })).users.find((x) => x.username === 'Jogador1');
    await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [room.id] });
    const tok = (await srv.api('/login', { username: 'Jogador1', password: 'senha12345' })).token;
    await srv.api('/tournaments/register', { token: tok, id: b.id });

    const res = await fetch(`http://localhost:${srv.port}/api/arena`); // GET, sem token
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.tournaments.length, 2, 'torneio cancelado não aparece');
    const byChips = Object.fromEntries(body.tournaments.map((t) => [t.startingChips, t]));
    assert.equal(byChips[5000].registered, 1); assert.equal(byChips[5000].maxPlayers, 6); assert.equal(byChips[5000].spotsLeft, 5);
    assert.equal(byChips[100].maxPlayers, 2); assert.equal(byChips[100].registered, 0);
    const raw = JSON.stringify(body);
    for (const secret of ['Segredo', 'Sala Secreta', 'Jogador1', room.id]) assert.ok(!raw.includes(secret), `vazou ${secret}`);
    assert.deepEqual(Object.keys(body.tournaments[0]).sort(), ['id', 'maxPlayers', 'minPlayers', 'registered', 'spotsLeft', 'startAt', 'startingChips', 'status']);
    void a;
  } finally { await srv.stop(); }
});
