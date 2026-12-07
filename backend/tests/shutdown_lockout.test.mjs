// Desligamento seguro e bloqueio de login por tentativas erradas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupUsers } from './helpers.mjs';

test('desligar o servidor ocioso sai rápido (SIGTERM)', async () => {
  const srv = await startServer();
  const t0 = Date.now();
  await srv.stop();
  assert.ok(Date.now() - t0 < 4000, 'saiu em poucos segundos');
});

test('5 senhas erradas travam a conta por 15 min; a senha certa depois não destrava; outra conta não é afetada', async () => {
  const srv = await startServer();
  try {
    await setupUsers(srv, ['Ana', 'Bia']);
    for (let i = 0; i < 5; i++) {
      const r = await srv.api('/login', { username: 'Ana', password: 'errada-' + i });
      assert.equal(r.error, 'invalid_credentials');
    }
    const locked = await srv.api('/login', { username: 'Ana', password: 'errada-final' });
    assert.equal(locked.error, 'account_locked');
    assert.ok(locked.retryAfter > 0 && locked.retryAfter <= 900);
    // mesmo com a senha certa, continua travada
    const still = await srv.api('/login', { username: 'Ana', password: 'senha12345' });
    assert.equal(still.error, 'account_locked');
    // outra conta segue normal
    const bia = await srv.api('/login', { username: 'Bia', password: 'senha12345' });
    assert.ok(bia.token);
  } finally { await srv.stop(); }
});

test('senha certa antes do limite zera a contagem', async () => {
  const srv = await startServer();
  try {
    await setupUsers(srv, ['Caio']);
    for (let i = 0; i < 4; i++) await srv.api('/login', { username: 'Caio', password: 'x' + i });
    assert.ok((await srv.api('/login', { username: 'Caio', password: 'senha12345' })).token);
    for (let i = 0; i < 4; i++) assert.equal((await srv.api('/login', { username: 'Caio', password: 'y' + i })).error, 'invalid_credentials');
  } finally { await srv.stop(); }
});
