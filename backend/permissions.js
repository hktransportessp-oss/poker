// backend/permissions.js — o que cada pessoa (além do proprietário) pode configurar no painel.
// O proprietário (conta ADMIN_USERNAME) pode tudo e decide quem recebe cada permissão. As permissões são separadas:
//   packages_edit      criar, editar, ativar e desativar pacotes de fichas
//   tables_config      configurar mesas: carteira aceita, entrada mínima e máxima, blinds, lugares
//   tournaments_config configurar torneios: inscrição, carteira, pilha inicial, vagas, horário
import { db } from './db.js';

export const PERMISSIONS = {
  packages_edit: 'Editar pacotes de fichas',
  tables_config: 'Configurar entradas das mesas',
  tournaments_config: 'Configurar inscrições dos torneios',
  notifications: 'Ver instalações do app, público e campanhas',
  notifications_send: 'Enviar mensagens e notificações push',
};

export const isPermission = (p) => Object.prototype.hasOwnProperty.call(PERMISSIONS, p);

export const permissionsOf = (userId) =>
  db.prepare('SELECT permission FROM admin_permissions WHERE user_id = ? ORDER BY permission').all(String(userId)).map((r) => r.permission);

export const hasPermission = (userId, p) => !!db.prepare('SELECT 1 FROM admin_permissions WHERE user_id = ? AND permission = ?').get(String(userId), p);

/** Concede ou retira. Devolve { changed } (false se já estava assim). */
export function setPermission(userId, p, allowed, grantedBy) {
  if (!isPermission(p)) return { error: 'invalid_permission' };
  if (allowed) {
    const r = db.prepare('INSERT OR IGNORE INTO admin_permissions (user_id, permission, granted_by, granted_at) VALUES (?,?,?,?)').run(String(userId), p, grantedBy || null, Date.now());
    return { changed: Number(r.changes) === 1 };
  }
  const r = db.prepare('DELETE FROM admin_permissions WHERE user_id = ? AND permission = ?').run(String(userId), p);
  return { changed: Number(r.changes) === 1 };
}

/** Quem tem alguma permissão (para a tela do proprietário). */
export function listGrants() {
  const rows = db.prepare(`SELECT p.user_id AS userId, u.username, p.permission FROM admin_permissions p JOIN users u ON u.id = p.user_id ORDER BY u.username`).all();
  const by = new Map();
  for (const r of rows) { if (!by.has(r.userId)) by.set(r.userId, { userId: r.userId, username: r.username, permissions: [] }); by.get(r.userId).permissions.push(r.permission); }
  return [...by.values()];
}
