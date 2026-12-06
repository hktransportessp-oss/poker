// Regras do jogo: potes laterais, empate, validação de ações e privacidade das cartas.
process.env.POKER_FAST_TEST = '1';
import test from 'node:test';
import assert from 'node:assert/strict';

const realLog = console.log;
console.log = () => {}; // o motor imprime muito
const { Game } = await import('../game/Game.js');
const { Player } = await import('../game/Player.js');
const { viewFor } = await import('../game/stateView.js');

const C = (s) => ({ rank: s.slice(0, -1), suit: s.slice(-1) });
const cards = (...l) => l.map(C);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function newGame(stacks, { sb = 10, bb = 20, mode = 'tournament' } = {}) {
  const g = new Game();
  g.smallBlind = sb; g.bigBlind = bb; g.minRaise = bb; g.mode = mode;
  g.players = stacks.map((chips, i) => {
    const p = new Player(`p${i}`, `P${i}`);
    p.isSpectator = false; p.ready = true; p.chips = chips;
    g.scores[p.id] = 0;
    return p;
  });
  return g;
}
const total = (g) => g.players.reduce((s, p) => s + p.chips, 0) + (g.handInProgress ? g.pot : 0);
const stop = (g) => { clearTimeout(g._nextHandTimer); g.paused = true; };

/** Monta a mão do zero: cartas fixas e baralho com o restante da mesa já definido. */
function startFixed(g, holes, board) {
  g.startHand();
  g.players.forEach((p, i) => { p.holeCards = cards(...holes[i]); });
  g.deck.cards = cards(...board).reverse(); // draw() tira do fim
}
async function untilDone(g, ms = 3000) {
  const t = Date.now();
  while ((g.handInProgress || g._allInResolving) && Date.now() - t < ms) await sleep(10);
  assert.equal(g.handInProgress, false, 'a mão deveria ter terminado');
}
function allInEveryone(g) {
  let guard = 20;
  while (g.handInProgress && g.waitingForAction && guard--) g.playerAction(g.currentPlayerIndex, 'allin');
}

test('all-in com potes laterais: cada pote vai para o melhor elegível e as fichas se conservam', async () => {
  const g = newGame([100, 300, 500]);
  const before = total(g);
  startFixed(g, [['A♠', 'A♥'], ['K♠', 'K♥'], ['7♦', '2♣']], ['3♣', '8♦', 'J♠', '4♥', '9♦']);
  allInEveryone(g);
  await untilDone(g);
  stop(g);
  const [a, b, c] = g.players.map((p) => p.chips);
  assert.equal(a, 300, 'P0 (melhor mão, 100) leva o pote principal 3x100');
  assert.equal(b, 400, 'P1 leva o pote lateral 2x200');
  assert.equal(c, 200, 'P2 recupera o excedente sem concorrente');
  assert.equal(a + b + c, before);
});

test('dinheiro de quem desistiu entra nos potes de baixo (pote principal do all-in curto)', async () => {
  // P0 all-in 50; P1 e P2 apostam; P2 desiste depois de pôr 100. P0 deve concorrer a 50+50+50 = 150.
  const g = newGame([50, 400, 400]);
  g.startHand();
  g.players.forEach((p, i) => { p.holeCards = cards(...[['A♠', 'A♥'], ['K♠', 'K♥'], ['Q♦', 'Q♣']][i]); });
  g.deck.cards = cards('3♣', '8♦', 'J♠', '4♥', '9♦').reverse();
  // estado montado diretamente: totalBet por jogador
  g.players[0].totalBet = 50;  g.players[0].isAllIn = true; g.players[0].chips = 0;
  g.players[1].totalBet = 300; g.players[1].chips = 100;
  g.players[2].totalBet = 100; g.players[2].chips = 300; g.players[2].folded = true;
  g.pot = 450;
  g.communityCards = cards('3♣', '8♦', 'J♠', '4♥', '9♦');
  g.currentRound = 'river';
  g.runShowdown();
  stop(g);
  assert.equal(g.players[0].chips, 150, 'P0 ganha 50 de cada um dos 3 (inclusive de quem desistiu)');
  assert.equal(g.players[1].chips, 100 + 300, 'P1 leva o resto');
  assert.equal(g.players[0].chips + g.players[1].chips + g.players[2].chips, 50 + 400 + 400 - 450 + 450);
});

test('empate: pote dividido igualmente e ficha ímpar para o primeiro à esquerda do dealer', async () => {
  const g = newGame([1000, 1000, 1000], { sb: 5, bb: 10 });
  g.startHand();
  g.players.forEach((p, i) => { p.holeCards = cards(...[['2♦', '3♣'], ['2♥', '3♠'], ['9♦', '8♣']][i]); });
  // mesa joga: sequência A-K-Q-J-10 (straight) para P0 e P1 empatarem; P2 também jogaria a mesa → três vias
  g.communityCards = cards('A♠', 'K♥', 'Q♦', 'J♣', '10♠');
  g.currentRound = 'river';
  const chipsBefore = g.players.map((p) => p.chips);
  g.players.forEach((p) => { p.totalBet = 100; });
  g.players[2].totalBet = 101; // pote 301: não divide por 3
  g.pot = 301;
  g.players.forEach((p, i) => { p.chips = 1000 - p.totalBet; });
  g.runShowdown();
  stop(g);
  const won = g.players.map((p, i) => p.chips - (1000 - p.totalBet));
  assert.equal(won.reduce((s, x) => s + x, 0), 301, 'todo o pote é distribuído');
  assert.deepEqual([...won].sort((x, y) => y - x), [101, 100, 100], 'só 1 ficha de diferença');
  void chipsBefore;
});

