import React, { useEffect, useState } from 'react';

const IDLE = '/dealer/dealer-idle.png';
const STRIP = '/dealer/dealer-strip.png';

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

// Dealer do Submundo (sprite): pose estática (dealer-idle) sempre visível por baixo; a animação de
// distribuição (tira de 6 quadros) só entra quando a tira terminou de carregar e o movimento não está reduzido.
// `dealKey` muda a cada evento de distribuição do jogo e reinicia a animação, sem bloquear nada.
export default function Dealer({ dealKey = 0, size = 84, style }) {
  const reduced = usePrefersReducedMotion();
  const [stripReady, setStripReady] = useState(false);
  useEffect(() => {
    const im = new Image();
    im.onload = () => setStripReady(true);
    im.src = STRIP;
  }, []);
  const animate = stripReady && !reduced && dealKey > 0;
  return (
    <div className="dealer" style={{ width: size, height: size, ...style }} data-testid="dealer" data-dealing={animate ? String(dealKey) : ''} data-reduced={reduced ? '1' : '0'} role="img" aria-label="Dealer do Submundo">
      <img className="dealer-idle" src={IDLE} alt="" width={size} height={size} draggable="false" />
      {animate && <div key={dealKey} className="dealer-anim" style={{ backgroundImage: `url(${STRIP})` }} data-testid="dealer-anim" />}
    </div>
  );
}
