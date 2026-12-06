import React from 'react';
import Card from './Card.jsx';
import ChipStack from './ChipStack.jsx';
import { SuitSpade } from './icons.jsx';

export default function Table({
  layout,
  tableContainerRef,
  tableRef,
  gameState,
  newCardIndices,
  prevCommunityLengthRef,
}) {
  return (
    <div ref={tableContainerRef} className="relative w-full h-full">
      {/* Outer rail */}
      <div
        ref={tableRef}
        className={`absolute rounded-[50%] game-table ${layout?.mobile ? '' : 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[62%] h-[48%]'}`}
        style={{
          ...(layout?.mobile
            ? { left: layout.cx - layout.a, top: layout.cy - layout.b, width: layout.a * 2, height: layout.b * 2 }
            : {}),
          padding: layout?.mobile ? '8px' : '16px',
          background: 'var(--table-rim)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.6), 0 0 50px var(--accent-soft)',
          border: '1px solid rgba(0,0,0,0.65)',
        }}
      >
        {/* Inner felt */}
        <div
          className="w-full h-full rounded-[50%] flex items-center justify-center"
          style={{
            background: 'var(--table-felt)',
            boxShadow:
              'inset 0 4px 18px rgba(0,0,0,0.65), inset 0 0 90px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.08)',
            border: '1px solid rgba(0,0,0,0.5)',
          }}
        >
          {/* Betting line */}
          <div
            className="absolute rounded-[50%] pointer-events-none"
            style={{
              inset: '11%',
              border: '1.5px solid rgba(255,255,255,0.09)',
            }}
          />
          <SuitSpade
            size={layout?.mobile ? Math.round(layout.a * 0.42) : 96}
            style={{
              position: 'absolute',
              top: layout?.mobile ? '23%' : '12%',
              opacity: 'var(--table-emblem-opacity, 0.06)',
              color: '#ffffff',
              pointerEvents: 'none',
            }}
          />

          <div
            className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 z-10 ${layout?.mobile ? 'compact-cards' : ''}`}
            style={layout?.mobile ? { '--card-w': `${layout.commW}px`, '--card-h': `${layout.commH}px` } : undefined}
          >
            {/* Cinco lugares reservados para as cartas comunitárias */}
            <div
              className={`flex ${layout?.mobile ? '' : 'gap-2.5 p-2'}`}
              style={layout?.mobile ? { gap: layout.commGap } : undefined}
              data-testid="community-cards"
            >
              {[0, 1, 2, 3, 4].map((i) => {
                const card = gameState.communityCards[i];
                return card ? (
                  <div key={i} className={newCardIndices.includes(i) ? 'card-reveal-spin' : ''}
                    style={{ animationDelay: newCardIndices.includes(i) ? `${(i - (prevCommunityLengthRef.current - newCardIndices.length)) * 0.15}s` : '0s' }}>
                    <Card rank={card.rank} suit={card.suit} isCommunity={true} />
                  </div>
                ) : (
                  <div key={i} className="comm-slot" aria-hidden="true" />
                );
              })}
            </div>
            <div className="pot-pill" data-testid="pot">
              <span className="pot-chips" aria-hidden="true"><i /><i /><i /></span>
              <span className="pot-pill-text">Pote <b>{Number(gameState.totalPot || 0).toLocaleString('pt-BR')}</b></span>
            </div>
            <div className="table-phase" aria-hidden="true">{gameState.handInProgress ? '' : 'Aguardando mão'}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
