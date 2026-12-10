// backend/tournaments.js — torneios agendados de uma mesa.
//
// Inscrição: gratuita ou em fichas, de UMA carteira escolhida no torneio (treino ou compradas). A pilha inicial
// (starting_chips) é outro campo: são as fichas de torneio com que a pessoa joga, sem relação com o valor pago.
//   - cobrança única: a inscrição só existe uma vez por jogador; a troca de estado da inscrição é o que impede cobrar de novo;
//   - cancelamento: cada inscrição cobrada volta para a carteira de origem, uma única vez;
//   - desistência antes do início: devolve a inscrição, uma única vez;
//   - o valor e a carteira cobrados ficam gravados na inscrição (mudar o torneio depois não muda o que foi cobrado).
// Fichas de treino: tudo numa transação do SQLite. Fichas compradas: diário + referência única no livro-razão (ver purchased/).
import crypto from 'node:crypto';
import { db } from './db.js';
import * as wallet from './wallet.js';
import * as pw from './purchased/purchasedWallet.js';
import * as house from './house.js';

export const ENTRY_WALLETS = ['free', 'training', 'purchased'];
export const MAX_ENTRY_FEE = 100_000_000;
// Inscrição que vale (conta vaga): sem custo, cobrança em andamento ou cobrada.
const ACTIVE = "('none','charging','charged')";

const clamp = (v, min, max, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

/** Minutos antes do início em que a mesa abre para os inscritos sentarem. */
export const openMinutes = () => clamp(process.env.TOURNAMENT_OPEN_MIN, 1, 24 * 60, 15);

const view = (t, count, mine) => t && {
  id: t.id, roomId: t.room_id, name: t.name, startAt: t.start_at, minPlayers: t.min_players, maxPlayers: t.max_players,
  startingChips: t.starting_chips, smallBlind: t.small_blind, bigBlind: t.small_blind * 2, levelMinutes: t.level_minutes,
  status: t.status, cancelReason: t.cancel_reason, lobbyId: t.lobby_id, registered: count,
  spotsLeft: Math.max(0, t.max_players - count), registeredByMe: !!mine, myFeeStatus: mine ? mine.fee_status : null, finishedAt: t.finished_at,
  entryWallet: t.entry_wallet || 'free', entryFee: t.entry_fee || 0,
  // Taxa da casa e prêmio: antes de terminar, estimativa com os inscritos atuais; depois, o que foi pago.
  housePct: t.house_pct ?? 10,
  prize: (t.entry_wallet || 'free') === 'free' ? null
    : t.prize_status === 'settled' ? { settled: true, pool: t.prize_pool, fee: t.house_fee }
      : (({ pool, fee, places }) => ({ settled: false, pool, fee, places }))(house.prizeBreakdown(count * (t.entry_fee || 0), count, t.house_pct ?? 10)),
};

const count = (id) => db.prepare(`SELECT COUNT(*) AS n FROM tournament_entries WHERE tournament_id = ? AND fee_status IN ${ACTIVE}`).get(id).n;
const myEntry = (id, userId) => db.prepare(`SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ? AND fee_status IN ${ACTIVE}`).get(id, userId);
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sem transação */ } throw e; }
}
export const getRaw = (id) => db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id);

export function list({ userId = null, roomIds = null } = {}) {
  const rows = db.prepare("SELECT * FROM tournaments WHERE status IN ('scheduled','open','running') OR finished_at > ? OR (status = 'cancelled' AND created_at > ?) ORDER BY start_at").all(Date.now() - 24 * 3600_000, Date.now() - 24 * 3600_000);
  return rows
    .filter((t) => !roomIds || roomIds.includes(t.room_id))
    .map((t) => view(t, count(t.id), userId && myEntry(t.id, userId)));
}

/** Vitrine pública da Arena: só números. Sem nome da sala, nome do torneio nem de jogadores. */
export function publicList() {
  const rows = db.prepare("SELECT * FROM tournaments WHERE status IN ('scheduled','open','running') ORDER BY start_at ASC LIMIT 24").all();
  return rows.map((t) => {
    const n = count(t.id);
    return { id: t.id, startAt: t.start_at, status: t.status, startingChips: t.starting_chips, minPlayers: t.min_players, maxPlayers: t.max_players, registered: n, spotsLeft: Math.max(0, t.max_players - n) };
  });
}

