// Mesa de Blackjack 21 (/21). O servidor manda o estado (sem a carta fechada do dealer e sem o baralho);
// a página pede "bj:resync" ao abrir e a cada reconexão. Dealer em cima, sua mão embaixo, botões ao alcance do polegar.
import '../styles/cards.css';
import '../styles/blackjack.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Card from '../components/Card.jsx';
import { BJ_SUIT, BJ_SUIT_NAME, fmt, send } from './cardUtils.js';
import { RulesList } from './BlackjackLobby.jsx';

const OUTCOME = {
  blackjack: 'Blackjack!', win: 'Você ganhou', 'dealer-bust': 'Dealer estourou', push: 'Empate', lose: 'Dealer ganhou', bust: 'Estourou', surrender: 'Desistiu',
};
const ACTION_LABEL = { hit: 'Pedir carta', stand: 'Parar', double: 'Dobrar', split: 'Dividir', insurance: 'Fazer seguro', no_insurance: 'Sem seguro', surrender: 'Desistir' };
const CHIPS = [10, 50, 100, 500];
const RANK_PT = { A: 'Ás', J: 'Valete', Q: 'Dama', K: 'Rei' };

function BJCard({ c }) {
  if (!c) return <span className="bj-card" aria-label="carta fechada"><Card hidden /></span>;
  return <span className="bj-card" aria-label={`${RANK_PT[c.rank] || c.rank} de ${BJ_SUIT_NAME[c.suit]}`}><Card rank={c.rank} suit={BJ_SUIT[c.suit]} /></span>;
}

const totalText = (h) => (h.blackjack ? 'Blackjack' : h.busted ? `${h.total} · estourou` : h.soft ? `${h.total} suave` : String(h.total));

function ChipS({ size = 64 }) {
  const seg = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <svg className="bj-chip" width={size} height={size} viewBox="0 0 80 80" aria-hidden="true">
      <defs>
        <radialGradient id="bjchip-g" cx="50%" cy="40%" r="60%"><stop offset="0" stopColor="#1f7a4a" /><stop offset="1" stopColor="#0b3d24" /></radialGradient>
        <linearGradient id="bjchip-s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f2f4f7" /><stop offset=".5" stopColor="#9aa1ab" /><stop offset="1" stopColor="#e6e9ee" /></linearGradient>
      </defs>
      <circle cx="40" cy="40" r="38" fill="url(#bjchip-g)" stroke="#0a0c0f" strokeWidth="1.5" />
      {seg.map((a) => <rect key={a} x="35" y="3" width="10" height="10" rx="2" fill="url(#bjchip-s)" transform={`rotate(${a} 40 40)`} />)}
      <circle cx="40" cy="40" r="25" fill="#0e4a2c" stroke="url(#bjchip-s)" strokeWidth="2" />
      <text x="40" y="51" textAnchor="middle" fontFamily="Georgia, serif" fontSize="30" fontWeight="700" fill="url(#bjchip-s)">S</text>
    </svg>
  );
}

