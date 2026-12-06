# Painel de operação e bots — etapa 1

## Bots por mesa
- **Onde ligar:** Admin → Mesas oficiais (campo "Permitir bots" no formulário e caixa na lista) e Admin → Salas (caixa por mesa dentro de cada sala). Desligado por padrão; gravado em `official_tables.allow_bots` (SQLite).
- **Onde vale:** só mesa livre (cash) de 2 lugares. Outra combinação é recusada (`bots_need_heads_up_cash`). Torneio nunca tem bot.
- **Entrada:** humano senta + vaga livre + ninguém na fila → 1 bot senta (só entre mãos).
- **Fila:** outro humano que tenta sentar com o bot na vaga entra na fila; ao fim da mão o bot sai e o humano assume a vaga. Se o humano que ficou sozinho, o bot volta.
- **Desligar:** a mão em curso termina (o bot continua jogando) e o bot sai antes da próxima.
- **Jogadas:** `bots/strategy.js` (JS local). Recebe só as próprias cartas e dados públicos. A jogada passa por `applyPlayerAction` → `game.playerAction` → `validateAction`, o mesmo caminho do humano. Agendamentos são cancelados quando o turno muda ou a mesa é removida.
- **Treino:** fichas de demonstração (a carteira não é debitada nem creditada), sem conquistas, placar escondido, mão gravada com `hands.training = 1` (`handLog.competitiveHandCount()` ignora treino).

## Painel
- Resumo (atualiza a cada 5 s): humanos conectados, mesas ativas, mãos em andamento, bots em jogo, fila.
- Lista de mesas: ocupação, fila, status dos bots e filtro "Com bots autorizados".
- Configurações: aprovação manual de cadastros, aviso geral do lobby (publicar/retirar, até 280 caracteres) e alterações recentes.
- Tudo atrás do token de administrador no servidor. Cada alteração grava em `admin_audit` (quem, quando, qual mesa).

## Cadastro
`manual_approval` (padrão desligado) só decide o status inicial de **novos** cadastros. A verificação de maioridade/cadastral continua vindo de `REGISTRATION_MODE` e não muda. Contas e pendências existentes não são alteradas.
