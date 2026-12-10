#!/usr/bin/env bash
# Único caminho de publicação do Submundo Poker. Timer systemd, comando manual e rollback usam este script.
#   deploy.sh                 publica a ponta atual da main
#   deploy.sh <sha>           publica um commit que já esteja na main (reaplicar ou voltar de propósito)
#   deploy.sh --rollback      volta para a release anterior (link "previous")
#   deploy.sh --status        mostra release ativa, anterior, SHA servido e últimas linhas do log
# Rode como root. Pode ser repetido: o mesmo SHA já ativo e saudável termina sem fazer nada.
# Caminhos e funções: docs/DEPLOY_VPS.md. Nenhum segredo passa por aqui (o /etc/poker.env só é lido para achar DB_PATH).
set -Eeuo pipefail

ROOT="${SUBMUNDO_ROOT:-/srv/submundo}"          # raiz do deploy: mirror, releases e links
REPO_URL="${REPO_URL:-https://github.com/hktransportessp-oss/poker.git}"
BRANCH="${BRANCH:-main}"
SERVICE="${SERVICE:-poker}"                     # unidade systemd do backend
ENV_FILE="${ENV_FILE:-/etc/poker.env}"
LOG="${DEPLOY_LOG:-/var/log/submundo-deploy.log}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/submundo}"
API_URL="${API_URL:-http://127.0.0.1:3000}"     # backend direto
WEB_URL="${WEB_URL:-http://127.0.0.1}"          # passa pelo Nginx (site, /api e /ws)
KEEP="${KEEP_RELEASES:-5}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-40}"
RUN_TESTS="${RUN_TESTS:-0}"                     # 1 = roda os testes do backend antes de ativar (lento)
SYSTEMCTL="${SYSTEMCTL:-systemctl}"
APP_GROUP="${APP_GROUP:-deploy}"

MIRROR="$ROOT/repo.git"; REL="$ROOT/releases"; CUR="$ROOT/current"; PREV="$ROOT/previous"; FAILED="$ROOT/failed-sha"

log() { printf '%s %s\n' "$(date -Is)" "$*" | tee -a "$LOG" >&2; }
die() { log "ERRO: $*"; exit 1; }
active_sha() { [ -L "$CUR" ] && basename "$(readlink -f "$CUR")" || echo none; }
prev_sha() { [ -L "$PREV" ] && basename "$(readlink -f "$PREV")" || echo none; }
switch_link() { ln -sfn "$2" "$1.tmp" && mv -T "$1.tmp" "$1"; }   # troca atômica do link
served_api_sha() { curl -fsS -m 5 "$API_URL/api/version" 2>/dev/null | sed -n 's/.*"sha":"\([0-9a-f]*\)".*/\1/p'; }
served_web_sha() { curl -fsS -m 5 "$WEB_URL/version.json" 2>/dev/null | sed -n 's/.*"sha":"\([0-9a-f]*\)".*/\1/p'; }

mkdir -p "$ROOT" "$REL" "$(dirname "$LOG")"; touch "$LOG"

if [ "${1:-}" = "--status" ]; then
  echo "ativa:    $(active_sha)"; echo "anterior: $(prev_sha)"
  echo "API:      $(served_api_sha || true)"; echo "site:     $(served_web_sha || true)"
  echo "falhou:   $(cat "$FAILED" 2>/dev/null || echo -)"; echo "--- log"; tail -n 15 "$LOG"; exit 0
fi

[ "$(id -u)" -eq 0 ] || die "rode como root (sudo)."
exec 9>"$ROOT/deploy.lock"
flock -n 9 || { log "outro deploy em andamento; nada a fazer"; exit 0; }

