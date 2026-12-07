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

// Grava a movimentação. Sempre chamada dentro de uma transação, depois de alterar o saldo.
function record(userId, delta, reason, ref = null) {
  const bal = db.prepare('SELECT chips FROM users WHERE id = ?').get(userId)?.chips ?? null;
  db.prepare('INSERT INTO chip_ledger (user_id, delta, reason, created_at, ref, balance_after) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, delta, reason, Date.now(), ref, bal);
}

/** Extrato do jogador (mais recente primeiro). */
export function listLedger(userId, limit = 100) {
  limit = Math.min(Math.max(Math.floor(limit) || 100, 1), 500);
  return db.prepare('SELECT id, delta, reason, ref, balance_after AS balance, created_at AS at FROM chip_ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, limit);
}

export function getBalance(userId) {
  const row = db.prepare('SELECT chips FROM users WHERE id = ?').get(userId);
  return row ? row.chips : 0;
}

/** Fichas do jogador guardadas numa mesa agora (buy-in em andamento). Não entram no saldo disponível. */
export function getInPlay(userId) {
  const row = db.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM table_stakes WHERE user_id = ?').get(userId);
  return Number(row?.n) || 0;
}

/** Resumo da carteira: disponível (pode usar agora), em mesa e total. */
export function walletSummary(userId) {
  const available = getBalance(userId);
  const inPlay = getInPlay(userId);
  return { available, inPlay, total: available + inPlay };
}

/** Atomically remove chips. Returns false if the balance is insufficient. */
export function debit(userId, amount, reason, ref = null) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return false;
  return tx(() => {
    const r = db.prepare('UPDATE users SET chips = chips - ? WHERE id = ? AND chips >= ?').run(amount, userId, amount);
    if (Number(r.changes) !== 1) return false;
    record(userId, -amount, reason, ref);
    return true;
  });
}

/** Variantes para uso DENTRO de uma transação já aberta pelo chamador (inscrição de torneio: cobrar e inscrever juntos). */
export function debitInTx(userId, amount, reason, ref = null) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return false;
  const r = db.prepare('UPDATE users SET chips = chips - ? WHERE id = ? AND chips >= ?').run(amount, userId, amount);
  if (Number(r.changes) !== 1) return false;
  record(userId, -amount, reason, ref);
  return true;
}
export function creditInTx(userId, amount, reason, ref = null) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return false;
  const r = db.prepare('UPDATE users SET chips = chips + ? WHERE id = ?').run(amount, userId);
  if (Number(r.changes) !== 1) return false;
  record(userId, amount, reason, ref);
  return true;
}

export function credit(userId, amount, reason, ref = null) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return false;
  return tx(() => {
    const r = db.prepare('UPDATE users SET chips = chips + ? WHERE id = ?').run(amount, userId);
    if (Number(r.changes) !== 1) return false;
    record(userId, amount, reason, ref);
    return true;
  });
}

// ---- Escrow: buy-in guardado enquanto o jogador está sentado numa mesa Cash ----

/**
 * Entrada na mesa: desconta o buy-in e registra o escrow na MESMA transação.
 * Retorna 'ok', 'insufficient' ou 'already_seated'. Repetir a chamada não cobra duas vezes.
 */
export function buyIn(userId, lobbyId, amount) {
  amount = Math.floor(amount);
  if (!(amount > 0)) return 'insufficient';
  return tx(() => {
    // Uma mesa de cada vez, em qualquer carteira: as mesmas fichas nunca ficam em duas mesas.
    if (db.prepare('SELECT 1 FROM table_stakes WHERE user_id = ?').get(userId)) return 'already_seated';
    if (db.prepare('SELECT 1 FROM purchased_stakes WHERE user_id = ?').get(userId)) return 'already_seated';
    const r = db.prepare('UPDATE users SET chips = chips - ? WHERE id = ? AND chips >= ?').run(amount, userId, amount);
    if (Number(r.changes) !== 1) return 'insufficient';
    record(userId, -amount, 'cash_buy_in', lobbyId);
    db.prepare('INSERT INTO table_stakes (user_id, lobby_id, amount, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, lobbyId, amount, Date.now());
    return 'ok';
  });
}

/**
 * Encerra o escrow e devolve `amount` à carteira, tudo numa transação.
 * Só age se existir escrow: chamadas repetidas (saída + queda de conexão + reinício) devolvem uma única vez.
 * Retorna quantas fichas foram creditadas.
 */
export function settleStake(userId, amount, reason) {
  return tx(() => {
    const st = db.prepare('SELECT lobby_id, amount FROM table_stakes WHERE user_id = ?').get(userId);
    if (!st) return 0;
    db.prepare('DELETE FROM table_stakes WHERE user_id = ?').run(userId);
    amount = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
    if (amount > 0) {
      db.prepare('UPDATE users SET chips = chips + ? WHERE id = ?').run(amount, userId);
      record(userId, amount, reason, st.lobby_id);
    }
    return amount;
  });
}

/** Devolve o buy-in original (usado quando o sentar falha). */
export function refundStake(userId, reason) {
  const st = db.prepare('SELECT amount FROM table_stakes WHERE user_id = ?').get(userId);
  return st ? settleStake(userId, st.amount, reason) : 0;
}

/** Jogador zerou as fichas: o escrow acaba sem devolução (as fichas ficaram na mesa). */
export function clearStake(userId) {
  db.prepare('DELETE FROM table_stakes WHERE user_id = ?').run(userId);
}

/** Ao iniciar o servidor: quem estava sentado quando ele parou recebe o buy-in de volta, uma única vez. */
export function refundOrphanedStakes() {
  const rows = db.prepare('SELECT user_id FROM table_stakes').all();
  let n = 0;
  for (const r of rows) if (refundStake(r.user_id, 'refund_server_restart') > 0) n++;
  return n;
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
