import { BRAND_NAME } from './brand.js';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE } from './constants.js';
import { SuitSpade, IconLogout } from './components/icons.jsx';
import { LedgerList } from './components/LedgerModal.jsx';

const ERRORS = {
  forbidden: 'Sem permissão de administrador.',
  user_not_found: 'Jogador não encontrado.',
  not_pending: 'Este cadastro já foi tratado.',
  no_identity_data: 'Esta conta não tem dados para conferir.',
  nothing_to_verify: 'Não há nada a conferir nesta conta.',
  cannot_block_admin: 'O administrador não pode ser bloqueado.',
  invalid_amount: 'Valor inválido.',
  insufficient_funds: 'O jogador não tem fichas suficientes para essa retirada.',
  password_required: 'Mesa privada precisa de senha.',
  invalid_start: 'Escolha um horário de início no futuro (a partir de 1 minuto, até 60 dias).',
  tournament_started: 'O torneio já abriu a mesa e não pode mais ser editado. Cancele e crie outro.',
  tournament_closed: 'Este torneio já terminou ou foi cancelado.',
  invalid_name: 'O nome da sala deve ter de 2 a 30 caracteres.',
  name_taken: 'Já existe uma sala com esse nome.',
  invalid_name: 'Informe um nome de 2 a 30 caracteres.',
  room_has_tables: 'Feche as mesas desta sala antes de apagá-la.',
  not_found: 'Sala não encontrada.',
  too_many_requests: 'Muitas ações seguidas. Aguarde um instante.',
  bots_need_heads_up_cash: 'Bots só podem ser permitidos em mesa livre (cash) de 2 lugares.',
  purchased_wallet_off: 'A carteira de fichas compradas está desligada no servidor (PURCHASED_WALLET).',
  purchased_needs_cash: 'Fichas compradas só valem em mesa livre (cash), nunca em torneio.',
  purchased_no_bots: 'Mesa de fichas compradas nunca tem adversário automático.',
  invalid_value: 'Valor inválido.',
  invalid_notice: 'Escreva o aviso antes de publicar.',
  notice_too_long: 'O aviso pode ter até 280 caracteres.',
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

const VERIF = {
  legacy: ['Conta antiga', 'var(--text-muted)'],
  declared: ['Idade declarada', '#8fb4e8'],
  pending: ['Verificação pendente', '#e6b84a'],
  verified: ['Dados cadastrais conferidos', '#5fd08a'],
  divergent: ['Dados divergentes', '#e07a7a'],
};
function VerifBadge({ verification }) {
  const [label, color] = VERIF[verification] || VERIF.legacy;
  return <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{ color, border: `1px solid ${color}` }} data-testid="verif-badge">{label}</span>;
}
// Nome e CPF mascarado (o servidor nunca envia o CPF completo nem o nascimento).
function IdentityLine({ u, run }) {
  const canRetry = ['pending', 'divergent'].includes(u.verification) && u.identity;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
      <VerifBadge verification={u.verification} />
      {u.identity?.fullName && <span>{u.identity.fullName}{u.identity.cpfMasked ? ` · CPF ${u.identity.cpfMasked}` : ''}</span>}
      {canRetry && <button className="px-2 py-1 rounded-lg" style={btn('ghost')} onClick={() => run(() => api('verify', { userId: u.id }), 'Consulta refeita.')}>Conferir novamente</button>}
    </div>
  );
}

function Badge({ status }) {
  const [label, color] = STATUS[status] || [status, 'var(--text-muted)'];
  return <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{ color, border: `1px solid ${color}` }}>{label}</span>;
}

