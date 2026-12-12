// Asaas falso para testes locais (mesmas rotas e formatos usados pelo Submundo). Uso: node e2e/fake_asaas.mjs <porta>
// POST /_pay/<id> marca a cobrança como paga e envia o webhook para WEBHOOK_URL com o token WEBHOOK_TOKEN.
import http from 'node:http';
const PORT = Number(process.argv[2] || 3999);
const payments = new Map(); let seq = 0;
const send = (res, code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', async () => {
    const url = req.url.replace(/^\/v3/, '');
    if (req.url.startsWith('/v3') && req.headers.access_token !== process.env.ASAAS_API_KEY) return send(res, 401, { errors: [{ code: 'invalid_access_token' }] });
    if (url === '/customers' && req.method === 'POST') return send(res, 200, { id: `cus_${++seq}`, ...JSON.parse(body) });
    if (url === '/payments' && req.method === 'POST') { const b = JSON.parse(body); const id = `pay_${++seq}`; payments.set(id, { id, status: 'PENDING', ...b }); return send(res, 200, payments.get(id)); }
    let m = url.match(/^\/payments\/([^/]+)\/pixQrCode$/);
    if (m) return send(res, 200, { encodedImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', payload: `00020126580014BR.GOV.BCB.PIX0136${m[1]}5204000053039865802BR6304ABCD`, expirationDate: '2026-12-13 23:59:59' });
    m = url.match(/^\/payments\/([^/]+)$/);
    if (m && req.method === 'GET') return payments.has(m[1]) ? send(res, 200, payments.get(m[1])) : send(res, 404, {});
    m = req.url.match(/^\/_pay\/([^/]+)$/);
    if (m) {
      const p = payments.get(m[1]); if (!p) return send(res, 404, {});
      p.status = 'RECEIVED';
      const r = await fetch(process.env.WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'asaas-access-token': process.env.WEBHOOK_TOKEN }, body: JSON.stringify({ id: `evt_${++seq}`, event: 'PAYMENT_RECEIVED', payment: p }) });
      return send(res, 200, { webhook: r.status });
    }
    if (req.url === '/_last') return send(res, 200, [...payments.values()].at(-1) || null);
    send(res, 404, {});
  });
}).listen(PORT, () => console.log('fake asaas on', PORT));