test('ações inválidas não mudam o estado nem geram fichas inválidas', async () => {
  const g = newGame([1000, 1000, 1000]);
  startFixed(g, [['A♠', 'A♥'], ['K♠', 'K♥'], ['7♦', '2♣']], ['3♣', '8♦', 'J♠', '4♥', '9♦']);
  const total0 = total(g);
  const turn = g.currentPlayerIndex;
  const other = g.players.find((p) => p.id !== turn).id;

  g.playerAction(other, 'raise', 100);              // fora da vez
  assert.equal(g.currentPlayerIndex, turn, 'jogar fora da vez é ignorado');

  for (const bad of [NaN, -50, Infinity, '1e9', null, undefined, {}, [], 1e30, 0.5]) {
    g.playerAction(turn, 'raise', bad);
    for (const p of g.players) assert.ok(Number.isFinite(p.chips) && p.chips >= 0, `fichas válidas após raise ${String(bad)}`);
    assert.ok(Number.isFinite(g.pot) && g.pot >= 0);
    if (g.currentPlayerIndex !== turn) break; // um valor aceito já avançou a vez; paramos para não mudar o roteiro
  }
  g.playerAction(g.currentPlayerIndex, 'hackear');
  g.playerAction(g.currentPlayerIndex, 'check');     // check com aposta pendente na frente do blind
  assert.equal(total(g), total0, 'fichas conservadas');
  stop(g);
});

test('espectador e jogador que desistiu não agem', async () => {
  const g = newGame([1000, 1000, 1000]);
  g.players[2].isSpectator = true;
  startFixed(g, [['A♠', 'A♥'], ['K♠', 'K♥'], ['7♦', '2♣']], ['3♣', '8♦', 'J♠', '4♥', '9♦']);
  const before = JSON.stringify(g.players.map((p) => [p.chips, p.currentBet]));
  g.playerAction('p2', 'allin');
  assert.equal(JSON.stringify(g.players.map((p) => [p.chips, p.currentBet])), before);
  stop(g);
});

test('privacidade: cada jogador só vê as próprias cartas até o showdown', async () => {
  const g = newGame([1000, 1000, 1000]);
  startFixed(g, [['A♠', 'A♥'], ['K♠', 'K♥'], ['7♦', '2♣']], ['3♣', '8♦', 'J♠', '4♥', '9♦']);
  const st = g.getState();
  const v0 = viewFor(st, 'p0');
  assert.deepEqual(v0.players[0].holeCards, cards('A♠', 'A♥'));
  for (const i of [1, 2]) assert.ok(v0.players[i].holeCards.every((c) => c.rank === '?' && c.suit === '?'), 'cartas alheias escondidas');
  const spectator = viewFor(st, 'alguem-de-fora');
  assert.ok(spectator.players.every((p) => p.holeCards.every((c) => c.rank === '?')), 'espectador não vê nenhuma');
  assert.ok(!JSON.stringify(spectator).includes('K♠'), 'nenhuma carta alheia no JSON enviado');
  stop(g);
});

test('privacidade: vitória por desistência não revela as cartas do vencedor', async () => {
  const g = newGame([1000, 1000, 1000]);
  startFixed(g, [['A♠', 'A♥'], ['K♠', 'K♥'], ['7♦', '2♣']], ['3♣', '8♦', 'J♠', '4♥', '9♦']);
  while (g.handInProgress) g.playerAction(g.currentPlayerIndex, 'fold');
  stop(g);
  const win = g.getState().winner;
  assert.ok(win, 'há vencedor');
  const winnerName = win.players[0].name;
  const other = g.players.find((p) => p.name !== winnerName).id;
  const view = viewFor(g.getState(), other);
  assert.ok(view.winner.players[0].cards.every((c) => c.rank === '?'), 'cartas do vencedor ficam escondidas');
  const self = viewFor(g.getState(), g.players.find((p) => p.name === winnerName).id);
  assert.ok(self.winner.players[0].cards.every((c) => c.rank !== '?'), 'o próprio vencedor vê as suas');
});

test('privacidade: após o showdown as cartas reveladas ficam visíveis a todos', async () => {
  const g = newGame([100, 100]);
  startFixed(g, [['A♠', 'A♥'], ['K♠', 'K♥']], ['3♣', '8♦', 'J♠', '4♥', '9♦']);
  allInEveryone(g);
  await untilDone(g);
  stop(g);
  const v = viewFor(g.getState(), 'estranho');
  assert.ok(v.players.every((p) => p.holeCards.every((c) => c.rank !== '?')), 'showdown mostra as mãos');
});

console.log = realLog;
