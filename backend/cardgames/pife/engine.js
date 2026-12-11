// backend/cardgames/pife/engine.js — Pife 1×1 sem curinga (motor puro).
//
// Regras: Jogos do Rei (combinações e batida) e Cacheta League (formato 1×1). Implementação própria do Submundo;
// a estrutura de turno consultou https://github.com/cgomesu/Pife (sem licença: nada foi copiado).
//   - Dois baralhos de 52 cartas (104), cada carta física com id próprio; 9 cartas por jogador; descarte começa vazio.
//   - Turno: compra do monte ou do topo do descarte; depois descarta ou bate.
//   - Trinca: mesmo valor com exatamente 3 naipes diferentes, de 3 a 5 cartas (4.ª e 5.ª repetem naipe dos três).
//   - Sequência: 3 ou mais do mesmo naipe em ordem, sem carta repetida; A-2-3 e Q-K-A valem; K-A-2 não.
//   - Batida: só na própria vez, depois de comprar: 10 cartas em jogos sem descartar, ou 9 em jogos descartando a 10.ª.
//     A primeira batida válida vence. Cada carta entra em um só jogo; o servidor confere a mão inteira.
//   - Monte acabou: as cartas do descarte (menos a do topo) são embaralhadas e viram o novo monte.
//   - Escolha do Submundo: não pode descartar a carta que acabou de pegar do descarte; partida com mais de 400 turnos
//     termina empatada (entradas devolvidas).
import crypto from 'node:crypto';

export const SUITS = ['P', 'C', 'E', 'O'];
export const HAND_SIZE = 9;
export const MAX_TURNS = 400;
const err = (code) => ({ error: code });

