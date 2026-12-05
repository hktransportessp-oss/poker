// backend/wallet.js — virtual-chip wallet (atomic, ledgered)
import { db } from './db.js';

export const DAILY_BONUS = 2000;
export const BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function record(userId, delta, reason) {
  db.prepare('INSERT INTO chip_ledger (user_id, delta, reason, created_at) VALUES (?, ?, ?, ?)')
    .run(userId, delta, reason, Date.now());
}

export function getBalance(userId) {
  const row = db.prepare('SELECT chips FROM users WHERE id = ?').get(userId);
  return row ? row.chips : 0;
}

/** Atomically remove chips. Returns false if the balance is insufficient. */
export function debit(userId, amount, reason) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return false;
  return tx(() => {
    const r = db.prepare('UPDATE users SET chips = chips - ? WHERE id = ? AND chips >= ?').run(amount, userId, amount);
    if (Number(r.changes) !== 1) return false;
    record(userId, -amount, reason);
    return true;
  });
}

export function credit(userId, amount, reason) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return false;
  return tx(() => {
    const r = db.prepare('UPDATE users SET chips = chips + ? WHERE id = ?').run(amount, userId);
    if (Number(r.changes) !== 1) return false;
    record(userId, amount, reason);
    return true;
  });
}

// ---- Escrow: buy-in recorded while the player is seated at a cash table ----
export function setStake(userId, lobbyId, amount) {
  db.prepare(`INSERT INTO table_stakes (user_id, lobby_id, amount, created_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET lobby_id = excluded.lobby_id, amount = excluded.amount, created_at = excluded.created_at`)
    .run(userId, lobbyId, Math.floor(amount), Date.now());
}

export function clearStake(userId) {
  db.prepare('DELETE FROM table_stakes WHERE user_id = ?').run(userId);
}

/** On server start: players seated when the server stopped get their buy-in back. */
export function refundOrphanedStakes() {
  const rows = db.prepare('SELECT user_id, amount FROM table_stakes').all();
  for (const r of rows) {
    credit(r.user_id, r.amount, 'refund_server_restart');
    clearStake(r.user_id);
  }
  return rows.length;
}

// ---- Daily bonus ----
export function bonusReadyAt(userId) {
  const row = db.prepare('SELECT last_bonus_at FROM users WHERE id = ?').get(userId);
  return row ? row.last_bonus_at + BONUS_COOLDOWN_MS : Infinity;
}

export function claimDailyBonus(userId) {
  return tx(() => {
    const row = db.prepare('SELECT last_bonus_at FROM users WHERE id = ?').get(userId);
    if (!row) return { error: 'invalid_session' };
    const readyAt = row.last_bonus_at + BONUS_COOLDOWN_MS;
    if (Date.now() < readyAt) return { error: 'cooldown', readyAt };
    db.prepare('UPDATE users SET chips = chips + ?, last_bonus_at = ? WHERE id = ?').run(DAILY_BONUS, Date.now(), userId);
    record(userId, DAILY_BONUS, 'daily_bonus');
    return { chips: getBalance(userId), amount: DAILY_BONUS, readyAt: Date.now() + BONUS_COOLDOWN_MS };
  });
}
