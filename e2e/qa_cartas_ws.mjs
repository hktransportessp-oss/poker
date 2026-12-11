// Truco Paulista, Truco Mineiro e Pife de ponta a ponta pelo servidor real (WebSocket + API), com fichas compradas no sandbox.
// Suba o backend com PURCHASED_WALLET=local PAYMENTS_MODE=sandbox PAYMENTS_WEBHOOK_SECRET=<segredo> ADMIN_USERNAME=Dono.
// Uso: node e2e/qa_cartas_ws.mjs <porta> <segredo> [fase]
//   fase "jogo" (padrão): compra, entradas, partidas completas com 4 e 2 sessões, privacidade, reconexão, erros
//   fase "antes-reinicio": abre uma partida paga de Pife e deixa em jogo (o script de execução derruba o servidor)
//   fase "depois-reinicio": confere que as entradas voltaram uma vez
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const WebSocket = createRequire(import.meta.url)('../backend/node_modules/ws');

const PORT = process.argv[2] || 3000; const SECRET = process.argv[3] || 'segredo'; const PHASE = process.argv[4] || 'jogo';
const API = `http://localhost:${PORT}/api`; const H = { 'content-type': 'application/json' };
const post = (p, b) => fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(b) }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SUF = process.env.SUF || String(Date.now() % 100000);
const STATE_FILE = `/tmp/qa_cartas_${PORT}.json`;
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'OK  ' : 'FALHOU'} ${name}${extra ? ` — ${extra}` : ''}`); };

const adm = (await post('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
if (!adm) { console.error('sem login do administrador (ADMIN_USERNAME=Dono, senha senhaAdmin1)'); process.exit(2); }

async function user(name) {
  await post('/register', { username: name, password: 'senha12345' });
  const u = (await post('/admin/users', { token: adm })).users.find((x) => x.username === name);
  await post('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
  return { id: u.id, name, token: (await post('/login', { username: name, password: 'senha12345' })).token };
}
const purchasedBal = async (u) => (await post('/wallets', { token: u.token })).purchased.available;
const trainingBal = async (u) => (await post('/wallets', { token: u.token })).training.chips;

/** Compra o pacote de exemplo e confirma pelo webhook assinado do provedor simulado, duas vezes (evento repetido). */
async function buy(u) {
  const r = await post('/purchases/create', { token: u.token, packageId: 'pkg-exemplo' });
  const raw = JSON.stringify({ type: 'payment.paid', eventId: `evt_${u.name}_${crypto.randomBytes(3).toString('hex')}`, providerRef: r.payment.providerRef, amountCents: r.payment.amountCents });
  const sig = crypto.createHmac('sha256', SECRET).update(raw).digest('hex');
  const send = () => fetch(`${API}/payments/webhook/simulated`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': sig }, body: raw }).then((x) => x.status);
  return [await send(), await send()];
}

/** Sessão WebSocket de um jogador, que joga sozinha quando é a vez dela. */
function session(u, { autoplay = true, cover = false, raise = false } = {}) {
  const s = { u, msgs: [], states: [], errors: [], ws: null, autoplay, cover, raise, raisedHands: new Set(), covered: 0, joinedMatch: null };
  s.connect = () => new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}`);
    s.ws = ws;
    ws.on('message', (d) => {
      const raw = d.toString(); const m = JSON.parse(raw);
      s.msgs.push({ raw, m });
      if (m.type === 'joined') resolve();
      if (m.type === 'cg:state') { s.states.push(m.state); s.last = m.state; if (s.autoplay) setTimeout(() => s.play(m.state), 15); }
      if (m.type === 'cg:error') s.errors.push(m);
      if (m.type === 'cg:joined') s.joinedMatch = m.matchId;
      if (m.type === 'cg:suggestion' && m.suggestion && s.last?.table?.phase === 'discard') s.send({ type: 'cg:knock', groups: m.suggestion.groups, discardId: m.suggestion.discardId });
      else if (m.type === 'cg:suggestion' && s.pendingDiscard) { const id = s.pendingDiscard; s.pendingDiscard = null; s.send({ type: 'cg:discard', cardId: id }); }
    });
    ws.on('open', () => ws.send(JSON.stringify({ type: 'join', token: u.token, device: `dev-${u.name}` })));
  });
  s.send = (m) => { if (s.ws.readyState === 1) s.ws.send(JSON.stringify(m)); };
  s.play = (st) => {
    if (st !== s.last || st.status !== 'running' || !st.table) return;
    const t = st.table;
    if (st.game === 'pife') {
      if (t.turn !== st.mySeat || t.phase === 'over') return;
      // robô simples: guarda cartas que combinam (mesmo valor ou mesmo naipe perto), pega o descarte se ele combina
      const fit = (c, hand) => hand.filter((o) => o !== c && (o.rank === c.rank || (o.suit === c.suit && Math.abs(o.rank - c.rank) <= 2))).length;
      if (t.phase === 'draw') return s.send({ type: 'cg:draw', from: t.discardTop && fit(t.discardTop, t.myHand) >= 2 ? 'discard' : 'stock' });
      if (t.phase === 'discard') {
        const c = t.myHand.filter((x) => x.id !== t.takenFromDiscard).sort((a, b) => fit(a, t.myHand) - fit(b, t.myHand))[0];
        s.pendingDiscard = c.id;
        return s.send({ type: 'cg:suggest' }); // bate se der; senão descarta
      }
      return;
    }
    const myTeam = st.mySeat % 2;
    if (t.phase === 'decide' && t.specialTeam === myTeam && !t.myVote) return s.send({ type: 'cg:decide', choice: 'play' });
    if (t.phase === 'raise' && t.pending && t.pending.fromTeam !== myTeam && st.mySeat === (t.pending.from + 1) % 4) {
      return s.send({ type: 'cg:respond', answer: Math.random() < 0.15 ? 'run' : 'accept' });
    }
    if (t.phase === 'play' && t.turn === st.mySeat) {
      if (s.raise && t.canRaise && !s.raisedHands.has(t.handNumber)) { s.raisedHands.add(t.handNumber); return s.send({ type: 'cg:truco' }); }
      const doCover = s.cover && t.canCover && s.covered < 2;
      if (doCover) s.covered++;
      return s.send({ type: 'cg:play', cardId: t.myHand[0].id, covered: doCover });
    }
  };
  return s;
}
async function waitFor(fn, ms = 60000, step = 50) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(step); } return false; }
const join = (s, tableId, wallet) => { s.joinedMatch = null; s.send({ type: 'cg:join', tableId, wallet }); };

