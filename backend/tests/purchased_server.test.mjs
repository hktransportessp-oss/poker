// Fichas compradas no servidor de verdade: mesa própria, carteira errada, entrada simultânea, mão jogada com ganho/perda,
// reinício e bots. Usa o livro simulado (PURCHASED_WALLET=local) e o provedor simulado (PAYMENTS_MODE=sandbox).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startServer, Client, setupUsers, sleep } from './helpers.mjs';

const SECRET = 'segredo-so-de-teste';
const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: SECRET, PURCHASED_RECONCILE_MS: '300' };
const myId = (c) => c.msgs.find((m) => m.type === 'joined')?.playerId;

async function connect(srv, token, roomId) {
  const c = new Client(srv.port, token); await c.ready; await c.wait('joined');
  c.send({ type: 'selectRoom', roomId }); await c.wait('roomSelected');
  return c;
}
async function findLobby(c, name) {
  await c.waitFor((x) => x.last('lobbyList')?.lobbies.some((l) => l.name === name), 4000);
  return c.last('lobbyList').lobbies.find((l) => l.name === name);
}
async function sit(c, lobby, amount, extra = {}) {
  c.send({ type: 'joinLobby', lobbyId: lobby.id }); await c.wait('joinedLobby');
  const from = c.msgs.length;
  c.send({ type: 'sitIn', amount, ...extra });
  const ok = await c.wait('sitInSuccess', 3000, from);
  return { ok, err: c.msgs.slice(from).find((m) => m.type === 'error') };
}
const buy = async (srv, token, packageId = 'pkg-exemplo') => {
  const c = await srv.api('/purchases/create', { token, packageId });
  const r = await srv.api('/purchases/sandbox-confirm', { token, paymentId: c.payment.id });
  assert.equal(r.status, 200, JSON.stringify(r));
  return c.payment;
};
const wallets = (srv, token) => srv.api('/wallets', { token });
const statement = async (srv, token) => (await srv.api('/wallet/purchased', { token })).entries;

async function setup(srv, names) {
  const s = await setupUsers(srv, names);
  const mk = (body) => srv.api('/admin/official-save', { token: s.adm, roomId: s.room.id, mode: 'cash', capacity: 2, minBuy: 500, maxBuy: 2000, startingChips: 1000, smallBlind: 10, bigBlind: 20, ...body });
  return { ...s, mk };
}

test('carteira desligada (padrão): nada de mesa comprada, compra bloqueada, carteira de treino intacta', async () => {
  const srv = await startServer();
  try {
    const s = await setup(srv, ['Ana']);
    const w = await wallets(srv, s.tokens.Ana);
    assert.equal(w.purchased.enabled, false); assert.equal(w.purchased.purchasesOpen, false);
    assert.ok(w.training.available > 0);
    const r = await s.mk({ name: 'Comprada', wallet: 'purchased' });
    assert.equal(r.status, 400); assert.equal(r.error, 'purchased_wallet_off');
    const p = await srv.api('/purchases/create', { token: s.tokens.Ana, packageId: 'pkg-exemplo' });
    assert.notEqual(p.status, 200);
  } finally { await srv.stop(); }
});

test('compra bloqueada sem PAYMENTS_MODE=sandbox, mesmo com a carteira ligada', async () => {
  const srv = await startServer({ env: { PURCHASED_WALLET: 'local' } });
  try {
    const s = await setup(srv, ['Ana']);
    const p = await srv.api('/purchases/create', { token: s.tokens.Ana, packageId: 'pkg-exemplo' });
    assert.equal(p.status, 403); assert.equal(p.error, 'purchases_disabled');
    const w = await wallets(srv, s.tokens.Ana);
    assert.equal(w.purchased.enabled, true); assert.equal(w.purchased.purchasesOpen, false); assert.deepEqual(w.purchased.packages, []);
  } finally { await srv.stop(); }
});

