// backend/house.js — receita da casa: taxa das mesas (rake), taxa sobre inscrições de torneio e prêmios automáticos.
//
// Mesa: no fim de cada mão com taxa, grava a receita (ref única por mão) e quem pagou; na mesa de fichas compradas,
// cria no mesmo passo a operação do livro-razão `tables:<mesa>:pool → house:rake`.
// Torneio: quando termina, das inscrições cobradas a casa fica com house_pct (padrão 10%) e o resto vira o prêmio,
// dividido pela tabela de premiação abaixo e pago sozinho (treino: saldo do jogo; compradas: livro-razão).
// Tudo é idempotente: referência única por mão / por torneio / por premiado, e troca de estado guardada no SQLite.
import { db } from './db.js';
import * as wallet from './wallet.js';
import * as purchased from './purchased/purchasedWallet.js';

const now = () => Date.now();
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sem transação */ } throw e; }
}
const isPerson = (id) => typeof id === 'string' && !id.startsWith('bot-');

// ---------------------------------------------------------------- mesas

/** Taxa padrão de uma mesa conforme a carteira: compradas 10% com teto de 3 big blinds; treino sem taxa. */
export function defaultRake(walletKind) {
  return walletKind === 'purchased' ? { percent: 10, capBB: 3 } : { percent: 0, capBB: 3 };
}

