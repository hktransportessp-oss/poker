import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { BotToggle } from './RoomsTab.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

const toLocalInput = (t) => {
  if (!t) return '';
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
const EMPTY = { id: null, roomId: '', name: '', description: '', allowBots: false, mode: 'cash', startingChips: 1000, smallBlind: 10, bigBlind: 20, password: '', startAt: '', levelMinutes: 5, capacity: 6, minBuy: 500, maxBuy: 2000, isPrivate: false, wallet: 'training', rakePercent: '', rakeCapBB: '' };

export function OfficialTab({ tables, rooms, run }) {
  const [f, setF] = useState(null);
  const [onlyBots, setOnlyBots] = useState(false);
  const shown = onlyBots ? tables.filter((t) => t.allowBots) : tables;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const edit = (t) => setF({ ...EMPTY, ...t, password: '', startAt: toLocalInput(t.startAt), rakePercent: t.rakePercent ?? '', rakeCapBB: t.rakeCapBB ?? '' });
  const save = () => run(async () => {
    const r = await api('official-save', {
      ...f, allowBots: !!f.allowBots && f.mode === 'cash' && Number(f.capacity) === 2 && f.wallet !== 'purchased', wallet: f.mode === 'cash' && f.wallet === 'purchased' ? 'purchased' : 'training', startingChips: Number(f.startingChips), smallBlind: Number(f.smallBlind), bigBlind: Number(f.bigBlind),
      levelMinutes: Number(f.levelMinutes), capacity: Number(f.capacity), minBuy: Number(f.minBuy), maxBuy: Number(f.maxBuy), startAt: f.mode === 'tournament' && f.startAt ? new Date(f.startAt).getTime() : null,
      password: f.password === '' && f.id ? undefined : f.password,
      rakePercent: f.rakePercent === '' ? null : f.rakePercent, rakeCapBB: f.rakeCapBB === '' ? null : f.rakeCapBB,
    });
    setF(null);
    if (r.applied === false) throw new Error('Salvo, mas há jogadores sentados: use "Reiniciar" para aplicar as novas regras.');
  }, 'Mesa oficial salva.');
  const tourn = f?.mode === 'tournament';

  return (
    <div className="space-y-4">
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Mesas oficiais ficam sempre abertas, mesmo vazias, e voltam sozinhas se o servidor reiniciar.</p>
      {!f && <button className="px-4 py-2 rounded-lg text-sm font-semibold" style={btn('primary')} disabled={rooms.length === 0}
        onClick={() => setF({ ...EMPTY, roomId: rooms[0]?.id || '' })}>{rooms.length === 0 ? 'Crie uma sala primeiro' : 'Nova mesa oficial'}</button>}
      {f && (
        <div className="rounded-xl p-4 grid gap-3 sm:grid-cols-2" style={panel}>
          <label className="text-xs">Sala
            <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} value={f.roomId} onChange={set('roomId')}>
              {rooms.map((r) => <option key={r.id} value={r.id} style={{ color: '#111' }}>{r.name}</option>)}
            </select></label>
          <label className="text-xs">Nome
            <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={30} value={f.name} onChange={set('name')} /></label>
          <label className="text-xs">Tipo
            <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} value={f.mode} onChange={set('mode')}>
              <option value="cash" style={{ color: '#111' }}>Mesa livre (cash)</option>
              <option value="tournament" style={{ color: '#111' }}>Torneio</option>
            </select></label>
          <label className="text-xs">Lugares (2 a 10)
            <input type="number" min="2" max="10" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.capacity} onChange={set('capacity')} /></label>
          {f.mode === 'cash' ? (<>
            <label className="text-xs">Entrada mínima (fichas)
              <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.minBuy} onChange={set('minBuy')} /></label>
            <label className="text-xs">Entrada máxima (fichas)
              <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.maxBuy} onChange={set('maxBuy')} /></label>
          </>) : (
            <label className="text-xs">Fichas iniciais
              <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.startingChips} onChange={set('startingChips')} /></label>
          )}
          <label className="text-xs sm:col-span-2">Carteira da mesa
            <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="form-wallet" value={f.wallet || 'training'}
              onChange={(e) => setF({ ...f, wallet: e.target.value, allowBots: e.target.value === 'purchased' ? false : f.allowBots })} disabled={f.mode !== 'cash'}>
              <option value="training" style={{ color: '#111' }}>Fichas de treino</option>
              <option value="purchased" style={{ color: '#111' }}>Fichas compradas (sem adversários automáticos)</option>
            </select>
            <span className="text-[11px] block mt-1" style={{ color: 'var(--text-muted)' }}>Cada mesa aceita uma só carteira, e o servidor recusa a outra. Fichas compradas só em mesa livre.</span>
          </label>
          {f.mode === 'cash' && (<>
            <label className="text-xs">Taxa da casa por pote (%)
              <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="form-rake-percent" value={f.rakePercent} onChange={set('rakePercent')}
                placeholder={f.wallet === 'purchased' ? 'Padrão: 10' : 'Padrão: sem taxa'} /></label>
            <label className="text-xs">Teto da taxa (big blinds)
              <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="form-rake-cap" value={f.rakeCapBB} onChange={set('rakeCapBB')} placeholder="Padrão: 3 (0 = sem teto)" /></label>
            <p className="text-[11px] sm:col-span-2" style={{ color: 'var(--text-muted)' }}>Em branco usa o padrão: mesa de fichas compradas cobra 10% com teto de 3 big blinds; mesa de treino não cobra (preencha para ensinar como a taxa funciona). Mão que termina antes do flop nunca paga.{f.wallet === 'purchased' || Number(f.rakePercent) > 0 ? ` Nesta mesa: até ${Math.floor((Number(f.rakeCapBB === '' ? 3 : f.rakeCapBB) || 0) * Number(f.bigBlind || 0)) || 'sem teto'} fichas por pote.` : ''}</p>
          </>)}
          <div className="sm:col-span-2 rounded-lg px-3 py-2" style={{ border: '1px solid var(--panel-border)' }}>
            <label className="text-xs flex items-center gap-2" style={{ minHeight: 44, opacity: f.mode === 'cash' && Number(f.capacity) === 2 && f.wallet !== 'purchased' ? 1 : 0.55 }}>
              <input type="checkbox" data-testid="form-allow-bots" checked={!!f.allowBots} disabled={!(f.mode === 'cash' && Number(f.capacity) === 2) || f.wallet === 'purchased'}
                onChange={(e) => setF({ ...f, allowBots: e.target.checked })} />
              Permitir bots (mesa de treino com fichas de demonstração)
            </label>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Desligado por padrão. Só em mesa livre de 2 lugares: quando um humano senta e há vaga, 1 bot senta também. Se outro humano entrar na fila, o bot sai entre as mãos. As mãos de treino não entram no ranking.
            </p>
          </div>
          <label className="text-xs flex items-center gap-2 sm:col-span-2" style={{ minHeight: 44 }}>
            <input type="checkbox" checked={f.isPrivate} onChange={(e) => setF({ ...f, isPrivate: e.target.checked })} />
            Mesa privada (exige senha para entrar; mesa pública só exige acesso à sala)
          </label>
          <label className="text-xs">Small blind
            <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.smallBlind} onChange={set('smallBlind')} /></label>
          <label className="text-xs">Big blind
            <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.bigBlind} onChange={set('bigBlind')} /></label>
          {tourn && <>
            <label className="text-xs">Início (data e hora)
              <input type="datetime-local" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.startAt} onChange={set('startAt')} /></label>
            <label className="text-xs">Minutos por nível de blinds
              <input type="number" min="1" max="60" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.levelMinutes} onChange={set('levelMinutes')} /></label>
          </>}
          <label className="text-xs">Senha da mesa {f.id && f.hasPassword ? '(deixe vazio para manter)' : '(opcional)'}
            <input type="text" autoComplete="off" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={40} value={f.password} onChange={set('password')} /></label>
          <label className="text-xs">Descrição
            <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={120} value={f.description} onChange={set('description')} /></label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="px-4 py-2 rounded-lg text-sm font-semibold" style={btn('primary')} disabled={f.name.trim().length < 2} onClick={save}>Salvar</button>
            <button className="px-4 py-2 rounded-lg text-sm" style={btn('ghost')} onClick={() => setF(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {tables.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtro de mesas">
          {[[false, `Todas (${tables.length})`], [true, `Com bots autorizados (${tables.filter((t) => t.allowBots).length})`]].map(([v, label]) => (
            <button key={String(v)} aria-pressed={onlyBots === v} data-testid={v ? 'filter-bots' : 'filter-all'} onClick={() => setOnlyBots(v)}
              className="px-3 rounded-full text-xs font-semibold" style={{ minHeight: 44, ...(onlyBots === v ? btn('primary') : btn('ghost')) }}>{label}</button>
          ))}
        </div>
      )}
      {tables.length === 0 && !f && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhuma mesa oficial ainda.</p>}
      {tables.length > 0 && shown.length === 0 && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhuma mesa com bots autorizados. Marque “Permitir bots” em uma mesa livre de 2 lugares.</p>}
      {shown.map((t) => (
        <div key={t.id} className="rounded-xl p-4 flex flex-wrap items-center justify-between gap-2" style={panel} data-testid={`table-row-${t.name}`}>
          <div>
            <span className="font-bold">{t.name}</span>
            {t.wallet === 'purchased' && <span className="text-xs ml-2 px-2 py-0.5 rounded-full" style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }} data-testid={`table-wallet-${t.name}`}>Fichas compradas</span>}
            <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>
              {rooms.find((r) => r.id === t.roomId)?.name || '—'} · {t.mode === 'tournament' ? 'Torneio' : 'Mesa livre'} · {t.capacity} lugares · blinds {t.smallBlind}/{t.bigBlind} · {t.mode === 'cash' ? `entrada ${t.minBuy}–${t.maxBuy}` : `${t.startingChips} fichas`}{t.mode === 'cash' ? ` · taxa ${t.rakePercent ?? (t.wallet === 'purchased' ? 10 : 0)}%` : ''} · {t.isPrivate ? 'privada' : 'pública'}
              {t.startAt ? ` · início ${fmtDate(t.startAt)}` : ''}{t.hasPassword ? ' · com senha' : ''}
              {t.closing ? ' · encerrando ao fim da mão' : t.open ? ` · aberta (${t.players || 0} no lobby)` : ' · fechada'}
            </span>
            <div className="mt-1 text-xs flex flex-wrap gap-x-3" data-testid={`table-status-${t.name}`}>
              {t.open && <span>Ocupação: <strong>{t.seated ?? 0}/{t.capacity}</strong>{t.handInProgress ? ' · mão em andamento' : ''}</span>}
              {t.open && <span>Fila de espera: <strong>{t.queue ?? 0}</strong></span>}
              <span style={{ color: botLine(t).tone }}>{botLine(t).text}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <BotToggle t={t} run={run} />
            <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('ghost')} onClick={() => edit(t)}>Editar</button>
            {t.enabled && !t.closing && (
              <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('ghost')}
                onClick={() => window.confirm('Encerrar a mesa? A mão em andamento termina, as fichas de quem está sentado voltam para a carteira e a mesa fica fechada.') && run(() => api('official-close', { id: t.id }), 'Encerramento pedido: a mesa fecha ao fim da mão.')}>Encerrar</button>
            )}
            <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('ghost')}
              onClick={() => (t.enabled ? window.confirm('Reiniciar a mesa com as regras salvas? Quem estiver sentado recebe as fichas de volta ao fim da mão.') : true) && run(() => api('official-reopen', { id: t.id }), t.enabled ? 'Reinício pedido.' : 'Mesa reaberta.')}>{t.enabled ? 'Reiniciar' : 'Reabrir'}</button>
            <button className="px-3 py-1.5 rounded-lg text-sm" style={btn('danger')}
              onClick={() => window.confirm(`Apagar a mesa "${t.name}"?`) && run(() => api('official-delete', { id: t.id }), 'Mesa apagada.')}>Apagar</button>
          </div>
        </div>
      ))}
    </div>
  );
}
