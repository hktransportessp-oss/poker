#!/usr/bin/env bash
# Atualização automática: roda a cada 2 minutos (cron) e só faz algo quando a main do GitHub tem commit novo.
# Instala dependências, gera o site e reinicia o serviço (com desligamento seguro). Rode como root.
#   */2 * * * * root /home/deploy/submundo-poker/deploy/auto-update.sh >> /var/log/submundo-deploy.log 2>&1
set -euo pipefail
REPO_DIR="${REPO_DIR:-/home/deploy/submundo-poker}"
BRANCH="${BRANCH:-main}"
cd "$REPO_DIR"
git config --global --add safe.directory "$REPO_DIR" 2>/dev/null || true
git fetch -q origin "$BRANCH"
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH")"
[ "$LOCAL" = "$REMOTE" ] && exit 0

exec 9>/var/lock/submundo-deploy.lock
flock -n 9 || { echo "$(date -Is) deploy anterior ainda rodando, pulando"; exit 0; }

echo "$(date -Is) deploy ${LOCAL:0:7} -> ${REMOTE:0:7}"
git checkout -q "$BRANCH"
git merge --ff-only "origin/$BRANCH"
if bash deploy/install.sh; then
  sleep 3
  if curl -fsS http://127.0.0.1:3000/health >/dev/null; then echo "$(date -Is) deploy ok ${REMOTE:0:7}"
  else echo "$(date -Is) ERRO: servidor não respondeu depois do deploy ${REMOTE:0:7}"; exit 1; fi
else
  echo "$(date -Is) ERRO: install.sh falhou em ${REMOTE:0:7} (veja journalctl -u poker)"; exit 1
fi
