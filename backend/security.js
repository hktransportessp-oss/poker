// backend/security.js — proteção do jogo com dinheiro: várias contas, conluio, passagem de fichas e robôs.
//
// O que faz:
//  - registra onde cada conta aparece (IP + aparelho) no login e na conexão do jogo;
//  - impede duas contas do mesmo IP ou do mesmo aparelho na mesma mesa de fichas compradas;
//  - acompanha, em cada mão das mesas pagas, quanto cada jogador perdeu para cada outro (fluxo de fichas);
//  - mede o tempo de decisão de cada jogador;
//  - abre alertas no painel (e avisa por webhook, se configurado) quando um padrão suspeito aparece.
// Nada aqui bloqueia conta sozinho: o administrador revê as mãos e decide.
import { db } from './db.js';
import { notify } from './notify.js';

const now = () => Date.now();
const DAY = 86_400_000;
const clean = (v, max = 64) => String(v ?? '').trim().slice(0, max);
const isPerson = (id) => typeof id === 'string' && id && !id.startsWith('bot-');

/** Limiares (podem ser ajustados por variável de ambiente). */
export const RULES = {
  dumpMinBB: Number(process.env.SECURITY_DUMP_MIN_BB) || 100,      // fluxo mínimo A→B, em big blinds
  dumpMinHands: Number(process.env.SECURITY_DUMP_MIN_HANDS) || 20, // mãos jogadas juntos
  dumpShare: 0.7,          // ≥ 70% de tudo o que A perdeu foi para B
  dumpOneWay: 0.2,         // B devolveu a A no máximo 20% disso
  bigFoldShare: 0.5,       // desistir depois de pôr ≥ 50% da pilha no pote
  bigFoldAlert: 3,         // 3 desistências assim em 24 h
  timingMinActions: 200,   // amostra mínima para avaliar tempo de decisão
  timingMaxCv: 0.15,       // variação baixa demais (sempre o mesmo tempo)
  timingFastMs: 700,       // decisão mais rápida que isso
  timingFastShare: 0.8,    // 80% das decisões rápidas demais
};

// ---------------------------------------------------------------- alertas

