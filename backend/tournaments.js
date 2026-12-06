// backend/tournaments.js — torneios agendados de uma mesa (fichas virtuais, inscrição gratuita).
import crypto from 'node:crypto';
import { db } from './db.js';

const clamp = (v, min, max, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

/** Minutos antes do início em que a mesa abre para os inscritos sentarem. */
export const openMinutes = () => clamp(process.env.TOURNAMENT_OPEN_MIN, 1, 24 * 60, 15);

const view = (t, count, mine) => t && {
  id: t.id, roomId: t.room_id, name: t.name, startAt: t.start_at, minPlayers: t.min_players, maxPlayers: t.max_players,
  startingChips: t.starting_chips, smallBlind: t.small_blind, bigBlind: t.small_blind * 2, levelMinutes: t.level_minutes,
  status: t.status, cancelReason: t.cancel_reason, lobbyId: t.lobby_id, registered: count,
  spotsLeft: Math.max(0, t.max_players - count), registeredByMe: !!mine, finishedAt: t.finished_at,
};

const count = (id) => db.prepare('SELECT COUNT(*) AS n FROM tournament_entries WHERE tournament_id = ?').get(id).n;
export const getRaw = (id) => db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id);

export function list({ userId = null, roomIds = null } = {}) {
  const rows = db.prepare("SELECT * FROM tournaments WHERE status IN ('scheduled','open','running') OR finished_at > ? OR (status = 'cancelled' AND created_at > ?) ORDER BY start_at").all(Date.now() - 24 * 3600_000, Date.now() - 24 * 3600_000);
  return rows
    .filter((t) => !roomIds || roomIds.includes(t.room_id))
    .map((t) => view(t, count(t.id), userId && db.prepare('SELECT 1 FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(t.id, userId)));
}

/** Vitrine pública da Arena: só números. Sem nome da sala, nome do torneio nem de jogadores. */
export function publicList() {
  const rows = db.prepare("SELECT * FROM tournaments WHERE status IN ('scheduled','open','running') ORDER BY start_at ASC LIMIT 24").all();
  return rows.map((t) => {
    const n = count(t.id);
    return { id: t.id, startAt: t.start_at, status: t.status, startingChips: t.starting_chips, minPlayers: t.min_players, maxPlayers: t.max_players, registered: n, spotsLeft: Math.max(0, t.max_players - n) };
  });
}

export function entries(id) {
  return db.prepare('SELECT user_id AS userId, username, registered_at AS registeredAt, place FROM tournament_entries WHERE tournament_id = ? ORDER BY COALESCE(place, 999), registered_at').all(id);
}

export function normalize(b) {
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 40) return { error: 'invalid_name' };
  if (!db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(String(b.roomId || ''))) return { error: 'not_found' };
  const startAt = Math.floor(Number(b.startAt));
  if (!Number.isFinite(startAt) || startAt < Date.now() + (Number(process.env.TOURNAMENT_MIN_LEAD_MS) >= 0 ? Number(process.env.TOURNAMENT_MIN_LEAD_MS) : 60_000) || startAt > Date.now() + 60 * 86_400_000) return { error: 'invalid_start' };
  const minPlayers = clamp(b.minPlayers, 2, 10, 2);
  const maxPlayers = clamp(b.maxPlayers, minPlayers, 10, Math.max(minPlayers, 9));
  return {
    data: {
      roomId: String(b.roomId), name, startAt, minPlayers, maxPlayers,
      startingChips: clamp(b.startingChips, 100, 1_000_000, 1500),
      smallBlind: clamp(b.smallBlind, 1, 100_000, 10),
      levelMinutes: clamp(b.levelMinutes, 1, 60, 5),
    },
  };
}

export function create(d) {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO tournaments (id, room_id, name, start_at, min_players, max_players, starting_chips, small_blind, level_minutes, status, created_at)
              VALUES (?,?,?,?,?,?,?,?,?,'scheduled',?)`)
    .run(id, d.roomId, d.name, d.startAt, d.minPlayers, d.maxPlayers, d.startingChips, d.smallBlind, d.levelMinutes, Date.now());
  return id;
}

/** Só dá para editar enquanto ninguém se inscreveu e a mesa ainda não abriu. */
export function update(id, d) {
  const t = getRaw(id);
  if (!t) return { error: 'not_found' };
  if (t.status !== 'scheduled') return { error: 'tournament_started' };
  db.prepare(`UPDATE tournaments SET room_id=?, name=?, start_at=?, min_players=?, max_players=?, starting_chips=?, small_blind=?, level_minutes=? WHERE id=?`)
    .run(d.roomId, d.name, d.startAt, d.minPlayers, d.maxPlayers, d.startingChips, d.smallBlind, d.levelMinutes, id);
  return { id };
}

/** Inscrição: retorna { ok } ou { error } (tratando duplicada, lotação e prazo). */
export function register(id, user) {
  const t = getRaw(id);
  if (!t) return { error: 'not_found' };
  if (t.status === 'cancelled') return { error: 'tournament_cancelled' };
  if (!['scheduled', 'open'].includes(t.status) || Date.now() >= t.start_at) return { error: 'registration_closed' };
  try {
    db.exec('BEGIN IMMEDIATE');
    if (db.prepare('SELECT 1 FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(id, user.id)) { db.exec('ROLLBACK'); return { error: 'already_registered' }; }
    if (count(id) >= t.max_players) { db.exec('ROLLBACK'); return { error: 'tournament_full' }; }
    db.prepare('INSERT INTO tournament_entries (tournament_id, user_id, username, registered_at) VALUES (?,?,?,?)').run(id, user.id, user.username, Date.now());
    db.exec('COMMIT');
    return { ok: true };
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} return { error: 'server_error' }; }
}

export function unregister(id, userId) {
  const t = getRaw(id);
  if (!t) return { error: 'not_found' };
  if (!['scheduled', 'open'].includes(t.status) || Date.now() >= t.start_at) return { error: 'registration_closed' };
  const r = db.prepare('DELETE FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').run(id, userId);
  return Number(r.changes) === 1 ? { ok: true } : { error: 'not_registered' };
}

export const isRegistered = (id, userId) => !!db.prepare('SELECT 1 FROM tournament_entries WHERE tournament_id = ? AND user_id = ?').get(id, userId);

export const setStatus = (id, status, extra = {}) => db.prepare('UPDATE tournaments SET status = ?, cancel_reason = COALESCE(?, cancel_reason), lobby_id = COALESCE(?, lobby_id), finished_at = COALESCE(?, finished_at) WHERE id = ?')
  .run(status, extra.reason ?? null, extra.lobbyId ?? null, extra.finishedAt ?? null, id);

export function saveStandings(id, standings) {
  const up = db.prepare('UPDATE tournament_entries SET place = ? WHERE tournament_id = ? AND username = ?');
  for (const s of standings) up.run(s.place, id, s.name);
}

export const dueForOpen = (now = Date.now()) => db.prepare("SELECT * FROM tournaments WHERE status = 'scheduled' AND start_at - ? <= ?").all(openMinutes() * 60_000, now);
export const activeWithLobby = () => db.prepare("SELECT * FROM tournaments WHERE status IN ('open','running') AND lobby_id IS NOT NULL").all();
export const cancelOpen = () => db.prepare("SELECT * FROM tournaments WHERE status IN ('scheduled','open')").all();
