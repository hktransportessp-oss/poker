// backend/auth.js — accounts, password hashing, sessions, virtual-chip wallet
import crypto from 'node:crypto';
import { db } from './db.js';
import { isAdminName, ADMIN_USERNAME, ADMIN_PASSWORD } from './config.js';
import { permissionsOf } from './permissions.js';
import { registrationMode, validateBirthDate, validateCpf, normalizeFullName, cpfHash, maskCpf, BLOCKING_VERIFICATION, todaySP, validateEmail, validatePhone, validateAddress, validateDeclarations } from './registration.js';
import * as kyc from './kyc.js';
import * as twoFactor from './twoFactor.js';
import { verifyIdentity } from './datavalid.js';
import { manualApproval, publicRoomId } from './settings.js';
import { addMember } from './rooms.js';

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

// Doze retratos do Submundo (os seis primeiros são os originais: as escolhas já salvas continuam valendo). Os valores antigos do cadastro (homem/mulher/neutro) viram um retrato inicial.
export const AVATARS = ['estrategista', 'dama', 'veterano', 'sombra', 'blefadora', 'cartola', 'banqueiro', 'diplomata', 'apostador', 'ruiva', 'capitao', 'madame'];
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

const MAX_VERIFY_ATTEMPTS = Math.max(1, Number(process.env.VERIFY_MAX_ATTEMPTS) || 5);
const OUTCOME_TO_STATE = { confirmed: 'verified', divergent: 'divergent', inconclusive: 'pending' };

/** Consulta o Datavalid e grava só o desfecho. Falha ou resposta estranha = 'pending'; o modo do cadastro nunca muda por causa disso. */
async function runVerification(userId, { cpf, name, birthDate }, deps = {}) {
  const r = await (deps.verify || verifyIdentity)({ cpf, name, birthDate });
  const state = OUTCOME_TO_STATE[r.outcome] || 'pending';
  db.prepare('UPDATE users SET verification = ? WHERE id = ?').run(state, userId);
  db.prepare('UPDATE user_identity SET checked_at = ?, attempts = attempts + 1, last_reason = ? WHERE user_id = ?')
    .run(Date.now(), r.reason || r.outcome, userId);
  return state;
}

/** Valida os campos novos conforme o modo. Devolve { error, field } ou os dados normalizados. */
function validateIdentityInput(mode, input, today) {
  const birth = validateBirthDate(input.birthDate, today);
  if (birth.error) return { error: birth.error, field: 'birthDate' };
  if (mode !== 'required') return { ok: true, birthDate: birth.birthDate };
  const name = normalizeFullName(input.fullName);
  if (name.error) return { error: name.error, field: 'fullName' };
  const cpf = validateCpf(input.cpf);
  if (cpf.error) return { error: cpf.error, field: 'cpf' };
  return { ok: true, birthDate: birth.birthDate, fullName: name.name, cpf: cpf.cpf };
}

function cpfInUse(hash, exceptUserId = null) {
  const row = db.prepare(
    `SELECT 1 FROM user_identity i JOIN users u ON u.id = i.user_id
     WHERE i.cpf_hash = ? AND u.verification IN ('verified','pending') AND u.id != ?`).get(hash, exceptUserId || '');
  return !!row;
}

