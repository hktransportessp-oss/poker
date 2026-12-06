// backend/auth.js — accounts, password hashing, sessions, virtual-chip wallet
import crypto from 'node:crypto';
import { db } from './db.js';
import { isAdminName, ADMIN_USERNAME, ADMIN_PASSWORD } from './config.js';

export const STARTING_CHIPS = 10000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const USERNAME_RE = /^[A-Za-z0-9_À-ÿ]{3,15}$/;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(expected, actual);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, Date.now() + SESSION_TTL_MS);
  return token;
}

export function ledger(userId, delta, reason) {
  const bal = db.prepare('SELECT chips FROM users WHERE id = ?').get(userId)?.chips ?? null;
  db.prepare('INSERT INTO chip_ledger (user_id, delta, reason, created_at, balance_after) VALUES (?, ?, ?, ?, ?)')
    .run(userId, delta, reason, Date.now(), bal);
}

// Seis retratos do Submundo. Os valores antigos do cadastro (homem/mulher/neutro) viram um retrato inicial.
export const AVATARS = ['estrategista', 'dama', 'veterano', 'sombra', 'blefadora', 'cartola'];
const LEGACY_AVATARS = { homem: 'estrategista', mulher: 'dama', neutro: 'sombra' };
export const DEFAULT_AVATAR = 'sombra';
export function normalizeAvatar(v) {
  if (AVATARS.includes(v)) return v;
  return LEGACY_AVATARS[v] || DEFAULT_AVATAR;
}
/** Personagem escolhido na conta (neutro se não houver). */
export function avatarOf(userId) {
  return normalizeAvatar(db.prepare('SELECT avatar FROM users WHERE id = ?').get(userId)?.avatar);
}
export function setAvatar(userId, avatar) {
  const a = normalizeAvatar(avatar);
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(a, userId);
  return a;
}

export function register(username, password, avatar) {
  username = String(username || '').trim();
  password = String(password || '');
  if (!USERNAME_RE.test(username)) return { error: 'invalid_username' };
  if (password.length < 8 || password.length > 128) return { error: 'invalid_password' };
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return { error: 'username_taken' };
  // O nome do administrador é reservado: só a conta criada na partida do servidor pode usá-lo.
  if (isAdminName(username)) return { error: 'username_taken' };
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO users (id, username, password_hash, chips, status, avatar, created_at) VALUES (?, ?, ?, ?, 'pending', ?, ?)")
    .run(id, username, hashPassword(password), STARTING_CHIPS, normalizeAvatar(avatar), Date.now());
  ledger(id, STARTING_CHIPS, 'welcome_bonus');
  // Sem sessão: a conta só entra depois que o admin aprovar.
  return { pending: true, username };
}

export function login(username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  // Always run a hash to keep timing similar whether or not the user exists.
  const ok = user ? verifyPassword(String(password || ''), user.password_hash)
                  : (hashPassword('x'), false);
  if (!ok) return { error: 'invalid_credentials' };
  if (user.status === 'pending') return { error: 'pending_approval' };
  if (user.status === 'blocked') return { error: 'blocked' };
  return { token: createSession(user.id), username: user.username, chips: user.chips, isAdmin: isAdminName(user.username) };
}

export function userFromToken(token) {
  if (!token || typeof token !== 'string') return null;
  const row = db.prepare(
    `SELECT u.id, u.username, u.chips, u.status FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  ).get(sha256(token), Date.now());
  if (!row || row.status !== 'approved') return null;
  return { ...row, isAdmin: isAdminName(row.username) };
}

/** Cria (ou libera) a conta do administrador ao ligar o servidor. */
export function ensureAdminAccount() {
  if (!ADMIN_USERNAME) {
    console.warn('[admin] ADMIN_USERNAME não definido: o painel de administração está desativado.');
    return;
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(ADMIN_USERNAME);
  if (existing) {
    db.prepare("UPDATE users SET status = 'approved' WHERE id = ?").run(existing.id);
    return;
  }
  if (ADMIN_PASSWORD.length < 8) {
    console.warn('[admin] Defina ADMIN_PASSWORD (mínimo 8 caracteres) para criar a conta do administrador.');
    return;
  }
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO users (id, username, password_hash, chips, status, created_at) VALUES (?, ?, ?, ?, 'approved', ?)")
    .run(id, ADMIN_USERNAME, hashPassword(ADMIN_PASSWORD), STARTING_CHIPS, Date.now());
  ledger(id, STARTING_CHIPS, 'welcome_bonus');
  console.log(`[admin] Conta de administrador criada: ${ADMIN_USERNAME}`);
}

export function logout(token) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token || ''));
}

// Simple in-memory rate limiter (per IP + route)
const hits = new Map();
// RATE_LIMIT_MULTIPLIER existe só para testes automáticos (padrão 1 = limites reais).
const RL_MULT = Math.max(1, Number(process.env.RATE_LIMIT_MULTIPLIER) || 1);
export function rateLimit(rawMax, windowMs) {
  const max = rawMax * RL_MULT;
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'too_many_requests' });
    arr.push(now);
    hits.set(key, arr);
    next();
  };
}
setInterval(() => hits.clear(), 10 * 60 * 1000).unref();

export function deleteSessionsFor(userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}
