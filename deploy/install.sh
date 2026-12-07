#!/usr/bin/env bash
# Instala/atualiza o Submundo Poker numa VPS Ubuntu 22.04/24.04. Rode como root:
#   sudo bash deploy/install.sh seudominio.com.br     (com domínio)
#   sudo bash deploy/install.sh                        (só pelo IP, sem HTTPS)
# Pode ser repetido sem problema (idempotente). Não grava nenhum segredo: o /etc/poker.env você edita à mão.
set -euo pipefail

DOMAIN="${1:-_}"
APP_USER=deploy
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR=/home/$APP_USER/submundo-poker
WEB_DIR=/var/www/submundo
DATA_DIR=/var/lib/submundo
ENV_FILE=/etc/poker.env

[ "$(id -u)" -eq 0 ] || { echo "Rode como root (sudo)."; exit 1; }

echo "==> Pacotes do sistema"
apt-get update -y
apt-get install -y nginx git ufw curl ca-certificates sqlite3 certbot python3-certbot-nginx

echo "==> Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Usuário $APP_USER e pastas"
id "$APP_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$APP_USER"
mkdir -p "$DATA_DIR" "$WEB_DIR" /var/backups/submundo
chown "$APP_USER:$APP_USER" "$DATA_DIR" /var/backups/submundo

echo "==> Código em $APP_DIR"
if [ "$REPO_DIR" != "$APP_DIR" ]; then
  mkdir -p "$APP_DIR"
  rsync -a --delete --exclude node_modules --exclude dist --exclude .git "$REPO_DIR"/ "$APP_DIR"/ 2>/dev/null \
    || { apt-get install -y rsync && rsync -a --delete --exclude node_modules --exclude dist --exclude .git "$REPO_DIR"/ "$APP_DIR"/; }
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "==> Dependências do backend"
sudo -u "$APP_USER" bash -c "cd '$APP_DIR/backend' && npm ci --omit=dev"

echo "==> Build do frontend (mesmo domínio)"
sudo -u "$APP_USER" bash -c "cd '$APP_DIR/frontend' && npm ci && VITE_API_BASE=same-origin npm run build"
rsync -a --delete "$APP_DIR/frontend/dist"/ "$WEB_DIR"/
chmod -R a+rX "$WEB_DIR"

echo "==> Arquivo de configuração $ENV_FILE"
if [ ! -f "$ENV_FILE" ]; then
  cp "$APP_DIR/deploy/poker.env.example" "$ENV_FILE"
  echo "   Criado a partir do exemplo."
else
  echo "   Já existe, mantido."
fi
chown root:"$APP_USER" "$ENV_FILE"; chmod 640 "$ENV_FILE"
# Garante as duas chaves que a VPS precisa, sem tocar nas suas (nenhum valor secreto é gravado aqui).
grep -q '^DB_PATH=' "$ENV_FILE" || echo "DB_PATH=$DATA_DIR/poker.db" >> "$ENV_FILE"
grep -q '^HOST=' "$ENV_FILE" || echo "HOST=127.0.0.1" >> "$ENV_FILE"
grep -q '^PORT=' "$ENV_FILE" || echo "PORT=3000" >> "$ENV_FILE"
# Se já havia banco dentro da pasta do código, copia uma vez para o local persistente.
if [ -f "$APP_DIR/backend/data/poker.db" ] && [ ! -f "$DATA_DIR/poker.db" ] && grep -q "^DB_PATH=$DATA_DIR/poker.db" "$ENV_FILE"; then
  cp "$APP_DIR/backend/data/poker.db" "$DATA_DIR/poker.db" && chown "$APP_USER:$APP_USER" "$DATA_DIR/poker.db"
  echo "   Banco existente copiado para $DATA_DIR."
fi
if ! grep -q '^ADMIN_USERNAME=.\+' "$ENV_FILE" || ! grep -q '^ADMIN_PASSWORD=.\{8,\}' "$ENV_FILE" \
   || grep -q '^ADMIN_\(USERNAME\|PASSWORD\)=troque' "$ENV_FILE"; then
  echo
  echo "PARE AQUI: defina o administrador em $ENV_FILE (ADMIN_USERNAME e ADMIN_PASSWORD com 8+ caracteres):"
  echo "   nano $ENV_FILE"
  echo "Depois rode este script de novo. O serviço ainda não foi iniciado."
  exit 1
fi

echo "==> Serviço systemd"
cp "$APP_DIR/deploy/poker.service" /etc/systemd/system/poker.service
systemctl daemon-reload
systemctl enable poker >/dev/null
systemctl reset-failed poker 2>/dev/null || true
systemctl restart poker

echo "==> nginx"
# Só cria o site se ainda não existe: reescrever apagaria o bloco HTTPS que o certbot adicionou.
# Para recriar de propósito: FORCE_NGINX=1 sudo bash deploy/install.sh seudominio.com.br
if [ ! -f /etc/nginx/sites-available/submundo ] || [ "${FORCE_NGINX:-0}" = "1" ]; then
  sed "s/__DOMINIO__/$DOMAIN/" "$APP_DIR/deploy/nginx-poker.conf" > /etc/nginx/sites-available/submundo
fi
ln -sf /etc/nginx/sites-available/submundo /etc/nginx/sites-enabled/submundo
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "==> Backup diário do banco (03:30)"
cat >/etc/cron.d/submundo-backup <<CRON
30 3 * * * $APP_USER cd $APP_DIR/backend && DB_PATH=$DATA_DIR/poker.db /usr/bin/node scripts/backup.mjs /var/backups/submundo/poker-\$(date +\%F).db >/dev/null 2>&1 && find /var/backups/submundo -name 'poker-*.db' -mtime +14 -delete
CRON
chmod 644 /etc/cron.d/submundo-backup

echo "==> Firewall"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw deny 3000 >/dev/null 2>&1 || true
ufw --force enable >/dev/null

sleep 2
echo
systemctl --no-pager --lines=0 status poker || true
curl -fsS http://127.0.0.1:3000/health && echo " <- backend ok"
echo
if [ "$DOMAIN" != "_" ]; then
  echo "HTTPS: sudo certbot --nginx -d $DOMAIN"
else
  echo "Sem domínio: o site está em HTTP. Aponte um domínio para esta VPS e rode: sudo bash deploy/install.sh seudominio.com.br && sudo certbot --nginx -d seudominio.com.br"
fi