/** Cadastro. Aceita (input) ou, por compatibilidade, (username, password, avatar). */
export async function register(a, b, c, deps = {}) {
  const input = typeof a === 'object' && a !== null ? a : { username: a, password: b, avatar: c };
  const mode = deps.mode || registrationMode();
  const username = String(input.username || '').trim();
  const password = String(input.password || '');
  if (!USERNAME_RE.test(username)) return { error: 'invalid_username', field: 'username' };
  if (password.length < 8 || password.length > 128) return { error: 'invalid_password', field: 'password' };
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return { error: 'username_taken', field: 'username' };
  // O nome do administrador é reservado: só a conta criada na partida do servidor pode usá-lo.
  if (isAdminName(username)) return { error: 'username_taken', field: 'username' };
  let data = null;
  let extra = null;
  const full = mode === 'required' || mode === 'complete';
  if (mode !== 'off') {
    data = validateIdentityInput(full ? 'required' : mode, input, deps.today || todaySP());
    if (data.error) return data;
    if (full && cpfInUse(cpfHash(data.cpf))) return { error: 'cpf_taken', field: 'cpf' };
  }
  if (mode === 'complete') {
    const e = validateEmail(input.email); if (e.error) return { ...e, field: 'email' };
    const ph = validatePhone(input.phone); if (ph.error) return { ...ph, field: 'phone' };
    const a = validateAddress(input.address || {}); if (a.error) return a;
    const d = validateDeclarations(input.declarations || {}); if (d.error) return d;
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(e.email)) return { error: 'email_taken', field: 'email' };
    if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(ph.phone)) return { error: 'phone_taken', field: 'phone' };
    extra = { email: e.email, phone: ph.phone, address: input.address, declarations: input.declarations };
  }
  const id = crypto.randomUUID();
  // Aprovação manual desligada (padrão): a conta já nasce liberada e só entra depois de passar nas verificações do modo
  // (a checagem de maioridade acima, e a conferência cadastral no modo "required", que continua bloqueando o login).
  // Ligada: o cadastro novo vai para a fila do administrador. Contas atuais e pendências existentes não mudam.
  const manual = deps.manualApproval !== undefined ? !!deps.manualApproval : manualApproval();
  const status = manual ? 'pending' : 'approved';
  const verification = mode === 'off' ? 'legacy' : mode === 'declared' ? 'declared' : 'pending';
  if (extra) {
    // tudo ou nada: conta, identidade e endereço entram juntos
    db.exec('BEGIN IMMEDIATE');
  }
  try {
  db.prepare("INSERT INTO users (id, username, password_hash, chips, status, avatar, verification, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, username, hashPassword(password), STARTING_CHIPS, status, normalizeAvatar(input.avatar), verification, Date.now());
  ledger(id, STARTING_CHIPS, 'welcome_bonus');
  if (data) {
    db.prepare('INSERT INTO user_identity (user_id, full_name, cpf, cpf_hash, birth_date, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, data.fullName || null, data.cpf || null, data.cpf ? cpfHash(data.cpf) : null, data.birthDate, Date.now());
  }
  if (extra) {
    db.prepare("UPDATE users SET kyc_profile = 'complete', email = ?, phone = ? WHERE id = ?").run(extra.email, extra.phone, id);
    const pr = kyc.saveProfile(id, { address: extra.address, declarations: extra.declarations });
    if (pr.error) throw Object.assign(new Error('profile'), { result: pr });
    db.exec('COMMIT');
  }
  } catch (e) {
    if (extra) { try { db.exec('ROLLBACK'); } catch { /* nada aberto */ } }
    if (e.result) return e.result;
    throw e;
  }
  let state = verification;
  if (full) state = await runVerification(id, { cpf: data.cpf, name: data.fullName, birthDate: data.birthDate }, deps);
  // Sem sessão: a pessoa entra pelo login (depois da aprovação do admin, se exigida, e da verificação, no modo obrigatório).
  return { pending: true, approved: !manual, username, verification: mode === 'off' ? null : state };
}

/** Corrigir os dados quando a consulta apontou divergência (ou ficou pendente). Exige usuário e senha. */
export async function correctIdentity(input, deps = {}) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(input.username || '').trim());
  const ok = user ? verifyPassword(String(input.password || ''), user.password_hash) : (hashPassword('x'), false);
  if (!ok) return { error: 'invalid_credentials' };
  if (user.status === 'blocked') return { error: 'blocked' };
  if (!['divergent', 'pending'].includes(user.verification)) return { error: 'nothing_to_correct' };
  const data = validateIdentityInput('required', input, deps.today || todaySP());
  if (data.error) return data;
  const hash = cpfHash(data.cpf);
  if (cpfInUse(hash, user.id)) return { error: 'cpf_taken', field: 'cpf' };
  const cur = db.prepare('SELECT attempts FROM user_identity WHERE user_id = ?').get(user.id);
  if ((cur?.attempts || 0) >= MAX_VERIFY_ATTEMPTS) return { error: 'too_many_attempts' };
  db.prepare(`INSERT INTO user_identity (user_id, full_name, cpf, cpf_hash, birth_date, created_at) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET full_name = excluded.full_name, cpf = excluded.cpf, cpf_hash = excluded.cpf_hash, birth_date = excluded.birth_date`)
    .run(user.id, data.fullName, data.cpf, hash, data.birthDate, Date.now());
  const state = await runVerification(user.id, { cpf: data.cpf, name: data.fullName, birthDate: data.birthDate }, deps);
  return { ok: true, verification: state };
}

