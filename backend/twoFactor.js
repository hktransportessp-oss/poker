// backend/twoFactor.js — verificação em duas etapas por e-mail.
//
// Ligada por conta (users.two_factor). Para ligar ou desligar, a pessoa confirma um código mandado ao e-mail já
// confirmado. No login, depois da senha certa, o servidor manda um código de 6 dígitos e só cria a sessão quando o
// código confere. "Lembrar este aparelho" devolve um token secreto que pula o código por 30 dias naquele aparelho.
//
// Segurança: códigos e tokens guardados só como hash; 10 minutos de validade; 5 tentativas por código; reenvio a cada
// 60 segundos e no máximo 5 envios por login. Com a verificação ligada, o e-mail não pode ser trocado (desligar antes
// exige um código no e-mail atual). Recuperação do admin: scripts/admin-password.mjs também desliga a verificação.
import crypto from 'node:crypto';
import { db } from './db.js';
import { sendMessage, messagingConfig, emailAvailable } from './messaging.js';
import { maskEmail } from './registration.js';

export const LIMITS = { codeTtl: 10 * 60_000, maxAttempts: 5, resendMs: 60_000, maxSends: 5, trustDays: 30 };
const now = () => Date.now();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cleanCode = (c) => String(c || '').replace(/\D/g, '').slice(0, 6);
const user = (id) => db.prepare('SELECT id, username, email, email_verified_at, two_factor, two_factor_at FROM users WHERE id = ?').get(id);
const dev = (code) => (messagingConfig().exposeDevCode ? { devCode: code } : {});

export function isEnabled(userId) { return user(userId)?.two_factor === 1; }

export function status(userId) {
  const u = user(userId);
  if (!u) return null;
  return {
    enabled: u.two_factor === 1, since: u.two_factor_at || null,
    email: u.email ? maskEmail(u.email) : null, emailConfirmed: !!u.email_verified_at,
    available: emailAvailable(),
    trustedDevices: db.prepare('SELECT COUNT(*) n FROM trusted_devices WHERE user_id = ? AND expires_at > ?').get(userId, now()).n,
  };
}

async function mail(to, subject, text) {
  return sendMessage({ channel: 'email', to, subject, text });
}

// ---------------------------------------------------------------- ligar e desligar (na conta, com sessão aberta)

/** Manda o código para ligar ('enable') ou desligar ('disable'). */
export async function startChange(userId, purpose) {
  if (purpose !== 'enable' && purpose !== 'disable') return { error: 'invalid_purpose' };
  const u = user(userId);
  if (!u) return { error: 'not_found' };
  if (purpose === 'enable' && u.two_factor === 1) return { error: 'already_enabled' };
  if (purpose === 'disable' && u.two_factor !== 1) return { error: 'already_disabled' };
  if (!u.email || !u.email_verified_at) return { error: 'email_not_confirmed' };
  if (!emailAvailable()) return { error: 'email_unavailable' };
  const prev = db.prepare('SELECT sent_at FROM two_factor_codes WHERE user_id = ? AND purpose = ?').get(userId, purpose);
  if (prev && now() - prev.sent_at < LIMITS.resendMs) return { error: 'wait', retryInMs: LIMITS.resendMs - (now() - prev.sent_at) };
  const code = newCode();
  const text = purpose === 'enable'
    ? `Seu código para ligar a verificação em duas etapas no Submundo Poker é ${code}. Vale por 10 minutos.`
    : `Seu código para DESLIGAR a verificação em duas etapas no Submundo Poker é ${code}. Vale por 10 minutos. Se não foi você, não use este código e troque sua senha.`;
  const r = await mail(u.email, purpose === 'enable' ? 'Ligar a verificação em duas etapas' : 'Desligar a verificação em duas etapas', text);
  if (!r.ok) return { error: r.error === 'messaging_quota' ? 'email_quota' : 'email_failed' };
  db.prepare(`INSERT INTO two_factor_codes (user_id, purpose, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, ?, 0, ?)
              ON CONFLICT(user_id, purpose) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`)
    .run(userId, purpose, sha(code), now() + LIMITS.codeTtl, now());
  return { ok: true, to: maskEmail(u.email), ...dev(code) };
}

/** Confere o código e liga ou desliga. Desligar também esquece os aparelhos lembrados. */
export function confirmChange(userId, purpose, code) {
  if (purpose !== 'enable' && purpose !== 'disable') return { error: 'invalid_purpose' };
  const row = db.prepare('SELECT * FROM two_factor_codes WHERE user_id = ? AND purpose = ?').get(userId, purpose);
  if (!row) return { error: 'no_code' };
  if (row.expires_at < now()) return { error: 'code_expired' };
  if (row.attempts >= LIMITS.maxAttempts) return { error: 'too_many_attempts' };
  if (!sameHash(sha(cleanCode(code)), row.code_hash)) {
    db.prepare('UPDATE two_factor_codes SET attempts = attempts + 1 WHERE user_id = ? AND purpose = ?').run(userId, purpose);
    return { error: 'wrong_code', attemptsLeft: Math.max(0, LIMITS.maxAttempts - row.attempts - 1) };
  }
  db.prepare('DELETE FROM two_factor_codes WHERE user_id = ? AND purpose = ?').run(userId, purpose);
  if (purpose === 'enable') db.prepare('UPDATE users SET two_factor = 1, two_factor_at = ? WHERE id = ?').run(now(), userId);
  else { setOff(userId); }
  return { ok: true, enabled: purpose === 'enable' };
}

