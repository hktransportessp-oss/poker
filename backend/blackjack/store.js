// backend/blackjack/store.js — fichas de treino do Blackjack 21: aposta, aposta extra, pagamento e devolução.
//
// Cada movimento acontece uma única vez porque a troca de estado no banco e o débito/crédito no saldo
// ficam na mesma transação, e a troca só vale se o estado anterior for o esperado (UPDATE ... WHERE status = ...):
//   aposta     INSERT em bj_bets (chave rodada+jogador)       → débito  'blackjack_bet'
//   extra      UPDATE bj_bets SET wagered = wagered + x       → débito  'blackjack_double' | 'blackjack_split' | 'blackjack_insurance'
//   pagamento  bj_rounds settling → settled; bj_bets placed → settled → crédito 'blackjack_payout'
//   devolução  bj_bets placed → refunded                      → crédito 'blackjack_refund'
// Reinício do servidor: rodadas 'settling' são pagas agora; rodadas 'open' (em aposta ou em jogo) são canceladas e as
// apostas devolvidas (recoverAtBoot). Repetir qualquer chamada não move fichas de novo.
import crypto from 'node:crypto';
import { db } from '../db.js';
import * as wallet from '../wallet.js';

const now = () => Date.now();
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sem transação */ } throw e; }
}

export const listTables = ({ includeInactive = false } = {}) =>
  db.prepare(`SELECT * FROM bj_tables ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, id`).all();
export const getTable = (id) => db.prepare('SELECT * FROM bj_tables WHERE id = ?').get(id);
export const getRound = (id) => db.prepare('SELECT * FROM bj_rounds WHERE id = ?').get(id);
export const getBet = (roundId, userId) => db.prepare('SELECT * FROM bj_bets WHERE round_id = ? AND user_id = ?').get(roundId, userId);
export const betsOf = (roundId) => db.prepare('SELECT * FROM bj_bets WHERE round_id = ? ORDER BY seat').all(roundId);

export function openRound(tableId, instanceId) {
  const id = 'bj' + crypto.randomBytes(9).toString('hex');
  db.prepare("INSERT INTO bj_rounds (id, table_id, instance_id, status, created_at) VALUES (?, ?, ?, 'open', ?)").run(id, tableId, instanceId, now());
  return id;
}
export const markDealt = (roundId) => db.prepare('UPDATE bj_rounds SET dealt_at = ? WHERE id = ? AND dealt_at IS NULL').run(now(), roundId);

/** Aposta inicial: cobra e registra juntos. { ok } | { error: 'insufficient_funds' | 'already_bet' | 'round_closed' }. */
export function placeBet(roundId, userId, seat, amount) {
  return tx(() => {
    const r = getRound(roundId);
    if (!r || r.status !== 'open' || r.dealt_at) return { error: 'round_closed' };
    if (getBet(roundId, userId)) return { error: 'already_bet' };
    if (!wallet.debitInTx(userId, amount, 'blackjack_bet', roundId)) return { error: 'insufficient_funds' };
    db.prepare("INSERT INTO bj_bets (round_id, user_id, seat, wagered, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'placed', ?, ?)")
      .run(roundId, userId, seat, amount, now(), now());
    return { ok: true };
  });
}

/** Aposta extra (dobrar, dividir, seguro) na mesma rodada: cobra e soma juntos. */
export function addWager(roundId, userId, amount, kind) {
  return tx(() => {
    const r = db.prepare("UPDATE bj_bets SET wagered = wagered + ?, updated_at = ? WHERE round_id = ? AND user_id = ? AND status = 'placed'").run(amount, now(), roundId, userId);
    if (Number(r.changes) !== 1) return { error: 'round_closed' };
    if (!wallet.debitInTx(userId, amount, `blackjack_${kind}`, roundId)) throw Object.assign(new Error('saldo'), { insufficient: true });
    return { ok: true };
  });
}
/** Igual a addWager, mas devolve { error: 'insufficient_funds' } em vez de lançar. */
export function chargeExtra(roundId, userId, amount, kind) {
  try { return addWager(roundId, userId, amount, kind); } catch (e) { if (e.insufficient) return { error: 'insufficient_funds' }; throw e; }
}

