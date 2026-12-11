// backend/cardgames/manager.js — salas de Truco Paulista 2×2, Truco Mineiro 2×2 e Pife 1×1.
//
// Cada mesa (card_tables) define modalidade, carteira, entrada e taxa. Quem entra cai na partida em espera daquela mesa
// (ou numa nova); com todos os lugares pagos, a partida começa. Partidas vivem na memória; dinheiro e estado da partida
// vivem no SQLite (escrow.js). O servidor confere cada jogada; cada jogador recebe só o que pode ver (viewFor).
import crypto from 'node:crypto';
import { db } from '../db.js';
import * as escrow from './escrow.js';
import * as Truco from './truco/engine.js';
import * as Pife from './pife/engine.js';
import * as purchased from '../purchased/purchasedWallet.js';
import * as kyc from '../kyc.js';
import * as rg from '../rg.js';
import * as security from '../security.js';

export const TIMERS = {
  trucoTurn: 30_000, trucoRaise: 20_000, trucoDecide: 30_000, trucoNextHand: 3_000,
  pifeDraw: 30_000, pifeDiscard: 60_000, offlineForfeit: 120_000,
};
const isTruco = (g) => g === 'truco_paulista' || g === 'truco_mineiro';
const variantOf = (g) => (g === 'truco_mineiro' ? 'mineiro' : 'paulista');
const now = () => Date.now();
const ERR = {
  not_your_turn: 'Não é a sua vez.', not_playing: 'Agora não dá para jogar.', answer_first: 'Responda o pedido de truco primeiro.',
  card_not_in_hand: 'Essa carta não está na sua mão.', cover_not_allowed: 'Carta coberta não vale na primeira vaza.',
  truco_blocked: 'Nesta mão não se pede truco.', not_your_raise: 'Só a dupla que aceitou o último pedido pode aumentar.',
  max_value: 'A mão já está no valor máximo.', no_raise: 'Não há pedido para responder.', not_your_team: 'Essa decisão é da outra dupla.',
  not_deciding: 'Não há decisão pendente.', already_voted: 'Você já decidiu.', invalid_choice: 'Escolha inválida.', invalid_answer: 'Resposta inválida.',
  already_drew: 'Você já comprou nesta vez.', draw_first: 'Compre uma carta primeiro.', discard_empty: 'O descarte está vazio.',
  cannot_discard_taken: 'Não pode descartar a carta que acabou de pegar do descarte.', no_groups: 'Monte os jogos para bater.',
  invalid_group: 'Um dos jogos não vale (trinca de 3 naipes diferentes ou sequência do mesmo naipe).', card_reused: 'A mesma carta não pode estar em dois jogos.',
  cards_left_over: 'Para bater, todas as cartas precisam estar em jogos (10 sem descarte ou 9 descartando uma).', over: 'A partida já terminou.',
  invalid_source: 'Compra inválida.', no_cards: 'Não há cartas para comprar.', invalid_group_input: 'Jogos inválidos.',
};

let send = () => {};
let peers = () => [];
const matches = new Map(); // id → partida viva
const byUser = new Map(); // userId → matchId (partida em espera ou em jogo)

/** deps.send(userId, msg) envia a todas as conexões do jogador; deps.peers(userId) → { userId, ip, deviceId } das conexões. */
export function init(deps = {}) {
  send = deps.send || send;
  peers = deps.peers || peers;
  const rec = escrow.recoverAtBoot();
  const tick = setInterval(checkOffline, 5_000); tick.unref?.();
  return rec;
}

// ---------------------------------------------------------------- mesas

export function listTables({ includeInactive = false } = {}) {
  const rows = db.prepare('SELECT * FROM card_tables ORDER BY game, sort, entry').all();
  const purchasedOn = purchased.enabled();
  return rows.filter((t) => includeInactive || (t.active && (t.wallet === 'training' || purchasedOn))).map((t) => {
    const seats = escrow.SEATS[t.game];
    const { fee, net } = escrow.prizeSplit({ entry: t.entry, seats, feePct: t.fee_pct, winners: [] });
    const waiting = [...matches.values()].find((m) => m.tableId === t.id && m.status === 'waiting');
    return {
      id: t.id, game: t.game, gameName: escrow.GAME_NAMES[t.game], wallet: t.wallet, name: t.name, entry: t.entry, feePct: t.fee_pct,
      seats, pot: t.entry * seats, fee, prize: net, prizeEach: isTruco(t.game) ? Math.floor(net / 2) : net, active: !!t.active,
      waiting: waiting ? waiting.players.length : 0,
    };
  });
}

