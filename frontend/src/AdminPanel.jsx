import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE } from './constants.js';
import { SuitSpade, IconLogout } from './components/icons.jsx';
import { LedgerList } from './components/LedgerModal.jsx';

const ERRORS = {
  forbidden: 'Sem permissão de administrador.',
  user_not_found: 'Jogador não encontrado.',
  not_pending: 'Este cadastro já foi tratado.',
  cannot_block_admin: 'O administrador não pode ser bloqueado.',
  invalid_amount: 'Valor inválido.',
  insufficient_funds: 'O jogador não tem fichas suficientes para essa retirada.',
  invalid_name: 'O nome da sala deve ter de 2 a 30 caracteres.',
  name_taken: 'Já existe uma sala com esse nome.',
  room_has_tables: 'Feche as mesas desta sala antes de apagá-la.',
  not_found: 'Sala não encontrada.',
  too_many_requests: 'Muitas ações seguidas. Aguarde um instante.',
};

async function api(path, body = {}) {
  const token = localStorage.getItem('pokerToken');
  const res = await fetch(`${API_BASE}/api/admin/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(ERRORS[data.error] || 'Não foi possível concluir a ação.');
  return data;
}

const panel = { background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' };
const input = { background: 'rgba(255,255,255,0.05)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' };
const btn = (kind = 'ghost') => ({
  primary: { background: 'var(--button-primary)', color: '#10131c' },
  danger: { background: 'rgba(220,70,70,0.14)', color: '#e07a7a', border: '1px solid rgba(220,70,70,0.35)' },
  ghost: { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' },
}[kind]);
const fmtDate = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const STATUS = { approved: ['Ativo', '#5fd08a'], pending: ['Pendente', '#e6b84a'], blocked: ['Bloqueado', '#e07a7a'] };

function Badge({ status }) {
  const [label, color] = STATUS[status] || [status, 'var(--text-muted)'];
  return <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{ color, border: `1px solid ${color}` }}>{label}</span>;
}

export default function AdminPanel({ onLogout }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('pending');
  const [users, setUsers] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [msg, setMsg] = useState(null); // { ok, text }
  const [loading, setLoading] = useState(true);

  const flash = (text, ok = true) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 4000); };

  const reload = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([api('users'), api('rooms')]);
      setUsers(u.users); setRooms(r.rooms);
    } catch (e) { flash(e.message, false); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { reload(); const t = setInterval(reload, 10000); return () => clearInterval(t); }, [reload]);

  const run = async (fn, okText) => {
    try { await fn(); if (okText) flash(okText); await reload(); }
    catch (e) { flash(e.message, false); }
  };

  const downloadBackup = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/backup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken') }) });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `strategy-poker-club-backup-${new Date().toISOString().slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(a.href);
      flash('Backup baixado. Guarde o arquivo em local seguro.');
    } catch { flash('Não foi possível gerar o backup.', false); }
  };

  const pending = users.filter((u) => u.status === 'pending');
  const players = users.filter((u) => u.status !== 'pending');

  return (
    <div className="min-h-screen p-4 md:p-8" style={{ background: 'var(--bg-gradient)', color: 'var(--text-primary)' }}>
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-soft)', color: 'var(--accent)' }}><SuitSpade size={24} /></div>
            <div>
              <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>Painel do administrador</h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Strategy Poker Club</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={downloadBackup} className="px-4 py-2 rounded-lg text-sm" style={btn('ghost')} title="Baixa uma cópia de todas as contas e fichas">Baixar backup</button>
            <button onClick={() => navigate('/lobby')} className="px-4 py-2 rounded-lg text-sm font-semibold" style={btn('primary')}>Ir para o salão</button>
            <button onClick={onLogout} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm" style={btn('danger')}><IconLogout /> Sair</button>
          </div>
        </div>

        {msg && (
          <div role="status" className="mb-4 px-4 py-2 rounded-lg text-sm" style={{ color: msg.ok ? '#5fd08a' : '#ff8a8a', border: `1px solid ${msg.ok ? '#2f7a4d' : '#7a2f2f'}`, background: 'rgba(0,0,0,0.25)' }}>{msg.text}</div>
        )}

        <div className="flex gap-1 mb-4 border-b" style={{ borderColor: 'var(--panel-border)' }}>
          {[['pending', `Pendentes (${pending.length})`], ['players', `Jogadores (${players.length})`], ['rooms', `Salas (${rooms.length})`], ['ledger', 'Movimentações']].map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} className="px-4 py-2 text-sm font-semibold"
              style={{ color: tab === id ? 'var(--accent)' : 'var(--text-muted)', borderBottom: `2px solid ${tab === id ? 'var(--accent)' : 'transparent'}` }}>{label}</button>
          ))}
        </div>

        {loading ? <p style={{ color: 'var(--text-muted)' }}>Carregando…</p> : (
          <>
            {tab === 'pending' && <PendingTab pending={pending} rooms={rooms} run={run} />}
            {tab === 'players' && <PlayersTab players={players} rooms={rooms} run={run} />}
            {tab === 'ledger' && <LedgerList endpoint="admin/ledger" showUser />}
            {tab === 'rooms' && <RoomsTab rooms={rooms} users={users} run={run} flash={flash} />}
          </>
        )}
      </div>
    </div>
  );
}

function PendingTab({ pending, rooms, run }) {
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

function PlayersTab({ players, rooms, run }) {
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
            </div>
            {!u.isAdmin && (u.status === 'blocked'
              ? <button className="px-3 py-1.5 rounded-lg text-sm font-semibold" style={btn('primary')} onClick={() => run(() => api('unblock', { userId: u.id }), `${u.username} desbloqueado(a).`)}>Desbloquear</button>
              : <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('danger')} onClick={() => window.confirm(`Bloquear ${u.username}? Ele(a) será desconectado(a) agora.`) && run(() => api('block', { userId: u.id }), `${u.username} bloqueado(a).`)}>Bloquear</button>)}
          </div>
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

function RoomsTab({ rooms, users, run, flash }) {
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