verify() { # $1 = SHA esperado. Valida backend, API, site pelo Nginx e WebSocket juntos.
  local want="$1" i api web
  for i in $(seq 1 "$HEALTH_TIMEOUT"); do
    curl -fsS -m 3 "$API_URL/health" >/dev/null 2>&1 && break; sleep 1
  done
  curl -fsS -m 3 "$API_URL/health" >/dev/null 2>&1 || { echo "backend não respondeu /health"; return 1; }
  api="$(served_api_sha)"; [ "$api" = "$want" ] || { echo "API serve ${api:-nada}, esperado $want"; return 1; }
  if [ "${SKIP_WEB_CHECK:-0}" != "1" ]; then
    web="$(served_web_sha)"; [ "$web" = "$want" ] || { echo "site serve ${web:-nada}, esperado $want"; return 1; }
    curl -fsS -m 5 "$WEB_URL/" | grep -q '<div id="root"' || { echo "home não traz o app"; return 1; }
    curl -fsS -m 5 "$WEB_URL/api/version" >/dev/null || { echo "Nginx não encaminha /api"; return 1; }
  fi
  ( cd "$CUR/backend" && API_URL="${WS_URL:-$WEB_URL}" node -e '
    const WebSocket = require("ws"); const u = process.env.API_URL.replace(/^http/, "ws") + "/ws";
    const w = new WebSocket(u); const t = setTimeout(() => process.exit(2), 5000);
    w.on("open", () => { clearTimeout(t); w.close(); process.exit(0); }); w.on("error", () => process.exit(3));
  ' ) 2>/dev/null || { echo "WebSocket /ws não abriu"; return 1; }
}

restart_and_verify() { # $1 = SHA
  "$SYSTEMCTL" restart "$SERVICE" 9>&- || { echo "systemctl restart falhou"; return 1; }
  verify "$1"
}

if [ "${1:-}" = "--rollback" ]; then
  P="$(prev_sha)"; A="$(active_sha)"
  [ "$P" != none ] && [ -d "$REL/$P" ] || die "não há release anterior para voltar"
  log "ROLLBACK iniciado: $A -> $P"
  switch_link "$CUR" "$REL/$P"; switch_link "$PREV" "$REL/$A"
  if out="$(restart_and_verify "$P")"; then log "ROLLBACK ok: ativa=$P"; else log "ERRO no rollback: $out"; exit 1; fi
  exit 0
fi

# ---- deploy
STARTED="$(date -Is)"
[ -d "$MIRROR" ] || { log "clonando $REPO_URL"; git clone -q --mirror "$REPO_URL" "$MIRROR"; }
git --git-dir="$MIRROR" fetch -q --prune origin "+refs/heads/*:refs/heads/*" || die "git fetch falhou"
EXPLICIT=0; WANT="${1:-}"
if [ -n "$WANT" ]; then EXPLICIT=1; else WANT="refs/heads/$BRANCH"; fi
SHA="$(git --git-dir="$MIRROR" rev-parse --verify "$WANT^{commit}" 2>/dev/null)" || die "commit/ref inválido: $WANT"
if [ "$EXPLICIT" = 1 ] && [ "${ALLOW_NON_MAIN:-0}" != 1 ]; then
  git --git-dir="$MIRROR" merge-base --is-ancestor "$SHA" "refs/heads/$BRANCH" || die "$SHA não está na $BRANCH (use ALLOW_NON_MAIN=1 só em teste)"
fi
ACTIVE="$(active_sha)"
if [ "$EXPLICIT" = 0 ] && [ "$(cat "$FAILED" 2>/dev/null || true)" = "$SHA" ]; then exit 0; fi   # não repete a cada 2 min um SHA que já falhou
if [ "$SHA" = "$ACTIVE" ] && verify "$SHA" >/dev/null 2>&1; then
  [ "$EXPLICIT" = 1 ] && log "deploy $SHA: já ativo e saudável; nada a fazer"; exit 0
fi

log "DEPLOY início: solicitado=$SHA ativo=$ACTIVE"
if [ ! -f "$REL/$SHA/.ready" ]; then
  T="$REL/.building-$SHA"; rm -rf "$T"; mkdir -p "$T"
  trap 'rm -rf "$T"' EXIT
  git --git-dir="$MIRROR" archive "$SHA" | tar -x -C "$T"
  printf '{"sha":"%s","branch":"%s","builtAt":"%s"}\n' "$SHA" "$BRANCH" "$(date -u +%FT%TZ)" > "$T/VERSION.json"
  ( cd "$T/backend" && npm ci --omit=dev --no-audit --no-fund --loglevel=error ) || { echo "$SHA" > "$FAILED"; die "npm ci do backend falhou em $SHA"; }
  ( cd "$T/frontend" && npm ci --no-audit --no-fund --loglevel=error && VITE_API_BASE=same-origin npm run build ) || { echo "$SHA" > "$FAILED"; die "build do frontend falhou em $SHA"; }
  [ -f "$T/frontend/dist/index.html" ] || { echo "$SHA" > "$FAILED"; die "dist/index.html ausente"; }
  # todo asset citado pelo index precisa existir no disco antes de ativar
  while read -r a; do [ -f "$T/frontend/dist/$a" ] || { echo "$SHA" > "$FAILED"; die "asset ausente no build: $a"; }; done \
    < <(grep -oE '(src|href)="/[^"]+\.(js|css)"' "$T/frontend/dist/index.html" | sed -E 's/^(src|href)="\/(.*)"$/\2/')
  cp "$T/VERSION.json" "$T/frontend/dist/version.json"
  ( cd "$T/backend" && node --check server.js ) || { echo "$SHA" > "$FAILED"; die "server.js com erro de sintaxe"; }
  if [ "$RUN_TESTS" = 1 ]; then ( cd "$T/backend" && npm ci --no-audit --no-fund --loglevel=error && npm test ) || { echo "$SHA" > "$FAILED"; die "testes falharam em $SHA"; }; fi
  chgrp -R "$APP_GROUP" "$T" 2>/dev/null || true; chmod -R g+rX,o+rX "$T"
  touch "$T/.ready"; rm -rf "$REL/$SHA"; mv "$T" "$REL/$SHA"; trap - EXIT
  log "release $SHA construída"
fi

# backup do banco antes de ativar código novo (migrações só andam para frente)
DBP="$(sed -n 's/^DB_PATH=//p' "$ENV_FILE" 2>/dev/null | tail -n1 || true)"
if [ -n "$DBP" ] && [ -f "$DBP" ]; then
  mkdir -p "$BACKUP_DIR"; B="$BACKUP_DIR/pre-deploy-${SHA:0:7}-$(date +%Y%m%d-%H%M%S).db"
  ( cd "$REL/$SHA/backend" && DB_PATH="$DBP" node scripts/backup.mjs "$B" >/dev/null ) || die "backup do banco falhou; deploy cancelado"
  log "backup do banco: $B"
fi

# cabeçalhos de segurança do Nginx acompanham a release (só se o site já inclui o snippet; ver install.sh)
SNIP=/etc/nginx/snippets/submundo-headers.conf; NEW_SNIP="$REL/$SHA/deploy/nginx-headers.conf"
if [ -f "$SNIP" ] && [ -f "$NEW_SNIP" ] && ! cmp -s "$SNIP" "$NEW_SNIP" && command -v nginx >/dev/null; then
  cp "$SNIP" "$SNIP.prev"; cp "$NEW_SNIP" "$SNIP"
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx && log "cabeçalhos do Nginx atualizados"
  else cp "$SNIP.prev" "$SNIP"; log "AVISO: cabeçalhos novos do Nginx não passaram no nginx -t; mantidos os anteriores"; fi
fi

OLD_TARGET="$( [ -L "$CUR" ] && readlink -f "$CUR" || true )"
switch_link "$CUR" "$REL/$SHA"
if out="$(restart_and_verify "$SHA")"; then
  [ -n "$OLD_TARGET" ] && [ "$OLD_TARGET" != "$REL/$SHA" ] && switch_link "$PREV" "$OLD_TARGET"
  rm -f "$FAILED"
  log "DEPLOY ok: inicio=$STARTED solicitado=$SHA ativo=$(active_sha) api=$(served_api_sha) site=$(served_web_sha || echo n/a) anterior=$(prev_sha)"
else
  log "ERRO na verificação: $out"; echo "$SHA" > "$FAILED"
  if [ -n "$OLD_TARGET" ]; then
    switch_link "$CUR" "$OLD_TARGET"; "$SYSTEMCTL" restart "$SERVICE" 9>&- || true
    if back="$(verify "$(basename "$OLD_TARGET")")"; then log "restaurada a release anterior $(basename "$OLD_TARGET") e verificada; SHA $SHA marcado como falho"
    else log "ERRO: release anterior restaurada, mas a verificação falhou: $back"; fi
  fi
  exit 1
fi

# limpeza: mantém as KEEP mais recentes, a ativa e a anterior
ls -1dt "$REL"/*/ 2>/dev/null | sed 's#/$##' | tail -n +$((KEEP + 1)) | while read -r d; do
  case "$(basename "$d")" in "$(active_sha)"|"$(prev_sha)") ;; *) rm -rf "$d";; esac
done
