// backend/cardgames/truco/engine.js — Truco Paulista 2×2 e Truco Mineiro 2×2 (motor puro, sem rede nem carteira).
//
// Força das cartas e manilhas adaptadas de "Truco Brasil" (https://github.com/robertohbr1/Truco, commit 5881722),
// de Roberto Hahn Brum, licença MIT — aviso completo em backend/cardgames/THIRD_PARTY_NOTICES.md.
// Correções em relação ao original: A♠ (espadilha) no Mineiro em vez de 7♠; quem corre do Seis dá 3 pontos a quem
// pediu o Seis; pedido de truco só na vez; carta coberta validada no servidor e escondida dos outros; Mão de 11 e Mão de
// Ferro (Paulista) e Mão de 10 (Mineiro) com decisão da dupla.
//
// Regulamentos: Paulista — regulamento de Truco Paulista da UFFS (arts. 3 a 5); Mineiro — Coopsportes 2026, seção
// Truco (itens 5 a 7). O que os regulamentos não dizem está marcado "Escolha do Submundo" e documentado em
// docs/TRUCO_E_PIFE.md.
import crypto from 'node:crypto';

export const SUITS = ['P', 'C', 'E', 'O']; // Paus ♣, Copas ♥, Espadas ♠, Ouros ♦
export const SUIT_RANK = { P: 4, C: 3, E: 2, O: 1 }; // força do naipe da manilha no Paulista (art. 4 §2)
// Baralho de 40 cartas, sem 8, 9, 10 e curingas (art. 3 §2). Ordem de força (art. 3 §5): 4 < 5 < 6 < 7 < Q < J < K < A < 2 < 3
export const BASE_VALUES = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
// Mineiro: manilhas fixas 4♣ > 7♥ > A♠ > 7♦ (Coopsportes, item 5)
export const MINEIRO_MANILHAS = { '4P': 104, '7C': 103, 'AE': 102, '7O': 101 };

export const VARIANTS = {
  paulista: {
    id: 'paulista', target: 12, base: 1,
    // Truco 3, Seis 6, Nove 9, Doze 12 (art. 4 §6 a §9)
    ladder: [1, 3, 6, 9, 12], names: { 3: 'Truco', 6: 'Seis', 9: 'Nove', 12: 'Doze' },
    special: 11, specialValue: 3, specialRefuse: 1, specialShowsPartner: true, bothSpecial: 'ferro',
  },
  mineiro: {
    id: 'mineiro', target: 12, base: 2,
    // 2 tentos; Truco 4; Seis (retruco) 8; Doze (último pedido) vale a partida (Coopsportes, itens 6 a 6.3)
    ladder: [2, 4, 8, 'match'], names: { 4: 'Truco', 8: 'Seis', match: 'Doze' },
    special: 10, specialValue: 4, specialRefuse: 2, specialShowsPartner: false, bothSpecial: 'dez',
  },
};

export const manilhaValueForVira = (viraValue) => BASE_VALUES[(BASE_VALUES.indexOf(viraValue) + 1) % BASE_VALUES.length];

/** Força absoluta da carta (maior vence). Carta coberta não vale nada (art. 4 §12). */
export function cardPower(card, variant, vira, covered = false) {
  if (covered) return -1;
  if (variant === 'mineiro') {
    const m = MINEIRO_MANILHAS[card.value + card.suit];
    if (m) return m;
    return BASE_VALUES.indexOf(card.value) + 1;
  }
  if (vira && card.value === manilhaValueForVira(vira.value)) return 100 + SUIT_RANK[card.suit];
  return BASE_VALUES.indexOf(card.value) + 1;
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) for (const value of BASE_VALUES) deck.push({ value, suit });
  return deck;
}

