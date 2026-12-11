// Mesa do Pife 1×1: monte, descarte, sua mão e a batida (o servidor confere a mão inteira).
import React, { useState, useMemo, useEffect } from 'react';
import Card from '../components/Card.jsx';
import { SUIT, pifeRank, cardLabel, fmt } from './cardUtils.js';

const SUIT_ORDER = { P: 0, C: 1, E: 2, O: 3 };

export default function PifeTable({ state, act, suggestion, clearSuggestion }) {
  const t = state.table;
  const [selected, setSelected] = useState(null);
  const [sortBy, setSortBy] = useState('suit');
  const myTurn = t.turn === state.mySeat && t.phase !== 'over';
  const opp = state.players.find((p) => !p.me);
  const hand = useMemo(() => [...t.myHand].sort((a, b) => (sortBy === 'suit'
    ? SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || a.rank - b.rank
    : a.rank - b.rank || SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit])), [t.myHand, sortBy]);
  const byId = useMemo(() => new Map(t.myHand.map((c) => [c.id, c])), [t.myHand]);
  useEffect(() => { if (t.phase !== 'discard') clearSuggestion(); }, [t.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = (c) => cardLabel(pifeRank(c.rank), c.suit);
  const face = (c) => <Card rank={pifeRank(c.rank)} suit={SUIT[c.suit]} isSelf />;

  return (
    <div className="cg-pife" data-testid="cg-pife">
      <div className="cg-seat cg-seat-top" data-testid="cg-opponent">
        <span className="cg-seat-name">{opp?.name || 'Adversário'}{opp && !opp.online && <em className="cg-off"> · sem conexão</em>}</span>
        <span className="cg-muted">{t.handCounts[1 - state.mySeat]} cartas{t.turn !== state.mySeat && t.phase !== 'over' ? ' · jogando' : ''}</span>
      </div>

      <div className="cg-piles">
        <button type="button" className="cg-pile" disabled={!myTurn || t.phase !== 'draw'} onClick={() => act('cg:draw', { from: 'stock' })} data-testid="cg-draw-stock"
          aria-label={`Comprar do monte (${t.stockCount} cartas)`}>
          <Card hidden /><span className="cg-muted">Monte · {t.stockCount}</span>
        </button>
        <button type="button" className="cg-pile" disabled={!myTurn || t.phase !== 'draw' || !t.discardTop} onClick={() => act('cg:draw', { from: 'discard' })} data-testid="cg-draw-discard"
          aria-label={t.discardTop ? `Pegar do descarte: ${cardLabel(pifeRank(t.discardTop.rank), t.discardTop.suit)}` : 'Descarte vazio'}>
          {t.discardTop ? <Card rank={pifeRank(t.discardTop.rank)} suit={SUIT[t.discardTop.suit]} /> : <div className="card-size cg-empty" />}
          <span className="cg-muted">Descarte</span>
        </button>
      </div>

      <div className="cg-actions">
        {myTurn && t.phase === 'draw' && <p className="cg-big" role="status">Sua vez: compre do monte ou pegue o descarte.</p>}
        {myTurn && t.phase === 'discard' && (
          <div className="cg-row">
            <button type="button" className="lobby-silver-btn" disabled={!selected || selected === t.takenFromDiscard} onClick={() => { act('cg:discard', { cardId: selected }); setSelected(null); }} data-testid="cg-discard">Descartar</button>
            <button type="button" className="lobby-outline-btn" onClick={() => act('cg:suggest')} data-testid="cg-knock-check">Bater</button>
          </div>
        )}
        {!myTurn && t.phase !== 'over' && <p className="cg-muted" role="status">Vez de {opp?.name || 'adversário'}.</p>}
        {suggestion === null && <p className="cg-alert" role="alert" data-testid="cg-no-knock">Ainda não dá para bater: as cartas não fecham em trincas e sequências.</p>}
        {suggestion && (
          <div className="cg-knock" data-testid="cg-knock">
            <p className="cg-big">Sua batida:</p>
            {suggestion.groups.map((g, i) => <div key={i} className="cg-hand cg-hand-sm">{g.map((id) => byId.get(id) && <div key={id} className="cg-card-wrap">{face(byId.get(id))}</div>)}</div>)}
            {suggestion.discardId && byId.get(suggestion.discardId) && <p className="cg-muted">Descarte: {label(byId.get(suggestion.discardId))}</p>}
            <div className="cg-row">
              <button type="button" className="lobby-outline-btn flex-1" onClick={clearSuggestion}>Agora não</button>
              <button type="button" className="lobby-silver-btn flex-1" onClick={() => { act('cg:knock', { groups: suggestion.groups, discardId: suggestion.discardId }); clearSuggestion(); }} data-testid="cg-knock-ok">Bater</button>
            </div>
          </div>
        )}
        {t.phase === 'over' && t.knock && (
          <div className="cg-knock" aria-label="Batida vencedora">{t.knock.map((g, i) => <div key={i} className="cg-hand cg-hand-sm">{g.map((c, j) => <div key={j} className="cg-card-wrap">{face(c)}</div>)}</div>)}</div>
        )}
      </div>

      <div className="cg-hand-tools">
        <span className="cg-muted">{t.myHand.length} cartas · {fmt(t.turns)} de {fmt(t.maxTurns)} rodadas</span>
        <button type="button" className="cg-link" onClick={() => setSortBy(sortBy === 'suit' ? 'rank' : 'suit')} data-testid="cg-sort">Ordenar por {sortBy === 'suit' ? 'valor' : 'naipe'}</button>
      </div>
      <div className="cg-hand cg-hand-pife" role="group" aria-label="Suas cartas" data-testid="cg-my-hand">
        {hand.map((c) => (
          <button key={c.id} type="button" className={`cg-hand-card ${selected === c.id ? 'is-sel' : ''} ${c.id === t.takenFromDiscard ? 'is-new' : ''}`}
            aria-pressed={selected === c.id} aria-label={`${label(c)}${c.id === t.takenFromDiscard ? ', pega do descarte' : ''}`}
            onClick={() => setSelected(selected === c.id ? null : c.id)}>
            {face(c)}
          </button>
        ))}
      </div>
    </div>
  );
}
