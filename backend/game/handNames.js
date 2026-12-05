// Display names for poker hands (pt-BR). Game logic keeps using the English
// names internally (ordering, achievements); translate only when showing text.
const HAND_PT = {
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

export function handNamePt(name) {
  return HAND_PT[name] || name || '';
}
