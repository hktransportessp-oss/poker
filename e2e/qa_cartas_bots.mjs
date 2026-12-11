// Jogadores automáticos para o teste visual: cria N contas, entra na mesa e joga devagar.
// Uso: node e2e/qa_cartas_bots.mjs <porta> <mesa> <N> <prefixo> [compra=1]
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const WebSocket = createRequire(import.meta.url)('../backend/node_modules/ws');
const [PORT, TABLE, N, PREFIX, BUY] = [process.argv[2], process.argv[3], +process.argv[4], process.argv[5], process.argv[6] === '1'];
const SECRET = process.env.PAYMENTS_WEBHOOK_SECRET || 'segredo-qa';
const API = `http://localhost:${PORT}/api`; const H = { 'content-type': 'application/json' };
const post = (p, b) => fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(b) }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adm = (await post('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
for (let i = 1; i <= N; i++) {
  const name = `${PREFIX}${i}`;
  await post('/register', { username: name, password: 'senha12345' });
  const u = (await post('/admin/users', { token: adm })).users.find((x) => x.username === name);
  await post('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
  const token = (await post('/login', { username: name, password: 'senha12345' })).token;
  if (BUY) {
    const r = await post('/purchases/create', { token, packageId: 'pkg-exemplo' });
    const raw = JSON.stringify({ type: 'payment.paid', eventId: `evt_${name}`, providerRef: r.payment.providerRef, amountCents: r.payment.amountCents });
    await fetch(`${API}/payments/webhook/simulated`, { method: 'POST', headers: { ...H, 'x-signature': crypto.createHmac('sha256', SECRET).update(raw).digest('hex') }, body: raw });
  }
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  let last = null;
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.type === 'joined') send({ type: 'cg:join', tableId: TABLE });
    if (m.type !== 'cg:state') return;
    last = m.state;
    const st = m.state; const t = st.table;
    if (!t || st.status !== 'running') return;
    setTimeout(() => {
      if (st !== last) return;
      if (st.game === 'pife') {
        if (t.turn !== st.mySeat) return;
        if (t.phase === 'draw') send({ type: 'cg:draw', from: 'stock' });
        else if (t.phase === 'discard') send({ type: 'cg:discard', cardId: t.myHand.find((c) => c.id !== t.takenFromDiscard).id });
        return;
      }
      const myTeam = st.mySeat % 2;
      if (t.phase === 'decide' && t.specialTeam === myTeam && !t.myVote) send({ type: 'cg:decide', choice: 'play' });
      else if (t.phase === 'raise' && t.pending.fromTeam !== myTeam) send({ type: 'cg:respond', answer: 'accept' });
      else if (t.phase === 'play' && t.turn === st.mySeat) {
        if (t.canRaise && st.mySeat === 1 && t.handNumber === 1 && t.vazas.length === 0) send({ type: 'cg:truco' });
        else send({ type: 'cg:play', cardId: t.myHand[0].id });
      }
    }, 700);
  });
  ws.on('open', () => ws.send(JSON.stringify({ type: 'join', token, device: `bot-${name}` })));
  await sleep(400);
}
console.log('BOTS PRONTOS');
setInterval(() => {}, 1000);