export function entries(id) {
  return db.prepare('SELECT user_id AS userId, username, registered_at AS registeredAt, place, fee_wallet AS feeWallet, fee_amount AS feeAmount, fee_status AS feeStatus FROM tournament_entries WHERE tournament_id = ? ORDER BY COALESCE(place, 999), registered_at').all(id);
}

export function normalize(b) {
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 40) return { error: 'invalid_name' };
  if (!db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(String(b.roomId || ''))) return { error: 'not_found' };
  const startAt = Math.floor(Number(b.startAt));
  if (!Number.isFinite(startAt) || startAt < Date.now() + (Number(process.env.TOURNAMENT_MIN_LEAD_MS) >= 0 ? Number(process.env.TOURNAMENT_MIN_LEAD_MS) : 60_000) || startAt > Date.now() + 60 * 86_400_000) return { error: 'invalid_start' };
  const minPlayers = clamp(b.minPlayers, 2, 10, 2);
  const maxPlayers = clamp(b.maxPlayers, minPlayers, 10, Math.max(minPlayers, 9));
  // Inscrição: gratuita ou em fichas de UMA carteira. Valor em fichas inteiras; pilha inicial é outro campo.
  const entryWallet = ENTRY_WALLETS.includes(b.entryWallet) ? b.entryWallet : 'free';
  let entryFee = 0;
  if (entryWallet !== 'free') {
    const f = typeof b.entryFee === 'number' || (typeof b.entryFee === 'string' && /^\d+$/.test(b.entryFee.trim())) ? Number(b.entryFee) : NaN;
    if (!Number.isSafeInteger(f) || f < 1 || f > MAX_ENTRY_FEE) return { error: 'invalid_entry_fee' };
    entryFee = f;
  }
  if (entryWallet === 'purchased' && !pw.enabled()) return { error: 'purchased_wallet_off' };
  // Parte das inscrições que fica com a casa (o resto é o prêmio). 0–50 %, padrão 10 %.
  const hp = b.housePct === undefined || b.housePct === null || String(b.housePct).trim() === '' ? 10 : Number(String(b.housePct).replace(',', '.'));
  if (!Number.isFinite(hp) || hp < 0 || hp > 50) return { error: 'invalid_house_pct' };
  const housePct = Math.round(hp * 100) / 100;
  return {
    data: {
      roomId: String(b.roomId), name, startAt, minPlayers, maxPlayers, entryWallet, entryFee, housePct,
      startingChips: clamp(b.startingChips, 100, 1_000_000, 1500),
      smallBlind: clamp(b.smallBlind, 1, 100_000, 10),
      levelMinutes: clamp(b.levelMinutes, 1, 60, 5),
    },
  };
}