/** Grava a taxa de uma mão. Chamar no fim da mão (antes de guardar as pilhas). Seguro de repetir. */
export function recordHandRake({ lobbyId, lobbyName = '', walletKind, handId, amount, by = [] }) {
  amount = Math.floor(Number(amount) || 0);
  if (amount <= 0 || !handId || !lobbyId) return null;
  const ref = `rake:${lobbyId}:${handId}`;
  const kind = walletKind === 'purchased' ? 'purchased' : 'training';
  let op = null;
  tx(() => {
    const r = db.prepare(`INSERT OR IGNORE INTO house_revenue (ref, kind, wallet, amount, lobby_id, lobby_name, hand_id, status, created_at)
                          VALUES (?, 'rake', ?, ?, ?, ?, ?, 'recorded', ?)`).run(ref, kind, amount, lobbyId, lobbyName, handId, now());
    if (Number(r.changes) !== 1) return;
    const ins = db.prepare('INSERT OR IGNORE INTO rake_paid (revenue_ref, user_id, wallet, amount, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const b of by) if (isPerson(b.id) && b.amount > 0) ins.run(ref, b.id, kind, Math.floor(b.amount), now());
    if (kind === 'purchased') op = purchased.collectRakeTx({ lobbyId, handId, amount });
  });
  if (op) purchased.sendLater(op);
  return ref;
}

// ---------------------------------------------------------------- torneios

/**
 * Tabela de premiação (% do prêmio por colocação) conforme o número de inscritos pagantes.
 * Soma sempre 100. Arredondamentos ficam com o 1º lugar.
 */
export function payoutShares(entrants) {
  const n = Math.floor(Number(entrants) || 0);
  if (n <= 0) return [];
  if (n <= 3) return [100];
  if (n <= 6) return [65, 35];
  if (n <= 12) return [50, 30, 20];
  if (n <= 20) return [40, 25, 15, 12, 8];
  if (n <= 40) return [35, 22, 14, 10, 8, 6, 5];
  return [30, 20, 13, 10, 8, 6, 5, 4, 4];
}

/** Valores do prêmio e da taxa para uma arrecadação (mostrado ao jogador antes e depois do torneio). */
export function prizeBreakdown(totalEntries, entrants, housePct = 10) {
  const pot = Math.max(0, Math.floor(Number(totalEntries) || 0));
  const pct = Math.min(50, Math.max(0, Number(housePct) || 0));
  const fee = Math.floor((pot * pct) / 100);
  const pool = pot - fee;
  const shares = payoutShares(entrants);
  const amounts = shares.map((s) => Math.floor((pool * s) / 100));
  if (amounts.length) amounts[0] += pool - amounts.reduce((a, b) => a + b, 0);
  return { pot, fee, pool, housePct: pct, places: amounts.map((amount, i) => ({ place: i + 1, share: shares.at(i), amount })) };
}

/**
 * Liquida um torneio terminado: taxa da casa + prêmios. Uma única vez (prize_status none → settled na mesma transação).
 * Torneio gratuito ou sem inscrição cobrada: só marca como liquidado.
 */
export function settleTournament(tournamentId) {
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(String(tournamentId ?? ''));
  if (!t || t.status !== 'finished' || t.prize_status !== 'none') return { skipped: true };
  const entries = db.prepare("SELECT * FROM tournament_entries WHERE tournament_id = ? AND fee_status = 'charged'").all(t.id);
  const walletKind = t.entry_wallet;
  const pot = entries.reduce((s, e) => s + (e.fee_amount || 0), 0);
  const ops = [];
  let result;
  try { result = tx(() => {
    const mark = db.prepare("UPDATE tournaments SET prize_status = 'settled', prize_pool = ?, house_fee = ? WHERE id = ? AND prize_status = 'none'");
    if (walletKind === 'free' || pot <= 0) { mark.run(0, 0, t.id); return { settled: true, pot: 0 }; }
    const b = prizeBreakdown(pot, entries.length, t.house_pct);
    if (Number(mark.run(b.pool, b.fee, t.id).changes) !== 1) return { skipped: true };
    // premiados pela colocação gravada; colocação sem dono (não deveria acontecer) devolve o valor ao 1º lugar
    const byPlace = new Map(entries.filter((e) => e.place).map((e) => [e.place, e]));
    let orphan = 0;
    const paid = [];
    for (const p of b.places) { const e = byPlace.get(p.place); if (e) paid.push({ e, amount: p.amount, place: p.place }); else orphan += p.amount; }
    if (orphan && paid.length) paid[0].amount += orphan;
    else if (orphan) throw new Error('no_winner'); // ninguém com colocação: desfaz tudo (rollback) e tenta de novo depois
    for (const { e, amount, place } of paid) {
      if (amount <= 0) continue;
      db.prepare('UPDATE tournament_entries SET prize_amount = ? WHERE tournament_id = ? AND user_id = ?').run(amount, t.id, e.user_id);
      if (walletKind === 'purchased') ops.push(purchased.prizeTx({ tournamentId: t.id, tournamentName: t.name, userId: e.user_id, place, amount }));
      else wallet.creditInTx(e.user_id, amount, 'tournament_prize', t.id);
    }
    if (b.fee > 0) {
      const ref = `thouse:${t.id}`;
      db.prepare(`INSERT OR IGNORE INTO house_revenue (ref, kind, wallet, amount, tournament_id, lobby_name, status, created_at)
                  VALUES (?, 'tournament_fee', ?, ?, ?, ?, 'recorded', ?)`).run(ref, walletKind, b.fee, t.id, t.name, now());
      // quem pagou: a parte de cada inscrição (o arredondamento fica com a primeira)
      const shares = entries.map((e) => ({ id: e.user_id, amount: Math.floor(((e.fee_amount || 0) * b.fee) / pot) }));
      if (shares.length) shares[0].amount += b.fee - shares.reduce((s, x) => s + x.amount, 0);
      const ins = db.prepare('INSERT OR IGNORE INTO rake_paid (revenue_ref, user_id, wallet, amount, created_at) VALUES (?, ?, ?, ?, ?)');
      for (const s of shares) if (s.amount > 0) ins.run(ref, s.id, walletKind, s.amount, now());
      if (walletKind === 'purchased') ops.push(purchased.tournamentHouseTx({ tournamentId: t.id, amount: b.fee }));
    }
    return { settled: true, ...b };
  }); } catch (e) {
    if (e.message === 'no_winner') return { error: 'no_winner' };
    throw e;
  }
  purchased.sendLater(ops.filter(Boolean));
  return result;
}

/** Torneios terminados e ainda não liquidados (rede de segurança chamada pelo relógio dos torneios). */
export function settlePending() {
  for (const r of db.prepare("SELECT id FROM tournaments WHERE status = 'finished' AND prize_status = 'none'").all()) {
    try { settleTournament(r.id); } catch (e) { console.error('[casa] falha ao liquidar torneio', r.id, e.message); }
  }
}

// ---------------------------------------------------------------- relatórios

const DAY = 86_400_000;
const dayKey = (ts) => new Date(ts - 3 * 3600_000).toISOString().slice(0, 10); // dia no horário de Brasília

/** Relatório do painel: totais por tipo e carteira, por dia e por mesa, nos últimos `days` dias. */
export async function report({ days = 30 } = {}) {
  const d = Math.min(366, Math.max(1, Math.floor(Number(days) || 30)));
  const since = now() - d * DAY;
  const rows = db.prepare('SELECT * FROM house_revenue WHERE created_at >= ? ORDER BY created_at').all(since);
  const totals = { purchased: { rake: 0, tournament_fee: 0, cardgame_fee: 0 }, training: { rake: 0, tournament_fee: 0, cardgame_fee: 0 } };
  const byDay = new Map();
  const byTable = new Map();
  let failed = 0; let pending = 0;
  for (const r of rows) {
    const w = r.wallet === 'purchased' ? 'purchased' : 'training';
    totals[w][r.kind] = (totals[w][r.kind] || 0) + r.amount;
    if (w === 'purchased' && r.status === 'failed') failed++;
    if (w === 'purchased' && r.status === 'recorded') pending++;
    const k = dayKey(r.created_at);
    const day = byDay.get(k) || { day: k, purchased: 0, training: 0 };
    day[w] += r.amount; byDay.set(k, day);
    const name = r.lobby_name || r.tournament_id || r.lobby_id || '?';
    const tk = `${w}|${r.kind}|${name}`;
    const tb = byTable.get(tk) || { name, wallet: w, kind: r.kind, amount: 0, count: 0 };
    tb.amount += r.amount; tb.count += 1; byTable.set(tk, tb);
  }
  return {
    days: d, totals, pendingLedger: pending, failedLedger: failed,
    byDay: [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1)),
    byTable: [...byTable.values()].sort((a, b) => b.amount - a.amount).slice(0, 20),
    ledger: await purchased.houseBalances().catch(() => null),
  };
}

/** Extrato do jogador: quanto pagou de taxa (mesas e torneios) por dia e carteira. */
export function playerRake(userId, { days = 30 } = {}) {
  const d = Math.min(366, Math.max(1, Math.floor(Number(days) || 30)));
  const rows = db.prepare(`SELECT p.wallet, p.amount, p.created_at, r.kind, r.lobby_name FROM rake_paid p JOIN house_revenue r ON r.ref = p.revenue_ref
                           WHERE p.user_id = ? AND p.created_at >= ? ORDER BY p.created_at DESC`).all(String(userId), now() - d * DAY);
  const totals = { purchased: 0, training: 0 };
  const byDay = new Map();
  for (const r of rows) {
    const w = r.wallet === 'purchased' ? 'purchased' : 'training';
    totals[w] += r.amount;
    const k = `${dayKey(r.created_at)}|${w}`;
    const day = byDay.get(k) || { day: dayKey(r.created_at), wallet: w, tables: 0, tournaments: 0, hands: 0 };
    if (r.kind === 'rake') { day.tables += r.amount; day.hands += 1; } else day.tournaments += r.amount;
    byDay.set(k, day);
  }
  return { days: d, totals, byDay: [...byDay.values()] };
}