test('notificação do provedor pela rede: assinatura obrigatória e repetição não soma saldo', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const s = await setup(srv, ['Ana']);
    const c = await srv.api('/purchases/create', { token: s.tokens.Ana, packageId: 'pkg-exemplo' });
    assert.equal(c.payment.status, 'pending');
    assert.equal((await statement(srv, s.tokens.Ana))[0].status, 'pending');
    const raw = JSON.stringify({ type: 'payment.paid', eventId: 'evt-1', providerRef: c.payment.providerRef, amountCents: c.payment.amountCents });
    const post = (body, sig) => fetch(`http://127.0.0.1:${srv.port}/api/payments/webhook/simulated`, { method: 'POST', headers: { 'content-type': 'application/json', ...(sig ? { 'x-signature': sig } : {}) }, body }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
    assert.equal((await post(raw)).status, 401);
    assert.equal((await post(raw, 'ab'.repeat(32))).status, 401);
    assert.equal((await wallets(srv, s.tokens.Ana)).purchased.available, 0);
    const sig = crypto.createHmac('sha256', SECRET).update(raw).digest('hex');
    const a = await post(raw, sig); assert.equal(a.status, 200); assert.equal(a.credited, true);
    const b = await post(raw, sig); assert.equal(b.status, 200); assert.equal(b.duplicate, true);
    const raw2 = JSON.stringify({ type: 'payment.paid', eventId: 'evt-2', providerRef: c.payment.providerRef, amountCents: c.payment.amountCents });
    const d = await post(raw2, crypto.createHmac('sha256', SECRET).update(raw2).digest('hex')); assert.equal(d.duplicate, true);
    assert.equal((await wallets(srv, s.tokens.Ana)).purchased.available, 10000);
    const st = (await statement(srv, s.tokens.Ana)).filter((e) => e.kind === 'purchase');
    assert.equal(st.length, 1); assert.equal(st[0].status, 'completed'); assert.equal(st[0].cents, 1000);
    // o extrato de treino não mistura com a carteira comprada
    const tr = await srv.api('/ledger', { token: s.tokens.Ana });
    assert.ok(tr.entries.every((e) => !String(e.reason).includes('purchase')));
    assert.equal(tr.purchased.available, 10000);
  } finally { await srv.stop(); }
});

test('carteira certa para cada mesa: a mesa decide e o servidor recusa a carteira errada', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const s = await setup(srv, ['Ana', 'Bia']);
    assert.equal((await s.mk({ name: 'Mesa Comprada', wallet: 'purchased' })).ok, true);
    assert.equal((await s.mk({ name: 'Mesa Treino' })).ok, true);
    await buy(srv, s.tokens.Ana);
    const A = await connect(srv, s.tokens.Ana, s.room.id);
    const comprada = await findLobby(A, 'Mesa Comprada'); const treino = await findLobby(A, 'Mesa Treino');
    assert.equal(comprada.wallet, 'purchased'); assert.equal(treino.wallet, 'training');

    // fichas de treino na mesa comprada
    let r = await sit(A, comprada, 1000, { wallet: 'training' });
    assert.ok(!r.ok); assert.equal(r.err.code, 'wrong_wallet');
    A.send({ type: 'leaveLobby' }); await A.wait('leftLobby');
    // fichas compradas na mesa de treino
    r = await sit(A, treino, 1000, { wallet: 'purchased' });
    assert.ok(!r.ok); assert.equal(r.err.code, 'wrong_wallet');
    A.send({ type: 'leaveLobby' }); await A.wait('leftLobby');
    let w = await wallets(srv, s.tokens.Ana);
    assert.equal(w.purchased.inPlay, 0); assert.equal(w.training.inPlay, 0);
    assert.equal(w.purchased.available, 10000);

    // sem indicar carteira: cada mesa usa a sua
    r = await sit(A, treino, 700);
    assert.ok(r.ok);
    w = await wallets(srv, s.tokens.Ana);
    assert.equal(w.training.inPlay, 700); assert.equal(w.purchased.inPlay, 0); assert.equal(w.purchased.available, 10000);
    A.send({ type: 'leaveLobby' }); await A.wait('leftLobby');
    r = await sit(A, comprada, 1500);
    assert.ok(r.ok);
    w = await wallets(srv, s.tokens.Ana);
    assert.equal(w.purchased.inPlay, 1500); assert.equal(w.purchased.available, 8500); assert.equal(w.training.inPlay, 0);
    A.close();

    // quem não tem fichas compradas não senta na mesa comprada, mesmo tendo muitas fichas de treino
    const B = await connect(srv, s.tokens.Bia, s.room.id);
    assert.ok((await wallets(srv, s.tokens.Bia)).training.available >= 10000);
    r = await sit(B, comprada, 1000);
    assert.ok(!r.ok); assert.equal(r.err.code, 'insufficient_funds');
    assert.equal((await wallets(srv, s.tokens.Bia)).purchased.inPlay, 0);
    const e = (await statement(srv, s.tokens.Bia)).find((x) => x.kind === 'buy_in');
    assert.equal(e.status, 'failed');
    B.close();
  } finally { await srv.stop(); }
});

