import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE } from '../constants.js';

const post = (path, body = {}) => fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) }).then((r) => r.json());
const when = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const shell = { background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };

/** Caixa de mensagens da casa (funciona com ou sem notificações). */
export default function InboxModal({ onClose, onUnread }) {
  const [d, setD] = useState(null);
  const navigate = useNavigate();
  const load = () => post('inbox').then((r) => { setD(r); onUnread?.(r.unread || 0); }).catch(() => setD({ error: true }));
  useEffect(() => { load(); }, []);
  const open = async (m) => {
    await post('inbox/read', { clicked: m.id }).catch(() => {});
    onClose();
    navigate(m.url.startsWith('/') ? m.url : '/lobby');
  };
  const readAll = async () => { const r = await post('inbox/read', {}); onUnread?.(r.unread || 0); load(); };
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Mensagens" data-testid="inbox-modal" className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl p-4" style={shell} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3 gap-2">
          <h2 className="font-semibold text-lg">Mensagens</h2>
          <div className="flex gap-1">
            {d?.unread > 0 && <button className="text-xs underline px-2" style={{ minHeight: 44 }} onClick={readAll}>Marcar todas como lidas</button>}
            <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
          </div>
        </div>
        {!d && <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>}
        {d?.messages?.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma mensagem ainda. Os avisos da casa aparecem aqui.</p>}
        <ul className="space-y-2">
          {d?.messages?.map((m) => (
            <li key={m.id}>
              <button className="w-full text-left rounded-xl p-3" onClick={() => open(m)} data-testid="inbox-item"
                style={{ background: m.readAt ? 'rgba(255,255,255,0.03)' : 'rgba(201,164,92,0.1)', border: `1px solid ${m.readAt ? 'var(--panel-border)' : 'rgba(201,164,92,0.45)'}` }}>
                <div className="flex justify-between gap-2"><b className="text-sm">{!m.readAt && <span className="sr-only">Não lida: </span>}{m.title}</b><span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{when(m.at)}</span></div>
                <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>{m.body}</p>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