// ---------------------------------------------------------------- entrar e sair

const err = (code, message, extra = {}) => ({ error: code, message: message || ERR[code] || code, ...extra });

export async function join(client, tableId, walletHint) {
  const userId = client?.userId;
  if (!userId || String(userId).startsWith('bot-')) return err('humans_only', 'Somente jogadores com conta entram nestas mesas.');
  const t = db.prepare('SELECT * FROM card_tables WHERE id = ?').get(String(tableId || ''));
  if (!t || !t.active) return err('table_closed', 'Mesa pausada ou inexistente.');
  if (walletHint !== undefined && walletHint !== t.wallet) {
    return err('wrong_wallet', t.wallet === 'purchased'
      ? 'Esta mesa usa fichas compradas. As fichas de treino não podem ser usadas aqui.'
      : 'Esta mesa usa fichas de treino. As fichas compradas não podem ser usadas aqui.');
  }
  const current = byUser.get(userId);
  if (current && matches.get(current)) return err('already_playing', 'Você já está em uma partida de cartas.', { matchId: current });
  if (t.wallet === 'purchased') {
    if (!purchased.enabled()) return err('purchased_off', 'As fichas compradas estão desligadas neste servidor.');
    const ready = kyc.moneyReady(userId);
    if (ready.error) return err(ready.error, ready.message);
    const lossOk = rg.canBuyIn(userId, t.entry);
    if (lossOk.error) return err(lossOk.error, lossOk.message);
  } else {
    const p = rg.canPlay(userId);
    if (p.error) return err(p.error, p.message);
  }
  // partida em espera desta mesa (sem conflito de IP/aparelho nas pagas) ou uma nova
  let m = [...matches.values()].find((x) => x.tableId === t.id && x.status === 'waiting' && x.players.length + x.joining.size < x.seats
    && (t.wallet !== 'purchased' || !security.seatConflict({ userId, ip: client.ip, deviceId: client.deviceId }, x.players.flatMap((p) => peers(p.userId)))));
  if (!m) {
    if (t.wallet === 'purchased') {
      const busy = [...matches.values()].find((x) => x.tableId === t.id && x.status === 'waiting');
      const conflict = busy && security.seatConflict({ userId, ip: client.ip, deviceId: client.deviceId }, busy.players.flatMap((p) => peers(p.userId)));
      if (conflict) {
        security.raiseAlert({ kind: 'seat_conflict', severity: 'warning', users: [userId, conflict.with], dedupe: `seat_conflict:${[userId, conflict.with].sort().join(',')}`,
          title: `Tentativa de entrar na mesma partida paga de ${escrow.GAME_NAMES[t.game]} ${conflict.reason === 'same_ip' ? 'pelo mesmo IP' : 'pelo mesmo aparelho'} (${client.name})`, detail: { table: t.name } });
      }
    }
    m = createMatch(t);
  }
  const seat = freeSeat(m);
  m.joining.set(userId, seat); byUser.set(userId, m.id);
  let r;
  try { r = await escrow.reserve(m.id, userId, seat); } catch (e) { r = err('wallet_error', 'Não foi possível concluir a entrada agora. Nenhuma ficha foi perdida.'); console.error('[cartas] reserve:', e); }
  m.joining.delete(userId);
  if (r.error) {
    if (byUser.get(userId) === m.id) byUser.delete(userId);
    if (!m.players.length && !m.joining.size && m.status === 'waiting') dropEmpty(m);
    return r;
  }
  if (m.status !== 'waiting') { escrow.refundEntry(m.id, userId, 'match_closed'); byUser.delete(userId); return err('match_closed', 'A partida foi encerrada. A entrada volta para você.'); }
  m.players.push({ userId, name: String(client.name || 'Jogador').slice(0, 24), seat, joinedAt: now(), online: true, offlineSince: null });
  m.players.sort((a, b) => a.seat - b.seat);
  if (m.players.length === m.seats) start(m); else broadcast(m);
  return { ok: true, matchId: m.id };
}