test('entrada simultânea: o mesmo jogador, duas mesas ao mesmo tempo, uma única reserva', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const s = await setup(srv, ['Ana']);
    await s.mk({ name: 'Comprada 1', wallet: 'purchased' }); await s.mk({ name: 'Comprada 2', wallet: 'purchased' });
    await buy(srv, s.tokens.Ana);
    // duas conexões da mesma conta disparando a entrada em mesas diferentes no mesmo instante
    const A1 = await connect(srv, s.tokens.Ana, s.room.id); const A2 = await connect(srv, s.tokens.Ana, s.room.id);
    const l1 = await findLobby(A1, 'Comprada 1'); const l2 = await findLobby(A2, 'Comprada 2');
    A1.send({ type: 'joinLobby', lobbyId: l1.id }); A2.send({ type: 'joinLobby', lobbyId: l2.id });
    await Promise.all([A1.wait('joinedLobby'), A2.wait('joinedLobby')]);
    const f1 = A1.msgs.length, f2 = A2.msgs.length;
    A1.send({ type: 'sitIn', amount: 1000 }); A2.send({ type: 'sitIn', amount: 1000 });
    await sleep(900);
    const okays = [A1.msgs.slice(f1).some((m) => m.type === 'sitInSuccess'), A2.msgs.slice(f2).some((m) => m.type === 'sitInSuccess')];
    assert.equal(okays.filter(Boolean).length <= 1, true, 'no máximo uma entrada');
    const w = await wallets(srv, s.tokens.Ana);
    assert.equal(w.purchased.inPlay + w.purchased.available, 10000, 'o total não muda');
    assert.ok(w.purchased.inPlay === 1000 || w.purchased.inPlay === 0);
    A1.close(); A2.close();
  } finally { await srv.stop(); }
});

