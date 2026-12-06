// Doze retratos: os seis originais continuam válidos e os novos são aceitos; valores desconhecidos caem no padrão.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AVATARS, normalizeAvatar, DEFAULT_AVATAR } from '../auth.js';
import { startServer } from './helpers.mjs';

test('os seis retratos originais seguem na lista e a lista tem doze ids únicos', () => {
  for (const k of ['estrategista', 'dama', 'veterano', 'sombra', 'blefadora', 'cartola']) assert.ok(AVATARS.includes(k), k);
  assert.equal(AVATARS.length, 12); assert.equal(new Set(AVATARS).size, 12);
  assert.equal(normalizeAvatar('homem'), 'estrategista'); assert.equal(normalizeAvatar('algo-inexistente'), DEFAULT_AVATAR);
});

test('conta salva e devolve um retrato novo; escolhas antigas não mudam', async () => {
  const srv = await startServer();
  try {
    const adm = (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
    for (const [n, av] of [['Antiga', 'veterano'], ['Nova', 'madame']]) {
      await srv.api('/register', { username: n, password: 'senha12345', avatar: av });
      const u = (await srv.api('/admin/users', { token: adm })).users.find((x) => x.username === n);
      await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
    }
    const tA = (await srv.api('/login', { username: 'Antiga', password: 'senha12345' })).token;
    const tN = (await srv.api('/login', { username: 'Nova', password: 'senha12345' })).token;
    assert.equal((await srv.api('/me', { token: tA })).avatar, 'veterano');
    assert.equal((await srv.api('/me', { token: tN })).avatar, 'madame');
    assert.equal((await srv.api('/avatar', { token: tA, avatar: 'capitao' })).avatar, 'capitao');
    assert.equal((await srv.api('/avatar', { token: tA, avatar: 'x' })).avatar, DEFAULT_AVATAR);
  } finally { await srv.stop(); }
});
