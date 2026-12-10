import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

export function PendingTab({ pending, rooms, run }) {
  const [picked, setPicked] = useState({}); // userId -> Set(roomId)
  const toggle = (uid, rid) => setPicked((p) => { const s = new Set(p[uid] || []); s.has(rid) ? s.delete(rid) : s.add(rid); return { ...p, [uid]: s }; });
  if (pending.length === 0) return <p className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>Nenhum cadastro aguardando aprovação.</p>;
  return (
    <div className="space-y-3">
      {pending.map((u) => (
        <div key={u.id} className="rounded-xl p-4" style={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><span className="font-bold">{u.username}</span> <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>cadastrou-se em {fmtDate(u.created_at)}</span></div>
            <div className="flex gap-2">
              <button className="px-3 py-1.5 rounded-lg text-sm font-semibold" style={btn('primary')}
                onClick={() => run(() => api('approve', { userId: u.id, roomIds: [...(picked[u.id] || [])] }), `${u.username} aprovado(a).`)}>Aprovar</button>
              <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('danger')}
                onClick={() => window.confirm(`Recusar e apagar o cadastro de ${u.username}?`) && run(() => api('reject', { userId: u.id }), 'Cadastro recusado.')}>Recusar</button>
            </div>
          </div>
          <IdentityLine u={u} run={run} />
          {['pending', 'divergent'].includes(u.verification) && (
            <p className="mt-1 text-xs" style={{ color: '#e6b84a' }}>A aprovação é separada da conferência: mesmo aprovado(a), este jogador só entra quando os dados cadastrais forem conferidos.</p>
          )}
          {rooms.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              <span style={{ color: 'var(--text-muted)' }}>Liberar nas salas:</span>
              {rooms.map((r) => (
                <label key={r.id} className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={(picked[u.id] || new Set()).has(r.id)} onChange={() => toggle(u.id, r.id)} /> {r.name}
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