function freeSeat(m) {
  const used = new Set([...m.players.map((p) => p.seat), ...m.joining.values()]);
  for (let s = 0; s < m.seats; s++) if (!used.has(s)) return s;
  return m.players.length;
}

function createMatch(t) {
  const id = 'cm' + crypto.randomBytes(9).toString('hex');
  const seats = escrow.SEATS[t.game];
  db.prepare("INSERT INTO card_matches (id, table_id, game, wallet, entry, fee_pct, seats, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?)")
    .run(id, t.id, t.game, t.wallet, t.entry, t.fee_pct, seats, now());
  const m = { id, tableId: t.id, tableName: t.name, game: t.game, wallet: t.wallet, entry: t.entry, feePct: t.fee_pct, seats, status: 'waiting', players: [], joining: new Map(), engine: null, timer: null, deadline: null, events: [] };
  matches.set(id, m);
  return m;
}

function dropEmpty(m) {
  escrow.cancelMatch(m.id, 'empty');
  matches.delete(m.id);
}

/** Sair: na espera devolve a entrada; em jogo é desistência (W.O.), a outra dupla/jogador vence. */
export function leave(userId) {
  const id = byUser.get(userId);
  const m = id && matches.get(id);
  if (!m) return err('not_in_match', 'Você não está em uma partida de cartas.');
  const p = m.players.find((x) => x.userId === userId);
  if (m.status === 'waiting') {
    if (p) m.players = m.players.filter((x) => x !== p);
    escrow.refundEntry(m.id, userId, 'left_waiting');
    byUser.delete(userId);
    if (!m.players.length && !m.joining.size) dropEmpty(m); else broadcast(m);
    return { ok: true, refunded: true };
  }
  if (m.status === 'running' && p) {
    const engine = m.engine;
    if (isTruco(m.game)) Truco.forfeit(engine, p.seat); else Pife.forfeit(engine, p.seat);
    m.events.push({ at: now(), text: `${p.name} saiu da partida (W.O.).` });
    afterAction(m);
    return { ok: true, forfeit: true };
  }
  return err('not_in_match');
}

// ---------------------------------------------------------------- jogo

function start(m) {
  if (!escrow.markRunning(m.id)) { escrow.cancelMatch(m.id, 'start_failed'); finishLocal(m); return; }
  m.status = 'running';
  const players = m.players.map((p) => p.userId);
  m.engine = isTruco(m.game)
    ? Truco.createTruco({ variant: variantOf(m.game), players, firstDealer: crypto.randomInt(4) })
    : Pife.createPife({ players, first: crypto.randomInt(2) });
  m.events.push({ at: now(), text: 'Partida começou.' });
  schedule(m);
  broadcast(m);
}

const seatOf = (m, userId) => m.players.find((p) => p.userId === userId)?.seat;

/** Ação de um jogador. type: play | truco | respond | decide | draw | discard | knock */
export function act(userId, type, msg = {}) {
  const id = byUser.get(userId);
  const m = id && matches.get(id);
  if (!m || m.status !== 'running') return err('not_playing');
  const seat = seatOf(m, userId);
  const g = m.engine;
  let r;
  if (isTruco(m.game)) {
    if (type === 'play') r = Truco.play(g, seat, String(msg.cardId || ''), !!msg.covered);
    else if (type === 'truco') r = Truco.askRaise(g, seat);
    else if (type === 'respond') r = Truco.respond(g, seat, String(msg.answer || ''));
    else if (type === 'decide') r = Truco.decide(g, seat, String(msg.choice || ''));
    else return err('invalid_answer', 'Ação inválida.');
  } else {
    if (type === 'draw') r = Pife.draw(g, seat, String(msg.from || ''));
    else if (type === 'discard') r = Pife.discard(g, seat, String(msg.cardId || ''));
    else if (type === 'knock') {
      const groups = Array.isArray(msg.groups) && msg.groups.length <= 10 && msg.groups.every((x) => Array.isArray(x) && x.length <= 13)
        ? msg.groups.map((x) => x.map(String)) : null;
      if (!groups) return err('invalid_group_input');
      r = Pife.knock(g, seat, groups, msg.discardId ? String(msg.discardId) : null);
    } else if (type === 'suggest') return { ok: true, suggestion: g.turn === seat && g.phase === 'discard' ? Pife.findKnock(g.hands[seat]) : null };
    else return err('invalid_answer', 'Ação inválida.');
  }
  if (r.error) return err(r.error);
  logAction(m, seat, type, r, msg);
  afterAction(m);
  return { ok: true };
}

