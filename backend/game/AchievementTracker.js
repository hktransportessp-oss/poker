// backend/game/AchievementTracker.js
import { HandEvaluator } from './HandEvaluator.js';

const ACHIEVEMENT_DEFINITIONS = [
  {
    id: 'royal_flush',
    name: 'Royal Flush',
    desc: 'Ganhe uma mão com um Royal Flush.',
    condition: (game, p, stats) => stats.bestHand === 'Royal Flush' && !p.achievements.includes('royal_flush'),
  },
  {
    id: 'straight_flush',
    name: 'Straight Flush',
    desc: 'Ganhe uma mão com um Straight Flush.',
    condition: (game, p, stats) => stats.bestHand === 'Straight Flush' && !p.achievements.includes('straight_flush'),
  },
  {
    id: 'quads',
    name: 'Dano em Quadra',
    desc: 'Ganhe uma mão com uma Quadra.',
    condition: (game, p, stats) => stats.bestHand === 'Four of a Kind' && !p.achievements.includes('quads'),
  },
  {
    id: 'pocket_rockets',
    name: 'American Airlines',
    desc: 'Ganhe uma mão com um par de Ases na mão (AA).',
    condition: (game, p) => {
      const won = game.winner?.names?.includes(p.name);
      const isAA = p.holeCards?.length === 2 && p.holeCards[0].rank === 'A' && p.holeCards[1].rank === 'A';
      return won && isAA && !p.achievements.includes('pocket_rockets');
    },
  },
  {
    id: 'seven_deuce',
    name: 'A Pior Mão',
    desc: 'Ganhe uma mão com 7-2 de naipes diferentes.',
    condition: (game, p) => {
      const won = game.winner?.names?.includes(p.name);
      const cards = p.holeCards || [];
      if (cards.length !== 2) return false;
      const r1 = cards[0].rank, r2 = cards[1].rank;
      const s1 = cards[0].suit, s2 = cards[1].suit;
      const isSevenDeuce = (r1 === '7' && r2 === '2') || (r1 === '2' && r2 === '7');
      const offsuit = s1 !== s2;
      return won && isSevenDeuce && offsuit && !p.achievements.includes('seven_deuce');
    },
  },
  {
    id: 'golden_duck',
    name: 'Pato de Ouro',
    desc: 'Ganhe 25 mãos com um par de Dois.',
    condition: (game, p) => {
      const count = game.achCounters?.pocket2sWins?.[p.id] || 0;
      return count >= 25 && !p.achievements.includes('golden_duck');
    },
  },
  {
    id: 'suicide_king',
    name: 'Rei Suicida',
    desc: 'Ganhe uma mão com o Rei de Copas (K♥) nas suas cartas.',
    condition: (game, p) => {
      const won = game.winner?.names?.includes(p.name);
      const hasKH = p.holeCards?.some(c => c.rank === 'K' && c.suit === '♥');
      return won && hasKH && !p.achievements.includes('suicide_king');
    },
  },
  {
    id: 'one_eyed_jack',
    name: 'Valete de Um Olho',
    desc: 'Ganhe uma mão com um Valete de Um Olho (J♠ ou J♥) nas suas cartas.',
    condition: (game, p) => {
      const won = game.winner?.names?.includes(p.name);
      const hasOEJ = p.holeCards?.some(c => c.rank === 'J' && (c.suit === '♠' || c.suit === '♥'));
      return won && hasOEJ && !p.achievements.includes('one_eyed_jack');
    },
  },
  {
    id: 'dead_mans_hand',
    name: 'Mão do Morto',
    desc: 'Ganhe uma mão com Ases e Oitos (dois pares, Ases e Oitos).',
    condition: (game, p) => {
      const won = game.winner?.names?.includes(p.name);
      if (!won) return false;
      const evaluator = new HandEvaluator();
      const hand = evaluator.evaluate(p.holeCards, game.communityCards);
      if (!hand || hand.name !== 'Two Pair') return false;
      const rankCounts = {};
      for (const card of [...p.holeCards, ...game.communityCards]) {
        const r = card.rank;
        rankCounts[r] = (rankCounts[r] || 0) + 1;
      }
      const hasAcesPair = rankCounts['A'] >= 2;
      const hasEightsPair = rankCounts['8'] >= 2;
      return hasAcesPair && hasEightsPair && !p.achievements.includes('dead_mans_hand');
    },
  },
  {
    id: 'hat_trick',
    name: 'Hat-trick',
    desc: 'Ganhe 3 mãos seguidas.',
    condition: (game, p) => {
      const streak = game.achCounters?.winStreak?.[p.id] || 0;
      return streak >= 3 && !p.achievements.includes('hat_trick');
    },
  },
  {
    id: 'on_fire',
    name: 'Pegando Fogo',
    desc: 'Ganhe 5 mãos seguidas.',
    condition: (game, p) => {
      const streak = game.achCounters?.winStreak?.[p.id] || 0;
      return streak >= 5 && !p.achievements.includes('on_fire');
    },
  },
  {
    id: 'god_mode',
    name: 'Modo Deus',
    desc: 'Ganhe 10 mãos seguidas.',
    condition: (game, p) => {
      const streak = game.achCounters?.winStreak?.[p.id] || 0;
      return streak >= 10 && !p.achievements.includes('god_mode');
    },
  },
  {
    id: 'bad_beat_magnet',
    name: 'Ímã de Bad Beat',
    desc: 'Perca 10 mãos seguidas.',
    condition: (game, p) => {
      const streak = game.achCounters?.lossStreak?.[p.id] || 0;
      return streak >= 10 && !p.achievements.includes('bad_beat_magnet');
    },
  },
  {
    id: 'phoenix',
    name: 'Fênix',
    desc: 'Ganhe uma mão depois de ficar com exatamente 1 ficha.',
    condition: (game, p) => {
      const prev = game.achCounters?.prevChips?.[p.id];
      return prev === 1 && game.winner?.names?.includes(p.name) && !p.achievements.includes('phoenix');
    },
  },
  {
    id: 'comeback_kid',
    name: 'A Virada',
    desc: 'Ganhe uma mão quando suas fichas eram menos de 50.',
    condition: (game, p) => {
      const prev = game.achCounters?.prevChips?.[p.id];
      return prev !== undefined && prev < 50 && game.winner?.names?.includes(p.name) && !p.achievements.includes('comeback_kid');
    },
  },
  {
    id: 'sheriff',
    name: 'Xerife',
    desc: 'Elimine um jogador.',
    condition: (game, p) => {
      if (game.mode !== 'tournament') return false;
      const elims = game.achCounters?.eliminations?.[p.id] || 0;
      return elims >= 1 && !p.achievements.includes('sheriff');
    },
  },
  {
    id: 'assassin',
    name: 'Assassino',
    desc: 'Elimine 5 jogadores.',
    condition: (game, p) => {
      if (game.mode !== 'tournament') return false;
      const elims = game.achCounters?.eliminations?.[p.id] || 0;
      return elims >= 5 && !p.achievements.includes('assassin');
    },
  },
  {
    id: 'clean_sweep',
    name: 'Limpa Mesa',
    desc: 'Elimine pelo menos 2 jogadores em uma única mão.',
    condition: (game, p) => {
      if (game.mode !== 'tournament') return false;
      const elimsThisHand = game.achCounters?.eliminationsThisHand?.[p.id] || 0;
      return elimsThisHand >= 2 && !p.achievements.includes('clean_sweep');
    },
  },
  {
    id: 'dracula',
    name: 'Conde Drácula',
    desc: 'Ganhe uma mão usando só cartas pretas (♠♣).',
    condition: (game, p) => {
      if (!game.winner?.names?.includes(p.name)) return false;
      const allCards = [...(p.holeCards || []), ...(game.communityCards || [])];
      return allCards.length > 0 && allCards.every(c => c.suit === '♠' || c.suit === '♣') && !p.achievements.includes('dracula');
    },
  },
  {
    id: 'millionaire_club',
    name: 'Clube dos Milionários',
    desc: 'Ganhe um pote de pelo menos 1.000.000 de fichas.',
    condition: (game, p) => {
      const won = game.winner?.names?.includes(p.name);
      return won && game.pot >= 1000000 && !p.achievements.includes('millionaire_club');
    },
  },
  {
    id: 'specialist',
    name: 'O Especialista',
    desc: 'Ganhe 10 mãos com um Flush (exatamente um Flush).',
    condition: (game, p) => {
      const count = game.achCounters?.flushWins?.[p.id] || 0;
      return count >= 10 && !p.achievements.includes('specialist');
    },
  },
  {
    id: 'boat_parade',
    name: 'Desfile de Full Houses',
    desc: 'Ganhe 5 mãos com um Full House ou melhor.',
    condition: (game, p) => {
      const count = game.achCounters?.boatWins?.[p.id] || 0;
      return count >= 5 && !p.achievements.includes('boat_parade');
    },
  },
  {
    id: 'marathon',
    name: 'Maratonista',
    desc: 'Jogue 500 mãos.',
    condition: (game, p, stats) => stats.handsPlayed >= 500 && !p.achievements.includes('marathon'),
  },
];