const HINTS = {
  pending: 'Como aprovar um cadastro: abra a pessoa, marque as salas em que ela pode jogar e toque em Aprovar. Sem sala marcada ela entra, mas não vê mesas.',
  players: 'Aqui você bloqueia ou libera jogadores, muda as salas deles e ajusta fichas. Todo ajuste fica registrado em Movimentações.',
  rooms: 'Como liberar uma sala: crie a sala, toque em Jogadores e escolha quem pode entrar. Só quem está liberado enxerga as mesas dela.',
  official: 'Como criar uma mesa oficial: escolha a sala, o tipo (mesa livre ou torneio), as fichas e os blinds, e salve. A mesa fica sempre aberta e volta sozinha se o servidor reiniciar.',
  tournaments: 'Como agendar um torneio: escolha a sala, o horário, o mínimo e o máximo de inscritos, as fichas iniciais e o blind inicial. Os jogadores se inscrevem na aba Torneios do lobby; a mesa abre 15 minutos antes e o torneio só começa se o mínimo sentar.',
  hands: 'Consulta de mãos jogadas: digite o ID (aparece no histórico da mesa como #123) ou busque por nome de jogador ou de mesa. Mostra as cartas reais, só para o administrador.',
  settings: 'Regras gerais do clube. Toda alteração fica registrada com quem fez e quando.',
  ledger: 'Histórico de todas as movimentações de fichas de todos os jogadores. Não pode ser editado.',
};

/** Carrega uma seção por conta própria: erro e "carregando" isolados, sem requisições sobrepostas, pausa com a aba oculta. */
function useSection(path, pick, intervalMs = 10000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const inflight = useRef(false);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const r = await api(path);
      if (alive.current) { setData(pick(r)); setError(null); }
    } catch (e) { if (alive.current) setError(e.message); }
    finally { inflight.current = false; if (alive.current) setLoading(false); }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    reload();
    const t = setInterval(() => { if (!document.hidden) reload(); }, intervalMs);
    return () => { alive.current = false; clearInterval(t); };
  }, [reload, intervalMs]);
  return { data, error, loading, reload };
}

function SectionState({ sec, children }) {
  if (sec.loading && sec.data == null) return <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
  if (sec.error && sec.data == null) {
    return (
      <div role="alert" className="rounded-xl p-4" style={{ border: '1px solid #7a2f2f', background: 'rgba(0,0,0,0.25)', color: '#ff8a8a' }}>
        <p className="text-sm mb-3">{sec.error}</p>
        <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} onClick={sec.reload}>Tentar de novo</button>
      </div>
    );
  }
  return (
    <>
      {sec.error && <p role="alert" className="mb-3 text-xs" style={{ color: '#e6b84a' }}>Não foi possível atualizar agora ({sec.error}). Mostrando os últimos dados.</p>}
      {children}
    </>
  );
}


const fmtTime = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });

/** Estado dos bots de uma mesa oficial, em palavras simples. */
function botLine(t) {
  if (!t.allowBots) return t.botSeated ? { text: 'Bots: não permitidos · o bot sai ao fim da mão', tone: '#e6b84a' } : { text: 'Bots: não permitidos', tone: 'var(--text-muted)' };
  if (!t.open) return { text: 'Bots: permitidos · mesa fechada', tone: 'var(--text-muted)' };
  if (!t.botsEligible) return { text: 'Bots: permitidos · valem depois de reiniciar a mesa', tone: '#e6b84a' };
  return t.botSeated ? { text: 'Bots: permitidos · 1 sentado', tone: '#5fd08a' } : { text: 'Bots: permitidos · nenhum sentado', tone: '#8fb4e8' };
}

