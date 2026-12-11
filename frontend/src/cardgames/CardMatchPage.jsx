// Mesa de Truco ou Pife (/cartas/:matchId). O servidor manda o estado de cada jogador (só o que ele pode ver);
// a página reenvia "cg:resync" ao abrir e a cada reconexão.
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { GAME_NAME, WALLET_SHORT, isTruco, fmt, send } from './cardUtils.js';
import TrucoTable from './TrucoTable.jsx';
import PifeTable from './PifeTable.jsx';
import '../styles/cards.css';

const CANCEL = { server_restart: 'O servidor reiniciou: partida cancelada e entradas devolvidas.', draw_limit: 'Partida empatada pelo limite de rodadas: entradas devolvidas.', empty: 'Partida cancelada.' };

export default function CardMatchPage({ ws }) {
  const { matchId } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [toast, setToast] = useState('');
  const [missing, setMissing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [suggestion, setSuggestion] = useState(undefined);
  const skew = useRef(0);
  const toastTimer = useRef(null);

  const say = useCallback((text) => { setToast(text); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 4000); }, []);
  const act = useCallback((type, extra = {}) => { if (!send(ws, { type, ...extra })) say('Sem conexão. Reconectando…'); }, [ws, say]);

  useEffect(() => {
    if (!ws) return undefined;
    const resync = () => send(ws, { type: 'cg:resync', matchId });
    const onMsg = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === 'joined') resync(); // reconectou e autenticou de novo
      else if (d.type === 'cg:state') {
        if (d.state.matchId !== matchId) return;
        skew.current = d.state.now - Date.now();
        setState(d.state); setMissing(false);
      } else if (d.type === 'cg:error') {
        if (d.code === 'not_in_match' && !state) setMissing(true);
        else if (d.message) say(d.message);
      } else if (d.type === 'cg:left') {
        // saiu na espera: volta ao salão; desistiu em jogo: fica para ver o resultado
        if (!d.forfeit) navigate('/lobby', { state: { cardGame: state?.game } });
      } else if (d.type === 'cg:suggestion') setSuggestion(d.suggestion);
    };
    ws.addEventListener('message', onMsg);
    if (ws.readyState === WebSocket.OPEN) resync();
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, matchId]); // eslint-disable-line react-hooks/exhaustive-deps

  // relógio da vez
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);
  const secondsLeft = state?.deadline ? Math.max(0, Math.ceil((state.deadline - (Date.now() + skew.current)) / 1000)) : null;

  if (missing) {
    return (
      <div className="cg-page cg-center">
        <p>Esta partida não está mais disponível.</p>
        <button type="button" className="lobby-silver-btn" onClick={() => navigate('/lobby')}>Voltar ao salão</button>
      </div>
    );
  }
  if (!state) return <div className="cg-page cg-center" role="status">Carregando a mesa…</div>;

  const over = state.status === 'settled' || state.status === 'cancelled';
  const leave = () => { setLeaving(false); act('cg:leave'); };
  const me = state.players.find((p) => p.me);
  const winnerMine = state.table && (isTruco(state.game) ? state.table.winnerTeam === (me?.team ?? -1) : state.table.winner === state.mySeat);

  return (
    <div className={`cg-page cg-${state.game}`} data-testid="cg-match" data-status={state.status}>
      <header className="cg-head">
        <button type="button" className="cg-icon-btn" aria-label={over ? 'Voltar ao salão' : 'Sair da partida'} onClick={() => (over ? navigate('/lobby', { state: { cardGame: state.game } }) : setLeaving(true))} data-testid="cg-exit">←</button>
        <div className="cg-head-t">
          <b>{GAME_NAME[state.game]}</b>
          <span className="cg-muted">{state.tableName} · {WALLET_SHORT[state.wallet]} · entrada {fmt(state.entry)}</span>
        </div>
        {secondsLeft != null && state.status === 'running' && <span className={`cg-clock ${secondsLeft <= 5 ? 'is-low' : ''}`} aria-label={`${secondsLeft} segundos`} data-testid="cg-clock">{secondsLeft}s</span>}
      </header>

      {state.status === 'waiting' && (
        <div className="cg-waiting" data-testid="cg-waiting">
          <p className="cg-big">Aguardando jogadores: {state.players.length} de {state.seats}</p>
          <ul className="cg-wait-list">{state.players.map((p) => <li key={p.seat}>{p.name}{p.me ? ' (você)' : ''}{isTruco(state.game) ? ` · dupla ${p.team === 0 ? 'A' : 'B'}` : ''}</li>)}</ul>
          <p className="cg-muted">Prêmio: {fmt(state.split.net)} fichas{isTruco(state.game) ? ' para a dupla vencedora' : ''} · taxa da casa {state.feePct}%.</p>
          <button type="button" className="lobby-outline-btn" onClick={leave} data-testid="cg-leave-waiting">Sair e receber a entrada de volta</button>
        </div>
      )}

      {state.table && isTruco(state.game) && <TrucoTable state={state} act={act} />}
      {state.table && state.game === 'pife' && <PifeTable state={state} act={act} suggestion={suggestion} clearSuggestion={() => setSuggestion(undefined)} />}

      {state.events?.length > 0 && (
        <ol className="cg-log" aria-label="Últimos lances" aria-live="polite">
          {state.events.slice(-4).map((e, i) => <li key={`${e.at}-${i}`}>{e.text}</li>)}
        </ol>
      )}

      {over && (
        <div className="cg-sheet-bg">
          <div className="cg-sheet" role="dialog" aria-modal="true" aria-labelledby="cg-over-t" data-testid="cg-over">
            {state.status === 'cancelled' ? (
              <><h2 id="cg-over-t" className="cg-h2">Partida cancelada</h2><p>{CANCEL[state.cancelReason] || 'Entradas devolvidas.'}</p></>
            ) : (
              <>
                <h2 id="cg-over-t" className="cg-h2">{winnerMine ? (isTruco(state.game) ? 'Sua dupla venceu!' : 'Você venceu!') : 'Não foi desta vez'}</h2>
                {isTruco(state.game) && <p className="cg-big">Placar: {state.table.score[me?.team ?? 0]} × {state.table.score[1 - (me?.team ?? 0)]}</p>}
                <p data-testid="cg-prize">{state.prizes?.mine ? `Prêmio: ${fmt(state.prizes.mine)} fichas (${WALLET_SHORT[state.wallet]}).` : 'Sem prêmio nesta partida.'}</p>
              </>
            )}
            <button type="button" className="lobby-silver-btn" onClick={() => navigate('/lobby', { state: { cardGame: state.game } })} data-testid="cg-over-back">Voltar ao salão</button>
          </div>
        </div>
      )}

      {leaving && (
        <div className="cg-sheet-bg" onClick={() => setLeaving(false)}>
          <div className="cg-sheet" role="dialog" aria-modal="true" aria-labelledby="cg-leave-t" onClick={(e) => e.stopPropagation()}>
            <h2 id="cg-leave-t" className="cg-h2">{state.status === 'running' ? 'Desistir da partida?' : 'Sair da partida?'}</h2>
            <p>{state.status === 'running'
              ? `Sair agora conta como desistência: ${isTruco(state.game) ? 'sua dupla perde' : 'você perde'} e a entrada fica no prêmio.`
              : 'A partida ainda não começou: sua entrada volta para a carteira.'}</p>
            <div className="cg-row">
              <button type="button" className="lobby-outline-btn flex-1" onClick={() => setLeaving(false)}>Continuar</button>
              <button type="button" className="lobby-silver-btn flex-1" onClick={leave} data-testid="cg-leave-ok">{state.status === 'running' ? 'Desistir' : 'Sair'}</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="cg-toast" role="alert">{toast}</div>}
    </div>
  );
}
