// backend/official.js — definições das mesas oficiais do clube (criadas pelo administrador).
import crypto from 'node:crypto';
import { db } from './db.js';

const clamp = (v, min, max, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

function row(r) {
  return r && {
    id: r.id, roomId: r.room_id, name: r.name, description: r.description, mode: r.mode,
    startingChips: r.starting_chips, smallBlind: r.small_blind, bigBlind: r.big_blind,
    hasPassword: !!r.password, startAt: r.start_at, levelMinutes: r.level_minutes,
  };
}

export const listOfficial = () => db.prepare('SELECT * FROM official_tables ORDER BY created_at').all().map(row);
export const getOfficialRaw = (id) => db.prepare('SELECT * FROM official_tables WHERE id = ?').get(id);
export const officialForRoom = (roomId) => db.prepare('SELECT id FROM official_tables WHERE room_id = ?').all(roomId).map((r) => r.id);

/** Valida e normaliza o que o painel enviou. Retorna { error } ou { data }. */
export function normalize(b) {
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 30) return { error: 'invalid_name' };
  if (!db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(String(b.roomId || ''))) return { error: 'not_found' };
  const mode = b.mode === 'tournament' ? 'tournament' : 'cash';
  const startingChips = clamp(b.startingChips, 100, 1_000_000, 1000);
  const smallBlind = clamp(b.smallBlind, 1, 100_000, 10);
  const bigBlind = Math.max(smallBlind, clamp(b.bigBlind, 1, 200_000, smallBlind * 2));
  let startAt = Number(b.startAt);
  startAt = mode === 'tournament' && Number.isFinite(startAt) && startAt > Date.now() ? Math.floor(startAt) : null;
  return {
    data: {
      roomId: String(b.roomId), name, description: String(b.description || '').trim().slice(0, 120), mode,
      startingChips, smallBlind, bigBlind, startAt, levelMinutes: clamp(b.levelMinutes, 1, 60, 5),
      password: b.password === undefined ? undefined : (String(b.password || '').slice(0, 40) || null),
    },
  };
}

export function saveOfficial(id, d) {
  if (id) {
    const cur = getOfficialRaw(id);
    if (!cur) return { error: 'not_found' };
    const password = d.password === undefined ? cur.password : d.password;
    db.prepare(`UPDATE official_tables SET room_id=?, name=?, description=?, mode=?, starting_chips=?, small_blind=?, big_blind=?, password=?, start_at=?, level_minutes=? WHERE id=?`)
      .run(d.roomId, d.name, d.description, d.mode, d.startingChips, d.smallBlind, d.bigBlind, password, d.startAt, d.levelMinutes, id);
    return { id };
  }
  const nid = crypto.randomUUID();
  db.prepare(`INSERT INTO official_tables (id, room_id, name, description, mode, starting_chips, small_blind, big_blind, password, start_at, level_minutes, created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(nid, d.roomId, d.name, d.description, d.mode, d.startingChips, d.smallBlind, d.bigBlind, d.password ?? null, d.startAt, d.levelMinutes, Date.now());
  return { id: nid };
}

export const deleteOfficial = (id) => Number(db.prepare('DELETE FROM official_tables WHERE id = ?').run(id).changes) === 1;

/** Configurações no formato que o LobbyManager espera. */
export function lobbySettings(id) {
  const r = getOfficialRaw(id);
  if (!r) return null;
  return {
    roomId: r.room_id, name: r.name, description: r.description, mode: r.mode, startingChips: r.starting_chips,
    smallBlind: r.small_blind, bigBlind: r.big_blind, password: r.password, startAt: r.start_at, levelMinutes: r.level_minutes,
  };
}
