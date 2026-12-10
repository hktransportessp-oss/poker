import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

export function TournamentsTab({ list, rooms, run }) {
  const blank = { id: null, roomId: rooms[0]?.id || '', name: '', startAt: '', minPlayers: 2, maxPlayers: 6, startingChips: 1500, smallBlind: 10, levelMinutes: 5, entryKind: 'free', entryWallet: 'training', entryFee: '', housePct: 10 };
  const [f, setF] = useState(null);
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ST = { scheduled: 'Agendado', open: 'Mesa aberta', running: 'Em andamento', finished: 'Encerrado', cancelled: 'Cancelado' };
  const save = () => run(async () => {
    await api('tournament-save', { ...f, entryWallet: f.entryKind === 'free' ? 'free' : f.entryWallet, entryFee: f.entryKind === 'free' ? 0 : Number(f.entryFee), housePct: f.housePct === '' ? 10 : f.housePct, startAt: new Date(f.startAt).getTime(), minPlayers: Number(f.minPlayers), maxPlayers: Number(f.maxPlayers), startingChips: Number(f.startingChips), smallBlind: Number(f.smallBlind), levelMinutes: Number(f.levelMinutes) });
    setF(null);
  }, 'Torneio agendado.');
  return (
    <div className="space-y-4">
      {!f && <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={rooms.length === 0} onClick={() => setF(blank)}>{rooms.length === 0 ? 'Crie uma sala primeiro' : 'Agendar torneio'}</button>}
      {f && (
        <div className="rounded-xl p-4 grid gap-3 sm:grid-cols-2" style={panel}>
          <label className="text-xs">Sala
            <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} value={f.roomId} onChange={set('roomId')}>{rooms.map((r) => <option key={r.id} value={r.id} style={{ color: '#111' }}>{r.name}</option>)}</select></label>
          <label className="text-xs">Nome
            <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={40} value={f.name} onChange={set('name')} /></label>
          <label className="text-xs">Início (data e hora)
            <input type="datetime-local" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.startAt} onChange={set('startAt')} /></label>
          <label className="text-xs">Inscrição
            <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="t-entry-kind" value={f.entryKind} onChange={set('entryKind')}>
              <option value="free" style={{ color: '#111' }}>Gratuita</option>
              <option value="fee" style={{ color: '#111' }}>Em fichas</option>
            </select></label>
          {f.entryKind === 'fee' ? (<>
            <label className="text-xs">Carteira cobrada na inscrição
              <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="t-entry-wallet" value={f.entryWallet} onChange={set('entryWallet')}>
                <option value="training" style={{ color: '#111' }}>Fichas de treino</option>
                <option value="purchased" style={{ color: '#111' }}>Fichas compradas</option>
              </select></label>
            <label className="text-xs">Valor da inscrição (fichas)
              <input type="number" min="1" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="t-entry-fee" value={f.entryFee} onChange={set('entryFee')} placeholder="Ex.: 2000" /></label>
            <label className="text-xs">Taxa da casa sobre as inscrições (%)
              <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="t-house-pct" value={f.housePct} onChange={set('housePct')} placeholder="Padrão: 10" /></label>
            <p className="text-[11px] self-end" style={{ color: 'var(--text-muted)' }}>O resto vira prêmio e é pago sozinho no fim: até 3 inscritos o 1º leva tudo; 4 a 6 pagam 65/35; 7 a 12 pagam 50/30/20.</p>
          </>) : <div className="hidden sm:block" />}
          <label className="text-xs">Pilha inicial (fichas de torneio)
            <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="t-starting" value={f.startingChips} onChange={set('startingChips')} /></label>
          {f.entryKind === 'fee' && <p className="text-xs sm:col-span-2" style={{ color: 'var(--text-muted)' }}>A inscrição é cobrada uma única vez, da carteira escolhida. A pilha inicial é outra coisa: são as fichas de torneio com que cada jogador começa (por exemplo, inscrição de 2.000 e pilha de 10.000). Se o torneio for cancelado, cada inscrição volta para a carteira de origem. Depois que alguém se inscrever, carteira e valor não mudam mais.</p>}
          <label className="text-xs">Mínimo de inscritos (2 a 10)
            <input type="number" min="2" max="10" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.minPlayers} onChange={set('minPlayers')} /></label>
          <label className="text-xs">Vagas (máximo de inscritos, até 10)
            <input type="number" min="2" max="10" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.maxPlayers} onChange={set('maxPlayers')} /></label>
          <label className="text-xs">Small blind inicial
            <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.smallBlind} onChange={set('smallBlind')} /></label>
          <label className="text-xs">Minutos por nível de blinds
            <input type="number" min="1" max="60" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.levelMinutes} onChange={set('levelMinutes')} /></label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={f.name.trim().length < 2 || !f.startAt || (f.entryKind === 'fee' && !(Number(f.entryFee) >= 1))} onClick={save}>Agendar</button>
            <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setF(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {list.length === 0 && !f && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhum torneio agendado.</p>}
      {list.map((t) => (
        <div key={t.id} className="rounded-xl p-4" style={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold">🏆 {t.name}</span>
              <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{ST[t.status] || t.status} · {fmtDate(t.startAt)} · {t.registered}/{t.maxPlayers} inscritos (mín. {t.minPlayers}) · {t.entryWallet === 'free' ? 'inscrição gratuita' : `inscrição ${num(t.entryFee)} fichas (${WALLET_PT[t.entryWallet].toLowerCase()})`} · pilha inicial {num(t.startingChips)} · blinds {t.smallBlind}/{t.bigBlind}{t.cancelReason ? ` · ${t.cancelReason}` : ''}</span>
            </div>
            <div className="flex gap-2">
              <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Fechar' : 'Inscritos'}</button>
              {['scheduled', 'open', 'running'].includes(t.status) && (
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 44 }}
                  onClick={() => { const r = window.prompt('Motivo do cancelamento (aparece para os jogadores):', 'cancelado pelo administrador'); if (r !== null) run(() => api('tournament-cancel', { id: t.id, reason: r }), 'Torneio cancelado.'); }}>Cancelar torneio</button>
              )}
            </div>
          </div>
          {open === t.id && (
            <ol className="mt-3 pt-3 text-sm space-y-1" style={{ borderTop: '1px solid var(--panel-border)' }}>
              {t.entries.length === 0 && <li style={{ color: 'var(--text-muted)' }}>Ninguém inscrito.</li>}
              {t.entries.map((e) => <li key={e.userId}>{e.place ? `${e.place}º · ` : ''}{e.username}{e.feeAmount > 0 && <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{{ charging: 'cobrando…', charged: `pagou ${num(e.feeAmount)}`, refunding: 'devolvendo…', refunded: `devolvido ${num(e.feeAmount)}` }[e.feeStatus] || ''}</span>}</li>)}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}
