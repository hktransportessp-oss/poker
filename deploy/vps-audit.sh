#!/usr/bin/env bash
# Auditoria SOMENTE LEITURA da VPS: mostra o que está no ar, o que agenda deploys e como o Nginx serve cada entrada.
# Não altera nada e não imprime valores de segredos. Rode como root e cole a saída:
#   sudo bash deploy/vps-audit.sh [dominio] [checkout]   (padrões: submundopoker.tech, /home/deploy/submundo-poker)
DOM="${1:-submundopoker.tech}"; CO="${2:-/home/deploy/submundo-poker}"
sec() { printf '\n===== %s\n' "$*"; }
sec "Checkout $CO"
git -C "$CO" config --global --add safe.directory "$CO" 2>/dev/null
git -C "$CO" log -1 --format='HEAD %H %s' 2>&1; git -C "$CO" fetch -q origin main 2>&1 | tail -2
git -C "$CO" log -1 --format='origin/main %H %s' origin/main 2>&1
git -C "$CO" rev-list --left-right --count HEAD...origin/main 2>&1
git -C "$CO" status --short 2>&1 | head -80
sec "Processo do backend"
systemctl status poker --no-pager -l 2>&1 | head -12
pid="$(systemctl show -p MainPID --value poker 2>/dev/null)"; [ -n "$pid" ] && [ "$pid" != 0 ] && { echo "cwd real: $(readlink -f /proc/$pid/cwd)"; ss -tlnp 2>/dev/null | grep ":3000 "; }
systemctl cat poker 2>&1 | grep -E 'WorkingDirectory|ExecStart|EnvironmentFile'
sec "Agendamentos de deploy"
ls -l /etc/cron.d/ 2>&1; grep -rH "submundo\|auto-update\|git pull" /etc/cron.d /var/spool/cron 2>/dev/null
systemctl list-timers --all --no-pager 2>&1 | grep -i "submundo\|poker" ; crontab -l -u deploy 2>&1 | head
ls -l /var/log/submundo-deploy.log 2>&1; tail -n 20 /var/log/submundo-deploy.log 2>&1
sec "Nginx efetivo (server_name, root, proxy)"
nginx -T 2>/dev/null | grep -E 'configuration file|server_name|listen|root |proxy_pass|ssl_certificate ' | grep -v '^#'
sec "O que cada entrada serve"
for u in "http://127.0.0.1/" "http://179.66.153.167/" "http://$DOM/" "https://$DOM/"; do
  printf '%s -> ' "$u"; curl -sk -m 8 -o /tmp/aud.html -w '%{http_code} ' -H "Host: ${u#*//}" "${u%%/}/" 2>&1 | head -c 40
  printf ' %s\n' "$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' /tmp/aud.html | head -1)"
done
curl -sk -m 5 "https://$DOM/version.json"; echo; curl -s -m 5 http://127.0.0.1:3000/api/version; echo
sec "Assets em disco"
ls -d /var/www/submundo*/assets/index-*.js /srv/submundo/releases/*/frontend/dist/assets/index-*.js 2>/dev/null
sec "Certificado"
echo | openssl s_client -servername "$DOM" -connect "$DOM:443" 2>/dev/null | openssl x509 -noout -subject -issuer -dates 2>&1
sec "Persistência (só caminhos e tamanhos)"
ls -l /etc/poker.env 2>&1 | awk '{print $1,$3,$4,$NF}'; grep -o '^[A-Z_]*=' /etc/poker.env 2>/dev/null | tr -d '=' | tr '\n' ' '; echo
dbp="$(sed -n 's/^DB_PATH=//p' /etc/poker.env 2>/dev/null | tail -1)"; ls -l "$dbp" 2>&1; ls -lh /var/backups/submundo 2>&1 | tail -5; ls -d /home/deploy/submundo-poker/backend/data 2>&1
