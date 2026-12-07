#!/usr/bin/env bash
# Backup recuperável do estado atual ANTES de migrar para o fluxo de releases. Não apaga nem reseta nada.
# Guarda: banco (VACUUM INTO), patch das mudanças rastreadas, arquivos não rastreados (sem node_modules/dist/.git),
# Nginx, unidades systemd, cron e o /etc/poker.env (cópia 600, só para root; NUNCA vai ao GitHub).
#   sudo bash deploy/vps-preserve.sh [checkout]
set -euo pipefail
CO="${1:-/home/deploy/submundo-poker}"; TS="$(date +%Y%m%d-%H%M%S)"; OUT="/var/backups/submundo/pre-migracao-$TS"
[ "$(id -u)" -eq 0 ] || { echo "rode como root"; exit 1; }
mkdir -p "$OUT"; chmod 700 "$OUT"
git -C "$CO" rev-parse HEAD > "$OUT/head.txt"; git -C "$CO" status --short > "$OUT/status.txt"
git -C "$CO" diff HEAD > "$OUT/tracked-changes.patch"
git -C "$CO" ls-files --others --exclude-standard | grep -vE '(^|/)(node_modules|dist)/' > "$OUT/untracked.list" || true
tar -C "$CO" -czf "$OUT/untracked.tgz" -T "$OUT/untracked.list" 2>/dev/null || true
cp -a /etc/nginx "$OUT/nginx" 2>/dev/null || true
cp -a /etc/systemd/system/poker.service "$OUT/" 2>/dev/null || true
cp -a /etc/cron.d "$OUT/cron.d" 2>/dev/null || true
cp -p /etc/poker.env "$OUT/poker.env" 2>/dev/null && chmod 600 "$OUT/poker.env" || true
dbp="$(sed -n 's/^DB_PATH=//p' /etc/poker.env 2>/dev/null | tail -1)"; dbp="${dbp:-$CO/backend/data/poker.db}"
if [ -f "$dbp" ]; then ( cd "$CO/backend" && DB_PATH="$dbp" node scripts/backup.mjs "$OUT/poker.db" ); fi
[ -d /var/www/submundo-poker ] && tar -C /var/www -czf "$OUT/www-submundo-poker.tgz" submundo-poker
( cd "$OUT" && sha256sum * 2>/dev/null > SHA256SUMS || true )
echo "Backup em $OUT"; ls -lh "$OUT"
echo "Restaurar o banco: cd <release>/backend && node scripts/restore.mjs $OUT/poker.db (ver docs/DEPLOY_VPS.md)"
