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
  invalid_chips: 'Informe a quantidade de fichas (número inteiro, de 1 até 1.000.000.000).',
  invalid_price: 'Informe o preço em reais (por exemplo 10,00), de R$ 0,01 até R$ 100.000,00.',
  invalid_order: 'A ordem de exibição deve ser um número inteiro.',
  invalid_entry_fee: 'Informe o valor da inscrição em fichas (número inteiro maior que zero).',
  entries_exist: 'Já há inscritos: a carteira e o valor da inscrição não podem mais mudar. Cancele o torneio e crie outro.',
  invalid_permission: 'Permissão desconhecida.',
  user_not_found: 'Jogador não encontrado.',
  user_not_active: 'Só jogadores ativos podem receber permissões.',
  owner_has_all: 'O proprietário já tem todas as permissões.',
  tournament_not_finished: 'O prêmio só pode ser registrado depois que o torneio terminar.',
  not_the_winner: 'Esse jogador não terminou nessa colocação.',
  prize_exists: 'Já existe um prêmio registrado para essa colocação.',
  prize_not_payable: 'Esse prêmio já foi pago ou cancelado.',
  prize_not_cancellable: 'Só dá para cancelar um prêmio ainda não pago.',
  invalid_prize_amount: 'Informe o valor do prêmio em reais (por exemplo 50,00).',
  invalid_place: 'Colocação inválida.',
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
  official: 'Como criar uma mesa oficial: escolha a sala, o tipo (mesa livre ou torneio), a carteira aceita (treino ou compradas), a entrada mínima e máxima, os lugares e os blinds, e salve. A mesa fica sempre aberta e volta sozinha se o servidor reiniciar.',
  tournaments: 'Como agendar um torneio: escolha a sala, o horário, as vagas, a inscrição (gratuita ou em fichas, com a carteira cobrada e o valor) e a pilha inicial (fichas de torneio, separada da inscrição). Os jogadores se inscrevem na aba Torneios do lobby; a mesa abre 15 minutos antes e o torneio só começa se o mínimo sentar.',
  packages: 'Pacotes de fichas que os jogadores veem em "Comprar fichas". Preço sempre em reais. Mudar um pacote não altera cobranças já feitas. Pacote desativado some da loja, mas continua aqui. Compras reais seguem desligadas: só o modo de teste.',
  finance: 'Prêmios dos torneios e valores cobrados. Nesta etapa os pagamentos em reais são SIMULADOS: marcar como pago não move dinheiro.',
  access: 'Você decide quem pode editar pacotes, configurar entradas das mesas e configurar inscrições dos torneios. Cada permissão é separada e tudo fica registrado.',
  hands: 'Consulta de mãos jogadas: digite o ID (aparece no histórico da mesa como #123) ou busque por nome de jogador ou de mesa. Mostra as cartas reais, só para o administrador.',
  settings: 'Regras gerais do clube. Toda alteração fica registrada com quem fez e quando.',
  ledger: 'Histórico de todas as movimentações de fichas de todos os jogadores. Não pode ser editado.',
};

/** Carrega uma seção por conta própria: erro e "carregando" isolados, sem requisições sobrepostas, pausa com a aba oculta. */
function useSection(path, pick, intervalMs = 10000, enabled = true, body = null) {
  const bodyKey = body ? JSON.stringify(body) : '';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const inflight = useRef(false);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    if (!enabled) { setLoading(false); return; }
    if (inflight.current) return;
    inflight.current = true;
    try {
      const r = await api(path, bodyKey ? JSON.parse(bodyKey) : {});
      if (alive.current) { setData(pick(r)); setError(null); }
    } catch (e) { if (alive.current) setError(e.message); }
    finally { inflight.current = false; if (alive.current) setLoading(false); }
  }, [path, enabled, bodyKey]);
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

