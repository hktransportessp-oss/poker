> **Hospedagem atual: VPS.** Veja `docs/DEPLOY_VPS.md`. Este guia continua válido só se você voltar a usar o Render.

# Publicar no Render, guardar dados e fazer backup

Este guia vale para o **Submundo Poker** (fichas virtuais, sem dinheiro real).

## 1. Dois serviços

| Serviço | Tipo | Pasta | Build | Start / publicação |
| --- | --- | --- | --- | --- |
| `strateg-poker-beckend` | Web Service (Node) | `backend` | `npm install` | `npm start` |
| `strateg-poker-club` | Static Site | `frontend` | `npm install && npm run build` | publicar `dist` |

O arquivo `render.yaml` na raiz descreve os dois (Blueprint). Se preferir configurar à mão, use a tabela acima.

### Variáveis do backend (Environment)

| Variável | Valor |
| --- | --- |
| `ADMIN_USERNAME` | usuário do administrador (reservado, ninguém mais pode usá-lo) |
| `ADMIN_PASSWORD` | senha com 8+ caracteres. **Só no painel do Render**, nunca no GitHub |
| `ALLOWED_ORIGINS` | endereço do site, ex.: `https://strateg-poker-club.onrender.com` |
| `DB_PATH` | caminho do banco. Com disco persistente: `/var/data/poker.db` |
| `RECONNECT_GRACE_MS` | (opcional) tempo para reconectar sem perder a vaga; padrão 60000 |

### Regra obrigatória do site estático (links de convite)

No Static Site: **Redirects/Rewrites → Add Rule**: origem `/*`, destino `/index.html`, ação **Rewrite**.
Sem isso, abrir `https://SEU-SITE/convite/…` direto (ou apertar F5 numa mesa) dá "Not Found".
Depois de configurar, teste abrindo um link de convite numa aba anônima.

### Endereço do servidor no site
`frontend/src/constants.js` aponta para o backend de produção. Se o endereço do backend mudar, altere `API_BASE` ali.

## 2. O que depende da configuração do Render

* **Contas e fichas só sobrevivem a reinícios se o banco estiver em disco persistente.** No plano gratuito o sistema de arquivos é apagado a cada deploy, reinício ou quando o serviço "dorme" e volta: **todas as contas e saldos seriam perdidos**. Disco persistente exige plano pago do Web Service (Starter) + disco (`render.yaml`, bloco `disk`, `DB_PATH=/var/data/poker.db`).
* Sem pagar nada, as alternativas são: (a) rodar o servidor no seu Windows com `iniciar.bat` (o banco fica em `backend/data/poker.db`), ou (b) usar o Render gratuito **só para testes**, sabendo que os dados somem.
* No plano gratuito o servidor dorme após ~15 min sem uso e leva cerca de 30–60 s para acordar; o site mostra "Servidor iniciando…" e "Reconectando…" nesse caso.
* Com uma única instância, o servidor guarda as mesas em memória. **Não aumente para 2+ instâncias.**

## 3. Backup e restauração

**Pelo painel (mais fácil):** Painel do administrador → **Baixar backup**. Gera uma cópia consistente (`.db`) mesmo com o servidor em uso. Faça isso antes de cada deploy e ao fim de cada sessão.

**Pela linha de comando (máquina com o backend):**

```
cd backend
npm run backup                      # cria poker-backup-<data>.db na pasta atual
npm run backup -- C:\meus-backups\hoje.db   # ou num destino à sua escolha
npm run restore -- caminho\backup.db
```

A restauração valida o arquivo (integridade e tabelas), **pare o servidor antes**, e guarda o banco atual como `.antes-da-restauracao-<data>`. Testado em cópia: saldos e movimentações idênticos após restaurar.

No Render com disco persistente: abra o **Shell** do serviço, envie/baixe o arquivo (ou use `Baixar backup`) e rode `npm run restore -- /var/data/arquivo.db` com o serviço suspenso.

## 4. Extrato (livro-razão)

Toda movimentação de fichas (bônus, entrada na mesa, saída, prêmio, estorno, ajuste do administrador) grava uma linha com o saldo resultante. O jogador vê o próprio extrato em **Extrato** no salão; o administrador vê todos em **Movimentações**. Entradas pendentes de mesas que ficaram abertas durante um reinício são **devolvidas uma única vez** na subida do servidor.

## 5. Segredos

`backend/.env` e `*.db` (inclusive backups `poker-backup-*.db`) estão no `.gitignore`. Senhas de jogadores ficam só como hash (scrypt) e tokens só como hash (sha256); nada disso vai para logs.
