// Mesa do Truco 2×2 (Paulista e Mineiro). Você embaixo, parceiro em cima, adversários dos lados.
import React, { useState } from 'react';
import Card from '../components/Card.jsx';
import { SUIT, cardLabel } from './cardUtils.js';

const POS = ['bottom', 'right', 'top', 'left']; // posição relativa ao seu lugar (sentido dos lugares)

function PlayCard({ c, covered }) {
  if (!c) return <div className="cg-card-wrap" aria-label="carta coberta"><Card hidden /></div>;
  return (
    <div className={`cg-card-wrap ${covered ? 'is-covered' : ''}`} aria-label={`${cardLabel(c.value, c.suit)}${covered ? ', coberta' : ''}`}>
      <Card rank={c.value} suit={SUIT[c.suit]} />
    </div>
  );
}

export default function TrucoTable({ state, act }) {
  const t = state.table;
  const [selected, setSelected] = useState(null);
  const mySeat = state.mySeat;
  const myTeam = mySeat % 2;
  const rel = (seat) => POS[(seat - mySeat + 4) % 4];
  const nameOf = (seat) => state.players.find((p) => p.seat === seat)?.name || '—';
  const online = (seat) => state.players.find((p) => p.seat === seat)?.online !== false;
  const unit = t.variant === 'mineiro' ? 'tentos' : 'pontos';
  const valueText = t.value === 'match' ? 'vale a partida' : `vale ${t.value}`;
  const myTurn = t.phase === 'play' && t.turn === mySeat;
  const responder = t.phase === 'raise' && t.pending && t.pending.fromTeam !== myTeam;
  const deciding = t.phase === 'decide' && t.specialTeam === myTeam && !t.myVote;
  const play = (covered) => { if (selected) { act('cg:play', { cardId: selected, covered }); setSelected(null); } };
  const special = t.special === 'ferro' ? 'Mão de Ferro: cartas às cegas, quem vencer a mão vence a partida.'
    : t.special === 'dez' ? 'Dez a dez: mão vale 4, sem truco.'
      : t.special === 'decide' ? (t.variant === 'paulista' ? 'Mão de 11' : 'Mão de 10') : null;

  return (
    <div className="cg-truco" data-testid="cg-truco">
      <div className="cg-score" aria-label="Placar">
        <div className={`cg-score-side ${t.winnerTeam === myTeam ? 'is-win' : ''}`}><span>Nós</span><b data-testid="cg-score-us">{t.score[myTeam]}</b></div>
        <div className="cg-score-mid">
          <span>{valueText}{t.valueName ? ` · ${t.valueName}` : ''}</span>
          <span className="cg-muted">até {t.target} {unit} · mão {t.handNumber}</span>
        </div>
        <div className="cg-score-side"><span>Eles</span><b data-testid="cg-score-them">{t.score[1 - myTeam]}</b></div>
      </div>
      {special && <p className="cg-banner" data-testid="cg-special">{special}</p>}

      <div className="cg-felt">
        {[0, 1, 2, 3].filter((s) => s !== mySeat).map((s) => (
          <div key={s} className={`cg-seat cg-seat-${rel(s)} ${t.turn === s && t.phase === 'play' ? 'is-turn' : ''}`} data-testid={`cg-seat-${rel(s)}`}>
            <span className="cg-seat-name">{nameOf(s)}{!online(s) && <em className="cg-off"> · sem conexão</em>}</span>
            <span className="cg-muted">{s % 2 === myTeam ? 'parceiro' : 'adversário'} · {t.handCounts[s]} {t.handCounts[s] === 1 ? 'carta' : 'cartas'}</span>
          </div>
        ))}
        <div className="cg-center">
          {t.vira && (
            <div className="cg-vira" aria-label={`Vira: ${cardLabel(t.vira.value, t.vira.suit)}. Manilha: ${t.manilha}`}>
              <PlayCard c={t.vira} />
              <span className="cg-muted">vira · manilha {t.manilha}</span>
            </div>
          )}
          {t.variant === 'mineiro' && <span className="cg-muted cg-manilhas">manilhas 4♣ 7♥ A♠ 7♦</span>}
          <div className="cg-trick" aria-label="Cartas na mesa">
            {t.current.map((p) => <div key={p.seat} className={`cg-trick-${rel(p.seat)}`}><PlayCard c={p.card} covered={p.covered} /></div>)}
          </div>
          <ol className="cg-vazas" aria-label="Vazas">
            {[0, 1, 2].map((i) => {
              const v = t.vazas[i];
              const txt = !v ? '·' : v.winnerTeam === null ? '=' : v.winnerTeam === myTeam ? '✓' : '✗';
              return <li key={i} className={v ? (v.winnerTeam === null ? 'is-tie' : v.winnerTeam === myTeam ? 'is-us' : 'is-them') : ''} aria-label={!v ? `vaza ${i + 1} por jogar` : v.winnerTeam === null ? `vaza ${i + 1} empatada` : v.winnerTeam === myTeam ? `vaza ${i + 1} nossa` : `vaza ${i + 1} deles`}>{txt}</li>;
            })}
          </ol>
        </div>
      </div>

      {t.partnerHand && (
        <div className="cg-partner" data-testid="cg-partner-hand">
          <span className="cg-muted">Cartas do parceiro</span>
          <div className="cg-hand cg-hand-sm">{t.partnerHand.map((c, i) => <PlayCard key={i} c={c} />)}</div>
        </div>
      )}

      <div className="cg-actions" data-testid="cg-actions">
        {t.pending && (
          <p className="cg-big" role="status">{t.pending.fromTeam === myTeam ? `Vocês pediram ${t.pending.name}. Aguardando a resposta.` : `${nameOf(t.pending.from)} pediu ${t.pending.name}!`}</p>
        )}
        {responder && (
          <div className="cg-row">
            <button type="button" className="lobby-silver-btn" onClick={() => act('cg:respond', { answer: 'accept' })} data-testid="cg-accept">Aceitar</button>
            <button type="button" className="lobby-outline-btn" onClick={() => act('cg:respond', { answer: 'run' })} data-testid="cg-run">Correr</button>
            {t.nextRaise && t.pending && t.pending.to !== 'match' && <button type="button" className="lobby-outline-btn" onClick={() => act('cg:respond', { answer: 'raise' })} data-testid="cg-reraise">Aumentar</button>}
          </div>
        )}
        {deciding && (
          <div>
            <p className="cg-big">Sua dupla está com {t.variant === 'paulista' ? '11' : '10'}. Jogar esta mão{t.variant === 'paulista' ? ' (vale 3)' : ' (vale 4)'} ou correr?</p>
            <div className="cg-row">
              <button type="button" className="lobby-silver-btn" onClick={() => act('cg:decide', { choice: 'play' })} data-testid="cg-decide-play">Jogar</button>
              <button type="button" className="lobby-outline-btn" onClick={() => act('cg:decide', { choice: 'run' })} data-testid="cg-decide-run">Correr</button>
            </div>
          </div>
        )}
        {t.phase === 'decide' && !deciding && <p className="cg-muted" role="status">{t.specialTeam === myTeam ? 'Aguardando seu parceiro decidir.' : 'A outra dupla está decidindo se joga a mão.'}</p>}
        {myTurn && (
          <div className="cg-row">
            <button type="button" className="lobby-silver-btn" disabled={!selected} onClick={() => play(false)} data-testid="cg-play">Jogar carta</button>
            {t.canCover && <button type="button" className="lobby-outline-btn" disabled={!selected} onClick={() => play(true)} data-testid="cg-cover">Jogar coberta</button>}
            {t.canRaise && <button type="button" className="lobby-outline-btn cg-truco-btn" onClick={() => act('cg:truco')} data-testid="cg-truco-ask">{t.nextRaise?.name || 'Truco'}!</button>}
          </div>
        )}
        {t.phase === 'play' && !myTurn && <p className="cg-muted" role="status">Vez de {nameOf(t.turn)}.</p>}
        {t.phase === 'handOver' && t.result && <p className="cg-big" role="status">{t.result.winTeam === null ? 'Mão empatada.' : t.result.winTeam === myTeam ? 'Mão de vocês!' : 'Mão deles.'}</p>}
      </div>

      <div className="cg-hand" role="group" aria-label="Suas cartas" data-testid="cg-my-hand">
        {t.myHand.map((c) => (
          <button key={c.id} type="button" className={`cg-hand-card ${selected === c.id ? 'is-sel' : ''}`} aria-pressed={selected === c.id}
            aria-label={c.hidden ? 'carta às cegas' : cardLabel(c.value, c.suit)} disabled={!myTurn}
            onClick={() => setSelected(selected === c.id ? null : c.id)} onDoubleClick={() => { setSelected(c.id); act('cg:play', { cardId: c.id, covered: false }); setSelected(null); }}>
            {c.hidden ? <Card hidden /> : <Card rank={c.value} suit={SUIT[c.suit]} isSelf />}
          </button>
        ))}
      </div>
    </div>
  );
}
