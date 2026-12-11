# Publicar o Submundo Poker numa VPS (Ubuntu 22.04/24.04)

Tudo roda numa única máquina: **nginx** (site + HTTPS) → **Node** (backend, só em 127.0.0.1:3000) → **SQLite** em `/var/lib/submundo`.

## Por que o erro `Cannot find package 'express'`
`node_modules` e `frontend/dist` não vão para o GitHub. Depois de baixar o projeto é preciso instalar as dependências e gerar o site. O `deploy/deploy.sh` faz as duas coisas em cada release.

## Fluxo oficial de publicação (único)
**A `main` do GitHub é a fonte da aplicação.** Um único script, `deploy/deploy.sh` (instalado como `/usr/local/sbin/submundo-deploy`), publica. Quem o chama:
- o timer systemd `submundo-deploy.timer` (a cada 2 minutos, só age se a `main` tem commit novo);
- você, à mão, com o mesmo comando (contingência): `sudo submundo-deploy`.

Não há `git pull` na pasta de produção, `rsync` para outra pasta nem cron paralelo. Alterações locais na VPS não bloqueiam o deploy, porque o código vem de um espelho do GitHub (`git archive` do SHA), nunca de um checkout editável.

### Caminhos e funções
| Caminho | Função |
|---|---|
| `/srv/submundo/repo.git` | espelho do GitHub (só leitura para fins de deploy) |
| `/srv/submundo/releases/<sha40>/` | uma release pronta: `backend/` (com `node_modules`), `frontend/dist/`, `VERSION.json` |
| `/srv/submundo/current` | link para a release ativa. **Nginx e serviço apontam para ele** |
| `/srv/submundo/previous` | link para a release anterior (rollback) |
| `/srv/submundo/failed-sha` | último SHA que falhou; o timer não o repete |
| `/etc/nginx/sites-available/submundo` | site: `root /srv/submundo/current/frontend/dist`; `/api`, `/health` e `/ws` vão para `127.0.0.1:3000` |
| `/etc/systemd/system/poker.service` | backend; `WorkingDirectory=/srv/submundo/current/backend` |
| `/etc/poker.env` | configuração e segredos de produção (fora do Git, `root:deploy`, 640) |
| `/var/lib/submundo/poker.db` | banco SQLite (persistente, nunca dentro de uma release) |
| `/var/backups/submundo/` | backup diário (03:30) e `pre-deploy-<sha7>-<data>.db` feito antes de cada ativação |
| `/var/log/submundo-deploy.log` | log do deploy: início, SHA solicitado, SHA ativo, resultado da verificação |

### O que um deploy faz
1. Trava (`flock`): dois deploys nunca rodam juntos.
2. Atualiza o espelho e resolve o SHA completo da `main`. Se já é o SHA ativo e está saudável, termina sem fazer nada (repetir é seguro).
3. Constrói em `releases/.building-<sha>` com `npm ci` (lockfiles), `VITE_API_BASE=same-origin npm run build`, confere que todo asset citado no `index.html` existe e `node --check server.js`. Só então a pasta recebe o nome do SHA.
4. Faz backup do banco (`VACUUM INTO`) antes de ativar. Se o backup falhar, o deploy é cancelado.
5. Troca o link `current` de forma atômica, reinicia o `poker` (desligamento seguro das mãos em andamento) e **verifica em conjunto**: `/health`, `/api/version`, `/version.json` pelo Nginx, a home, `/api` pelo Nginx e a abertura do WebSocket `/ws`. Todos precisam mostrar o SHA pedido.
6. Se a verificação falhar: volta o link para a release anterior, reinicia, verifica de novo, grava `failed-sha` e registra o erro. O site continua na última versão boa.
7. Mantém as 5 releases mais recentes (mais a ativa e a anterior).

`RUN_TESTS=1 sudo submundo-deploy` roda também os testes do backend antes de ativar (lento).

**Banco e rollback:** as migrações do banco só andam para frente. O backup `pre-deploy-*.db` serve para voltar o banco se uma release nova migrou algo incompatível com a anterior. Para esses casos, planeje a migração em duas etapas (compatível com as duas versões) antes de publicar.

