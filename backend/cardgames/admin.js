// backend/cardgames/admin.js — painel: mesas de Truco e Pife (entrada, taxa, carteira, ativar/pausar) e consulta de partidas.
import { db } from '../db.js';
import * as escrow from './escrow.js';

export const GAMES = Object.keys(escrow.GAME_NAMES);
const WALLETS = ['training', 'purchased'];
const MAX_ENTRY = 10_000_000;

export function listTables() {
  const stats = new Map(db.prepare(`SELECT table_id, COUNT(*) AS n, SUM(CASE WHEN status = 'settled' THEN 1 ELSE 0 END) AS settled,
                                           SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled
                                    FROM card_matches GROUP BY table_id`).all().map((r) => [r.table_id, r]));
  return db.prepare('SELECT * FROM card_tables ORDER BY game, wallet, sort, entry').all().map((t) => {
    const seats = escrow.SEATS[t.game];
    const { fee, net } = escrow.prizeSplit({ entry: t.entry, seats, feePct: t.fee_pct, winners: [] });
    const s = stats.get(t.id) || {};
    return {
      id: t.id, game: t.game, gameName: escrow.GAME_NAMES[t.game], wallet: t.wallet, name: t.name, entry: t.entry, feePct: t.fee_pct,
      active: !!t.active, sort: t.sort, seats, pot: t.entry * seats, fee, prize: net, updatedAt: t.updated_at, updatedBy: t.updated_by,
      matches: s.n || 0, settled: s.settled || 0, cancelled: s.cancelled || 0,
    };
  });
}

/** Normaliza o formulário. Devolve { data } ou { error }. */
export function normalize(body = {}) {
  const game = String(body.game || '');
  const walletKind = String(body.wallet || '');
  const name = String(body.name || '').trim().slice(0, 40);
  const entry = Math.floor(Number(body.entry));
  const feePct = Math.floor(Number(body.feePct));
  if (!GAMES.includes(game)) return { error: 'invalid_game' };
  if (!WALLETS.includes(walletKind)) return { error: 'invalid_wallet' };
  if (!name) return { error: 'invalid_name' };
  if (!Number.isFinite(entry) || entry < 0 || entry > MAX_ENTRY) return { error: 'invalid_entry' };
  if (walletKind === 'purchased' && entry < 100) return { error: 'invalid_entry' };
  if (!Number.isFinite(feePct) || feePct < 0 || feePct > 20) return { error: 'invalid_fee' };
  return { data: { game, wallet: walletKind, name, entry, feePct, active: body.active === undefined ? null : !!body.active, sort: Math.floor(Number(body.sort) || 0) } };
}

