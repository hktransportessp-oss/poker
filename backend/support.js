// backend/support.js — "Falar com a casa": chamados do jogador e respostas do dono.
import { db } from './db.js';
import { notify } from './notify.js';

const TOPICS = { payment: 'Compra ou saque', table: 'Problema na mesa', account: 'Conta e cadastro', report: 'Denunciar jogador', other: 'Outro assunto' };
export const topics = () => TOPICS;
const clean = (t, max) => String(t || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const now = () => Date.now();

function messages(ticketId) {
  return db.prepare('SELECT author, from_house AS fromHouse, text, created_at AS at FROM support_messages WHERE ticket_id = ? ORDER BY id').all(ticketId)
    .map((m) => ({ ...m, fromHouse: !!m.fromHouse }));
}
const view = (t) => ({ id: t.id, topic: t.topic, topicLabel: TOPICS[t.topic] || t.topic, status: t.status, lobbyId: t.lobby_id, handId: t.hand_id,
  createdAt: t.created_at, updatedAt: t.updated_at, unread: !!t.unread_user, messages: messages(t.id) });

export function open(user, { topic, text, lobbyId = null, handId = null }) {
  if (!TOPICS[topic]) return { error: 'invalid_topic' };
  const body = clean(text, 2000);
  if (body.length < 5) return { error: 'too_short' };
  const openCount = Number(db.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE user_id = ? AND status = 'open'").get(user.id).n);
  if (openCount >= 5) return { error: 'too_many_open' };
  const r = db.prepare('INSERT INTO support_tickets (user_id, topic, status, lobby_id, hand_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, topic, 'open', clean(lobbyId, 80) || null, clean(handId, 80) || null, now(), now());
  const id = Number(r.lastInsertRowid);
  db.prepare('INSERT INTO support_messages (ticket_id, author, from_house, text, created_at) VALUES (?, ?, 0, ?, ?)').run(id, user.username, body, now());
  notify(`Novo chamado de ${user.username} (${TOPICS[topic]}).`).catch?.(() => {});
  return { ok: true, ticket: view(db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id)) };
}

export function reply(ticketId, { author, fromHouse, text, userId = null }) {
  const t = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(Math.floor(Number(ticketId)) || 0);
  if (!t || (userId && t.user_id !== userId)) return { error: 'not_found' };
  const body = clean(text, 2000);
  if (body.length < 1) return { error: 'too_short' };
  db.prepare('INSERT INTO support_messages (ticket_id, author, from_house, text, created_at) VALUES (?, ?, ?, ?, ?)').run(t.id, author, fromHouse ? 1 : 0, body, now());
  // jogador escrevendo reabre o chamado; resposta da casa marca como não lida para o jogador
  db.prepare("UPDATE support_tickets SET updated_at = ?, status = CASE WHEN ? = 1 THEN status ELSE 'open' END, unread_user = ? WHERE id = ?")
    .run(now(), fromHouse ? 1 : 0, fromHouse ? 1 : 0, t.id);
  return { ok: true };
}

export function setStatus(ticketId, status) {
  if (!['open', 'closed'].includes(status)) return { error: 'invalid_status' };
  const r = db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), Math.floor(Number(ticketId)) || 0);
  return Number(r.changes) === 1 ? { ok: true } : { error: 'not_found' };
}

export function mine(userId) {
  const rows = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20').all(userId).map(view);
  return { topics: TOPICS, tickets: rows, unread: rows.filter((t) => t.unread).length };
}
export function markRead(userId) { db.prepare('UPDATE support_tickets SET unread_user = 0 WHERE user_id = ?').run(userId); }

export function adminList(status = 'open') {
  const rows = status === 'all'
    ? db.prepare('SELECT t.*, u.username FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.updated_at DESC LIMIT 100').all()
    : db.prepare('SELECT t.*, u.username FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.status = ? ORDER BY t.updated_at DESC LIMIT 100').all(status);
  const open = Number(db.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'").get().n);
  return { open, tickets: rows.map((t) => ({ ...view(t), userId: t.user_id, username: t.username })) };
}
