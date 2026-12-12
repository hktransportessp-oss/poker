// backend/blackjack/hand.js — valor da mão, blackjack natural e par.
//
// Adaptado de Afterhand (lib/games/blackjack/hand.ts, commit 3e216eb), licença MIT,
// Copyright (c) 2026 Afterhand. Aviso completo em backend/blackjack/THIRD_PARTY_NOTICES.md.

/** Valor de uma carta contando o ás como 11 (a moleza do ás é tratada em handValue). */
export function cardValue(rank) {
  if (rank === 'A') return 11;
  if (rank === 'J' || rank === 'Q' || rank === 'K') return 10;
  return Number(rank);
}

/** Cartas de valor 10 contam como o mesmo posto para dividir (10, J, Q, K). */
export function splitRank(rank) {
  if (rank === 'J' || rank === 'Q' || rank === 'K') return '10';
  return rank;
}

/**
 * Melhor total sem estourar (ou o menor total, se estourou).
 * soft: ainda há um ás contando 11. hardTotal: todos os ases contando 1.
 */
export function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += cardValue(c.rank);
    if (c.rank === 'A') aces += 1;
  }
  const hardTotal = total - aces * 10;
  while (total > 21 && aces > 0) { total -= 10; aces -= 1; }
  return { total, soft: aces > 0, busted: total > 21, hardTotal };
}

/** Natural: exatamente duas cartas somando 21, e que não veio de uma divisão. */
export function isBlackjack(hand) {
  return hand.cards.length === 2 && !hand.fromSplit && handValue(hand.cards).total === 21;
}

export function isPair(cards) {
  return cards.length === 2 && splitRank(cards[0].rank) === splitRank(cards[1].rank);
}

export function createHand(params) {
  return {
    cards: [], doubled: false, surrendered: false, stood: false, resolved: false,
    splitDepth: 0, fromSplit: false, fromSplitAces: false,
    ...params,
  };
}
