# Blackjack 21 no Submundo

Blackjack com **fichas de treino** (sem valor em dinheiro), em dois modos:

- **Individual**: um jogador contra o dealer. A rodada começa assim que ele aposta.
- **Compartilhada**: até cinco jogadores contra o mesmo dealer. A rodada começa quando todos os sentados apostaram ou,
  com pelo menos uma aposta, quando acaba o tempo de apostas (15 s a partir da primeira). Pode começar com lugares vagos.
  Cada participante joga na sua vez (30 s por decisão) e liquida a própria mão contra o dealer, então dois ou mais podem
  ganhar na mesma rodada.

O servidor controla o baralho, as apostas, a vez, as ações e os resultados. O app só mostra o estado e envia pedidos.

## Regra da casa (publicada na mesa e no salão)

| Item | Regra inicial |
|---|---|
| Baralhos | 6, embaralhados no servidor com `crypto.randomInt`; novo embaralhamento após 75% do sapato |
| Dealer | para no 17 suave (S17) e confere o blackjack quando mostra Ás ou carta de 10 |
| Blackjack natural | paga 3:2 |
| Empate | devolve a aposta (natural contra natural também empata) |
| Ações | Pedir carta, Parar, Dobrar (com 2 cartas, inclusive depois de dividir), Dividir pares (até 4 mãos) |
| Ases divididos | recebem uma carta cada; 21 depois de dividir paga 1:1 (não é blackjack) |
| Seguro e rendição | existem no motor, **desligados** na regra inicial |
| Apostas | de 10 a 1.000 fichas de treino, em múltiplos de 10 |

Cada botão só aparece quando a ação vale para a mão (por exemplo, Dividir só com par e saldo para a segunda aposta).

### Pagamento 3:2 em fichas inteiras

O saldo é sempre um número inteiro de fichas. Por isso as apostas são em **múltiplos de 10**: metade de um múltiplo de
10 é sempre inteira, e o 3:2 nunca gera fração (10 paga 15, 50 paga 75, 130 paga 195). Mesmo assim, o motor arredonda
o ganho **para baixo** (`Math.floor`) se a regra de uma mesa permitir apostas ímpares no futuro: 15 pagaria 22, não 22,5.
O mesmo vale para a metade devolvida na rendição e para o seguro (metade da aposta), quando ligados.

## Dinheiro: cobrado e pago uma única vez

As fichas de treino ficam no saldo do jogo (`users.chips`), com cada movimento no extrato (`chip_ledger`):

| Movimento | Extrato | Quando |
|---|---|---|
| Aposta | `blackjack_bet` | ao apostar, junto com a linha em `bj_bets` (uma por jogador e rodada) |
| Dobrar / Dividir / Seguro | `blackjack_double` / `blackjack_split` / `blackjack_insurance` | cobrado **antes** de a ação mexer na mão |
| Pagamento | `blackjack_payout` | ao fim da rodada, para cada mão contra o dealer |
| Devolução | `blackjack_refund` | saiu antes das cartas, ou reinício no meio da rodada |

Garantias:

- **Na mesma transação:** a troca de estado no banco e o débito ou crédito acontecem juntos. A troca só vale se o estado
  anterior for o esperado (`bj_bets` `placed → settled | refunded`; `bj_rounds` `open → settling → settled | cancelled`).
  Repetir uma liquidação, uma devolução ou um pagamento não move fichas de novo.
- **Ação repetida:** cada toque leva um `actionId`. O mesmo id não vale duas vezes, e a ação também leva a mão e o
  número de cartas que o jogador via. Um toque atrasado não vale para outra mão.
- **Reinício do servidor:**
  - rodadas com resultado gravado (`settling`) são pagas ao subir;
  - rodadas em aberto (em aposta ou em jogo) são canceladas e todas as apostas devolvidas, inclusive dobrar e dividir.

## Privacidade e reconexão

- O estado enviado ao app não contém a carta fechada do dealer (vai `null` até ser revelada) nem o sapato.
- Os resultados enviados não levam o id dos outros jogadores.
- Quem cai continua sentado com a mesma mão. Ao reconectar, o app volta sozinho para `/21` (`bj:resume`) e recebe o
  estado de novo (`bj:resync`).
- Na individual, a mão espera o jogador por até 5 minutos e depois para no que tem.
- Na compartilhada, o relógio da vez para a mão de quem não decidiu.
- Fora da rodada, quem fica mais de 2 minutos sem conexão deixa o lugar e recebe de volta a aposta ainda não distribuída.
- **Sair no meio da rodada:** a mão para no que tem e é paga normalmente contra o dealer.

## Mensagens (WebSocket)

| Do app | Resposta |
|---|---|
| `bj:tables` | `bj:tables` (mesas, regra e mesa atual do jogador) |
| `bj:sit { tableId }` | `bj:seated` + `bj:state` |
| `bj:bet { amount }` | `bj:ack` ou `bj:error` (`invalid_bet`, `insufficient_funds`, `already_bet`, `betting_closed`) |
| `bj:act { action, handId, cards }` | `bj:ack` ou `bj:error` (`not_your_turn`, `invalid_action`, `insufficient_funds`, `stale`) |
| `bj:leave` | `bj:left` |
| `bj:resync` | `bj:state` |

## Arquivos

- `backend/blackjack/hand.js`, `engine.js`: regras e liquidação. Adaptados do Afterhand (MIT); aviso em
  `backend/blackjack/THIRD_PARTY_NOTICES.md`.
- `backend/blackjack/store.js`: apostas, pagamentos e devoluções (tabelas `bj_tables`, `bj_rounds`, `bj_bets`,
  migração v17).
- `backend/blackjack/manager.js`: mesas, lugares, vez, relógios, visão de cada jogador e reconexão.
- `backend/handlers/blackjackHandlers.js`: mensagens `bj:*`.
- `frontend/src/cardgames/GamePicker.jsx`: os cinco cartões de jogos do salão.
- `frontend/src/cardgames/BlackjackLobby.jsx`, `BlackjackPage.jsx`, `styles/blackjack.css`: salão e mesa do 21.
- Testes: `backend/tests/blackjack_engine.test.mjs` (regras) e `backend/tests/blackjack_money.test.mjs` (dinheiro,
  vez, reconexão, reinício).
- Prints: `docs/screenshots/blackjack/`.

## Referências

- **Afterhand** (MIT): base do motor e de parte dos testes.
- **BlackJack de AdityaRajSingh** (MIT): referência visual, sem cópia de código ou imagens.
- **Card Room** (sem licença declarada): apenas consultado para a navegação com vários jogos; nada foi copiado.

## Fora deste PR

- Mesas de 21 com fichas compradas.
- Edição das mesas de 21 no painel admin. As mesas são semeadas na migração e podem ser pausadas em `bj_tables.active`.
