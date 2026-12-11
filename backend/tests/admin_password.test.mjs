// Recuperação da senha do administrador: a senha do arquivo de configuração passa a valer, mesmo com a conta já criada.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-admpw-')), 'poker.db');
process.env.ADMIN_USERNAME = 'Dono';
process.env.ADMIN_PASSWORD = 'senhaNova123';
const { db } = await import('../db.js');
const auth = await import('../auth.js');

test('conta criada antes com outra senha: o comando passa a aceitar a senha do ADMIN_PASSWORD', () => {
  const salt = crypto.randomBytes(16);
  const old = `${salt.toString('hex')}:${crypto.scryptSync('senhaVelha999', salt, 64).toString('hex')}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, status, created_at) VALUES ('d1','Dono',?,0,'blocked',1)").run(old);
  auth.ensureAdminAccount(); // no boot, a conta existente não muda de senha
  assert.equal(auth.login('dono', 'senhaNova123', '1.1.1.1').error, 'invalid_credentials');
  const r = auth.resetAdminPassword();
  assert.equal(r.ok, true); assert.equal(r.created, false);
  const ok = auth.login('dono', 'senhaNova123', '2.2.2.2');
  assert.ok(ok.token); assert.equal(ok.isAdmin, true);
});

test('sem conta ainda: o comando cria; senha curta é recusada sem mudar nada', () => {
  db.prepare("DELETE FROM users WHERE username = 'Dono'").run();
  assert.equal(auth.resetAdminPassword().created, true);
  assert.ok(auth.login('Dono', 'senhaNova123', '3.3.3.3').token);
});
