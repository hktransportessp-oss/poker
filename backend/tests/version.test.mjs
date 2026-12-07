// /api/version expõe só o identificador da release (sem dados sensíveis) e nunca fica em cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

test('/api/version é pública, sem cache e só traz sha e builtAt', async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`http://localhost:${srv.port}/api/version`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /no-store/);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ['builtAt', 'sha']);
    assert.ok(typeof body.sha === 'string' && body.sha.length > 0);
  } finally { await srv.stop(); }
});
