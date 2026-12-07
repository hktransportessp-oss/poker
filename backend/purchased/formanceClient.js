// backend/purchased/formanceClient.js — cliente HTTP do Formance Ledger (API REST /v3, serviço separado).
// Contrato usado: openapi.yml do repositório formancehq/ledger (v3):
//   POST /v3/{ledger}                       cria o ledger (201; 409 se já existe)
//   POST /v3/{ledger}/transactions          cria a transação (201; 400 INSUFFICIENT_FUNDS; 409 TRANSACTION_REFERENCE_CONFLICT)
//   GET  /v3/{ledger}/transactions?filter=  busca por referência ({"$match":{"reference":"..."}})
//   GET  /v3/{ledger}/accounts/{address}    saldo por ativo (data.volumes[].volumes.balance)
//   GET  /readyz                            saúde do serviço
// Toda escrita leva `reference` e `Idempotency-Key` iguais: repetir o mesmo pedido nunca duplica a movimentação.
import { LedgerError, checkTransaction } from './ledgerDriver.js';

const norm = (ps) => (ps || []).map((p) => `${p.source}>${p.destination}:${p.asset}:${String(p.amount)}`).join('|');
const samePostings = (a, b) => norm(a) === norm(b);

export class FormanceDriver {
  constructor({ url, ledger, token = '', timeoutMs = 8000, fetchImpl = globalThis.fetch }) {
    this.name = 'formance';
    this.url = url.replace(/\/+$/, '');
    this.ledger = ledger;
    this.token = token;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this.ready = false;
  }

  async #call(method, path, { body, headers = {} } = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      const res = await this.fetch(this.url + path, {
        method,
        signal: ctl.signal,
        headers: {
          Accept: 'application/json',
          'Formance-Bigint-As-String': 'true',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* corpo que não é JSON */ }
      return { status: res.status, json, text };
    } catch (e) {
      // Rede, DNS, conexão recusada ou tempo esgotado: o servidor pode ou não ter aplicado o pedido.
      throw new LedgerError('unavailable', `formance_unreachable: ${e.name === 'AbortError' ? 'timeout' : (e.cause?.code || e.message)}`);
    } finally { clearTimeout(timer); }
  }

  #ledgerPath(rest = '') { return `/v3/${encodeURIComponent(this.ledger)}${rest}`; }

  /** Cria o ledger se ainda não existir (idempotente). */
  async ensureLedger() {
    if (this.ready) return;
    const r = await this.#call('POST', this.#ledgerPath(), { body: {} });
    if (r.status === 201 || r.status === 204 || r.status === 200 || r.status === 409) { this.ready = true; return; }
    this.#fail(r, 'ensure_ledger');
  }

  #fail(r, what) {
    const code = String(r.json?.errorCode || '');
    if (r.status === 429 || r.status >= 500) throw new LedgerError('unavailable', `${what}: http_${r.status} ${code}`);
    // 401/403: credencial errada; 404 sem ledger: ainda não criado. Nada disso se resolve repetindo igual, mas é
    // problema de configuração e não do jogador: tratamos como indisponível para nunca perder a operação.
    if (r.status === 401 || r.status === 403) throw new LedgerError('unavailable', `${what}: formance_auth_${r.status}`);
    throw new LedgerError('rejected', `${what}: http_${r.status} ${code} ${r.json?.errorMessage || ''}`.trim());
  }

  /**
   * Cria a transação. Devolve { id, duplicate }. `duplicate` = a referência já existia (a operação já tinha sido aplicada).
   */
  async post(tx) {
    checkTransaction(tx);
    const body = {
      reference: tx.reference,
      postings: tx.postings.map((p) => ({ source: p.source, destination: p.destination, asset: p.asset, amount: p.amount })),
      metadata: tx.metadata || {},
    };
    const send = () => this.#call('POST', this.#ledgerPath('/transactions'), { body, headers: { 'Idempotency-Key': tx.reference } });
    let r = await send();
    if (r.status === 404 && /LEDGER_NOT_FOUND|ledger/i.test(`${r.json?.errorCode} ${r.json?.errorMessage}`)) {
      this.ready = false;
      await this.ensureLedger();
      r = await send();
    }
    if (r.status === 201 || r.status === 200) return { id: String(r.json?.data?.transaction?.id ?? r.json?.data?.sequence ?? ''), duplicate: false };
    const code = String(r.json?.errorCode || '');
    if (r.status === 400 && /INSUFFICIENT_FUND/i.test(code + (r.json?.errorMessage || ''))) {
      throw new LedgerError('insufficient', 'insufficient_funds');
    }
    if (r.status === 409) {
      if (/TRANSACTION_REFERENCE_CONFLICT/.test(code)) {
        // A referência já existe: só vale como "já aplicada" se for a MESMA operação (mesmos lançamentos).
        const found = await this.findByReference(tx.reference);
        if (found && !samePostings(found.postings, tx.postings)) throw new LedgerError('rejected', 'reference_reused_with_different_content');
        return { id: String(found?.id ?? ''), duplicate: true };
      }
      if (/IDEMPOTENCY_KEY_CONFLICT/.test(code)) throw new LedgerError('rejected', 'idempotency_key_conflict');
      // 409 genérico (ex.: modificação concorrente). Confere se a referência já está gravada antes de repetir.
      const found = await this.findByReference(tx.reference);
      if (found) return { id: String(found.id ?? ''), duplicate: true };
      throw new LedgerError('unavailable', `conflict_retry: ${code}`);
    }
    this.#fail(r, 'create_transaction');
  }

  /** Acha uma transação pela referência (ou null). */
  async findByReference(reference) {
    const q = encodeURIComponent(JSON.stringify({ $match: { reference } }));
    const r = await this.#call('GET', this.#ledgerPath(`/transactions?pageSize=1&filter=${q}`));
    if (r.status !== 200) this.#fail(r, 'find_by_reference');
    return Array.isArray(r.json?.data) && r.json.data.length ? r.json.data[0] : null;
  }

  /** Saldo (inteiro) de uma conta num ativo. Conta que nunca recebeu nada tem saldo 0. */
  async balance(address, asset) {
    const r = await this.#call('GET', this.#ledgerPath(`/accounts/${encodeURIComponent(address)}`));
    if (r.status === 404) return 0;
    if (r.status !== 200) this.#fail(r, 'get_account');
    const vols = r.json?.data?.volumes;
    const entries = Array.isArray(vols) ? vols.filter((v) => v.asset === asset && !v.color) : [];
    let total = 0n;
    for (const v of entries) total += BigInt(String(v.volumes?.balance ?? '0'));
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new LedgerError('rejected', 'balance_out_of_range');
    return Number(total);
  }

  async ping() {
    const r = await this.#call('GET', '/readyz');
    return r.status === 200;
  }
}
