// Uso: PARE o servidor e rode:  node scripts/restore.mjs <arquivo-de-backup>
// Valida o backup, guarda uma cópia do banco atual e só então o substitui.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const target = process.env.DB_PATH || path.join(here, '..', 'data', 'poker.db');
const backup = process.argv[2] && path.resolve(process.argv[2]);
if (!backup || !fs.existsSync(backup)) { console.error('Informe o arquivo de backup. Ex.: node scripts/restore.mjs meu-backup.db'); process.exit(1); }

const chk = new DatabaseSync(backup, { readOnly: true });
const integrity = chk.prepare('PRAGMA integrity_check').get().integrity_check;
const tables = chk.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
const users = chk.prepare('SELECT COUNT(*) c FROM users').get().c;
chk.close();
if (integrity !== 'ok') { console.error('Backup corrompido:', integrity); process.exit(1); }
for (const t of ['users', 'sessions', 'chip_ledger']) {
  if (!tables.includes(t)) { console.error('Arquivo não parece um backup do Strategy Poker Club (falta a tabela ' + t + ').'); process.exit(1); }
}
fs.mkdirSync(path.dirname(target), { recursive: true });
if (fs.existsSync(target)) {
  const keep = `${target}.antes-da-restauracao-${Date.now()}`;
  fs.copyFileSync(target, keep);
  console.log('Banco atual guardado em', keep);
}
for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
fs.copyFileSync(backup, target);
console.log(`Restaurado: ${users} conta(s). Inicie o servidor normalmente; a migração roda sozinha.`);
