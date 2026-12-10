// Preços e entradas no painel: pacotes, permissões separadas, auditoria (antes/depois), inscrição paga e Financeiro simulado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setupUsers, balance, sleep } from './helpers.mjs';

const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', TOURNAMENT_MIN_LEAD_MS: '1000' };
const adm = (srv, token, path, body = {}) => srv.api(`/admin/${path}`, { token, ...body });
const wallets = (srv, token) => srv.api('/wallets', { token });
const audit = async (srv, token) => (await adm(srv, token, 'audit', { limit: 200 })).entries;
const myId = (c) => c.msgs.find((m) => m.type === 'joined')?.playerId;
async function connect(srv, token, roomId) {
  const c = new Client(srv.port, token); await c.ready; await c.wait('joined');
  c.send({ type: 'selectRoom', roomId }); await c.wait('roomSelected');
  return c;
}
async function playOut(clients, ms = 20000) {
  // espera o torneio começar (no horário) e todos dão all-in na vez até alguém ficar com tudo
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    for (const c of clients) {
      const s = c.last('gameState')?.state;
      if (s?.handInProgress && s.currentPlayerId === myId(c)) c.send({ type: 'action', action: 'allin' });
    }
    if (clients[0].last('gameState')?.state.tournament?.status === 'finished') return true;
    await sleep(120);
  }
  return false;
}

test('pacotes: criar, editar, ativar/desativar; jogador só vê os ativos; cobrança antiga guarda o preço do momento', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { adm: dono, tokens } = await setupUsers(srv, ['Ana']);
    // jogador comum não mexe em pacote
    assert.equal((await adm(srv, tokens.Ana, 'package-list')).error, 'forbidden');
    assert.equal((await adm(srv, tokens.Ana, 'package-save', { name: 'X', chips: 1, priceCents: 1 })).error, 'forbidden');
    // validação
    for (const bad of [{ name: 'a', chips: 1000, priceCents: 100 }, { name: 'Ok', chips: 0, priceCents: 100 }, { name: 'Ok', chips: 1000, priceCents: 12.5 }, { name: 'Ok', chips: 1000, priceCents: 0 }, { name: 'Ok', chips: 1.5, priceCents: 100 }]) {
      assert.ok((await adm(srv, dono, 'package-save', bad)).error, JSON.stringify(bad));
    }
    const medio = (await adm(srv, dono, 'package-save', { name: 'Pacote médio', chips: 55000, priceCents: 5000, sortOrder: 2 })).package;
    const ouro = (await adm(srv, dono, 'package-save', { name: 'Pacote ouro', chips: 120000, priceCents: 10000, sortOrder: 3 })).package;
    const list = (await adm(srv, dono, 'package-list')).packages;
    assert.deepEqual(list.map((p) => p.name), ['Pacote de teste', 'Pacote médio', 'Pacote ouro']);
    assert.equal(list[0].chips, 10000); assert.equal(list[0].priceCents, 1000);
    // "Comprar fichas" mostra os ativos, na ordem
    let pk = (await wallets(srv, tokens.Ana)).purchased.packages;
    assert.deepEqual(pk.map((p) => [p.name, p.chips, p.cents]), [['Pacote de teste', 10000, 1000], ['Pacote médio', 55000, 5000], ['Pacote ouro', 120000, 10000]]);
    // desativar tira da loja; pacote desativado não vira cobrança
    assert.equal((await adm(srv, dono, 'package-toggle', { id: ouro.id, active: false })).package.active, false);
    pk = (await wallets(srv, tokens.Ana)).purchased.packages;
    assert.deepEqual(pk.map((p) => p.name), ['Pacote de teste', 'Pacote médio']);
    assert.equal((await srv.api('/purchases/create', { token: tokens.Ana, packageId: ouro.id })).error, 'invalid_package');
    assert.equal((await adm(srv, dono, 'package-toggle', { id: ouro.id, active: 'sim' })).error, 'invalid_value');
    // confirmação: preço mudou desde a tela → recusa
    assert.equal((await srv.api('/purchases/create', { token: tokens.Ana, packageId: medio.id, expect: { chips: 55000, cents: 4000 } })).error, 'package_changed');
    // compra no preço atual; depois o pacote muda; a cobrança não muda
    const c = await srv.api('/purchases/create', { token: tokens.Ana, packageId: medio.id, expect: { chips: 55000, cents: 5000 } });
    assert.equal(c.payment.amountCents, 5000); assert.equal(c.payment.chips, 55000); assert.equal(c.payment.packageName, 'Pacote médio');
    const upd = await adm(srv, dono, 'package-save', { id: medio.id, name: 'Pacote médio', chips: 60000, priceCents: 6000, sortOrder: 2, active: true });
    assert.equal(upd.package.chips, 60000);
    const conf = await srv.api('/purchases/sandbox-confirm', { token: tokens.Ana, paymentId: c.payment.id });
    assert.equal(conf.status, 200);
    const w = await wallets(srv, tokens.Ana);
    assert.equal(w.purchased.available, 55000, 'credita a quantidade da cobrança, não a do pacote novo');
    const st = (await srv.api('/wallet/purchased', { token: tokens.Ana })).entries.find((e) => e.kind === 'purchase');
    assert.equal(st.cents, 5000); assert.equal(st.chips, 55000);
    // auditoria: quem, antes, depois
    const ev = (await audit(srv, dono)).find((e) => e.action === 'package_updated');
    assert.equal(ev.adminName, 'Dono'); assert.ok(ev.at > 0); assert.equal(ev.targetName, 'Pacote médio');
    assert.deepEqual(ev.detail.changes, { chips: { from: 55000, to: 60000 }, priceCents: { from: 5000, to: 6000 } });
    assert.ok((await audit(srv, dono)).some((e) => e.action === 'package_deactivated' && e.detail.changes.active.from === true && e.detail.changes.active.to === false));
    // salvar sem mudar nada não gera ruído na auditoria
    const before = (await audit(srv, dono)).length;
    await adm(srv, dono, 'package-save', { id: medio.id, name: 'Pacote médio', chips: 60000, priceCents: 6000, sortOrder: 2, active: true });
    assert.equal((await audit(srv, dono)).length, before);
  } finally { await srv.stop(); }
});

