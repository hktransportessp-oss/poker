import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Liga/desliga "Permitir bots" de uma mesa oficial (vale na hora; o bot só entra e sai entre mãos). */
export function BotToggle({ t, run }) {
  const can = t.mode === 'cash' && t.capacity === 2;
  return (
    <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ minHeight: 44, opacity: can ? 1 : 0.55 }} title={can ? '' : 'Bots só em mesa livre (cash) de 2 lugares'}>
      <input type="checkbox" data-testid={`bots-toggle-${t.name}`} checked={!!t.allowBots} disabled={!can && !t.allowBots}
        onChange={(e) => run(() => api('table-bots', { id: t.id, allow: e.target.checked }), e.target.checked ? `Bots permitidos em "${t.name}".` : `Bots desativados em "${t.name}": o bot sai ao fim da mão.`)} />
      Permitir bots
    </label>
  );
}

export function RoomsTab({ rooms, users, tables = [], run, flash }) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [open, setOpen] = useState(null);
  const [members, setMembers] = useState([]);
  const [toAdd, setToAdd] = useState('');

  const loadMembers = useCallback(async (roomId) => {
    try { setMembers((await api('room-members', { roomId })).members); } catch (e) { flash(e.message, false); }
  }, [flash]);
  useEffect(() => { if (open) loadMembers(open); }, [open, loadMembers, rooms]);

  const candidates = users.filter((u) => u.status === 'approved' && !members.some((m) => m.id === u.id));

  return (
    <div className="space-y-4">
      <div className="rounded-xl p-4" style={panel}>
        <h3 className="font-bold mb-3 text-sm uppercase tracking-wide" style={{ color: 'var(--accent)' }}>Nova sala</h3>
        <div className="flex flex-wrap gap-2">
          <input className="rounded-lg px-3 py-2 text-sm flex-1 min-w-[160px]" style={input} placeholder="Nome da sala" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
          <input className="rounded-lg px-3 py-2 text-sm flex-[2] min-w-[200px]" style={input} placeholder="Descrição (opcional)" maxLength={120} value={desc} onChange={(e) => setDesc(e.target.value)} />
          <button className="px-4 py-2 rounded-lg text-sm font-semibold" style={btn('primary')} disabled={name.trim().length < 2}
            onClick={() => run(async () => { await api('room-create', { name, description: desc }); setName(''); setDesc(''); }, 'Sala criada.')}>Criar sala</button>
        </div>
      </div>

      {rooms.length === 0 && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhuma sala criada. Crie a primeira acima.</p>}
      {rooms.map((r) => (
        <div key={r.id} className="rounded-xl p-4" style={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold">{r.name}</span>
              <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{r.members} liberado(s){r.description ? ` · ${r.description}` : ''}</span>
            </div>
            <div className="flex gap-2">
              <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('ghost')} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Fechar' : 'Jogadores'}</button>
              <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('ghost')} onClick={() => {
                const n = window.prompt('Novo nome da sala:', r.name); if (n === null) return;
                const d = window.prompt('Descrição:', r.description || ''); if (d === null) return;
                run(() => api('room-update', { roomId: r.id, name: n, description: d }), 'Sala atualizada.');
              }}>Renomear</button>
              <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('danger')}
                onClick={() => window.confirm(`Apagar a sala "${r.name}"? Os jogadores perdem o acesso a ela.`) && run(() => api('room-delete', { roomId: r.id }), 'Sala apagada.')}>Apagar</button>
            </div>
          </div>
          {(() => {
            const mine = tables.filter((t) => t.roomId === r.id);
            if (!mine.length) return null;
            const authorized = mine.filter((t) => t.allowBots).length;
            const seated = mine.filter((t) => t.botSeated).length;
            return (
              <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--panel-border)' }} data-testid={`room-tables-${r.name}`}>
                <p className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>Mesas da sala: {mine.length} · autorizadas a ter bots: {authorized} · bots sentados: {seated}</p>
                {mine.map((t) => (
                  <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>{t.name} <span className="text-xs" style={{ color: botLine(t).tone }}>{botLine(t).text}</span></span>
                    <BotToggle t={t} run={run} />
                  </div>
                ))}
              </div>
            );
          })()}
          {open === r.id && (
            <div className="mt-4 pt-4" style={{ borderTop: '1px solid var(--panel-border)' }}>
              <div className="flex flex-wrap gap-2 mb-3">
                {members.length === 0 && <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Ninguém liberado ainda.</span>}
                {members.map((m) => (
                  <span key={m.id} className="px-2.5 py-1 rounded-full text-xs" style={btn('ghost')}>
                    {m.username}{' '}
                    <button title="Remover" onClick={() => run(() => api('member-remove', { roomId: r.id, userId: m.id }), 'Acesso removido.')}>✕</button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <select className="rounded-lg px-2 py-2 text-sm" style={input} value={toAdd} onChange={(e) => setToAdd(e.target.value)}>
                  <option value="" style={{ color: '#111' }}>Escolher jogador…</option>
                  {candidates.map((u) => <option key={u.id} value={u.id} style={{ color: '#111' }}>{u.username}</option>)}
                </select>
                <button className="px-3 py-2 rounded-lg text-sm font-semibold" style={btn('primary')} disabled={!toAdd}
                  onClick={() => run(async () => { await api('member-add', { roomId: r.id, userId: toAdd }); setToAdd(''); }, 'Acesso liberado.')}>Liberar</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
