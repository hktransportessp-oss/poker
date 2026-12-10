import React from 'react';

// Ranking das mãos do Texas Hold'em, da mais forte para a mais fraca, com um exemplo de cada.
const RANKS = [
  ['Royal flush', 'A K Q J 10 do mesmo naipe', ['A♠', 'K♠', 'Q♠', 'J♠', '10♠']],
  ['Straight flush', 'Cinco em sequência do mesmo naipe', ['9♥', '8♥', '7♥', '6♥', '5♥']],
  ['Quadra', 'Quatro cartas do mesmo valor', ['Q♣', 'Q♦', 'Q♥', 'Q♠', '4♦']],
  ['Full house', 'Uma trinca e um par', ['K♠', 'K♥', 'K♦', '7♣', '7♠']],
  ['Flush', 'Cinco do mesmo naipe, fora de sequência', ['A♦', 'J♦', '8♦', '6♦', '2♦']],
  ['Sequência', 'Cinco em sequência, naipes misturados', ['10♣', '9♦', '8♠', '7♥', '6♣']],
  ['Trinca', 'Três cartas do mesmo valor', ['8♠', '8♥', '8♦', 'K♣', '3♠']],
  ['Dois pares', 'Dois pares diferentes', ['J♥', 'J♣', '4♠', '4♦', 'A♥']],
  ['Um par', 'Duas cartas do mesmo valor', ['10♠', '10♦', 'K♥', '6♣', '2♠']],
  ['Carta alta', 'Nenhuma combinação: vale a maior carta', ['A♣', 'Q♦', '9♠', '5♥', '3♣']],
];
const red = (c) => c.endsWith('♥') || c.endsWith('♦');
const SUIT_PT = { '♠': 'espadas', '♥': 'copas', '♦': 'ouros', '♣': 'paus' };
const spoken = (c) => `${c.slice(0, -1)} de ${SUIT_PT[c.slice(-1)]}`;

export default function HandRankings({ onClose }) {
  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Ranking das mãos" data-testid="hand-rankings" className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl p-4"
        style={{ background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold text-lg">Ranking das mãos</h2>
          <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>
        <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Da mais forte para a mais fraca. Vale a melhor combinação de 5 cartas entre as suas 2 e as 5 da mesa.</p>
        <ol className="space-y-2">
          {RANKS.map(([name, desc, cards], i) => (
            <li key={name} className="rounded-xl p-2.5" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--panel-border)' }}>
              <div className="flex items-baseline justify-between gap-2"><b className="text-sm">{i + 1}. {name}</b><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{desc}</span></div>
              <div className="flex gap-1 mt-1.5" aria-label={`Exemplo: ${cards.map(spoken).join(', ')}`}>
                {cards.map((c) => (
                  <span key={c} aria-hidden="true" className="rounded-md text-sm font-bold flex items-center justify-center" style={{ width: 34, height: 44, background: '#f4f1e8', color: red(c) ? '#c0262d' : '#14161a' }}>{c}</span>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