function logAction(m, seat, type, r) {
  const name = m.players.find((p) => p.seat === seat)?.name || '?';
  const g = m.engine;
  let text = null;
  if (type === 'truco') text = `${name} pediu ${r.name || 'truco'}!`;
  else if (type === 'respond') text = r.to ? `${name} aumentou para ${r.name}!` : `${name} respondeu.`;
  else if (type === 'decide') text = `${name} decidiu.`;
  else if (type === 'knock') text = `${name} bateu!`;
  if (r.handOver && g.hand?.result) {
    const res = g.hand.result;
    text = (text ? text + ' ' : '') + (res.winTeam === null ? 'Mão empatada: ninguém pontua.' : `Dupla ${res.winTeam === 0 ? 'A' : 'B'} fez ${res.points === 'match' ? 'a partida' : `${res.points} ${m.game === 'truco_mineiro' ? 'tentos' : res.points === 1 ? 'ponto' : 'pontos'}`}.`);
  }
  if (text) { m.events.push({ at: now(), text }); if (m.events.length > 30) m.events.shift(); }
}

function afterAction(m) {
  const g = m.engine;
  if (isTruco(m.game)) {
    if (g.phase === 'matchOver') return endMatch(m);
    if (g.phase === 'handOver') {
      clearTimeout(m.timer);
      m.deadline = now() + TIMERS.trucoNextHand;
      broadcast(m);
      m.timer = setTimeout(() => { if (m.status !== 'running') return; Truco.startHand(g); schedule(m); broadcast(m); }, TIMERS.trucoNextHand);
      m.timer.unref?.();
      return;
    }
  } else if (g.phase === 'over') return endMatch(m);
  schedule(m);
  broadcast(m);
}

function schedule(m) {
  clearTimeout(m.timer);
  const g = m.engine;
  let ms;
  if (isTruco(m.game)) ms = g.phase === 'raise' ? TIMERS.trucoRaise : g.phase === 'decide' ? TIMERS.trucoDecide : TIMERS.trucoTurn;
  else ms = g.phase === 'draw' ? TIMERS.pifeDraw : TIMERS.pifeDiscard;
  m.deadline = now() + ms;
  m.timer = setTimeout(() => {
    if (m.status !== 'running') return;
    const r = isTruco(m.game) ? Truco.autoAct(g) : Pife.autoAct(g);
    if (r?.res?.ok) { logAction(m, r.seat, 'auto', r.res); afterAction(m); }
  }, ms);
  m.timer.unref?.();
}

function endMatch(m) {
  clearTimeout(m.timer); m.timer = null; m.deadline = null;
  const g = m.engine;
  let winners = []; let summary;
  if (isTruco(m.game)) {
    winners = m.players.filter((p) => p.seat % 2 === g.winnerTeam).map((p) => p.userId);
    summary = { game: m.game, score: g.score, winnerTeam: g.winnerTeam, hands: g.handNumber };
  } else if (g.ended === 'draw_limit') {
    escrow.cancelMatch(m.id, 'draw_limit');
    m.status = 'cancelled'; m.cancelReason = 'draw_limit';
    m.events.push({ at: now(), text: 'Limite de rodadas: partida empatada, entradas devolvidas.' });
    broadcast(m); finishLocal(m);
    return;
  } else {
    winners = [m.players.find((p) => p.seat === g.winner).userId];
    summary = { game: m.game, winnerSeat: g.winner, ended: g.ended, knock: g.knock };
  }
  escrow.finish(m.id, winners, summary);
  m.status = 'settled';
  m.prizes = Object.fromEntries(db.prepare('SELECT user_id, prize FROM card_match_entries WHERE match_id = ?').all(m.id).map((r) => [r.user_id, r.prize]));
  broadcast(m);
  finishLocal(m);
}

