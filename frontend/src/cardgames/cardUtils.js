// Utilidades do Truco e do Pife no app: nomes, naipes e textos.
export const GAMES = [
  { id: 'poker', name: 'Poker', short: 'Poker', sub: 'Texas Hold’em' },
  { id: 'truco_paulista', name: 'Truco Paulista', short: 'Paulista', seats: 4, sub: 'Duplas · vira e manilhas' },
  { id: 'truco_mineiro', name: 'Truco Mineiro', short: 'Mineiro', seats: 4, sub: 'Duplas · manilhas fixas' },
  { id: 'pife', name: 'Pife', short: 'Pife', seats: 2, sub: '1×1 · monte e descarte' },
  { id: 'blackjack', name: 'Blackjack 21', short: '21', sub: 'Contra o dealer · até 5' },
];
export const GAME_NAME = Object.fromEntries(GAMES.map((g) => [g.id, g.name]));
export const WALLET_NAME = { training: 'Grátis (fichas de treino)', purchased: 'Fichas compradas' };
export const WALLET_SHORT = { training: 'Grátis', purchased: 'Fichas compradas' };
export const isTruco = (g) => g === 'truco_paulista' || g === 'truco_mineiro';

// Naipes do servidor (Paus, Copas, Espadas, Ouros) → símbolos usados pelo componente de carta
export const SUIT = { P: '♣', C: '♥', E: '♠', O: '♦' };
export const SUIT_NAME = { P: 'paus', C: 'copas', E: 'espadas', O: 'ouros' };
export const PIFE_RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
export const pifeRank = (r) => PIFE_RANK[r] || String(r);
export const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

/** Texto curto de uma carta (para leitores de tela e histórico). */
export const cardLabel = (value, suit) => `${value} de ${SUIT_NAME[suit] || suit}`;

export const newActionId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function send(ws, msg) {
  if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ actionId: newActionId(), ...msg })); return true; }
  return false;
}

// Naipes do Blackjack (servidor em inglês: S, H, D, C)
export const BJ_SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const BJ_SUIT_NAME = { S: 'espadas', H: 'copas', D: 'ouros', C: 'paus' };
