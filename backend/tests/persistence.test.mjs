// Persistência: migração de banco antigo, escrow atômico, devolução única e backup/restauração.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(here, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spc-persist-'));
const dbFile = path.join(tmp, 'poker.db');
process.env.DB_PATH = dbFile;
process.env.ADMIN_USERNAME = 'Dono';
process.env.ADMIN_PASSWORD = 'senhaAdmin1';

// Banco no formato ANTIGO (antes de status/salas/extrato detalhado), com uma conta, saldo e escrow pendente.
{
  const old = new DatabaseSync(dbFile);
  old.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
      chips INTEGER NOT NULL DEFAULT 10000, last_bonus_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE table_stakes (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, lobby_id TEXT NOT NULL, amount INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE chip_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, delta INTEGER NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);
    INSERT INTO users VALUES ('u1','Antiga','hash',7777,0,1);
    INSERT INTO users VALUES ('u2','Sentada','hash',9000,0,1);
    INSERT INTO chip_ledger (user_id, delta, reason, created_at) VALUES ('u1', 10000, 'welcome_bonus', 1);
    INSERT INTO table_stakes VALUES ('u2','mesa-x',1000,1);
  `);
  old.close();
}

const { db } = await import('../db.js');
const wallet = await import('../wallet.js');

const bal = (id) => db.prepare('SELECT chips FROM users WHERE id=?').get(id).chips;
const total = () => db.prepare('SELECT SUM(chips) s FROM users').get().s + (db.prepare('SELECT SUM(amount) s FROM table_stakes').get().s || 0);

test('migração preserva contas, saldos e extrato antigos', () => {
  assert.equal(bal('u1'), 7777);
  assert.equal(db.prepare("SELECT status FROM users WHERE id='u1'").get().status, 'approved');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM chip_ledger WHERE user_id='u1'").get().c, 1);
  const cols = db.prepare('PRAGMA table_info(chip_ledger)').all().map((c) => c.name);
  assert.ok(cols.includes('ref') && cols.includes('balance_after'));
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 11);
});

test('entrada insuficiente não cobra; entrada válida debita e cria escrow juntos', () => {
  assert.equal(wallet.buyIn('u1', 'mesa-a', 50000), 'insufficient');
  assert.equal(bal('u1'), 7777);
  assert.equal(wallet.buyIn('u1', 'mesa-a', 1000), 'ok');
  assert.equal(bal('u1'), 6777);
  assert.equal(db.prepare("SELECT amount FROM table_stakes WHERE user_id='u1'").get().amount, 1000);
});

test('repetir a entrada não cobra duas vezes', () => {
  assert.equal(wallet.buyIn('u1', 'mesa-a', 1000), 'already_seated');
  assert.equal(bal('u1'), 6777);
});

test('saída/prêmio devolve uma única vez, mesmo se chamada de novo', () => {
  assert.equal(wallet.settleStake('u1', 2500, 'cash_out'), 2500); // ganhou 1500 na mesa
  assert.equal(bal('u1'), 9277);
  assert.equal(wallet.settleStake('u1', 2500, 'cash_out'), 0); // repetição (saída + queda + reinício)
  assert.equal(bal('u1'), 9277);
});

test('extrato registra cada movimento com a mesa e o saldo depois', () => {
  const rows = wallet.listLedger('u1');
  assert.deepEqual(rows.slice(0, 2).map((r) => [r.reason, r.delta, r.balance, r.ref]), [
    ['cash_out', 2500, 9277, 'mesa-a'],
    ['cash_buy_in', -1000, 6777, 'mesa-a'],
  ]);
});

test('após reinício, o escrow pendente é devolvido uma única vez', () => {
  const before = total();
  assert.equal(wallet.refundOrphanedStakes(), 1);
  assert.equal(bal('u2'), 10000);
  assert.equal(wallet.refundOrphanedStakes(), 0); // segundo reinício: nada a devolver
  assert.equal(bal('u2'), 10000);
  assert.equal(total(), before, 'fichas conservadas (carteiras + escrow)');
});

test('conta zerada (bust) encerra o escrow sem devolver nada', () => {
  assert.equal(wallet.buyIn('u2', 'mesa-b', 1000), 'ok');
  wallet.clearStake('u2');
  assert.equal(wallet.settleStake('u2', 0, 'cash_out'), 0);
  assert.equal(bal('u2'), 9000);
});

test('backup e restauração recuperam contas e saldos', () => {
  const bk = path.join(tmp, 'copia.db');
  let r = spawnSync(process.execPath, [path.join(backendDir, 'scripts/backup.mjs'), bk], { env: process.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const snapshot = bal('u1');
  // "desastre": o banco perde dados depois do backup
  db.prepare("UPDATE users SET chips = 1 WHERE id='u1'").run();
  db.prepare("DELETE FROM users WHERE id='u2'").run();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  r = spawnSync(process.execPath, [path.join(backendDir, 'scripts/restore.mjs'), bk], { env: process.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const re = new DatabaseSync(dbFile, { readOnly: true });
  assert.equal(re.prepare("SELECT chips FROM users WHERE id='u1'").get().chips, snapshot);
  assert.ok(re.prepare("SELECT 1 FROM users WHERE id='u2'").get());
  assert.equal(re.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  re.close();
  assert.ok(fs.readdirSync(tmp).some((f) => f.includes('antes-da-restauracao')), 'guarda o banco anterior');
});

test('restauração recusa arquivo que não é backup', () => {
  const junk = path.join(tmp, 'lixo.db');
  fs.writeFileSync(junk, 'isto não é um banco');
  const r = spawnSync(process.execPath, [path.join(backendDir, 'scripts/restore.mjs'), junk], { env: process.env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
});
