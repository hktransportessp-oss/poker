// backend/rooms.js — salas fixas e lista de jogadores liberados em cada uma
import crypto from 'node:crypto';
import { db } from './db.js';

export function listRooms() {
  return db.prepare(`
    SELECT r.id, r.name, r.description, r.created_at,
           (SELECT COUNT(*) FROM room_members m WHERE m.room_id = r.id) AS members
    FROM rooms r ORDER BY r.created_at`).all();
}

export function getRoom(roomId) {
  return db.prepare('SELECT id, name, description FROM rooms WHERE id = ?').get(roomId) || null;
}

/** Salas que um usuário pode ver. O admin vê todas. */
export function roomsForUser(userId, isAdmin) {
  if (isAdmin) return db.prepare('SELECT id, name, description FROM rooms ORDER BY created_at').all();
  return db.prepare(`
    SELECT r.id, r.name, r.description FROM rooms r
    JOIN room_members m ON m.room_id = r.id
    WHERE m.user_id = ? ORDER BY r.created_at`).all(userId);
}

export function canAccess(userId, isAdmin, roomId) {
  if (!roomId || typeof roomId !== 'string') return false;
  if (!getRoom(roomId)) return false;
  if (isAdmin) return true;
  return !!db.prepare('SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?').get(roomId, userId);
}

function cleanName(v) { return String(v ?? '').trim().replace(/\s+/g, ' '); }

export function createRoom(name, description = '') {
  name = cleanName(name); description = String(description ?? '').trim().slice(0, 120);
  if (name.length < 2 || name.length > 30) return { error: 'invalid_name' };
  if (db.prepare('SELECT 1 FROM rooms WHERE name = ?').get(name)) return { error: 'name_taken' };
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO rooms (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(id, name, description, Date.now());
  return { room: { id, name, description } };
}

export function updateRoom(roomId, name, description = '') {
  if (!getRoom(roomId)) return { error: 'not_found' };
  name = cleanName(name); description = String(description ?? '').trim().slice(0, 120);
  if (name.length < 2 || name.length > 30) return { error: 'invalid_name' };
  const dup = db.prepare('SELECT id FROM rooms WHERE name = ?').get(name);
  if (dup && dup.id !== roomId) return { error: 'name_taken' };
  db.prepare('UPDATE rooms SET name = ?, description = ? WHERE id = ?').run(name, description, roomId);
  return { room: { id: roomId, name, description } };
}

export function deleteRoom(roomId) {
  if (!getRoom(roomId)) return { error: 'not_found' };
  db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
  return { ok: true };
}

export function roomMemberIds(roomId) {
  return db.prepare('SELECT user_id FROM room_members WHERE room_id = ?').all(roomId).map((r) => r.user_id);
}

export function addMember(roomId, userId) {
  if (!getRoom(roomId)) return { error: 'not_found' };
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) return { error: 'user_not_found' };
  db.prepare('INSERT OR IGNORE INTO room_members (room_id, user_id, added_at) VALUES (?, ?, ?)').run(roomId, userId, Date.now());
  return { ok: true };
}

/** Coloca todos os jogadores aprovados na sala (sem duplicar). Retorna quantos entraram agora. */
export function addAllApproved(roomId) {
  if (!getRoom(roomId)) return 0;
  const r = db.prepare(`INSERT OR IGNORE INTO room_members (room_id, user_id, added_at)
                        SELECT ?, id, ? FROM users WHERE status = 'approved'`).run(roomId, Date.now());
  return Number(r.changes) || 0;
}

export function removeMember(roomId, userId) {
  db.prepare('DELETE FROM room_members WHERE room_id = ? AND user_id = ?').run(roomId, userId);
  return { ok: true };
}

export function memberRoomIds(userId) {
  return db.prepare('SELECT room_id FROM room_members WHERE user_id = ?').all(userId).map((r) => r.room_id);
}
