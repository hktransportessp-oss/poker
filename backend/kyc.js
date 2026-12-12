// backend/kyc.js — cadastro completo depois de criar a conta: confirmação de e-mail e celular, endereço,
// documento com selfie (revisado pela casa) e a regra "só usa fichas compradas quem tem o cadastro completo".
//
// Imagens dos documentos: gravadas fora da pasta pública, cifradas (AES-256-GCM) com KYC_ENC_KEY. Só o dono vê, pelo painel.
// Guarde a chave fora do servidor: sem ela as imagens não abrem. LGPD: apague os arquivos quando a conta for encerrada.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH } from './db.js';
import { sendMessage, messagingConfig } from './messaging.js';
import { isAdminName } from './config.js';
import { registrationMode, validateEmail, validatePhone, validateAddress, validateDeclarations, validateCpf, normalizeFullName,
  validateBirthDate, cpfHash, maskCpf, maskEmail, maskPhone, todaySP, TERMS_VERSION } from './registration.js';

const now = () => Date.now();
const CODE_TTL = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_DAY = 6;
const RESEND_MS = 60_000;
const MAX_BYTES = 5 * 1024 * 1024;
export const DOC_TYPES = { rg: 'RG', cnh: 'CNH', passaporte: 'Passaporte', rne: 'RNE / CRNM' };
export const DOC_KINDS = ['doc_front', 'doc_back', 'selfie'];

/** Exigir cadastro completo para fichas compradas: padrão ligado no modo "complete"; KYC_FOR_MONEY=on|off força. */
export const moneyGateOn = (env = process.env) => (env.KYC_FOR_MONEY === 'on' ? true : env.KYC_FOR_MONEY === 'off' ? false : registrationMode(env) === 'complete');

const user = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const identity = (id) => db.prepare('SELECT full_name, cpf, birth_date FROM user_identity WHERE user_id = ?').get(id);
const profile = (id) => db.prepare('SELECT * FROM user_profile WHERE user_id = ?').get(id);

// ---------------------------------------------------------------- situação

export function status(userId) {
  const u = user(userId);
  if (!u) return null;
  const idn = identity(userId);
  const pf = profile(userId);
  const docs = db.prepare('SELECT kind, doc_type, created_at FROM kyc_documents WHERE user_id = ? ORDER BY created_at DESC').all(userId);
  const latest = Object.fromEntries(DOC_KINDS.map((k) => [k, docs.find((d) => d.kind === k) || null]));
  const steps = {
    identity: !!(idn?.cpf && idn?.full_name) ? (u.verification === 'verified' ? 'done' : u.verification === 'divergent' ? 'problem' : 'waiting') : 'todo',
    email: u.email_verified_at ? 'done' : u.email ? 'waiting' : 'todo',
    phone: u.phone_verified_at ? 'done' : u.phone ? 'waiting' : 'todo',
    address: pf ? 'done' : 'todo',
    terms: u.terms_version ? 'done' : 'todo',
    documents: u.kyc_status === 'approved' ? 'done' : u.kyc_status === 'submitted' ? 'waiting' : u.kyc_status === 'rejected' ? 'problem' : 'todo',
  };
  return {
    steps, complete: Object.values(steps).every((s) => s === 'done'), moneyGate: moneyGateOn(),
    identity: idn ? { fullName: idn.full_name, cpf: maskCpf(idn.cpf), birthDate: idn.birth_date, verification: u.verification } : null,
    email: u.email ? maskEmail(u.email) : null, phone: u.phone ? maskPhone(u.phone) : null,
    address: pf ? { cep: pf.cep, street: pf.street, number: pf.number, complement: pf.complement, district: pf.district, city: pf.city, uf: pf.uf } : null,
    pep: pf ? !!pf.pep : null, termsVersion: TERMS_VERSION, acceptedTerms: u.terms_version,
    kyc: { status: u.kyc_status, reason: u.kyc_reason, submittedAt: u.kyc_submitted_at, docs: Object.fromEntries(Object.entries(latest).map(([k, v]) => [k, v ? { docType: v.doc_type, at: v.created_at } : null])) },
    devCodes: messagingConfig().exposeDevCode,
  };
}

