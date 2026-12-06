---
name: poker-qa
description: Roteiro de testes do Submundo Poker: iPhone (emulado), desktop, partida com dois navegadores, reconexão, saldo de fichas e fluxos do painel administrativo, com Playwright oficial.
---

# /poker-qa: roteiro de testes

Use o **Playwright oficial** (`pip install playwright && playwright install chromium`, ou `npx playwright`). Registre o resultado de cada item (passou/falhou/não testado) no PR.

## Preparação
```
cd backend
DB_PATH=/tmp/qa.db PORT=3000 ADMIN_USERNAME=Dono ADMIN_PASSWORD=senhaAdmin1 RATE_LIMIT_MULTIPLIER=1000 node server.js
cd frontend && npx vite --port 5173 --host 127.0.0.1      # em dev o site usa o backend em localhost:3000
```
Banco **de teste** sempre (nunca o de produção). Scripts prontos em `e2e/`:
- `e2e/qa_setup.mjs N`: cria sala "Mobile", mesa e N-1 robôs.
- `e2e/qa_mobile.py N1,N2 LxA,LxA`: matriz mobile.
- `e2e/qa_two_players.py`: partida completa entre duas sessões independentes.
- `e2e/qa_admin.py`: fluxo do painel.

## 1. iPhone (Chromium emulado: `is_mobile`, `has_touch`, escala 2)
Larguras 320, 375, 390, 430 com 2, 6 e 10 jogadores. Medir e exigir:
- nenhum assento/botão fora da tela; sem rolagem horizontal (`scrollWidth <= innerWidth`);
- assentos sem sobreposição e fora da barra de ações; jogador local fixo embaixo;
- Desistir, Passar/Pagar, Aumentar, All-in com altura e largura >= 44 px;
- painel de aumento utilizável com o teclado aberto (reduzir a altura da janela para ~480 px);
- chat e menu não cobrem os botões de ação; menus não saem pela lateral;
- lobby: saldo e **Criar mesa** visíveis; menu ☰ com Bônus diário, Extrato, Regras e ajuda, Sair (+ Painel admin para admin).
Capturas: `/tmp/m_<N>_<largura>.png`. Barras do Safari, teclado real e `safe-area` só se confirmam em **iPhone real**.

## 2. Desktop (1280x800 e 1920x1080)
Mesa com 2, 6 e 10 jogadores, menus, chat, aparência.

## 3. Partida em dois navegadores
Dois `browser.new_context()` independentes: cadastro, aprovação pelo admin, login, mesma mesa (por convite `/convite/<id>`), Sentar, Pronto, uma mão inteira. Conferir: cada um só vê as próprias cartas; saldo final = saldo inicial ± resultado; sem erros no console (`pageerror`).

## 4. Reconexão e travamento
- Derrubar o WebSocket de um jogador (`context.set_offline(True)` ou `ws.terminate()`): aparece "Reconectando…", volta ao mesmo assento e à mesma mão.
- Mesa encerrada durante a queda: aviso claro e volta ao lobby.
- Diferenciar: conexão caiu x esperando outro jogador (cronômetro) x estado da mão parou de atualizar (sem `gameState` novo por > 10 s com turno ativo).
- All-in com pote lateral, empate, saída da mesa no meio da mão: soma das fichas conservada; reembolso uma só vez; reiniciar servidor não duplica devolução.
Automático: `cd backend && npm test`.

## 5. Saldo e carteira
Extrato do jogador e Movimentações do admin batem com o saldo. Backup (`npm run backup`) e restauração em **cópia** (`npm run restore -- arquivo.db`) preservam contas e extrato.

## 6. Painel administrativo
Com uma conta admin e uma de jogador: cadastro pendente -> aprovar com sala -> jogador vê a sala -> admin cria mesa oficial -> jogador entra. Jogador comum recebe 403 em `/api/admin/*`. Cada aba mostra carregando, sucesso e erro próprios; botões desativam durante o envio (sem duplo envio).

## 7. Aparência
Trocar tema e verso das cartas, recarregar a página e confirmar que a preferência voltou (`localStorage`: `pokerTheme`, `pokerCardBack`).


## Mesas, torneios e mãos (adicionado)
- `python3 e2e/qa_mesas.py` sobe backend (:3000, banco temporário) e vite (:5174), valida lobby (abas Mesas/Torneios, vagas, faixa de entrada), diálogo de entrada, inscrição/cancelamento e abas admin Torneios/Mãos em 320/390/1280.
- Testes de backend: `backend/tests/tables_tournaments.test.mjs` (capacidade, encerramento seguro, torneio agendado de ponta a ponta, mão por ID).
- Ver `docs/MESAS_TORNEIOS.md`.
