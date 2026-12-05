// Estado da mesa visto por UM jogador: ninguém recebe as cartas que não pode ver.
const HIDDEN = Object.freeze({ rank: '?', suit: '?' });

/**
 * @param state    resultado de game.getState() (completo, só do servidor)
 * @param viewerId id do jogador que vai receber (ou null para quem não está na mesa)
 * Regras: cada um vê as próprias cartas; as dos outros só quando foram reveladas
 * (showdown ou "mostrar cartas"). Cartas escondidas são trocadas por marcadores
 * "?" mantendo a quantidade, para a tela desenhar o verso.
 */
export function viewFor(state, viewerId) {
  const revealedNames = new Set();
  const players = state.players.map((p) => {
    const visible = p.id === viewerId || p.revealed;
    if (p.revealed) revealedNames.add(p.name);
    return {
      ...p,
      holeCards: visible ? p.holeCards : (p.holeCards || []).map(() => HIDDEN),
    };
  });
  let winner = state.winner;
  if (winner && Array.isArray(winner.players)) {
    const me = state.players.find((p) => p.id === viewerId)?.name;
    winner = {
      ...winner,
      players: winner.players.map((w) => ({
        ...w,
        cards: revealedNames.has(w.name) || w.name === me ? w.cards : (w.cards || []).map(() => HIDDEN),
      })),
    };
  }
  return { ...state, players, winner };
}
