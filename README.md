# ♠️ Submundo Poker

Plataforma de Texas Hold'em online, em tempo real, para 2 a 10 jogadores. Todo o jogo é em português e usa **fichas virtuais** (sem valor em dinheiro).

## Recursos

- **Contas:** cadastro e login com senha protegida e sessões seguras.
- **Painel do administrador:** aprova cadastros, bloqueia jogadores, cria salas, libera quem pode entrar em cada sala e ajusta fichas.
- **Salas separadas:** cada sala tem suas próprias mesas, chat e lista de jogadores. Cada jogador só vê as salas que o admin liberou.
- **Carteira de fichas:** cada conta começa com 10.000 fichas e pode pegar um **bônus diário** de 2.000.
- **Modo Torneio:** entrada grátis; as fichas da mesa são só daquela partida.
- **Modo Cash:** o buy-in sai do seu saldo ao sentar, e o que sobrar volta para a carteira ao sair.
- **Regras completas de Hold'em:** pré-flop, flop, turn e river, blinds, side pots e showdown.
- **Lobby de mesas:** mesas públicas ou com senha, lista de espera, chat geral e jogadores online.
- **Dealer com personalidade:** comenta cada jogada com humor.
- **Apostas paralelas** para quem já desistiu da mão, **conquistas**, **ranking**, **histórico de mãos** e **Modo Noob** (chance de vitória e dicas).
- **Mesa Clube Verde** como padrão e outros sete temas, versos de carta, retratos, sons e animações, escolhidos no salão em **☰ → Mesa, baralho e jogo**. Dentro da mesa ficam só o chat e **Encerrar partida**.
- **Segurança:** embaralhamento criptográfico, limite de tentativas de login, validação de todas as ações no servidor.

## Publicar numa VPS

Carteira de fichas compradas (Formance, sandbox): [`docs/CARTEIRA_FICHAS_COMPRADAS.md`](docs/CARTEIRA_FICHAS_COMPRADAS.md).

Guia completo em [`docs/DEPLOY_VPS.md`](docs/DEPLOY_VPS.md): `sudo bash deploy/install.sh` prepara a VPS e `deploy/deploy.sh` (timer a cada 2 minutos ou manual) publica cada commit da `main` como uma release por SHA, com verificação, rollback e `/version.json` para conferir o que está no ar.

## Como rodar

Requisitos: **Node.js 22.5 ou superior** (o banco SQLite já vem embutido).

**Jeito rápido:** execute `iniciar.bat` (Windows) ou `./iniciar.sh` (Linux/Mac).

**Manualmente**, em dois terminais:

```
cd backend
npm install
npm start
```

```
cd frontend
npm install
npm run dev
```

Abra `http://localhost:5173` (ou use o IP da sua máquina na rede local) e crie sua conta.

## Administrador e salas

1. Na primeira vez, o `iniciar` pergunta o **usuário e a senha do administrador** e guarda em `backend/.env`. (Manualmente: copie `backend/.env.example` para `backend/.env` e preencha.)
2. Entre no jogo com esse usuário. Aparece o botão **⚙ Painel admin** no salão.
3. Em **Salas**, crie as salas (por exemplo, "VIP" e "Amigos").
4. Quando alguém criar conta, o cadastro aparece em **Pendentes**. Aprove e marque em quais salas a pessoa pode entrar.
5. Em **Jogadores** você bloqueia, libera ou tira salas, e ajusta fichas.

O nome do administrador é reservado: ninguém consegue se cadastrar com ele.

## Configuração (variáveis de ambiente do servidor)

| Variável | Para que serve |
| --- | --- |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Conta do administrador (também podem ficar em `backend/.env`) |
| `PORT` | Porta do servidor (padrão 3000) |
| `DB_PATH` | Caminho do arquivo do banco (padrão `backend/data/poker.db`) |
| `ALLOWED_ORIGINS` | Sites autorizados a usar a API, separados por vírgula |
| `SSL_KEY_PATH`, `SSL_CERT_PATH` | Ativam HTTPS/WSS |

Os dados (contas, saldos e movimentações) ficam em `backend/data/poker.db`. Faça cópia desse arquivo para não perder nada.

## Mesas oficiais, torneios e convites

