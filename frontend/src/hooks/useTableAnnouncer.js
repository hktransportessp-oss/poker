// Avisos para leitor de tela na mesa: sua vez (e quanto falta pagar), cartas abertas na mesa e quem ganhou.
// Texto curto em uma região aria-live "polite": não interrompe o que o leitor está falando.
import { useEffect, useRef, useState } from 'react';
import { loadA11y } from '../utils/a11y.js';

const SUIT = { '♠': 'espadas', '♥': 'copas', '♦': 'ouros', '♣': 'paus', s: 'espadas', h: 'copas', d: 'ouros', c: 'paus' };
const RANK = { A: 'Ás', K: 'Rei', Q: 'Dama', J: 'Valete', T: '10' };
const card = (c) => (c ? `${RANK[c.rank] || c.rank} de ${SUIT[c.suit] || c.suit}` : '');
const num = (n) => Number(n || 0).toLocaleString('pt-BR');

export function useTableAnnouncer(gameState, playerId) {
  const [text, setText] = useState('');
  const prev = useRef({ turn: null, board: 0, winner: null });
  useEffect(() => {
    if (!gameState || !loadA11y().announce) return;
    const p = prev.current;
    const msgs = [];
    const board = gameState.communityCards || [];
    if (board.length > p.board && board.length >= 3) {
      const novas = board.slice(p.board === 0 ? 0 : p.board);
      const fase = board.length === 3 ? 'Flop' : board.length === 4 ? 'Turn' : 'River';
      msgs.push(`${fase}: ${novas.map(card).join(', ')}.`);
    }
    p.board = board.length;
    const ts = gameState.winner?.timestamp || null;
    if (ts && ts !== p.winner) {
      msgs.push(`${gameState.winner.names} ganhou ${num(gameState.winner.winnings)} fichas${gameState.winner.handName ? ` com ${gameState.winner.handName}` : ''}.`);
      p.winner = ts;
    }
    const myTurn = gameState.currentPlayerId === playerId && gameState.handInProgress;
    const turnKey = myTurn ? `${gameState.handNumber}|${gameState.currentRound}|${gameState.currentBet}` : null;
    if (turnKey && turnKey !== p.turn) {
      const me = gameState.players?.find((x) => x.id === playerId);
      const toCall = Math.max(0, (gameState.currentBet || 0) - (me?.currentBet || 0));
      msgs.push(toCall > 0 ? `Sua vez. Para pagar: ${num(toCall)} fichas.` : 'Sua vez. Você pode passar.');
    }
    p.turn = turnKey;
    if (msgs.length) setText(msgs.join(' '));
  }, [gameState, playerId]);
  return text;
}
