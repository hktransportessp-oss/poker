// Salão do Blackjack 21: mesa Individual e Compartilhada, com fichas de treino e a regra da casa publicada.
import '../styles/cards.css';
import '../styles/blackjack.css';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmt, send } from './cardUtils.js';

export function RulesList({ rules }) {
  if (!rules) return null;
  return (
    <ul className="bj-rules" data-testid="bj-rules">
      <li>{rules.decks} baralhos, embaralhados pelo servidor.</li>
      <li>Dealer {rules.dealerHitsSoft17 ? 'compra' : 'para'} no 17 suave{rules.dealerPeeks ? ' e confere o blackjack quando mostra Ás ou 10' : ''}.</li>
      <li>Blackjack natural paga {rules.blackjackPayout}. Empate devolve a aposta.</li>
      <li>Pedir carta, Parar, Dobrar (com 2 cartas, inclusive depois de dividir) e Dividir pares (até {rules.maxSplitHands} mãos; ases recebem uma carta cada).</li>
      <li>{rules.insurance ? 'Seguro disponível contra Ás do dealer.' : 'Sem seguro.'} {rules.surrender ? 'Rendição permitida.' : 'Sem rendição.'}</li>
      <li>Apostas de {fmt(rules.minBet)} a {fmt(rules.maxBet)} fichas de treino, em múltiplos de {rules.betStep}. Assim o 3:2 sempre dá fichas inteiras: 10 paga 15, 50 paga 75.</li>
    </ul>
  );
}

export default function BlackjackLobby({ ws }) {
  const navigate = useNavigate();
  const [tables, setTables] = useState(null);
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    if (!ws) return undefined;
    const onMsg = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === 'bj:tables') { setTables(d.tables || []); setCurrent(d.current || null); }
      else if (d.type === 'bj:seated') { setBusy(null); pending.current = false; navigate('/21'); }
      else if (d.type === 'bj:error' && pending.current) { setBusy(null); pending.current = false; setProblem(d.message || 'Não foi possível sentar agora.'); }
    };
    const ask = () => send(ws, { type: 'bj:tables' });
    ws.addEventListener('message', onMsg);
    if (ws.readyState === WebSocket.OPEN) ask(); else ws.addEventListener('open', ask, { once: true });
    const t = setInterval(() => { if (!document.hidden) ask(); }, 8000);
    return () => { ws.removeEventListener('message', onMsg); ws.removeEventListener('open', ask); clearInterval(t); };
  }, [ws, navigate]);

  const sit = (t) => {
    setProblem(''); setBusy(t.id); pending.current = true;
    if (!send(ws, { type: 'bj:sit', tableId: t.id })) { setBusy(null); pending.current = false; setProblem('Sem conexão. Tente de novo.'); }
  };
  const rules = tables?.[0]?.rules;

  return (
    <section className="cg-lobby mb-8" aria-labelledby="bj-lobby-t" data-testid="bj-lobby">
      <h2 id="bj-lobby-t" className="cg-h2">Blackjack 21</h2>
      <p className="cg-lede">Você contra o dealer, com fichas de treino. Chegue mais perto de 21 do que ele sem passar.</p>
      {current && <button type="button" className="lobby-silver-btn mb-4" onClick={() => navigate('/21')} data-testid="bj-back-to-table">Voltar à sua mesa de 21</button>}
      {problem && <div role="alert" className="cg-alert" data-testid="bj-problem"><p>{problem}</p></div>}
      {tables === null && <p className="cg-muted" role="status">Carregando mesas…</p>}
      <h3 className="cg-h3">Grátis</h3>
      {tables !== null && tables.length === 0 && <p className="cg-muted">Nenhuma mesa de 21 aberta agora.</p>}
      <ul className="cg-tables mb-5">
        {(tables || []).map((t) => (
          <li key={t.id} className="cg-table" data-testid={`bj-table-${t.id}`}>
            <div className="cg-table-main">
              <b>{t.mode === 'solo' ? 'Mesa individual' : 'Mesa compartilhada'}</b>
              <span className="cg-muted">{t.mode === 'solo' ? 'Só você contra o dealer · começa na hora' : `Até ${t.seats} jogadores contra o mesmo dealer${t.players ? ` · ${t.players} sentado${t.players > 1 ? 's' : ''}` : ''}`}</span>
            </div>
            <dl className="cg-table-nums">
              <div><dt>Aposta</dt><dd>{fmt(t.minBet)} a {fmt(t.maxBet)}</dd></div>
              <div><dt>Blackjack</dt><dd>paga {t.rules.blackjackPayout}</dd></div>
            </dl>
            <button type="button" className="lobby-outline-btn" disabled={!!busy} onClick={() => sit(t)} data-testid={`bj-sit-${t.id}`}>{busy === t.id ? 'Sentando…' : 'Jogar'}</button>
          </li>
        ))}
      </ul>
      {rules && (
        <details className="bj-rules-box">
          <summary>Regra da mesa</summary>
          <RulesList rules={rules} />
        </details>
      )}
    </section>
  );
}