/** Abre um alerta (ou não faz nada se já existe um aberto com o mesmo `dedupe`). Devolve o id ou null. */
export function raiseAlert({ kind, severity = 'warning', dedupe, users = [], title, detail = null }) {
  const key = dedupe || `${kind}:${[...users].sort().join(',')}`;
  const open = db.prepare("SELECT id FROM security_alerts WHERE dedupe = ? AND status = 'open'").get(key);
  if (open) return null;
  const r = db.prepare('INSERT INTO security_alerts (kind, severity, dedupe, users, title, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(kind, severity, key, JSON.stringify(users), title, detail ? JSON.stringify(detail) : null, now());
  notify(`[Submundo] ${severity === 'critical' ? 'CRÍTICO' : 'Alerta'}: ${title}`).catch(() => {});
  return Number(r.lastInsertRowid);
}

const nameOf = (id) => db.prepare('SELECT username FROM users WHERE id = ?').get(id)?.username || id;

export function listAlerts({ status = 'open', limit = 100 } = {}) {
  const lim = Math.min(300, Math.max(1, Math.floor(limit) || 100));
  const rows = status === 'all'
    ? db.prepare('SELECT * FROM security_alerts ORDER BY id DESC LIMIT ?').all(lim)
    : db.prepare('SELECT * FROM security_alerts WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, lim);
  return rows.map((r) => {
    const users = JSON.parse(r.users || '[]');
    return { id: r.id, kind: r.kind, severity: r.severity, title: r.title, detail: r.detail ? JSON.parse(r.detail) : null,
      users: users.map((id) => ({ id, username: nameOf(id) })), status: r.status, createdAt: r.created_at,
      reviewedAt: r.reviewed_at, reviewedBy: r.reviewed_by, note: r.note };
  });
}

export function reviewAlert(id, status, byName, note = '') {
  if (!['reviewed', 'dismissed', 'open'].includes(status)) return { error: 'invalid_status' };
  const r = db.prepare('UPDATE security_alerts SET status = ?, reviewed_at = ?, reviewed_by = ?, note = ? WHERE id = ?')
    .run(status, now(), byName, clean(note, 300), Math.floor(Number(id)) || 0);
  return Number(r.changes) === 1 ? { ok: true } : { error: 'not_found' };
}

export const openAlertCount = () => Number(db.prepare("SELECT COUNT(*) AS n FROM security_alerts WHERE status = 'open'").get().n);

// ---------------------------------------------------------------- aparelhos e IPs

/** Registra que a conta apareceu neste IP/aparelho. Alerta se o aparelho já foi usado por outra conta. */
export function recordSeen({ userId, ip, deviceId }) {
  if (!isPerson(userId)) return;
  const i = clean(ip, 64); const d = clean(deviceId, 64);
  if (!i && !d) return;
  db.prepare(`INSERT INTO user_seen (user_id, ip, device_id, first_at, last_at, hits) VALUES (?, ?, ?, ?, ?, 1)
              ON CONFLICT(user_id, ip, device_id) DO UPDATE SET last_at = excluded.last_at, hits = hits + 1`).run(userId, i, d, now(), now());
  if (d) {
    const others = db.prepare('SELECT DISTINCT user_id FROM user_seen WHERE device_id = ? AND user_id <> ?').all(d, userId).map((r) => r.user_id);
    if (others.length) {
      const users = [userId, ...others];
      raiseAlert({ kind: 'shared_device', severity: 'warning', users, dedupe: `shared_device:${[...users].sort().join(',')}`,
        title: `Mesmo aparelho usado por ${users.length} contas: ${users.map(nameOf).join(', ')}`, detail: { deviceId: d.slice(0, 8) } });
    }
  }
}

/** Contas que já usaram o mesmo aparelho que esta (qualquer época). */
export function sharedDeviceUsers(userId) {
  return db.prepare(`SELECT DISTINCT b.user_id FROM user_seen a JOIN user_seen b ON a.device_id = b.device_id AND a.device_id <> ''
                     WHERE a.user_id = ? AND b.user_id <> ?`).all(userId, userId).map((r) => r.user_id);
}

/**
 * Pode sentar nesta mesa paga? Recusa se outro jogador sentado está no mesmo IP agora, ou se as duas contas
 * já usaram o mesmo aparelho. `seated` = [{ userId, ip, deviceId }] dos que estão sentados.
 * SECURITY_SAME_IP=allow desliga só a regra do IP (ex.: clube jogando na mesma rede, presencialmente).
 */
export function seatConflict({ userId, ip, deviceId }, seated) {
  const shared = new Set(sharedDeviceUsers(userId));
  for (const s of seated) {
    if (!s || s.userId === userId || !isPerson(s.userId)) continue;
    if (deviceId && s.deviceId && deviceId === s.deviceId) return { reason: 'same_device', with: s.userId };
    if (shared.has(s.userId)) return { reason: 'same_device', with: s.userId };
    if (process.env.SECURITY_SAME_IP !== 'allow' && ip && s.ip && ip === s.ip) return { reason: 'same_ip', with: s.userId };
  }
  return null;
}

// ---------------------------------------------------------------- fluxo de fichas (conluio e passagem de fichas)

/**
 * Fim de mão numa mesa paga. `players` = jogadores que receberam cartas: { id, start, end, totalBet, folded }.
 * Quem perdeu "pagou" a quem ganhou, na proporção do que cada vencedor ganhou.
 */
export function recordHandFlow({ players, bigBlind }) {
  const ps = players.filter((p) => isPerson(p.id) && Number.isFinite(p.start) && Number.isFinite(p.end));
  if (ps.length < 2) return;
  const t = now();
  const losers = ps.map((p) => ({ ...p, net: p.end - p.start })).filter((p) => p.net < 0);
  const winners = ps.map((p) => ({ ...p, net: p.end - p.start })).filter((p) => p.net > 0);
  const gain = winners.reduce((s, w) => s + w.net, 0);
  db.exec('BEGIN IMMEDIATE');
  try {
    const upFlow = db.prepare(`INSERT INTO pair_flow (from_user, to_user, chips, hands, updated_at) VALUES (?, ?, ?, 1, ?)
                               ON CONFLICT(from_user, to_user) DO UPDATE SET chips = chips + excluded.chips, hands = hands + 1, updated_at = excluded.updated_at`);
    const upUser = db.prepare(`INSERT INTO user_flow (user_id, lost, won, hands, big_folds, updated_at) VALUES (?, ?, ?, 1, ?, ?)
                               ON CONFLICT(user_id) DO UPDATE SET lost = lost + excluded.lost, won = won + excluded.won, hands = hands + 1, big_folds = big_folds + excluded.big_folds, updated_at = excluded.updated_at`);
    const upPair = db.prepare('INSERT INTO pair_hands (a, b, hands) VALUES (?, ?, 1) ON CONFLICT(a, b) DO UPDATE SET hands = hands + 1');
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const [a, b] = [ps[i].id, ps[j].id].sort(); upPair.run(a, b);
    }
    if (gain > 0) for (const l of losers) for (const w of winners) {
      const chips = Math.round((-l.net * w.net) / gain);
      if (chips > 0) upFlow.run(l.id, w.id, chips, t);
    }
    for (const p of ps) {
      const net = p.end - p.start;
      const bigFold = p.folded && p.start > 0 && p.totalBet >= RULES.bigFoldShare * p.start && p.start >= 20 * bigBlind ? 1 : 0;
      upUser.run(p.id, net < 0 ? -net : 0, net > 0 ? net : 0, bigFold, t);
      if (bigFold) bigFoldEvent(p.id, p.totalBet, p.start);
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; }
  for (const l of losers) for (const w of winners) checkDumping(l.id, w.id, bigBlind);
}

const bigFolds = new Map(); // userId → [timestamps] nas últimas 24 h
function bigFoldEvent(userId, bet, stack) {
  const list = (bigFolds.get(userId) || []).filter((t) => t > now() - DAY);
  list.push(now()); bigFolds.set(userId, list);
  if (list.length >= RULES.bigFoldAlert) {
    raiseAlert({ kind: 'big_folds', severity: 'warning', users: [userId], dedupe: `big_folds:${userId}`,
      title: `${nameOf(userId)} desistiu ${list.length} vezes em 24 h depois de pôr metade da pilha ou mais no pote`, detail: { lastBet: bet, lastStack: stack } });
  }
}

/** Passagem de fichas: A perde muito para B, quase só para B, e B não devolve. */
export function checkDumping(from, to, bigBlind) {
  const f = db.prepare('SELECT chips FROM pair_flow WHERE from_user = ? AND to_user = ?').get(from, to)?.chips || 0;
  if (f < RULES.dumpMinBB * bigBlind) return false;
  const back = db.prepare('SELECT chips FROM pair_flow WHERE from_user = ? AND to_user = ?').get(to, from)?.chips || 0;
  const lost = db.prepare('SELECT lost FROM user_flow WHERE user_id = ?').get(from)?.lost || 0;
  const [a, b] = [from, to].sort();
  const together = db.prepare('SELECT hands FROM pair_hands WHERE a = ? AND b = ?').get(a, b)?.hands || 0;
  if (together < RULES.dumpMinHands || lost <= 0 || f < RULES.dumpShare * lost || back > RULES.dumpOneWay * f) return false;
  raiseAlert({ kind: 'chip_dumping', severity: 'critical', users: [from, to], dedupe: `chip_dumping:${from}>${to}`,
    title: `${nameOf(from)} perdeu ${f.toLocaleString('pt-BR')} fichas para ${nameOf(to)} (${Math.round((f / lost) * 100)}% de tudo o que perdeu) em ${together} mãos juntos`,
    detail: { flow: f, back, lost, hands: together } });
  return true;
}

// ---------------------------------------------------------------- tempo de decisão

/** Uma decisão humana: ms desde o começo da vez. Avalia o padrão a cada 50 decisões. */
export function recordActionTiming(userId, ms) {
  if (!isPerson(userId) || !(ms >= 0) || ms > 120_000) return;
  const fast = ms < RULES.timingFastMs ? 1 : 0;
  db.prepare(`INSERT INTO action_timing (user_id, n, sum, sumsq, fast, updated_at) VALUES (?, 1, ?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET n = n + 1, sum = sum + excluded.sum, sumsq = sumsq + excluded.sumsq, fast = fast + excluded.fast, updated_at = excluded.updated_at`)
    .run(userId, ms, ms * ms, fast, now());
  const t = db.prepare('SELECT * FROM action_timing WHERE user_id = ?').get(userId);
  if (t.n < RULES.timingMinActions || t.n % 50 !== 0) return;
  const mean = t.sum / t.n;
  const sd = Math.sqrt(Math.max(0, t.sumsq / t.n - mean * mean));
  const cv = mean > 0 ? sd / mean : 0;
  const fastShare = t.fast / t.n;
  if (cv < RULES.timingMaxCv || fastShare > RULES.timingFastShare) {
    raiseAlert({ kind: 'bot_timing', severity: 'warning', users: [userId], dedupe: `bot_timing:${userId}`,
      title: `${nameOf(userId)} decide sempre no mesmo ritmo (${t.n} decisões, média ${(mean / 1000).toFixed(1)} s, ${Math.round(fastShare * 100)}% abaixo de ${RULES.timingFastMs} ms)`,
      detail: { n: t.n, meanMs: Math.round(mean), sdMs: Math.round(sd), cv: Number(cv.toFixed(3)), fastShare: Number(fastShare.toFixed(3)) } });
  }
}

/** Resumo de um jogador para a tela de revisão do painel. */
export function userProfile(userId) {
  const t = db.prepare('SELECT * FROM action_timing WHERE user_id = ?').get(userId);
  const mean = t && t.n ? t.sum / t.n : null;
  return {
    username: nameOf(userId),
    seen: db.prepare('SELECT ip, device_id AS deviceId, first_at AS firstAt, last_at AS lastAt, hits FROM user_seen WHERE user_id = ? ORDER BY last_at DESC LIMIT 20').all(userId)
      .map((r) => ({ ...r, deviceId: r.deviceId ? `${r.deviceId.slice(0, 8)}…` : '' })),
    sharedDevice: sharedDeviceUsers(userId).map((id) => ({ id, username: nameOf(id) })),
    flow: db.prepare('SELECT * FROM user_flow WHERE user_id = ?').get(userId) || null,
    topLossesTo: db.prepare('SELECT to_user AS id, chips, hands FROM pair_flow WHERE from_user = ? ORDER BY chips DESC LIMIT 5').all(userId).map((r) => ({ ...r, username: nameOf(r.id) })),
    topWinsFrom: db.prepare('SELECT from_user AS id, chips, hands FROM pair_flow WHERE to_user = ? ORDER BY chips DESC LIMIT 5').all(userId).map((r) => ({ ...r, username: nameOf(r.id) })),
    timing: t ? { n: t.n, meanMs: Math.round(mean), fastShare: Number((t.fast / t.n).toFixed(3)) } : null,
  };
}