/** Admin: refaz a consulta com os dados já guardados (por exemplo depois de uma falha do provedor). */
export async function retryVerification(userId, deps = {}) {
  const row = db.prepare('SELECT u.verification, i.full_name, i.cpf, i.birth_date FROM users u JOIN user_identity i ON i.user_id = u.id WHERE u.id = ?').get(userId);
  if (!row || !row.cpf || !row.full_name) return { error: 'no_identity_data' };
  if (!['pending', 'divergent'].includes(row.verification)) return { error: 'nothing_to_verify' };
  const state = await runVerification(userId, { cpf: row.cpf, name: row.full_name, birthDate: row.birth_date }, deps);
  return { ok: true, verification: state };
}

/** Dados para o painel do admin: nome e CPF mascarado. Nascimento e CPF completo nunca saem do servidor. */
export function identitySummary(userId) {
  const r = db.prepare('SELECT full_name, cpf, checked_at, attempts FROM user_identity WHERE user_id = ?').get(userId);
  return r ? { fullName: r.full_name, cpfMasked: maskCpf(r.cpf), checkedAt: r.checked_at, attempts: r.attempts } : null;
}

// Quem entra recebe acesso à sala pública (se o admin definiu uma), sem duplicar.
function joinPublicRoom(userId) {
  const rid = publicRoomId();
  if (rid) addMember(rid, userId);
}

// Bloqueio por tentativas erradas: 5 senhas erradas do mesmo IP para a mesma conta (ou 30 de qualquer origem)
// travam o login dessa conta por 15 minutos. Fica na memória: reiniciar o servidor zera.
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const FAIL_MAX_PER_IP = Number(process.env.LOGIN_MAX_FAILS) || 5;
const FAIL_MAX_ACCOUNT = FAIL_MAX_PER_IP * 6;
const fails = new Map();
function failKey(name, ip) { return `${String(name).toLowerCase()}|${ip || ''}`; }
function recentFails(key, now) {
  const arr = (fails.get(key) || []).filter((t) => now - t < FAIL_WINDOW_MS);
  if (arr.length) fails.set(key, arr); else fails.delete(key);
  return arr;
}
function loginLocked(name, ip, now) {
  const mine = recentFails(failKey(name, ip), now);
  if (mine.length >= FAIL_MAX_PER_IP) return Math.ceil((mine[0] + FAIL_WINDOW_MS - now) / 1000);
  const acc = recentFails(failKey(name, ''), now);
  if (acc.length >= FAIL_MAX_ACCOUNT) return Math.ceil((acc[0] + FAIL_WINDOW_MS - now) / 1000);
  return 0;
}
function noteLoginFail(name, ip, now) {
  for (const k of [failKey(name, ip), failKey(name, '')]) { const a = recentFails(k, now); a.push(now); fails.set(k, a); }
  if (fails.size > 5000) for (const k of fails.keys()) { recentFails(k, now); if (fails.size <= 4000) break; }
}
const clearLoginFails = (name, ip) => fails.delete(failKey(name, ip));

/** Sessão aberta e dados de quem entrou (depois da senha e, se ligada, da verificação por e-mail). */
function loginPayload(user) {
  joinPublicRoom(user.id);
  const isAdmin = isAdminName(user.username);
  return { token: createSession(user.id), userId: user.id, username: user.username, chips: user.chips, isAdmin, adminPermissions: isAdmin ? [] : permissionsOf(user.id) };
}