* **Mesas oficiais:** no painel, aba **Mesas oficiais**. Escolha a sala, o tipo (mesa livre ou torneio), fichas, blinds e senha opcional. Elas ficam sempre abertas e voltam sozinhas quando o servidor reinicia.
* **Torneio:** inscrição = sentar na mesa até o início. Defina data/hora de início (ou o dono usa **Iniciar torneio agora**); depois de começar não entram mais inscritos. Os blinds sobem a cada N minutos (definido na criação) e valem a partir da mão seguinte. Ao final aparece a **classificação final**; quem sai no meio é eliminado na pior posição livre.
* **Taxa da casa:** 10% do pote com teto de 3 big blinds nas mesas de fichas compradas (sem flop, sem taxa) e 10% das inscrições de torneio, com prêmio pago automaticamente. Detalhes em `docs/TAXA_DA_CASA.md`.
* **Segurança e jogo responsável:** alertas de várias contas, passagem de fichas e ritmo de robô; conferência do dinheiro a cada 15 min; limites, pausa e autoexclusão para o jogador. Variáveis `ALERT_WEBHOOK_URL`, `SECURITY_SAME_IP`, `MONITOR_INTERVAL_MS`, `REALITY_TICK_MS`. Detalhes em `docs/SEGURANCA_E_JOGO_RESPONSAVEL.md`.
* **Saque por Pix:** fichas compradas viram reais na chave CPF do titular, com cadastro conferido, limites e revisão do dono. Vem desligado; `PAYOUTS_MODE=sandbox` liga o provedor simulado. Detalhes em `docs/SAQUE.md`.
* **Mesa e área do cliente:** banco de tempo, ausente com lugar guardado, estatísticas (VPIP/PFR) e nível, rakeback opcional, chamados para a casa e filtro de mesas. Detalhes em `docs/RECURSOS_DA_MESA.md`.
* **Cadastro completo:** `REGISTRATION_MODE=complete` pede contato, endereço, PEP e aceites; e-mail e celular com código; documento com selfie revisado pela casa; fichas compradas só com cadastro completo. Detalhes em `docs/CADASTRO_COMPLETO.md`.
* **App e notificações:** PWA instalável (Android e iPhone), push com VAPID, caixa de mensagens, campanhas segmentadas e painel de instalações. Detalhes e regras de Cloudflare/Nginx em `docs/PWA_E_NOTIFICACOES.md`.
* **Acessibilidade:** texto de 100% a 200%, alto contraste, menos movimento e avisos para leitor de tela (Aparência → Acessibilidade); ranking das mãos no chat da mesa.
* **Convite por link:** no salão, botão **Convidar** no cartão da mesa. Quem abrir o link entra (ou cria conta), digita a senha da mesa se houver e cai direto nela.
* **Regras e problemas:** botão **Regras e ajuda** no salão e na mesa. Para receber relatos de problemas, defina `VITE_SUPPORT_EMAIL` ou `VITE_SUPPORT_URL` no build do site.

## Publicação, dados e backup

Veja [docs/RENDER.md](docs/RENDER.md): configuração exata do Render, o que depende de disco persistente, backup e restauração.

## Testes de navegador (Playwright)

Roteiros em `e2e/` (veja `.claude/skills/poker-qa/SKILL.md`): matriz de celular (320/375/390/430 px com 2, 6 e 10 jogadores), partida entre duas sessões, reconexão e recarga da página no meio da mão, painel admin, aparência. Capturas de referência em `docs/screenshots/`.

## Testes

```
cd backend && npm test      # Node 22.5+; rodam regras de poker, carteira, torneio, mesas oficiais e WebSocket de verdade
```

## Fora do escopo (e antes de pensar em dinheiro real)

Este clube usa **somente fichas virtuais**. Não há depósito, saque nem rake. Antes de qualquer uso com dinheiro real seria preciso: validação jurídica do modelo, verificação de identidade e idade, meios de pagamento, conciliação financeira, prevenção de fraude e conluio, auditoria independente e processo de disputas.

## Como jogar

1. Crie sua conta e espere o administrador aprovar. Depois, entre, escolha uma sala liberada para você e uma mesa, ou crie a sua.
2. Você entra como espectador. Clique em **Sentar** e depois em **Pronto**.
3. Quando todos estiverem prontos, a mão começa. Na sua vez: **Desistir**, **Passar**, **Pagar**, **Aumentar** ou **All-in**. Você tem 20 segundos por jogada.
4. Quem desistiu pode fazer uma **aposta paralela** em outro jogador.
5. No chat, use `/w nome mensagem` para cochichar com alguém.

## Estrutura

```
backend/    servidor (Node.js, Express, WebSocket, SQLite)
frontend/   site (React, Vite, Tailwind CSS)
```

## Licença

MIT.
