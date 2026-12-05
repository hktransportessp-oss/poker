// backend/config.js — lê backend/.env (formato CHAVE=valor) e as variáveis de ambiente.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(dir, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

export const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || '').trim();
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

export function isAdminName(username) {
  return !!ADMIN_USERNAME && String(username || '').toLowerCase() === ADMIN_USERNAME.toLowerCase();
}
