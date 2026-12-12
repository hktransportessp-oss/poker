import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

export function PlayersTab({ players, rooms, run }) {
  const [amounts, setAmounts] = useState({});
  const roomName = (id) => rooms.find((r) => r.id === id)?.name || '?';
  if (players.length === 0) return <p className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>Nenhum jogador ainda.</p>;
  return (
    <div className="space-y-3">
      {players.map((u) => (
        <div key={u.id} className="rounded-xl p-4" style={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold">{u.username}</span>{u.isAdmin && <span className="text-xs" style={{ color: 'var(--accent)' }}>(admin)</span>}
              <Badge status={u.status} />
              <span className="text-sm" style={{ color: 'var(--accent)' }}>{u.chips.toLocaleString('pt-BR')} fichas</span>
              {u.twoFactor === 1 && <span className="text-xs px-2 py-0.5 rounded-full" style={btn('ghost')} title="Login pede código por e-mail" data-testid={`p-2fa-${u.username}`}>2 etapas</span>}
            </div>
            {!u.isAdmin && (u.status === 'blocked'
              ? <button className="px-3 py-1.5 rounded-lg text-sm font-semibold" style={btn('primary')} onClick={() => run(() => api('unblock', { userId: u.id }), `${u.username} desbloqueado(a).`)}>Desbloquear</button>
              : <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('danger')} onClick={() => window.confirm(`Bloquear ${u.username}? Ele(a) será desconectado(a) agora.`) && run(() => api('block', { userId: u.id }), `${u.username} bloqueado(a).`)}>Bloquear</button>)}
          </div>
          <IdentityLine u={u} run={run} />
          {u.twoFactor === 1 && !u.isAdmin && (
            <div className="mt-2 text-sm flex flex-wrap items-center gap-2">
              <span style={{ color: 'var(--text-muted)' }}>Perdeu o acesso ao e-mail?</span>
              <button className="px-3 py-1 rounded-lg text-xs font-semibold" style={btn('ghost')}
                onClick={() => window.confirm(`Desligar a verificação em duas etapas de ${u.username}? As sessões abertas serão encerradas. Confirme a identidade da pessoa antes.`)
                  && run(() => api('user-2fa-off', { userId: u.id }), `Verificação em duas etapas desligada para ${u.username}.`)}
                data-testid={`p-2fa-off-${u.username}`}>Desligar verificação em 2 etapas</button>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span style={{ color: 'var(--text-muted)' }}>Salas:</span>
            {u.rooms.length === 0 && <span style={{ color: 'var(--text-muted)' }}>nenhuma</span>}
            {u.rooms.map((rid) => (
              <span key={rid} className="px-2 py-0.5 rounded-full text-xs" style={btn('ghost')}>
                {roomName(rid)}{' '}
                <button title="Remover desta sala" onClick={() => run(() => api('member-remove', { roomId: rid, userId: u.id }), 'Acesso removido.')}>✕</button>
              </span>
            ))}
            {rooms.filter((r) => !u.rooms.includes(r.id)).length > 0 && (
              <select className="rounded-lg px-2 py-1 text-xs" style={input} value=""
                onChange={(e) => e.target.value && run(() => api('member-add', { roomId: e.target.value, userId: u.id }), 'Acesso liberado.')}>
                <option value="" style={{ color: '#111' }}>+ Liberar sala…</option>
                {rooms.filter((r) => !u.rooms.includes(r.id)).map((r) => <option key={r.id} value={r.id} style={{ color: '#111' }}>{r.name}</option>)}
              </select>
            )}
          </div>
          <div className="mt-3 flex items-center gap-2 text-sm">
            <span style={{ color: 'var(--text-muted)' }}>Ajustar fichas:</span>
            <input type="number" placeholder="ex.: 5000 ou -2000" className="rounded-lg px-2 py-1 w-40 text-xs" style={input}
              value={amounts[u.id] ?? ''} onChange={(e) => setAmounts((a) => ({ ...a, [u.id]: e.target.value }))} />
            <button className="px-3 py-1 rounded-lg text-xs font-semibold" style={btn('ghost')} disabled={!amounts[u.id]}
              onClick={() => run(async () => { await api('adjust-chips', { userId: u.id, amount: Number(amounts[u.id]) }); setAmounts((a) => ({ ...a, [u.id]: '' })); }, 'Fichas ajustadas.')}>Aplicar</button>
          </div>
        </div>
      ))}
    </div>
  );
}