### Consultar
```bash
sudo submundo-deploy --status                   # ativa, anterior, SHA servido pela API e pelo site, últimas linhas do log
tail -f /var/log/submundo-deploy.log
curl -s https://submundopoker.tech/version.json  # SHA do site (arquivo gerado no build)
curl -s https://submundopoker.tech/api/version   # SHA do backend
systemctl list-timers submundo-deploy.timer
```
Os dois SHAs precisam ser iguais ao último commit da `main` no GitHub.

### Rollback
```bash
sudo submundo-deploy --rollback                  # volta para a release "previous" e verifica API, site e WebSocket
sudo submundo-deploy <sha-completo>              # ou publica de novo um commit específico da main
```
Depois de um rollback manual o timer publicaria a `main` de novo; para segurar, pare o timer (`sudo systemctl stop submundo-deploy.timer`) até corrigir a `main`.

## Primeira instalação (VPS nova)
```bash
git clone https://github.com/hktransportessp-oss/poker.git /tmp/poker && cd /tmp/poker
sudo bash deploy/install.sh seudominio.com.br     # ou sem argumento, só pelo IP
```
1. Na primeira vez o script cria `/etc/poker.env` e **para**, pedindo o administrador. Edite com `nano /etc/poker.env` (`ADMIN_USERNAME`, `ADMIN_PASSWORD` com 8+ caracteres, `REGISTRATION_MODE`) e rode de novo.
2. Ele instala Node 22 e Nginx, cria o usuário `deploy`, faz o primeiro deploy (release da `main`), cria o serviço, o Nginx, o firewall (porta 3000 fechada para fora), o backup diário e liga o timer de deploy.
3. HTTPS: `sudo certbot --nginx -d seudominio.com.br` (antes de abrir para jogadores). O `install.sh` não reescreve o Nginx depois do certbot (para recriar: `FORCE_NGINX=1`).

## Migrar uma VPS que usa o fluxo antigo (checkout em /home/deploy + cópia manual)
Nada é apagado nesta ordem; a pasta antiga fica como está até você decidir removê-la.
```bash
sudo bash deploy/vps-audit.sh        # 1. inventário somente leitura (checkout, cron/timer, Nginx efetivo, assets servidos, certificado)
sudo bash deploy/vps-preserve.sh     # 2. backup recuperável: banco, patch das mudanças, arquivos não rastreados, Nginx, cron, /etc/poker.env (600)
sudo bash deploy/install.sh seudominio.com.br   # 3. primeiro deploy por release + serviço + timer (mantém /etc/poker.env e o banco)
sudo nginx -T | grep -E 'server_name|root '      # 4. confira que domínio, IP e HTTPS usam /srv/submundo/current/frontend/dist
```
Se o Nginx já tem blocos separados (domínio e IP) ou o bloco HTTPS do certbot, troque neles o `root` por `/srv/submundo/current/frontend/dist` (`nginx -t && systemctl reload nginx`) em vez de recriar o arquivo. Depois remova o agendamento antigo e as pastas servidas antigas (`/var/www/submundo*`) só quando `--status` e as URLs mostrarem o SHA correto.

## Conferir
```bash
systemctl status poker --no-pager
journalctl -u poker -n 30 --no-pager
curl -s http://127.0.0.1:3000/health        # {"ok":true}
ss -tlnp | grep 3000                        # deve mostrar 127.0.0.1:3000, nunca 0.0.0.0
```

## Como o site fala com o servidor
O build da VPS usa `VITE_API_BASE=same-origin`: a API fica em `/api`, o jogo em `wss://seudominio/ws` e o nginx repassa os dois ao backend. Sem a variável, o build continua apontando para o Render (comportamento anterior).

## Dados e backup
- Banco: `/var/lib/submundo/poker.db` (fora das releases, sobrevive a atualizações).
- Backup diário às 03:30 em `/var/backups/submundo` (14 dias). **Copie esses arquivos para fora da VPS** (outro servidor, bucket ou seu computador) e teste uma restauração (`backend/scripts/restore.mjs`).
- Ative também o backup/snapshot da própria Hostinger.