test('permissões separadas: cada uma abre só a sua parte; o proprietário concede e retira; tudo auditado', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { adm: dono, room, tokens } = await setupUsers(srv, ['Ana', 'Bia']);
    const ana = tokens.Ana; const anaId = (await adm(srv, dono, 'users')).users.find((u) => u.username === 'Ana').id;
    const grant = (permission, allowed = true) => adm(srv, dono, 'permission-set', { userId: anaId, permission, allowed });
    assert.deepEqual((await srv.api('/me', { token: ana })).adminPermissions, []);
    // só o proprietário decide
    assert.equal((await adm(srv, ana, 'permission-set', { userId: anaId, permission: 'packages_edit', allowed: true })).error, 'forbidden');
    assert.equal((await adm(srv, dono, 'permission-set', { userId: anaId, permission: 'tudo', allowed: true })).error, 'invalid_permission');
    // pacotes
    assert.equal((await grant('packages_edit')).ok, true);
    const mine = await adm(srv, ana, 'my-permissions');
    assert.deepEqual(mine, { status: 200, owner: false, permissions: ['packages_edit'] });
    assert.deepEqual((await srv.api('/me', { token: ana })).adminPermissions, ['packages_edit']);
    const p = (await adm(srv, ana, 'package-save', { name: 'Pacote da Ana', chips: 5000, priceCents: 500, sortOrder: 5 })).package;
    assert.ok(p.id);
    // mas não as outras partes nem o resto do painel
    for (const [path, body] of [['official-save', { roomId: room.id, name: 'M', mode: 'cash' }], ['tournament-save', { roomId: room.id, name: 'T', startAt: Date.now() + 99999 }], ['users', {}], ['finance-summary', {}], ['permissions-list', {}], ['permission-set', { userId: anaId, permission: 'tables_config', allowed: true }], ['adjust-chips', {}], ['audit', {}], ['prize-save', {}]]) {
      assert.equal((await adm(srv, ana, path, body)).error, 'forbidden', path);
    }
    // mesas
    await grant('tables_config');
    const mesa = await adm(srv, ana, 'official-save', { roomId: room.id, name: 'Mesa comprada', mode: 'cash', wallet: 'purchased', minBuy: 1000, maxBuy: 5000, smallBlind: 10, bigBlind: 20, capacity: 6, startingChips: 1000 });
    assert.equal(mesa.ok, true);
    const up = await adm(srv, ana, 'official-save', { id: mesa.id, roomId: room.id, name: 'Mesa comprada', mode: 'cash', wallet: 'purchased', minBuy: 1000, maxBuy: 6000, smallBlind: 10, bigBlind: 20, capacity: 6, startingChips: 1000 });
    assert.equal(up.ok, true);
    const tab = (await adm(srv, ana, 'official-list')).tables.find((t) => t.id === mesa.id);
    assert.equal(tab.wallet, 'purchased'); assert.equal(tab.minBuy, 1000); assert.equal(tab.maxBuy, 6000);
    assert.equal((await adm(srv, ana, 'tournament-list')).error, 'forbidden', 'sem a permissão de torneios');
    // torneios
    await grant('tournaments_config');
    const tr = await adm(srv, ana, 'tournament-save', { roomId: room.id, name: 'Torneio da Ana', startAt: Date.now() + 3600_000, entryWallet: 'training', entryFee: 500, startingChips: 5000 });
    assert.equal(tr.ok, true);
    // retirar uma não tira as outras
    await grant('packages_edit', false);
    assert.equal((await adm(srv, ana, 'package-save', { name: 'Outro', chips: 1, priceCents: 1 })).error, 'forbidden');
    assert.equal((await adm(srv, ana, 'official-list')).tables.length >= 1, true);
    // proprietário nunca perde nem recebe permissão delegada; usuário inexistente
    assert.equal((await adm(srv, dono, 'permission-set', { userId: (await adm(srv, dono, 'users')).users.find((u) => u.isAdmin).id, permission: 'packages_edit', allowed: true })).error, 'owner_has_all');
    assert.equal((await adm(srv, dono, 'permission-set', { userId: 'nao-existe', permission: 'packages_edit', allowed: true })).error, 'user_not_found');
    const grants = (await adm(srv, dono, 'permissions-list')).grants;
    assert.deepEqual(grants.find((g) => g.username === 'Ana').permissions.sort(), ['tables_config', 'tournaments_config']);
    // auditoria registra QUEM mudou, o valor anterior, o novo e a data
    const log = await audit(srv, dono);
    const pkg = log.find((e) => e.action === 'package_created' && e.targetName === 'Pacote da Ana');
    assert.equal(pkg.adminName, 'Ana'); assert.deepEqual(pkg.detail.changes.priceCents, { from: null, to: 500 });
    const tbl = log.find((e) => e.action === 'table_updated');
    assert.equal(tbl.adminName, 'Ana'); assert.deepEqual(tbl.detail.changes, { maxBuy: { from: 5000, to: 6000 } });
    assert.ok(log.find((e) => e.action === 'table_created' && e.detail.changes.wallet.to === 'purchased'));
    const tour = log.find((e) => e.action === 'tournament_created');
    assert.equal(tour.adminName, 'Ana'); assert.equal(tour.detail.changes.entryFee.to, 500); assert.equal(tour.detail.changes.startingChips.to, 5000);
    const pg = log.find((e) => e.action === 'permission_granted' && e.detail.changes.tables_config);
    assert.equal(pg.adminName, 'Dono'); assert.equal(pg.targetName, 'Ana'); assert.deepEqual(pg.detail.changes.tables_config, { from: false, to: true });
    assert.ok(log.find((e) => e.action === 'permission_revoked' && e.detail.changes.packages_edit));
    assert.ok(typeof pg.at === 'number' && pg.at > 0);
  } finally { await srv.stop(); }
});

