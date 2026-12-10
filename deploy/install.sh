#!/usr/bin/env bash
# Prepara o sistema do Submundo Poker numa VPS Ubuntu (pacotes, usuário, serviço, Nginx, backup, timer) e faz o primeiro deploy.
# O código nunca é copiado daqui: quem publica é deploy/deploy.sh. Rode como root:
#   sudo bash deploy/install.sh seudominio.com.br     (com domínio)
#   sudo bash deploy/install.sh                        (só pelo IP, sem HTTPS)
# Pode ser repetido sem problema (idempotente). Não grava nenhum segredo: o /etc/poker.env você edita à mão.
set -euo pipefail

DOMAIN="${1:-_}"
APP_USER=deploy
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT=/srv/submundo                 # releases, link current/previous e mirror do GitHub (ver docs/DEPLOY_VPS.md)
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
mkdir -p "$DATA_DIR" "$ROOT/releases" /var/backups/submundo
chown "$APP_USER:$APP_USER" "$DATA_DIR" /var/backups/submundo

echo "==> Arquivo de configuração $ENV_FILE"
if [ ! -f "$ENV_FILE" ]; then
  cp "$REPO_DIR/deploy/poker.env.example" "$ENV_FILE"
  echo "   Criado a partir do exemplo."
else
  echo "   Já existe, mantido."
fi
chown root:"$APP_USER" "$ENV_FILE"; chmod 640 "$ENV_FILE"
# Garante as duas chaves que a VPS precisa, sem tocar nas suas (nenhum valor secreto é gravado aqui).
grep -q '^DB_PATH=' "$ENV_FILE" || echo "DB_PATH=$DATA_DIR/poker.db" >> "$ENV_FILE"
grep -q '^HOST=' "$ENV_FILE" || echo "HOST=127.0.0.1" >> "$ENV_FILE"
grep -q '^PORT=' "$ENV_FILE" || echo "PORT=3000" >> "$ENV_FILE"
if ! grep -q '^ADMIN_USERNAME=.\+' "$ENV_FILE" || ! grep -q '^ADMIN_PASSWORD=.\{8,\}' "$ENV_FILE" \
   || grep -q '^ADMIN_\(USERNAME\|PASSWORD\)=troque' "$ENV_FILE"; then
  echo
  echo "PARE AQUI: defina o administrador em $ENV_FILE (ADMIN_USERNAME e ADMIN_PASSWORD com 8+ caracteres):"
  echo "   nano $ENV_FILE"
  echo "Depois rode este script de novo. O serviço ainda não foi iniciado."
  exit 1
fi

# Chaves geradas no próprio servidor (nunca no Git): fotos dos documentos e notificações push.
# Se o app já criou as chaves em arquivo (versões anteriores), elas vão para o env sem trocar o valor:
# trocar a chave de push invalida todos os aparelhos; trocar a dos documentos deixa as fotos ilegíveis.
if ! grep -q '^KYC_ENC_KEY=.\+' "$ENV_FILE"; then
  if [ -s "$DATA_DIR/kyc.key" ]; then echo "KYC_ENC_KEY=$(tr -d '\n' < "$DATA_DIR/kyc.key")" >> "$ENV_FILE"
  else echo "KYC_ENC_KEY=$(openssl rand -hex 32)" >> "$ENV_FILE"; fi
  echo "   KYC_ENC_KEY gravada em $ENV_FILE"
fi
NEED_VAPID=0; grep -q '^VAPID_PRIVATE_KEY=.\+' "$ENV_FILE" || NEED_VAPID=1
grep -q '^ALLOWED_ORIGINS=' "$ENV_FILE" || { [ "$DOMAIN" != "_" ] && echo "ALLOWED_ORIGINS=https://$DOMAIN,http://$DOMAIN" >> "$ENV_FILE"; } || true

echo "==> Comando de deploy e timer"
install -m 755 "$REPO_DIR/deploy/deploy.sh" /usr/local/sbin/submundo-deploy
cp "$REPO_DIR/deploy/poker.service" /etc/systemd/system/poker.service
cp "$REPO_DIR/deploy/submundo-deploy.service" "$REPO_DIR/deploy/submundo-deploy.timer" /etc/systemd/system/
rm -f /etc/cron.d/submundo-deploy                       # agendamento antigo (auto-update.sh): só o timer publica
systemctl daemon-reload

echo "==> Primeiro deploy (release da main em $ROOT)"
SUBMUNDO_ROOT="$ROOT" SKIP_WEB_CHECK=1 WEB_URL=http://127.0.0.1:3000 /usr/local/sbin/submundo-deploy
systemctl enable poker >/dev/null

if [ "$NEED_VAPID" = 1 ]; then
  if [ -s "$DATA_DIR/vapid.json" ]; then KEYS="$(cat "$DATA_DIR/vapid.json")"
  else KEYS="$(cd "$ROOT/current/backend" && node -e "process.stdout.write(JSON.stringify(require('web-push').generateVAPIDKeys()))")"; fi
  PUB="$(printf '%s' "$KEYS" | sed -n 's/.*"publicKey":"\([^"]*\)".*/\1/p')"
  PRIV="$(printf '%s' "$KEYS" | sed -n 's/.*"privateKey":"\([^"]*\)".*/\1/p')"
  if [ -n "$PUB" ] && [ -n "$PRIV" ]; then
    printf 'VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n' "$PUB" "$PRIV" >> "$ENV_FILE"
    echo "   chaves de push (VAPID) gravadas em $ENV_FILE"; systemctl restart poker
  fi
fi

echo "==> nginx"
mkdir -p /etc/nginx/snippets
cp "$REPO_DIR/deploy/nginx-headers.conf" /etc/nginx/snippets/submundo-headers.conf
SITE=/etc/nginx/sites-available/submundo
# Cria o site se não existe ou se é da versão antiga sem HTTPS. Com HTTPS (bloco do certbot) não reescreve sozinho:
#   FORCE_NGINX=1 sudo bash deploy/install.sh seudominio.com.br && sudo certbot --nginx -d seudominio.com.br
# (o certbot reaproveita o certificado que já existe).
if [ ! -f "$SITE" ] || [ "${FORCE_NGINX:-0}" = "1" ] || { ! grep -q 'submundo-nginx v2' "$SITE" && ! grep -q 'ssl_certificate' "$SITE"; }; then
  [ -f "$SITE" ] && cp "$SITE" "$SITE.bak-$(date +%Y%m%d%H%M%S)"
  sed "s/__DOMINIO__/$DOMAIN/" "$REPO_DIR/deploy/nginx-poker.conf" > "$SITE"
elif ! grep -q 'submundo-nginx v2' "$SITE"; then
  echo "   AVISO: o site do Nginx é da versão antiga e tem HTTPS. Para atualizar (cabeçalhos de segurança, app instalável):"
  echo "   FORCE_NGINX=1 sudo bash deploy/install.sh $DOMAIN && sudo certbot --nginx -d $DOMAIN"
fi
ln -sf /etc/nginx/sites-available/submundo /etc/nginx/sites-enabled/submundo
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx
systemctl enable --now submundo-deploy.timer

echo "==> Backup diário (03:30): banco, fotos dos documentos, chaves e /etc/poker.env"
install -m 755 "$REPO_DIR/deploy/backup.sh" /usr/local/sbin/submundo-backup
mkdir -p /var/backups/submundo; chmod 700 /var/backups/submundo
cat >/etc/cron.d/submundo-backup <<CRON
30 3 * * * root SUBMUNDO_ROOT=$ROOT /usr/local/sbin/submundo-backup >>/var/log/submundo-backup.log 2>&1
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