export default function BlackjackPage({ ws }) {
  const navigate = useNavigate();
  const [st, setSt] = useState(null);
  const [missing, setMissing] = useState(false);
  const [toast, setToast] = useState('');
  const [draft, setDraft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const skew = useRef(0);
  const toastT = useRef(null);
  const lastBet = useRef(Number(localStorage.getItem('bjLastBet')) || 0);

  const say = useCallback((t) => { setToast(t); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(''), 4000); }, []);
  const goLobby = useCallback(() => navigate('/lobby', { state: { cardGame: 'blackjack' } }), [navigate]);

  useEffect(() => {
    if (!ws) return undefined;
    const resync = () => send(ws, { type: 'bj:resync' });
    const onMsg = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === 'joined') resync();
      else if (d.type === 'bj:state') { skew.current = d.state.now - Date.now(); setSt(d.state); setMissing(false); setBusy(false); }
      else if (d.type === 'bj:ack') setBusy(false);
      else if (d.type === 'bj:error') {
        setBusy(false);
        if (d.code === 'not_seated') setMissing(true);
        else if (d.message) say(d.message);
      } else if (d.type === 'bj:left') goLobby();
    };
    ws.addEventListener('message', onMsg);
    if (ws.readyState === WebSocket.OPEN) resync();
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, say, goLobby]);

  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);

  if (missing) {
    return (
      <div className="bj-page bj-center" data-testid="bj-missing">
        <p>Você não está sentado numa mesa de 21.</p>
        <button type="button" className="lobby-silver-btn" onClick={goLobby}>Escolher uma mesa</button>
      </div>
    );
  }
  if (!st) return <div className="bj-page bj-center" role="status">Carregando a mesa…</div>;

  const r = st.round;
  const mine = r?.seats.find((s) => s.seat === st.mySeat);
  const others = st.seats.filter((p) => !p.me);
  const playing = st.phase === 'playing';
  const myTurn = playing && r?.phase === 'player' && r.turn === st.mySeat;
  const turnName = playing && r?.turn != null && r.turn !== st.mySeat ? st.seats.find((p) => p.seat === r.turn)?.name : null;
  const secondsLeft = st.deadline ? Math.max(0, Math.ceil((st.deadline - (Date.now() + skew.current)) / 1000)) : null;
  const activeHand = mine && myTurn ? mine.hands[mine.active] : null;
  const myStake = playing && mine ? mine.hands.reduce((a, h) => a + h.bet, 0) + (mine.insuranceBet || 0) : st.myBet || 0;
  const res = st.myResult;

  const act = (action) => {
    if (busy) return;
    setBusy(true);
    const extra = activeHand ? { handId: activeHand.id, cards: activeHand.cards.length } : {};
    if (!send(ws, { type: 'bj:act', action, ...extra })) { setBusy(false); say('Sem conexão. Reconectando…'); }
  };
  const placeBet = (amount) => {
    if (busy || !amount) return;
    if (amount > st.balance) { say(`Saldo de treino insuficiente: você tem ${fmt(st.balance)} fichas.`); return; }
    setBusy(true);
    lastBet.current = amount; try { localStorage.setItem('bjLastBet', String(amount)); } catch { /* sem armazenamento */ }
    if (!send(ws, { type: 'bj:bet', amount })) { setBusy(false); say('Sem conexão. Reconectando…'); }
    setDraft(0);
  };
  const addChip = (v) => setDraft((d) => Math.min(d + v, st.rules.maxBet, Math.floor(st.balance / st.rules.betStep) * st.rules.betStep));
  const leave = () => { setLeaving(false); if (!send(ws, { type: 'bj:leave' })) goLobby(); };
  const exit = () => (playing && mine ? setLeaving(true) : leave());

  const resultText = res && (() => {
    if (res.hands.length === 1) {
      const h = res.hands[0];
      const tail = res.net > 0 ? ` +${fmt(res.net)}` : res.net < 0 ? ` −${fmt(-res.net)}` : '';
      return `${OUTCOME[h.outcome]}${tail}`;
    }
    return res.net > 0 ? `Você ganhou +${fmt(res.net)}` : res.net < 0 ? `Você perdeu ${fmt(-res.net)}` : 'Empatou no total';
  })();

  return (
    <div className={`bj-page ${st.mode === 'shared' ? 'is-shared' : ''}`} data-testid="bj-page" data-phase={st.phase}>
      <header className="bj-head">
        <button type="button" className="bj-icon-btn" aria-label="Sair da mesa" onClick={exit} data-testid="bj-exit">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <h1 className="bj-title">Blackjack 21</h1>
        <button type="button" className="bj-tag" onClick={() => setShowRules(true)} aria-label="Treino. Ver a regra da mesa" data-testid="bj-rules-btn">Treino · regras</button>
      </header>
      <p className="bj-sub">{st.mode === 'solo' ? 'Individual' : `Compartilhada · ${st.seats.length}/${st.maxSeats} lugares`} · blackjack paga {st.rules.blackjackPayout} · dealer para no 17</p>

      {others.length > 0 && (
        <ul className="bj-others" aria-label="Outros jogadores" data-testid="bj-others">
          {others.map((p) => {
            const rs = r?.seats.find((s) => s.seat === p.seat);
            const rr = !playing && r?.results?.find((x) => x.seat === p.seat);
            return (
              <li key={p.seat} className={`bj-other ${playing && r?.turn === p.seat ? 'is-turn' : ''}`} data-testid={`bj-other-${p.seat}`}>
                <span className="bj-other-name">{p.name}</span>
                {!p.online && <span className="bj-other-off">sem conexão</span>}
                {rs ? (
                  <span className="bj-other-hand">
                    <span className="bj-mini compact-cards">{rs.hands[rs.active]?.cards.map((c, i) => <BJCard key={i} c={c} />)}</span>
                    <span className="bj-other-total">{rs.hands.map((h) => totalText(h)).join(' / ')}</span>
                  </span>
                ) : <span className="cg-muted">{p.bet ? `apostou ${fmt(p.bet)}` : playing ? 'fora da rodada' : 'apostando…'}</span>}
                {rr && <span className={`bj-other-res ${rr.net > 0 ? 'is-win' : rr.net < 0 ? 'is-loss' : ''}`}>{rr.net > 0 ? `+${fmt(rr.net)}` : rr.net < 0 ? `−${fmt(-rr.net)}` : 'empate'}</span>}
              </li>
            );
          })}
        </ul>
      )}

      <section className="bj-felt" aria-label="Mesa">
        <div className="bj-zone bj-dealer" data-testid="bj-dealer">
          <p className="bj-label"><span>Dealer{r ? ` · ${r.dealer.cards.includes(null) ? `${r.dealer.total} à mostra` : r.dealer.blackjack ? 'blackjack' : r.dealer.busted ? `${r.dealer.total}, estourou` : r.dealer.total}` : ''}</span></p>
          <div className="bj-hand">{r ? r.dealer.cards.map((c, i) => <BJCard key={i} c={c} />) : <><span className="bj-slot" /><span className="bj-slot" /></>}</div>
        </div>
        <div className="bj-mid">
          <span className="bj-arc bj-arc-l" aria-hidden="true" />
          {resultText && !playing
            ? <p className={`bj-result ${res.net > 0 ? 'is-win' : res.net < 0 ? 'is-loss' : ''}`} role="status" data-testid="bj-result">{resultText}</p>
            : <ChipS size={62} />}
          <span className="bj-arc bj-arc-r" aria-hidden="true" />
        </div>
        <div className="bj-zone bj-me" data-testid="bj-me">
          {mine ? (
            <div className={`bj-hands ${mine.hands.length > 1 ? 'is-split' : ''}`}>
              {mine.hands.map((h, i) => (
                <div key={h.id} className={`bj-hand-box ${myTurn && mine.active === i && mine.hands.length > 1 ? 'is-active' : ''}`} data-testid={`bj-my-hand-${i}`}>
                  <div className="bj-hand">{h.cards.map((c, k) => <BJCard key={k} c={c} />)}</div>
                  <p className="bj-label"><span>{mine.hands.length > 1 ? `Mão ${i + 1}` : 'Sua mão'} · <b data-testid="bj-my-total">{totalText(h)}</b>{h.doubled ? ' · dobrou' : ''}</span></p>
                  {mine.hands.length > 1 && !playing && res?.hands[i] && <p className="bj-hand-res">{OUTCOME[res.hands[i].outcome]}</p>}
                </div>
              ))}
            </div>
          ) : (
            <div className="bj-hand-box">
              <div className="bj-hand"><span className="bj-slot" /><span className="bj-slot" /></div>
              <p className="bj-label"><span>{playing ? 'Você entra na próxima rodada' : 'Sua mão'}</span></p>
            </div>
          )}
        </div>
      </section>

      <div className="bj-panel">
        <dl className="bj-stats">
          <div><dt>Saldo de treino</dt><dd data-testid="bj-balance">{fmt(st.balance)} fichas</dd></div>
          <div><dt>Aposta</dt><dd data-testid="bj-bet">{myStake ? `${fmt(myStake)} fichas` : '—'}</dd></div>
        </dl>

        {playing && (
          <div className="bj-actions" data-testid="bj-actions">
            {(myTurn || r?.phase === 'insurance') && st.actions.length > 0 ? (
              <>
                {secondsLeft != null && st.mode === 'shared' && <p className={`bj-turn ${secondsLeft <= 5 ? 'is-low' : ''}`}>Sua vez · {secondsLeft}s</p>}
                <div className="bj-btns">
                  {st.actions.map((a) => (
                    <button key={a} type="button" className={`bj-btn ${a === 'hit' || a === 'insurance' ? 'is-primary' : ''} ${a === 'double' || a === 'split' ? 'is-wide-ok' : ''}`}
                      disabled={busy} onClick={() => act(a)} data-testid={`bj-act-${a}`}>{ACTION_LABEL[a]}</button>
                  ))}
                </div>
              </>
            ) : (
              <p className="bj-wait" role="status">{turnName ? `Vez de ${turnName}${secondsLeft != null ? ` · ${secondsLeft}s` : ''}` : mine ? 'Dealer jogando…' : 'Rodada em andamento. Você entra na próxima.'}</p>
            )}
          </div>
        )}

        {!playing && (
          <div className="bj-betting" data-testid="bj-betting">
            {st.myBet ? (
              <p className="bj-wait" role="status">Aposta feita: {fmt(st.myBet)}. Esperando os outros jogadores{secondsLeft != null ? ` · cartas em ${secondsLeft}s` : ''}.</p>
            ) : (
              <>
                <div className="bj-chips" role="group" aria-label="Fichas para apostar">
                  {CHIPS.filter((v) => v <= st.rules.maxBet).map((v) => (
                    <button key={v} type="button" className={`bj-chip-btn v${v}`} onClick={() => addChip(v)} disabled={draft + v > st.rules.maxBet || draft + v > st.balance}
                      aria-label={`Somar ${v} fichas`} data-testid={`bj-chip-${v}`}>{v}</button>
                  ))}
                  <button type="button" className="bj-clear" onClick={() => setDraft(0)} disabled={!draft} data-testid="bj-clear">Limpar</button>
                </div>
                <div className="bj-btns">
                  {lastBet.current > 0 && lastBet.current <= st.balance && !draft && (
                    <button type="button" className="bj-btn" disabled={busy} onClick={() => placeBet(lastBet.current)} data-testid="bj-repeat">Repetir {fmt(lastBet.current)}</button>
                  )}
                  <button type="button" className="bj-btn is-primary" disabled={busy || draft < st.rules.minBet} onClick={() => placeBet(draft)} data-testid="bj-deal">
                    {draft ? `Apostar ${fmt(draft)}` : 'Apostar'}
                  </button>
                </div>
                <p className="bj-hint">Aposta de {fmt(st.rules.minBet)} a {fmt(st.rules.maxBet)} fichas, em múltiplos de {st.rules.betStep}.</p>
                {st.balance < st.rules.minBet && <p className="cg-muted">Sem fichas de treino suficientes. Pegue o bônus diário no menu do salão.</p>}
              </>
            )}
          </div>
        )}
      </div>

      {st.events?.length > 0 && (
        <ol className="bj-log" aria-label="Últimos lances" aria-live="polite">{st.events.slice(-3).map((e, i) => <li key={`${e.at}-${i}`}>{e.text}</li>)}</ol>
      )}

      {showRules && (
        <div className="cg-sheet-bg" onClick={() => setShowRules(false)}>
          <div className="cg-sheet" role="dialog" aria-modal="true" aria-labelledby="bj-rules-t" onClick={(e) => e.stopPropagation()}>
            <h2 id="bj-rules-t" className="cg-h2">Regra da mesa</h2>
            <RulesList rules={st.rules} />
            <p className="cg-muted cg-small">Fichas de treino, sem valor em dinheiro. Cada mão é paga contra o dealer: vários jogadores podem ganhar na mesma rodada.</p>
            <button type="button" className="lobby-silver-btn" onClick={() => setShowRules(false)}>Fechar</button>
          </div>
        </div>
      )}
      {leaving && (
        <div className="cg-sheet-bg" onClick={() => setLeaving(false)}>
          <div className="cg-sheet" role="dialog" aria-modal="true" aria-labelledby="bj-leave-t" onClick={(e) => e.stopPropagation()}>
            <h2 id="bj-leave-t" className="cg-h2">Sair no meio da rodada?</h2>
            <p>Sua mão para no que tem e é paga normalmente contra o dealer.</p>
            <div className="cg-row">
              <button type="button" className="lobby-outline-btn flex-1" onClick={() => setLeaving(false)}>Continuar</button>
              <button type="button" className="lobby-silver-btn flex-1" onClick={leave} data-testid="bj-leave-ok">Sair</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="cg-toast" role="alert">{toast}</div>}
    </div>
  );
}