function SummaryBar({ sec }) {
  const s = sec.data;
  const tiles = [
    ['Humanos conectados', s?.humansConnected, s ? `${s.humansAtTables} em mesas` : ''],
    ['Mesas ativas', s?.tablesActive, s ? `de ${s.tablesOpen} abertas` : ''],
    ['Mãos em andamento', s?.handsInProgress, ''],
    ['Bots em jogo', s?.botsSeated, s ? `${s.botsInHand} em mão · ${s.botTablesAuthorized} mesa(s) autorizada(s)` : ''],
    ['Na fila de espera', s?.queued, ''],
  ];
  return (
    <section aria-label="Resumo da operação" data-testid="admin-summary" className="mb-5">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {tiles.map(([label, value, hint]) => (
          <div key={label} className="rounded-xl px-3 py-2" style={panel}>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{label}</div>
            <div className="text-2xl font-bold leading-tight" style={{ color: 'var(--accent)' }} data-testid={`sum-${label}`}>{value ?? '–'}</div>
            <div className="text-[11px] min-h-[14px]" style={{ color: 'var(--text-muted)' }}>{hint}</div>
          </div>
        ))}
      </div>
      {sec.error && <p role="alert" className="mt-2 text-xs" style={{ color: '#e6b84a' }}>Resumo desatualizado: {sec.error}</p>}
    </section>
  );
}

const ACTION_LABEL = {
  bots_enabled: 'Permitiu bots', bots_disabled: 'Desativou bots', manual_approval: 'Aprovação manual de cadastros',
  notice_published: 'Publicou aviso do lobby', notice_cleared: 'Retirou aviso do lobby',
};
function auditText(e) {
  const base = ACTION_LABEL[e.action] || e.action;
  if (e.action === 'manual_approval') return `${base}: ${e.detail?.to ? 'ligada' : 'desligada'}`;
  if (e.targetName && e.targetType === 'official_table') return `${base} na mesa "${e.targetName}"`;
  return base;
}

