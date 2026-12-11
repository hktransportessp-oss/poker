// backend/rg.js — jogo responsável: limites escolhidos pelo jogador, pausa e autoexclusão.
//
// Regras:
//  - limites de compra (dia/semana/mês, em centavos), de perda por dia nas mesas pagas (fichas), de tempo por sessão
//    e intervalo do lembrete de tempo de jogo;
//  - DIMINUIR um limite (ou criar um que não existia) vale na hora; AUMENTAR ou tirar só vale 24 h depois;
//  - pausa (1, 7 ou 30 dias) e autoexclusão (6 meses, 1 ano ou permanente) não podem ser desfeitas pelo jogador;
//    durante elas a conta não compra fichas, não senta em mesa nem se inscreve em torneio (pode ver a carteira);
//  - o administrador vê quem está em pausa ou autoexcluído, mas também não encurta o prazo pelo painel.
import { db } from './db.js';

const now = () => Date.now();
const DAY = 86_400_000;
const LIMIT_KEYS = { buyDayCents: 'buy_day_cents', buyWeekCents: 'buy_week_cents', buyMonthCents: 'buy_month_cents',
  lossDayChips: 'loss_day_chips', sessionMinutes: 'session_minutes', realityMinutes: 'reality_minutes' };
const MAX = { buy_day_cents: 100_000_000, buy_week_cents: 100_000_000, buy_month_cents: 100_000_000, loss_day_chips: 1_000_000_000, session_minutes: 24 * 60, reality_minutes: 240 };
export const PAUSES = { '1d': DAY, '7d': 7 * DAY, '30d': 30 * DAY };
export const EXCLUSIONS = { '6m': 182 * DAY, '1y': 365 * DAY, permanent: null };
export const DEFAULT_REALITY_MINUTES = 60;

/** Início do dia, da semana (segunda) e do mês no horário de Brasília. */
function periodStart(kind, t = now()) {
  const br = new Date(t - 3 * 3600_000);
  const d = Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), kind === 'month' ? 1 : br.getUTCDate());
  let start = d;
  if (kind === 'week') start = d - ((br.getUTCDay() + 6) % 7) * DAY;
  return start + 3 * 3600_000;
}

function row(userId) {
  let r = db.prepare('SELECT * FROM rg_limits WHERE user_id = ?').get(userId);
  // aumento pedido há mais de 24 h: aplica agora
  if (r?.pending && r.pending_at && now() - r.pending_at >= DAY) {
    const p = JSON.parse(r.pending);
    const sets = Object.keys(p).filter((k) => Object.values(LIMIT_KEYS).includes(k));
    if (sets.length) db.prepare(`UPDATE rg_limits SET ${sets.map((k) => `${k} = ?`).join(', ')}, pending = NULL, pending_at = NULL, updated_at = ? WHERE user_id = ?`).run(...sets.map((k) => p[k]), now(), userId);
    else db.prepare('UPDATE rg_limits SET pending = NULL, pending_at = NULL WHERE user_id = ?').run(userId);
    r = db.prepare('SELECT * FROM rg_limits WHERE user_id = ?').get(userId);
  }
  return r || null;
}

export function activeBlock(userId) {
  const b = db.prepare('SELECT * FROM rg_blocks WHERE user_id = ? AND (until IS NULL OR until > ?) ORDER BY (until IS NULL) DESC, until DESC LIMIT 1').get(userId, now());
  return b ? { kind: b.kind, until: b.until, since: b.created_at } : null;
}

