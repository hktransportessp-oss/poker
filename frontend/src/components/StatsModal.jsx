import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';

const post = async (path, body = {}) => {
  const r = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) });
  return r.json().catch(() => ({ error: 'network' }));
};
const num = (n) => Number(n || 0).toLocaleString('pt-BR');
const signed = (n) => `${n > 0 ? '+' : ''}${num(n)}`;
const shell = { background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
const cell = { background: 'rgba(255,255,255,0.04)', border: '1px solid var(--panel-border)' };
const RB_ERR = { below_minimum: 'Ainda não há o mínimo para resgatar.', rakeback_off: 'A casa não está devolvendo taxa agora.', wallet_off: 'A carteira de fichas compradas está desligada.' };

/** Minhas estatísticas: nível, estilo de jogo (VPIP/PFR), resultado por carteira e rakeback. */
export default function StatsModal({ onClose }) {
  const [st, setSt] = useState(null);
  const [rb, setRb] = useState(null);
  const [msg, setMsg] = useState('');
  const load = async () => { setSt(await post('me/stats')); setRb(await post('rakeback/status')); };
  useEffect(() => { load(); }, []);
  const claim = async (wallet) => {
    setMsg('');
    const r = await post('rakeback/claim', { wallet });
    setMsg(r.error ? (RB_ERR[r.error] || 'Não foi possível resgatar.') : `Pronto: ${num(r.amount)} fichas voltaram para a carteira.`);
    load();
  };
  const Stat = ({ label, value, hint }) => (
    <div className="rounded-lg p-3" style={cell}>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="text-lg font-bold">{value}</div>
      {hint && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</div>}
    </div>
  );
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Minhas estatísticas" data-testid="stats-modal" className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl p-4" style={shell} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-lg">Minhas estatísticas</h2>
          <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>
        {!st && <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>}
        {st && !st.error && (<>
          <div className="rounded-xl p-3 mb-3 flex items-center gap-3" style={cell}>
            <span className="seat2-level" style={{ minWidth: 36, height: 36, lineHeight: '36px', borderRadius: 18, fontSize: 16 }}>{st.level}</span>
            <div className="text-sm">Nível {st.level} · {num(st.hands)} mãos jogadas<br /><span style={{ color: 'var(--text-muted)' }}>Próximo nível com {num(st.nextLevelAt)} mãos</span></div>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <Stat label="Entra no pote (VPIP)" value={`${st.vpip}%`} hint="Mãos em que pagou ou aumentou antes do flop" />
            <Stat label="Aumenta antes do flop (PFR)" value={`${st.pfr}%`} hint="Mãos em que aumentou antes do flop" />
            <Stat label="Mãos ganhas" value={`${st.winRate}%`} />
            <Stat label="Maior ganho numa mão" value={num(st.biggestWin)} />
            <Stat label="Resultado no treino" value={signed(st.netTraining)} />
            <Stat label="Resultado em fichas compradas" value={signed(st.netPurchased)} hint={`${num(st.handsPurchased)} mãos`} />
          </div>
          {st.hands > 0 && st.vpip > 45 && <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Dica: entrar em mais de 45% das mãos costuma custar fichas. Jogadores sólidos ficam perto de 20% a 30%.</p>}
        </>)}
        {rb && !rb.error && (
          <div className="rounded-xl p-3" style={cell} data-testid="rakeback">
            <h3 className="font-semibold mb-1">Devolução de taxa (rakeback)</h3>
            {rb.percent === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>A casa não está devolvendo parte da taxa agora.</p> : (<>
              <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>A casa devolve {rb.percent}% da taxa que você pagou. Resgate a partir de {rb.min} fichas.</p>
              {[['purchased', 'Fichas compradas'], ['training', 'Fichas de treino']].map(([w, label]) => (
                <div key={w} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="text-sm">{label}<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>taxa paga desde o último resgate: {num(rb.wallets[w].rake)}</span></span>
                  <button className="rounded-lg px-3 font-semibold whitespace-nowrap shrink-0 disabled:opacity-40" style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c' }}
                    disabled={rb.wallets[w].available < rb.min} onClick={() => claim(w)} data-testid={`rakeback-claim-${w}`}>Resgatar {num(rb.wallets[w].available)}</button>
                </div>
              ))}
            </>)}
            {msg && <p className="text-sm mt-2" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
