// Nomes exibidos em português. A lógica do jogo continua usando os nomes em inglês.
const HANDS = {
  'Royal Flush': 'Royal Flush',
  'Straight Flush': 'Straight Flush',
  'Four of a Kind': 'Quadra',
  'Full House': 'Full House',
  'Flush': 'Flush',
  'Straight': 'Sequência',
  'Three of a Kind': 'Trinca',
  'Two Pair': 'Dois Pares',
  'One Pair': 'Um Par',
  'Pair': 'Um Par',
  'High Card': 'Carta Alta',
  'Ace High': 'Carta Alta (Ás)',
};
const ROUNDS = {
  preflop: 'Pré-flop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
  showdown: 'Showdown',
};

export const handNamePt = (name) => HANDS[name] || name || '';
export const roundNamePt = (round) => ROUNDS[round] || round || '';