/** Cria ou edita. A mudança só vale para partidas novas (a partida guarda entrada e taxa de quando começou). */
export function saveTable(id, data, by) {
  const t = Date.now();
  if (id) {
    const before = db.prepare('SELECT * FROM card_tables WHERE id = ?').get(id);
    if (!before) return { error: 'not_found' };
    if (before.game !== data.game) return { error: 'game_locked' };
    db.prepare('UPDATE card_tables SET wallet = ?, name = ?, entry = ?, fee_pct = ?, active = ?, sort = ?, updated_at = ?, updated_by = ? WHERE id = ?')
      .run(data.wallet, data.name, data.entry, data.feePct, data.active === null ? before.active : data.active ? 1 : 0, data.sort, t, by, id);
    return { id, before };
  }
  const nid = 'ct-' + Math.random().toString(36).slice(2, 10);
  db.prepare('INSERT INTO card_tables (id, game, wallet, name, entry, fee_pct, active, sort, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(nid, data.game, data.wallet, data.name, data.entry, data.feePct, data.active ? 1 : 0, data.sort, t, t, by);
  return { id: nid, before: null };
}

/** Ativa ou pausa todas as mesas de uma carteira numa modalidade. Partidas em andamento seguem até o fim. */
export function setGameActive(game, walletKind, active, by) {
  if (!GAMES.includes(game) || !WALLETS.includes(walletKind)) return { error: 'invalid' };
  const r = db.prepare('UPDATE card_tables SET active = ?, updated_at = ?, updated_by = ? WHERE game = ? AND wallet = ?').run(active ? 1 : 0, Date.now(), by, game, walletKind);
  return { changed: Number(r.changes) };
}

/** Partidas recentes com inscrições, devoluções e prêmios. */
export function listMatches({ game = '', wallet: walletKind = '', status = '', limit = 50 } = {}) {
  const where = []; const args = [];
  if (GAMES.includes(game)) { where.push('m.game = ?'); args.push(game); }
  if (WALLETS.includes(walletKind)) { where.push('m.wallet = ?'); args.push(walletKind); }
  if (['waiting', 'running', 'settling', 'settled', 'cancelled'].includes(status)) { where.push('m.status = ?'); args.push(status); }
  const lim = Math.min(Math.max(Math.floor(Number(limit) || 50), 1), 200);
  const rows = db.prepare(`SELECT m.*, t.name AS table_name FROM card_matches m LEFT JOIN card_tables t ON t.id = m.table_id
                           ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.created_at DESC LIMIT ?`).all(...args, lim);
  const entries = db.prepare(`SELECT e.*, u.username FROM card_match_entries e LEFT JOIN users u ON u.id = e.user_id WHERE e.match_id = ? ORDER BY e.seat`);
  const fee = db.prepare('SELECT amount, status FROM house_revenue WHERE ref = ?');
  return rows.map((m) => {
    const es = entries.all(m.id);
    const f = fee.get(`cg:${m.id}:fee`);
    return {
      id: m.id, game: m.game, gameName: escrow.GAME_NAMES[m.game], wallet: m.wallet, tableName: m.table_name, entry: m.entry, feePct: m.fee_pct, status: m.status,
      cancelReason: m.cancel_reason, createdAt: m.created_at, startedAt: m.started_at, endedAt: m.ended_at, settledAt: m.settled_at,
      result: m.result ? JSON.parse(m.result) : null, fee: f?.amount || 0, feeStatus: f?.status || null,
      entries: es.map((e) => ({ userId: e.user_id, name: e.username || e.user_id, seat: e.seat, status: e.status, amount: e.amount, prize: e.prize, attempt: e.attempt })),
    };
  });
}

/** Totais do período: entradas, devoluções, prêmios e taxa, por carteira e modalidade. */
export function totals({ days = 30 } = {}) {
  const since = Date.now() - Math.min(366, Math.max(1, Math.floor(Number(days) || 30))) * 86_400_000;
  const rows = db.prepare(`SELECT m.game, m.wallet, e.status, COUNT(*) AS n, SUM(e.amount) AS amount, SUM(e.prize) AS prize
                           FROM card_match_entries e JOIN card_matches m ON m.id = e.match_id WHERE m.created_at >= ? GROUP BY m.game, m.wallet, e.status`).all(since);
  const out = {};
  for (const r of rows) {
    const k = `${r.game}|${r.wallet}`;
    const o = out[k] || (out[k] = { game: r.game, gameName: escrow.GAME_NAMES[r.game], wallet: r.wallet, entries: 0, entered: 0, refunded: 0, prizes: 0, fee: 0 });
    if (['won', 'lost', 'paid', 'refunding', 'refunded', 'abandoned_paid'].includes(r.status)) { o.entries += r.n; o.entered += r.amount || 0; }
    if (['refunded', 'refunding'].includes(r.status)) o.refunded += r.amount || 0;
    o.prizes += r.prize || 0;
  }
  for (const f of db.prepare(`SELECT h.amount, m.game, m.wallet FROM house_revenue h JOIN card_matches m ON h.ref = 'cg:' || m.id || ':fee' WHERE h.created_at >= ?`).all(since)) {
    const k = `${f.game}|${f.wallet}`;
    if (out[k]) out[k].fee += f.amount;
  }
  return Object.values(out);
}
