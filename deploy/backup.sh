#!/usr/bin/env bash
# Backup diário do Submundo Poker (cron às 03:30, instalado pelo install.sh). Rode como root.
#   1. banco SQLite (cópia consistente com VACUUM INTO, pelo scripts/backup.mjs)
#   2. arquivos que o banco não guarda: fotos dos documentos (kyc/, cifradas), chaves geradas pelo app
#      (vapid.json, kyc.key, se existirem) e o /etc/poker.env (que guarda as chaves e o administrador)
# Sem o item 2, um servidor novo restaura o banco mas não abre as fotos e perde as notificações push.
# Os arquivos ficam em /var/backups/submundo (só root lê) por 14 dias. Copie-os para fora da VPS.
set -Eeuo pipefail
ROOT="${SUBMUNDO_ROOT:-/srv/submundo}"
ENV_FILE="${ENV_FILE:-/etc/poker.env}"
DEST="${BACKUP_DIR:-/var/backups/submundo}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
DBP="$(sed -n 's/^DB_PATH=//p' "$ENV_FILE" 2>/dev/null | tail -n1)"
[ -n "$DBP" ] || { echo "DB_PATH não encontrado em $ENV_FILE"; exit 1; }
DATA="$(dirname "$DBP")"
STAMP="$(date +%F)"
umask 077
mkdir -p "$DEST"; chmod 700 "$DEST"

( cd "$ROOT/current/backend" && DB_PATH="$DBP" "${NODE_BIN:-node}" scripts/backup.mjs "$DEST/poker-$STAMP.db" >/dev/null )

LIST=()
for f in kyc vapid.json kyc.key; do [ -e "$DATA/$f" ] && LIST+=("$f"); done
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cp "$ENV_FILE" "$TMP/poker.env"
tar -czf "$DEST/arquivos-$STAMP.tar.gz" -C "$TMP" poker.env ${LIST[@]+-C "$DATA" "${LIST[@]}"}
chmod 600 "$DEST"/poker-"$STAMP".db "$DEST"/arquivos-"$STAMP".tar.gz

find "$DEST" -maxdepth 1 \( -name 'poker-*.db' -o -name 'arquivos-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
echo "backup ok: $DEST/poker-$STAMP.db e arquivos-$STAMP.tar.gz (${LIST[*]:-sem arquivos extras} + poker.env)"