/** Situação completa para a tela do jogador. */
export function status(userId) {
  const r = row(userId);
  const limits = {};
  for (const [k, col] of Object.entries(LIMIT_KEYS)) limits[k] = r?.[col] ?? null;
  const pending = r?.pending ? Object.fromEntries(Object.entries(JSON.parse(r.pending)).map(([col, v]) => [Object.keys(LIMIT_KEYS).find((k) => LIMIT_KEYS[k] === col), v])) : null;
  return {
    limits, pending, pendingAt: r?.pending_at ?? null, pendingAppliesAt: r?.pending_at ? r.pending_at + DAY : null,
    block: activeBlock(userId),
    usage: { buyDayCents: bought(userId, 'day'), buyWeekCents: bought(userId, 'week'), buyMonthCents: bought(userId, 'month'), lossDayChips: lostToday(userId) },
    realityMinutes: r?.reality_minutes ?? DEFAULT_REALITY_MINUTES,
  };
}

/**
 * Altera limites. `patch` = { buyDayCents, ... } com número (limite) ou null (sem limite).
 * Menor que o atual (ou novo) → na hora. Maior ou retirado → fica pendente 24 h.
 */
export function setLimits(userId, patch = {}) {
  const r = row(userId);
  const immediate = {}; const later = {};
  for (const [k, col] of Object.entries(LIMIT_KEYS)) {
    if (!(k in patch)) continue;
    let v = patch[k];
    if (v === '' || v === undefined) v = null;
    if (v !== null) {
      v = Math.floor(Number(v));
      if (!Number.isFinite(v) || v < 1 || v > MAX[col]) return { error: 'invalid_limit', field: k };
    }
    const cur = r?.[col] ?? null;
    if (v === cur) continue;
    // lembrete de tempo é só um aviso: muda na hora nos dois sentidos
    const tighter = col === 'reality_minutes' || (v !== null && (cur === null || v < cur));
    (tighter ? immediate : later)[col] = v;
  }
  db.prepare('INSERT OR IGNORE INTO rg_limits (user_id, updated_at) VALUES (?, ?)').run(userId, now());
  const sets = Object.keys(immediate);
  if (sets.length) db.prepare(`UPDATE rg_limits SET ${sets.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE user_id = ?`).run(...sets.map((c) => immediate[c]), now(), userId);
  // pendências: um campo apertado agora cancela o aumento pendente dele; aumentos novos entram com novo prazo de 24 h
  const pend = r?.pending ? JSON.parse(r.pending) : {};
  for (const c of sets) delete pend[c];
  const hasLater = Object.keys(later).length > 0;
  Object.assign(pend, later);
  const keep = Object.keys(pend).length > 0;
  db.prepare('UPDATE rg_limits SET pending = ?, pending_at = ? WHERE user_id = ?')
    .run(keep ? JSON.stringify(pend) : null, keep ? (hasLater ? now() : r?.pending_at ?? now()) : null, userId);
  return { ok: true, status: status(userId) };
}

/** Pausa ou autoexclusão. Não pode ser encurtada; uma nova só vale se for mais longa que a atual. */
export function block(userId, kind, period) {
  const table = kind === 'pause' ? PAUSES : kind === 'exclusion' ? EXCLUSIONS : null;
  if (!table || !(period in table)) return { error: 'invalid_period' };
  const len = table[period];
  const until = len === null ? null : now() + len;
  const cur = activeBlock(userId);
  if (cur && (cur.until === null || (until !== null && until <= cur.until))) return { error: 'already_blocked', block: cur };
  db.prepare('INSERT INTO rg_blocks (user_id, kind, until, created_at) VALUES (?, ?, ?, ?)').run(userId, kind, until, now());
  return { ok: true, block: activeBlock(userId) };
}

// ---------------------------------------------------------------- uso e conferências

/** Valor comprado (centavos) no período: cobranças pagas, creditadas ou ainda aguardando pagamento. */
function bought(userId, kind) {
  return Number(db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS s FROM payments WHERE user_id = ? AND status IN ('pending','paid','credited') AND created_at >= ?")
    .get(userId, periodStart(kind)).s) || 0;
}