test('mesas: entrada fora da faixa é recusada e a reserva sai da carteira que a mesa aceita', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { adm: dono, room, tokens } = await setupUsers(srv, ['Ana']);
    // 10.000 fichas compradas
    const pk = (await wallets(srv, tokens.Ana)).purchased.packages[0];
    const c = await srv.api('/purchases/create', { token: tokens.Ana, packageId: pk.id });
    await srv.api('/purchases/sandbox-confirm', { token: tokens.Ana, paymentId: c.payment.id });
    for (const [name, w] of [['Mesa treino', 'training'], ['Mesa compradas', 'purchased']]) {
      assert.equal((await adm(srv, dono, 'official-save', { roomId: room.id, name, mode: 'cash', wallet: w, minBuy: 1000, maxBuy: 5000, smallBlind: 10, bigBlind: 20, capacity: 6, startingChips: 1000 })).ok, true);
    }
    const A = await connect(srv, tokens.Ana, room.id);
    await A.waitFor((x) => x.last('lobbyList')?.lobbies.length >= 2, 4000);
    const L = (n) => A.last('lobbyList').lobbies.find((l) => l.name === n);
    assert.equal(L('Mesa compradas').wallet, 'purchased'); assert.equal(L('Mesa compradas').minBuyIn, 1000); assert.equal(L('Mesa compradas').maxBuyIn, 5000);
    A.send({ type: 'joinLobby', lobbyId: L('Mesa compradas').id }); await A.wait('joinedLobby');
    for (const amount of [999, 5001]) { const f = A.msgs.length; A.send({ type: 'sitIn', amount }); assert.equal((await A.wait('error', 2000, f))?.code, 'buyin_range'); }
    const t0 = await balance(srv, tokens.Ana);
    assert.equal((await wallets(srv, tokens.Ana)).purchased.available, 10000);
    const f = A.msgs.length; A.send({ type: 'sitIn', amount: 3000, wallet: 'training' });
    assert.equal((await A.wait('error', 2000, f))?.code, 'wrong_wallet');
    A.send({ type: 'sitIn', amount: 3000, wallet: 'purchased' }); assert.ok(await A.wait('sitInSuccess'));
    const w = await wallets(srv, tokens.Ana);
    assert.equal(w.purchased.available, 7000); assert.equal(w.purchased.inPlay, 3000);
    assert.equal(await balance(srv, tokens.Ana), t0, 'fichas de treino intactas');
    A.close();
  } finally { await srv.stop(); }
});

