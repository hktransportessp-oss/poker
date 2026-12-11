// Salão do Truco e do Pife: mesas Grátis e de Fichas compradas da modalidade, confirmação da entrada e saldo insuficiente.
import '../styles/cards.css';
import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { GAME_NAME, WALLET_NAME, WALLET_SHORT, isTruco, fmt, send } from './cardUtils.js';

const RULES = {
  truco_paulista: 'Duplas, baralho sem 8, 9 e 10, vira e manilhas. Partida até 12 pontos; truco vale 3, depois 6, 9 e 12.',
  truco_mineiro: 'Duplas, manilhas fixas (4♣, 7♥, A♠, 7♦). Partida até 12 tentos; a mão vale 2, truco 4, seis 8 e doze leva a partida.',
  pife: 'Um contra um, dois baralhos, 9 cartas. Compre, descarte e bata com todas as cartas em trincas e sequências.',
};

export default function CardLobby({ ws, game, onBuyChips }) {
  const navigate = useNavigate();
  const [tables, setTables] = useState(null);
  const [current, setCurrent] = useState(null);
  const [confirm, setConfirm] = useState(null); // mesa aguardando a confirmação
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null); // { message, code, need, have, wallet, table }
  const pendingRef = useRef(null);

  useEffect(() => {
    if (!ws) return undefined;
    const onMsg = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === 'cg:tables') { setTables(d.tables || []); setCurrent(d.current || null); }
      else if (d.type === 'cg:joined') { setBusy(false); setConfirm(null); navigate(`/cartas/${d.matchId}`); }
      else if (d.type === 'cg:error' && pendingRef.current) {
        setBusy(false);
        if (d.code === 'already_playing' && d.matchId) { navigate(`/cartas/${d.matchId}`); return; }
        setProblem({ ...d, table: pendingRef.current });
        setConfirm(null);
        pendingRef.current = null;
      }
    };
    const ask = () => send(ws, { type: 'cg:tables' });
    ws.addEventListener('message', onMsg);
    if (ws.readyState === WebSocket.OPEN) ask(); else ws.addEventListener('open', ask, { once: true });
    const t = setInterval(() => { if (!document.hidden) ask(); }, 8000);
    return () => { ws.removeEventListener('message', onMsg); ws.removeEventListener('open', ask); clearInterval(t); };
  }, [ws, navigate]);

  const join = (t) => {
    setBusy(true); setProblem(null);
    pendingRef.current = t;
    if (!send(ws, { type: 'cg:join', tableId: t.id, wallet: t.wallet })) { setBusy(false); setProblem({ message: 'Sem conexão. Tente de novo.', table: t }); }
  };

  const list = (tables || []).filter((t) => t.game === game);
  const groups = [['training', list.filter((t) => t.wallet === 'training')], ['purchased', list.filter((t) => t.wallet === 'purchased')]];

  return (
    <section className="cg-lobby mb-8" aria-labelledby="cg-lobby-t" data-testid={`cg-lobby-${game}`}>
      <h2 id="cg-lobby-t" className="cg-h2">{GAME_NAME[game]}</h2>
      <p className="cg-lede">{RULES[game]}</p>
      {current && (
        <button type="button" className="lobby-silver-btn mb-4" onClick={() => navigate(`/cartas/${current}`)} data-testid="cg-back-to-match">Voltar à sua partida</button>
      )}
      {problem && (
        <div role="alert" className="cg-alert" data-testid="cg-problem">
          <p>{problem.message}</p>
          {problem.code === 'insufficient_funds' && problem.wallet === 'purchased' && (
            <button type="button" className="lobby-silver-btn" data-testid="cg-buy"
              onClick={() => { const t = problem.table; setProblem(null); onBuyChips(() => setConfirm(t)); }}>
              Comprar fichas e voltar para esta mesa
            </button>
          )}
          {problem.code === 'insufficient_funds' && problem.wallet === 'training' && <p className="cg-muted">Pegue o bônus diário no menu para ganhar mais fichas de treino.</p>}
        </div>
      )}
      {tables === null && <p className="cg-muted" role="status">Carregando mesas…</p>}
      {groups.map(([w, ts]) => (
        <div key={w} className="mb-5">
          <h3 className="cg-h3">{WALLET_SHORT[w]}</h3>
          {ts.length === 0 && tables !== null && (
            <p className="cg-muted" data-testid={`cg-none-${w}`}>{w === 'purchased' ? 'Mesas com fichas compradas pausadas nesta modalidade.' : 'Nenhuma mesa grátis aberta.'}</p>
          )}
          <ul className="cg-tables">
            {ts.map((t) => (
              <li key={t.id} className="cg-table" data-testid={`cg-table-${t.id}`}>
                <div className="cg-table-main">
                  <b>{t.name}</b>
                  <span className="cg-muted">{t.seats === 4 ? '2 contra 2' : '1 contra 1'}{t.waiting ? ` · ${t.waiting} de ${t.seats} esperando` : ''}</span>
                </div>
                <dl className="cg-table-nums">
                  <div><dt>Entrada</dt><dd>{t.entry ? `${fmt(t.entry)} fichas` : 'grátis'}</dd></div>
                  <div><dt>Prêmio</dt><dd>{fmt(t.prize)}</dd></div>
                </dl>
                <button type="button" className="lobby-outline-btn" onClick={() => { setProblem(null); setConfirm(t); }} data-testid={`cg-enter-${t.id}`}>Entrar</button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {confirm && (
        <div className="cg-sheet-bg" onClick={() => !busy && setConfirm(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="cg-confirm-t" className="cg-sheet" data-testid="cg-confirm" onClick={(e) => e.stopPropagation()}>
            <h2 id="cg-confirm-t" className="cg-h2">Confirmar entrada</h2>
            <dl className="cg-confirm-list">
              <div><dt>Modalidade</dt><dd data-testid="cg-confirm-game">{GAME_NAME[confirm.game]}</dd></div>
              <div><dt>Mesa</dt><dd>{confirm.name}</dd></div>
              <div><dt>Carteira</dt><dd data-testid="cg-confirm-wallet">{WALLET_NAME[confirm.wallet]}</dd></div>
              <div><dt>Entrada</dt><dd data-testid="cg-confirm-entry">{fmt(confirm.entry)} fichas</dd></div>
              <div><dt>Prêmio</dt><dd data-testid="cg-confirm-prize">{isTruco(confirm.game)
                ? `${fmt(confirm.prize)} fichas para a dupla (${fmt(confirm.prizeEach)} para cada)`
                : `${fmt(confirm.prize)} fichas para quem vencer`}</dd></div>
              <div><dt>Taxa da casa</dt><dd data-testid="cg-confirm-fee">{confirm.feePct}% ({fmt(confirm.fee)} fichas)</dd></div>
            </dl>
            <p className="cg-muted cg-small">
              A entrada é cobrada uma vez. Se você sair antes de a partida começar, ou se ela for cancelada, a entrada volta para a mesma carteira.
              {isTruco(confirm.game) && ' Pedidos de truco mudam os pontos da mão, não a entrada.'}
              {' '}Sair no meio da partida conta como desistência.
            </p>
            <div className="cg-row">
              <button type="button" className="lobby-outline-btn flex-1" disabled={busy} onClick={() => setConfirm(null)}>Voltar</button>
              <button type="button" className="lobby-silver-btn flex-1" disabled={busy} onClick={() => join(confirm)} data-testid="cg-confirm-ok">{busy ? 'Entrando…' : 'Confirmar entrada'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
