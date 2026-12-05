import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';

export const REASON_PT = {
  welcome_bonus: 'Bônus de boas-vindas',
  daily_bonus: 'Bônus diário',
  cash_buy_in: 'Entrada na mesa Cash',
  cash_out: 'Saída da mesa / prêmio',
  cash_buy_in_refund: 'Entrada devolvida',
  refund_server_restart: 'Devolução (servidor reiniciou)',
  admin_adjust: 'Ajuste do administrador',
};
const fmt = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Extrato de movimentações. `endpoint`/`body` permitem usar o mesmo componente no painel do admin. */
export function LedgerList({ endpoint = 'ledger', body = {}, showUser = false }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const token = localStorage.getItem('pokerToken');
    fetch(`${API_BASE}/api/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, limit: 100, ...body }) })
      .then((r) => r.json())
      .then((d) => (d.entries ? setRows(d.entries) : setErr('Não foi possível carregar o extrato.')))
      .catch(() => setErr('Não foi possível carregar o extrato.'));
  }, [endpoint]);
  if (err) return <p style={{ color: '#ff8a8a' }}>{err}</p>;
  if (!rows) return <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
  if (rows.length === 0) return <p style={{ color: 'var(--text-muted)' }}>Nenhuma movimentação ainda.</p>;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm" style={{ background: 'rgba(255,255,255,0.04)' }}>
          <div className="min-w-0">
            <div className="truncate">{showUser && <b>{r.username} · </b>}{REASON_PT[r.reason] || r.reason}</div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmt(r.at)}{r.balance != null ? ` · saldo ${r.balance.toLocaleString('pt-BR')}` : ''}</div>
          </div>
          <b style={{ color: r.delta >= 0 ? '#5fd08a' : '#e07a7a' }}>{r.delta >= 0 ? '+' : ''}{r.delta.toLocaleString('pt-BR')}</b>
        </div>
      ))}
    </div>
  );
}

export default function LedgerModal({ onClose }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl p-4" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)' }}>Meu extrato</h2>
          <button onClick={onClose} className="stage-btn px-3 rounded-lg" style={{ color: 'var(--accent)' }} aria-label="Fechar">✕</button>
        </div>
        <LedgerList />
      </div>
    </div>
  );
}
