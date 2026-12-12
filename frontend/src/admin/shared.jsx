// Peças comuns do painel do administrador: chamadas à API, estilos, formatação e carregamento por seção.
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { API_BASE } from '../constants.js';
export const ERRORS = {
  forbidden: 'Sem permissão de administrador.',
  user_not_found: 'Jogador não encontrado.',
  not_pending: 'Este cadastro já foi tratado.',
  no_identity_data: 'Esta conta não tem dados para conferir.',
  nothing_to_verify: 'Não há nada a conferir nesta conta.',
  invalid_api_key: 'Chave em formato inválido. A do Resend começa com re_ e a do Brevo com xkeysib-.',
  invalid_from: 'Remetente inválido. Use "Nome <email@dominio>" ou só o e-mail.',
  missing_api_key: 'Cole a chave de API.', invalid_provider: 'Escolha o serviço.',
  email_unavailable: 'Configure o envio de e-mail primeiro.', email_failed: 'O serviço recusou ou não respondeu. Confira a chave e se o domínio está verificado.',
  email_quota: 'O limite de e-mails do dia acabou.', wait: 'Aguarde alguns segundos antes de testar de novo.',
  cannot_change_admin: 'A conta do administrador se recupera pelo terminal da VPS (scripts/admin-password.mjs).',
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
  invalid_entry: 'Entrada inválida: número inteiro de fichas (mesas de fichas compradas: mínimo 100).',
  invalid_fee: 'A taxa da casa vai de 0 a 20%.',
  invalid_game: 'Modalidade inválida.',
  invalid_wallet: 'Carteira inválida.',
  game_locked: 'A modalidade de uma mesa não muda. Crie outra mesa.',
};

export async function api(path, body = {}) {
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

export const panel = { background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' };
export const input = { background: 'rgba(255,255,255,0.05)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' };
export const btn = (kind = 'ghost') => ({
  primary: { background: 'var(--button-primary)', color: '#10131c' },
  danger: { background: 'rgba(220,70,70,0.14)', color: '#e07a7a', border: '1px solid rgba(220,70,70,0.35)' },
  ghost: { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' },
}[kind]);
export const fmtDate = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const STATUS = { approved: ['Ativo', '#5fd08a'], pending: ['Pendente', '#e6b84a'], blocked: ['Bloqueado', '#e07a7a'] };

export const VERIF = {
  legacy: ['Conta antiga', 'var(--text-muted)'],
  declared: ['Idade declarada', '#8fb4e8'],
  pending: ['Verificação pendente', '#e6b84a'],
  verified: ['Dados cadastrais conferidos', '#5fd08a'],
  divergent: ['Dados divergentes', '#e07a7a'],
};
export function VerifBadge({ verification }) {
  const [label, color] = VERIF[verification] || VERIF.legacy;
  return <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{ color, border: `1px solid ${color}` }} data-testid="verif-badge">{label}</span>;
}
// Nome e CPF mascarado (o servidor nunca envia o CPF completo nem o nascimento).
export function IdentityLine({ u, run }) {
  const canRetry = ['pending', 'divergent'].includes(u.verification) && u.identity;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
      <VerifBadge verification={u.verification} />
      {u.identity?.fullName && <span>{u.identity.fullName}{u.identity.cpfMasked ? ` · CPF ${u.identity.cpfMasked}` : ''}</span>}
      {canRetry && <button className="px-2 py-1 rounded-lg" style={btn('ghost')} onClick={() => run(() => api('verify', { userId: u.id }), 'Consulta refeita.')}>Conferir novamente</button>}
    </div>
  );
}

export function Badge({ status }) {
  const [label, color] = STATUS[status] || [status, 'var(--text-muted)'];
  return <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{ color, border: `1px solid ${color}` }}>{label}</span>;
}