/** Desliga sem código (recuperação do admin pelo terminal da VPS, ou suporte pelo painel). */
export function setOff(userId) {
  db.prepare('UPDATE users SET two_factor = 0, two_factor_at = NULL WHERE id = ?').run(userId);
  db.prepare('DELETE FROM trusted_devices WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM login_challenges WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM two_factor_codes WHERE user_id = ?').run(userId);
}

/** Esquecer os aparelhos lembrados (todos passam a pedir código de novo). */
export function forgetDevices(userId) {
  return Number(db.prepare('DELETE FROM trusted_devices WHERE user_id = ?').run(userId).changes);
}

// ---------------------------------------------------------------- login

/** Aparelho lembrado ainda vale para esta conta? */
export function trusted(userId, trustToken) {
  if (!trustToken || typeof trustToken !== 'string' || trustToken.length > 200) return false;
  const row = db.prepare('SELECT * FROM trusted_devices WHERE token_hash = ?').get(sha(trustToken));
  if (!row || row.user_id !== userId || row.expires_at < now()) return false;
  db.prepare('UPDATE trusted_devices SET last_used_at = ? WHERE token_hash = ?').run(now(), row.token_hash);
  return true;
}

/** Senha certa numa conta com a verificação ligada: manda o código e devolve o identificador do desafio. */
export async function startLogin(userId, ip = '') {
  const u = user(userId);
  if (!u?.email) return { error: 'email_failed' };
  db.prepare('DELETE FROM login_challenges WHERE expires_at < ?').run(now() - 3_600_000);
  // não acumula desafios: quem tenta entrar de novo invalida o anterior
  db.prepare('DELETE FROM login_challenges WHERE user_id = ?').run(userId);
  const challenge = crypto.randomBytes(24).toString('hex');
  const code = newCode();
  const r = await mail(u.email, 'Código de acesso ao Submundo Poker',
    `Seu código de acesso ao Submundo Poker é ${code}. Ele vale por 10 minutos.\n\nSe não foi você que tentou entrar, troque sua senha: alguém sabe a senha atual.`);
  if (!r.ok) return { error: r.error === 'messaging_quota' ? 'email_quota' : 'email_failed' };
  db.prepare('INSERT INTO login_challenges (id_hash, user_id, code_hash, expires_at, attempts, sends, sent_at, ip, created_at) VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?)')
    .run(sha(challenge), userId, sha(code), now() + LIMITS.codeTtl, now(), String(ip || '').slice(0, 64), now());
  return { twoFactor: true, challenge, to: maskEmail(u.email), expiresInMs: LIMITS.codeTtl, ...dev(code) };
}

/** Novo código para o mesmo login (o anterior deixa de valer). */
export async function resendLogin(challenge) {
  const row = typeof challenge === 'string' ? db.prepare('SELECT * FROM login_challenges WHERE id_hash = ?').get(sha(challenge)) : null;
  if (!row || row.expires_at < now()) return { error: 'challenge_expired' };
  if (now() - row.sent_at < LIMITS.resendMs) return { error: 'wait', retryInMs: LIMITS.resendMs - (now() - row.sent_at) };
  if (row.sends >= LIMITS.maxSends) return { error: 'too_many_codes' };
  const u = user(row.user_id);
  const code = newCode();
  const r = await mail(u.email, 'Código de acesso ao Submundo Poker', `Seu novo código de acesso ao Submundo Poker é ${code}. Ele vale por 10 minutos.`);
  if (!r.ok) return { error: r.error === 'messaging_quota' ? 'email_quota' : 'email_failed' };
  db.prepare('UPDATE login_challenges SET code_hash = ?, expires_at = ?, attempts = 0, sends = sends + 1, sent_at = ? WHERE id_hash = ?')
    .run(sha(code), now() + LIMITS.codeTtl, now(), row.id_hash);
  return { ok: true, to: maskEmail(u.email), ...dev(code) };
}

/**
 * Confere o código do login. Certo: devolve { ok, userId, trustToken? } e apaga o desafio (não vale duas vezes).
 * remember = lembrar este aparelho por 30 dias.
 */
export function verifyLogin(challenge, code, { remember = false } = {}) {
  const row = typeof challenge === 'string' ? db.prepare('SELECT * FROM login_challenges WHERE id_hash = ?').get(sha(challenge)) : null;
  if (!row || row.expires_at < now()) return { error: 'challenge_expired' };
  if (row.attempts >= LIMITS.maxAttempts) return { error: 'too_many_attempts' };
  if (!sameHash(sha(cleanCode(code)), row.code_hash)) {
    db.prepare('UPDATE login_challenges SET attempts = attempts + 1 WHERE id_hash = ?').run(row.id_hash);
    const left = Math.max(0, LIMITS.maxAttempts - row.attempts - 1);
    return { error: left ? 'wrong_code' : 'too_many_attempts', attemptsLeft: left };
  }
  const used = db.prepare('DELETE FROM login_challenges WHERE id_hash = ?').run(row.id_hash);
  if (Number(used.changes) !== 1) return { error: 'challenge_expired' };
  if (!isEnabled(row.user_id)) return { ok: true, userId: row.user_id };
  let trustToken;
  if (remember) {
    trustToken = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO trusted_devices (token_hash, user_id, created_at, expires_at, last_used_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha(trustToken), row.user_id, now(), now() + LIMITS.trustDays * 86_400_000, now());
  }
  return { ok: true, userId: row.user_id, ...(trustToken ? { trustToken } : {}) };
}