/** Devolve a aposta de um jogador ainda não distribuída (saiu ou caiu na fase de apostas). */
export function refundBet(roundId, userId, reason = 'left') {
  return tx(() => refundTx(roundId, userId, reason));
}
function refundTx(roundId, userId, reason) {
  const b = getBet(roundId, userId);
  if (!b) return false;
  const r = db.prepare("UPDATE bj_bets SET status = 'refunded', returned = wagered, updated_at = ? WHERE round_id = ? AND user_id = ? AND status = 'placed'").run(now(), roundId, userId);
  if (Number(r.changes) !== 1) return false;
  wallet.creditInTx(userId, b.wagered, 'blackjack_refund', `${roundId}:${reason}`);
  return true;
}

/** Cancela a rodada e devolve todas as apostas (sem rodada distribuída, ou reinício no meio). Seguro de repetir. */
export function cancelRound(roundId, reason) {
  return tx(() => {
    const r = db.prepare("UPDATE bj_rounds SET status = 'cancelled', cancel_reason = ?, settled_at = ? WHERE id = ? AND status = 'open'").run(reason, now(), roundId);
    if (Number(r.changes) !== 1) return 0;
    let n = 0;
    for (const b of betsOf(roundId)) if (refundTx(roundId, b.user_id, reason)) n++;
    return n;
  });
}

/** Grava o resultado da rodada (open → settling) e paga. results = engine.settleRound(). */
export function finishRound(roundId, results, { settleNow = true } = {}) {
  const r = db.prepare("UPDATE bj_rounds SET status = 'settling', result = ? WHERE id = ? AND status = 'open'")
    .run(JSON.stringify(results.map((x) => ({ userId: x.userId, seat: x.seat, wagered: x.wagered, returned: x.returned, hands: x.hands.map((h) => ({ outcome: h.outcome, bet: h.bet, returned: h.returned, playerTotal: h.playerTotal, dealerTotal: h.dealerTotal })) }))), roundId);
  if (Number(r.changes) !== 1) return false;
  if (settleNow) settleRound(roundId);
  return true;
}

/** Paga a rodada. Só quem troca 'settling' → 'settled' paga; cada aposta é paga uma vez (placed → settled). */
export function settleRound(roundId) {
  return tx(() => {
    const r = db.prepare("UPDATE bj_rounds SET status = 'settled', settled_at = ? WHERE id = ? AND status = 'settling'").run(now(), roundId);
    if (Number(r.changes) !== 1) return false;
    const results = JSON.parse(getRound(roundId).result || '[]');
    for (const x of results) {
      const b = getBet(roundId, x.userId);
      if (!b) continue;
      if (x.wagered !== b.wagered) console.error(`[21] ATENÇÃO: rodada ${roundId} ${x.userId}: aposta no motor ${x.wagered} ≠ cobrada ${b.wagered}.`);
      const u = db.prepare("UPDATE bj_bets SET status = 'settled', returned = ?, updated_at = ? WHERE round_id = ? AND user_id = ? AND status = 'placed'").run(x.returned, now(), roundId, x.userId);
      if (Number(u.changes) === 1 && x.returned > 0) wallet.creditInTx(x.userId, x.returned, 'blackjack_payout', roundId);
    }
    return true;
  });
}

/** Reinício: paga o que já tinha resultado e devolve o que estava em aberto. */
export function recoverAtBoot() {
  let settled = 0; let cancelled = 0;
  for (const { id } of db.prepare("SELECT id FROM bj_rounds WHERE status = 'settling'").all()) if (settleRound(id)) settled++;
  for (const { id } of db.prepare("SELECT id FROM bj_rounds WHERE status = 'open'").all()) { cancelRound(id, 'server_restart'); cancelled++; }
  if (settled || cancelled) console.log(`[21] reinício: ${settled} rodada(s) paga(s), ${cancelled} cancelada(s) com devolução.`);
  return { settled, cancelled };
}
