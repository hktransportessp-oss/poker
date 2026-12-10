// Segurança (aparelhos/IP, passagem de fichas, ritmo de robô, alertas), jogo responsável (limites, pausa, autoexclusão)
// e conferência automática do dinheiro.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-sec-')), 'poker.db');
const { db } = await import('../db.js');
const security = await import('../security.js');
const rg = await import('../rg.js');
const monitor = await import('../monitor.js');
const pw = await import('../purchased/purchasedWallet.js');
const { LocalLedgerDriver } = await import('../purchased/localLedger.js');
const { processWebhook, signBody } = await import('../purchased/payments.js');

const ENV = { PURCHASED_WALLET: 'local', PAYMENTS_MODE: 'sandbox', PAYMENTS_WEBHOOK_SECRET: 'segredo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const newUser = () => {
  const id = `s${++seq}`;
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES (?, ?, 'x', 0, ?)").run(id, `user${seq}`, Date.now());
  return id;
};
const alerts = (kind) => db.prepare("SELECT * FROM security_alerts WHERE kind = ? AND status = 'open'").all(kind);

test('mesmo aparelho em duas contas abre alerta (uma vez) e impede sentar juntos na mesa paga', () => {
  const a = newUser(); const b = newUser(); const c = newUser();
  security.recordSeen({ userId: a, ip: '1.1.1.1', deviceId: 'dev-A' });
  security.recordSeen({ userId: b, ip: '2.2.2.2', deviceId: 'dev-A' });
  security.recordSeen({ userId: b, ip: '2.2.2.2', deviceId: 'dev-A' });
  assert.equal(alerts('shared_device').length, 1);
  // aparelho já compartilhado no passado: recusa mesmo com aparelhos diferentes agora
  assert.equal(security.seatConflict({ userId: b, ip: '3.3.3.3', deviceId: 'dev-B' }, [{ userId: a, ip: '1.1.1.1', deviceId: 'dev-X' }]).reason, 'same_device');
  // mesmo IP agora
  security.recordSeen({ userId: c, ip: '9.9.9.9', deviceId: 'dev-C' });
  assert.equal(security.seatConflict({ userId: c, ip: '1.1.1.1', deviceId: 'dev-C' }, [{ userId: a, ip: '1.1.1.1', deviceId: 'dev-A' }]).reason, 'same_ip');
  process.env.SECURITY_SAME_IP = 'allow';
  assert.equal(security.seatConflict({ userId: c, ip: '1.1.1.1', deviceId: 'dev-C' }, [{ userId: a, ip: '1.1.1.1', deviceId: 'dev-A' }]), null);
  delete process.env.SECURITY_SAME_IP;
  // robôs e o próprio jogador não contam
  assert.equal(security.seatConflict({ userId: c, ip: '1.1.1.1', deviceId: 'x' }, [{ userId: 'bot-1', ip: '1.1.1.1' }, { userId: c, ip: '1.1.1.1' }]), null);
});

test('passagem de fichas: A perde quase tudo para B, B não devolve → alerta crítico', () => {
  const a = newUser(); const b = newUser(); const c = newUser();
  for (let h = 0; h < 25; h++) {
    // A perde 100 para B em cada mão (bb 20); C perde pouco e ganha pouco
    security.recordHandFlow({ bigBlind: 20, players: [
      { id: a, start: 1000, end: 900, totalBet: 100, folded: true },
      { id: b, start: 1000, end: 1100, totalBet: 100, folded: false },
      { id: c, start: 1000, end: 1000, totalBet: 0, folded: true },
    ] });
  }
  const al = alerts('chip_dumping');
  assert.equal(al.length, 1);
  assert.deepEqual(JSON.parse(al[0].users), [a, b]);
  assert.equal(al[0].severity, 'critical');
  const prof = security.userProfile(a);
  assert.equal(prof.topLossesTo[0].id, b);
  assert.equal(prof.flow.lost, 2500);
});

test('jogo equilibrado entre dois jogadores não gera alerta', () => {
  const a = newUser(); const b = newUser();
  for (let h = 0; h < 60; h++) {
    const aWins = h % 2 === 0;
    security.recordHandFlow({ bigBlind: 20, players: [
      { id: a, start: 2000, end: aWins ? 2200 : 1800, totalBet: 200, folded: !aWins },
      { id: b, start: 2000, end: aWins ? 1800 : 2200, totalBet: 200, folded: aWins },
    ] });
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM security_alerts WHERE kind = 'chip_dumping' AND users LIKE ?").get(`%${a}%`).n, 0);
});

test('desistir três vezes depois de pôr metade da pilha no pote gera alerta', () => {
  const a = newUser(); const b = newUser();
  for (let i = 0; i < 3; i++) {
    security.recordHandFlow({ bigBlind: 10, players: [
      { id: a, start: 1000, end: 400, totalBet: 600, folded: true },
      { id: b, start: 1000, end: 1600, totalBet: 600, folded: false },
    ] });
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM security_alerts WHERE kind = 'big_folds' AND users LIKE ?").get(`%${a}%`).n, 1);
});

test('ritmo de robô: decisões sempre no mesmo tempo geram alerta; ritmo humano não', () => {
  const bot = newUser(); const human = newUser();
  for (let i = 0; i < 200; i++) security.recordActionTiming(bot, 1000 + (i % 3));
  for (let i = 0; i < 200; i++) security.recordActionTiming(human, 800 + ((i * 7919) % 9000));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM security_alerts WHERE kind = 'bot_timing' AND users LIKE ?").get(`%${bot}%`).n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM security_alerts WHERE kind = 'bot_timing' AND users LIKE ?").get(`%${human}%`).n, 0);
});

