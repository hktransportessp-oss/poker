import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Saques por Pix: fila de revisão (aprovar ou recusar com motivo) e histórico. */
const WD_STATUS = { holding: 'Separando fichas', review: 'Aguardando você', approved: 'Aprovado', sending: 'Enviando', sent: 'Pix enviado', paid: 'Pago',
  rejected: 'Recusado', cancelled: 'Cancelado pelo jogador', failed: 'Não concluído' };
export function WithdrawalsTab({ run }) {
  const [status, setStatus] = useState('review');
  const sec = useSection('withdrawals', (r) => r, 10000, true, { status });
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState('');
  const d = sec.data;
  const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const approve = (w) => window.confirm(`Aprovar o saque de ${brl(w.cents)} para ${w.username}? O Pix é enviado em seguida.`)
    && run(async () => { await api('withdrawal-approve', { id: w.id }); sec.reload(); }, 'Saque aprovado. O Pix está sendo enviado.');
  const reject = () => run(async () => { await api('withdrawal-reject', { id: rejecting.id, note }); setRejecting(null); setNote(''); sec.reload(); }, 'Saque recusado. As fichas voltaram para o jogador.');
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-4">
          <div className="rounded-xl p-4" style={panel}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div><div style={{ color: 'var(--text-muted)' }}>Situação</div><b>{d.enabled ? (d.mode === 'sandbox' ? 'Modo de teste' : 'Ligado') : 'Desligado'}</b></div>
              <div><div style={{ color: 'var(--text-muted)' }}>Pagos hoje</div><b>{brl(d.paidToday.cents)}</b> <span style={{ color: 'var(--text-muted)' }}>({num(d.paidToday.n)})</span></div>
              <div><div style={{ color: 'var(--text-muted)' }}>Pagos no mês</div><b>{brl(d.paidMonth.cents)}</b> <span style={{ color: 'var(--text-muted)' }}>({num(d.paidMonth.n)})</span></div>
              <div><div style={{ color: 'var(--text-muted)' }}>Taxa de câmbio</div><b>{num(d.limits.chipsPerReal)} fichas = R$ 1</b></div>
            </div>
            <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>
              Mínimo {brl(d.limits.minCents)} · até {brl(d.limits.dayMaxCents)} por dia e {brl(d.limits.monthMaxCents)} por mês por jogador · aprovação automática abaixo de {brl(d.limits.reviewAboveCents)},
              depois do primeiro saque, sem alerta aberto e com pelo menos {num(d.limits.minHandsAuto)} mãos em mesas pagas{d.limits.reviewAll ? ' (agora você revisa todos)' : ''}.
            </p>
            {!d.enabled && <p className="text-xs mt-2" style={{ color: '#e6b84a' }}>O saque fica desligado até um provedor de Pix ser configurado. Para ensaiar, use PAYOUTS_MODE=sandbox.</p>}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {[['review', `Aguardando você (${d.counts.review || 0})`], ['open', 'Em andamento'], ['paid', 'Pagos'], ['all', 'Todos']].map(([k, l]) => (
              <button key={k} className="px-3 rounded-lg text-sm" style={{ ...btn(status === k ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setStatus(k)}>{l}</button>
            ))}
          </div>
          {d.withdrawals.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="withdrawals-empty">Nenhum saque aqui.</p>}
          {d.withdrawals.map((w) => (
            <div key={w.id} className="rounded-xl p-4" style={panel} data-testid="withdrawal-row">
              <div className="flex items-start justify-between gap-2 mb-1 flex-wrap">
                <div><b className="text-base">{brl(w.cents)}</b> <span className="text-sm" style={{ color: 'var(--text-muted)' }}>· {num(w.chips)} fichas · {w.username}</span></div>
                <span className="text-xs" style={{ color: w.status === 'review' ? '#e6b84a' : w.status === 'paid' ? '#5fd08a' : ['failed', 'rejected'].includes(w.status) ? '#ff8a8a' : 'var(--text-muted)' }}>{WD_STATUS[w.status] || w.status}</span>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Pedido em {fmtDate(w.createdAt)} · Pix para {w.holderName} ({w.pixKey}){w.decidedBy ? ` · decidido por ${w.decidedBy}` : ''}{w.providerRef ? ` · ref. ${w.providerRef}` : ''}</p>
              {w.reasons.length > 0 && <ul className="text-sm mt-2 list-disc pl-5">{w.reasons.map((r) => <li key={r.code}>{r.label}</li>)}</ul>}
              {w.failReason && w.status !== 'paid' && <p className="text-sm mt-1" style={{ color: '#ff8a8a' }}>{w.failReason}</p>}
              {w.status === 'review' && rejecting?.id !== w.id && (
                <div className="flex gap-2 mt-3">
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={() => approve(w)} data-testid="withdrawal-approve">Aprovar e enviar Pix</button>
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 40 }} onClick={() => { setRejecting(w); setNote(''); }}>Recusar</button>
                </div>
              )}
              {rejecting?.id === w.id && (
                <div className="mt-3">
                  <label className="text-sm block mb-1">Motivo (o jogador vê esta mensagem)</label>
                  <input className="w-full rounded-lg px-3 mb-2" style={{ minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                    value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: dados do titular não conferem" />
                  <div className="flex gap-2">
                    <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={() => setRejecting(null)}>Voltar</button>
                    <button className="px-4 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 40 }} onClick={reject}>Recusar e devolver fichas</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </SectionState>
  );
}
