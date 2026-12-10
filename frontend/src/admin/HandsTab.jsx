import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

export function HandsTab() {
  const [q, setQ] = useState('');
  const [hands, setHands] = useState(null);
  const [hand, setHand] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    if (busy) return;
    setBusy(true); setErr(null); setHand(null);
    try {
      const text = q.trim().replace(/^#/, '');
      if (/^\d+$/.test(text)) { const d = await api('hand', { id: Number(text) }); setHand(d.hand); setHands(null); }
      else { const d = await api('hands', { q: text }); setHands(d.hands); }
    } catch (e) { setErr(e.message === ERRORS.not_found ? 'Nenhuma mão com esse ID.' : e.message); setHands(null); }
    finally { setBusy(false); }
  };
  useEffect(() => { search(); /* lista as últimas ao abrir */ }, []); // eslint-disable-line
  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <input className="flex-1 min-w-0 rounded-lg px-3 text-sm" style={{ ...input, minHeight: 44 }} placeholder="ID da mão (ex.: 123) ou nome de jogador/mesa" value={q} onChange={(e) => setQ(e.target.value)} data-testid="hand-search" />
        <button type="submit" disabled={busy} className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }}>{busy ? 'Buscando…' : 'Buscar'}</button>
      </form>
      {err && <p role="alert" className="text-sm" style={{ color: '#ff8a8a' }}>{err}</p>}
      {hand && <HandView hand={hand} />}
      {hands && hands.length === 0 && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhuma mão encontrada.</p>}
      {hands && hands.map((h) => (
        <button key={h.id} className="w-full text-left rounded-xl p-3 text-sm" style={{ ...panel, minHeight: 44 }} onClick={() => { setHand(h); }}>
          <b>#{h.id}</b> · {h.lobbyName} · {fmtDate(h.endedAt)} · pote {h.pot} · {h.result.winners || '—'}
        </button>
      ))}
    </div>
  );
}

function HandView({ hand }) {
  return (
    <div className="rounded-xl p-4 text-sm" style={panel} data-testid="hand-view">
      <div className="font-bold mb-1">Mão #{hand.id} · {hand.lobbyName}</div>
      <div style={{ color: 'var(--text-muted)' }}>{fmtDate(hand.endedAt)} · {hand.mode === 'cash' ? 'mesa livre' : 'torneio'} · pote {hand.pot}</div>
      <div className="mt-2">Mesa: {hand.board.length ? hand.board.join(' ') : '—'}</div>
      <div>Resultado: {hand.result.winners || '—'}{hand.result.handName ? ` (${hand.result.handName})` : ''}</div>
      <table className="mt-2 w-full text-xs">
        <thead><tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}><th>Jogador</th><th>Cartas</th><th>Apostou</th><th>Fichas</th><th></th></tr></thead>
        <tbody>{hand.players.map((p) => (
          <tr key={p.name}><td>{p.name}</td><td>{p.cards.join(' ') || '—'}</td><td>{p.bet}</td><td>{p.chips}</td><td>{p.folded ? 'desistiu' : p.allIn ? 'all-in' : ''}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}