const STEP_PT = { identity: 'nome, CPF e nascimento conferidos', email: 'e-mail confirmado', phone: 'celular confirmado', address: 'endereço', terms: 'aceite dos termos', documents: 'documento com selfie aprovado' };

/** Pode usar fichas compradas (comprar, sentar em mesa paga, inscrever em torneio pago, sacar)? */
export function moneyReady(userId) {
  if (!moneyGateOn()) return { ok: true };
  const u = user(userId);
  if (u && isAdminName(u.username)) return { ok: true };
  const s = status(userId);
  if (!s) return { error: 'kyc_required', message: 'Conta não encontrada.' };
  if (s.complete) return { ok: true };
  const missing = Object.entries(s.steps).filter(([, v]) => v !== 'done').map(([k]) => STEP_PT[k]);
  return { error: 'kyc_required', missing, message: `Para usar fichas compradas, complete seu cadastro em "Meu cadastro". Falta: ${missing.join(', ')}.` };
}

// ---------------------------------------------------------------- códigos de e-mail e celular

const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

export async function sendCode(userId, channel) {
  const u = user(userId);
  if (!u || !['email', 'phone'].includes(channel)) return { error: 'invalid_channel' };
  const target = channel === 'email' ? u.email : u.phone;
  if (!target) return { error: channel === 'email' ? 'no_email' : 'no_phone' };
  if (channel === 'email' ? u.email_verified_at : u.phone_verified_at) return { error: 'already_verified' };
  const prev = db.prepare('SELECT * FROM verification_codes WHERE user_id = ? AND channel = ?').get(userId, channel);
  if (prev && now() - prev.sent_at < RESEND_MS) return { error: 'wait', retryInMs: RESEND_MS - (now() - prev.sent_at) };
  const sameDay = prev && new Date(prev.sent_at).toDateString() === new Date().toDateString();
  const sendsToday = sameDay ? prev.sends_today + 1 : 1;
  if (sendsToday > MAX_SENDS_DAY) return { error: 'too_many_codes' };
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const text = channel === 'email'
    ? `Seu código do Submundo Poker é ${code}. Ele vale por 15 minutos. Se não foi você, ignore esta mensagem.`
    : `Submundo Poker: seu código é ${code}. Vale por 15 min. Não compartilhe.`;
  const r = await sendMessage({ channel: channel === 'email' ? 'email' : 'sms', to: target, subject: 'Código de confirmação', text });
  if (!r.ok) return { error: r.error };
  db.prepare(`INSERT INTO verification_codes (user_id, channel, target, code_hash, expires_at, attempts, sent_at, sends_today) VALUES (?, ?, ?, ?, ?, 0, ?, ?)
              ON CONFLICT(user_id, channel) DO UPDATE SET target = excluded.target, code_hash = excluded.code_hash, expires_at = excluded.expires_at,
              attempts = 0, sent_at = excluded.sent_at, sends_today = excluded.sends_today`)
    .run(userId, channel, target, hashCode(code), now() + CODE_TTL, now(), sendsToday);
  return { ok: true, to: channel === 'email' ? maskEmail(target) : maskPhone(target), ...(messagingConfig().exposeDevCode ? { devCode: code } : {}) };
}