// ------------------------------------------------------------------------------------------------ preparação
if (PHASE === 'jogo') {
  await post('/admin/settings-set', { token: adm, manualApproval: false });
  for (const g of ['truco_paulista', 'truco_mineiro', 'pife']) {
    const r = await post('/admin/card-game-active', { token: adm, game: g, wallet: 'purchased', active: true });
    check(`painel ativa fichas compradas em ${g}`, r.ok);
  }
  const tables = (await post('/admin/card-tables', { token: adm })).tables;
  check('painel lista as 6 mesas (3 modalidades × 2 carteiras)', tables.length >= 6);

  const ps = []; for (let i = 1; i <= 4; i++) ps.push(await user(`Carta${SUF}_${i}`));
  const pobre = await user(`Pobre${SUF}`);
  for (const p of ps) {
    const st = await buy(p);
    check(`compra sandbox de ${p.name}: provedor confirma 2× (200/200)`, st[0] === 200 && st[1] === 200);
  }
  await sleep(300);
  for (const p of ps) check(`${p.name} tem 10.000 fichas compradas (confirmação repetida credita uma vez)`, (await purchasedBal(p)) === 10000, String(await purchasedBal(p)));

  const S = ps.map((p, i) => session(p, { cover: i === 1, raise: i === 0 }));
  for (const s of S) await s.connect();
  const sp = session(pobre, { autoplay: false }); await sp.connect();

  // erros recusados pelo servidor
  join(sp, 'ct-pife-paga'); await waitFor(() => sp.errors.length);
  check('saldo insuficiente recusado (entrada 5.000, saldo 0)', sp.errors.at(-1)?.code === 'insufficient_funds' && sp.errors.at(-1)?.need === 5000);
  join(sp, 'ct-pife-paga', 'training'); await waitFor(() => sp.errors.length > 1);
  check('carteira errada recusada', sp.errors.at(-1)?.code === 'wrong_wallet');

  // cancelamento na espera: entra e sai, a entrada volta
  join(S[0], 'ct-pife-paga'); await waitFor(() => S[0].joinedMatch);
  check('entrada reservada ao entrar na espera', (await purchasedBal(ps[0])) === 5000);
  S[0].send({ type: 'cg:leave' }); await sleep(400);
  check('sair na espera devolve a entrada (uma vez)', (await purchasedBal(ps[0])) === 10000);

  // ------------------------------------------------------------------------------------------ partidas
  async function playMatch(tableId, sessions, label) {
    for (const s of sessions) { s.states = []; s.msgs = []; }
    for (const s of sessions) { join(s, tableId); await waitFor(() => s.joinedMatch); }
    const matchId = sessions[0].joinedMatch;
    check(`${label}: ${sessions.length} sessões na mesma partida`, sessions.every((s) => s.joinedMatch === matchId));
    // reconexão no meio da partida
    if (sessions.length === 4) {
      await waitFor(() => sessions[2].last?.status === 'running' && sessions[2].last?.table?.handNumber >= 2, 120000);
      const s = sessions[2];
      s.ws.terminate(); await sleep(1500);
      const others = sessions[0].last.players.find((p) => p.seat === s.last.mySeat);
      check(`${label}: quem caiu aparece sem conexão para os outros`, others && others.online === false);
      s.msgs = [];
      await s.connect();
      await waitFor(() => s.msgs.some((x) => x.m.type === 'cg:resume'));
      check(`${label}: ao voltar, o servidor indica a partida (cg:resume)`, s.msgs.find((x) => x.m.type === 'cg:resume')?.m.matchId === matchId);
      s.send({ type: 'cg:resync', matchId });
      await waitFor(() => s.msgs.some((x) => x.m.type === 'cg:state'));
      check(`${label}: reconectado recebe a própria mão de novo`, Array.isArray(s.last.table.myHand));
    }
    const ok = await waitFor(() => sessions.every((s) => ['settled', 'cancelled'].includes(s.last?.status)), 240000);
    check(`${label}: partida chegou ao fim`, ok, sessions[0].last?.status);
    // privacidade: cada sessão só recebe ids de cartas que estiveram na própria mão (carta alheia nunca chega com id)
    let leak = 0; let coveredSeen = 0; let coveredLeak = 0;
    for (const b of sessions) {
      const own = new Set(b.states.flatMap((st) => (st.table?.myHand || []).map((c) => c.id)));
      for (const { m, raw } of b.msgs) {
        if (m.type !== 'cg:state') continue;
        for (const [, id] of raw.matchAll(/"id":"([^"]+)"/g)) if (!own.has(id)) leak++;
      }
    }
    for (const b of sessions) for (const st of b.states) for (const p of [...(st.table?.current || []), ...(st.table?.vazas || []).flatMap((v) => v.plays)]) {
      if (p.covered) { coveredSeen++; if (p.seat !== st.mySeat && p.card) coveredLeak++; }
    }
    check(`${label}: nenhuma carta da mão de um jogador chega a outro`, leak === 0, `${leak} vazamento(s)`);
    if (sessions.length === 4) check(`${label}: carta coberta escondida de quem não jogou (${coveredSeen} visões)`, coveredLeak === 0);
    return { matchId, final: sessions[0].last };
  }

  const balances = async () => Promise.all(ps.map(purchasedBal));
  for (const [tableId, label] of [['ct-paulista-paga', 'Truco Paulista'], ['ct-mineiro-paga', 'Truco Mineiro']]) {
    const before = await balances();
    const { matchId, final } = await playMatch(tableId, S, label);
    await sleep(500);
    const after = await balances();
    const t = final.table;
    const winners = final.players.filter((p) => p.team === t.winnerTeam).map((p) => p.seat);
    const seatOf = (i) => S[i].last.mySeat;
    const diffs = after.map((b, i) => b - before[i]);
    const okMoney = ps.every((_, i) => diffs[i] === (winners.includes(seatOf(i)) ? 9500 - 5000 : -5000));
    check(`${label}: dupla vencedora recebe 9.500 cada (50/50 de 19.000), perdedores −5.000, taxa 1.000`, okMoney, `placar ${t.score.join('×')} · variação ${diffs.join(', ')}`);
    const adminM = (await post('/admin/card-matches', { token: adm, game: tableId.includes('mineiro') ? 'truco_mineiro' : 'truco_paulista' })).matches.find((m) => m.id === matchId);
    check(`${label}: painel mostra a partida encerrada com taxa e prêmios`, adminM?.status === 'settled' && adminM.fee === 1000 && adminM.entries.filter((e) => e.prize === 9500).length === 2);
  }

  for (const p of ps) if ((await purchasedBal(p)) < 5000) await buy(p); // quem perdeu os dois Trucos recompra
  await sleep(300);
  const beforeP = await balances();
  const pife = await playMatch('ct-pife-paga', [S[0], S[1]], 'Pife');
  await sleep(500);
  const afterP = await balances();
  const fp = pife.final;
  if (fp.status === 'settled') {
    const wSeat = fp.table.winner;
    const d = [afterP[0] - beforeP[0], afterP[1] - beforeP[1]];
    check('Pife: vencedor leva 9.500 (100% do líquido), perdedor −5.000', d.includes(4500) && d.includes(-5000), `fim: ${fp.table.ended} · ${d.join(', ')} · vencedor lugar ${wSeat}`);
    check('Pife: terminou por batida validada pelo servidor', fp.table.ended === 'knock' && Array.isArray(fp.table.knock));
  } else check('Pife: empate pelo limite devolveu as entradas', afterP[0] === beforeP[0] && afterP[1] === beforeP[1]);

  // Mesmo saldo comprado usado nas três modalidades: extrato
  const st = (await post('/wallet/purchased', { token: ps[0].token })).entries;
  const games = new Set(st.filter((e) => e.kind === 'cardgame_entry').map((e) => e.lobbyName.split(' · ')[0]));
  check('mesmo saldo de fichas compradas entrou no Paulista, no Mineiro e no Pife', ['Truco Paulista', 'Truco Mineiro', 'Pife'].every((g) => games.has(g)), [...games].join(', '));

  // Grátis usa só fichas de treino
  const trBefore = await Promise.all([ps[2], ps[3]].map(trainingBal));
  const pbBefore = await Promise.all([ps[2], ps[3]].map(purchasedBal));
  await playMatch('ct-pife-gratis', [S[2], S[3]], 'Pife grátis');
  await sleep(300);
  const trAfter = await Promise.all([ps[2], ps[3]].map(trainingBal));
  const pbAfter = await Promise.all([ps[2], ps[3]].map(purchasedBal));
  check('mesa grátis mexe só nas fichas de treino', pbAfter[0] === pbBefore[0] && pbAfter[1] === pbBefore[1] && trAfter[0] + trAfter[1] === trBefore[0] + trBefore[1]);
  for (const s of [...S, sp]) s.ws.close();
  fs.writeFileSync(STATE_FILE, JSON.stringify({ users: ps.map((p) => ({ name: p.name, id: p.id, token: p.token })) }));
}

