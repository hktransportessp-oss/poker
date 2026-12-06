// backend/bots/strategy.js — estratégia local do bot (sem rede, sem serviço externo).
// O bot só enxerga o que um jogador enxerga: as próprias cartas e os dados públicos da mesa.
// A decisão devolvida é apenas uma proposta: quem a executa é o mesmo motor que valida as jogadas humanas.
import { HandEvaluator } from '../game/HandEvaluator.js';

const evaluator = new HandEvaluator();
const RANK = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14 };
const rv = (c) => RANK[c.rank] || 0;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * Monta a visão do bot a partir do estado da mesa. Cartas dos outros jogadores NUNCA entram aqui.
 * @returns {{hole, board, round, pot, toCall, chips, myBet, currentBet, minRaise, bigBlind, opponents}}
 */
export function buildView(game, botId) {
  const me = game.players.find((p) => p.id === botId);
  if (!me) return null;
  return {
    hole: me.holeCards.map((c) => ({ rank: c.rank, suit: c.suit })),
    board: game.communityCards.map((c) => ({ rank: c.rank, suit: c.suit })),
    round: game.currentRound,
    pot: game.pot,
    toCall: Math.max(0, game.currentBet - me.currentBet),
    chips: me.chips,
    myBet: me.currentBet,
    currentBet: game.currentBet,
    minRaise: Math.max(game.minRaise || 0, game.bigBlind),
    bigBlind: game.bigBlind,
    opponents: game.players
      .filter((p) => p.id !== botId && !p.isSpectator)
      .map((p) => ({ chips: p.chips, bet: p.currentBet, folded: p.folded, allIn: p.isAllIn })),
  };
}

/** Força da mão antes do flop (0 a 1), no estilo da pontuação de Chen. */
export function preflopStrength(hole) {
  const [a, b] = hole.map(rv).sort((x, y) => y - x);
  const base = (r) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  let score = base(a);
  if (a === b) score = Math.max(5, score * 2);
  else {
    if (hole[0].suit === hole[1].suit) score += 2;
    const gap = a - b - 1;
    score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && a < 12) score += 1;
  }
  return clamp((score + 1) / 21, 0, 1);
}

/** Força da mão depois do flop (0 a 1): categoria da melhor mão + projetos de flush e sequência. */
export function postflopStrength(hole, board) {
  const ev = evaluator.evaluate(hole, board);
  const boardMax = Math.max(...board.map(rv));
  const holeRanks = hole.map(rv);
  let s;
  switch (ev.rank) {
    case 1: case 2: case 3: s = 0.99; break;
    case 4: s = 0.96; break;
    case 5: s = 0.93; break;
    case 6: s = 0.9; break;
    case 7: s = holeRanks.includes(ev.kickers[0]) ? 0.86 : 0.7; break;
    case 8: s = holeRanks.some((r) => ev.kickers.slice(0, 2).includes(r)) ? 0.76 : 0.5; break;
    case 9: {
      const pair = ev.kickers[0];
      if (!holeRanks.includes(pair)) s = 0.22 + Math.max(...holeRanks) / 100; // par só da mesa
      else if (pair >= boardMax) s = holeRanks[0] === holeRanks[1] ? 0.72 : 0.6;   // par de topo ou par no bolso acima da mesa
      else s = 0.4;
      break;
    }
    default: s = 0.1 + (Math.max(...holeRanks) >= 13 ? 0.06 : 0);
  }
  if (board.length < 5 && ev.rank >= 8) {
    const all = [...hole, ...board];
    const suitCount = {};
    for (const c of all) suitCount[c.suit] = (suitCount[c.suit] || 0) + 1;
    const flushDraw = hole.some((h) => suitCount[h.suit] === 4);
    const ranks = [...new Set(all.map(rv))].sort((x, y) => x - y);
    let open = false;
    for (let i = 0; i + 3 < ranks.length; i++) if (ranks[i + 3] - ranks[i] === 3) open = true;
    if (flushDraw) s += 0.2;
    if (open) s += 0.12;
  }
  return clamp(s, 0, 1);
}

/**
 * @param view  saída de buildView
 * @param rng   () => número em [0,1) (injetável nos testes)
 * @returns {{action:'fold'|'check'|'call'|'raise'|'allin', amount?:number, legal:string[]}}
 */
export function decide(view, rng = Math.random) {
  const { toCall, chips, pot, minRaise } = view;
  const maxRaise = chips - toCall; // quanto sobra para aumentar depois de pagar
  const canRaise = maxRaise > minRaise; // aumento menor que o mínimo só vale como all-in
  const legal = toCall === 0 ? ['check', 'allin'] : ['fold', 'call', 'allin'];
  if (canRaise) legal.push('raise');

  const base = view.board.length ? postflopStrength(view.hole, view.board) : preflopStrength(view.hole);
  const s = clamp(base + (rng() - 0.5) * 0.12, 0, 1);
  const potOdds = toCall / (pot + toCall || 1);
  const stackBB = chips / view.bigBlind;

  const raiseTo = (fraction) => {
    const amount = clamp(Math.round((pot + toCall) * fraction), minRaise, maxRaise);
    return amount >= maxRaise ? { action: 'allin', legal } : { action: 'raise', amount, legal };
  };

  if (toCall === 0) {
    if (s > 0.72 && rng() < 0.85) return canRaise ? raiseTo(0.6 + rng() * 0.3) : { action: 'allin', legal };
    if (s > 0.5 && rng() < 0.5 && canRaise) return raiseTo(0.4);
    if (s < 0.3 && rng() < 0.08 && canRaise) return raiseTo(0.5); // blefe ocasional
    return { action: 'check', legal };
  }

  // Pagar tudo (ou quase) com mão forte; com mão fraca, desistir.
  if (toCall >= chips) return s > Math.max(0.55, potOdds + 0.1) ? { action: 'allin', legal } : { action: 'fold', legal };
  if (s > 0.85 && rng() < 0.7 && canRaise) return raiseTo(0.7 + rng() * 0.5);
  if (s > 0.9 && !canRaise) return { action: 'allin', legal };
  if (stackBB < 8 && s > 0.55) return { action: 'allin', legal }; // pilha curta: empurra com mão razoável
  if (s > potOdds + 0.12) return { action: 'call', legal };
  if (s > potOdds && rng() < 0.55) return { action: 'call', legal };
  if (s < 0.25 && rng() < 0.04 && canRaise) return raiseTo(0.8);
  return { action: 'fold', legal };
}
