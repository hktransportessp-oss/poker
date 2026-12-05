// Torneio: inscrição, horário de início, níveis de blinds, eliminações e classificação final.
process.env.POKER_FAST_TEST = '1';
import test from 'node:test';
import assert from 'node:assert/strict';

const realLog = console.log; console.log = () => {};
const { Game } = await import('../game/Game.js');
const { Player } = await import('../game/Player.js');
const { Tournament, buildBlindLevels } = await import('../game/Tournament.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const C = (s) => ({ rank: s.slice(0, -1), suit: s.slice(-1) });

function mk(stacks, tOpts = {}) {
  const clock = { t: 1_000_000 };
  const g = new Game();
  g.mode = 'tournament';
  g.smallBlind = 10; g.bigBlind = 20; g.minRaise = 20; g.startingChips = 1000;
  g.tournament = new Tournament({ levelMinutes: 1, baseSmallBlind: 10, now: () => clock.t, ...tOpts });
  g.players = stacks.map((chips, i) => {
    const p = new Player(`p${i}`, `P${i}`); p.isSpectator = false; p.ready = false; p.chips = chips; g.scores[p.id] = 0; return p;
  });
  return { g, clock };
}
const stop = (g) => { clearTimeout(g._nextHandTimer); g.paused = true; };

test('níveis de blinds crescem e não repetem', () => {
  const lv = buildBlindLevels(10);
  assert.deepEqual(lv.slice(0, 4), [{ smallBlind: 10, bigBlind: 20 }, { smallBlind: 15, bigBlind: 30 }, { smallBlind: 25, bigBlind: 50 }, { smallBlind: 40, bigBlind: 80 }]);
  for (let i = 1; i < lv.length; i++) assert.ok(lv[i].smallBlind > lv[i - 1].smallBlind);
});

test('inscrição: com horário marcado, "todos prontos" não começa antes da hora', () => {
  const { g, clock } = mk([1000, 1000, 1000], { startAt: 1_000_000 + 600_000 });
  g.players.forEach((p) => { p.ready = true; });
  g.toggleReady('p0'); g.toggleReady('p0'); // alterna e volta a pronto
  assert.equal(g.handInProgress, false);
  assert.equal(g.tournament.status, 'registration');
  assert.equal(g.tournament.shouldAutoStart(g), false);
  clock.t += 600_001;
  assert.equal(g.tournament.shouldAutoStart(g), true, 'na hora marcada, com 2+ inscritos, começa');
  g.firstHandStarted = true; g.startHand(); stop(g);
  assert.equal(g.tournament.status, 'running');
  assert.equal(g.handInProgress, true);
});

test('depois de iniciado, novas inscrições são recusadas', () => {
  const { g } = mk([1000, 1000]);
  const late = new Player('late', 'Atrasado'); late.isSpectator = true; g.players.push(late); g.scores.late = 0;
  assert.equal(g.startTournament().success, true);
  stop(g);
  const r = g.sitIn('late');
  assert.equal(r.success, false);
  assert.match(r.message, /inscrições/i);
});

test('início manual exige pelo menos 2 inscritos', () => {
  const { g } = mk([1000]);
  assert.equal(g.startTournament().success, false);
});

test('relógio: sobe de nível a cada período e os blinds valem na mão seguinte', () => {
  const { g, clock } = mk([1000, 1000]);
  g.startTournament(); stop(g);
  assert.equal(g.tournament.blinds.smallBlind, 10);
  clock.t += 60_000;
  assert.equal(g.tournament.tick(g), true);
  assert.equal(g.tournament.level, 1);
  assert.equal(g.bigBlind, 30, 'nível 2: blinds 15/30');
  clock.t += 120_000; // dois níveis de uma vez (servidor ficou parado)
  g.tournament.tick(g);
  assert.equal(g.tournament.level, 3);
  assert.equal(g.tournament.view(g).next.smallBlind > g.tournament.blinds.smallBlind, true);
});

test('eliminações geram classificação final e campeão; sem novas mãos depois', async () => {
  const { g } = mk([500, 300, 100]);
  g.startTournament();
  const holes = [['A♠', 'A♥'], ['K♠', 'K♥'], ['7♦', '2♣']];
  g.players.forEach((p, i) => { p.holeCards = holes[i].map(C); });
  g.deck.cards = ['3♣', '8♦', 'J♠', '4♥', '9♦'].map(C).reverse();
  let guard = 20;
  while (g.handInProgress && g.waitingForAction && guard--) g.playerAction(g.currentPlayerIndex, 'allin');
  const t0 = Date.now();
  while ((g.handInProgress || g._allInResolving) && Date.now() - t0 < 3000) await sleep(10);
  stop(g);
  const st = g.tournament.view(g);
  assert.equal(st.status, 'finished');
  assert.deepEqual(st.standings.map((s) => [s.place, s.name]), [[1, 'P0'], [2, 'P1'], [3, 'P2']]);
  assert.equal(g.players.find((p) => p.name === 'P0').chips, 900, 'fichas conservadas (500+300+100)');
  g.paused = false; g.startHand();
  assert.equal(g.handInProgress, false, 'torneio encerrado não inicia mãos');
});

test('sair da mesa durante o torneio elimina o jogador na pior posição livre', () => {
  const { g } = mk([1000, 1000, 1000]);
  g.startTournament(); stop(g);
  g.removePlayer('p1');
  assert.deepEqual(g.tournament.standings.map((s) => [s.place, s.name]), [[3, 'P1']]);
  g.removePlayer('p2');
  assert.equal(g.tournament.status, 'finished');
  assert.deepEqual(g.tournament.standings.map((s) => [s.place, s.name]), [[1, 'P0'], [2, 'P2'], [3, 'P1']]);
});

test('reiniciar a mesa reabre as inscrições', () => {
  const { g } = mk([1000, 1000]);
  g.startTournament(); stop(g);
  g.resetLobby();
  assert.equal(g.tournament.status, 'registration');
  assert.deepEqual(g.tournament.standings, []);
});

console.log = realLog;
