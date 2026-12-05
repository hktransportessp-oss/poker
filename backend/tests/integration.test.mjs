// Integração: servidor real + clientes WebSocket. Reconexão, privacidade, reinício, permissões e limites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setupUsers, balance, sleep } from './helpers.mjs';

const cashSettings = { name: 'Cash IT', mode: 'cash', startingChips: 1000, smallBlind: 10, bigBlind: 20 };

async function twoPlayerCashTable(srv, env = {}) {
  const { tokens, room } = await setupUsers(srv, ['Ana', 'Bia']);
  const A = new Client(srv.port, tokens.Ana), B = new Client(srv.port, tokens.Bia);
  await Promise.all([A.ready, B.ready]);
  for (const c of [A, B]) { c.send({ type: 'selectRoom', roomId: room.id }); await c.wait('roomSelected'); }
  A.send({ type: 'createLobby', settings: cashSettings });
  const lobbyId = (await A.wait('lobbyCreated')).lobbyId;
  B.send({ type: 'joinLobby', lobbyId }); await B.wait('joinedLobby');
  for (const c of [A, B]) { c.send({ type: 'sitIn' }); await c.wait('sitInSuccess'); }
  A.send({ type: 'ready' }); B.send({ type: 'ready' });
  await A.waitFor((c) => c.last('gameState')?.state.handInProgress);
  return { A, B, tokens, room, lobbyId };
}
const sumWallets = async (srv, tokens) => { let s = 0; for (const t of Object.values(tokens)) s += await balance(srv, t); return s; };

test('privacidade pela rede: o JSON que cada jogador recebe não contém as cartas do outro', async () => {
  const srv = await startServer();
  try {
    const { A, B } = await twoPlayerCashTable(srv);
    await A.waitFor((c) => c.last('gameState')?.state.players.some((p) => p.name === 'Bia' && p.holeCards.length === 2), 3000);
    await B.waitFor((c) => c.last('gameState')?.state.players.some((p) => p.name === 'Bia' && p.holeCards.length === 2), 3000);
    const ga = A.last('gameState').state, gb = B.last('gameState').state;
    const mineA = ga.players.find((p) => p.name === 'Ana').holeCards;
    const mineB = gb.players.find((p) => p.name === 'Bia').holeCards;
    assert.ok(mineA.every((c) => c.rank !== '?') && mineB.every((c) => c.rank !== '?'), 'cada um vê as próprias');
    const bOnA = ga.players.find((p) => p.name === 'Bia').holeCards;
    assert.ok(bOnA.every((c) => c.rank === '?'), 'Ana não vê as cartas da Bia');
    // nenhuma mensagem recebida por Ana mostra as duas cartas reais da Bia como par rank+suit
    const bCards = mineB.map((c) => JSON.stringify({ rank: c.rank, suit: c.suit }));
    const leaked = A.msgs.some((m) => m.type === 'gameState' && (m.state.players.find((p) => p.name === 'Bia')?.holeCards || []).some((c) => bCards.includes(JSON.stringify({ rank: c.rank, suit: c.suit }))));
    assert.equal(leaked, false);
  } finally { await srv.kill(); }
});

