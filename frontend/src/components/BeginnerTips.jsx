import React, { useEffect, useState } from 'react';

export default function BeginnerTips({ holeCards, communityCards, round, playerName, pot, toCall }) {
  const [tip, setTip] = useState('');

  useEffect(() => {
    if (!holeCards || holeCards.length === 0) {
      setTip('Confira as suas cartas.');
      return;
    }

    let message = '';
    const ranks = holeCards.map(c => c.rank);
    const suited = holeCards[0].suit === holeCards[1].suit;

    if (round === 'preflop') {
      if (ranks[0] === ranks[1]) message = '📌 Você tem um par na mão. É forte!';
      else if (suited && (ranks.includes('A') || ranks.includes('K'))) message = '🔥 Cartas altas do mesmo naipe: você tem chance de flush.';
      else if (ranks.includes('A') && ranks.includes('K')) message = '💪 AK é uma mão muito forte. Vale apostar.';
      else if (ranks.includes('A')) message = '🃏 Um Ás sozinho. Vale a pena ver o flop.';
      else message = '⚠️ Mão fraca. Só jogue em boa posição.';
    } 
    else {
      const allCards = [...holeCards, ...communityCards];
      const rankCounts = {};
      const suitCounts = {};
      for (let c of allCards) {
        rankCounts[c.rank] = (rankCounts[c.rank] || 0) + 1;
        suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1;
      }
      const maxRankCount = Math.max(...Object.values(rankCounts), 0);
      const maxSuitCount = Math.max(...Object.values(suitCounts), 0);
      let handDesc = '';
      if (maxRankCount === 4) handDesc = 'Quadra!!! 🔥';
      else if (maxRankCount === 3) handDesc = 'Trinca ✅';
      else if (maxRankCount === 2) {
        const pairs = Object.values(rankCounts).filter(v => v === 2).length;
        handDesc = pairs === 2 ? 'Dois pares 🟢' : 'Um par 🟡';
      } else handDesc = 'Carta alta 🟠';
      
      let drawDesc = '';
      if (maxSuitCount >= 4) drawDesc = '✨ Você tem um draw de flush!';
      // verificação simples de sequência
      const rankMap = { 'J':11,'Q':12,'K':13,'A':14 };
      const numericRanks = [...new Set(allCards.map(c => rankMap[c.rank] || parseInt(c.rank)))].sort((a,b)=>a-b);
      let straightDraw = false;
      for (let i = 0; i <= numericRanks.length-4; i++) {
        if (numericRanks[i+3] - numericRanks[i] === 3) straightDraw = true;
      }
      if (straightDraw) drawDesc += (drawDesc ? ' e ' : '') + '🌟 Você tem um draw de sequência!';
      
      message = `Sua mão: ${handDesc}. ${drawDesc}`;
    }

    const potOdds = toCall > 0 ? (toCall / pot * 100).toFixed(0) : 0;
    if (toCall > 0 && potOdds < 30) {
      message += ` Boa odds do pote (${potOdds}% do pote). Vale pagar.`;
    } else if (toCall > 0) {
      message += ` Pagar custa muito (${potOdds}% do pote). Só pague com mão forte.`;
    }

    setTip(message);
  }, [holeCards, communityCards, round, pot, toCall]);

  return (
    <div className="fixed bottom-24 left-4 z-20 bg-black/80 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-green-500/50 w-72 text-white text-sm">
      <div className="text-green-400 font-bold text-center border-b border-green-700 pb-1 mb-2">🐣 Dica para iniciantes</div>
      <div className="text-xs leading-relaxed">{tip}</div>
    </div>
  );
}