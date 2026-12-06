---
name: poker-dev
description: Como implementar funcionalidades no Submundo Poker (Texas Hold'em com fichas virtuais) reaproveitando o código existente, preservando regras, contas e saldos, e entregando por GitHub (branch, commits por tema, PR).
---

# /poker-dev: desenvolvimento do Submundo Poker

Idioma: tudo que o jogador vê é **português do Brasil**. Fichas são **virtuais**; nunca adicionar depósito, saque ou rake.

## Antes de mexer
1. `git fetch` e confira `main` e PRs abertos. Reaproveite o que existe; não recrie.
2. Leia o arquivo que vai alterar. Mapa rápido:
   - `backend/server.js`: Express + WebSocket, difusão do estado por jogador (`broadcastGameState` usa `game/stateView.js`).
   - `backend/game/`: regras (`Game.js`, `PotManager.js`, `Tournament.js`, `HandLifecycle.js`). Não mude regras sem teste.
   - `backend/wallet.js`: **única** porta de entrada/saída de fichas (`buyIn`, `settleStake`, `refundStake`, `clearStake`). Toda movimentação grava no livro-razão (`ledger`).
   - `backend/db.js`: SQLite (`DB_PATH`), migrações por `PRAGMA user_version`. Migração nova = incrementar a versão, compatível com dados existentes.
   - `backend/adminRoutes.js`, `official.js`, `rooms.js`: painel do administrador (permissão checada **no servidor**).
   - `frontend/src/hooks/useViewport.js`: layout mobile (área visível, áreas seguras, teclado). `GameTable.jsx`, `components/*`.
   - `frontend/src/AdminPanel.jsx`, `LobbyList.jsx`, `App.jsx` (rotas, reconexão, convite `/convite/:id`).
   - Marca/tema: `brand.js`, `components/Logo.jsx`, `styles/themes.css` (tema padrão `submundo`).
3. Reaproveite componentes e variáveis CSS (`--accent`, `--panel-bg`, ...). Não use cores fixas fora dos temas.

## Regras que não podem quebrar
- Fichas conservadas: soma antes = soma depois (inclui pote lateral, empate, saída no meio da mão). Devolução de buy-in **uma única vez** (idempotente).
- Cada jogador só recebe as cartas que pode ver (`viewFor`). Nunca enviar `holeCards` alheias.
- Validar no servidor: vez, saldo, valor da aposta, permissão (admin/dono da mesa).
- Segredos fora do código, logs e GitHub: `backend/.env`, `*.db`, senhas e tokens. Só hash no banco.
- Contas, saldos e permissões existentes são preservados; migrações nunca apagam dados.
- Alvos de toque no celular >= 44 px; nada de `alert()`, use avisos na tela.

## Fluxo de entrega
1. Branch a partir da `main` atual: `git checkout -b <tema> origin/main`.
2. Commits **por tema** (mensagem em português, imperativa).
3. Antes do push: `cd backend && npm test` e `cd frontend && npm run build`. Se mexeu no layout/painel, rode também os testes de navegador (`/poker-qa`).
4. `git push -u origin <branch>` e abra PR para `main` com: lista de mudanças, testes **realmente** executados, capturas (celular e desktop), passos pendentes no Render. **Não mesclar sem aprovação.**
5. Se o GitHub recusar, mostre o erro exato e diga onde o trabalho ficou salvo (commits locais, bundle/zip). Não contorne a recusa.
6. Informe o que foi testado em navegador emulado e o que precisa de iPhone real.
