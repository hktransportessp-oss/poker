// backend/finance.js — módulo Financeiro: prêmios de torneio e resumo de valores.
// Prêmio é registrado À PARTE da inscrição e do saldo de fichas, e fica ligado ao torneio e ao vencedor.
// Nesta etapa o pagamento em reais é SIMULADO: marca o prêmio como "pago (simulado)", sem mover dinheiro nenhum.
import crypto from 'node:crypto';
import { db } from './db.js';

export const MAX_PRIZE_CENTS = 100_000_000; // R$ 1.000.000,00
export const PRIZE_STATUS = ['registered', 'paid_simulated', 'cancelled'];

const view = (r) => r && {
  id: r.id, tournamentId: r.tournament_id, tournamentName: r.tournament_name ?? null, userId: r.user_id, username: r.username,
  place: r.place, description: r.description, amountCents: r.amount_cents, status: r.status, createdAt: r.created_at, createdBy: r.created_by,
  paidAt: r.paid_at, paidBy: r.paid_by, payRef: r.pay_ref,
};
const SELECT = 'SELECT p.*, t.name AS tournament_name FROM prizes p JOIN tournaments t ON t.id = p.tournament_id';

export const listPrizes = () => db.prepare(`${SELECT} ORDER BY p.created_at DESC`).all().map(view);
export const getPrize = (id) => view(db.prepare(`${SELECT} WHERE p.id = ?`).get(String(id ?? '')));

/** Registra o prêmio de uma colocação. Só vale para torneio terminado e para quem terminou naquela colocação. */
export function registerPrize({ tournamentId, userId, place, description = '', amountCents }, byName) {
  const t = db.prepare('SELECT id, status FROM tournaments WHERE id = ?').get(String(tournamentId ?? ''));
  if (!t) return { error: 'not_found' };
  if (t.status !== 'finished') return { error: 'tournament_not_finished' };
  const pl = Number(place);
  if (!Number.isSafeInteger(pl) || pl < 1 || pl > 10) return { error: 'invalid_place' };
  const cents = typeof amountCents === 'number' || (typeof amountCents === 'string' && /^\d+$/.test(amountCents.trim())) ? Number(amountCents) : NaN;
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > MAX_PRIZE_CENTS) return { error: 'invalid_prize_amount' };
  const e = db.prepare('SELECT user_id, username, place FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(t.id, String(userId ?? ''));
  if (!e || e.place !== pl) return { error: 'not_the_winner' };
  const id = crypto.randomUUID();
  try {
    db.prepare('INSERT INTO prizes (id, tournament_id, user_id, username, place, description, amount_cents, status, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, t.id, e.user_id, e.username, pl, String(description || '').replace(/\s+/g, ' ').trim().slice(0, 80), cents, 'registered', Date.now(), byName || null);
  } catch (err) {
    if (/UNIQUE/i.test(String(err.message))) return { error: 'prize_exists' };
    throw err;
  }
  return { prize: getPrize(id) };
}

/** Pagamento SIMULADO: troca registered → paid_simulated uma única vez. Nenhum dinheiro é movido. */
export function paySimulated(id, byName) {
  const r = db.prepare("UPDATE prizes SET status = 'paid_simulated', paid_at = ?, paid_by = ?, pay_ref = ? WHERE id = ? AND status = 'registered'")
    .run(Date.now(), byName || null, `sim_pay_${String(id)}`, String(id));
  if (Number(r.changes) !== 1) return getPrize(id) ? { error: 'prize_not_payable' } : { error: 'not_found' };
  return { prize: getPrize(id) };
}

export function cancelPrize(id) {
  const r = db.prepare("UPDATE prizes SET status = 'cancelled' WHERE id = ? AND status = 'registered'").run(String(id));
  if (Number(r.changes) !== 1) return getPrize(id) ? { error: 'prize_not_cancellable' } : { error: 'not_found' };
  return { prize: getPrize(id) };
}

const n = (v) => Number(v) || 0;

/** Resumo para o painel: cobranças de compra (sandbox), inscrições por carteira e prêmios. */
export function summary() {
  const payments = db.prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount_cents),0) AS cents, COALESCE(SUM(chips),0) AS chips FROM payments GROUP BY status").all()
    .map((r) => ({ status: r.status, count: n(r.n), cents: n(r.cents), chips: n(r.chips) }));
  const fees = db.prepare(`SELECT fee_wallet AS wallet, fee_status AS status, COUNT(*) AS n, COALESCE(SUM(fee_amount),0) AS chips
                           FROM tournament_entries WHERE fee_wallet IS NOT NULL GROUP BY fee_wallet, fee_status`).all()
    .map((r) => ({ wallet: r.wallet, status: r.status, count: n(r.n), chips: n(r.chips) }));
  const prizes = db.prepare('SELECT status, COUNT(*) AS n, COALESCE(SUM(amount_cents),0) AS cents FROM prizes GROUP BY status').all()
    .map((r) => ({ status: r.status, count: n(r.n), cents: n(r.cents) }));
  const tournaments = db.prepare(`SELECT t.id, t.name, t.status, t.entry_wallet AS wallet, t.entry_fee AS fee,
      COALESCE(SUM(CASE WHEN e.fee_status = 'charged' THEN e.fee_amount ELSE 0 END),0) AS collected,
      COALESCE(SUM(CASE WHEN e.fee_status IN ('refunding','refunded') THEN e.fee_amount ELSE 0 END),0) AS refunded
      FROM tournaments t LEFT JOIN tournament_entries e ON e.tournament_id = t.id
      WHERE t.entry_wallet != 'free' GROUP BY t.id ORDER BY t.start_at DESC LIMIT 50`).all()
    .map((r) => ({ id: r.id, name: r.name, status: r.status, wallet: r.wallet, fee: r.fee, collected: n(r.collected), refunded: n(r.refunded) }));
  return { payments, fees, prizes, tournaments, simulated: true };
}
