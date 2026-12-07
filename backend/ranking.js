// backend/ranking.js — ranking público de fichas virtuais (só nome de usuário e total; nada de CPF ou dados pessoais).
import { db } from './db.js';
import { isAdminName } from './config.js';

/** Total = fichas na carteira + fichas guardadas numa mesa agora. Fora: bloqueados, pendentes e o administrador. */
export function topRanking(limit = 30) {
  limit = Math.min(Math.max(Math.floor(limit) || 30, 1), 100);
  const rows = db.prepare(`
    SELECT u.username AS username, u.chips + COALESCE((SELECT SUM(s.amount) FROM table_stakes s WHERE s.user_id = u.id), 0) AS total
    FROM users u WHERE u.status = 'approved'
    ORDER BY total DESC, u.created_at ASC LIMIT ?`).all(limit + 5);
  return rows.filter((r) => !isAdminName(r.username)).slice(0, limit).map((r, i) => ({ rank: i + 1, username: r.username, total: Number(r.total) }));
}