export function shuffle(arr, rng = crypto.randomInt) {
  for (let i = arr.length - 1; i > 0; i--) { const j = rng(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

export function createDecks(rng = crypto.randomInt) {
  const cards = [];
  for (let d = 0; d < 2; d++) for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) cards.push({ rank, suit });
  // id próprio para cada carta física (as duas 7♥ são cartas diferentes) e que não revela a carta
  const used = new Set();
  for (const c of cards) {
    let id;
    do { id = 'p' + rng(2 ** 31).toString(36); } while (used.has(id));
    used.add(id); c.id = id;
  }
  return cards;
}

/** Trinca: mesmo valor, exatamente 3 naipes diferentes, 3 a 5 cartas (Jogos do Rei). */
export function isTrinca(cards) {
  if (cards.length < 3 || cards.length > 5) return false;
  if (!cards.every((c) => c.rank === cards[0].rank)) return false;
  return new Set(cards.map((c) => c.suit)).size === 3;
}

/** Sequência: mesmo naipe, consecutivas, sem repetir valor; Ás vale 1 (A-2-3) ou 14 (Q-K-A), nunca os dois. */
export function isSequence(cards) {
  if (cards.length < 3) return false;
  if (!cards.every((c) => c.suit === cards[0].suit)) return false;
  const ranks = cards.map((c) => c.rank);
  if (new Set(ranks).size !== ranks.length) return false;
  const consecutive = (rs) => { const s = [...rs].sort((a, b) => a - b); return s.every((r, i) => i === 0 || r === s[i - 1] + 1); };
  if (consecutive(ranks)) return true;
  if (ranks.includes(1)) return consecutive(ranks.map((r) => (r === 1 ? 14 : r)));
  return false;
}

export const isGroup = (cards) => isTrinca(cards) || isSequence(cards);

/**
 * Confere uma batida: groups = listas de ids. Todos os ids na mão, nenhum repetido, cada grupo válido,
 * e os grupos cobrem exatamente as cartas que ficam (9 com descarte, 10 sem).
 */
export function validateKnock(hand, groups, discardId = null) {
  if (!Array.isArray(groups) || groups.length === 0) return err('no_groups');
  const byId = new Map(hand.map((c) => [c.id, c]));
  if (discardId !== null && !byId.has(discardId)) return err('card_not_in_hand');
  const seen = new Set();
  for (const grp of groups) {
    if (!Array.isArray(grp)) return err('invalid_group');
    const cards = [];
    for (const id of grp) {
      if (!byId.has(id) || id === discardId) return err('card_not_in_hand');
      if (seen.has(id)) return err('card_reused');
      seen.add(id); cards.push(byId.get(id));
    }
    if (!isGroup(cards)) return err('invalid_group');
  }
  const need = hand.length - (discardId !== null ? 1 : 0);
  if (seen.size !== need) return err('cards_left_over');
  return { ok: true };
}

/** Procura uma batida possível (ajuda do botão "Bater"). Devolve { groups, discardId } ou null. */
export function findKnock(hand) {
  const tryCover = (cards) => {
    if (cards.length === 0) return [];
    const [first, ...rest] = cards;
    // todos os grupos que contêm a primeira carta, de 3 a 6 cartas
    const combos = (pool, k, start = 0, acc = []) => {
      if (acc.length === k) return [acc];
      const out = [];
      for (let i = start; i < pool.length; i++) out.push(...combos(pool, k, i + 1, [...acc, pool[i]]));
      return out;
    };
    for (let k = 2; k <= Math.min(5, rest.length); k++) {
      for (const others of combos(rest, k)) {
        const grp = [first, ...others];
        if (!isGroup(grp)) continue;
        const left = rest.filter((c) => !others.includes(c));
        const sub = tryCover(left);
        if (sub) return [grp.map((c) => c.id), ...sub];
      }
    }
    return null;
  };
  const all = tryCover(hand);
  if (all) return { groups: all, discardId: null };
  for (const d of hand) {
    const g = tryCover(hand.filter((c) => c !== d));
    if (g) return { groups: g, discardId: d.id };
  }
  return null;
}

// ---------------------------------------------------------------- partida

export function createPife({ players, rng = crypto.randomInt, first = 0, deck = null }) {
  if (!Array.isArray(players) || players.length !== 2) throw new Error('Pife 1×1 precisa de 2 jogadores');
  const stock = deck ? deck.map((c) => ({ ...c })) : shuffle(createDecks(rng), rng);
  const hands = { 0: [], 1: [] };
  for (let r = 0; r < HAND_SIZE; r++) for (let i = 0; i < 2; i++) hands[(first + i) % 2].push(stock.pop());
  return {
    game: 'pife', players: [...players], rng, hands, stock, discard: [], turn: first, phase: 'draw',
    turns: 0, takenFromDiscard: null, winner: null, knock: null, ended: null, recycles: 0, log: [],
  };
}

export function draw(g, seat, from) {
  if (g.phase !== 'draw') return err(g.phase === 'over' ? 'over' : 'already_drew');
  if (g.turn !== seat) return err('not_your_turn');
  if (from === 'discard') {
    if (!g.discard.length) return err('discard_empty');
    const c = g.discard.pop();
    g.hands[seat].push(c); g.takenFromDiscard = c.id;
    g.log.push({ seat, action: 'draw_discard', card: { rank: c.rank, suit: c.suit } });
  } else if (from === 'stock') {
    if (!g.stock.length) recycle(g);
    if (!g.stock.length) return err('no_cards');
    g.hands[seat].push(g.stock.pop()); g.takenFromDiscard = null;
    g.log.push({ seat, action: 'draw_stock' });
  } else return err('invalid_source');
  g.phase = 'discard';
  return { ok: true };
}

/** Monte acabou: o descarte vira monte, menos a carta do topo, que continua à vista. */
export function recycle(g) {
  if (g.discard.length <= 1) return;
  const top = g.discard.pop();
  g.stock = shuffle(g.discard, g.rng);
  g.discard = [top];
  g.recycles += 1;
}

export function discard(g, seat, cardId) {
  if (g.phase !== 'discard') return err('draw_first');
  if (g.turn !== seat) return err('not_your_turn');
  if (cardId === g.takenFromDiscard) return err('cannot_discard_taken');
  const i = g.hands[seat].findIndex((c) => c.id === cardId);
  if (i < 0) return err('card_not_in_hand');
  const [c] = g.hands[seat].splice(i, 1);
  g.discard.push(c);
  g.log.push({ seat, action: 'discard', card: { rank: c.rank, suit: c.suit } });
  g.turns += 1; g.takenFromDiscard = null;
  if (g.turns >= MAX_TURNS) { g.phase = 'over'; g.ended = 'draw_limit'; return { ok: true, over: true, draw: true }; }
  g.turn = 1 - seat; g.phase = 'draw';
  return { ok: true };
}

/** Bater: só na própria vez, depois de comprar (10 cartas na mão). */
export function knock(g, seat, groups, discardId = null) {
  if (g.turn !== seat) return err('not_your_turn');
  if (g.phase !== 'discard') return err(g.phase === 'over' ? 'over' : 'draw_first');
  if (discardId !== null && discardId === g.takenFromDiscard) return err('cannot_discard_taken');
  const v = validateKnock(g.hands[seat], groups, discardId);
  if (v.error) return v;
  if (discardId !== null) {
    const i = g.hands[seat].findIndex((c) => c.id === discardId);
    g.discard.push(g.hands[seat].splice(i, 1)[0]);
  }
  g.winner = seat; g.phase = 'over'; g.ended = 'knock';
  const byId = new Map(g.hands[seat].map((c) => [c.id, c]));
  g.knock = groups.map((grp) => grp.map((id) => { const c = byId.get(id); return { rank: c.rank, suit: c.suit }; }));
  return { ok: true, over: true, winner: seat };
}

export function forfeit(g, seat) {
  if (g.phase === 'over') return err('over');
  g.winner = 1 - seat; g.phase = 'over'; g.ended = 'forfeit';
  return { ok: true, over: true, winner: g.winner };
}

/** Tempo esgotado: compra do monte; no descarte, joga fora a carta comprada (ou a primeira permitida). */
export function autoAct(g) {
  const seat = g.turn;
  if (g.phase === 'draw') return { seat, res: draw(g, seat, 'stock') };
  if (g.phase === 'discard') {
    const h = g.hands[seat];
    const c = [...h].reverse().find((x) => x.id !== g.takenFromDiscard);
    return { seat, res: discard(g, seat, c.id) };
  }
  return null;
}

const pub = (c) => ({ id: c.id, rank: c.rank, suit: c.suit });

export function viewFor(g, seat) {
  const top = g.discard.at(-1);
  return {
    game: 'pife', phase: g.phase, turn: g.turn, mySeat: seat, turns: g.turns, maxTurns: MAX_TURNS,
    myHand: seat === null ? [] : g.hands[seat].map(pub),
    handCounts: [g.hands[0].length, g.hands[1].length],
    stockCount: g.stock.length, discardCount: g.discard.length,
    discardTop: top ? { rank: top.rank, suit: top.suit } : null,
    takenFromDiscard: seat === g.turn ? g.takenFromDiscard : null,
    winner: g.winner, ended: g.ended, knock: g.knock,
    lastActions: g.log.slice(-6),
  };
}