function finishLocal(m) {
  for (const p of m.players) if (byUser.get(p.userId) === m.id) byUser.delete(p.userId);
  setTimeout(() => matches.delete(m.id), 10 * 60_000).unref?.(); // quem reconectar ainda vê o resultado por 10 min
}

// ---------------------------------------------------------------- conexão

export function setOnline(userId, online) {
  const id = byUser.get(userId);
  const m = id && matches.get(id);
  const p = m?.players.find((x) => x.userId === userId);
  if (!p) return;
  p.online = online; p.offlineSince = online ? null : (p.offlineSince || now());
  broadcast(m);
}

function checkOffline() {
  for (const m of matches.values()) {
    if (m.status === 'waiting') {
      // na espera, quem caiu há mais de 2 min sai e recebe a entrada de volta
      for (const p of [...m.players]) if (!p.online && p.offlineSince && now() - p.offlineSince > TIMERS.offlineForfeit) leave(p.userId);
    } else if (m.status === 'running') {
      const p = m.players.find((x) => !x.online && x.offlineSince && now() - x.offlineSince > TIMERS.offlineForfeit);
      if (p) leave(p.userId);
    }
  }
}

/** Partida em espera ou em jogo do jogador (volta automática ao reconectar e botão no salão). */
export function currentMatchOf(userId) {
  const id = byUser.get(userId);
  return id && matches.get(id) ? id : null;
}
/** Inclui partidas recém-encerradas (resultado visível por 10 min). */
function recentMatchOf(userId) {
  const id = currentMatchOf(userId);
  if (id) return id;
  for (const m of matches.values()) if (m.players.some((p) => p.userId === userId)) return m.id;
  return null;
}

export function resync(userId, matchId) {
  const id = matchId && matches.get(matchId)?.players.some((p) => p.userId === userId) ? matchId : recentMatchOf(userId);
  const m = id && matches.get(id);
  if (!m) return err('not_in_match', 'Partida não encontrada.');
  setOnline(userId, true);
  send(userId, { type: 'cg:state', state: viewFor(m, userId) });
  return { ok: true, matchId: m.id };
}

// ---------------------------------------------------------------- o que cada um vê

export function viewFor(m, userId) {
  const seat = seatOf(m, userId);
  const base = {
    matchId: m.id, game: m.game, gameName: escrow.GAME_NAMES[m.game], tableName: m.tableName, wallet: m.wallet, entry: m.entry, feePct: m.feePct,
    seats: m.seats, status: m.status, mySeat: seat ?? null, deadline: m.deadline, now: now(), cancelReason: m.cancelReason || null,
    players: m.players.map((p) => ({ seat: p.seat, name: p.name, online: p.online, me: p.userId === userId, team: isTruco(m.game) ? p.seat % 2 : null })),
    events: m.events.slice(-12), prizes: m.status === 'settled' ? { mine: m.prizes?.[userId] || 0 } : null,
    split: escrow.prizeSplit({ entry: m.entry, seats: m.seats, feePct: m.feePct, winners: [] }),
  };
  delete base.split.prizes;
  if (!m.engine) return { ...base, table: null };
  const table = isTruco(m.game) ? Truco.viewFor(m.engine, seat ?? null) : Pife.viewFor(m.engine, seat ?? null);
  return { ...base, table };
}

function broadcast(m) {
  for (const p of m.players) send(p.userId, { type: 'cg:state', state: viewFor(m, p.userId) });
}

// ---------------------------------------------------------------- painel e testes

export function liveSummary() {
  return [...matches.values()].map((m) => ({ id: m.id, game: m.game, wallet: m.wallet, tableName: m.tableName, status: m.status, players: m.players.map((p) => p.name) }));
}
export const _matches = matches;
export const _byUser = byUser;
/** Testes: limpa a memória (simula reinício do processo). */
export function _resetMemory() { for (const m of matches.values()) clearTimeout(m.timer); matches.clear(); byUser.clear(); }
