// Regras do cadastro: modo, CPF, nome e maioridade. Funções puras (sem banco e sem rede) para poder testar.
import crypto from 'node:crypto';
import cpfLib from 'cpf';

export const TZ = 'America/Sao_Paulo';
export const MODES = ['off', 'declared', 'required'];

/** off = como antes (só usuário e senha) | declared = só data de nascimento | required = nome, CPF, nascimento e consulta cadastral.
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
