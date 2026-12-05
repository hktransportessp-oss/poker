# ♠️ Strategy Poker Club

Plataforma de Texas Hold'em online, em tempo real, para 2 a 10 jogadores. Todo o jogo é em português e usa **fichas virtuais** (sem valor em dinheiro).

## Recursos

- **Contas:** cadastro e login com senha protegida e sessões seguras.
- **Carteira de fichas:** cada conta começa com 10.000 fichas e pode pegar um **bônus diário** de 2.000.
- **Modo Torneio:** entrada grátis; as fichas da mesa são só daquela partida.
- **Modo Cash:** o buy-in sai do seu saldo ao sentar, e o que sobrar volta para a carteira ao sair.
- **Regras completas de Hold'em:** pré-flop, flop, turn e river, blinds, side pots e showdown.
- **Lobby de mesas:** mesas públicas ou com senha, lista de espera, chat geral e jogadores online.
- **Dealer com personalidade:** comenta cada jogada com humor.
- **Apostas paralelas** para quem já desistiu da mão, **conquistas**, **ranking**, **histórico de mãos** e **Modo Noob** (chance de vitória e dicas).
- **Seis temas**, versos de carta personalizáveis, sons e animações.
- **Segurança:** embaralhamento criptográfico, limite de tentativas de login, validação de todas as ações no servidor.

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

## Configuração (variáveis de ambiente do servidor)

| Variável | Para que serve |
| --- | --- |
| `PORT` | Porta do servidor (padrão 3000) |
| `DB_PATH` | Caminho do arquivo do banco (padrão `backend/data/poker.db`) |
| `ALLOWED_ORIGINS` | Sites autorizados a usar a API, separados por vírgula |
| `SSL_KEY_PATH`, `SSL_CERT_PATH` | Ativam HTTPS/WSS |

Os dados (contas, saldos e movimentações) ficam em `backend/data/poker.db`. Faça cópia desse arquivo para não perder nada.

## Como jogar

1. Crie sua conta (ou entre) e escolha uma mesa no lobby, ou crie a sua.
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