## Variáveis (`/etc/poker.env`)
`PORT`, `HOST` (127.0.0.1 na VPS), `DB_PATH`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `REGISTRATION_MODE` (off | declared | required), `ALLOWED_ORIGINS` (só se o site ficar em outro domínio). Nunca commite esse arquivo.

### Não consigo entrar como administrador

A conta do administrador é criada **uma vez**, no primeiro boot. Mudar `ADMIN_PASSWORD` depois não troca a senha sozinho.
Para a senha do arquivo passar a valer (e liberar a conta, encerrando sessões antigas):

```bash
sudo bash -c 'set -a; . /etc/poker.env; set +a; cd /srv/submundo/current/backend && node scripts/admin-password.mjs'
sudo systemctl restart poker   # zera o bloqueio de 15 min por 5 senhas erradas
```

O nome de usuário é o de `ADMIN_USERNAME` (maiúsculas e minúsculas tanto faz). A senha nunca aparece na tela.

## Login e tentativas erradas
5 senhas erradas do mesmo IP para a mesma conta (ou 30 de qualquer origem) travam o login dessa conta por 15 minutos (`account_locked`). Reiniciar o servidor zera o contador. Ajustável por `LOGIN_MAX_FAILS`.

## Segurança mínima antes de abrir
- SSH só com chave; desative senha e login root direto.
- `ufw status` com apenas OpenSSH e Nginx Full.
- Senha de admin forte e única.

## Segurança do site, backup completo e chaves (dezembro de 2026)
Rode uma vez na VPS depois que esta versão estiver na main (o script pode ser repetido):

```bash
cd /srv/submundo/current && sudo bash deploy/install.sh seudominio.com.br   # ou sem domínio, só IP
```

Ele faz, sem apagar nada seu:
- **Nginx v2:** cabeçalhos de segurança (CSP, X-Frame-Options, nosniff, Referrer-Policy, HSTS em HTTPS), `sw.js` e manifesto sem cache, `/assets` com cache longo, upload de documentos até 8 MB e o site como servidor padrão (quem entra pelo IP chega no jogo). O site antigo é guardado como `submundo.bak-<data>`. Se o site já tem HTTPS do certbot, o script só avisa. Para atualizar nesse caso: `FORCE_NGINX=1 sudo bash deploy/install.sh seudominio.com.br && sudo certbot --nginx -d seudominio.com.br`.
- **Cabeçalhos a cada deploy:** os cabeçalhos ficam em `/etc/nginx/snippets/submundo-headers.conf`, e cada deploy atualiza esse arquivo a partir do repositório. Se o `nginx -t` falhar, o anterior volta.
- **Chaves no `/etc/poker.env`:** grava `KYC_ENC_KEY` e `VAPID_*`. Se o app já tinha criado `kyc.key` ou `vapid.json`, aproveita os mesmos valores, porque trocar quebraria as fotos e o push. Com domínio, grava também `ALLOWED_ORIGINS`.
- **Backup diário completo (03:30, `/usr/local/sbin/submundo-backup`):** guarda o banco, a pasta `kyc/` (fotos cifradas), as chaves e o `/etc/poker.env` em `/var/backups/submundo` (só o root lê), por 14 dias. Copie para fora da VPS.

**Página 403 do Nginx:** a causa fica escrita em `sudo tail -n 20 /var/log/nginx/error.log`.
- "directory index … is forbidden": a pasta do site está vazia ou outra configuração está atendendo. Confira com `sudo nginx -T | grep -n "server_name\|root "`.
- "Permission denied": falta permissão de leitura em `/srv/submundo`.
- "access forbidden by rule": existe um `deny` na configuração.

Depois de qualquer correção: `sudo nginx -t && sudo systemctl reload nginx` e `sudo submundo-deploy --status`.

**CI:** o GitHub roda testes, build e a checagem do Nginx em cada PR (`.github/workflows/ci.yml`). Para nenhum merge quebrado chegar à VPS, exija o check verde na proteção da main.