test('torneio com inscrição em fichas de treino: cobra uma vez, mostra no extrato, cancelar devolve uma vez', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { adm: dono, room, tokens } = await setupUsers(srv, ['Ana']);
    const mk = await adm(srv, dono, 'tournament-save', { roomId: room.id, name: 'Torneio pago', startAt: Date.now() + 3600_000, minPlayers: 2, maxPlayers: 4, entryWallet: 'training', entryFee: 2000, startingChips: 10000, smallBlind: 10, levelMinutes: 5 });
    assert.equal(mk.ok, true);
    const view = (await srv.api('/tournaments', { token: tokens.Ana })).tournaments.find((t) => t.id === mk.id);
    assert.equal(view.entryWallet, 'training'); assert.equal(view.entryFee, 2000); assert.equal(view.startingChips, 10000, 'pilha inicial separada da inscrição');
    const b0 = await balance(srv, tokens.Ana);
    assert.equal((await srv.api('/tournaments/register', { token: tokens.Ana, id: mk.id, expect: { fee: 1, wallet: 'training' } })).error, 'terms_changed');
    const regs = await Promise.all([1, 2, 3].map(() => srv.api('/tournaments/register', { token: tokens.Ana, id: mk.id, expect: { fee: 2000, wallet: 'training' } })));
    assert.equal(regs.filter((r) => !r.error).length, 1);
    assert.equal(await balance(srv, tokens.Ana), b0 - 2000);
    const led = (await srv.api('/ledger', { token: tokens.Ana })).entries.filter((e) => e.reason === 'tournament_entry');
    assert.equal(led.length, 1); assert.equal(led[0].delta, -2000);
    assert.equal((await adm(srv, dono, 'tournament-cancel', { id: mk.id, reason: 'teste' })).ok, true);
    assert.equal((await adm(srv, dono, 'tournament-cancel', { id: mk.id })).error, 'tournament_closed');
    assert.equal(await balance(srv, tokens.Ana), b0);
    assert.equal((await srv.api('/ledger', { token: tokens.Ana })).entries.filter((e) => e.reason === 'tournament_refund').length, 1);
    const c = (await audit(srv, dono)).find((e) => e.action === 'tournament_cancelled');
    assert.equal(c.detail.refund.fee, 2000); assert.equal(c.detail.refund.wallet, 'training');
    // editar a inscrição com inscritos é recusado; sem inscritos, vale
    const mk2 = await adm(srv, dono, 'tournament-save', { roomId: room.id, name: 'Outro pago', startAt: Date.now() + 3600_000, entryWallet: 'training', entryFee: 100 });
    await srv.api('/tournaments/register', { token: tokens.Ana, id: mk2.id });
    assert.equal((await adm(srv, dono, 'tournament-save', { id: mk2.id, roomId: room.id, name: 'Outro pago', startAt: Date.now() + 3600_000, entryWallet: 'training', entryFee: 999 })).error, 'entries_exist');
  } finally { await srv.stop(); }
});

