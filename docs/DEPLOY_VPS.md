# Publicar o Submundo Poker numa VPS (Ubuntu 22.04/24.04)

Tudo roda numa única máquina: **nginx** (site + HTTPS) → **Node** (backend, só em 127.0.0.1:3000) → **SQLite** em `/var/lib/submundo`.

## Por que o erro `Cannot find package 'express'`
`node_modules` e `frontend/dist` não vão para o GitHub. Depois de baixar o projeto é preciso instalar as dependências e gerar o site. O `deploy/install.sh` faz as duas coisas.

## Primeira instalação
```bash
# como root, dentro da pasta do projeto (ex.: /home/deploy/submundo-poker)
git pull
sudo bash deploy/install.sh              # só pelo IP (HTTP)
# ou, com domínio apontado para o IP da VPS:
sudo bash deploy/install.sh seudominio.com.br
```
1. Na primeira vez o script cria `/etc/poker.env` e **para**, pedindo o administrador. Edite com `nano /etc/poker.env` (`ADMIN_USERNAME`, `ADMIN_PASSWORD` com 8+ caracteres, `REGISTRATION_MODE`) e rode o script de novo.
2. Ele instala Node 22 e nginx, cria o usuário `deploy`, instala as dependências, gera o site, cria o serviço `poker`, configura o nginx, o firewall (a porta 3000 fica fechada para fora) e o backup diário.
3. Com domínio: `sudo certbot --nginx -d seudominio.com.br` ativa o HTTPS. **Faça isso antes de abrir para jogadores**: sem HTTPS, senhas e CPF trafegam sem proteção.

O script pode ser repetido sem problema. Ele não grava segredos e não reescreve o nginx depois que o certbot o alterou (para recriar: `FORCE_NGINX=1 sudo bash deploy/install.sh dominio`).

## Atualização automática
`deploy/auto-update.sh` consulta a `main` a cada 2 minutos e, só quando há commit novo, instala dependências, gera o site e reinicia o serviço. Ative uma vez (como root):
```bash
echo '*/2 * * * * root /home/deploy/submundo-poker/deploy/auto-update.sh >> /var/log/submundo-deploy.log 2>&1' > /etc/cron.d/submundo-deploy
tail -f /var/log/submundo-deploy.log     # cada deploy aparece aqui, com "deploy ok" ou "ERRO"
```
Se o agendamento atual da VPS só faz `git pull`, troque-o por este: sem `npm ci` e sem build, mudanças de dependências e de frontend não aparecem.

O serviço atende o `SIGTERM` com **desligamento seguro**: para de aceitar conexões novas, espera as mãos em andamento terminarem (até 60 s, ajustável por `SHUTDOWN_GRACE_MS`) e sai. Por isso um deploy no meio do jogo não corta a mão.

## Atualizar à mão depois de um PR mesclado
```bash
cd /home/deploy/submundo-poker && sudo bash deploy/update.sh
```

## Conferir
```bash
systemctl status poker --no-pager
journalctl -u poker -n 30 --no-pager
curl -s http://127.0.0.1:3000/health        # {"ok":true}
curl -I http://SEU-DOMINIO/                 # 200
ss -tlnp | grep 3000                        # deve mostrar 127.0.0.1:3000, nunca 0.0.0.0
```

## Como o site fala com o servidor
O build da VPS usa `VITE_API_BASE=same-origin`: a API fica em `/api`, o jogo em `wss://seudominio/ws` e o nginx repassa os dois ao backend. Sem a variável, o build continua apontando para o Render (comportamento anterior).

## Dados e backup
- Banco: `/var/lib/submundo/poker.db` (fora da pasta do código, sobrevive a atualizações).
- Backup diário às 03:30 em `/var/backups/submundo` (14 dias). **Copie esses arquivos para fora da VPS** (outro servidor, bucket ou seu computador) e teste uma restauração (`backend/scripts/restore.mjs`).
- Ative também o backup/snapshot da própria Hostinger.

## Variáveis (`/etc/poker.env`)
`PORT`, `HOST` (127.0.0.1 na VPS), `DB_PATH`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `REGISTRATION_MODE` (off | declared | required), `ALLOWED_ORIGINS` (só se o site ficar em outro domínio). Nunca commite esse arquivo.

## Login e tentativas erradas
5 senhas erradas do mesmo IP para a mesma conta (ou 30 de qualquer origem) travam o login dessa conta por 15 minutos (`account_locked`). Reiniciar o servidor zera o contador. Ajustável por `LOGIN_MAX_FAILS`.

## Segurança mínima antes de abrir
- SSH só com chave; desative senha e login root direto.
- `ufw status` com apenas OpenSSH e Nginx Full.
- Senha de admin forte e única.