export function checkAchievements(game) {
  if (!game.achCounters) {
    game.achCounters = {
      winStreak: {},
      lossStreak: {},
      pocket2sWins: {},
      prevChips: {},
      eliminations: {},
      flushWins: {},
      boatWins: {},
      eliminationsThisHand: {},
    };
  }
  const counters = game.achCounters;

  for (const player of game.players) {
    if (player.isSpectator) continue;
    if (!(player.id in counters.winStreak)) counters.winStreak[player.id] = 0;
    if (!(player.id in counters.lossStreak)) counters.lossStreak[player.id] = 0;
    if (!(player.id in counters.pocket2sWins)) counters.pocket2sWins[player.id] = 0;
    if (!(player.id in counters.eliminations)) counters.eliminations[player.id] = 0;
    if (!(player.id in counters.flushWins)) counters.flushWins[player.id] = 0;
    if (!(player.id in counters.boatWins)) counters.boatWins[player.id] = 0;
    if (!(player.id in counters.eliminationsThisHand)) counters.eliminationsThisHand[player.id] = 0;
  }

  const winnerNames = game.winner?.names?.split(', ') || [];

  const evaluator = new HandEvaluator();

  for (const player of game.players) {
    if (player.isSpectator) continue;
    if (winnerNames.includes(player.name)) {
      counters.winStreak[player.id]++;
      counters.lossStreak[player.id] = 0;

      if (player.holeCards?.length === 2 &&
          player.holeCards[0].rank === '2' && player.holeCards[1].rank === '2') {
        counters.pocket2sWins[player.id]++;
      }

      if (game.communityCards.length >= 3) {
        const hand = evaluator.evaluate(player.holeCards, game.communityCards);
        if (hand) {
          if (hand.name === 'Flush') counters.flushWins[player.id]++;
          if (['Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'].includes(hand.name)) {
            counters.boatWins[player.id]++;
          }
        }
      }
    } else {
      counters.lossStreak[player.id]++;
      counters.winStreak[player.id] = 0;
    }
  }

  for (const player of game.players) {
    counters.eliminationsThisHand[player.id] = 0;
  }

  if (game.mode === 'tournament') {
    for (const player of game.players) {
      if (player.isSpectator && player.chips === 0) {
        for (const winner of game.players) {
          if (winnerNames.includes(winner.name)) {
            counters.eliminations[winner.id]++;
            counters.eliminationsThisHand[winner.id]++;
          }
        }
      }
    }
  }

  const newAchievements = [];
  for (const def of ACHIEVEMENT_DEFINITIONS) {
    for (const player of game.players) {
      if (player.isSpectator) continue;
      if (player.achievements.includes(def.id)) continue;
      if (def.condition(game, player, player.stats)) {
        player.achievements.push(def.id);
        newAchievements.push({
          playerName: player.name,
          ...def,
        });
      }
    }
  }

  for (const player of game.players) {
    if (!player.isSpectator) {
      counters.prevChips[player.id] = player.chips;
    }
  }

  return newAchievements;
}