test('torneio com inscrição em fichas compradas: só quem tem saldo comprado; cancelar devolve à carteira comprada uma vez', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { adm: dono, room, tokens } = await setupUsers(srv, ['Ana', 'Bia']);
    const pk = (await wallets(srv, tokens.Ana)).purchased.packages[0];
    const c = await srv.api('/purchases/create', { token: tokens.Ana, packageId: pk.id });
    await srv.api('/purchases/sandbox-confirm', { token: tokens.Ana, paymentId: c.payment.id });
    const mk = await adm(srv, dono, 'tournament-save', { roomId: room.id, name: 'Torneio fichas compradas', startAt: Date.now() + 3600_000, minPlayers: 2, maxPlayers: 4, entryWallet: 'purchased', entryFee: 4000, startingChips: 10000 });
    assert.equal(mk.ok, true);
    // Bia só tem fichas de treino: não entra
    assert.equal((await srv.api('/tournaments/register', { token: tokens.Bia, id: mk.id })).error, 'insufficient_funds');
    const t0 = await balance(srv, tokens.Ana);
    assert.equal((await srv.api('/tournaments/register', { token: tokens.Ana, id: mk.id })).error, undefined);
    assert.equal((await srv.api('/tournaments/register', { token: tokens.Ana, id: mk.id })).error, 'already_registered');
    let w = await wallets(srv, tokens.Ana);
    assert.equal(w.purchased.available, 6000); assert.equal(await balance(srv, tokens.Ana), t0, 'treino intacto');
    const st = (await srv.api('/wallet/purchased', { token: tokens.Ana })).entries.find((e) => e.kind === 'tournament_fee');
    assert.equal(st.status, 'completed'); assert.equal(st.chips, -4000); assert.equal(st.lobbyName, 'Torneio fichas compradas');
    await adm(srv, dono, 'tournament-cancel', { id: mk.id });
    await adm(srv, dono, 'tournament-cancel', { id: mk.id });
    await sleep(300);
    w = await wallets(srv, tokens.Ana);
    assert.equal(w.purchased.available, 10000);
    const rf = (await srv.api('/wallet/purchased', { token: tokens.Ana })).entries.filter((e) => e.kind === 'tournament_refund');
    assert.equal(rf.length, 1); assert.equal(rf[0].status, 'completed'); assert.equal(rf[0].chips, 4000);
  } finally { await srv.stop(); }
});