export function create(d) {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO tournaments (id, room_id, name, start_at, min_players, max_players, starting_chips, small_blind, level_minutes, status, created_at, entry_wallet, entry_fee, house_pct)
              VALUES (?,?,?,?,?,?,?,?,?,'scheduled',?,?,?,?)`)
    .run(id, d.roomId, d.name, d.startAt, d.minPlayers, d.maxPlayers, d.startingChips, d.smallBlind, d.levelMinutes, Date.now(), d.entryWallet, d.entryFee, d.housePct ?? 10);
  return id;
}

/** Só dá para editar enquanto ninguém se inscreveu e a mesa ainda não abriu. */
export function update(id, d) {
  const t = getRaw(id);
  if (!t) return { error: 'not_found' };
  if (t.status !== 'scheduled') return { error: 'tournament_started' };
  // Com inscritos, a inscrição (carteira e valor) não muda: quem já pagou pagou aquele valor naquela carteira.
  if ((d.entryWallet !== t.entry_wallet || d.entryFee !== t.entry_fee || (d.housePct ?? 10) !== t.house_pct) && count(id) > 0) return { error: 'entries_exist' };
  db.prepare(`UPDATE tournaments SET room_id=?, name=?, start_at=?, min_players=?, max_players=?, starting_chips=?, small_blind=?, level_minutes=?, entry_wallet=?, entry_fee=?, house_pct=? WHERE id=?`)
    .run(d.roomId, d.name, d.startAt, d.minPlayers, d.maxPlayers, d.startingChips, d.smallBlind, d.levelMinutes, d.entryWallet, d.entryFee, d.housePct ?? 10, id);
  return { id };
}

/**
 * Inscrição (assíncrona: a carteira comprada fala com o livro-razão). Devolve { ok } | { ok, pending } | { error }.
 * `expect` = { fee, wallet } que o jogador viu na tela; se o torneio mudou nesse intervalo, recusa (terms_changed).
 */
export async function register(id, user, expect = null) {
  const t = getRaw(id);
  if (!t) return { error: 'not_found' };
  if (t.status === 'cancelled') return { error: 'tournament_cancelled' };
  if (!['scheduled', 'open'].includes(t.status) || Date.now() >= t.start_at) return { error: 'registration_closed' };
  const wal = t.entry_wallet || 'free';
  const fee = t.entry_fee || 0;
  if (expect && ((expect.fee !== undefined && Number(expect.fee) !== fee) || (expect.wallet !== undefined && String(expect.wallet) !== wal))) return { error: 'terms_changed' };
  if (wal === 'purchased' && !pw.enabled()) return { error: 'purchased_wallet_off' };
  let op = null;
  try {
    const r = tx(() => {
      const fresh = getRaw(id);
      if (!fresh || fresh.status === 'cancelled' || !['scheduled', 'open'].includes(fresh.status) || fresh.entry_wallet !== t.entry_wallet || fresh.entry_fee !== t.entry_fee) return { error: 'terms_changed' };
      const cur = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(id, user.id);
      let round = 1;
      if (cur) {
        if (['none', 'charging', 'charged'].includes(cur.fee_status)) return { error: 'already_registered' };
        if (cur.fee_status === 'refunding') return { error: 'refund_pending' };
        round = cur.round + 1; // devolvida: nova inscrição, nova referência
      }
      if (count(id) >= t.max_players) return { error: 'tournament_full' };
      let status = 'none';
      if (wal === 'training') {
        // cobra e inscreve na MESMA transação: ou acontece tudo ou nada
        if (!wallet.debitInTx(user.id, fee, 'tournament_entry', id)) return { error: 'insufficient_funds' };
        status = 'charged';
      } else if (wal === 'purchased') status = 'charging';
      if (cur) {
        db.prepare('UPDATE tournament_entries SET registered_at = ?, place = NULL, fee_wallet = ?, fee_amount = ?, fee_status = ?, round = ? WHERE tournament_id = ? AND user_id = ?')
          .run(Date.now(), wal === 'free' ? null : wal, fee, status, round, id, user.id);
      } else {
        db.prepare('INSERT INTO tournament_entries (tournament_id, user_id, username, registered_at, fee_wallet, fee_amount, fee_status, round) VALUES (?,?,?,?,?,?,?,?)')
          .run(id, user.id, user.username, Date.now(), wal === 'free' ? null : wal, fee, status, round);
      }
      if (wal === 'purchased') op = pw.chargeEntryTx({ userId: user.id, tournamentId: id, tournamentName: t.name, amount: fee, round });
      return { ok: true };
    });
    if (r.error) return r;
  } catch (e) { return { error: 'server_error' }; }
  if (!op) return { ok: true };
  const res = await pw.postNow(op);
  if (res === 'posted') return { ok: true };
  if (res === 'rejected') return { error: 'insufficient_funds' };
  // Livro-razão fora do ar: a cobrança fica pendente e se resolve sozinha. A vaga fica guardada; a inscrição só vale depois de cobrada.
  return { ok: true, pending: true };
}

/** Desistência antes do início: a inscrição cobrada volta para a carteira de origem, uma única vez. */
export function unregister(id, userId) {
  const t = getRaw(id);
  if (!t) return { error: 'not_found' };
  if (!['scheduled', 'open'].includes(t.status) || Date.now() >= t.start_at) return { error: 'registration_closed' };
  let op = null;
  const r = tx(() => {
    const cur = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(id, userId);
    if (!cur || !['none', 'charging', 'charged'].includes(cur.fee_status)) return { error: 'not_registered' };
    if (cur.fee_status === 'charging') return { error: 'entry_processing' };
    if (cur.fee_status === 'none') { db.prepare('DELETE FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').run(id, userId); return { ok: true }; }
    if (cur.fee_wallet === 'training') {
      const u = db.prepare("UPDATE tournament_entries SET fee_status = 'refunded' WHERE tournament_id = ? AND user_id = ? AND round = ? AND fee_status = 'charged'").run(id, userId, cur.round);
      if (Number(u.changes) === 1) wallet.creditInTx(userId, cur.fee_amount, 'tournament_refund', id);
    } else op = pw.refundEntryTx(cur, t.name, 'unregistered');
    return { ok: true };
  });
  if (op) pw.sendLater(op);
  return r;
}

/** Só quem está inscrito E já pagou pode sentar. */
export const isRegistered = (id, userId) => !!db.prepare("SELECT 1 FROM tournament_entries WHERE tournament_id = ? AND user_id = ? AND fee_status IN ('none','charged')").get(id, userId);

/** Devolve, dentro de uma transação aberta, toda inscrição cobrada de um torneio. Cada inscrição só volta uma vez. */
function refundChargedTx(t) {
  const ops = [];
  for (const e of db.prepare("SELECT * FROM tournament_entries WHERE tournament_id = ? AND fee_status = 'charged'").all(t.id)) {
    if (e.fee_wallet === 'training') {
      const u = db.prepare("UPDATE tournament_entries SET fee_status = 'refunded' WHERE tournament_id = ? AND user_id = ? AND round = ? AND fee_status = 'charged'").run(t.id, e.user_id, e.round);
      if (Number(u.changes) === 1) wallet.creditInTx(e.user_id, e.fee_amount, 'tournament_refund', t.id);
    } else {
      const op = pw.refundEntryTx(e, t.name, 'tournament_cancelled');
      if (op) ops.push(op);
    }
  }
  return ops;
}

/** Cancela o torneio e devolve as inscrições cobradas, tudo numa transação. Chamar de novo não devolve nada a mais. */
export function cancel(id, reason) {
  const ops = tx(() => {
    const t = getRaw(id);
    if (!t) return [];
    db.prepare("UPDATE tournaments SET status = 'cancelled', cancel_reason = COALESCE(?, cancel_reason) WHERE id = ?").run(reason ?? null, id);
    return refundChargedTx(t);
  });
  pw.sendLater(ops);
}

/** Rede de segurança (timer e partida do servidor): torneio cancelado com inscrição ainda "cobrada" é devolvido. */
export function settleCancelled() {
  const rows = db.prepare("SELECT DISTINCT t.id FROM tournaments t JOIN tournament_entries e ON e.tournament_id = t.id WHERE t.status = 'cancelled' AND e.fee_status = 'charged'").all();
  for (const r of rows) {
    const ops = tx(() => { const t = getRaw(r.id); return t ? refundChargedTx(t) : []; });
    pw.sendLater(ops);
  }
  return rows.length;
}

export const setStatus = (id, status, extra = {}) => db.prepare('UPDATE tournaments SET status = ?, cancel_reason = COALESCE(?, cancel_reason), lobby_id = COALESCE(?, lobby_id), finished_at = COALESCE(?, finished_at) WHERE id = ?')
  .run(status, extra.reason ?? null, extra.lobbyId ?? null, extra.finishedAt ?? null, id);

export function saveStandings(id, standings) {
  const up = db.prepare('UPDATE tournament_entries SET place = ? WHERE tournament_id = ? AND username = ?');
  for (const s of standings) up.run(s.place, id, s.name);
}

export const dueForOpen = (now = Date.now()) => db.prepare("SELECT * FROM tournaments WHERE status = 'scheduled' AND start_at - ? <= ?").all(openMinutes() * 60_000, now);
export const activeWithLobby = () => db.prepare("SELECT * FROM tournaments WHERE status IN ('open','running') AND lobby_id IS NOT NULL").all();
export const cancelOpen = () => db.prepare("SELECT * FROM tournaments WHERE status IN ('scheduled','open')").all();
