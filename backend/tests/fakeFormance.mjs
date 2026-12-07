// Servidor de teste que imita o subconjunto da API REST /v3 do Formance Ledger usado pelo jogo
// (contrato: openapi.yml do repositório formancehq/ledger). NÃO é o Formance: serve para provar que o cliente HTTP
// envia o que o contrato pede e entende as respostas e os erros, sem subir o serviço de verdade.
import http from 'node:http';

export async function startFakeFormance({ token = '' } = {}) {
  const ledgers = new Map(); // nome -> { accounts, txs, byRef, byKey }
  const requests = [];       // tudo o que chegou (para conferir cabeçalhos e corpos)
  const faults = [];         // fila de falhas: 'http503' | 'dropAfterApply' | 'dropBeforeApply' | 'conflict409'
  const get = (name) => { if (!ledgers.has(name)) return null; return ledgers.get(name); };
  const bal = (L, addr, asset) => L.accounts.get(addr)?.get(asset) ?? 0;
  const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };

  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x');
    const entry = { method: req.method, path: url.pathname, search: url.search, headers: req.headers, body: raw ? JSON.parse(raw) : null };
    requests.push(entry);
    if (token && req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { errorCode: 'UNAUTHENTICATED', errorMessage: 'missing token' });
    if (url.pathname === '/readyz') return send(res, 200, { status: 'ok' });
    const m = url.pathname.match(/^\/v3\/([^/]+)(\/.*)?$/);
    if (!m) return send(res, 404, { errorCode: 'NOT_FOUND', errorMessage: 'not found' });
    const name = decodeURIComponent(m[1]); const rest = m[2] || '';

    if (rest === '' && req.method === 'POST') {
      if (ledgers.has(name)) return send(res, 409, { errorCode: 'CONFLICT', errorMessage: 'ledger exists' });
      ledgers.set(name, { accounts: new Map(), txs: [], byRef: new Map(), byKey: new Map() });
      return send(res, 201, { data: {} });
    }
    const L = get(name);
    if (!L) return send(res, 404, { errorCode: 'LEDGER_NOT_FOUND', errorMessage: 'ledger not found' });

    if (rest === '/transactions' && req.method === 'POST') {
      const key = req.headers['idempotency-key'];
      const b = entry.body;
      const fault = faults.shift();
      if (fault === 'http503') return send(res, 503, { errorCode: 'UNAVAILABLE', errorMessage: 'try later' });
      if (fault === 'dropBeforeApply') return req.socket.destroy();
      if (fault === 'conflict409') return send(res, 409, { errorCode: 'CONFLICT', errorMessage: 'concurrent modification' });
      if (key && L.byKey.has(key)) {
        const k = L.byKey.get(key);
        if (k.body !== JSON.stringify(b)) return send(res, 409, { errorCode: 'IDEMPOTENCY_KEY_CONFLICT', errorMessage: 'different content' });
        return send(res, 201, k.response); // repetição: devolve o resultado original
      }
      if (b.reference && L.byRef.has(b.reference)) return send(res, 409, { errorCode: 'TRANSACTION_REFERENCE_CONFLICT', errorMessage: 'reference already used' });
      // saldo: só `world` pode ficar negativa
      const delta = new Map();
      for (const p of b.postings) {
        const o = `${p.source}|${p.asset}`; const i = `${p.destination}|${p.asset}`;
        delta.set(o, (delta.get(o) || 0) - Number(p.amount)); delta.set(i, (delta.get(i) || 0) + Number(p.amount));
      }
      for (const [k, d] of delta) {
        const [addr, asset] = k.split('|');
        if (addr !== 'world' && bal(L, addr, asset) + d < 0) return send(res, 400, { errorCode: 'INSUFFICIENT_FUNDS', errorMessage: `[INSUFFICIENT_FUNDS] account ${addr} had insufficient funds` });
      }
      for (const [k, d] of delta) {
        const [addr, asset] = k.split('|');
        if (!L.accounts.has(addr)) L.accounts.set(addr, new Map());
        L.accounts.get(addr).set(asset, bal(L, addr, asset) + d);
      }
      const tx = { id: L.txs.length + 1, reference: b.reference, postings: b.postings, metadata: b.metadata || {} };
      L.txs.push(tx); if (b.reference) L.byRef.set(b.reference, tx);
      const response = { data: { transaction: tx } };
      if (key) L.byKey.set(key, { body: JSON.stringify(b), response });
      if (fault === 'dropAfterApply') return req.socket.destroy(); // aplicou, mas o cliente não recebe a resposta
      return send(res, 201, response);
    }
    if (rest === '/transactions' && req.method === 'GET') {
      const f = url.searchParams.get('filter'); const ref = f ? JSON.parse(f)?.$match?.reference : null;
      const list = ref ? L.txs.filter((t) => t.reference === ref) : L.txs;
      return send(res, 200, { data: list.slice(0, Number(url.searchParams.get('pageSize') || 15)), hasMore: false });
    }
    const a = rest.match(/^\/accounts\/(.+)$/);
    if (a && req.method === 'GET') {
      const addr = decodeURIComponent(a[1]);
      if (!L.accounts.has(addr)) return send(res, 404, { errorCode: 'NOT_FOUND', errorMessage: 'account not found' });
      const volumes = [...L.accounts.get(addr)].map(([asset, balance]) => ({ asset, color: '', volumes: { input: String(Math.max(balance, 0)), output: '0', balance: String(balance) } }));
      return send(res, 200, { data: { address: addr, volumes } });
    }
    return send(res, 404, { errorCode: 'NOT_FOUND', errorMessage: 'not found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    url: `http://127.0.0.1:${port}`, requests, faults, ledgers,
    balance: (name, addr, asset) => { const L = ledgers.get(name); return L ? bal(L, addr, asset) : 0; },
    txCount: (name) => ledgers.get(name)?.txs.length ?? 0,
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
  };
}