if (PHASE === 'antes-reinicio') {
  const { users } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const ps = await Promise.all(users.slice(0, 2).map(async (u) => ({ ...u, token: (await post('/login', { username: u.name, password: 'senha12345' })).token })));
  for (const p of ps) if ((await purchasedBal(p)) < 5000) await buy(p);
  await sleep(300);
  const before = await Promise.all(ps.map(purchasedBal));
  const S = ps.map((p) => session(p, { autoplay: false }));
  for (const s of S) await s.connect();
  for (const s of S) { join(s, 'ct-pife-paga'); await waitFor(() => s.joinedMatch); }
  await waitFor(() => S[0].last?.status === 'running');
  check('antes do reinício: partida paga de Pife em jogo', S[0].last?.status === 'running');
  const mid = await Promise.all(ps.map(purchasedBal));
  check('antes do reinício: entradas reservadas', mid[0] === before[0] - 5000 && mid[1] === before[1] - 5000);
  fs.writeFileSync(STATE_FILE, JSON.stringify({ users, before, matchId: S[0].joinedMatch }));
}

if (PHASE === 'depois-reinicio') {
  const { users, before, matchId } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const ps = await Promise.all(users.slice(0, 2).map(async (u) => ({ ...u, token: (await post('/login', { username: u.name, password: 'senha12345' })).token })));
  await sleep(800);
  const after = await Promise.all(ps.map(purchasedBal));
  check('depois do reinício: entradas devolvidas uma vez', after[0] === before[0] && after[1] === before[1], `${before.join(',')} → ${after.join(',')}`);
  const m = (await post('/admin/card-matches', { token: adm, game: 'pife' })).matches.find((x) => x.id === matchId);
  check('depois do reinício: partida cancelada por reinício no painel', m?.status === 'cancelled' && m.cancelReason === 'server_restart' && m.entries.every((e) => e.status === 'refunded'));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações OK`);
process.exit(failed.length ? 1 : 0);
