import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Receita da casa: taxa das mesas (rake) e das inscrições de torneio, por carteira, dia e mesa. */
/** Percentual da taxa devolvido aos jogadores (rakeback). 0 = desligado. */
function RakebackSetting() {
  const [pct, setPct] = useState(null);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api('rakeback-settings').then((r) => { setPct(r.percent); setDraft(String(r.percent)); }).catch(() => {}); }, []);
  const save = async () => {
    try { const r = await api('rakeback-settings', { percent: Number(draft) }); setPct(r.percent); setMsg('Salvo.'); }
    catch { setMsg('Use um número de 0 a 50.'); }
  };
  return (
    <div className="rounded-xl p-4" style={panel} data-testid="rakeback-setting">
      <h3 className="font-bold text-sm mb-1" style={{ color: 'var(--accent)' }}>Devolução de taxa (rakeback)</h3>
      <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Parte da taxa que volta para quem pagou. O jogador resgata em "Minhas estatísticas". 0 desliga.</p>
      <div className="flex items-center gap-2">
        <input className="rounded-lg px-3 w-24" style={{ minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
          inputMode="numeric" value={draft} onChange={(e) => { setDraft(e.target.value); setMsg(''); }} aria-label="Percentual devolvido" />
        <span className="text-sm">%</span>
        <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} disabled={pct === null || String(pct) === draft} onClick={save}>Salvar</button>
        {msg && <span className="text-sm" role="status">{msg}</span>}
      </div>
    </div>
  );
}

export function HouseTab() {
  const [days, setDays] = useState(30);
  const sec = useSection('house-report', (r) => r, 30000, true, { days });
  const d = sec.data;
  const t = d?.totals;
  const box = (label, value, id) => (
    <div className="rounded-xl p-3" style={panel}><div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div><div className="text-xl font-bold" data-testid={id}>{num(value)}</div></div>
  );
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-4">
          <RakebackSetting />
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Período:</span>
            {[1, 7, 30, 90].map((n) => (
              <button key={n} className="px-3 rounded-lg text-sm" style={{ ...btn(days === n ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setDays(n)}>{n === 1 ? 'Hoje' : `${n} dias`}</button>
            ))}
          </div>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
            {box('Mesas · fichas compradas', t.purchased.rake, 'house-rake-purchased')}
            {box('Torneios · fichas compradas', t.purchased.tournament_fee, 'house-fee-purchased')}
            {box('Mesas · treino', t.training.rake, 'house-rake-training')}
            {box('Torneios · treino', t.training.tournament_fee, 'house-fee-training')}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Livro-razão: {d.ledger ? `house:rake ${num(d.ledger.rake)} · house:fees ${num(d.ledger.fees)} fichas (desde o início)` : 'indisponível ou carteira de fichas compradas desligada'}.
            {d.pendingLedger > 0 && ` ${d.pendingLedger} lançamento(s) aguardando o livro-razão.`}
            {d.failedLedger > 0 && <b style={{ color: '#ff8a8a' }}> {d.failedLedger} lançamento(s) recusado(s): conferir.</b>}
          </p>
          <div className="rounded-xl p-4" style={panel}>
            <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Por dia</h3>
            {d.byDay.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma taxa no período.</p> : (
              <table className="w-full text-sm"><thead><tr style={{ color: 'var(--text-muted)' }}><th className="text-left py-1">Dia</th><th className="text-right">Compradas</th><th className="text-right">Treino</th></tr></thead>
                <tbody>{d.byDay.map((r) => <tr key={r.day}><td className="py-1">{r.day.split('-').reverse().join('/')}</td><td className="text-right">{num(r.purchased)}</td><td className="text-right">{num(r.training)}</td></tr>)}</tbody></table>
            )}
          </div>
          <div className="rounded-xl p-4" style={panel}>
            <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Por mesa e torneio</h3>
            {d.byTable.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma taxa no período.</p> : (
              <table className="w-full text-sm"><thead><tr style={{ color: 'var(--text-muted)' }}><th className="text-left py-1">Onde</th><th className="text-left">Tipo</th><th className="text-right">Vezes</th><th className="text-right">Fichas</th></tr></thead>
                <tbody>{d.byTable.map((r) => <tr key={`${r.wallet}${r.kind}${r.name}`}><td className="py-1">{r.name}</td><td>{r.kind === 'rake' ? 'mesa' : 'torneio'} · {r.wallet === 'purchased' ? 'compradas' : 'treino'}</td><td className="text-right">{num(r.count)}</td><td className="text-right">{num(r.amount)}</td></tr>)}</tbody></table>
            )}
          </div>
        </div>
      )}
    </SectionState>
  );
}
