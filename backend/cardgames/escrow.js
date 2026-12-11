// backend/cardgames/escrow.js — dinheiro das partidas de Truco e Pife: entrada, devolução, prêmio e taxa da casa.
//
// A carteira é da MESA (card_tables.wallet), nunca do cliente. Cada movimento acontece uma única vez:
//   - Fichas compradas: cada movimento é uma operação do livro-razão com referência única
//       entrada    cg:<partida>:in:<jogador>:<tentativa>      users:<id>:available → cardgames:<partida>:pot
//       devolução  cg:<partida>:refund:<jogador>:<tentativa>  pot → available
//       prêmio     cg:<partida>:prize:<jogador>               pot → available
//       taxa       cg:<partida>:fee                           pot → house:fees   (+ linha em house_revenue)
//     A operação é gravada no SQLite antes de ir ao livro-razão; se a rede cair ou o servidor reiniciar, é reenviada com a
//     mesma referência e o livro-razão aplica uma vez.
//   - Fichas de treino: débito/crédito no saldo do jogo dentro da mesma transação que troca o estado da inscrição
//     (UPDATE ... WHERE status = <anterior>): repetir não faz nada.
//   - Liquidação: a partida passa a 'settling' com o resultado gravado; a troca 'settling' → 'settled' e todos os prêmios
//     acontecem numa única transação. Reiniciar no meio retoma a liquidação (recoverAtBoot), sem pagar duas vezes.
import { db } from '../db.js';
import * as wallet from '../wallet.js';
import * as purchased from '../purchased/purchasedWallet.js';
import { acct } from '../purchased/ledgerDriver.js';
import { CHIP_ASSET } from '../purchased/config.js';
import { LedgerError } from '../purchased/ledgerDriver.js';

const now = () => Date.now();
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sem transação */ } throw e; }
}
const log = (...a) => console.log('[cartas]', ...a);
export const GAME_NAMES = { truco_paulista: 'Truco Paulista', truco_mineiro: 'Truco Mineiro', pife: 'Pife' };
export const SEATS = { truco_paulista: 4, truco_mineiro: 4, pife: 2 };

const getMatch = (id) => db.prepare('SELECT * FROM card_matches WHERE id = ?').get(id);
const getEntry = (matchId, userId) => db.prepare('SELECT * FROM card_match_entries WHERE match_id = ? AND user_id = ?').get(matchId, userId);
const tableName = (m) => db.prepare('SELECT name FROM card_tables WHERE id = ?').get(m.table_id)?.name || GAME_NAMES[m.game];
const label = (m) => `${GAME_NAMES[m.game]} · ${tableName(m)}`;

// ---------------------------------------------------------------- divisão do prêmio

/**
 * Pote = entrada × lugares. Taxa da casa = fee_pct% do pote (arredonda para baixo). Prêmio líquido = pote − taxa.
 * Truco: metade para cada vencedor; a ficha ímpar vai para quem entrou primeiro na mesa. Pife: tudo para o vencedor.
 * winners = [{ userId, joinedAt, seat }]
 */
export function prizeSplit({ entry, seats, feePct, winners }) {
  const pot = entry * seats;
  const fee = Math.floor((pot * feePct) / 100);
  const net = pot - fee;
  const sorted = [...winners].sort((a, b) => a.joinedAt - b.joinedAt || a.seat - b.seat);
  const each = Math.floor(net / sorted.length);
  const prizes = new Map(sorted.map((w) => [w.userId, each]));
  const rest = net - each * sorted.length;
  if (sorted.length && rest > 0) prizes.set(sorted[0].userId, each + rest);
  return { pot, fee, net, prizes };
}

// ---------------------------------------------------------------- entrada

/**
 * Cobra a entrada de um jogador numa partida em espera. Devolve { ok } ou { error, message }.
 * Compradas: espera a confirmação do livro-razão (o lugar só vale depois dela).
 */