test('alerta pode ser revisto e arquivado; um novo do mesmo par só abre depois de fechado', () => {
  const a = newUser(); const b = newUser();
  const id = security.raiseAlert({ kind: 'teste', users: [a, b], title: 'x' });
  assert.ok(id);
  assert.equal(security.raiseAlert({ kind: 'teste', users: [b, a], title: 'x' }), null);
  assert.equal(security.reviewAlert(id, 'dismissed', 'Dono', 'conferido').ok, true);
  assert.ok(security.raiseAlert({ kind: 'teste', users: [a, b], title: 'x' }));
  assert.equal(security.reviewAlert(id, 'apagado', 'Dono').error, 'invalid_status');
});

test('limites: diminuir vale na hora, aumentar só depois de 24 h', () => {
  const u = newUser();
  assert.equal(rg.setLimits(u, { buyDayCents: 5000 }).ok, true);
  assert.equal(rg.status(u).limits.buyDayCents, 5000);
  rg.setLimits(u, { buyDayCents: 20000 });
  assert.equal(rg.status(u).limits.buyDayCents, 5000);
  assert.equal(rg.status(u).pending.buyDayCents, 20000);
  rg.setLimits(u, { buyDayCents: 3000 });               // apertar de novo cancela o aumento pendente
  assert.equal(rg.status(u).limits.buyDayCents, 3000);
  assert.equal(rg.status(u).pending, null);
  rg.setLimits(u, { buyDayCents: null });                // tirar o limite também espera 24 h
  assert.equal(rg.status(u).limits.buyDayCents, 3000);
  db.prepare('UPDATE rg_limits SET pending_at = ? WHERE user_id = ?').run(Date.now() - 25 * 3600_000, u);
  assert.equal(rg.status(u).limits.buyDayCents, null);
  assert.equal(rg.setLimits(u, { lossDayChips: -5 }).error, 'invalid_limit');
  rg.setLimits(u, { realityMinutes: 30 }); rg.setLimits(u, { realityMinutes: 90 }); // lembrete muda na hora
  assert.equal(rg.status(u).realityMinutes, 90);
});

test('limite de compra e limite de perda são respeitados', async () => {
  const d = new LocalLedgerDriver(); pw.init({ env: ENV, driverOverride: d });
  const u = newUser();
  rg.setLimits(u, { buyDayCents: 1500, lossDayChips: 1500 });
  assert.equal(rg.canBuy(u, 1000).ok, true);
  const { payment } = pw.createPurchase(u, 'pkg-exemplo');       // R$ 10,00
  assert.equal(rg.canBuy(u, 1000).error, 'rg_buy_limit');         // 10 + 10 > 15
  const raw = Buffer.from(JSON.stringify({ type: 'payment.paid', eventId: `e-${u}`, providerRef: payment.providerRef, amountCents: payment.amountCents }));
  await processWebhook(raw, signBody(raw, ENV.PAYMENTS_WEBHOOK_SECRET));
  assert.equal(rg.canBuyIn(u, 1000).ok, true);
  assert.equal(await pw.buyIn({ userId: u, lobbyId: 'm1', amount: 1000 }), 'ok');
  pw.closeStake(u, 0); // perdeu tudo
  await sleep(20);
  assert.equal(rg.lostToday(u), 1000);
  assert.equal(rg.canBuyIn(u, 600).error, 'rg_loss_limit');
  assert.equal(rg.canBuyIn(u, 500).ok, true);
});

test('pausa e autoexclusão bloqueiam jogar e comprar, e não podem ser encurtadas', () => {
  const u = newUser();
  assert.equal(rg.canPlay(u).ok, true);
  assert.equal(rg.block(u, 'pause', '7d').ok, true);
  assert.equal(rg.canPlay(u).error, 'rg_blocked');
  assert.match(rg.canPlay(u).message, /pausa/);
  assert.equal(rg.canBuy(u, 100).error, 'rg_blocked');
  assert.equal(rg.block(u, 'pause', '1d').error, 'already_blocked');   // mais curta: recusada
  assert.equal(rg.block(u, 'exclusion', 'permanent').ok, true);        // mais longa: vale
  assert.equal(rg.block(u, 'pause', '30d').error, 'already_blocked');
  assert.equal(rg.status(u).block.kind, 'exclusion');
  assert.equal(rg.status(u).block.until, null);
  assert.ok(rg.activeBlocks().some((b) => b.userId === u));
  assert.equal(rg.block(u, 'pause', '2h').error, 'invalid_period');
});

test('limite de tempo por sessão', () => {
  const u = newUser();
  rg.setLimits(u, { sessionMinutes: 30 });
  assert.equal(rg.sessionExceeded(u, Date.now() - 10 * 60_000), null);
  assert.equal(rg.sessionExceeded(u, Date.now() - 31 * 60_000).error, 'rg_session_limit');
});

test('conferência: fechamento das fichas bate; diferença abre alerta crítico', async () => {
  const d = new LocalLedgerDriver(); pw.init({ env: ENV, driverOverride: d });
  db.prepare("DELETE FROM security_alerts WHERE kind = 'ledger_mismatch'").run();
  let rep = await monitor.runChecks({ driver: d });
  assert.equal(rep.checks.find((c) => c.name.startsWith('Fichas criadas')).ok, true, JSON.stringify(rep));
  assert.equal(rep.checks.find((c) => c.name.startsWith('Compras creditadas')).ok, true, JSON.stringify(rep));
  // fichas aparecem do nada no livro-razão (fora do jogo): a soma não fecha com as compras
  await d.post({ reference: 'fraude-1', postings: [{ source: 'world', destination: 'house:rake', asset: 'SMCHIP', amount: 777 }], metadata: {} });
  rep = await monitor.runChecks({ driver: d });
  assert.equal(rep.ok, false);
  assert.equal(alerts('ledger_mismatch').length, 1);
});
