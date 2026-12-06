// Bots: estratégia (legalidade e sigilo das cartas) e cancelamento de ações agendadas. Sem servidor, sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.POKER_FAST_TEST = '1';
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-botunit-')), 'poker.db');
const { decide, buildView, preflopStrength } = await import('../bots/strategy.js');
const { Game } = await import('../game/Game.js');
const { Player } = await import('../game/Player.js');
const { LobbyManager } = await import('../LobbyManager.js');
const { BotManager } = await import('../bots/BotManager.js');
const { seatedBot } = await import('../bots/policy.js');

// gerador pseudo-aleatório com semente (repetível)
const lcg = (seed) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const SUITS = ['♠', '♥', '♦', '♣'], RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const deck = () => RANKS.flatMap((rank) => SUITS.map((suit) => ({ rank, suit })));

test('estratégia: toda decisão é legal para o motor, em milhares de situações', () => {
  const rnd = lcg(42);
  const pick = (n) => Math.floor(rnd() * n);
  for (let i = 0; i < 4000; i++) {
    const d = deck().sort(() => rnd() - 0.5);
    const boardN = [0, 3, 4, 5][pick(4)];
    const bigBlind = 20, chips = 20 + pick(5000), toCall = pick(3) === 0 ? 0 : Math.min(chips, 20 + pick(1500));
    const view = { hole: d.slice(0, 2), board: d.slice(2, 2 + boardN), round: 'x', pot: 30 + pick(4000), toCall, chips, myBet: 0, currentBet: toCall, minRaise: bigBlind * (1 + pick(3)), bigBlind, opponents: [] };
    const r = decide(view, rnd);
    assert.ok(r.legal.includes(r.action), `${r.action} fora das jogadas legais ${r.legal}`);
    if (toCall === 0) assert.ok(['check', 'raise', 'allin'].includes(r.action));
    else assert.ok(['fold', 'call', 'raise', 'allin'].includes(r.action));
    if (r.action === 'raise') {
      assert.ok(Number.isInteger(r.amount) && r.amount >= view.minRaise, 'aumento abaixo do mínimo');
      assert.ok(r.amount < chips - toCall, 'aumento que consome toda a pilha deve ser all-in');
    }
  }
});

test('estratégia: mão forte vale mais que mão fraca antes do flop', () => {
  const c = (rank, suit = '♠') => ({ rank, suit });
  assert.ok(preflopStrength([c('A'), c('A', '♥')]) > preflopStrength([c('K'), c('Q', '♥')]));
  assert.ok(preflopStrength([c('K'), c('Q')]) > preflopStrength([c('7'), c('2', '♥')]));
});

test('sigilo: o bot só recebe as próprias cartas e dados públicos; as do humano nunca entram na visão', () => {
  const g = new Game();
  const bot = new Player('bot-1', 'Bot Teste'); bot.isBot = true; bot.isSpectator = false; bot.chips = 500;
  const hum = new Player('u1', 'Ana'); hum.isSpectator = false; hum.chips = 500;
  g.players.push(bot, hum);
  g.startHand();
  const secret = hum.holeCards.map((c) => `${c.rank}${c.suit}`);
  const view = buildView(g, bot.id);
  const text = JSON.stringify(view);
  assert.deepEqual(view.hole.map((c) => `${c.rank}${c.suit}`), bot.holeCards.map((c) => `${c.rank}${c.suit}`));
  for (const card of hum.holeCards) assert.ok(!text.includes(JSON.stringify({ rank: card.rank, suit: card.suit })), `carta do humano vazou: ${secret}`);
  assert.deepEqual(Object.keys(view.opponents[0]).sort(), ['allIn', 'bet', 'chips', 'folded'], 'oponente só com dados públicos');
  assert.equal(view.opponents.length, 1);
});