export function shuffle(arr, rng = crypto.randomInt) {
  for (let i = arr.length - 1; i > 0; i--) { const j = rng(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

const team = (seat) => seat % 2;
const other = (t) => 1 - t;
const nextSeat = (s) => (s + 1) % 4;
const err = (code) => ({ error: code });

/**
 * Cria a partida. players = 4 ids na ordem dos lugares (0 e 2 formam a dupla A; 1 e 3 a dupla B).
 * opts.deal(handNumber) → { cards: {seat: [4×3 cartas]}, vira } permite mãos fixas nos testes.
 */
export function createTruco({ variant = 'paulista', players, rng = crypto.randomInt, firstDealer = 0, deal = null }) {
  if (!VARIANTS[variant]) throw new Error('variante inválida');
  if (!Array.isArray(players) || players.length !== 4) throw new Error('Truco 2×2 precisa de 4 jogadores');
  const cfg = VARIANTS[variant];
  const g = {
    variant, cfg, players: [...players], rng, dealFn: deal,
    score: [0, 0], dealer: firstDealer, handNumber: 0, phase: 'idle', winnerTeam: null, history: [],
  };
  startHand(g);
  return g;
}

function newId(rng) { return 'c' + rng(1e9).toString(36) + rng(1e9).toString(36); }

export function startHand(g) {
  if (g.phase === 'matchOver') return;
  g.handNumber += 1;
  if (g.handNumber > 1) g.dealer = nextSeat(g.dealer);
  const first = nextSeat(g.dealer); // quem está à direita do carteador começa (escolha do Submundo: sentido dos lugares)
  let cards; let vira = null;
  if (g.dealFn) ({ cards, vira } = g.dealFn(g.handNumber));
  else {
    const deck = shuffle(createDeck(), g.rng);
    cards = {};
    for (let i = 0; i < 4; i++) cards[(first + i) % 4] = [];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) cards[(first + i) % 4].push(deck.pop());
    if (g.variant === 'paulista') vira = deck.pop();
  }
  // Cada carta física da mão recebe um id aleatório: o id não revela a carta
  const hands = {};
  for (let s = 0; s < 4; s++) hands[s] = cards[s].map((c) => ({ ...c, id: newId(g.rng) }));
  const cfg = g.cfg;
  const atSpecial = [0, 1].map((t) => g.score[t] >= cfg.special);
  let special = null;
  if (atSpecial[0] && atSpecial[1]) special = cfg.bothSpecial; // 'ferro' (Paulista 11×11) ou 'dez' (Mineiro 10×10)
  else if (atSpecial[0] || atSpecial[1]) special = 'decide';
  g.hand = {
    first, vira, hands, vazas: [], current: [], turn: first, opener: first,
    value: cfg.base, ladderIdx: 0, canRaiseTeam: null, pending: null,
    special, specialTeam: special === 'decide' ? (atSpecial[0] ? 0 : 1) : null, votes: {},
    trucoAllowed: special === null, result: null,
  };
  if (special === 'decide') g.phase = 'decide';
  else {
    g.phase = 'play';
    if (special === 'ferro') g.hand.value = 1; // Mão de Ferro: quem vencer a mão vence a partida (art. 4 §11)
    if (special === 'dez') g.hand.value = cfg.specialValue; // Escolha do Submundo: 10×10 vale 4, sem truco
  }
  return g;
}

// ---------------------------------------------------------------- decisão da Mão de 11 / Mão de 10

/** Cada integrante da dupla vota. Joga se os dois votarem "jogar"; um "correr" encerra (escolha do Submundo). */
export function decide(g, seat, choice) {
  const h = g.hand;
  if (g.phase !== 'decide') return err('not_deciding');
  if (team(seat) !== h.specialTeam) return err('not_your_team');
  if (!['play', 'run'].includes(choice)) return err('invalid_choice');
  if (h.votes[seat]) return err('already_voted');
  h.votes[seat] = choice;
  if (choice === 'run') {
    // Correr da Mão de 11 dá 1 ponto aos adversários (art. 4 §10); da Mão de 10, 2 tentos (escolha do Submundo)
    return endHand(g, other(h.specialTeam), g.cfg.specialRefuse, 'ran_special');
  }
  const mates = [h.specialTeam, h.specialTeam + 2];
  if (mates.every((s) => h.votes[s] === 'play')) {
    h.value = g.cfg.specialValue; // 3 no Paulista (art. 4 §10), 4 no Mineiro (item 7.1)
    g.phase = 'play';
  }
  return { ok: true };
}

// ---------------------------------------------------------------- truco e aumentos

const nextValue = (g) => g.cfg.ladder[g.hand.ladderIdx + 1];

/** Pedir Truco (ou o próximo aumento) — só na própria vez e com a mão em jogo (art. 4 §6). */
export function askRaise(g, seat) {
  const h = g.hand;
  if (g.phase !== 'play') return err('not_playing');
  if (h.turn !== seat) return err('not_your_turn');
  if (!h.trucoAllowed) return err('truco_blocked');
  if (h.canRaiseTeam !== null && h.canRaiseTeam !== team(seat)) return err('not_your_raise');
  const to = nextValue(g);
  if (to === undefined) return err('max_value');
  h.pending = { fromTeam: team(seat), from: seat, to, prev: h.value };
  g.phase = 'raise';
  return { ok: true, to, name: g.cfg.names[to] };
}

/** Resposta da dupla adversária: aceitar, correr ou aumentar (aumentar aceita o pedido anterior). */
export function respond(g, seat, answer) {
  const h = g.hand;
  if (g.phase !== 'raise' || !h.pending) return err('no_raise');
  if (team(seat) === h.pending.fromTeam) return err('not_your_team');
  const p = h.pending;
  if (answer === 'accept') {
    h.value = p.to; h.ladderIdx += 1; h.canRaiseTeam = team(seat); h.pending = null; g.phase = 'play';
    if (p.to === 'match') h.value = 'match';
    return { ok: true };
  }
  if (answer === 'run') {
    // Quem corre dá a quem pediu o valor que valia antes do pedido (Truco: 1; Seis: 3; Nove: 6; Doze: 9 — arts. 4 §6 a §9)
    h.pending = null;
    return endHand(g, p.fromTeam, p.prev, 'ran');
  }
  if (answer === 'raise') {
    const to = g.cfg.ladder[h.ladderIdx + 2];
    if (to === undefined) return err('max_value');
    // o pedido anterior conta como aceito; agora é a dupla adversária que decide
    h.value = p.to; h.ladderIdx += 1;
    h.pending = { fromTeam: team(seat), from: seat, to, prev: p.to };
    return { ok: true, to, name: g.cfg.names[to] };
  }
  return err('invalid_answer');
}

// ---------------------------------------------------------------- jogar carta

/** Carta coberta: proibida na primeira vaza (art. 4 §12) e na Mão de Ferro (tudo já é jogado às cegas). */
export function canCover(g) { return g.hand.vazas.length > 0 && g.hand.special !== 'ferro'; }

export function play(g, seat, cardId, covered = false) {
  const h = g.hand;
  if (g.phase !== 'play') return err(g.phase === 'raise' ? 'answer_first' : 'not_playing');
  if (h.turn !== seat) return err('not_your_turn');
  const idx = h.hands[seat].findIndex((c) => c.id === cardId);
  if (idx < 0) return err('card_not_in_hand');
  if (covered && !canCover(g)) return err('cover_not_allowed');
  const [card] = h.hands[seat].splice(idx, 1);
  h.current.push({ seat, card, covered: !!covered });
  if (h.current.length < 4) { h.turn = nextSeat(seat); return { ok: true }; }
  return closeVaza(g);
}

function closeVaza(g) {
  const h = g.hand;
  const plays = h.current;
  const powers = plays.map((p) => cardPower(p.card, g.variant, h.vira, p.covered));
  const top = Math.max(...powers);
  const tops = plays.filter((_, i) => powers[i] === top);
  const teams = new Set(tops.map((p) => team(p.seat)));
  // Empate só entre adversários; cartas iguais de parceiros são vitória da dupla (escolha do Submundo)
  const winnerTeam = teams.size === 1 ? team(tops[0].seat) : null;
  // Abre a próxima vaza quem fez a maior carta; no empate, o primeiro que jogou uma das cartas empatadas (escolha do Submundo)
  const nextOpener = tops[0].seat;
  h.vazas.push({ plays, winnerTeam, opener: h.opener, winnerSeat: winnerTeam === null ? null : tops[0].seat });
  h.current = [];
  const r = handWinner(h.vazas.map((v) => v.winnerTeam));
  if (r !== undefined) return endHand(g, r, h.value, 'played');
  h.opener = nextOpener; h.turn = nextOpener;
  return { ok: true, vaza: h.vazas.length };
}

/**
 * Quem vence a mão com as vazas até aqui (art. 5 §2). undefined = continua; null = ninguém pontua (três empates).
 * 1ª empatada: vence quem ganhar a 2ª (se a 2ª empatar, quem ganhar a 3ª). 2ª empatada: vence quem ganhou a 1ª.
 * 3ª empatada: vence quem ganhou a 1ª. Três empatadas: ninguém pontua.
 */
export function handWinner(w) {
  if (w.length < 2) return undefined;
  const [a, b, c] = w;
  if (w.length === 2) {
    if (a !== null && b === a) return a;
    if (a === null && b !== null) return b;
    if (a !== null && b === null) return a;
    return undefined; // 1×1 entre duplas diferentes, ou duas empatadas
  }
  if (c !== null) return c;
  return a !== null ? a : null;
}

function endHand(g, winTeam, points, how) {
  const h = g.hand;
  let pts = points;
  let matchWin = false;
  if (winTeam !== null && (h.special === 'ferro' || points === 'match')) matchWin = true; // Mão de Ferro e Doze do Mineiro
  if (winTeam !== null) {
    if (matchWin) g.score[winTeam] = Math.max(g.score[winTeam], g.cfg.target);
    else g.score[winTeam] += pts;
  } else pts = 0;
  h.result = { winTeam, points: matchWin ? 'match' : pts, how };
  g.history.push({ hand: g.handNumber, winTeam, points: h.result.points, how, vazas: h.vazas.length });
  if (winTeam !== null && g.score[winTeam] >= g.cfg.target) { g.phase = 'matchOver'; g.winnerTeam = winTeam; }
  else g.phase = 'handOver';
  return { ok: true, handOver: true, result: h.result, matchOver: g.phase === 'matchOver' };
}

/** Desistência (abandono): a outra dupla vence a partida. */
export function forfeit(g, seat) {
  if (g.phase === 'matchOver') return err('over');
  g.winnerTeam = other(team(seat)); g.phase = 'matchOver';
  g.history.push({ hand: g.handNumber, winTeam: g.winnerTeam, points: 'W.O.', how: 'forfeit' });
  return { ok: true, matchOver: true };
}

// ---------------------------------------------------------------- automático (tempo esgotado)

export function autoAct(g) {
  const h = g.hand;
  if (g.phase === 'decide') {
    const seat = [h.specialTeam, h.specialTeam + 2].find((s) => !h.votes[s]);
    return { seat, res: decide(g, seat, 'run') }; // tempo esgotado na decisão = correr (escolha do Submundo)
  }
  if (g.phase === 'raise') {
    const seat = [0, 1, 2, 3].find((s) => team(s) !== h.pending.fromTeam);
    return { seat, res: respond(g, seat, 'run') };
  }
  if (g.phase === 'play') {
    const seat = h.turn;
    return { seat, res: play(g, seat, h.hands[seat][0].id, false) };
  }
  return null;
}

// ---------------------------------------------------------------- o que cada jogador vê

const pub = (c) => ({ value: c.value, suit: c.suit });

/** Estado para um lugar (0 a 3) ou para espectador (seat = null). Nada de carta alheia, nem carta coberta de outro. */
export function viewFor(g, seat) {
  const h = g.hand;
  const blind = h.special === 'ferro';
  const myTeam = seat === null ? null : team(seat);
  const showPartner = g.phase === 'decide' && g.cfg.specialShowsPartner && myTeam === h.specialTeam;
  const mapPlay = (p) => ({
    seat: p.seat, covered: p.covered,
    // coberta: só o dono vê qual era; na Mão de Ferro a carta aparece quando é jogada, para todos conferirem a vaza
    card: p.covered && p.seat !== seat ? null : pub(p.card),
  });
  return {
    game: g.variant === 'paulista' ? 'truco_paulista' : 'truco_mineiro',
    variant: g.variant, phase: g.phase, score: [...g.score], target: g.cfg.target, handNumber: g.handNumber,
    dealer: g.dealer, first: h.first, turn: h.turn, value: h.value, valueName: g.cfg.names[h.value] || null,
    vira: h.vira ? pub(h.vira) : null,
    manilha: g.variant === 'paulista' && h.vira ? manilhaValueForVira(h.vira.value) : null,
    special: h.special, specialTeam: h.specialTeam, votes: Object.keys(h.votes).map(Number),
    myVote: seat !== null ? h.votes[seat] || null : null,
    pending: h.pending ? { fromTeam: h.pending.fromTeam, from: h.pending.from, to: h.pending.to, name: g.cfg.names[h.pending.to] } : null,
    canRaise: seat !== null && g.phase === 'play' && h.turn === seat && h.trucoAllowed && (h.canRaiseTeam === null || h.canRaiseTeam === myTeam) && nextValue(g) !== undefined,
    nextRaise: nextValue(g) !== undefined ? { to: nextValue(g), name: g.cfg.names[nextValue(g)] } : null,
    canCover: g.phase === 'play' && canCover(g),
    mySeat: seat,
    myHand: seat === null ? [] : h.hands[seat].map((c) => (blind ? { id: c.id, hidden: true } : { id: c.id, ...pub(c) })),
    partnerHand: showPartner ? h.hands[(seat + 2) % 4].map(pub) : null,
    handCounts: [0, 1, 2, 3].map((s) => h.hands[s].length),
    current: h.current.map(mapPlay),
    vazas: h.vazas.map((v) => ({ winnerTeam: v.winnerTeam, winnerSeat: v.winnerSeat, plays: v.plays.map(mapPlay) })),
    result: h.result, winnerTeam: g.winnerTeam,
    history: g.history.slice(-20),
  };
}