export function confirmCode(userId, channel, code) {
  const row = db.prepare('SELECT * FROM verification_codes WHERE user_id = ? AND channel = ?').get(userId, channel);
  if (!row) return { error: 'no_code' };
  if (row.expires_at < now()) return { error: 'code_expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { error: 'too_many_attempts' };
  const u = user(userId);
  const target = channel === 'email' ? u.email : u.phone;
  if (target !== row.target) return { error: 'code_expired' };
  const ok = crypto.timingSafeEqual(Buffer.from(hashCode(String(code || '').replace(/\D/g, ''))), Buffer.from(row.code_hash));
  if (!ok) {
    db.prepare('UPDATE verification_codes SET attempts = attempts + 1 WHERE user_id = ? AND channel = ?').run(userId, channel);
    return { error: 'wrong_code', attemptsLeft: MAX_ATTEMPTS - row.attempts - 1 };
  }
  db.prepare(`UPDATE users SET ${channel === 'email' ? 'email_verified_at' : 'phone_verified_at'} = ? WHERE id = ?`).run(now(), userId);
  db.prepare('DELETE FROM verification_codes WHERE user_id = ? AND channel = ?').run(userId, channel);
  return { ok: true };
}

/** Trocar e-mail ou celular: o novo precisa ser confirmado de novo. */
export function setContact(userId, { email, phone }) {
  const out = {};
  if (email !== undefined) {
    const e = validateEmail(email); if (e.error) return { ...e, field: 'email' };
    if (db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(e.email, userId)) return { error: 'email_taken', field: 'email' };
    const cur = user(userId).email;
    // Com a verificação em duas etapas ligada, o código vai para este e-mail: trocar exige desligar antes (com código no atual).
    if (cur !== e.email && db.prepare('SELECT two_factor FROM users WHERE id = ?').get(userId)?.two_factor === 1) return { error: 'two_factor_email_locked', field: 'email' };
    if (cur !== e.email) db.prepare('UPDATE users SET email = ?, email_verified_at = NULL WHERE id = ?').run(e.email, userId);
    out.email = maskEmail(e.email);
  }
  if (phone !== undefined) {
    const p = validatePhone(phone); if (p.error) return { ...p, field: 'phone' };
    if (db.prepare('SELECT 1 FROM users WHERE phone = ? AND id <> ?').get(p.phone, userId)) return { error: 'phone_taken', field: 'phone' };
    const cur = user(userId).phone;
    if (cur !== p.phone) db.prepare('UPDATE users SET phone = ?, phone_verified_at = NULL WHERE id = ?').run(p.phone, userId);
    out.phone = maskPhone(p.phone);
  }
  return { ok: true, ...out };
}

export function saveProfile(userId, { address, declarations }, { requireDeclarations = true } = {}) {
  const a = validateAddress(address); if (a.error) return a;
  let d = null;
  if (declarations || requireDeclarations) { d = validateDeclarations(declarations || {}); if (d.error) return d; }
  const cur = profile(userId);
  db.prepare(`INSERT INTO user_profile (user_id, cep, street, number, complement, district, city, uf, nationality, occupation, pep, pep_detail, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'BR', ?, ?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET cep = excluded.cep, street = excluded.street, number = excluded.number, complement = excluded.complement,
              district = excluded.district, city = excluded.city, uf = excluded.uf, occupation = COALESCE(excluded.occupation, occupation),
              pep = excluded.pep, pep_detail = excluded.pep_detail, updated_at = excluded.updated_at`)
    .run(userId, a.address.cep, a.address.street, a.address.number, a.address.complement, a.address.district, a.address.city, a.address.uf,
      d?.occupation ?? cur?.occupation ?? null, d ? (d.pep ? 1 : 0) : (cur?.pep || 0), d ? d.pepDetail : (cur?.pep_detail || null), now(), now());
  if (d) db.prepare('UPDATE users SET terms_version = ?, terms_at = ?, marketing_opt_in = ? WHERE id = ?').run(TERMS_VERSION, now(), d.marketing ? 1 : 0, userId);
  if (d?.pep) {
    import('./security.js').then((s) => s.raiseAlert({ kind: 'pep_declared', severity: 'warning', dedupe: `pep:${userId}`, users: [userId],
      title: 'Jogador declarou ser pessoa politicamente exposta (PEP). Revise o cadastro antes de liberar saques altos.' })).catch(() => {});
  }
  return { ok: true };
}

/** Conta antiga sem nome/CPF: o jogador informa agora (mesmas regras do cadastro). A consulta cadastral roda depois. */
export function saveIdentity(userId, { fullName, cpf, birthDate }) {
  const u = user(userId);
  const cur = identity(userId);
  if (cur?.cpf && u.verification === 'verified') return { error: 'already_verified' };
  const b = validateBirthDate(birthDate, todaySP()); if (b.error) return { ...b, field: 'birthDate' };
  const n = normalizeFullName(fullName); if (n.error) return { ...n, field: 'fullName' };
  const c = validateCpf(cpf); if (c.error) return { ...c, field: 'cpf' };
  const h = cpfHash(c.cpf);
  if (db.prepare("SELECT 1 FROM user_identity i JOIN users x ON x.id = i.user_id WHERE i.cpf_hash = ? AND i.user_id <> ? AND x.verification IN ('verified','pending')").get(h, userId)) return { error: 'cpf_taken', field: 'cpf' };
  db.prepare(`INSERT INTO user_identity (user_id, full_name, cpf, cpf_hash, birth_date, created_at) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET full_name = excluded.full_name, cpf = excluded.cpf, cpf_hash = excluded.cpf_hash, birth_date = excluded.birth_date`)
    .run(userId, n.name, c.cpf, h, b.birthDate, now());
  db.prepare("UPDATE users SET verification = 'pending', kyc_profile = 'complete' WHERE id = ?").run(userId);
  return { ok: true, cpf: c.cpf, name: n.name, birthDate: b.birthDate };
}

// ---------------------------------------------------------------- documentos

let keyCache = null;
function encKey() {
  if (keyCache) return keyCache;
  const raw = process.env.KYC_ENC_KEY;
  if (raw) {
    const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (k.length !== 32) throw new Error('KYC_ENC_KEY precisa ter 32 bytes (64 caracteres hex ou base64).');
    return (keyCache = k);
  }
  // Sem chave configurada: cria uma ao lado do banco (só para desenvolvimento; em produção defina KYC_ENC_KEY).
  const f = path.join(path.dirname(DB_PATH), 'kyc.key');
  if (!fs.existsSync(f)) { fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); console.warn('[cadastro] KYC_ENC_KEY não definida: chave criada em', f); }
  return (keyCache = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex'));
}
const docsDir = () => path.join(path.dirname(DB_PATH), 'kyc');

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Recebe uma imagem (base64 ou data URL) de frente/verso do documento ou da selfie. */
export function uploadDocument(userId, { kind, docType, data }) {
  if (!DOC_KINDS.includes(kind)) return { error: 'invalid_kind' };
  if (kind !== 'selfie' && !DOC_TYPES[docType]) return { error: 'invalid_doc_type' };
  const u = user(userId);
  if (u.kyc_status === 'approved') return { error: 'already_approved' };
  if (u.kyc_status === 'submitted') return { error: 'under_review' };
  const b64 = String(data || '').replace(/^data:[^;]+;base64,/, '');
  let buf; try { buf = Buffer.from(b64, 'base64'); } catch { return { error: 'invalid_image' }; }
  if (buf.length < 10_000) return { error: 'image_too_small' };
  if (buf.length > MAX_BYTES) return { error: 'image_too_large' };
  const mime = sniff(buf);
  if (!mime) return { error: 'invalid_image' };
  const id = crypto.randomUUID();
  const dir = path.join(docsDir(), userId.replace(/[^A-Za-z0-9_-]/g, ''));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]);
  const file = path.join(dir, `${id}.bin`);
  fs.writeFileSync(file, enc, { mode: 0o600 });
  db.prepare('INSERT INTO kyc_documents (id, user_id, kind, doc_type, mime, size, sha256, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    // depois de uma recusa, o envio novo precisa ficar depois da decisão, mesmo no mesmo milissegundo
    .run(id, userId, kind, kind === 'selfie' ? null : docType, mime, buf.length, crypto.createHash('sha256').update(buf).digest('hex'), file, Math.max(now(), (u.kyc_reviewed_at || 0) + 1));
  return { ok: true };
}