export const HINTS = {
  cards: 'Mesas de Truco Paulista, Truco Mineiro e Pife. Cada mesa define carteira, entrada e taxa; as de fichas compradas começam pausadas até você ativar. Pausar não interrompe partidas em andamento.',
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
export function useSection(path, pick, intervalMs = 10000, enabled = true, body = null) {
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

export function SectionState({ sec, children }) {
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


export const fmtTime = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });

/** Estado dos bots de uma mesa oficial, em palavras simples. */
export function botLine(t) {
  if (!t.allowBots) return t.botSeated ? { text: 'Bots: não permitidos · o bot sai ao fim da mão', tone: '#e6b84a' } : { text: 'Bots: não permitidos', tone: 'var(--text-muted)' };
  if (!t.open) return { text: 'Bots: permitidos · mesa fechada', tone: 'var(--text-muted)' };
  if (!t.botsEligible) return { text: 'Bots: permitidos · valem depois de reiniciar a mesa', tone: '#e6b84a' };
  return t.botSeated ? { text: 'Bots: permitidos · 1 sentado', tone: '#5fd08a' } : { text: 'Bots: permitidos · nenhum sentado', tone: '#8fb4e8' };
}

export function SummaryBar({ sec }) {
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
export const brl = (cents) => `R$ ${Math.floor(Number(cents || 0) / 100).toLocaleString('pt-BR')},${String(Number(cents || 0) % 100).padStart(2, '0')}`;
export const centsToInput = (c) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;
export const num = (n) => Number(n || 0).toLocaleString('pt-BR');
export const WALLET_PT = { training: 'Fichas de treino', purchased: 'Fichas compradas', free: 'Gratuita' };

export const FIELD_PT = {
  name: 'Nome', chips: 'Fichas', priceCents: 'Preço', sortOrder: 'Ordem', active: 'Ativo', wallet: 'Carteira', minBuy: 'Entrada mínima', maxBuy: 'Entrada máxima',
  smallBlind: 'Small blind', bigBlind: 'Big blind', capacity: 'Lugares', mode: 'Tipo', entryWallet: 'Inscrição', entryFee: 'Valor da inscrição',
  startingChips: 'Pilha inicial', maxPlayers: 'Vagas', minPlayers: 'Mínimo de inscritos', startAt: 'Início', levelMinutes: 'Minutos por nível', status: 'Situação',
  packages_edit: 'Editar pacotes', tables_config: 'Configurar mesas', tournaments_config: 'Configurar torneios',
};
export function fmtChange(field, v) {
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

export const ACTION_LABEL = {
  package_created: 'Criou pacote', package_updated: 'Alterou pacote', package_activated: 'Ativou pacote', package_deactivated: 'Desativou pacote',
  table_created: 'Criou mesa', table_updated: 'Alterou mesa', tournament_created: 'Criou torneio', tournament_updated: 'Alterou torneio', tournament_cancelled: 'Cancelou torneio',
  permission_granted: 'Concedeu permissão a', permission_revoked: 'Retirou permissão de', prize_registered: 'Registrou prêmio', prize_paid_simulated: 'Pagou prêmio (simulado)', prize_cancelled: 'Cancelou prêmio',
  bots_enabled: 'Permitiu bots', bots_disabled: 'Desativou bots', manual_approval: 'Aprovação manual de cadastros',
  notice_published: 'Publicou aviso do lobby', notice_cleared: 'Retirou aviso do lobby', two_factor_off: 'Desligou a verificação em 2 etapas de', mail_config_saved: 'Salvou o envio de e-mail', mail_config_cleared: 'Apagou a chave de e-mail',
};
export function auditText(e) {
  const base = ACTION_LABEL[e.action] || e.action;
  if (e.detail?.changes && e.targetName) return `${base} "${e.targetName}"`;
  if (e.action === 'prize_registered') return `${base} de ${brl(e.detail?.amountCents)} para ${e.detail?.winner} (${e.detail?.place}º) em "${e.targetName}"`;
  if (e.action === 'tournament_cancelled') return `${base} "${e.targetName}"${e.detail?.refund ? ` · inscrições de ${num(e.detail.refund.fee)} fichas devolvidas` : ''}`;
  if (e.action === 'manual_approval') return `${base}: ${e.detail?.to ? 'ligada' : 'desligada'}`;
  if (e.targetName && e.targetType === 'official_table') return `${base} na mesa "${e.targetName}"`;
  return base;
}