/** Mesmas travas do login (aprovação, bloqueio, conferência cadastral). Devolve o erro ou null. */
function accessError(user) {
  if (!user) return 'invalid_credentials';
  if (user.status === 'pending') return 'pending_approval';
  if (user.status === 'blocked') return 'blocked';
  if (BLOCKING_VERIFICATION.has(user.verification) && user.kyc_profile !== 'complete') return user.verification === 'divergent' ? 'verification_divergent' : 'verification_pending';
  return null;
}

/** Segunda etapa conferida (twoFactor.verifyLogin): confere as travas de novo e abre a sessão. */
export function finishTwoFactorLogin(userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const e = accessError(user);
  if (e) return { error: e };
  return loginPayload(user);
}

export function login(username, password, ip = '', { trustToken } = {}) {
  const now = Date.now();
  const nameKey = String(username || '').trim();
  const wait = loginLocked(nameKey, ip, now);
  if (wait > 0) return { error: 'account_locked', retryAfter: wait };
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(nameKey);
  // Always run a hash to keep timing similar whether or not the user exists.
  const ok = user ? verifyPassword(String(password || ''), user.password_hash)
                  : (hashPassword('x'), false);
  if (!ok) { noteLoginFail(nameKey, ip, now); return { error: 'invalid_credentials' }; }
  clearLoginFails(nameKey, ip);
  // Aprovação do admin e verificação cadastral são coisas separadas: o acesso exige as duas.
  // cadastro completo: entra mesmo com a conferência pendente; o dinheiro é que fica travado até completar (kyc.moneyReady)
  const e = accessError(user);
  if (e) return { error: e };
  // Verificação em duas etapas ligada: sem aparelho lembrado, a sessão só abre depois do código mandado por e-mail.
  if (user.two_factor === 1 && !twoFactor.trusted(user.id, trustToken)) return { needsTwoFactor: true, userId: user.id };
  return loginPayload(user);
}

export function userFromToken(token) {
  if (!token || typeof token !== 'string') return null;
  const row = db.prepare(
    `SELECT u.id, u.username, u.chips, u.status, u.verification, u.kyc_profile FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  ).get(sha256(token), Date.now());
  if (!row || row.status !== 'approved' || (BLOCKING_VERIFICATION.has(row.verification) && row.kyc_profile !== 'complete')) return null;
  return { ...row, isAdmin: isAdminName(row.username) };
}

/**
 * Troca a senha da conta do administrador pela de ADMIN_PASSWORD (comando de recuperação: scripts/admin-password.mjs).
 * Cria a conta se ela não existir, libera se estiver bloqueada e encerra as sessões abertas. Nunca mostra a senha.
 */
export function resetAdminPassword() {
  if (!ADMIN_USERNAME) return { error: 'ADMIN_USERNAME não está definido no arquivo de configuração.' };
  if (ADMIN_PASSWORD.length < 8) return { error: 'ADMIN_PASSWORD precisa ter pelo menos 8 caracteres.' };
  const u = db.prepare('SELECT id, username FROM users WHERE username = ?').get(ADMIN_USERNAME);
  if (!u) { ensureAdminAccount(); return { ok: true, created: true, username: ADMIN_USERNAME }; }
  db.prepare("UPDATE users SET password_hash = ?, status = 'approved' WHERE id = ?").run(hashPassword(ADMIN_PASSWORD), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  twoFactor.setOff(u.id); // recuperação pelo terminal da VPS: quem perdeu o e-mail também precisa conseguir entrar
  return { ok: true, created: false, username: u.username };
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
// Limpa só o que já saiu da janela (zerar tudo de uma vez devolvia tentativas a quem estava no limite).
setInterval(() => { const now = Date.now(); for (const [k, arr] of hits) { if (!arr.length || now - arr[arr.length - 1] > 10 * 60 * 1000) hits.delete(k); } }, 5 * 60 * 1000).unref();

export function deleteSessionsFor(userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}