/** Envia para revisão quando os três arquivos existem. */
export function submitDocuments(userId) {
  const u = user(userId);
  if (u.kyc_status === 'approved') return { error: 'already_approved' };
  if (u.kyc_status === 'submitted') return { error: 'under_review' };
  const since = u.kyc_status === 'rejected' ? (u.kyc_reviewed_at || 0) : 0;
  for (const k of DOC_KINDS) {
    if (!db.prepare('SELECT 1 FROM kyc_documents WHERE user_id = ? AND kind = ? AND created_at > ?').get(userId, k, since)) return { error: 'missing_document', kind: k };
  }
  db.prepare("UPDATE users SET kyc_status = 'submitted', kyc_submitted_at = ?, kyc_reason = NULL WHERE id = ?").run(now(), userId);
  import('./notify.js').then((n) => n.notify(`Documentos de ${u.username} aguardando revisão no painel (Cadastros).`)).catch(() => {});
  return { ok: true };
}

export function readDocument(docId) {
  const d = db.prepare('SELECT * FROM kyc_documents WHERE id = ?').get(String(docId || ''));
  if (!d) return null;
  const enc = fs.readFileSync(d.path);
  const dc = crypto.createDecipheriv('aes-256-gcm', encKey(), enc.subarray(0, 12));
  dc.setAuthTag(enc.subarray(enc.length - 16));
  const buf = Buffer.concat([dc.update(enc.subarray(12, enc.length - 16)), dc.final()]);
  return { mime: d.mime, data: buf };
}