test('torneio pago até o fim: inscrição não volta, vencedor ganha prêmio registrado à parte, pagamento simulado uma vez', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { adm: dono, room, tokens } = await setupUsers(srv, ['Ana', 'Bia']);
    const mk = await adm(srv, dono, 'tournament-save', { roomId: room.id, name: 'Torneio com prêmio', startAt: Date.now() + 9000, minPlayers: 2, maxPlayers: 2, entryWallet: 'training', entryFee: 500, startingChips: 200, smallBlind: 50, levelMinutes: 5 });
    assert.equal(mk.ok, true);
    const b = {}; for (const n of ['Ana', 'Bia']) { b[n] = await balance(srv, tokens[n]); await srv.api('/tournaments/register', { token: tokens[n], id: mk.id }); }
    // prêmio só depois do torneio terminar
    assert.equal((await adm(srv, dono, 'prize-save', { tournamentId: mk.id, userId: 'x', place: 1, amountCents: 5000 })).error, 'tournament_not_finished');
    const [A, B] = [await connect(srv, tokens.Ana, room.id), await connect(srv, tokens.Bia, room.id)];
    await A.waitFor((x) => x.last('lobbyList')?.lobbies.some((l) => l.name === 'Torneio com prêmio'), 4000);
    const l = A.last('lobbyList').lobbies.find((x) => x.name === 'Torneio com prêmio');
    for (const c of [A, B]) { c.send({ type: 'joinLobby', lobbyId: l.id }); await c.wait('joinedLobby'); c.send({ type: 'sitIn' }); await c.wait('sitInSuccess'); }
    assert.ok(await playOut([A, B], 80000), 'torneio terminou: ' + JSON.stringify(A.last('gameState')?.state.tournament));
    await sleep(2500);
    const t = (await adm(srv, dono, 'tournament-list')).tournaments.find((x) => x.id === mk.id);
    assert.equal(t.status, 'finished');
    const winner = t.entries.find((e) => e.place === 1); const loser = t.entries.find((e) => e.place === 2);
    // inscrição fica paga; o prêmio em fichas sai sozinho: 2 × 500 = 1.000, casa 10% (100), 900 para o 1º (até 3 inscritos o 1º leva tudo)
    for (const n of ['Ana', 'Bia']) assert.equal(await balance(srv, tokens[n]), b[n] - 500 + (n === winner.username ? 900 : 0), `saldo de ${n} depois do torneio`);
    assert.equal(t.prize.settled, true); assert.equal(t.prize.pool, 900); assert.equal(t.prize.fee, 100);
    // prêmio: só ao vencedor, uma vez por colocação
    assert.equal((await adm(srv, dono, 'prize-save', { tournamentId: mk.id, userId: loser.userId, place: 1, amountCents: 5000 })).error, 'not_the_winner');
    const pr = await adm(srv, dono, 'prize-save', { tournamentId: mk.id, userId: winner.userId, place: 1, amountCents: 5000, description: 'Campeão' });
    assert.equal(pr.prize.status, 'registered'); assert.equal(pr.prize.tournamentId, mk.id); assert.equal(pr.prize.userId, winner.userId);
    assert.equal((await adm(srv, dono, 'prize-save', { tournamentId: mk.id, userId: winner.userId, place: 1, amountCents: 6000 })).error, 'prize_exists');
    const p1 = await adm(srv, dono, 'prize-pay', { id: pr.prize.id });
    assert.equal(p1.prize.status, 'paid_simulated');
    assert.equal((await adm(srv, dono, 'prize-pay', { id: pr.prize.id })).error, 'prize_not_payable');
    const fin = await adm(srv, dono, 'finance-summary');
    assert.equal(fin.summary.simulated, true);
    assert.equal(fin.prizes.length, 1);
    assert.deepEqual(fin.summary.tournaments.find((x) => x.id === mk.id), { id: mk.id, name: 'Torneio com prêmio', status: 'finished', wallet: 'training', fee: 500, collected: 1000, refunded: 0 });
    const log = await audit(srv, dono);
    assert.ok(log.find((e) => e.action === 'prize_registered' && e.detail.winner === winner.username && e.detail.tournamentId === mk.id));
    assert.ok(log.find((e) => e.action === 'prize_paid_simulated' && e.detail.changes.status.to === 'paid_simulated'));
    // jogador comum não vê o Financeiro
    assert.equal((await adm(srv, tokens.Ana, 'finance-summary')).error, 'forbidden');
    A.close(); B.close();
  } finally { await srv.stop(); }
});
