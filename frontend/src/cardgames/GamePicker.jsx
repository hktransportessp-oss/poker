// Seletor de jogos do salão: um cartão por modalidade, com a miniatura da mesa e o nome completo.
// As miniaturas usam o mesmo componente de carta das mesas do Submundo.
import '../styles/gamepicker.css';
import React from 'react';
import Card from '../components/Card.jsx';
import { GAMES } from './cardUtils.js';

const C = ({ r, s, tilt, back }) => (
  <span className="gp-card" style={tilt ? { transform: `rotate(${tilt}deg)` } : undefined}>
    {back ? <Card hidden /> : <Card rank={r} suit={s} />}
  </span>
);

/** Miniatura da mesa de cada jogo: o que é característico daquela modalidade. */
function Thumb({ game }) {
  if (game === 'poker') {
    return (
      <div className="gp-cards">
        <C r="A" s="♠" /><C r="K" s="♥" /><C r="Q" s="♠" /><C r="8" s="♦" /><C r="2" s="♣" />
        <span className="gp-chips" aria-hidden="true"><i /><i /></span>
      </div>
    );
  }
  if (game === 'truco_paulista') {
    return (
      <div className="gp-cards">
        <span className="gp-vira"><C r="Q" s="♦" tilt={-12} /></span>
        <C r="J" s="♣" /><C r="J" s="♥" />
      </div>
    );
  }
  if (game === 'truco_mineiro') return <div className="gp-cards"><C r="4" s="♣" /><C r="7" s="♥" /><C r="A" s="♠" /><C r="7" s="♦" /></div>;
  if (game === 'pife') {
    return (
      <div className="gp-cards">
        <span className="gp-pile"><C back /></span>
        <span className="gp-gap" /><C r="8" s="♥" /><C r="9" s="♥" /><C r="10" s="♥" />
      </div>
    );
  }
  return (
    <div className="gp-bj">
      <div className="gp-cards"><C r="A" s="♠" /><C back /></div>
      <div className="gp-cards"><C r="K" s="♥" /><C r="9" s="♣" /></div>
    </div>
  );
}

export default function GamePicker({ game, onChoose }) {
  return (
    <div className="gp" role="group" aria-label="Escolha o jogo" data-testid="game-picker">
      {GAMES.map((g) => (
        <button key={g.id} type="button" className={`gp-item gp-${g.id} ${game === g.id ? 'is-on' : ''}`} aria-pressed={game === g.id}
          aria-controls="game-panel" onClick={() => onChoose(g.id)} data-testid={`game-tab-${g.id}`}>
          <span className="gp-thumb" aria-hidden="true"><span className="gp-felt"><Thumb game={g.id} /></span></span>
          <span className="gp-text">
            <span className="gp-name">{g.name}</span>
            <span className="gp-sub">{g.sub}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
