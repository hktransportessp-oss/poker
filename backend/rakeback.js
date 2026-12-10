// backend/rakeback.js — devolução de parte da taxa paga (rakeback).
//
// O dono define o percentual (0 = desligado). O jogador resgata quando quiser: soma a taxa paga desde o último resgate
// naquela carteira, aplica o percentual e credita na mesma carteira. Fichas compradas saem da conta house:rake no livro-razão.
import crypto from 'node:crypto';
import { db } from './db.js';
import * as wallet from './wallet.js';
import * as pw from './purchased/purchasedWallet.js';
import { acct } from './purchased/ledgerDriver.js';
import { CHIP_ASSET } from './purchased/config.js';
import { getSetting, setSetting } from './settings.js';

export const MIN_CLAIM = 10;
export const percent = () => Math.min(50, Math.max(0, Math.floor(Number(getSetting('rakeback_percent', '0')) || 0)));
export function setPercent(value, byName) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0 || n > 50) return { error: 'invalid_percent' };
  setSetting('rakeback_percent', String(n), byName);
  return { ok: true, percent: n };
}

const lastUntil = (userId, w) => Number(db.prepare('SELECT MAX(until) AS u FROM rakeback_claims WHERE user_id = ? AND wallet = ?').get(userId, w)?.u) || 0;
const rakeSince = (userId, w, since, until) => Number(db.prepare(
  'SELECT COALESCE(SUM(amount), 0) AS s FROM rake_paid WHERE user_id = ? AND wallet = ? AND created_at > ? AND created_at <= ?').get(userId, w, since, until).s) || 0;

export function status(userId) {
  const pct = percent();
  const now = Date.now();
  const out = { percent: pct, min: MIN_CLAIM, wallets: {} };
  for (const w of ['training', 'purchased']) {
    const since = lastUntil(userId, w);
    const rake = rakeSince(userId, w, since, now);
    out.wallets[w] = { rake, available: Math.floor((rake * pct) / 100), since: since || null };
  }
  out.history = db.prepare('SELECT wallet, rake, percent, amount, created_at AS at FROM rakeback_claims WHERE user_id = ? ORDER BY created_at DESC LIMIT 10').all(userId);
  return out;
}

export async function claim(userId, w) {
  if (!['training', 'purchased'].includes(w)) return { error: 'invalid_wallet' };
  const pct = percent();
  if (!pct) return { error: 'rakeback_off' };
  if (w === 'purchased' && !pw.enabled()) return { error: 'wallet_off' };
  const id = crypto.randomUUID();
  const until = Date.now();
  let op = null;
  const r = pw.inTx(() => {
    const since = lastUntil(userId, w);
    const rake = rakeSince(userId, w, since, until);
    const amount = Math.floor((rake * pct) / 100);
    if (amount < MIN_CLAIM) return { error: 'below_minimum', amount };
    db.prepare('INSERT INTO rakeback_claims (id, user_id, wallet, rake, percent, amount, since, until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, userId, w, rake, pct, amount, since, until, until);
    if (w === 'training') {
      wallet.creditInTx(userId, amount, 'rakeback', `rb:${id}`);
    } else {
      pw.addStatement(userId, { kind: 'rakeback', chips: amount, status: 'processing', ref: `rb:${id}`, detail: { rake, percent: pct } });
      op = pw.createOp('rakeback', userId, `rb:${id}`, {
        reference: `rb:${id}`,
        postings: [{ source: acct.houseRake, destination: acct.available(userId), asset: CHIP_ASSET, amount }],
        metadata: { type: 'rakeback', userId, claimId: id, rake: String(rake), percent: String(pct) },
      });
    }
    return { ok: true, amount, rake };
  });
  if (op) await pw.postNow(op);
  return r;
}

pw.registerOpHandler('rakeback', {
  posted(op) { pw.updateStatement(op.ref, 'completed'); },
  rejected(op, reason) {
    // a casa não tinha taxa suficiente no livro-razão: o resgate é desfeito e pode ser pedido de novo
    pw.updateStatement(op.ref, 'failed', { reason });
    db.prepare('DELETE FROM rakeback_claims WHERE id = ?').run(op.ref.slice(3));
  },
});
