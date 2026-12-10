import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Suporte: chamados dos jogadores, com resposta e encerramento. */
export function SupportTab({ run }) {
  const [status, setStatus] = useState('open');
  const sec = useSection('support-list', (r) => r, 15000, true, { status });
  const [drafts, setDrafts] = useState({});
  const d = sec.data;
  const send = (t, close) => run(async () => { await api('support-reply', { id: t.id, text: drafts[t.id] || '', close }); setDrafts({ ...drafts, [t.id]: '' }); sec.reload(); }, close ? 'Respondido e resolvido.' : 'Resposta enviada.');
  const setSt = (t, st) => run(async () => { await api('support-status', { id: t.id, status: st }); sec.reload(); });
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            {[['open', `Abertos (${d.open})`], ['closed', 'Resolvidos'], ['all', 'Todos']].map(([k, l]) => (
              <button key={k} className="px-3 rounded-lg text-sm" style={{ ...btn(status === k ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setStatus(k)}>{l}</button>
            ))}
          </div>
          {d.tickets.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhum chamado aqui.</p>}
          {d.tickets.map((t) => (
            <div key={t.id} className="rounded-xl p-4" style={panel} data-testid="support-row">
              <div className="flex justify-between gap-2 mb-2 flex-wrap">
                <b className="text-sm">{t.username} · {t.topicLabel}</b>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(t.updatedAt)}{t.lobbyId ? ` · mesa ${t.lobbyId.slice(0, 8)}` : ''}</span>
              </div>
              <ul className="space-y-1.5 mb-2">
                {t.messages.map((m, i) => <li key={i} className="text-sm rounded-lg px-3 py-2" style={{ background: m.fromHouse ? 'rgba(201,164,92,0.12)' : 'rgba(255,255,255,0.05)' }}>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{m.fromHouse ? `Casa (${m.author})` : m.author} · {fmtDate(m.at)}</span><br />{m.text}</li>)}
              </ul>
              <textarea rows={2} maxLength={2000} className="w-full rounded-lg px-3 py-2 mb-2" style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                value={drafts[t.id] || ''} onChange={(e) => setDrafts({ ...drafts, [t.id]: e.target.value })} placeholder="Resposta para o jogador" aria-label={`Responder ${t.username}`} />
              <div className="flex gap-2 flex-wrap">
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} disabled={!(drafts[t.id] || '').trim()} onClick={() => send(t, true)}>Responder e resolver</button>
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} disabled={!(drafts[t.id] || '').trim()} onClick={() => send(t, false)}>Só responder</button>
                {t.status === 'open'
                  ? <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={() => setSt(t, 'closed')}>Marcar resolvido</button>
                  : <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={() => setSt(t, 'open')}>Reabrir</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionState>
  );
}
