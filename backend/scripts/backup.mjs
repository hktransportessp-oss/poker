// Uso: node scripts/backup.mjs [arquivo-de-destino]
// Gera uma cópia consistente do banco (mesmo com o servidor ligado).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.env.DB_PATH || path.join(here, '..', 'data', 'poker.db');
if (!fs.existsSync(src)) { console.error('Banco não encontrado em', src); process.exit(1); }
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dest = path.resolve(process.argv[2] || `poker-backup-${stamp}.db`);
if (fs.existsSync(dest)) { console.error('O destino já existe:', dest); process.exit(1); }
const db = new DatabaseSync(src, { readOnly: true });
db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
db.close();
console.log('Backup criado:', dest);