/** Mesa de treino em memória, com BotManager de verdade e um "applyAction" que só conta as jogadas. */
function training() {
  const lm = new LobbyManager();
  const lobbyId = lm.createLobby('admin', { roomId: 'r', name: 'T', mode: 'cash', maxPlayers: 2, minBuyIn: 500, maxBuyIn: 500, allowBots: true });
  const lobby = lm.getLobby(lobbyId); lobby.official = 'oficial-1';
  lm.joinLobby(lobbyId, 'u1', 'Ana');
  const calls = [];
  const bm = new BotManager({
    lobbyManager: lm, rng: lcg(7),
    applyAction: (id, pid, name, action, amount) => { calls.push({ id, pid, action }); lobby.game.playerAction(pid, action, amount); },
    broadcastGameState() {}, broadcastLobbyList() {}, say() {}, notifyUser() {},
  });
  lm.onRemove = (id) => bm.cancel(id);
  const game = lobby.game;
  bm.service(lobbyId, lobby);                       // mesa vazia: define o modo treino (o servidor faz isso a cada ciclo)
  game.sitIn('u1'); game.players.find((p) => p.id === 'u1').chips = 500;
  return { lm, lobbyId, lobby, game, bm, calls };
}
const waitUntil = async (fn, ms = 2000) => { const s = Date.now(); while (Date.now() - s < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; };

test('ação agendada é cancelada quando o turno muda', async () => {
  const { lobbyId, lobby, game, bm, calls } = training();
  bm.service(lobbyId, lobby);                       // entre mãos: o bot senta
  assert.ok(seatedBot(game));
  game.toggleReady('u1');                           // mão começa
  assert.ok(game.handInProgress);
  // deixa a vez com o bot: se começou com o humano, ele paga/passa
  if (game.currentPlayerIndex === 'u1') { const me = game.players.find((p) => p.id === 'u1'); game.playerAction('u1', game.currentBet - me.currentBet > 0 ? 'call' : 'check'); }
  assert.equal(game.currentPlayerIndex, seatedBot(game).id);
  bm.service(lobbyId, lobby);
  assert.ok(bm.pending.has(lobbyId), 'jogada do bot agendada');
  game.removePlayer('u1');                          // o turno deixa de ser do bot (a mão acaba)
  bm.service(lobbyId, lobby);
  assert.equal(bm.pending.has(lobbyId), false, 'agendamento cancelado');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(calls.length, 0, 'nenhuma jogada velha foi executada');
});

test('ação agendada é cancelada quando a mesa fecha', async () => {
  const { lm, lobbyId, lobby, game, bm, calls } = training();
  bm.service(lobbyId, lobby);
  game.toggleReady('u1');
  if (game.currentPlayerIndex === 'u1') { const me = game.players.find((p) => p.id === 'u1'); game.playerAction('u1', game.currentBet - me.currentBet > 0 ? 'call' : 'check'); }
  bm.service(lobbyId, lobby);
  assert.ok(bm.pending.has(lobbyId));
  lm.removeLobby(lobbyId);                          // mesa fechou
  assert.equal(bm.pending.has(lobbyId), false);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(calls.length, 0);
});

test('o bot joga a vez dele pelo motor e a mão avança', async () => {
  const { lobbyId, lobby, game, bm, calls } = training();
  bm.service(lobbyId, lobby);
  game.toggleReady('u1');
  const bot = seatedBot(game);
  const humanActs = () => { const me = game.players.find((p) => p.id === 'u1'); game.playerAction('u1', game.currentBet - me.currentBet > 0 ? 'call' : 'check'); };
  let guard = 0;
  while (game.handInProgress && guard++ < 400) {
    if (game.currentPlayerIndex === 'u1') humanActs(); else bm.service(lobbyId, lobby);
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(game.handInProgress, false, 'a mão terminou');
  assert.ok(calls.length >= 1 && calls.every((c) => c.pid === bot.id), 'só o bot agiu pelo caminho dele');
  assert.equal(game.players.filter((p) => !p.isSpectator).reduce((a, p) => a + p.chips, 0), 1000, 'fichas conservadas');
});