test('queda de conexão durante a mão: assento guardado, servidor joga na vez, reconexão devolve assento e cartas', async () => {
  const srv = await startServer({ env: { RECONNECT_GRACE_MS: '6000', DISCONNECTED_ACTION_MS: '700' } });
  try {
    const { A, B, tokens, lobbyId } = await twoPlayerCashTable(srv);
    const start = await sumWallets(srv, tokens);        // carteiras (buy-ins estão no escrow)
    const myCards = B.last('gameState').state.players.find((p) => p.name === 'Bia').holeCards;
    B.drop();                                           // cai a conexão da Bia
    // o servidor guarda o assento e marca como desconectada
    assert.ok(await A.waitFor((c) => c.last('gameState')?.state.players.find((p) => p.name === 'Bia')?.disconnected === true, 3000), 'Bia aparece como desconectada');
    // se era a vez dela, o servidor joga por ela (a mão avança ou termina) – nunca trava
    await A.waitFor((c) => { const s = c.last('gameState')?.state; return s && (s.currentPlayerId !== c.last('gameState').state.players.find((p) => p.name === 'Bia').id || !s.handInProgress); }, 4000);
    // Bia volta dentro do prazo
    const B2 = new Client(srv.port, tokens.Bia); await B2.ready;
    const joined = await B2.wait('joinedLobby', 3000);
    assert.ok(joined?.resumed && joined.lobbyId === lobbyId, 'volta direto para a mesma mesa');
    await sleep(200);
    const me = B2.last('gameState').state.players.find((p) => p.name === 'Bia');
    assert.equal(me.disconnected, false);
    assert.equal(me.isSpectator, false, 'continua sentada');
    if (me.holeCards.length) assert.ok(me.holeCards.every((c) => c.rank !== '?'), 'recebe as próprias cartas ao reconectar');
    void myCards;
    // saída final devolve tudo: carteiras + o que está na mesa = total
    A.send({ type: 'leaveLobby' }); B2.send({ type: 'leaveLobby' });
    await A.wait('leftLobby'); await B2.wait('leftLobby'); await sleep(300);
    assert.equal(await sumWallets(srv, tokens), start + 2000, 'as fichas das duas mesas voltaram às carteiras (conservação)');
  } finally { await srv.kill(); }
});

test('prazo esgotado: assento liberado e fichas devolvidas uma única vez', async () => {
  const srv = await startServer({ env: { RECONNECT_GRACE_MS: '800', DISCONNECTED_ACTION_MS: '300' } });
  try {
    const { A, B, tokens } = await twoPlayerCashTable(srv);
    const start = await sumWallets(srv, tokens);
    B.drop();
    assert.ok(await A.waitFor((c) => !c.last('gameState').state.players.some((p) => p.name === 'Bia'), 5000), 'Bia removida após o prazo');
    await sleep(300);
    assert.ok(await balance(srv, tokens.Bia) > 9000, 'Bia recebeu de volta o que sobrou da mesa');
    // Bia entra de novo depois: nada é devolvido em dobro
    const bBefore = await balance(srv, tokens.Bia);
    const B2 = new Client(srv.port, tokens.Bia); await B2.ready; await sleep(300);
    assert.equal(await balance(srv, tokens.Bia), bBefore);
    A.send({ type: 'leaveLobby' }); await A.wait('leftLobby'); await sleep(200);
    assert.equal(await sumWallets(srv, tokens), start + 2000);
  } finally { await srv.kill(); }
});

test('reinício do servidor: buy-ins pendentes voltam uma única vez e a mesa antiga some', async () => {
  const srv = await startServer();
  const { A, tokens } = await (async () => { const r = await twoPlayerCashTable(srv); return r; })();
  const dbFile = srv.db;
  const stakesBefore = 2000;
  const walletsBefore = await sumWallets(srv, tokens);   // 20000 - 2000
  assert.equal(walletsBefore, 20000 - stakesBefore);
  void A;
  await srv.kill();                                       // queda brusca (SIGKILL): nada de saída limpa
  const srv2 = await startServer({ dbFile });
  try {
    // o login precisa funcionar com o mesmo banco
    const t = (await srv2.api('/login', { username: 'Ana', password: 'senha12345' })).token;
    const t2 = (await srv2.api('/login', { username: 'Bia', password: 'senha12345' })).token;
    assert.equal((await balance(srv2, t)) + (await balance(srv2, t2)), 20000, 'buy-ins devolvidos: nada se perdeu');
    // O cliente tenta voltar para a mesa antiga: ela não existe mais
    const C = new Client(srv2.port, t); await C.ready; await C.wait('joined');
    C.send({ type: 'joinLobby', lobbyId: 'mesa-inexistente' });
    const er = await C.wait('error'); assert.ok(er && (er.code === 'lobby_not_found' || /não encontrada|encerrada/.test(er.message)), JSON.stringify(er));
    C.close();
  } finally { await srv2.kill(); }
  // segundo reinício: não devolve de novo
  const srv3 = await startServer({ dbFile });
  try {
    const t = (await srv3.api('/login', { username: 'Ana', password: 'senha12345' })).token;
    const t2 = (await srv3.api('/login', { username: 'Bia', password: 'senha12345' })).token;
    assert.equal((await balance(srv3, t)) + (await balance(srv3, t2)), 20000, 'sem devolução em dobro');
    const led = (await srv3.api('/ledger', { token: t })).entries;
    assert.equal(led.filter((e) => e.reason === 'refund_server_restart').length, 1, 'uma única devolução no extrato');
  } finally { await srv3.kill(); }
});

