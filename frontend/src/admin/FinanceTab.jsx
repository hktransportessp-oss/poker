import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Financeiro: prêmios ligados ao torneio e ao vencedor, valores cobrados. Pagamentos em reais SIMULADOS. */
export function FinanceTab({ run }) {
  const sec = useSection('finance-summary', (r) => r, 15000);
  const tours = useSection('tournament-list', (r) => r.tournaments, 15000);
  const [f, setF] = useState(null);
  const finished = (tours.data || []).filter((t) => t.status === 'finished');
  const picked = f && finished.find((t) => t.id === f.tournamentId);
  const winners = picked ? picked.entries.filter((e) => e.place) : [];
  const cents = f ? parseReais(f.amount) : null;
  const ST = { registered: ['Registrado', '#e6b84a'], paid_simulated: ['Pago (simulado)', '#5fd08a'], cancelled: ['Cancelado', 'var(--text-muted)'] };
  const PAY = { pending: 'Aguardando pagamento', paid: 'Pago', credited: 'Creditado', failed: 'Não concluído' };
  const save = () => run(async () => {
    const w = winners.find((x) => x.userId === f.userId);
    await api('prize-save', { tournamentId: f.tournamentId, userId: f.userId, place: w.place, amountCents: cents, description: f.description });
    setF(null); sec.reload();
  }, 'Prêmio registrado.');
  const d = sec.data;
  return (
    <SectionState sec={sec}>
      <div className="space-y-4">
        <p className="text-sm px-3 py-2 rounded-lg" role="note" style={{ border: '1px solid #8a6d1f', color: '#e6b84a', background: 'rgba(0,0,0,0.2)' }}>Modo de teste: nenhum pagamento em reais é feito de verdade. "Pagar (simulado)" só marca o prêmio como pago.</p>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Prêmios</h3>
          {!f && <button className="px-4 rounded-lg text-sm font-semibold mb-3" style={{ ...btn('primary'), minHeight: 44 }} data-testid="prize-new" disabled={finished.length === 0}
            onClick={() => setF({ tournamentId: finished[0]?.id || '', userId: '', amount: '', description: '' })}>{finished.length === 0 ? 'Nenhum torneio encerrado ainda' : 'Registrar prêmio'}</button>}
          {f && (
            <div className="grid gap-3 sm:grid-cols-2 mb-3">
              <label className="text-xs">Torneio
                <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="prize-tournament" value={f.tournamentId} onChange={(e) => setF({ ...f, tournamentId: e.target.value, userId: '' })}>
                  {finished.map((t) => <option key={t.id} value={t.id} style={{ color: '#111' }}>{t.name} · {fmtDate(t.startAt)}</option>)}
                </select></label>
              <label className="text-xs">Vencedor (colocação)
                <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="prize-winner" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
                  <option value="" style={{ color: '#111' }}>Escolha…</option>
                  {winners.map((e) => <option key={e.userId} value={e.userId} style={{ color: '#111' }}>{e.place}º · {e.username}</option>)}
                </select></label>
              <label className="text-xs">Valor do prêmio em reais
                <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="prize-amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="Ex.: 50,00" /></label>
              <label className="text-xs">Descrição (opcional)
                <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={80} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
              <div className="flex gap-2 sm:col-span-2">
                <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} data-testid="prize-save" disabled={!f.userId || cents == null} onClick={save}>Registrar prêmio</button>
                <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setF(null)}>Cancelar</button>
              </div>
            </div>
          )}
          {d && d.prizes.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhum prêmio registrado.</p>}
          <ul className="space-y-2">
            {(d?.prizes || []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="prize-row">
                <span><strong>{p.username}</strong> · {p.place}º em {p.tournamentName} · {brl(p.amountCents)}{p.description ? ` · ${p.description}` : ''}
                  <span className="ml-2 text-xs" style={{ color: ST[p.status][1] }}>{ST[p.status][0]}</span></span>
                {p.status === 'registered' && (
                  <span className="flex gap-2">
                    <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} data-testid="prize-pay" onClick={() => run(async () => { await api('prize-pay', { id: p.id }); sec.reload(); }, 'Prêmio marcado como pago (simulado).')}>Pagar (simulado)</button>
                    <button className="px-3 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 44 }} onClick={() => run(async () => { await api('prize-cancel', { id: p.id }); sec.reload(); }, 'Prêmio cancelado.')}>Cancelar</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Inscrições em fichas, por torneio</h3>
          {d && d.summary.tournaments.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhum torneio com inscrição em fichas.</p>}
          <ul className="space-y-1.5 text-sm">
            {(d?.summary.tournaments || []).map((t) => (
              <li key={t.id}>{t.name} · {WALLET_PT[t.wallet]} · inscrição {num(t.fee)} · cobrado {num(t.collected)} · devolvido {num(t.refunded)}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Compras de fichas (teste)</h3>
          {d && d.summary.payments.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhuma cobrança ainda.</p>}
          <ul className="space-y-1.5 text-sm">
            {(d?.summary.payments || []).map((p) => <li key={p.status}>{PAY[p.status] || p.status}: {p.count} · {brl(p.cents)} · {num(p.chips)} fichas</li>)}
          </ul>
        </div>
      </div>
    </SectionState>
  );
}
