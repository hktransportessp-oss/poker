// Mesa da página inicial: uma mão fictícia vista do seu lugar, no mesmo desenho da mesa real
// (feltro grafite, aro prata, retratos do jogo, cinco lugares de cartas comunitárias).
// Nada aqui cria partida nem lê saldo. Coordenadas em % do contêiner vertical; tamanhos em cqw.
import React from 'react';
import Avatar from './Avatar.jsx';

// Adversários com os nomes dos próprios retratos; "Você" fica embaixo, como na partida.
const SEATS = [
  { id: 'cartola', name: 'Cartola', chips: '8,4K', x: 50, y: 9, bet: { v: '200' } },
  { id: 'dama', name: 'Dama', chips: '3,1K', x: 14, y: 27 },
  { id: 'veterano', name: 'Veterano', chips: '12K', x: 86, y: 27, folded: true },
  { id: 'blefadora', name: 'Blefadora', chips: '5,6K', x: 14, y: 66, dealer: true },
  { id: 'sombra', name: 'Sombra', chips: '960', x: 86, y: 66, folded: true },
];
const FLOP = [{ r: 'J', s: '♥' }, { r: '10', s: '♥' }, { r: '3', s: '♣' }];
const HAND = [{ r: 'K', s: '♥' }, { r: 'Q', s: '♥' }];
const red = (s) => s === '♥' || s === '♦';
const pos = (x, y) => ({ left: `${x}%`, top: `${y}%` });

function Face({ r, s, className = '', style }) {
  return (
    <span className={`hc-face ${red(s) ? 'is-red' : ''} ${className}`} style={style}>
      <span className="hc-idx">{r}<br />{s}</span>
      <span className="hc-pip" aria-hidden="true">{s}</span>
    </span>
  );
}

export default function HomeTable() {
  const label = 'Exemplo de mão: você tem rei e dama de copas; no flop saíram valete e dez de copas e três de paus. Pote de 1.200 fichas, sua vez de pagar 200.';
  return (
    <figure className="ht" data-testid="home-table" role="img" aria-label={label}>
      <div className="ht-rim" aria-hidden="true"><div className="ht-felt" /></div>

      <div className="ht-board" aria-hidden="true" style={pos(50, 44)}>
        {FLOP.map((c, i) => <Face key={i} {...c} className="hc-deal" style={{ '--i': i }} />)}
        <span className="hc-slot" /><span className="hc-slot" />
      </div>
      <div className="ht-pot" aria-hidden="true" style={pos(50, 54)}><i />Pote <b>1.200</b></div>

      {SEATS.map((s) => (
        <div key={s.id} className={`hs ${s.folded ? 'is-folded' : ''}`} style={pos(s.x, s.y)} aria-hidden="true">
          <span className="hs-av"><Avatar kind={s.id} size={64} mood={s.folded ? 'fold' : 'idle'} /></span>
          {!s.folded && <span className="hs-backs"><i /><i /></span>}
          <span className="hs-plate">
            <b>{s.name}</b><span>{s.folded ? 'Desistiu' : s.chips}</span>
            {s.dealer && <em className="hs-btn">D</em>}
          </span>
          {s.bet && <span className="ht-bet"><i />{s.bet.v}</span>}
        </div>
      ))}

      <div className="hs hs--me" style={pos(50, 87)} aria-hidden="true">
        <span className="hs-av"><Avatar kind="estrategista" size={72} mood="turn" /></span>
        <span className="hs-hand">{HAND.map((c, i) => <Face key={i} {...c} />)}</span>
        <span className="hs-plate"><b>Você</b><span>4,8K</span><span className="hs-clock">15s</span></span>
        <span className="hs-turn">Sua vez</span>
      </div>
    </figure>
  );
}
