// backend/db.js — SQLite persistence (node:sqlite, Node >= 22.5)
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'poker.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA synchronous = NORMAL;'); // seguro com WAL; evita perder o banco em queda de energia

export const DB_PATH = dbPath;

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    chips         INTEGER NOT NULL DEFAULT 10000,
    last_bonus_at INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS table_stakes (
    user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    lobby_id   TEXT NOT NULL,
    amount     INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chip_ledger (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta      INTEGER NOT NULL,
    reason     TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

// ---- Migrações (idempotentes) ----
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userCols.includes('status')) {
  // Contas que já existiam antes desta versão continuam liberadas.
  db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'");
}

db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS room_members (
    room_id  TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  );
`);

// ---- Migração 3: extrato consultável (referência da mesa e saldo após cada movimento) ----
const ledgerCols = db.prepare('PRAGMA table_info(chip_ledger)').all().map((c) => c.name);
if (!ledgerCols.includes('ref')) db.exec('ALTER TABLE chip_ledger ADD COLUMN ref TEXT');
if (!ledgerCols.includes('balance_after')) db.exec('ALTER TABLE chip_ledger ADD COLUMN balance_after INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS idx_ledger_user ON chip_ledger(user_id, id)');
db.exec(`
  CREATE TABLE IF NOT EXISTS official_tables (
    id             TEXT PRIMARY KEY,
    room_id        TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    mode           TEXT NOT NULL DEFAULT 'cash',
    starting_chips INTEGER NOT NULL DEFAULT 1000,
    small_blind    INTEGER NOT NULL DEFAULT 10,
    big_blind      INTEGER NOT NULL DEFAULT 20,
    password       TEXT,
    start_at       INTEGER,
    level_minutes  INTEGER NOT NULL DEFAULT 5,
    created_at     INTEGER NOT NULL
  );
`);
db.exec('PRAGMA user_version = 4;');
