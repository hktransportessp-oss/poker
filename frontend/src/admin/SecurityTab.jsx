import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Segurança: alertas (várias contas, passagem de fichas, ritmo de robô, dinheiro), conferência e jogo responsável. */
const KIND_PT = { chip_dumping: 'Passagem de fichas', big_folds: 'Desistências suspeitas', bot_timing: 'Ritmo de robô', shared_device: 'Mesmo aparelho',
  seat_conflict: 'Mesma origem na mesa', pep_declared: 'PEP declarado', ledger_mismatch: 'Fechamento não bate', pool_mismatch: 'Conta da mesa', ops_stuck: 'Operações paradas',
  ops_rejected: 'Operações recusadas', ledger_down: 'Livro-razão fora do ar', payout_failed: 'Pix de saque falhou', payout_stuck: 'Pix de saque parado' };
export function SecurityTab({ run }) {
  const [status, setStatus] = useState('open');
  const sec = useSection('security-alerts', (r) => r, 20000, true, { status });
  const [profile, setProfile] = useState(null);
  const [check, setCheck] = useState(null);
  const d = sec.data;
  const review = (id, st) => run(async () => { await api('security-review', { id, status: st }); sec.reload(); }, st === 'dismissed' ? 'Alerta arquivado.' : 'Marcado como revisto.');
  const block = (u) => window.confirm(`Bloquear ${u.username}? A conta é desconectada agora e não entra mais até ser desbloqueada.`) && run(async () => { await api('block', { userId: u.id }); sec.reload(); }, `${u.username} bloqueado.`);
  const openProfile = (u) => run(async () => { const r = await api('security-user', { userId: u.id }); setProfile({ ...r, id: u.id }); });
  const runCheck = () => run(async () => { const r = await api('security-check'); setCheck(r.report); sec.reload(); });
  const report = check || d?.lastCheck;
  const SEV = { critical: ['Crítico', '#ff8a8a'], warning: ['Atenção', '#e6b84a'] };
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-4">
          <div className="rounded-xl p-4" style={panel}>
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
              <h3 className="font-bold text-sm" style={{ color: 'var(--accent)' }}>Conferência do dinheiro</h3>
              <button className="px-3 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={runCheck} data-testid="security-check">Conferir agora</button>
            </div>
            {!report ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Ainda não rodou. Roda sozinha a cada 15 minutos.</p> : (
              <ul className="text-sm space-y-1" data-testid="security-check-list">
                {report.checks.map((c) => <li key={c.name}><b style={{ color: c.ok ? '#5fd08a' : '#ff8a8a' }}>{c.ok ? '✓' : '✗'}</b> {c.name}{c.detail ? <span style={{ color: 'var(--text-muted)' }}> · {c.detail}</span> : null}</li>)}
                <li className="text-xs" style={{ color: 'var(--text-muted)' }}>Última conferência: {fmtDate(report.at)}</li>
              </ul>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Alertas:</span>
            {[['open', `Abertos (${d.open})`], ['reviewed', 'Revistos'], ['dismissed', 'Arquivados'], ['all', 'Todos']].map(([k, l]) => (
              <button key={k} className="px-3 rounded-lg text-sm" style={{ ...btn(status === k ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setStatus(k)}>{l}</button>
            ))}
          </div>
          {d.alerts.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="security-empty">Nenhum alerta aqui.</p>}
          {d.alerts.map((a) => (
            <div key={a.id} className="rounded-xl p-4" style={panel} data-testid="security-alert">
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="text-xs font-semibold" style={{ color: (SEV[a.severity] || SEV.warning)[1] }}>{(SEV[a.severity] || SEV.warning)[0]} · {KIND_PT[a.kind] || a.kind}</span>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(a.createdAt)}</span>
              </div>
              <p className="text-sm mb-2">{a.title}</p>
              {a.users.length > 0 && (
                <div className="flex gap-2 flex-wrap mb-2">
                  {a.users.map((u) => (
                    <span key={u.id} className="inline-flex gap-1">
                      <button className="px-3 rounded-lg text-xs" style={{ ...btn('ghost'), minHeight: 36 }} onClick={() => openProfile(u)}>Ver {u.username}</button>
                      <button className="px-3 rounded-lg text-xs" style={{ ...btn('danger'), minHeight: 36 }} onClick={() => block(u)}>Bloquear</button>
                    </span>
                  ))}
                </div>
              )}
              {a.status === 'open' ? (
                <div className="flex gap-2">
                  <button className="px-3 rounded-lg text-xs" style={{ ...btn('primary'), minHeight: 36 }} onClick={() => review(a.id, 'reviewed')}>Revisto</button>
                  <button className="px-3 rounded-lg text-xs" style={{ ...btn('ghost'), minHeight: 36 }} onClick={() => review(a.id, 'dismissed')}>Arquivar</button>
                </div>
              ) : <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.status === 'reviewed' ? 'Revisto' : 'Arquivado'} por {a.reviewedBy} em {fmtDate(a.reviewedAt)}</p>}
            </div>
          ))}
          {profile && (
            <div className="rounded-xl p-4" style={panel} data-testid="security-profile">
              <div className="flex justify-between items-center mb-2"><h3 className="font-bold text-sm" style={{ color: 'var(--accent)' }}>{profile.profile.username}</h3>
                <button className="px-3 rounded-lg text-xs" style={{ ...btn('ghost'), minHeight: 36 }} onClick={() => setProfile(null)}>Fechar</button></div>
              <ul className="text-sm space-y-1">
                <li>Mesas pagas: {num(profile.profile.flow?.hands)} mãos · perdeu {num(profile.profile.flow?.lost)} · ganhou {num(profile.profile.flow?.won)} · desistências com metade da pilha: {num(profile.profile.flow?.big_folds)}</li>
                {profile.profile.timing && <li>Tempo de decisão: média {(profile.profile.timing.meanMs / 1000).toFixed(1)} s em {num(profile.profile.timing.n)} jogadas · {Math.round(profile.profile.timing.fastShare * 100)}% rápidas demais</li>}
                <li>Perdeu mais para: {profile.profile.topLossesTo.map((x) => `${x.username} (${num(x.chips)})`).join(', ') || '—'}</li>
                <li>Ganhou mais de: {profile.profile.topWinsFrom.map((x) => `${x.username} (${num(x.chips)})`).join(', ') || '—'}</li>
                <li>Aparelho usado também por: {profile.profile.sharedDevice.map((x) => x.username).join(', ') || 'ninguém'}</li>
                <li>Jogo responsável: {profile.rg.block ? `${profile.rg.block.kind === 'exclusion' ? 'autoexcluído' : 'em pausa'} ${profile.rg.block.until ? `até ${fmtDate(profile.rg.block.until)}` : 'para sempre'}` : 'sem pausa'}</li>
              </ul>
              <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Últimos acessos (IP · aparelho):</p>
              <ul className="text-xs space-y-0.5">{profile.profile.seen.map((x, i) => <li key={i}>{x.ip || '—'} · {x.deviceId || '—'} · {fmtDate(x.lastAt)} ({x.hits}×)</li>)}</ul>
              <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Para ver as cartas das mãos, abra a aba Mãos e busque por {profile.profile.username}.</p>
            </div>
          )}
          <div className="rounded-xl p-4" style={panel}>
            <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Pausas e autoexclusões ativas</h3>
            {d.rgBlocks.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Ninguém em pausa.</p> : (
              <ul className="text-sm space-y-1">{d.rgBlocks.map((b) => <li key={`${b.userId}${b.since}`}>{b.username} · {b.kind === 'exclusion' ? 'autoexclusão' : 'pausa'} {b.until ? `até ${fmtDate(b.until)}` : 'para sempre'} (pedida em {fmtDate(b.since)})</li>)}</ul>
            )}
            <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Só o próprio jogador pede pausa ou autoexclusão, e ela não pode ser encurtada pelo painel.</p>
          </div>
        </div>
      )}
    </SectionState>
  );
}
