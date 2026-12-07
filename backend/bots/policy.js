// backend/bots/policy.js — quando uma mesa pode ter bot. Funções pequenas, sem timers.
/** Bots só em mesa oficial livre (cash) de 2 lugares com a permissão ligada. Torneio nunca. */
export function botsEligible(lobby) {
  const s = lobby.settings;
  // Mesa de fichas compradas nunca tem adversário automático.
  return !!(lobby.official && s.allowBots && s.wallet !== 'purchased' && s.mode === 'cash' && s.maxPlayers === 2 && !lobby.tournamentId);
}
export const seatedHumans = (game) => game.players.filter((p) => !p.isSpectator && !p.isBot);
export const seatedBot = (game) => game.players.find((p) => p.isBot && !p.isSpectator) || null;
export const anyBot = (game) => game.players.find((p) => p.isBot) || null;

/**
 * "Modo treino" da mesa: fichas de demonstração (não usam a carteira) e mãos fora do ranking.
 * Só muda quando não há humano sentado, para nunca misturar fichas de demonstração com fichas da carteira na mesma mesa.
 */
export function syncTrainingMode(lobby) {
  if (seatedHumans(lobby.game).length === 0) lobby.trainingMode = botsEligible(lobby);
  lobby.game.training = !!lobby.trainingMode;
  return !!lobby.trainingMode;
}
