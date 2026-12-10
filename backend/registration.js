// Regras do cadastro: modo, CPF, nome e maioridade. Funções puras (sem banco e sem rede) para poder testar.
import crypto from 'node:crypto';
import cpfLib from 'cpf';

export const TZ = 'America/Sao_Paulo';
export const MODES = ['off', 'declared', 'required', 'complete'];

/** off = como antes (só usuário e senha) | declared = só data de nascimento | required = nome, CPF, nascimento e consulta cadastral
 *  complete = como as casas profissionais: required + e-mail, celular, endereço, declarações (PEP, termos, privacidade) e documento com selfie.
 *  Valor desconhecido vira 'required' (falha para o lado mais seguro, nunca para o mais fraco). */
export function registrationMode(env = process.env) {
  const raw = String(env.REGISTRATION_MODE || 'off').trim().toLowerCase();
  if (MODES.includes(raw)) return raw;
  console.warn('[cadastro] REGISTRATION_MODE inválido; usando "required".');
  return 'required';
}

/** Data civil de hoje em São Paulo (YYYY-MM-DD), independente do fuso do servidor. */
export function todaySP(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function parseIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null; // ex.: 2001-02-30
  return { y, m, d };
}

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = (n, w = 2) => String(n).padStart(w, '0');

/** Dia em que a pessoa completa 18 anos. Quem nasceu em 29/02 completa em 01/03 nos anos não bissextos (critério conservador). */
export function eighteenthBirthday({ y, m, d }) {
  const ty = y + 18;
  if (m === 2 && d === 29 && !isLeap(ty)) return `${pad(ty, 4)}-03-01`;
  return `${pad(ty, 4)}-${pad(m)}-${pad(d)}`;
}

/** Valida a data de nascimento pela data civil de São Paulo. O aceite começa NO DIA em que completa 18 anos. */
export function validateBirthDate(input, today = todaySP()) {
  const p = parseIsoDate(input);
  if (!p) return { error: 'invalid_birth_date' };
  const iso = `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`;
  if (p.y < 1900) return { error: 'invalid_birth_date' };
  if (iso > today) return { error: 'future_birth_date' };
  if (today < eighteenthBirthday(p)) return { error: 'underage' };
  return { ok: true, birthDate: iso };
}

export function normalizeFullName(input) {
  const name = String(input ?? '').replace(/\s+/g, ' ').trim();
  const words = name.split(' ');
  if (name.length < 5 || name.length > 100 || words.length < 2) return { error: 'invalid_full_name' };
  if (!/^[\p{L}][\p{L}'’.\- ]*$/u.test(name) || words.some((w) => !/\p{L}/u.test(w))) return { error: 'invalid_full_name' };
  return { ok: true, name };
}

/** CPF chega como TEXTO (número perderia zeros à esquerda). Só aceita 11 dígitos com dígitos verificadores corretos. */
export function validateCpf(input) {
  if (typeof input !== 'string') return { error: 'invalid_cpf' };
  const digits = input.replace(/\D/g, '');
  if (digits.length !== 11 || !cpfLib.isValid(digits)) return { error: 'invalid_cpf' };
  return { ok: true, cpf: cpfLib.normalize(digits) };
}

export const maskCpf = (cpf) => (cpf ? `***.***.***-${String(cpf).slice(-2)}` : null);

/** Identificador para impedir dois cadastros com o mesmo CPF sem guardar nada além do que já existe no banco. */
export function cpfHash(cpf, env = process.env) {
  return crypto.createHash('sha256').update(`${env.CPF_HASH_PEPPER || ''}:${cpf}`).digest('hex');
}

/** Situações cadastrais. Só 'pending' e 'divergent' travam o acesso ao jogo. */
export const VERIFICATION = {
  legacy: 'Conta antiga (sem verificação)',
  declared: 'Idade declarada',
  pending: 'Verificação pendente',
  verified: 'Dados cadastrais conferidos',
  divergent: 'Dados divergentes',
};
export const BLOCKING_VERIFICATION = new Set(['pending', 'divergent']);

// ---------------------------------------------------------------- cadastro completo

export const TERMS_VERSION = '2026-12';
export const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const DDDS = new Set([11,12,13,14,15,16,17,18,19,21,22,24,27,28,31,32,33,34,35,37,38,41,42,43,44,45,46,47,48,49,51,53,54,55,61,62,63,64,65,66,67,68,69,71,73,74,75,77,79,81,82,83,84,85,86,87,88,89,91,92,93,94,95,96,97,98,99]);
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** E-mail em minúsculas, formato simples e sem espaços. */
export function validateEmail(input) {
  const e = text(input, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) || e.length > 254) return { error: 'invalid_email' };
  return { ok: true, email: e };
}

/** Celular brasileiro: DDD válido + 9 dígitos começando com 9. Guarda como +55DDXXXXXXXXX. */
export function validatePhone(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  if (d.length !== 11 || !DDDS.has(Number(d.slice(0, 2))) || d[2] !== '9') return { error: 'invalid_phone' };
  return { ok: true, phone: `+55${d}` };
}
export const maskPhone = (p) => (p ? `(${p.slice(3, 5)}) *****-${p.slice(-4)}` : null);
export const maskEmail = (e) => { if (!e) return null; const [u, d] = e.split('@'); return `${u.slice(0, 2)}${'*'.repeat(Math.max(1, u.length - 2))}@${d}`; };

/** Endereço residencial. CEP com 8 dígitos e UF válida; os demais campos obrigatórios exceto complemento. */
export function validateAddress(a = {}) {
  const cep = String(a.cep || '').replace(/\D/g, '');
  if (cep.length !== 8 || /^0+$/.test(cep)) return { error: 'invalid_cep', field: 'cep' };
  const out = { cep, street: text(a.street, 120), number: text(a.number, 12), complement: text(a.complement, 60) || null,
    district: text(a.district, 80), city: text(a.city, 80), uf: text(a.uf, 2).toUpperCase() };
  for (const f of ['street', 'number', 'district', 'city']) if (out[f].length < (f === 'number' ? 1 : 2)) return { error: `invalid_${f}`, field: f };
  if (!UFS.includes(out.uf)) return { error: 'invalid_uf', field: 'uf' };
  return { ok: true, address: out };
}

/** Declarações obrigatórias: maioridade, termos, privacidade e jogo responsável. PEP é declarado (sim/não), com detalhe se sim. */
export function validateDeclarations(d = {}) {
  if (d.adult !== true) return { error: 'must_be_adult', field: 'adult' };
  if (d.terms !== true) return { error: 'terms_required', field: 'terms' };
  if (d.privacy !== true) return { error: 'privacy_required', field: 'privacy' };
  if (d.responsible !== true) return { error: 'responsible_required', field: 'responsible' };
  if (typeof d.pep !== 'boolean') return { error: 'pep_required', field: 'pep' };
  const pepDetail = d.pep ? text(d.pepDetail, 200) : null;
  if (d.pep && pepDetail.length < 3) return { error: 'pep_detail_required', field: 'pepDetail' };
  return { ok: true, pep: d.pep, pepDetail, marketing: d.marketing === true, occupation: text(d.occupation, 80) || null };
}