/** Perda de hoje nas mesas pagas: entradas − saídas do dia (o que ainda está na mesa conta como perdido, por segurança). */
export function lostToday(userId) {
  const since = periodStart('day');
  const rows = db.prepare("SELECT kind, chips FROM purchased_statement WHERE user_id = ? AND created_at >= ? AND status <> 'failed' AND kind IN ('buy_in','cash_out','cardgame_entry','cardgame_prize','cardgame_refund')").all(userId, since);
  const net = rows.reduce((s, r) => s + r.chips, 0); // entradas negativas; saídas, prêmios e devoluções positivos
  return Math.max(0, -net);
}

const fmtUntil = (b) => (b.until === null ? 'sem data para acabar' : `até ${new Date(b.until).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}`);
export function blockMessage(b) {
  return b.kind === 'exclusion'
    ? `Sua conta está autoexcluída (${fmtUntil(b)}). Você ainda pode ver a carteira, mas não pode jogar nem comprar fichas.`
    : `Sua conta está em pausa (${fmtUntil(b)}). Você ainda pode ver a carteira, mas não pode jogar nem comprar fichas.`;
}

/** Pode jogar (sentar, se inscrever)? */
export function canPlay(userId) {
  const b = activeBlock(userId);
  return b ? { error: 'rg_blocked', message: blockMessage(b), block: b } : { ok: true };
}

/** Pode comprar este valor? Respeita pausa e limites de compra. */
export function canBuy(userId, cents) {
  const p = canPlay(userId);
  if (p.error) return p;
  const r = row(userId);
  for (const [kind, col, label] of [['day', 'buy_day_cents', 'diário'], ['week', 'buy_week_cents', 'semanal'], ['month', 'buy_month_cents', 'mensal']]) {
    const lim = r?.[col];
    if (lim == null) continue;
    const used = bought(userId, kind);
    if (used + cents > lim) {
      return { error: 'rg_buy_limit', message: `Esta compra passa do seu limite ${label} de compras (${(lim / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}; já usado: ${(used / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).` };
    }
  }
  return { ok: true };
}

/** Pode entrar numa mesa paga com esta entrada? Respeita pausa e o limite de perda do dia. */
export function canBuyIn(userId, amount) {
  const p = canPlay(userId);
  if (p.error) return p;
  const lim = row(userId)?.loss_day_chips;
  if (lim != null) {
    const lost = lostToday(userId);
    if (lost + amount > lim) return { error: 'rg_loss_limit', message: `Esta entrada passa do seu limite de perda de hoje (${lim.toLocaleString('pt-BR')} fichas; perdido hoje: ${lost.toLocaleString('pt-BR')}).` };
  }
  return { ok: true };
}

/** Limite de tempo por sessão: minutos desde a conexão. */
export function sessionExceeded(userId, connectedAt) {
  const lim = row(userId)?.session_minutes;
  if (lim == null || !connectedAt) return null;
  const mins = Math.floor((now() - connectedAt) / 60_000);
  return mins >= lim ? { error: 'rg_session_limit', message: `Você chegou ao seu limite de ${lim} minutos por sessão. Faça uma pausa e volte depois.` } : null;
}

/** Lista do painel: contas em pausa ou autoexclusão agora. */
export function activeBlocks() {
  const rows = db.prepare(`SELECT b.user_id AS userId, u.username, b.kind, b.until, b.created_at AS since FROM rg_blocks b JOIN users u ON u.id = b.user_id
                     WHERE b.until IS NULL OR b.until > ? ORDER BY b.created_at DESC`).all(now());
  // Uma linha por jogador: a que acaba por último (sem data = para sempre), com a data do primeiro pedido.
  const by = new Map();
  for (const r of rows) {
    const c = by.get(r.userId);
    if (!c) { by.set(r.userId, { ...r }); continue; }
    if (c.until !== null && (r.until === null || r.until > c.until)) Object.assign(c, { kind: r.kind, until: r.until });
    c.since = Math.min(c.since, r.since);
  }
  return [...by.values()];
}
