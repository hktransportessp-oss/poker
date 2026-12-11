// Truco e Pife no painel: mesas por modalidade (carteira, entrada, taxa), ativar/pausar fichas compradas e partidas.
import React, { useState } from 'react';
import { api, panel, input, btn, fmtDate, useSection, SectionState, num } from './shared.jsx';

const GAMES = [['truco_paulista', 'Truco Paulista'], ['truco_mineiro', 'Truco Mineiro'], ['pife', 'Pife']];
const GAME_PT = Object.fromEntries(GAMES);
const WALLET = { training: 'Grátis (treino)', purchased: 'Fichas compradas' };
const M_STATUS = { waiting: 'Esperando', running: 'Em jogo', settling: 'Liquidando', settled: 'Encerrada', cancelled: 'Cancelada' };
const E_STATUS = { reserving: 'reservando', paid: 'paga', won: 'venceu', lost: 'perdeu', refunding: 'devolvendo', refunded: 'devolvida', failed: 'recusada', abandoned: 'desistiu', abandoned_paid: 'devolvendo' };
const CANCEL = { server_restart: 'reinício do servidor', draw_limit: 'empate (limite de rodadas)', empty: 'sem jogadores', start_failed: 'falha ao iniciar' };

export function CardGamesTab({ run, owner }) {
  const tables = useSection('card-tables', (r) => r, 10000);
  const [filter, setFilter] = useState({ game: '', wallet: '', status: '' });
  const matches = useSection('card-matches', (r) => r, 15000, owner, filter);
  const [f, setF] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = () => run(async () => {
    await api('card-table-save', { id: f.id || undefined, game: f.game, wallet: f.wallet, name: f.name, entry: Number(f.entry), feePct: Number(f.feePct), active: !!f.active, sort: Number(f.sort || 0) });
    setF(null); tables.reload();
  }, 'Mesa salva. Vale para as próximas partidas.');
  const toggleGame = (game, wallet, active) => run(async () => { await api('card-game-active', { game, wallet, active }); tables.reload(); },
    active ? `${WALLET[wallet]} ativadas em ${GAME_PT[game]}.` : `${WALLET[wallet]} pausadas em ${GAME_PT[game]}. Partidas em andamento terminam normalmente.`);
  const list = tables.data?.tables || [];
  const pot = f ? Number(f.entry || 0) * (f.game === 'pife' ? 2 : 4) : 0;
  const fee = f ? Math.floor(pot * Number(f.feePct || 0) / 100) : 0;

  return (
    <div className="space-y-6" data-testid="admin-cards">
      <SectionState sec={tables}>
        <div className="space-y-4">
          {!f && <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} data-testid="ct-new"
            onClick={() => setF({ id: null, game: 'truco_paulista', wallet: 'training', name: '', entry: 1000, feePct: 0, active: true, sort: 0 })}>Nova mesa</button>}
          {f && (
            <div className="rounded-xl p-4 grid gap-3 sm:grid-cols-2" style={panel} data-testid="ct-form">
              <label className="text-xs">Modalidade
                <select className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.game} onChange={set('game')} disabled={!!f.id} data-testid="ct-game">
                  {GAMES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
              <label className="text-xs">Carteira
                <select className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.wallet} onChange={set('wallet')} disabled={!owner && (f.wallet === 'purchased' || !f.id)} data-testid="ct-wallet">
                  {Object.entries(WALLET).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
              <label className="text-xs">Nome da mesa
                <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={40} value={f.name} onChange={set('name')} data-testid="ct-name" placeholder="Ex.: Paulista R$ 5" /></label>
              <label className="text-xs">Entrada (fichas por jogador)
                <input type="number" min="0" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.entry} onChange={set('entry')} data-testid="ct-entry" /></label>
              <label className="text-xs">Taxa da casa (%)
                <input type="number" min="0" max="20" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.feePct} onChange={set('feePct')} data-testid="ct-fee" /></label>
              <label className="text-xs flex items-center gap-2 mt-5"><input type="checkbox" checked={!!f.active} onChange={set('active')} disabled={!owner && f.wallet === 'purchased'} /> Mesa ativa</label>
              <p className="text-xs sm:col-span-2" style={{ color: 'var(--text-muted)' }} data-testid="ct-preview">
                Pote {num(pot)} · taxa {num(fee)} · prêmio {num(pot - fee)}{f.game !== 'pife' ? ` (${num(Math.floor((pot - fee) / 2))} para cada vencedor)` : ' para o vencedor'}.
                {' '}A mudança vale para partidas novas; partidas em espera ou em jogo mantêm a entrada e a taxa de quando foram abertas.
              </p>
              <div className="flex gap-2 sm:col-span-2">
                <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setF(null)}>Cancelar</button>
                <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} onClick={save} disabled={!f.name.trim()} data-testid="ct-save">Salvar mesa</button>
              </div>
            </div>
          )}

          {GAMES.map(([game, name]) => {
            const ts = list.filter((t) => t.game === game);
            const paid = ts.filter((t) => t.wallet === 'purchased');
            const paidOn = paid.some((t) => t.active);
            return (
              <div key={game} className="rounded-xl p-4" style={panel} data-testid={`ct-group-${game}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="font-bold">{name}</h3>
                  {owner && paid.length > 0 && (
                    <button className="px-3 rounded-lg text-sm font-semibold" style={{ ...btn(paidOn ? 'danger' : 'primary'), minHeight: 44 }} onClick={() => toggleGame(game, 'purchased', !paidOn)} data-testid={`ct-toggle-${game}`}>
                      {paidOn ? 'Pausar fichas compradas' : 'Ativar fichas compradas'}</button>
                  )}
                </div>
                <div className="space-y-2">
                  {ts.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.04)' }} data-testid={`ct-row-${t.id}`}>
                      <div className="min-w-0">
                        <b>{t.name}</b> <span style={{ color: t.active ? '#5fd08a' : '#e6b84a' }}>· {t.active ? 'ativa' : 'pausada'}</span>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{WALLET[t.wallet]} · entrada {num(t.entry)} · taxa {t.feePct}% ({num(t.fee)}) · prêmio {num(t.prize)} · {t.settled} encerrada(s), {t.cancelled} cancelada(s)</div>
                      </div>
                      <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} data-testid={`ct-edit-${t.id}`}
                        onClick={() => setF({ id: t.id, game: t.game, wallet: t.wallet, name: t.name, entry: t.entry, feePct: t.feePct, active: t.active, sort: t.sort })}>Editar</button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {(tables.data?.live || []).length > 0 && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Agora: {tables.data.live.map((m) => `${GAME_PT[m.game]} ${M_STATUS[m.status]} (${m.players.length})`).join(' · ')}</p>
          )}
        </div>
      </SectionState>

      {owner && (
        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold mb-3">Partidas, entradas, devoluções e prêmios</h3>
          <div className="flex flex-wrap gap-2 mb-3">
            <select className="rounded-lg px-3 py-2 text-sm" style={input} aria-label="Modalidade" value={filter.game} onChange={(e) => setFilter({ ...filter, game: e.target.value })}>
              <option value="">Todas as modalidades</option>{GAMES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
            <select className="rounded-lg px-3 py-2 text-sm" style={input} aria-label="Carteira" value={filter.wallet} onChange={(e) => setFilter({ ...filter, wallet: e.target.value })}>
              <option value="">Todas as carteiras</option>{Object.entries(WALLET).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
            <select className="rounded-lg px-3 py-2 text-sm" style={input} aria-label="Situação" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
              <option value="">Todas as situações</option>{Object.entries(M_STATUS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
          </div>
          <SectionState sec={matches}>
            {(matches.data?.totals || []).length > 0 && (
              <div className="overflow-x-auto mb-3">
                <table className="w-full text-xs" data-testid="cm-totals">
                  <thead><tr style={{ color: 'var(--text-muted)' }}><th className="text-left py-1">Últimos 30 dias</th><th className="text-right">Entradas</th><th className="text-right">Cobrado</th><th className="text-right">Devolvido</th><th className="text-right">Prêmios</th><th className="text-right">Taxa</th></tr></thead>
                  <tbody>{matches.data.totals.map((r) => (
                    <tr key={`${r.game}|${r.wallet}`}><td className="py-1">{r.gameName} · {WALLET[r.wallet]}</td><td className="text-right">{num(r.entries)}</td><td className="text-right">{num(r.entered)}</td><td className="text-right">{num(r.refunded)}</td><td className="text-right">{num(r.prizes)}</td><td className="text-right">{num(r.fee)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <div className="space-y-2" data-testid="cm-list">
              {(matches.data?.matches || []).length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma partida com esse filtro.</p>}
              {(matches.data?.matches || []).map((m) => (
                <details key={m.id} className="rounded-lg px-3 py-2 text-sm" style={{ background: 'rgba(255,255,255,0.04)' }}>
                  <summary style={{ minHeight: 44, cursor: 'pointer' }}>
                    <b>{m.gameName}</b> · {m.tableName} · {M_STATUS[m.status]}{m.cancelReason ? ` (${CANCEL[m.cancelReason] || m.cancelReason})` : ''} · {fmtDate(m.createdAt)}
                    {m.fee ? ` · taxa ${num(m.fee)}${m.feeStatus === 'recorded' && m.wallet === 'purchased' ? ' (aguardando livro-razão)' : ''}` : ''}
                  </summary>
                  <ul className="mt-2 space-y-1 text-xs">
                    {m.entries.map((e) => (
                      <li key={e.userId}>{e.name} · lugar {e.seat + 1} · entrada {num(e.amount)} · {E_STATUS[e.status] || e.status}{e.prize ? ` · prêmio ${num(e.prize)}` : ''}{e.attempt > 1 ? ` · ${e.attempt}ª entrada` : ''}</li>
                    ))}
                  </ul>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Partida {m.id} · {WALLET[m.wallet]} · entrada {num(m.entry)} · taxa {m.feePct}%</p>
                </details>
              ))}
            </div>
          </SectionState>
        </div>
      )}
    </div>
  );
}
