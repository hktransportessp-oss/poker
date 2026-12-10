import React, { useEffect, useRef, useState } from 'react';
import Dealer from './Dealer.jsx';
import Card from './Card.jsx';
import ChipStack from './ChipStack.jsx';

export default function Table({
  layout,
  tableContainerRef,
  tableRef,
  gameState,
  newCardIndices,
  prevCommunityLengthRef,
}) {
  // Eventos de distribuição já existentes no jogo: começo da mão e novas cartas comunitárias.
  const [dealKey, setDealKey] = useState(0);
  const prevHand = useRef(false);
  const prevComm = useRef(0);
  const hand = !!gameState?.handInProgress;
  const commLen = gameState?.communityCards?.length || 0;
  useEffect(() => {
    if (hand && !prevHand.current) setDealKey((k) => k + 1);
    prevHand.current = hand;
  }, [hand]);
  useEffect(() => {
    if (commLen > prevComm.current) setDealKey((k) => k + 1);
    prevComm.current = commLen;
  }, [commLen]);
  // O dealer ocupa a faixa livre do topo da mesa: entre os assentos de cima e as cartas comunitárias.
  // Mede o que está na tela e encolhe até não encostar em assento, avatar, carta ou pote.
  const [dealerBox, setDealerBox] = useState(null);
  const playersCount = gameState?.players?.length || 0;
  const betsKey = (gameState?.players || []).map((p) => (p.folded ? 0 : p.currentBet || 0)).join(',');
  useEffect(() => {
    let raf = 0;
    const fit = () => {
      const rail = tableRef?.current; const comm = document.querySelector('[data-testid=community-cards]');
      if (!rail || !comm) return;
      const R = rail.getBoundingClientRect(), C = comm.getBoundingClientRect();
      // As fichas de aposta também contam: o dealer não pode ficar na frente de uma aposta.
      const obstacles = [...document.querySelectorAll('[data-testid^=seat-], .seat2-avatar, [data-testid=bet-marker]')].map((e) => e.getBoundingClientRect());
      const max = layout?.mobile ? Math.round(layout.a * 0.56) : 112;
      const cx = R.left + R.width / 2, bottom = C.top - 6;
      for (let s = max; s >= 34; s -= 3) {
        const box = { l: cx - s / 2, r: cx + s / 2, t: bottom - s, b: bottom };
        const hit = obstacles.some((o) => Math.min(box.r, o.right) - Math.max(box.l, o.left) > 1 && Math.min(box.b, o.bottom) - Math.max(box.t, o.top) > 1);
        if (!hit && box.t > R.top) { setDealerBox((p) => (p && p.size === s && Math.abs(p.top - (box.t - R.top)) < 1 ? p : { size: s, left: box.l - R.left, top: box.t - R.top })); return; }
      }
      setDealerBox(null);
    };
    const timers = [];
    const run = () => {
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => requestAnimationFrame(fit));
      // os assentos deslizam por 300ms ao mudar o layout: remede depois que assentarem
      timers.forEach(clearTimeout); timers.length = 0;
      timers.push(setTimeout(fit, 380), setTimeout(fit, 1000));
    };
    run();
    window.addEventListener('resize', run);
    return () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); window.removeEventListener('resize', run); };
  }, [layout, playersCount, tableRef, gameState?.handInProgress, betsKey]);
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
          {dealerBox && (
            <Dealer
              dealKey={dealKey}
              size={dealerBox.size}
              style={{ position: 'absolute', top: dealerBox.top, left: dealerBox.left, pointerEvents: 'none', zIndex: 1 }}
            />
          )}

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
            {gameState.rake && (
              <div className="rake-note" data-testid="rake-note">
                {!gameState.handInProgress && gameState.lastRake > 0
                  ? `Taxa da casa nesta mão: ${Number(gameState.lastRake).toLocaleString('pt-BR')}`
                  : `Taxa da casa ${String(gameState.rake.percent).replace('.', ',')}%${gameState.rake.cap ? `, máx. ${Number(gameState.rake.cap).toLocaleString('pt-BR')}` : ''}, só com flop`}
              </div>
            )}
            <div className="table-phase" aria-hidden="true">{gameState.handInProgress ? '' : 'Aguardando mão'}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