function SettingsTab({ run }) {
  const cfg = useSection('settings', (r) => r, 15000);
  const audit = useSection('audit', (r) => r.entries, 15000);
  const [text, setText] = useState('');
  const c = cfg.data;
  const refresh = () => { cfg.reload(); audit.reload(); };
  return (
    <SectionState sec={cfg}>
      <div className="space-y-4">
        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Cadastros novos</h3>
          <label className="flex items-start gap-3 cursor-pointer" style={{ minHeight: 44 }}>
            <input type="checkbox" className="mt-1" data-testid="manual-approval" checked={!!c?.manualApproval}
              onChange={(e) => run(async () => { await api('settings-set', { manualApproval: e.target.checked }); refresh(); }, e.target.checked ? 'Aprovação manual ligada.' : 'Aprovação manual desligada.')} />
            <span className="text-sm">
              <strong>Exigir aprovação manual de novos cadastros</strong>
              <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                Desligada (padrão): a conta é liberada assim que cumpre as verificações do cadastro (idade e, se configurado, conferência cadastral). Ligada: todo cadastro novo espera na aba Pendentes. Contas atuais e pendências que já existem não mudam.
              </span>
            </span>
          </label>
          <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
            Verificação de maioridade em uso: <strong>{{ off: 'sem pergunta de idade', declared: 'data de nascimento (18+)', required: 'dados cadastrais completos' }[c?.registrationMode] || '—'}</strong>. Esta opção é definida no servidor e não muda ao alternar a aprovação manual.
          </p>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Sala pública</h3>
          <select className="w-full rounded-lg px-3 text-sm" style={{ ...input, minHeight: 44 }} data-testid="public-room" aria-label="Sala pública"
            value={c?.publicRoomId || ''}
            onChange={(e) => run(async () => { await api('settings-set', { publicRoomId: e.target.value || null }); refresh(); }, e.target.value ? 'Sala pública definida.' : 'Sala pública removida.')}>
            <option value="">Nenhuma (a home não mostra mesas)</option>
            {(c?.rooms || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
            Todo jogador aprovado entra nesta sala ao fazer login, e as mesas livres dela aparecem na página inicial (só fichas, vagas e botão Participar, sem nomes). Ao escolher, os jogadores aprovados de hoje também são liberados nela.
          </p>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Aviso geral do lobby</h3>
          {c?.notice
            ? <p className="text-sm mb-3 px-3 py-2 rounded-lg" data-testid="notice-current" style={{ border: '1px solid var(--panel-border)' }}>No ar desde {fmtTime(c.notice.publishedAt)}: “{c.notice.text}”</p>
            : <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Nenhum aviso no ar.</p>}
          <textarea className="w-full rounded-lg px-3 py-2 text-sm" style={input} rows={2} maxLength={280} placeholder="Ex.: Manutenção hoje às 23h. As mesas fecham ao fim da mão."
            value={text} onChange={(e) => setText(e.target.value)} data-testid="notice-text" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={!text.trim()} data-testid="notice-publish"
              onClick={() => run(async () => { await api('notice-publish', { text }); setText(''); refresh(); }, 'Aviso publicado no lobby.')}>Publicar aviso</button>
            <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} disabled={!c?.notice} data-testid="notice-clear"
              onClick={() => run(async () => { await api('notice-clear'); refresh(); }, 'Aviso retirado.')}>Retirar aviso</button>
            <span className="text-xs ml-auto" style={{ color: 'var(--text-muted)' }}>{text.length}/280</span>
          </div>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Alterações recentes</h3>
          {audit.data && audit.data.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhuma alteração registrada ainda.</p>}
          <ul className="space-y-1.5" data-testid="audit-list">
            {(audit.data || []).slice(0, 15).map((e) => (
              <li key={e.id} className="text-xs flex flex-wrap gap-x-2" style={{ color: 'var(--text-muted)' }}>
                <span>{fmtTime(e.at)}</span><strong style={{ color: 'var(--text-primary)' }}>{e.adminName}</strong><span>{auditText(e)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </SectionState>
  );
}

export default function AdminPanel({ onLogout }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('pending');
  const [msg, setMsg] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  const usersSec = useSection('users', (r) => r.users);
  const roomsSec = useSection('rooms', (r) => r.rooms);
  const officialSec = useSection('official-list', (r) => r.tables);
  const tournamentsSec = useSection('tournament-list', (r) => r.tournaments);
  const summarySec = useSection('summary', (r) => r.summary, 5000);
  const users = usersSec.data || [];
  const rooms = roomsSec.data || [];
  const officialTables = officialSec.data || [];

  const flashTimer = useRef(null);
  const flash = useCallback((text, ok = true, sticky = false) => {
    clearTimeout(flashTimer.current);
    setMsg({ ok, text });
    if (!sticky) flashTimer.current = setTimeout(() => setMsg(null), 5000);
  }, []);

  const reloadAll = () => { usersSec.reload(); roomsSec.reload(); officialSec.reload(); summarySec.reload(); };

  /** Executa uma ação: mostra "Processando…", trava os botões (sem duplo envio) e informa sucesso ou o motivo da falha. */
  const run = async (fn, okText) => {
    if (busy) return;
    setBusy(true);
    flash('Processando…', true, true);
    try { await fn(); flash(okText || 'Pronto.'); }
    catch (e) { flash(e.message, false); }
    finally { setBusy(false); reloadAll(); }
  };

  const downloadBackup = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/backup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken') }) });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `submundo-poker-backup-${new Date().toISOString().slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(a.href);
      flash('Backup baixado. Guarde o arquivo em local seguro.');
    } catch { flash('Não foi possível gerar o backup.', false); }
  };

  const pending = users.filter((u) => u.status === 'pending');
  const players = users.filter((u) => u.status !== 'pending');

  return (
    <div className="min-h-screen p-4 md:p-8 admin-root" style={{ background: 'var(--bg-gradient)', color: 'var(--text-primary)' }}>
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-soft)', color: 'var(--accent)' }}><SuitSpade size={24} /></div>
            <div>
              <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>Painel do administrador</h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{BRAND_NAME}</p>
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

        <SummaryBar sec={summarySec} />

        <div className="flex gap-1 mb-3 border-b overflow-x-auto whitespace-nowrap" role="tablist" style={{ borderColor: 'var(--panel-border)' }}>
          {[['pending', `Pendentes (${pending.length})`], ['players', `Jogadores (${players.length})`], ['rooms', `Salas (${rooms.length})`], ['official', `Mesas oficiais (${officialTables.length})`], ['tournaments', `Torneios (${tournamentsSec.data ? tournamentsSec.data.filter((t) => ['scheduled', 'open', 'running'].includes(t.status)).length : 0})`], ['hands', 'Mãos'], ['ledger', 'Movimentações'], ['settings', 'Configurações']].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="px-4 text-sm font-semibold shrink-0" data-testid={`tab-${id}`}
              style={{ minHeight: 44, color: tab === id ? 'var(--accent)' : 'var(--text-muted)', borderBottom: `2px solid ${tab === id ? 'var(--accent)' : 'transparent'}` }}>{label}</button>
          ))}
        </div>

        <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>{HINTS[tab]}</p>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {tab === 'pending' && <SectionState sec={usersSec}><PendingTab pending={pending} rooms={rooms} run={run} /></SectionState>}
          {tab === 'players' && <SectionState sec={usersSec}><PlayersTab players={players} rooms={rooms} run={run} /></SectionState>}
          {tab === 'rooms' && <SectionState sec={roomsSec}><RoomsTab rooms={rooms} users={users} tables={officialTables} run={run} flash={flash} /></SectionState>}
          {tab === 'official' && <SectionState sec={officialSec}><OfficialTab tables={officialTables} rooms={rooms} run={run} /></SectionState>}
          {tab === 'tournaments' && <SectionState sec={tournamentsSec}><TournamentsTab list={tournamentsSec.data || []} rooms={rooms} run={run} /></SectionState>}
          {tab === 'hands' && <HandsTab />}
          {tab === 'ledger' && <LedgerList endpoint="admin/ledger" showUser />}
          {tab === 'settings' && <SettingsTab run={run} />}
        </fieldset>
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
          <IdentityLine u={u} run={run} />
          {['pending', 'divergent'].includes(u.verification) && (
            <p className="mt-1 text-xs" style={{ color: '#e6b84a' }}>A aprovação é separada da conferência: mesmo aprovado(a), este jogador só entra quando os dados cadastrais forem conferidos.</p>
          )}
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
          <IdentityLine u={u} run={run} />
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

/** Liga/desliga "Permitir bots" de uma mesa oficial (vale na hora; o bot só entra e sai entre mãos). */
function BotToggle({ t, run }) {
  const can = t.mode === 'cash' && t.capacity === 2;
  return (
    <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ minHeight: 44, opacity: can ? 1 : 0.55 }} title={can ? '' : 'Bots só em mesa livre (cash) de 2 lugares'}>
      <input type="checkbox" data-testid={`bots-toggle-${t.name}`} checked={!!t.allowBots} disabled={!can && !t.allowBots}
        onChange={(e) => run(() => api('table-bots', { id: t.id, allow: e.target.checked }), e.target.checked ? `Bots permitidos em "${t.name}".` : `Bots desativados em "${t.name}": o bot sai ao fim da mão.`)} />
      Permitir bots
    </label>
  );
}

