#!/bin/bash
# Uso: bash e2e/qa_cartas_run.sh  (sobe um backend temporário na porta 3911 com fichas compradas no sandbox)
# sobe o backend, roda as fases do teste e reinicia no meio
set -u
DIR=$(mktemp -d)
export DB_PATH=$DIR/poker.db PORT=3911 PURCHASED_WALLET=local PAYMENTS_MODE=sandbox PAYMENTS_WEBHOOK_SECRET=segredo-qa ADMIN_USERNAME=Dono ADMIN_PASSWORD=senhaAdmin1 RATE_LIMIT_MULTIPLIER=50 SECURITY_SAME_IP=allow NODE_ENV=development
cd "$(dirname "$0")/../backend"
start() { node server.js > $DIR/server.log 2>&1 & echo $! > $DIR/pid; for i in $(seq 1 50); do curl -s localhost:3911/health >/dev/null && break; sleep 0.2; done; }
start
curl -s -X POST localhost:3911/api/register -H 'content-type: application/json' -d '{"username":"Dono","password":"senhaAdmin1"}' >/dev/null
cd ..
node e2e/qa_cartas_ws.mjs 3911 segredo-qa jogo; A=$?
node e2e/qa_cartas_ws.mjs 3911 segredo-qa antes-reinicio; B=$?
kill $(cat $DIR/pid); sleep 1
cd backend; start; cd ..
node e2e/qa_cartas_ws.mjs 3911 segredo-qa depois-reinicio; C=$?
grep -i "truco/pife\|erro\|error" $DIR/server.log | grep -v ExperimentalWarning | head -10
kill $(cat $DIR/pid)
echo "fases: $A $B $C"
