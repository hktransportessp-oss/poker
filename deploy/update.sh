#!/usr/bin/env bash
# Atualiza o site depois de um novo commit no GitHub. Rode como root, de dentro da pasta do projeto:
#   cd /home/deploy/submundo-poker && sudo bash deploy/update.sh
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sudo -u deploy git -C "$APP_DIR" pull --ff-only
bash "$APP_DIR/deploy/install.sh" "${1:-_}"