function RoomsTab({ rooms, users, tables = [], run, flash }) {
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
          {(() => {
            const mine = tables.filter((t) => t.roomId === r.id);
            if (!mine.length) return null;
            const authorized = mine.filter((t) => t.allowBots).length;
            const seated = mine.filter((t) => t.botSeated).length;
            return (
              <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--panel-border)' }} data-testid={`room-tables-${r.name}`}>
                <p className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>Mesas da sala: {mine.length} · autorizadas a ter bots: {authorized} · bots sentados: {seated}</p>
                {mine.map((t) => (
                  <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>{t.name} <span className="text-xs" style={{ color: botLine(t).tone }}>{botLine(t).text}</span></span>
                    <BotToggle t={t} run={run} />
                  </div>
                ))}
              </div>
            );
          })()}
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


const toLocalInput = (t) => {
  if (!t) return '';
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
const EMPTY = { id: null, roomId: '', name: '', description: '', allowBots: false, mode: 'cash', startingChips: 1000, smallBlind: 10, bigBlind: 20, password: '', startAt: '', levelMinutes: 5, capacity: 6, minBuy: 500, maxBuy: 2000, isPrivate: false, wallet: 'training' };

function OfficialTab({ tables, rooms, run }) {
  const [f, setF] = useState(null);
  const [onlyBots, setOnlyBots] = useState(false);
  const shown = onlyBots ? tables.filter((t) => t.allowBots) : tables;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const edit = (t) => setF({ ...EMPTY, ...t, password: '', startAt: toLocalInput(t.startAt) });
  const save = () => run(async () => {
    const r = await api('official-save', {
      ...f, allowBots: !!f.allowBots && f.mode === 'cash' && Number(f.capacity) === 2 && f.wallet !== 'purchased', wallet: f.mode === 'cash' && f.wallet === 'purchased' ? 'purchased' : 'training', startingChips: Number(f.startingChips), smallBlind: Number(f.smallBlind), bigBlind: Number(f.bigBlind),
      levelMinutes: Number(f.levelMinutes), capacity: Number(f.capacity), minBuy: Number(f.minBuy), maxBuy: Number(f.maxBuy), startAt: f.mode === 'tournament' && f.startAt ? new Date(f.startAt).getTime() : null,
      password: f.password === '' && f.id ? undefined : f.password,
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
              {rooms.find((r) => r.id === t.roomId)?.name || '—'} · {t.mode === 'tournament' ? 'Torneio' : 'Mesa livre'} · {t.capacity} lugares · blinds {t.smallBlind}/{t.bigBlind} · {t.mode === 'cash' ? `entrada ${t.minBuy}–${t.maxBuy}` : `${t.startingChips} fichas`} · {t.isPrivate ? 'privada' : 'pública'}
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


function TournamentsTab({ list, rooms, run }) {
  const blank = { id: null, roomId: rooms[0]?.id || '', name: '', startAt: '', minPlayers: 2, maxPlayers: 6, startingChips: 1500, smallBlind: 10, levelMinutes: 5 };
  const [f, setF] = useState(null);
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ST = { scheduled: 'Agendado', open: 'Mesa aberta', running: 'Em andamento', finished: 'Encerrado', cancelled: 'Cancelado' };
  const save = () => run(async () => {
    await api('tournament-save', { ...f, startAt: new Date(f.startAt).getTime(), minPlayers: Number(f.minPlayers), maxPlayers: Number(f.maxPlayers), startingChips: Number(f.startingChips), smallBlind: Number(f.smallBlind), levelMinutes: Number(f.levelMinutes) });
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
          <label className="text-xs">Fichas iniciais
            <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.startingChips} onChange={set('startingChips')} /></label>
          <label className="text-xs">Mínimo de inscritos (2 a 10)
            <input type="number" min="2" max="10" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.minPlayers} onChange={set('minPlayers')} /></label>
          <label className="text-xs">Máximo de inscritos (até 10)
            <input type="number" min="2" max="10" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.maxPlayers} onChange={set('maxPlayers')} /></label>
          <label className="text-xs">Small blind inicial
            <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.smallBlind} onChange={set('smallBlind')} /></label>
          <label className="text-xs">Minutos por nível de blinds
            <input type="number" min="1" max="60" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} value={f.levelMinutes} onChange={set('levelMinutes')} /></label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={f.name.trim().length < 2 || !f.startAt} onClick={save}>Agendar</button>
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
              <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{ST[t.status] || t.status} · {fmtDate(t.startAt)} · {t.registered}/{t.maxPlayers} inscritos (mín. {t.minPlayers}) · {t.startingChips} fichas · blinds {t.smallBlind}/{t.bigBlind}{t.cancelReason ? ` · ${t.cancelReason}` : ''}</span>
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
              {t.entries.map((e) => <li key={e.userId}>{e.place ? `${e.place}º · ` : ''}{e.username}</li>)}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}

function HandsTab() {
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