test('mão jogada na mesa comprada: vencedor sai com ganho, perdedor com perda, extrato mostra mesa e valores', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const s = await setup(srv, ['Ana', 'Bia']);
    await s.mk({ name: 'Mesa Cheia', wallet: 'purchased' });
    await buy(srv, s.tokens.Ana); await buy(srv, s.tokens.Bia);
    const A = await connect(srv, s.tokens.Ana, s.room.id); const B = await connect(srv, s.tokens.Bia, s.room.id);
    const lobby = await findLobby(A, 'Mesa Cheia');
    assert.ok((await sit(A, lobby, 1000)).ok); assert.ok((await sit(B, lobby, 1000)).ok);
    // extrato da entrada: mesa e quantidade reservada
    const entrada = (await statement(srv, s.tokens.Ana)).find((x) => x.kind === 'buy_in');
    assert.equal(entrada.chips, -1000); assert.equal(entrada.lobbyName, 'Mesa Cheia'); assert.equal(entrada.status, 'completed'); assert.equal(entrada.detail.reserved, 1000);
    A.send({ type: 'ready' }); B.send({ type: 'ready' });
    await A.waitFor((c) => c.last('gameState')?.state.handInProgress, 5000);
    // quem tem a vez dobra: a outra pessoa leva o pote
    const t0 = Date.now(); let folded = false;
    while (Date.now() - t0 < 8000 && !folded) {
      for (const c of [A, B]) {
        const st = c.last('gameState')?.state;
        if (st?.handInProgress && st.currentPlayerId === myId(c)) { c.send({ type: 'action', action: 'fold' }); folded = true; break; }
      }
      await sleep(80);
    }
    assert.ok(folded);
    await A.waitFor((c) => c.last('gameState') && !c.last('gameState').state.handInProgress, 6000);
    await sleep(300);
    const stacks = Object.fromEntries(A.last('gameState').state.players.map((p) => [p.name, p.chips]));
    assert.equal(stacks.Ana + stacks.Bia, 2000);
    assert.notEqual(stacks.Ana, stacks.Bia, 'houve ganhador');
    // fim de mão: a pilha de cada jogador ficou gravada (base da devolução se o servidor cair)
    const ro = new DatabaseSync(srv.db, { readOnly: true });
    const saved = Object.fromEntries(ro.prepare('SELECT u.username, s.stack FROM purchased_stakes s JOIN users u ON u.id = s.user_id').all().map((r) => [r.username, r.stack]));
    ro.close();
    assert.deepEqual(saved, { Ana: stacks.Ana, Bia: stacks.Bia });
    A.send({ type: 'leaveLobby' }); B.send({ type: 'leaveLobby' });
    await A.wait('leftLobby'); await B.wait('leftLobby');
    await sleep(700); // o envio ao livro roda em segundo plano
    const wa = (await wallets(srv, s.tokens.Ana)).purchased, wb = (await wallets(srv, s.tokens.Bia)).purchased;
    assert.equal(wa.available, 10000 - 1000 + stacks.Ana);
    assert.equal(wb.available, 10000 - 1000 + stacks.Bia);
    assert.equal(wa.inPlay, 0); assert.equal(wb.inPlay, 0);
    const winner = stacks.Ana > stacks.Bia ? s.tokens.Ana : s.tokens.Bia; const loser = winner === s.tokens.Ana ? s.tokens.Bia : s.tokens.Ana;
    const saidaV = (await statement(srv, winner)).find((x) => x.kind === 'cash_out'); const saidaL = (await statement(srv, loser)).find((x) => x.kind === 'cash_out');
    assert.ok(saidaV.chips > 1000 && saidaV.status === 'completed' && saidaV.detail.net > 0);
    assert.ok(saidaL.chips < 1000 && saidaL.detail.net < 0);
    assert.equal(saidaV.chips + saidaL.chips, 2000);
    A.close(); B.close();
  } finally { await srv.stop(); }
});

test('reinício do servidor com jogador sentado: a pilha volta uma única vez, mesmo reiniciando de novo', async () => {
  const srv = await startServer({ env: ENV });
  let srv2, srv3;
  try {
    const s = await setup(srv, ['Ana']);
    await s.mk({ name: 'Mesa Reinicio', wallet: 'purchased' });
    await buy(srv, s.tokens.Ana);
    const A = await connect(srv, s.tokens.Ana, s.room.id);
    assert.ok((await sit(A, await findLobby(A, 'Mesa Reinicio'), 1200)).ok);
    assert.equal((await wallets(srv, s.tokens.Ana)).purchased.available, 8800);
    await srv.kill(); // queda sem aviso
    srv2 = await startServer({ dbFile: srv.db, env: ENV });
    const t = (await srv2.api('/login', { username: 'Ana', password: 'senha12345' })).token;
    await sleep(700);
    let w = (await wallets(srv2, t)).purchased;
    assert.equal(w.available, 10000); assert.equal(w.inPlay, 0);
    assert.equal((await statement(srv2, t)).filter((e) => e.kind === 'cash_out').length, 1);
    await srv2.kill();
    srv3 = await startServer({ dbFile: srv.db, env: ENV });
    const t3 = (await srv3.api('/login', { username: 'Ana', password: 'senha12345' })).token;
    await sleep(700);
    w = (await wallets(srv3, t3)).purchased;
    assert.equal(w.available, 10000, 'segundo reinício não devolve de novo');
    assert.equal((await statement(srv3, t3)).filter((e) => e.kind === 'cash_out').length, 1);
  } finally { await srv.kill(); await srv2?.kill(); await srv3?.kill(); }
});

