// backend/settings.js — configurações do clube (SQLite) e registro de quem mudou o quê.
import { db } from './db.js';

const AUDIT_LIMIT = 200;

export function getSetting(key, fallback = null) {
  const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return r ? r.value : fallback;
}
export function setSetting(key, value, byName = null) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(key, String(value), Date.now(), byName);
}
export function deleteSetting(key) { db.prepare('DELETE FROM app_settings WHERE key = ?').run(key); }

/** Aprovação manual de novos cadastros. Desligada por padrão; só vale para cadastros novos. */
/** Sala pública: todo jogador aprovado entra nela e as mesas dela aparecem na home (só números). */
export function publicRoomId() {
  const id = getSetting('public_room');
  return id && db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(id) ? id : null;
}

export const manualApproval = () => getSetting('manual_approval', '0') === '1';

const NOTICE_MAX = 280;
/** Aviso geral do lobby: { text, publishedAt, publishedBy } ou null. */
export function getNotice() {
  const raw = getSetting('lobby_notice');
  if (!raw) return null;
  try { const n = JSON.parse(raw); return n && n.text ? { text: n.text, publishedAt: n.publishedAt } : null; } catch { return null; }
}
export function cleanNotice(text) {
  const t = String(text ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return { error: 'invalid_notice' };
  if (t.length > NOTICE_MAX) return { error: 'notice_too_long' };
  return { text: t };
}
export function publishNotice(text, byName) {
  const c = cleanNotice(text);
  if (c.error) return c;
  const notice = { text: c.text, publishedAt: Date.now(), publishedBy: byName };
  setSetting('lobby_notice', JSON.stringify(notice), byName);
  return { notice: { text: notice.text, publishedAt: notice.publishedAt } };
}
export const clearNotice = () => deleteSetting('lobby_notice');

/** Registra uma ação do administrador: quem, quando, o quê e (quando houver) em qual mesa. */
export function logAudit(admin, action, { targetType = null, targetId = null, targetName = null, detail = null } = {}) {
  db.prepare('INSERT INTO admin_audit (at, admin_id, admin_name, action, target_type, target_id, target_name, detail) VALUES (?,?,?,?,?,?,?,?)')
    .run(Date.now(), admin?.id || null, admin?.username || 'desconhecido', action, targetType, targetId, targetName, detail == null ? null : JSON.stringify(detail));
  db.prepare('DELETE FROM admin_audit WHERE id <= (SELECT MAX(id) FROM admin_audit) - ?').run(AUDIT_LIMIT * 25);
}
export function listAudit(limit = 50) {
  const lim = Math.min(Math.max(Math.floor(Number(limit)) || 50, 1), AUDIT_LIMIT);
  return db.prepare('SELECT id, at, admin_name AS adminName, action, target_type AS targetType, target_id AS targetId, target_name AS targetName, detail FROM admin_audit ORDER BY id DESC LIMIT ?')
    .all(lim).map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
}

/**
 * Compara dois objetos nos campos indicados e devolve só o que mudou: { campo: { from, to } }.
 * Em criação (before = null) o "from" é null. Valores são guardados como estão (números, textos, booleanos).
 */
export function diffFields(before, after, fields) {
  const out = {};
  for (const f of fields) {
    const a = before ? before[f] ?? null : null;
    const b = after ? after[f] ?? null : null;
    if (a !== b) out[f] = { from: a, to: b };
  }
  return out;
}

/** Registra uma alteração de valores com o antes e o depois. Sem mudança real, não grava nada. Devolve se gravou. */
export function logChanges(admin, action, target, before, after, fields) {
  const changes = diffFields(before, after, fields);
  if (Object.keys(changes).length === 0) return false;
  logAudit(admin, action, { ...target, detail: { changes } });
  return true;
}
