// backend/purchased/ledgerDriver.js — contrato comum dos livros-razão e os dois drivers: Formance (HTTP) e local (SQLite).
import crypto from 'node:crypto';

/**
 * Erros dos drivers. `kind`:
 *  - insufficient: o Formance recusou porque a conta de origem não tem saldo (saldo nunca fica negativo)
 *  - unavailable: rede, tempo esgotado, 5xx ou 429. O resultado é DESCONHECIDO: repetir com a mesma referência é seguro
 *  - rejected: pedido inválido ou não autorizado. Repetir não adianta
 */
export class LedgerError extends Error {
  constructor(kind, message) { super(message); this.name = 'LedgerError'; this.kind = kind; }
}

/** Endereços de conta. Só letras, dígitos, ':', '_' e '-' (regra do Formance). */
export const acct = {
  world: 'world',
  available: (userId) => `users:${userId}:available`,
  pool: (lobbyId) => `tables:${lobbyId}:pool`,
  tournamentEntries: (tournamentId) => `tournaments:${tournamentId}:entries`,
  cardPot: (matchId) => `cardgames:${matchId}:pot`, // entradas de uma partida de Truco ou Pife até a liquidação
  cashReceived: 'treasury:brl:received',
  houseRake: 'house:rake',   // taxa das mesas
  houseFees: 'house:fees',   // taxa sobre inscrições de torneio
  withdrawHold: (id) => `withdrawals:${id}:hold`, // fichas separadas para um saque até o Pix ser pago (ou voltarem)
};
export const ADDRESS_RE = /^[A-Za-z0-9_-]+(:[A-Za-z0-9_-]+)*$/;

export const bodyHash = (postings) => crypto.createHash('sha256').update(JSON.stringify(postings)).digest('hex');

/** Valida um pedido de transação antes de enviar a qualquer driver. */
export function checkTransaction({ reference, postings, metadata }) {
  if (!reference || typeof reference !== 'string' || reference.length > 200) throw new LedgerError('rejected', 'invalid_reference');
  if (!Array.isArray(postings) || postings.length === 0) throw new LedgerError('rejected', 'no_postings');
  for (const p of postings) {
    if (!ADDRESS_RE.test(p.source) || !ADDRESS_RE.test(p.destination)) throw new LedgerError('rejected', 'invalid_address');
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw new LedgerError('rejected', 'invalid_amount');
    if (!/^[A-Z][A-Z0-9]{0,16}(\/\d{1,6})?$/.test(p.asset)) throw new LedgerError('rejected', 'invalid_asset');
  }
  for (const [k, v] of Object.entries(metadata || {})) {
    if (typeof v !== 'string') throw new LedgerError('rejected', `metadata_${k}_must_be_string`);
  }
}
