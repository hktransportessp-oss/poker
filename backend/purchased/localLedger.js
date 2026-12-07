// backend/purchased/localLedger.js — livro-razão SIMULADO no SQLite, com as mesmas regras do Formance que o jogo usa:
// a conta `world` pode ficar negativa; qualquer outra nunca; referência única; transação atômica.
// Serve para desenvolvimento, testes e sandbox sem subir o Formance. Não é o livro oficial das fichas compradas.
import { db } from '../db.js';
import { LedgerError, bodyHash, checkTransaction } from './ledgerDriver.js';

export class LocalLedgerDriver {
  constructor() { this.name = 'local'; }
  async ensureLedger() { /* nada a criar */ }
  async ping() { return true; }

  async balance(address, asset) {
    const row = db.prepare('SELECT balance FROM local_ledger_balances WHERE address = ? AND asset = ?').get(address, asset);
    return row ? Number(row.balance) : 0;
  }

  async post(tx) {
    checkTransaction(tx);
    const hash = bodyHash(tx.postings);
    db.exec('BEGIN IMMEDIATE');
    try {
      const dup = db.prepare('SELECT id, body_hash FROM local_ledger_txs WHERE reference = ?').get(tx.reference);
      if (dup) {
        db.exec('COMMIT');
        if (dup.body_hash !== hash) throw new LedgerError('rejected', 'idempotency_key_conflict');
        return { id: String(dup.id), duplicate: true };
      }
      // variação líquida por (conta, ativo)
      const delta = new Map();
      for (const p of tx.postings) {
        const out = `${p.source}\u0000${p.asset}`; const inn = `${p.destination}\u0000${p.asset}`;
        delta.set(out, (delta.get(out) || 0) - p.amount);
        delta.set(inn, (delta.get(inn) || 0) + p.amount);
      }
      const cur = db.prepare('SELECT balance FROM local_ledger_balances WHERE address = ? AND asset = ?');
      for (const [k, d] of delta) {
        const [address, asset] = k.split('\u0000');
        if (address === 'world') continue;
        const bal = Number(cur.get(address, asset)?.balance ?? 0);
        if (bal + d < 0) { db.exec('ROLLBACK'); throw new LedgerError('insufficient', 'insufficient_funds'); }
      }
      const up = db.prepare(`INSERT INTO local_ledger_balances (address, asset, balance) VALUES (?, ?, ?)
                             ON CONFLICT(address, asset) DO UPDATE SET balance = balance + excluded.balance`);
      for (const [k, d] of delta) { const [address, asset] = k.split('\u0000'); up.run(address, asset, d); }
      const r = db.prepare('INSERT INTO local_ledger_txs (reference, body_hash, postings, metadata, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(tx.reference, hash, JSON.stringify(tx.postings), JSON.stringify(tx.metadata || {}), Date.now());
      db.exec('COMMIT');
      return { id: String(r.lastInsertRowid), duplicate: false };
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* já encerrada */ }
      throw e;
    }
  }
}