/** Reais ↔ centavos sem ponto flutuante: "1.234,50" → 123450. Devolve null se não for um valor válido. */
export function parseReais(text) {
  const t = String(text ?? '').trim().replace(/^R\$\s*/, '').replace(/\.(?=\d{3}(\D|$))/g, '');
  const m = /^(\d{1,7})(?:,(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0') || 0);
  return cents > 0 ? cents : null;
}
const brl = (cents) => `R$ ${Math.floor(Number(cents || 0) / 100).toLocaleString('pt-BR')},${String(Number(cents || 0) % 100).padStart(2, '0')}`;
const centsToInput = (c) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;
const num = (n) => Number(n || 0).toLocaleString('pt-BR');
const WALLET_PT = { training: 'Fichas de treino', purchased: 'Fichas compradas', free: 'Gratuita' };

const FIELD_PT = {
  name: 'Nome', chips: 'Fichas', priceCents: 'Preço', sortOrder: 'Ordem', active: 'Ativo', wallet: 'Carteira', minBuy: 'Entrada mínima', maxBuy: 'Entrada máxima',
  smallBlind: 'Small blind', bigBlind: 'Big blind', capacity: 'Lugares', mode: 'Tipo', entryWallet: 'Inscrição', entryFee: 'Valor da inscrição',
  startingChips: 'Pilha inicial', maxPlayers: 'Vagas', minPlayers: 'Mínimo de inscritos', startAt: 'Início', levelMinutes: 'Minutos por nível', status: 'Situação',
  packages_edit: 'Editar pacotes', tables_config: 'Configurar mesas', tournaments_config: 'Configurar torneios',
};
function fmtChange(field, v) {
  if (v === null || v === undefined) return '—';
  if (field === 'priceCents') return brl(v);
  if (field === 'wallet' || field === 'entryWallet') return WALLET_PT[v] || v;
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (field === 'startAt') return fmtDate(v);
  if (field === 'mode') return v === 'cash' ? 'Mesa livre' : 'Torneio';
  if (field === 'status') return { registered: 'registrado', paid_simulated: 'pago (simulado)', cancelled: 'cancelado' }[v] || v;
  if (typeof v === 'number') return num(v);
  return String(v);
}

const ACTION_LABEL = {
  package_created: 'Criou pacote', package_updated: 'Alterou pacote', package_activated: 'Ativou pacote', package_deactivated: 'Desativou pacote',
  table_created: 'Criou mesa', table_updated: 'Alterou mesa', tournament_created: 'Criou torneio', tournament_updated: 'Alterou torneio', tournament_cancelled: 'Cancelou torneio',
  permission_granted: 'Concedeu permissão a', permission_revoked: 'Retirou permissão de', prize_registered: 'Registrou prêmio', prize_paid_simulated: 'Pagou prêmio (simulado)', prize_cancelled: 'Cancelou prêmio',
  bots_enabled: 'Permitiu bots', bots_disabled: 'Desativou bots', manual_approval: 'Aprovação manual de cadastros',
  notice_published: 'Publicou aviso do lobby', notice_cleared: 'Retirou aviso do lobby',
};
function auditText(e) {
  const base = ACTION_LABEL[e.action] || e.action;
  if (e.detail?.changes && e.targetName) return `${base} "${e.targetName}"`;
  if (e.action === 'prize_registered') return `${base} de ${brl(e.detail?.amountCents)} para ${e.detail?.winner} (${e.detail?.place}º) em "${e.targetName}"`;
  if (e.action === 'tournament_cancelled') return `${base} "${e.targetName}"${e.detail?.refund ? ` · inscrições de ${num(e.detail.refund.fee)} fichas devolvidas` : ''}`;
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
            {(audit.data || []).slice(0, 40).map((e) => (
              <li key={e.id} className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="audit-item">
                <div className="flex flex-wrap gap-x-2"><span>{fmtTime(e.at)}</span><strong style={{ color: 'var(--text-primary)' }}>{e.adminName}</strong><span>{auditText(e)}</span></div>
                {e.detail?.changes && (
                  <ul className="ml-3 mt-0.5">
                    {Object.entries(e.detail.changes).map(([k, c]) => (
                      <li key={k}>{FIELD_PT[k] || k}: <span>{fmtChange(k, c.from)}</span> → <strong style={{ color: 'var(--text-primary)' }}>{fmtChange(k, c.to)}</strong></li>
                    ))}
                  </ul>
                )}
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
  const [tab, setTab] = useState(null);
  const [msg, setMsg] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  // Quem é o proprietário e quem só tem permissões delegadas (pacotes, mesas, torneios): cada um vê só o que pode usar.
  const meSec = useSection('my-permissions', (r) => r, 60000);
  const owner = !!meSec.data?.owner;
  const has = (p) => owner || !!meSec.data?.permissions?.includes(p);
  const ready = meSec.data != null;
  const usersSec = useSection('users', (r) => r.users, 10000, owner);
  const roomsSec = useSection('rooms', (r) => r.rooms, 10000, ready);
  const officialSec = useSection('official-list', (r) => r.tables, 10000, has('tables_config'));
  const tournamentsSec = useSection('tournament-list', (r) => r.tournaments, 10000, has('tournaments_config'));
  const summarySec = useSection('summary', (r) => r.summary, 5000, owner);
  const users = usersSec.data || [];
  const rooms = roomsSec.data || [];
  const officialTables = officialSec.data || [];

  const flashTimer = useRef(null);
  const flash = useCallback((text, ok = true, sticky = false) => {
    clearTimeout(flashTimer.current);
    setMsg({ ok, text });
    if (!sticky) flashTimer.current = setTimeout(() => setMsg(null), 5000);
  }, []);

  const reloadAll = () => { usersSec.reload(); roomsSec.reload(); officialSec.reload(); summarySec.reload(); tournamentsSec.reload(); };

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
            {owner && <button onClick={downloadBackup} className="px-4 py-2 rounded-lg text-sm" style={btn('ghost')} title="Baixa uma cópia de todas as contas e fichas">Baixar backup</button>}
            <button onClick={() => navigate('/lobby')} className="px-4 py-2 rounded-lg text-sm font-semibold" style={btn('primary')}>Ir para o salão</button>
            <button onClick={onLogout} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm" style={btn('danger')}><IconLogout /> Sair</button>
          </div>
        </div>

        {msg && (
          <div role="status" className="mb-4 px-4 py-2 rounded-lg text-sm" style={{ color: msg.ok ? '#5fd08a' : '#ff8a8a', border: `1px solid ${msg.ok ? '#2f7a4d' : '#7a2f2f'}`, background: 'rgba(0,0,0,0.25)' }}>{msg.text}</div>
        )}

        {owner && <SummaryBar sec={summarySec} />}

        {(() => {
          const tabs = [
            owner && ['pending', `Pendentes (${pending.length})`], owner && ['players', `Jogadores (${players.length})`], owner && ['rooms', `Salas (${rooms.length})`],
            has('tables_config') && ['official', `Mesas oficiais (${officialTables.length})`],
            has('tournaments_config') && ['tournaments', `Torneios (${tournamentsSec.data ? tournamentsSec.data.filter((t) => ['scheduled', 'open', 'running'].includes(t.status)).length : 0})`],
            has('packages_edit') && ['packages', 'Pacotes'],
            has('notifications') && ['pwa', 'PWA e notificações'],
            owner && ['kyc', 'Cadastros'], owner && ['support', 'Suporte'], owner && ['withdrawals', 'Saques'], owner && ['security', 'Segurança'], owner && ['house', 'Receita da casa'], owner && ['finance', 'Financeiro'], owner && ['access', 'Acessos'], owner && ['hands', 'Mãos'], owner && ['ledger', 'Movimentações'], owner && ['settings', 'Configurações'],
          ].filter(Boolean);
          if (!ready) return meSec.error ? <SectionState sec={meSec}><span /></SectionState> : <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
          if (tab == null || !tabs.some(([id]) => id === tab)) queueMicrotask(() => setTab(tabs[0]?.[0] || 'none'));
          return (
            <div className="flex gap-1 mb-3 border-b overflow-x-auto whitespace-nowrap" role="tablist" style={{ borderColor: 'var(--panel-border)' }}>
              {tabs.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="px-4 text-sm font-semibold shrink-0" data-testid={`tab-${id}`}
                  style={{ minHeight: 44, color: tab === id ? 'var(--accent)' : 'var(--text-muted)', borderBottom: `2px solid ${tab === id ? 'var(--accent)' : 'transparent'}` }}>{label}</button>
              ))}
            </div>
          );
        })()}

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
          {tab === 'packages' && <PackagesTab run={run} />}
          {tab === 'pwa' && <PwaTab run={run} canSend={has('notifications_send')} />}
          {tab === 'kyc' && <KycTab run={run} />}
          {tab === 'support' && <SupportTab run={run} />}
          {tab === 'withdrawals' && <WithdrawalsTab run={run} />}
          {tab === 'security' && <SecurityTab run={run} />}
          {tab === 'house' && <HouseTab />}
          {tab === 'finance' && <FinanceTab run={run} />}
          {tab === 'access' && <SectionState sec={usersSec}><AccessTab players={players} run={run} /></SectionState>}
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
const EMPTY = { id: null, roomId: '', name: '', description: '', allowBots: false, mode: 'cash', startingChips: 1000, smallBlind: 10, bigBlind: 20, password: '', startAt: '', levelMinutes: 5, capacity: 6, minBuy: 500, maxBuy: 2000, isPrivate: false, wallet: 'training', rakePercent: '', rakeCapBB: '' };

function OfficialTab({ tables, rooms, run }) {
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


function TournamentsTab({ list, rooms, run }) {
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

/** Pacotes de fichas à venda: criar, editar, ativar e desativar. Preço em reais; a cobrança guarda o preço do momento. */
function PackagesTab({ run }) {
  const sec = useSection('package-list', (r) => r.packages, 15000);
  const [f, setF] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const cents = f ? parseReais(f.price) : null;
  const valid = f && f.name.trim().length >= 2 && Number(f.chips) >= 1 && Number.isInteger(Number(f.chips)) && cents != null;
  const save = () => run(async () => {
    await api('package-save', { id: f.id || undefined, name: f.name, chips: Number(f.chips), priceCents: cents, sortOrder: Number(f.sortOrder || 0), active: !!f.active });
    setF(null); sec.reload();
  }, 'Pacote salvo.');
  const toggle = (p) => run(async () => { await api('package-toggle', { id: p.id, active: !p.active }); sec.reload(); }, p.active ? 'Pacote desativado: some da loja.' : 'Pacote ativado: já aparece na loja.');
  const list = sec.data || [];
  return (
    <SectionState sec={sec}>
      <div className="space-y-4">
        {!f && <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} data-testid="pkg-new"
          onClick={() => setF({ id: null, name: '', chips: '', price: '', sortOrder: (list.reduce((m, p) => Math.max(m, p.sortOrder), 0) + 1), active: true })}>Novo pacote</button>}
        {f && (
          <div className="rounded-xl p-4 grid gap-3 sm:grid-cols-2" style={panel}>
            <label className="text-xs">Nome do pacote
              <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={40} data-testid="pkg-name" value={f.name} onChange={set('name')} placeholder="Ex.: Pacote de teste" /></label>
            <label className="text-xs">Quantidade de fichas
              <input type="number" min="1" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="pkg-chips" value={f.chips} onChange={set('chips')} placeholder="Ex.: 10000" /></label>
            <label className="text-xs">Preço em reais
              <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="pkg-price" value={f.price} onChange={set('price')} placeholder="Ex.: 10,00" />
              <span className="block mt-1" style={{ color: 'var(--text-muted)' }}>{f.price && cents == null ? 'Use o formato 10,00 (de R$ 0,01 até R$ 100.000,00).' : cents != null ? `Será cobrado ${brl(cents)}.` : ' '}</span></label>
            <label className="text-xs">Ordem de exibição (menor aparece primeiro)
              <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="pkg-order" value={f.sortOrder} onChange={set('sortOrder')} /></label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2" style={{ minHeight: 44 }}>
              <input type="checkbox" data-testid="pkg-active" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo (aparece em "Comprar fichas")</label>
            <div className="flex gap-2 sm:col-span-2">
              <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={!valid} data-testid="pkg-save" onClick={save}>Salvar pacote</button>
              <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setF(null)}>Cancelar</button>
            </div>
          </div>
        )}
        {list.length === 0 && !f && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhum pacote. Crie o primeiro (exemplo de teste: 10.000 fichas por R$ 10,00).</p>}
        {list.map((p) => (
          <div key={p.id} className="rounded-xl p-4 flex flex-wrap items-center justify-between gap-2" style={{ ...panel, opacity: p.active ? 1 : 0.65 }} data-testid={`pkg-row-${p.name}`}>
            <div>
              <span className="font-bold">{p.name}</span>
              <span className="text-xs ml-2 px-2 py-0.5 rounded-full" style={{ border: '1px solid var(--panel-border)', color: p.active ? '#5fd08a' : 'var(--text-muted)' }}>{p.active ? 'Ativo' : 'Desativado'}</span>
              <div className="text-sm" style={{ color: 'var(--text-muted)' }}>{num(p.chips)} fichas · {brl(p.priceCents)} · ordem {p.sortOrder}{p.updatedBy ? ` · alterado por ${p.updatedBy}` : ''}</div>
            </div>
            <div className="flex gap-2">
              <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} data-testid={`pkg-edit-${p.name}`} onClick={() => setF({ id: p.id, name: p.name, chips: String(p.chips), price: centsToInput(p.priceCents), sortOrder: p.sortOrder, active: p.active })}>Editar</button>
              <button className="px-3 rounded-lg text-sm" style={{ ...btn(p.active ? 'danger' : 'ghost'), minHeight: 44 }} data-testid={`pkg-toggle-${p.name}`} onClick={() => toggle(p)}>{p.active ? 'Desativar' : 'Ativar'}</button>
            </div>
          </div>
        ))}
      </div>
    </SectionState>
  );
}

/** Saques por Pix: fila de revisão (aprovar ou recusar com motivo) e histórico. */
const WD_STATUS = { holding: 'Separando fichas', review: 'Aguardando você', approved: 'Aprovado', sending: 'Enviando', sent: 'Pix enviado', paid: 'Pago',
  rejected: 'Recusado', cancelled: 'Cancelado pelo jogador', failed: 'Não concluído' };
function WithdrawalsTab({ run }) {
  const [status, setStatus] = useState('review');
  const sec = useSection('withdrawals', (r) => r, 10000, true, { status });
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState('');
  const d = sec.data;
  const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const approve = (w) => window.confirm(`Aprovar o saque de ${brl(w.cents)} para ${w.username}? O Pix é enviado em seguida.`)
    && run(async () => { await api('withdrawal-approve', { id: w.id }); sec.reload(); }, 'Saque aprovado. O Pix está sendo enviado.');
  const reject = () => run(async () => { await api('withdrawal-reject', { id: rejecting.id, note }); setRejecting(null); setNote(''); sec.reload(); }, 'Saque recusado. As fichas voltaram para o jogador.');
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-4">
          <div className="rounded-xl p-4" style={panel}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div><div style={{ color: 'var(--text-muted)' }}>Situação</div><b>{d.enabled ? (d.mode === 'sandbox' ? 'Modo de teste' : 'Ligado') : 'Desligado'}</b></div>
              <div><div style={{ color: 'var(--text-muted)' }}>Pagos hoje</div><b>{brl(d.paidToday.cents)}</b> <span style={{ color: 'var(--text-muted)' }}>({num(d.paidToday.n)})</span></div>
              <div><div style={{ color: 'var(--text-muted)' }}>Pagos no mês</div><b>{brl(d.paidMonth.cents)}</b> <span style={{ color: 'var(--text-muted)' }}>({num(d.paidMonth.n)})</span></div>
              <div><div style={{ color: 'var(--text-muted)' }}>Taxa de câmbio</div><b>{num(d.limits.chipsPerReal)} fichas = R$ 1</b></div>
            </div>
            <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>
              Mínimo {brl(d.limits.minCents)} · até {brl(d.limits.dayMaxCents)} por dia e {brl(d.limits.monthMaxCents)} por mês por jogador · aprovação automática abaixo de {brl(d.limits.reviewAboveCents)},
              depois do primeiro saque, sem alerta aberto e com pelo menos {num(d.limits.minHandsAuto)} mãos em mesas pagas{d.limits.reviewAll ? ' (agora você revisa todos)' : ''}.
            </p>
            {!d.enabled && <p className="text-xs mt-2" style={{ color: '#e6b84a' }}>O saque fica desligado até um provedor de Pix ser configurado. Para ensaiar, use PAYOUTS_MODE=sandbox.</p>}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {[['review', `Aguardando você (${d.counts.review || 0})`], ['open', 'Em andamento'], ['paid', 'Pagos'], ['all', 'Todos']].map(([k, l]) => (
              <button key={k} className="px-3 rounded-lg text-sm" style={{ ...btn(status === k ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setStatus(k)}>{l}</button>
            ))}
          </div>
          {d.withdrawals.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="withdrawals-empty">Nenhum saque aqui.</p>}
          {d.withdrawals.map((w) => (
            <div key={w.id} className="rounded-xl p-4" style={panel} data-testid="withdrawal-row">
              <div className="flex items-start justify-between gap-2 mb-1 flex-wrap">
                <div><b className="text-base">{brl(w.cents)}</b> <span className="text-sm" style={{ color: 'var(--text-muted)' }}>· {num(w.chips)} fichas · {w.username}</span></div>
                <span className="text-xs" style={{ color: w.status === 'review' ? '#e6b84a' : w.status === 'paid' ? '#5fd08a' : ['failed', 'rejected'].includes(w.status) ? '#ff8a8a' : 'var(--text-muted)' }}>{WD_STATUS[w.status] || w.status}</span>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Pedido em {fmtDate(w.createdAt)} · Pix para {w.holderName} ({w.pixKey}){w.decidedBy ? ` · decidido por ${w.decidedBy}` : ''}{w.providerRef ? ` · ref. ${w.providerRef}` : ''}</p>
              {w.reasons.length > 0 && <ul className="text-sm mt-2 list-disc pl-5">{w.reasons.map((r) => <li key={r.code}>{r.label}</li>)}</ul>}
              {w.failReason && w.status !== 'paid' && <p className="text-sm mt-1" style={{ color: '#ff8a8a' }}>{w.failReason}</p>}
              {w.status === 'review' && rejecting?.id !== w.id && (
                <div className="flex gap-2 mt-3">
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={() => approve(w)} data-testid="withdrawal-approve">Aprovar e enviar Pix</button>
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 40 }} onClick={() => { setRejecting(w); setNote(''); }}>Recusar</button>
                </div>
              )}
              {rejecting?.id === w.id && (
                <div className="mt-3">
                  <label className="text-sm block mb-1">Motivo (o jogador vê esta mensagem)</label>
                  <input className="w-full rounded-lg px-3 mb-2" style={{ minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                    value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: dados do titular não conferem" />
                  <div className="flex gap-2">
                    <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={() => setRejecting(null)}>Voltar</button>
                    <button className="px-4 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 40 }} onClick={reject}>Recusar e devolver fichas</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </SectionState>
  );
}

/** Segurança: alertas (várias contas, passagem de fichas, ritmo de robô, dinheiro), conferência e jogo responsável. */
const KIND_PT = { chip_dumping: 'Passagem de fichas', big_folds: 'Desistências suspeitas', bot_timing: 'Ritmo de robô', shared_device: 'Mesmo aparelho',
  seat_conflict: 'Mesma origem na mesa', pep_declared: 'PEP declarado', ledger_mismatch: 'Fechamento não bate', pool_mismatch: 'Conta da mesa', ops_stuck: 'Operações paradas',
  ops_rejected: 'Operações recusadas', ledger_down: 'Livro-razão fora do ar', payout_failed: 'Pix de saque falhou', payout_stuck: 'Pix de saque parado' };
function SecurityTab({ run }) {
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

/** Receita da casa: taxa das mesas (rake) e das inscrições de torneio, por carteira, dia e mesa. */
/** Percentual da taxa devolvido aos jogadores (rakeback). 0 = desligado. */
function RakebackSetting() {
  const [pct, setPct] = useState(null);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api('rakeback-settings').then((r) => { setPct(r.percent); setDraft(String(r.percent)); }).catch(() => {}); }, []);
  const save = async () => {
    try { const r = await api('rakeback-settings', { percent: Number(draft) }); setPct(r.percent); setMsg('Salvo.'); }
    catch { setMsg('Use um número de 0 a 50.'); }
  };
  return (
    <div className="rounded-xl p-4" style={panel} data-testid="rakeback-setting">
      <h3 className="font-bold text-sm mb-1" style={{ color: 'var(--accent)' }}>Devolução de taxa (rakeback)</h3>
      <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Parte da taxa que volta para quem pagou. O jogador resgata em "Minhas estatísticas". 0 desliga.</p>
      <div className="flex items-center gap-2">
        <input className="rounded-lg px-3 w-24" style={{ minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
          inputMode="numeric" value={draft} onChange={(e) => { setDraft(e.target.value); setMsg(''); }} aria-label="Percentual devolvido" />
        <span className="text-sm">%</span>
        <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} disabled={pct === null || String(pct) === draft} onClick={save}>Salvar</button>
        {msg && <span className="text-sm" role="status">{msg}</span>}
      </div>
    </div>
  );
}

/** PWA e notificações: instalações detectadas, público e campanhas (caixa de mensagens e push). */
const PLAT_PT = { android: 'Android', ios: 'iPhone/iPad', other: 'Outros' };
const CAMP_STATUS = { sending: 'Enviando', done: 'Concluída', cancelled: 'Cancelada', failed: 'Falhou' };
const CHANNEL_PT = { inbox: 'Caixa de mensagens', push: 'Notificação push', both: 'Caixa + push' };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
function PwaTab({ run, canSend }) {
  const ov = useSection('pwa-overview', (r) => r, 30000);
  const [filter, setFilter] = useState({ platform: 'all', region: 'all', activeDays: 0 });
  const inst = useSection('pwa-installs', (r) => r.installs, 30000, true, filter);
  const camps = useSection('campaigns', (r) => r.campaigns, 10000);
  const blank = { title: 'Jogue agora', body: 'O Submundo Poker te espera na Arena.', route: 'arena', channels: 'both', kind: 'promo', segment: { platform: 'all', region: 'all', activeDays: 0 } };
  const [form, setForm] = useState(blank);
  const [est, setEst] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const o = ov.data;
  const field = { minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setEst(null); setConfirming(false); };
  const setSeg = (patch) => set({ segment: { ...form.segment, ...patch } });
  const regions = o ? [['all', 'Todas as regiões'], ...[...new Set(o.regions.map((r) => r.country))].map((c) => [c, `País: ${c}`]),
    ...o.regions.filter((r) => r.regionCode).map((r) => [`${r.country}:${r.regionCode}`, `${r.region || r.regionCode} (${r.country})`])] : [['all', 'Todas as regiões']];
  const estimate = () => run(async () => { setEst(await api('campaign-estimate', { campaign: form })); });
  const test = () => run(async () => { const r = await api('campaign-test', { campaign: form }); camps.reload(); return r; }, 'Teste enviado para a sua conta (caixa de mensagens e seus aparelhos com notificação ativa).');
  const send = () => run(async () => { await api('campaign-send', { campaign: form, confirm: true }); setConfirming(false); setEst(null); camps.reload(); }, 'Campanha enviada.');
  const cancel = (c) => run(async () => { await api('campaign-cancel', { id: c.id }); camps.reload(); }, 'Envio cancelado.');
  const card = (label, value, hint, id) => (
    <div className="rounded-xl p-3" style={panel}><div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div><div className="text-xl font-bold" data-testid={id}>{value}</div>{hint && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</div>}</div>
  );
  return (
    <div className="space-y-4">
      <SectionState sec={ov}>
        {o && (<>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {card('Instalações detectadas', num(o.installs), 'contextos instalados, não aparelhos físicos', 'pwa-installs')}
            {card('Ativas em 7 dias', num(o.active7))}
            {card('Ativas em 30 dias', num(o.active30))}
            {card('Push válido', num(o.pushActive), `${num(o.pushInvalid)} vencidas ou desativadas`, 'pwa-push')}
            {card('Contas vinculadas', num(o.linkedAccounts), 'com login no app')}
            {card('Aceitam promoções', num(o.promoOptIn))}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-xl p-4" style={panel}>
              <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Plataformas</h3>
              {Object.entries(o.platforms).map(([k, v]) => (
                <div key={k} className="mb-2"><div className="flex justify-between text-sm"><span>{PLAT_PT[k]}</span><span>{num(v)} · {pct(v, o.installs)}</span></div>
                  <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.08)' }}><div style={{ height: 6, borderRadius: 3, width: pct(v, o.installs) === '—' ? 0 : pct(v, o.installs), background: 'var(--accent)' }} /></div></div>
              ))}
              <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Última atividade: {o.lastActivity ? fmtDate(o.lastActivity) : '—'}</p>
            </div>
            <div className="rounded-xl p-4" style={panel}>
              <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Regiões (aproximadas)</h3>
              {o.regions.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Localização indisponível.</p> : (
                <ul className="text-sm space-y-1">{o.regions.slice(0, 8).map((r) => <li key={`${r.country}${r.regionCode}`} className="flex justify-between"><span>{r.region || r.regionCode || '—'} ({r.country})</span><span>{num(r.n)}</span></li>)}</ul>
              )}
              {o.unknownLocation > 0 && <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>{num(o.unknownLocation)} sem localização disponível.</p>}
            </div>
          </div>
        </>)}
      </SectionState>

      <div className="rounded-xl p-4" style={panel}>
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <h3 className="font-bold text-sm" style={{ color: 'var(--accent)' }}>Instalações</h3>
          <div className="flex gap-2 flex-wrap">
            <select style={field} className="rounded-lg px-2 text-sm" value={filter.platform} onChange={(e) => setFilter({ ...filter, platform: e.target.value })} aria-label="Plataforma">
              {[['all', 'Todas as plataformas'], ...Object.entries(PLAT_PT)].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
            <select style={field} className="rounded-lg px-2 text-sm" value={filter.region} onChange={(e) => setFilter({ ...filter, region: e.target.value })} aria-label="Região">
              {regions.map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
            <select style={field} className="rounded-lg px-2 text-sm" value={filter.activeDays} onChange={(e) => setFilter({ ...filter, activeDays: Number(e.target.value) })} aria-label="Atividade">
              {[[0, 'Qualquer atividade'], [7, 'Ativas em 7 dias'], [30, 'Ativas em 30 dias']].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
          </div>
        </div>
        <SectionState sec={inst}>
          {inst.data && (inst.data.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma instalação com estes filtros.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="pwa-table">
              <thead><tr style={{ color: 'var(--text-muted)' }} className="text-left text-xs"><th className="py-1 pr-3">Instalação</th><th className="pr-3">Plataforma</th><th className="pr-3">Localização</th><th className="pr-3">Contas</th><th className="pr-3">Push</th><th className="pr-3">Última atividade</th></tr></thead>
              <tbody>{inst.data.map((i) => (
                <tr key={i.installId + i.firstSeen} style={{ borderTop: '1px solid var(--panel-border)' }}>
                  <td className="py-1.5 pr-3">{i.installId}<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{i.source === 'appinstalled' ? 'evento de instalação' : 'aberto instalado'} · {fmtDate(i.firstSeen)}</span></td>
                  <td className="pr-3">{PLAT_PT[i.platform]}</td><td className="pr-3">{i.location || 'Localização indisponível'}</td>
                  <td className="pr-3">{i.accounts.join(', ') || '—'}</td><td className="pr-3">{i.push ? 'Ativo' : '—'}</td><td className="pr-3">{fmtDate(i.lastSeen)}</td>
                </tr>))}</tbody>
            </table></div>
          ))}
        </SectionState>
      </div>

      {canSend && (
        <div className="rounded-xl p-4" style={panel} data-testid="campaign-form">
          <h3 className="font-bold text-sm mb-3" style={{ color: 'var(--accent)' }}>Nova campanha</h3>
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-sm">Título <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({form.title.length}/60)</span>
                <input className="w-full rounded-lg px-3 mt-1" style={field} maxLength={60} value={form.title} onChange={(e) => set({ title: e.target.value })} data-testid="camp-title" /></label>
              <label className="block text-sm">Mensagem <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({form.body.length}/180)</span>
                <textarea rows={3} className="w-full rounded-lg px-3 py-2 mt-1" style={field} maxLength={180} value={form.body} onChange={(e) => set({ body: e.target.value })} data-testid="camp-body" /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-sm">Abre em<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.route} onChange={(e) => set({ route: e.target.value })}>{o && Object.entries(o.routes).map(([k, l]) => <option key={k} value={k} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Canal<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.channels} onChange={(e) => set({ channels: e.target.value })}>{Object.entries(CHANNEL_PT).map(([k, l]) => <option key={k} value={k} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Tipo<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.kind} onChange={(e) => set({ kind: e.target.value })}><option value="promo" style={{ color: '#111' }}>Promoção (só quem aceitou)</option><option value="service" style={{ color: '#111' }}>Aviso de serviço</option></select></label>
                <label className="text-sm">Plataforma<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.segment.platform} onChange={(e) => setSeg({ platform: e.target.value })}>{[['all', 'Todas'], ...Object.entries(PLAT_PT)].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Região<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.segment.region} onChange={(e) => setSeg({ region: e.target.value })}>{regions.map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Atividade<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.segment.activeDays} onChange={(e) => setSeg({ activeDays: Number(e.target.value) })}>{[[0, 'Todos'], [7, 'Ativos em 7 dias'], [30, 'Ativos em 30 dias']].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}</select></label>
              </div>
            </div>
            <div>
              <div className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>Prévia da notificação</div>
              <div className="rounded-2xl p-3 flex gap-3 mb-3" style={{ background: 'rgba(240,240,245,0.95)', color: '#111' }} data-testid="camp-preview">
                <img src="/icons/icon-192.png" alt="" width="40" height="40" className="rounded-lg shrink-0" />
                <div className="min-w-0"><div className="text-xs" style={{ color: '#555' }}>Submundo Poker · agora</div><b className="text-sm block truncate">{form.title || 'Título'}</b><div className="text-sm">{form.body || 'Mensagem'}</div></div>
              </div>
              <div className="flex gap-2 flex-wrap mb-2">
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={test} data-testid="camp-test">Enviar teste para mim</button>
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={estimate} data-testid="camp-estimate">Calcular público</button>
              </div>
              {est && (
                <div className="rounded-lg p-3 text-sm mb-2" style={{ border: '1px solid var(--panel-border)' }} data-testid="camp-audience">
                  {form.channels !== 'push' && <div>Caixa de mensagens: <b>{num(est.users)}</b> conta(s)</div>}
                  {form.channels !== 'inbox' && <div>Notificação push: <b>{num(est.subs)}</b> aparelho(s) com permissão</div>}
                  {!confirming
                    ? <button className="mt-2 px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} disabled={!est.users && !est.subs} onClick={() => setConfirming(true)}>Revisar e enviar</button>
                    : (<div className="mt-2"><p className="text-xs mb-2" style={{ color: '#e6b84a' }}>Confirma o envio de “{form.title}” para este público? Não dá para desfazer as mensagens já entregues.</p>
                      <div className="flex gap-2"><button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={() => setConfirming(false)}>Voltar</button>
                        <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={send} data-testid="camp-send">Confirmar envio</button></div></div>)}
                </div>
              )}
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>“Aceito” = o serviço de push recebeu. “Exibida” = o app confirmou na tela. Algumas confirmações não voltam (aparelho desligado, economia de bateria).</p>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl p-4" style={panel}>
        <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Campanhas</h3>
        <SectionState sec={camps}>
          {camps.data && (camps.data.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma campanha ainda.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="camp-table">
              <thead><tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}><th className="py-1 pr-3">Campanha</th><th className="pr-3">Público</th><th className="pr-3">Caixa</th><th className="pr-3">Push</th><th className="pr-3">Situação</th></tr></thead>
              <tbody>{camps.data.map((c) => (
                <tr key={c.id} style={{ borderTop: '1px solid var(--panel-border)' }} className="align-top">
                  <td className="py-1.5 pr-3"><b>{c.title}</b>{c.test && <span className="text-xs" style={{ color: '#e6b84a' }}> · teste</span>}<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(c.createdAt)} · {c.createdBy} · {CHANNEL_PT[c.channels]} · abre {c.routeLabel}</span></td>
                  <td className="pr-3 text-xs">{c.kind === 'promo' ? 'Promoção' : 'Serviço'}<br />{c.segment.platform === 'all' ? 'todas plataformas' : PLAT_PT[c.segment.platform]}{c.segment.region !== 'all' ? ` · ${c.segment.region}` : ''}{c.segment.activeDays ? ` · ativos ${c.segment.activeDays}d` : ''}</td>
                  <td className="pr-3 text-xs">{c.inbox.total ? <>{num(c.inbox.total)} enviadas<br />{num(c.inbox.read)} lidas · {num(c.inbox.clicked)} abertas</> : '—'}</td>
                  <td className="pr-3 text-xs">{c.push.total ? <>{num(c.push.accepted)} aceitas · {num(c.push.failed + c.push.invalid)} falhas{c.push.pending ? ` · ${num(c.push.pending)} na fila` : ''}<br />{num(c.push.displayed)} exibidas · {num(c.push.clicked)} cliques</> : '—'}</td>
                  <td className="pr-3 text-xs">{CAMP_STATUS[c.status] || c.status}{c.status === 'sending' && canSend && <><br /><button className="underline" onClick={() => cancel(c)}>Cancelar</button></>}</td>
                </tr>))}</tbody>
            </table></div>
          ))}
        </SectionState>
      </div>
    </div>
  );
}

/** Cadastros: documento (frente e verso) e selfie para aprovar ou recusar com motivo. As imagens só abrem quando você pede. */
const DOC_PT = { doc_front: 'Frente', doc_back: 'Verso', selfie: 'Selfie' };
function KycTab({ run }) {
  const [status, setStatus] = useState('submitted');
  const sec = useSection('kyc-queue', (r) => r, 20000, true, { status });
  const [imgs, setImgs] = useState({});
  const [reason, setReason] = useState({});
  const d = sec.data;
  const show = (doc) => run(async () => { const r = await api('kyc-document', { id: doc.id }); setImgs((m) => ({ ...m, [doc.id]: `data:${r.mime};base64,${r.data}` })); });
  const decide = (u, decision) => run(async () => {
    await api('kyc-review', { userId: u.userId, decision, reason: reason[u.userId] || '' });
    setImgs({}); sec.reload();
  }, decision === 'approved' ? `Cadastro de ${u.username} aprovado.` : `Cadastro de ${u.username} recusado.`);
  const row = (label, value, ok) => <div className="flex justify-between gap-3 text-sm py-0.5"><span style={{ color: 'var(--text-muted)' }}>{label}</span><span className="text-right">{value || '—'}{ok !== undefined && <b style={{ color: ok ? '#5fd08a' : '#e6b84a' }}> {ok ? '✓' : '·'}</b>}</span></div>;
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap">
            {[['submitted', 'Aguardando você'], ['approved', 'Aprovados'], ['rejected', 'Recusados']].map(([k, l]) => (
              <button key={k} className="px-3 rounded-lg text-sm" style={{ ...btn(status === k ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setStatus(k)}>{l}</button>
            ))}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Confira se o rosto da selfie é o mesmo do documento, se nome e nascimento batem com o cadastro e se o documento é legível e válido. Cada imagem aberta fica registrada na auditoria. Se o CPF ainda não foi conferido automaticamente, aprovar confirma nome, CPF e nascimento pelo documento.</p>
          {d.users.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="kyc-empty">Nenhum cadastro aqui.</p>}
          {d.users.map((u) => (
            <div key={u.userId} className="rounded-xl p-4" style={panel} data-testid="kyc-row">
              <div className="flex justify-between gap-2 mb-2 flex-wrap"><b>{u.username}</b><span className="text-xs" style={{ color: 'var(--text-muted)' }}>enviado em {u.submittedAt ? fmtDate(u.submittedAt) : '—'}</span></div>
              <div className="grid sm:grid-cols-2 gap-x-6 mb-3">
                <div>
                  {row('Nome', u.fullName)}{row('CPF', u.cpf, u.verification === 'verified')}{row('Nascimento', u.birthDate ? u.birthDate.split('-').reverse().join('/') : null)}
                  {row('Profissão', u.occupation)}
                </div>
                <div>
                  {row('E-mail', u.email, u.emailOk)}{row('Celular', u.phone, u.phoneOk)}{row('Endereço', u.address)}
                  {row('PEP', u.pep === null ? null : u.pep ? `Sim — ${u.pepDetail}` : 'Não')}
                </div>
              </div>
              {u.pep && <p className="text-xs mb-2" style={{ color: '#e6b84a' }}>Pessoa politicamente exposta: redobre a atenção e guarde o motivo da decisão.</p>}
              <div className="grid grid-cols-3 gap-2 mb-3">
                {u.docs.map((doc) => (
                  <div key={doc.id} className="rounded-lg p-2 text-center" style={{ border: '1px solid var(--panel-border)' }}>
                    <div className="text-xs mb-1">{DOC_PT[doc.kind]}{doc.docType ? ` · ${doc.docType.toUpperCase()}` : ''}</div>
                    {imgs[doc.id]
                      ? <a href={imgs[doc.id]} target="_blank" rel="noreferrer"><img src={imgs[doc.id]} alt={`${DOC_PT[doc.kind]} de ${u.username}`} className="w-full rounded" style={{ maxHeight: 220, objectFit: 'contain' }} /></a>
                      : <button className="px-3 rounded-lg text-xs w-full" style={{ ...btn('ghost'), minHeight: 36 }} onClick={() => show(doc)}>Ver imagem</button>}
                  </div>
                ))}
              </div>
              {u.status === 'submitted' ? (<>
                <input className="w-full rounded-lg px-3 mb-2" style={{ minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                  placeholder="Motivo da recusa (o jogador vê)" value={reason[u.userId] || ''} onChange={(e) => setReason({ ...reason, [u.userId]: e.target.value })} aria-label={`Motivo da recusa para ${u.username}`} />
                <div className="flex gap-2">
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={() => decide(u, 'approved')} data-testid="kyc-approve">Aprovar</button>
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 40 }} disabled={(reason[u.userId] || '').trim().length < 3} onClick={() => decide(u, 'rejected')}>Recusar</button>
                </div>
              </>) : <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{u.status === 'approved' ? 'Aprovado' : `Recusado: ${u.reason}`} por {u.reviewedBy} em {u.reviewedAt ? fmtDate(u.reviewedAt) : '—'}</p>}
            </div>
          ))}
        </div>
      )}
    </SectionState>
  );
}

/** Suporte: chamados dos jogadores, com resposta e encerramento. */
function SupportTab({ run }) {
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

function HouseTab() {
  const [days, setDays] = useState(30);
  const sec = useSection('house-report', (r) => r, 30000, true, { days });
  const d = sec.data;
  const t = d?.totals;
  const box = (label, value, id) => (
    <div className="rounded-xl p-3" style={panel}><div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div><div className="text-xl font-bold" data-testid={id}>{num(value)}</div></div>
  );
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-4">
          <RakebackSetting />
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Período:</span>
            {[1, 7, 30, 90].map((n) => (
              <button key={n} className="px-3 rounded-lg text-sm" style={{ ...btn(days === n ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setDays(n)}>{n === 1 ? 'Hoje' : `${n} dias`}</button>
            ))}
          </div>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
            {box('Mesas · fichas compradas', t.purchased.rake, 'house-rake-purchased')}
            {box('Torneios · fichas compradas', t.purchased.tournament_fee, 'house-fee-purchased')}
            {box('Mesas · treino', t.training.rake, 'house-rake-training')}
            {box('Torneios · treino', t.training.tournament_fee, 'house-fee-training')}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Livro-razão: {d.ledger ? `house:rake ${num(d.ledger.rake)} · house:fees ${num(d.ledger.fees)} fichas (desde o início)` : 'indisponível ou carteira de fichas compradas desligada'}.
            {d.pendingLedger > 0 && ` ${d.pendingLedger} lançamento(s) aguardando o livro-razão.`}
            {d.failedLedger > 0 && <b style={{ color: '#ff8a8a' }}> {d.failedLedger} lançamento(s) recusado(s): conferir.</b>}
          </p>
          <div className="rounded-xl p-4" style={panel}>
            <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Por dia</h3>
            {d.byDay.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma taxa no período.</p> : (
              <table className="w-full text-sm"><thead><tr style={{ color: 'var(--text-muted)' }}><th className="text-left py-1">Dia</th><th className="text-right">Compradas</th><th className="text-right">Treino</th></tr></thead>
                <tbody>{d.byDay.map((r) => <tr key={r.day}><td className="py-1">{r.day.split('-').reverse().join('/')}</td><td className="text-right">{num(r.purchased)}</td><td className="text-right">{num(r.training)}</td></tr>)}</tbody></table>
            )}
          </div>
          <div className="rounded-xl p-4" style={panel}>
            <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Por mesa e torneio</h3>
            {d.byTable.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma taxa no período.</p> : (
              <table className="w-full text-sm"><thead><tr style={{ color: 'var(--text-muted)' }}><th className="text-left py-1">Onde</th><th className="text-left">Tipo</th><th className="text-right">Vezes</th><th className="text-right">Fichas</th></tr></thead>
                <tbody>{d.byTable.map((r) => <tr key={`${r.wallet}${r.kind}${r.name}`}><td className="py-1">{r.name}</td><td>{r.kind === 'rake' ? 'mesa' : 'torneio'} · {r.wallet === 'purchased' ? 'compradas' : 'treino'}</td><td className="text-right">{num(r.count)}</td><td className="text-right">{num(r.amount)}</td></tr>)}</tbody></table>
            )}
          </div>
        </div>
      )}
    </SectionState>
  );
}

/** Financeiro: prêmios ligados ao torneio e ao vencedor, valores cobrados. Pagamentos em reais SIMULADOS. */
function FinanceTab({ run }) {
  const sec = useSection('finance-summary', (r) => r, 15000);
  const tours = useSection('tournament-list', (r) => r.tournaments, 15000);
  const [f, setF] = useState(null);
  const finished = (tours.data || []).filter((t) => t.status === 'finished');
  const picked = f && finished.find((t) => t.id === f.tournamentId);
  const winners = picked ? picked.entries.filter((e) => e.place) : [];
  const cents = f ? parseReais(f.amount) : null;
  const ST = { registered: ['Registrado', '#e6b84a'], paid_simulated: ['Pago (simulado)', '#5fd08a'], cancelled: ['Cancelado', 'var(--text-muted)'] };
  const PAY = { pending: 'Aguardando pagamento', paid: 'Pago', credited: 'Creditado', failed: 'Não concluído' };
  const save = () => run(async () => {
    const w = winners.find((x) => x.userId === f.userId);
    await api('prize-save', { tournamentId: f.tournamentId, userId: f.userId, place: w.place, amountCents: cents, description: f.description });
    setF(null); sec.reload();
  }, 'Prêmio registrado.');
  const d = sec.data;
  return (
    <SectionState sec={sec}>
      <div className="space-y-4">
        <p className="text-sm px-3 py-2 rounded-lg" role="note" style={{ border: '1px solid #8a6d1f', color: '#e6b84a', background: 'rgba(0,0,0,0.2)' }}>Modo de teste: nenhum pagamento em reais é feito de verdade. "Pagar (simulado)" só marca o prêmio como pago.</p>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Prêmios</h3>
          {!f && <button className="px-4 rounded-lg text-sm font-semibold mb-3" style={{ ...btn('primary'), minHeight: 44 }} data-testid="prize-new" disabled={finished.length === 0}
            onClick={() => setF({ tournamentId: finished[0]?.id || '', userId: '', amount: '', description: '' })}>{finished.length === 0 ? 'Nenhum torneio encerrado ainda' : 'Registrar prêmio'}</button>}
          {f && (
            <div className="grid gap-3 sm:grid-cols-2 mb-3">
              <label className="text-xs">Torneio
                <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="prize-tournament" value={f.tournamentId} onChange={(e) => setF({ ...f, tournamentId: e.target.value, userId: '' })}>
                  {finished.map((t) => <option key={t.id} value={t.id} style={{ color: '#111' }}>{t.name} · {fmtDate(t.startAt)}</option>)}
                </select></label>
              <label className="text-xs">Vencedor (colocação)
                <select className="w-full rounded-lg px-2 py-2 text-sm mt-1" style={input} data-testid="prize-winner" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
                  <option value="" style={{ color: '#111' }}>Escolha…</option>
                  {winners.map((e) => <option key={e.userId} value={e.userId} style={{ color: '#111' }}>{e.place}º · {e.username}</option>)}
                </select></label>
              <label className="text-xs">Valor do prêmio em reais
                <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="prize-amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="Ex.: 50,00" /></label>
              <label className="text-xs">Descrição (opcional)
                <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={80} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
              <div className="flex gap-2 sm:col-span-2">
                <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} data-testid="prize-save" disabled={!f.userId || cents == null} onClick={save}>Registrar prêmio</button>
                <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setF(null)}>Cancelar</button>
              </div>
            </div>
          )}
          {d && d.prizes.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhum prêmio registrado.</p>}
          <ul className="space-y-2">
            {(d?.prizes || []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="prize-row">
                <span><strong>{p.username}</strong> · {p.place}º em {p.tournamentName} · {brl(p.amountCents)}{p.description ? ` · ${p.description}` : ''}
                  <span className="ml-2 text-xs" style={{ color: ST[p.status][1] }}>{ST[p.status][0]}</span></span>
                {p.status === 'registered' && (
                  <span className="flex gap-2">
                    <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} data-testid="prize-pay" onClick={() => run(async () => { await api('prize-pay', { id: p.id }); sec.reload(); }, 'Prêmio marcado como pago (simulado).')}>Pagar (simulado)</button>
                    <button className="px-3 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 44 }} onClick={() => run(async () => { await api('prize-cancel', { id: p.id }); sec.reload(); }, 'Prêmio cancelado.')}>Cancelar</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Inscrições em fichas, por torneio</h3>
          {d && d.summary.tournaments.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhum torneio com inscrição em fichas.</p>}
          <ul className="space-y-1.5 text-sm">
            {(d?.summary.tournaments || []).map((t) => (
              <li key={t.id}>{t.name} · {WALLET_PT[t.wallet]} · inscrição {num(t.fee)} · cobrado {num(t.collected)} · devolvido {num(t.refunded)}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Compras de fichas (teste)</h3>
          {d && d.summary.payments.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhuma cobrança ainda.</p>}
          <ul className="space-y-1.5 text-sm">
            {(d?.summary.payments || []).map((p) => <li key={p.status}>{PAY[p.status] || p.status}: {p.count} · {brl(p.cents)} · {num(p.chips)} fichas</li>)}
          </ul>
        </div>
      </div>
    </SectionState>
  );
}

/** Acessos: o proprietário decide quem usa cada permissão (separadas entre si). */
function AccessTab({ players, run }) {
  const sec = useSection('permissions-list', (r) => r, 15000);
  const [q, setQ] = useState('');
  const grants = new Map((sec.data?.grants || []).map((g) => [g.userId, g.permissions]));
  const avail = sec.data?.available || [];
  const people = players.filter((u) => !u.isAdmin && u.status === 'approved' && (grants.has(u.id) || !q.trim() || u.username.toLowerCase().includes(q.trim().toLowerCase())));
  const shown = q.trim() ? people : people.filter((u) => grants.has(u.id));
  const set = (u, p, allowed) => run(async () => { await api('permission-set', { userId: u.id, permission: p, allowed }); sec.reload(); }, allowed ? `Permissão concedida a ${u.username}.` : `Permissão retirada de ${u.username}.`);
  return (
    <SectionState sec={sec}>
      <div className="space-y-3">
        <input className="w-full rounded-lg px-3 py-2 text-sm" style={{ ...input, minHeight: 44 }} placeholder="Buscar jogador para dar permissões…" aria-label="Buscar jogador" data-testid="access-search" value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{q.trim() ? 'Nenhum jogador encontrado.' : 'Ninguém tem permissões delegadas. Busque um jogador acima.'}</p>}
        {shown.map((u) => (
          <div key={u.id} className="rounded-xl p-4" style={panel} data-testid={`access-${u.username}`}>
            <div className="font-bold mb-1">{u.username}</div>
            {avail.map((p) => (
              <label key={p.id} className="flex items-center gap-3 text-sm cursor-pointer" style={{ minHeight: 44 }}>
                <input type="checkbox" data-testid={`perm-${u.username}-${p.id}`} checked={!!grants.get(u.id)?.includes(p.id)} onChange={(e) => set(u, p.id, e.target.checked)} />
                {p.label}
              </label>
            ))}
          </div>
        ))}
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Quem recebe uma permissão vê no painel só a parte dela. Financeiro, jogadores, ajustes de fichas e acessos continuam só com o proprietário.</p>
      </div>
    </SectionState>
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