export async function reserve(matchId, userId, seat) {
  const m = getMatch(matchId);
  if (!m || m.status !== 'waiting') return { error: 'match_closed', message: 'Esta partida não aceita mais entradas.' };
  const prev = getEntry(matchId, userId);
  if (prev && ['reserving', 'paid'].includes(prev.status)) return { error: 'already_in', message: 'Você já está nesta partida.' };
  const attempt = prev ? prev.attempt + 1 : 1;
  const t = now();
  const upsert = (status) => {
    if (prev) db.prepare('UPDATE card_match_entries SET status = ?, seat = ?, amount = ?, prize = 0, attempt = ?, joined_at = ?, updated_at = ? WHERE match_id = ? AND user_id = ?')
      .run(status, seat, m.entry, attempt, t, t, matchId, userId);
    else db.prepare('INSERT INTO card_match_entries (match_id, user_id, seat, status, amount, attempt, joined_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(matchId, userId, seat, status, m.entry, attempt, t, t);
  };

  if (m.wallet === 'training') {
    return tx(() => {
      if (m.entry > 0 && !wallet.debitInTx(userId, m.entry, 'cardgame_entry', matchId)) {
        return { error: 'insufficient_funds', need: m.entry, wallet: 'training', message: `Saldo de treino insuficiente: a entrada é de ${m.entry.toLocaleString('pt-BR')} fichas.` };
      }
      upsert('paid');
      return { ok: true };
    });
  }

  // fichas compradas
  if (!purchased.enabled()) return { error: 'purchased_off', message: 'As fichas compradas estão desligadas neste servidor.' };
  try {
    const available = await purchased.getAvailable(userId);
    if (available < m.entry) return { error: 'insufficient_funds', need: m.entry, have: available, wallet: 'purchased', message: `Saldo de fichas compradas insuficiente: a entrada é de ${m.entry.toLocaleString('pt-BR')} e você tem ${available.toLocaleString('pt-BR')}.` };
  } catch (e) {
    if (e instanceof LedgerError) return { error: 'ledger_unavailable', message: 'O saldo de fichas compradas não respondeu agora. Tente de novo em instantes. Nenhuma ficha foi usada.' };
    throw e;
  }
  const ref = `cg:${matchId}:in:${userId}:${attempt}`;
  let op;
  try {
    op = tx(() => {
      const again = getEntry(matchId, userId);
      if (again && ['reserving', 'paid'].includes(again.status)) return null;
      upsert('reserving');
      const o = purchased.createOp('cg_entry', userId, ref, {
        reference: ref,
        postings: [{ source: acct.available(userId), destination: acct.cardPot(matchId), asset: CHIP_ASSET, amount: m.entry }],
        metadata: { type: 'cardgame_entry', userId, matchId, game: m.game, attempt: String(attempt), entry: String(m.entry) },
      });
      purchased.addStatement(userId, { kind: 'cardgame_entry', chips: -m.entry, status: 'processing', ref, lobbyId: matchId, lobbyName: label(m), detail: { matchId, game: m.game } });
      return o;
    });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return { error: 'already_in', message: 'Entrada já registrada.' };
    throw e;
  }
  if (!op) return { error: 'already_in', message: 'Você já está nesta partida.' };
  const r = await purchased.postNow(op);
  const e = getEntry(matchId, userId);
  if (r === 'posted' && e?.status === 'paid') return { ok: true };
  if (r === 'rejected') return { error: 'insufficient_funds', need: m.entry, wallet: 'purchased', message: 'Saldo de fichas compradas insuficiente para esta entrada.' };
  if (e?.status === 'reserving') {
    // Sem resposta do livro-razão: desiste do lugar. Se a cobrança acabar confirmada depois, ela volta sozinha (uma vez).
    db.prepare("UPDATE card_match_entries SET status = 'abandoned', updated_at = ? WHERE match_id = ? AND user_id = ? AND status = 'reserving'").run(now(), matchId, userId);
    return { error: 'ledger_unavailable', message: 'O saldo de fichas compradas não respondeu agora. Se algo foi reservado, volta sozinho para você.' };
  }
  return { error: 'match_closed', message: 'A partida foi encerrada antes da confirmação. A entrada volta para você.' };
}

// ---------------------------------------------------------------- devolução

/** Cria a devolução de uma inscrição paga. Chamar dentro de tx. Devolve a operação (compradas) ou null. */
function refundTx(m, e, reason) {
  if (m.wallet === 'training') {
    const r = db.prepare("UPDATE card_match_entries SET status = 'refunded', updated_at = ? WHERE match_id = ? AND user_id = ? AND status = 'paid'").run(now(), m.id, e.user_id);
    if (Number(r.changes) === 1 && e.amount > 0) wallet.creditInTx(e.user_id, e.amount, 'cardgame_refund', m.id);
    return null;
  }
  if (e.status === 'reserving') {
    // ainda sem confirmação: quando confirmar, o tratador devolve
    db.prepare("UPDATE card_match_entries SET status = 'abandoned', updated_at = ? WHERE match_id = ? AND user_id = ? AND status = 'reserving'").run(now(), m.id, e.user_id);
    return null;
  }
  const r = db.prepare("UPDATE card_match_entries SET status = 'refunding', updated_at = ? WHERE match_id = ? AND user_id = ? AND status IN ('paid','abandoned_paid')").run(now(), m.id, e.user_id);
  if (Number(r.changes) !== 1) return null;
  const ref = `cg:${m.id}:refund:${e.user_id}:${e.attempt}`;
  if (purchased.findOp(ref)) return null;
  const op = purchased.createOp('cg_refund', e.user_id, ref, {
    reference: ref,
    postings: [{ source: acct.cardPot(m.id), destination: acct.available(e.user_id), asset: CHIP_ASSET, amount: e.amount }],
    metadata: { type: 'cardgame_refund', userId: e.user_id, matchId: m.id, attempt: String(e.attempt), amount: String(e.amount), reason },
  });
  purchased.addStatement(e.user_id, { kind: 'cardgame_refund', chips: e.amount, status: 'processing', ref, lobbyId: m.id, lobbyName: label(m), detail: { matchId: m.id, reason } });
  return op;
}

/** Jogador saiu da partida em espera: devolve a entrada (uma vez). */
export function refundEntry(matchId, userId, reason = 'left') {
  const ops = tx(() => {
    const m = getMatch(matchId); const e = getEntry(matchId, userId);
    if (!m || !e) return [];
    return [refundTx(m, e, reason)];
  });
  purchased.sendLater(ops);
}

/** Cancela a partida (antes do fim ou empate) e devolve todas as entradas, sem taxa. Seguro de repetir. */
export function cancelMatch(matchId, reason) {
  const ops = tx(() => {
    const r = db.prepare("UPDATE card_matches SET status = 'cancelled', cancel_reason = ?, ended_at = ? WHERE id = ? AND status IN ('waiting','running')").run(reason, now(), matchId);
    if (Number(r.changes) !== 1) return [];
    const m = getMatch(matchId);
    return db.prepare("SELECT * FROM card_match_entries WHERE match_id = ? AND status IN ('paid','reserving')").all(matchId).map((e) => refundTx(m, e, reason));
  });
  purchased.sendLater(ops);
  return ops;
}

// ---------------------------------------------------------------- início e liquidação

/** Partida cheia e todas as entradas confirmadas: passa a 'running'. */
export function markRunning(matchId) {
  const r = db.prepare("UPDATE card_matches SET status = 'running', started_at = ? WHERE id = ? AND status = 'waiting'").run(now(), matchId);
  return Number(r.changes) === 1;
}

/** Fim da partida: grava o resultado e liquida. winners = userIds; result = resumo público. */
export function finish(matchId, winners, result, { settleNow = true } = {}) {
  const r = db.prepare("UPDATE card_matches SET status = 'settling', result = ?, ended_at = ? WHERE id = ? AND status = 'running'")
    .run(JSON.stringify({ ...result, winners }), now(), matchId);
  if (Number(r.changes) !== 1) return false;
  if (settleNow) settle(matchId);
  return true;
}

/** Paga prêmios e a taxa da casa. Idempotente: só quem troca 'settling' → 'settled' paga. */
export function settle(matchId) {
  const ops = [];
  const done = tx(() => {
    const r = db.prepare("UPDATE card_matches SET status = 'settled', settled_at = ? WHERE id = ? AND status = 'settling'").run(now(), matchId);
    if (Number(r.changes) !== 1) return false;
    const m = getMatch(matchId);
    const result = JSON.parse(m.result || '{}');
    const entries = db.prepare("SELECT * FROM card_match_entries WHERE match_id = ? AND status = 'paid'").all(matchId);
    const winSet = new Set(result.winners || []);
    const winners = entries.filter((e) => winSet.has(e.user_id)).map((e) => ({ userId: e.user_id, joinedAt: e.joined_at, seat: e.seat }));
    const { fee, prizes } = prizeSplit({ entry: m.entry, seats: entries.length, feePct: m.fee_pct, winners });
    const lbl = label(m);
    for (const e of entries) {
      const prize = prizes.get(e.user_id) || 0;
      db.prepare('UPDATE card_match_entries SET status = ?, prize = ?, updated_at = ? WHERE match_id = ? AND user_id = ?')
        .run(prize > 0 || winSet.has(e.user_id) ? 'won' : 'lost', prize, now(), matchId, e.user_id);
      if (prize <= 0) continue;
      if (m.wallet === 'training') { wallet.creditInTx(e.user_id, prize, 'cardgame_prize', matchId); continue; }
      const ref = `cg:${matchId}:prize:${e.user_id}`;
      if (purchased.findOp(ref)) continue;
      ops.push(purchased.createOp('cg_prize', e.user_id, ref, {
        reference: ref,
        postings: [{ source: acct.cardPot(matchId), destination: acct.available(e.user_id), asset: CHIP_ASSET, amount: prize }],
        metadata: { type: 'cardgame_prize', userId: e.user_id, matchId, game: m.game, prize: String(prize) },
      }));
      purchased.addStatement(e.user_id, { kind: 'cardgame_prize', chips: prize, status: 'processing', ref, lobbyId: matchId, lobbyName: lbl, detail: { matchId, game: m.game } });
    }
    if (fee > 0) {
      const ref = `cg:${matchId}:fee`;
      db.prepare(`INSERT OR IGNORE INTO house_revenue (ref, kind, wallet, amount, lobby_id, lobby_name, status, created_at)
                  VALUES (?, 'cardgame_fee', ?, ?, ?, ?, 'recorded', ?)`).run(ref, m.wallet === 'purchased' ? 'purchased' : 'training', fee, matchId, lbl, now());
      const payers = entries.map((e) => e.user_id);
      const ins = db.prepare('INSERT OR IGNORE INTO rake_paid (revenue_ref, user_id, wallet, amount, created_at) VALUES (?, ?, ?, ?, ?)');
      for (const u of payers) ins.run(ref, u, m.wallet === 'purchased' ? 'purchased' : 'training', Math.floor(fee / payers.length), now());
      if (m.wallet === 'purchased' && !purchased.findOp(ref)) {
        ops.push(purchased.createOp('cg_fee', 'house', ref, {
          reference: ref,
          postings: [{ source: acct.cardPot(matchId), destination: acct.houseFees, asset: CHIP_ASSET, amount: fee }],
          metadata: { type: 'cardgame_fee', matchId, game: m.game, fee: String(fee) },
        }));
      }
    }
    return true;
  });
  purchased.sendLater(ops);
  return done;
}

// ---------------------------------------------------------------- respostas do livro-razão

const meta = (op) => JSON.parse(op.payload).metadata;
purchased.registerOpHandler('cg_entry', {
  posted(op) {
    const m = meta(op);
    purchased.updateStatement(op.ref, 'completed');
    const r = db.prepare("UPDATE card_match_entries SET status = 'paid', updated_at = ? WHERE match_id = ? AND user_id = ? AND attempt = ? AND status = 'reserving'")
      .run(now(), m.matchId, m.userId, Number(m.attempt));
    if (Number(r.changes) === 1) return;
    // Cobrança confirmada, mas o jogador já tinha desistido (ou a partida acabou): devolve uma vez.
    const e = getEntry(m.matchId, m.userId);
    if (!e || e.attempt !== Number(m.attempt) || e.status !== 'abandoned') return;
    db.prepare("UPDATE card_match_entries SET status = 'abandoned_paid' WHERE match_id = ? AND user_id = ?").run(m.matchId, m.userId);
    const op2 = refundTx(getMatch(m.matchId), { ...e, status: 'abandoned_paid' }, 'abandoned');
    if (op2) purchased.sendLater(op2);
  },
  rejected(op, reason) {
    const m = meta(op);
    purchased.updateStatement(op.ref, 'failed', { reason });
    db.prepare("UPDATE card_match_entries SET status = 'failed', updated_at = ? WHERE match_id = ? AND user_id = ? AND attempt = ? AND status IN ('reserving','abandoned')")
      .run(now(), m.matchId, m.userId, Number(m.attempt));
  },
});
purchased.registerOpHandler('cg_refund', {
  posted(op) {
    const m = meta(op);
    purchased.updateStatement(op.ref, 'completed');
    db.prepare("UPDATE card_match_entries SET status = 'refunded', updated_at = ? WHERE match_id = ? AND user_id = ? AND status = 'refunding'").run(now(), m.matchId, m.userId);
  },
  rejected(op, reason) {
    purchased.updateStatement(op.ref, 'failed', { reason });
    console.error(`[cartas] ATENÇÃO: devolução ${op.ref} recusada (${reason}). Conferir no livro-razão.`);
  },
});
purchased.registerOpHandler('cg_prize', {
  posted(op) { purchased.updateStatement(op.ref, 'completed'); },
  rejected(op, reason) { purchased.updateStatement(op.ref, 'failed', { reason }); console.error(`[cartas] ATENÇÃO: prêmio ${op.ref} recusado (${reason}).`); },
});
purchased.registerOpHandler('cg_fee', {
  posted(op) { db.prepare("UPDATE house_revenue SET status = 'posted' WHERE ref = ?").run(op.ref); },
  rejected(op, reason) { db.prepare("UPDATE house_revenue SET status = 'failed' WHERE ref = ?").run(op.ref); console.error(`[cartas] ATENÇÃO: taxa ${op.ref} recusada (${reason}).`); },
});

// ---------------------------------------------------------------- reinício do servidor

/**
 * Partidas em memória não sobrevivem ao reinício: as em espera ou em jogo são canceladas e devolvidas (uma vez);
 * as que já tinham terminado ('settling') são liquidadas agora.
 */
export function recoverAtBoot() {
  let settled = 0; let cancelled = 0;
  for (const { id } of db.prepare("SELECT id FROM card_matches WHERE status = 'settling'").all()) if (settle(id)) settled++;
  for (const { id } of db.prepare("SELECT id FROM card_matches WHERE status IN ('waiting','running')").all()) { cancelMatch(id, 'server_restart'); cancelled++; }
  if (settled || cancelled) log(`reinício: ${settled} partida(s) liquidada(s), ${cancelled} cancelada(s) com devolução.`);
  return { settled, cancelled };
}

/** Partidas cujas entradas passaram pelo livro-razão (conferência do monitor). */
export function potMatchIds() {
  return db.prepare("SELECT DISTINCT match_id FROM card_match_entries e JOIN card_matches m ON m.id = e.match_id WHERE m.wallet = 'purchased'").all().map((r) => r.match_id);
}
