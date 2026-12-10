import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';

const post = async (path, body = {}) => {
  const r = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) });
  return r.json().catch(() => ({ error: 'network' }));
};
const when = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const shell = { background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
const field = { minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
const ERR = { too_short: 'Escreva um pouco mais sobre o que aconteceu.', too_many_open: 'Você já tem 5 chamados abertos. Responda em um deles.', invalid_topic: 'Escolha o assunto.' };

/** Falar com a casa: abrir chamado, ver respostas e responder. */
export default function SupportModal({ onClose }) {
  const [d, setD] = useState(null);
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [openId, setOpenId] = useState(null);
  const [reply, setReply] = useState('');
  const [msg, setMsg] = useState('');
  const load = async () => setD(await post('support/mine', { markRead: true }));
  useEffect(() => { load(); }, []);
  const send = async () => {
    setMsg('');
    const r = await post('support/open', { topic, text });
    if (r.error) { setMsg(ERR[r.error] || 'Não foi possível enviar.'); return; }
    setTopic(''); setText(''); setOpenId(r.ticket.id); setMsg('Chamado enviado. A resposta aparece aqui.'); load();
  };
  const answer = async (id) => {
    const r = await post('support/reply', { id, text: reply });
    if (!r.error) { setReply(''); load(); }
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Falar com a casa" data-testid="support-modal" className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl p-4" style={shell} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold text-lg">Falar com a casa</h2>
          <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>
        {!d && <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>}
        {d && !d.error && (<>
          <label className="block text-sm mb-1" htmlFor="sup-topic">Assunto</label>
          <select id="sup-topic" className="w-full rounded-lg px-3 mb-2" style={field} value={topic} onChange={(e) => setTopic(e.target.value)} data-testid="support-topic">
            <option value="" style={{ color: '#111' }}>Escolha…</option>
            {Object.entries(d.topics).map(([k, l]) => <option key={k} value={k} style={{ color: '#111' }}>{l}</option>)}
          </select>
          <label className="block text-sm mb-1" htmlFor="sup-text">O que aconteceu?</label>
          <textarea id="sup-text" rows={4} maxLength={2000} className="w-full rounded-lg px-3 py-2 mb-2" style={field} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Conte com detalhes: mesa, horário, o que você esperava." data-testid="support-text" />
          <button className="w-full rounded-lg font-semibold disabled:opacity-40" style={{ minHeight: 48, background: 'var(--button-primary)', color: '#10131c' }}
            disabled={!topic || text.trim().length < 5} onClick={send} data-testid="support-send">Enviar chamado</button>
          {msg && <p className="text-sm mt-2" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}
          {d.tickets.length > 0 && <h3 className="font-semibold mt-4 mb-2">Seus chamados</h3>}
          {d.tickets.map((t) => (
            <div key={t.id} className="rounded-xl p-3 mb-2" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--panel-border)' }} data-testid="support-ticket">
              <button className="w-full text-left flex justify-between gap-2" style={{ minHeight: 36 }} onClick={() => setOpenId(openId === t.id ? null : t.id)} aria-expanded={openId === t.id}>
                <span className="text-sm">{t.topicLabel}{t.unread ? <b style={{ color: 'var(--accent)' }}> · nova resposta</b> : null}</span>
                <span className="text-xs" style={{ color: t.status === 'open' ? '#e6b84a' : 'var(--text-muted)' }}>{t.status === 'open' ? 'Aberto' : 'Resolvido'}</span>
              </button>
              {openId === t.id && (<>
                <ul className="space-y-2 mt-2">
                  {t.messages.map((m, i) => (
                    <li key={i} className="rounded-lg px-3 py-2 text-sm" style={{ background: m.fromHouse ? 'rgba(201,164,92,0.12)' : 'rgba(255,255,255,0.05)' }}>
                      <div className="text-xs mb-0.5" style={{ color: 'var(--text-muted)' }}>{m.fromHouse ? 'A casa' : 'Você'} · {when(m.at)}</div>{m.text}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 mt-2">
                  <input className="flex-1 rounded-lg px-3" style={field} value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} placeholder="Responder" aria-label="Responder" />
                  <button className="rounded-lg px-3 font-semibold disabled:opacity-40" style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c' }} disabled={!reply.trim()} onClick={() => answer(t.id)}>Enviar</button>
                </div>
              </>)}
            </div>
          ))}
        </>)}
      </div>
    </div>
  );
}