test('permissões: só o dono da mesa pausa; mensagens antes do login são ignoradas', async () => {
  const srv = await startServer();
  try {
    const { A, B, lobbyId } = await twoPlayerCashTable(srv);
    B.send({ type: 'pause' }); await sleep(300);
    assert.equal(A.last('gameState').state.paused, false, 'jogador comum não pausa');
    A.send({ type: 'pause' });
    assert.ok(await A.waitFor((c) => c.last('gameState').state.paused === true, 2000), 'dono pausa');
    B.send({ type: 'kickPlayer', targetId: 'qualquer' }); await sleep(150);
    B.send({ type: 'setPassword', password: 'x' }); await sleep(150);
    assert.ok(B.last('error'), 'ações de dono recusadas');
    const anon = new Client(srv.port); await anon.ready;
    anon.send({ type: 'createLobby', settings: cashSettings }); anon.send({ type: 'listLobbies' }); await sleep(300);
    assert.equal(anon.msgs.length, 0, 'sem login não recebe nada');
    anon.send({ type: 'join', token: 'token-falso' });
    assert.equal((await anon.wait('error'))?.code, 'auth_required');
    void lobbyId;
  } finally { await srv.kill(); }
});

test('limite de mensagens no WebSocket: rajada é barrada e abuso derruba a conexão', async () => {
  const srv = await startServer({ env: { RATE_LIMIT_MULTIPLIER: '1' } });
  try {
    const { tokens, room } = await setupUsers(srv, ['Spam']).catch(() => ({}));
    assert.ok(tokens, 'setup ok');
    const C = new Client(srv.port, tokens.Spam); await C.ready; await C.wait('joined');
    C.send({ type: 'selectRoom', roomId: room.id }); await C.wait('roomSelected');
    for (let i = 0; i < 12; i++) C.send({ type: 'lobbyChat', message: 'oi ' + i });
    await sleep(400);
    const limited = C.msgs.filter((m) => m.code === 'rate_limited').length;
    assert.ok(limited >= 5, 'excesso de chat é recusado com aviso: ' + limited);
    for (let i = 0; i < 400; i++) C.send({ type: 'listLobbies' });
    assert.ok(await C.waitFor((c) => c.closed === 4008, 3000), 'abuso fecha a conexão (4008)');
    // mensagem gigante também derruba
    const D = new Client(srv.port, tokens.Spam); await D.ready; await sleep(200);
    D.ws.send(JSON.stringify({ type: 'lobbyChat', message: 'x'.repeat(40_000) }));
    assert.ok(await D.waitFor((c) => c.closed !== null, 2000), 'payload acima de 16 KB é recusado');
    assert.ok(srv.alive(), 'o servidor continua de pé');
  } finally { await srv.kill(); }
});

test('limite de tentativas de login por IP', async () => {
  const srv = await startServer({ env: { RATE_LIMIT_MULTIPLIER: '1' } });
  try {
    let blocked = 0;
    for (let i = 0; i < 14; i++) if ((await srv.api('/login', { username: 'Dono', password: 'errada' + i })).status === 429) blocked++;
    assert.ok(blocked >= 3, 'depois de 10 tentativas em 1 minuto vem 429 (bloqueadas: ' + blocked + ')');
    assert.ok(!srv.log().includes('senhaAdmin1'), 'senha não vai para o log');
  } finally { await srv.kill(); }
});