test('bots nunca entram em mesa de fichas compradas, e jogador não consegue criar mesa comprada', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const s = await setup(srv, ['Ana', 'Bia']);
    const r = await s.mk({ name: 'Comprada Bot', wallet: 'purchased', allowBots: true });
    assert.equal(r.status, 400); assert.equal(r.error, 'purchased_no_bots');
    const r2 = await s.mk({ name: 'Comprada Torneio', wallet: 'purchased', mode: 'tournament' });
    assert.equal(r2.error, 'purchased_needs_cash');
    const ok = await s.mk({ name: 'Comprada Ok', wallet: 'purchased' });
    assert.equal(ok.ok, true);
    // a permissão de bots, ligada depois, também é recusada
    const sw = await srv.api('/admin/table-bots', { token: s.adm, id: ok.id, allow: true });
    assert.notEqual(sw.status, 200);
    // mesa de treino com bots segue funcionando
    const t = await s.mk({ name: 'Treino Bots', allowBots: true });
    assert.equal(t.ok, true);
    // jogador tenta criar uma mesa "comprada" pela conexão
    await buy(srv, s.tokens.Ana);
    const A = await connect(srv, s.tokens.Ana, s.room.id);
    A.send({ type: 'createLobby', settings: { name: 'Fraude', mode: 'cash', startingChips: 1000, wallet: 'purchased', allowBots: true } });
    await A.wait('lobbyCreated');
    const O = await connect(srv, s.tokens.Bia, s.room.id); // outra pessoa só para ler a lista de mesas
    const lobby = await findLobby(O, 'Fraude');
    assert.equal(lobby.wallet, 'training'); assert.equal(lobby.allowBots, false);
    // a mesa da lista não tem bot sentado e a de fichas compradas nunca fica "em treino"
    const lista = O.last('lobbyList').lobbies;
    assert.equal(lista.find((l) => l.name === 'Comprada Ok').botsEligible, false);
    assert.ok(lista.find((l) => l.name === 'Comprada Ok').training !== true);
    // na prática: com uma pessoa sentada em cada mesa de 2 lugares, só a de treino ganha adversário automático
    A.send({ type: 'leaveLobby' }); await A.wait('leftLobby');
    const comprada = await findLobby(O, 'Comprada Ok'); const treino = await findLobby(O, 'Treino Bots');
    assert.ok((await sit(A, comprada, 1000)).ok);
    assert.ok((await sit(O, treino, 1000)).ok);
    const status = async (name) => (await srv.api('/admin/official-list', { token: s.adm })).tables.find((t) => t.name === name);
    let treinoComBot = false;
    for (let i = 0; i < 80 && !treinoComBot; i++) { treinoComBot = !!(await status('Treino Bots')).botSeated; if (!treinoComBot) await sleep(100); }
    assert.equal(treinoComBot, true, 'a mesa de treino recebeu o adversário automático');
    assert.equal(!!(await status('Comprada Ok')).botSeated, false, 'a mesa de fichas compradas não recebe');
    O.close(); A.close();
  } finally { await srv.stop(); }
});
