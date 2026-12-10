import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Acessos: o proprietário decide quem usa cada permissão (separadas entre si). */
export function AccessTab({ players, run }) {
  const sec = useSection('permissions-list', (r) => r, 15000);
  const [q, setQ] = useState('');
  const grants = new Map((sec.data?.grants || []).map((g) => [g.userId, g.permissions]));
  const avail = sec.data?.available || [];
  const people = players.filter((u) => !u.isAdmin && u.status === 'approved' && (grants.has(u.id) || !q.trim() || u.username.toLowerCase().includes(q.trim().toLowerCase())));
  const shown = q.trim() ? people : people.filter((u) => grants.has(u.id));
  const set = (u, p, allowed) => run(async () => { await api('permission-set', { userId: u.id, permission: p, allowed }); sec.reload(); }, allowed ? `Permissão concedida a ${u.username}.` : `Permissão retirada de ${u.username}.`);
  return (
    <SectionState sec={sec}>
      <div className="space-y-3">
        <input className="w-full rounded-lg px-3 py-2 text-sm" style={{ ...input, minHeight: 44 }} placeholder="Buscar jogador para dar permissões…" aria-label="Buscar jogador" data-testid="access-search" value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{q.trim() ? 'Nenhum jogador encontrado.' : 'Ninguém tem permissões delegadas. Busque um jogador acima.'}</p>}
        {shown.map((u) => (
          <div key={u.id} className="rounded-xl p-4" style={panel} data-testid={`access-${u.username}`}>
            <div className="font-bold mb-1">{u.username}</div>
            {avail.map((p) => (
              <label key={p.id} className="flex items-center gap-3 text-sm cursor-pointer" style={{ minHeight: 44 }}>
                <input type="checkbox" data-testid={`perm-${u.username}-${p.id}`} checked={!!grants.get(u.id)?.includes(p.id)} onChange={(e) => set(u, p.id, e.target.checked)} />
                {p.label}
              </label>
            ))}
          </div>
        ))}
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Quem recebe uma permissão vê no painel só a parte dela. Financeiro, jogadores, ajustes de fichas e acessos continuam só com o proprietário.</p>
      </div>
    </SectionState>
  );
}
