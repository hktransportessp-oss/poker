// backend/playerStats.js — estatísticas do jogador (todas as mesas), nível e resultado por carteira.
//
// VPIP: % das mãos em que colocou fichas por vontade própria antes do flop (pagar ou aumentar; blind não conta).
// PFR:  % das mãos em que aumentou antes do flop.
// Nível: cresce com mãos jogadas (1 + raiz de mãos/10), só para mostrar experiência na mesa; não dá vantagem.
import { db } from './db.js';

export const levelFor = (hands) => 1 + Math.floor(Math.sqrt(Math.max(0, hands) / 10));

/** Grava a mão para quem recebeu cartas. Chamar uma vez por mão (fim da mão). Jogadores automáticos ficam de fora. */
export function recordHand(game, wallet = 'training') {
  const inHand = game.players.filter((p) => !p.isBot && p.inHandId && p.inHandId === game.handId && Number.isFinite(p.handStartChips));
  if (!inHand.length) return;
  const showdown = game.players.filter((p) => p.inHandId === game.handId && !p.folded).length > 1;
  const up = db.prepare(`INSERT INTO player_stats (user_id, hands, vpip, pfr, wins, showdowns, biggest_win, net_training, net_purchased, hands_purchased, updated_at)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET hands = hands + 1, vpip = vpip + excluded.vpip, pfr = pfr + excluded.pfr, wins = wins + excluded.wins,
      showdowns = showdowns + excluded.showdowns, biggest_win = MAX(biggest_win, excluded.biggest_win),
      net_training = net_training + excluded.net_training, net_purchased = net_purchased + excluded.net_purchased,
      hands_purchased = hands_purchased + excluded.hands_purchased, updated_at = excluded.updated_at`);
  for (const p of inHand) {
    const net = Math.floor(p.chips - p.handStartChips);
    const paid = wallet === 'purchased';
    up.run(p.id, p.vpipHand ? 1 : 0, p.pfrHand ? 1 : 0, net > 0 ? 1 : 0, showdown && !p.folded ? 1 : 0, Math.max(0, net),
      paid ? 0 : net, paid ? net : 0, paid ? 1 : 0, Date.now());
    p.level = levelFor(handsOf(p.id));
  }
}

const handsOf = (userId) => Number(db.prepare('SELECT hands FROM player_stats WHERE user_id = ?').get(userId)?.hands) || 0;
export const levelOf = (userId) => levelFor(handsOf(userId));

export function statsOf(userId) {
  const r = db.prepare('SELECT * FROM player_stats WHERE user_id = ?').get(userId);
  const hands = r?.hands || 0;
  const pct = (n) => (hands ? Math.round((n / hands) * 100) : 0);
  const level = levelFor(hands);
  return {
    hands, level, nextLevelAt: 10 * level * level,
    vpip: pct(r?.vpip || 0), pfr: pct(r?.pfr || 0), winRate: pct(r?.wins || 0), showdownRate: pct(r?.showdowns || 0),
    biggestWin: r?.biggest_win || 0, netTraining: r?.net_training || 0, netPurchased: r?.net_purchased || 0, handsPurchased: r?.hands_purchased || 0,
  };
}