// ---------------------------------------------------------------- painel

export function adminQueue(status = 'submitted') {
  const rows = db.prepare(`SELECT u.id, u.username, u.created_at, u.kyc_status, u.kyc_reason, u.kyc_submitted_at, u.kyc_reviewed_by, u.kyc_reviewed_at,
      u.verification, u.email, u.email_verified_at, u.phone, u.phone_verified_at, i.full_name, i.cpf, i.birth_date
      FROM users u LEFT JOIN user_identity i ON i.user_id = u.id WHERE u.kyc_status = ? ORDER BY u.kyc_submitted_at LIMIT 100`).all(status);
  return rows.map((r) => {
    const pf = profile(r.id);
    const docs = db.prepare('SELECT id, kind, doc_type, created_at FROM kyc_documents WHERE user_id = ? ORDER BY created_at DESC').all(r.id);
    const latest = DOC_KINDS.map((k) => docs.find((d) => d.kind === k)).filter(Boolean).map((d) => ({ id: d.id, kind: d.kind, docType: d.doc_type, at: d.created_at }));
    return {
      userId: r.id, username: r.username, createdAt: r.created_at, status: r.kyc_status, reason: r.kyc_reason, submittedAt: r.kyc_submitted_at,
      reviewedBy: r.kyc_reviewed_by, reviewedAt: r.kyc_reviewed_at, verification: r.verification,
      fullName: r.full_name, cpf: maskCpf(r.cpf), birthDate: r.birth_date,
      email: r.email ? maskEmail(r.email) : null, emailOk: !!r.email_verified_at, phone: r.phone ? maskPhone(r.phone) : null, phoneOk: !!r.phone_verified_at,
      address: pf ? `${pf.street}, ${pf.number}${pf.complement ? ` (${pf.complement})` : ''} · ${pf.district} · ${pf.city}/${pf.uf} · CEP ${pf.cep}` : null,
      pep: pf ? !!pf.pep : null, pepDetail: pf?.pep_detail || null, occupation: pf?.occupation || null, docs: latest,
    };
  });
}

export function review(userId, decision, byName, reason = '') {
  if (!['approved', 'rejected'].includes(decision)) return { error: 'invalid_decision' };
  const why = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (decision === 'rejected' && why.length < 3) return { error: 'reason_required' };
  const r = db.prepare("UPDATE users SET kyc_status = ?, kyc_reason = ?, kyc_reviewed_by = ?, kyc_reviewed_at = ? WHERE id = ? AND kyc_status = 'submitted'")
    .run(decision, decision === 'rejected' ? why : null, byName, now(), userId);
  if (Number(r.changes) !== 1) return { error: 'not_submitted' };
  // Sem consulta automática concluída (ex.: Datavalid não configurado), a conferência do documento pela casa vale como
  // conferência dos dados pessoais. Dados divergentes na Receita continuam travados.
  if (decision === 'approved') {
    db.prepare("UPDATE users SET verification = 'verified' WHERE id = ? AND verification = 'pending'").run(userId);
    db.prepare("UPDATE user_identity SET last_reason = 'conferido no documento pela casa', checked_at = ? WHERE user_id = ?").run(now(), userId);
  }
  return { ok: true };
}

// ---------------------------------------------------------------- segredos de configuração

/** Cifra um segredo curto (chave de API do serviço de e-mail) com a mesma chave dos documentos. */
export function sealSecret(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
export function openSecret(sealed) {
  const b = Buffer.from(String(sealed), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
