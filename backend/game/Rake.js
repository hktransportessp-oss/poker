// backend/game/Rake.js — taxa da casa (rake) nas mesas cash.
//
// Regras (padrão da casa; percentual e teto vêm da mesa):
//  - só em mesa cash com taxa configurada (mesa de fichas compradas: 10% com teto de 3 big blinds);
//  - "sem flop, sem taxa": mão que termina antes do flop não paga nada (se o flop saiu, inclusive num all-in, paga);
//  - taxa = piso(pote × percentual), limitada ao teto em fichas (teto em big blinds × big blind);
//  - com potes paralelos, cada pote paga a sua parte, na proporção do tamanho;
//  - a taxa é atribuída a quem pôs fichas no pote, na proporção do que cada um pôs (base do extrato e da devolução).
// Tudo em fichas inteiras. A soma do que é pago aos vencedores + taxa = pote, sempre.

export const DEFAULT_RAKE = Object.freeze({ percent: 10, capBB: 3 });

/** Configuração válida ou null (sem taxa). percent 0–20, teto 0 = sem teto. */
export function normalizeRake(percent, capBB) {
  const p = Number(percent);
  if (!Number.isFinite(p) || p <= 0) return null;
  const c = Number(capBB);
  return { percent: Math.min(20, Math.round(p * 100) / 100), capBB: Number.isFinite(c) && c > 0 ? Math.min(100, Math.round(c * 100) / 100) : 0 };
}

/** Taxa desta mão (0 quando não se aplica). */
export function computeRake(game, pot = game.pot) {
  const cfg = game.rake;
  if (!cfg || game.mode !== 'cash') return 0;
  if (!Array.isArray(game.communityCards) || game.communityCards.length < 3) return 0; // sem flop, sem taxa
  const total = Math.floor(Number(pot) || 0);
  if (total <= 0) return 0;
  let rake = Math.floor((total * cfg.percent) / 100);
  if (cfg.capBB > 0) rake = Math.min(rake, Math.floor(cfg.capBB * (game.bigBlind || 0)));
  return Math.max(0, Math.min(rake, total));
}

/** Tira `rake` de uma lista de potes ({ amount }) na proporção de cada um. Altera os potes; devolve a soma retirada. */
export function takeFromPots(pots, rake) {
  const total = pots.reduce((s, p) => s + Math.max(0, p.amount), 0);
  if (rake <= 0 || total <= 0) return 0;
  let taken = 0;
  for (const p of pots) {
    if (p.amount <= 0) continue;
    const cut = Math.floor((p.amount * rake) / total);
    p.amount -= cut; taken += cut;
  }
  // sobra do arredondamento: do maior pote (sempre tem fichas suficientes, a sobra é menor que o número de potes)
  let rest = rake - taken;
  const byAmount = [...pots].sort((a, b) => b.amount - a.amount);
  for (let i = 0; rest > 0 && i < byAmount.length * rake; i++) {
    const p = byAmount[i % byAmount.length];
    if (p.amount > 0) { p.amount -= 1; rest -= 1; taken += 1; }
  }
  return taken;
}

/**
 * Quem pagou a taxa: proporcional ao que cada um pôs no pote (totalBet). Devolve [{ id, amount }] somando exatamente `rake`.
 * Sobra do arredondamento vai para quem pôs mais (empate: ordem dos assentos).
 */
export function attributeRake(players, rake) {
  const payers = players.filter((p) => (p.totalBet || 0) > 0).map((p) => ({ id: p.id, bet: p.totalBet }));
  const total = payers.reduce((s, p) => s + p.bet, 0);
  if (rake <= 0 || total <= 0) return [];
  const out = payers.map((p) => ({ id: p.id, amount: Math.floor((p.bet * rake) / total), bet: p.bet }));
  let rest = rake - out.reduce((s, p) => s + p.amount, 0);
  const order = [...out].sort((a, b) => b.bet - a.bet);
  for (let i = 0; rest > 0; i = (i + 1) % order.length) { order[i].amount += 1; rest -= 1; }
  return out.filter((p) => p.amount > 0).map(({ id, amount }) => ({ id, amount }));
}
