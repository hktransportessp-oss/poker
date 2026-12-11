# Truco Paulista, Truco Mineiro e Pife no Submundo

Três modalidades novas na Arena, cada uma com mesas **Grátis** (fichas de treino) e **Fichas compradas** (a mesma carteira,
pacotes, compra, extrato e livro-razão do Poker). O servidor confere cada jogada e manda a cada jogador só o que ele pode ver.

## Regulamentos adotados

### Truco Paulista 2×2 — Regulamento de Truco Paulista da UFFS

- Baralho de 40 cartas (sem 8, 9, 10 e curingas). Força: 4 < 5 < 6 < 7 < Q < J < K < A < 2 < 3.
- Vira: a manilha é a carta seguinte à vira (depois do 3 vem o 4). Naipes da manilha: Paus > Copas > Espadas > Ouros.
- Partida até 12 pontos. A mão vale 1; Truco 3, Seis 6, Nove 9, Doze 12.
- Pedir truco ou aumentar só na própria vez. Só a dupla que aceitou o último pedido pode aumentar.
- Correr dá à dupla que pediu o valor anterior: do Truco 1, do Seis 3, do Nove 6, do Doze 9.
- Carta coberta não vale nada e é proibida na primeira vaza.
- Vazas empatadas (art. 5 §2):
  - 1ª empatada: vence quem ganhar a 2ª (se empatar, a 3ª);
  - 2ª ou 3ª empatada: vence quem ganhou a 1ª;
  - três empatadas: ninguém pontua.
- Mão de 11: a dupla com 11 vê as cartas do parceiro e decide se joga. A mão vale 3 e não tem truco. Se correr, a outra dupla faz 1.
- 11 a 11 (Mão de Ferro): cartas dadas e jogadas às cegas; quem vencer a mão vence a partida.

### Truco Mineiro 2×2 — Coopsportes 2026, seção Truco (p. 49)

- Manilhas fixas: 4♣ > 7♥ > A♠ > 7♦. O motor de origem usava 7♠ no lugar do A♠; corrigido.
- Partida individual até 12 tentos. A mão vale 2; Truco 4; Seis 8; o último pedido (Doze) vale a partida.
- Correr dá o valor anterior: do Truco 2, do Seis 4, do Doze 8.
- Mão de 10: a dupla decide sem mostrar nem trocar cartas. A mão vale 4.

### Pife 1×1 sem curinga — Jogos do Rei e Cacheta League

- Dois baralhos de 52 cartas (104), cada carta física com id próprio. 9 cartas para cada um. O descarte começa vazio.
- Na vez: compra do monte ou do topo do descarte, depois descarta ou bate.
- Trinca: mesmo valor com exatamente 3 naipes diferentes, de 3 a 5 cartas (a 4ª e a 5ª repetem naipe). Quatro naipes não vale.
- Sequência: 3 ou mais do mesmo naipe em ordem. A-2-3 e Q-K-A valem; K-A-2 não.
- Batida, só na própria vez:
  - com 10 cartas sem descartar, ou com 9 descartando a 10ª;
  - cada carta entra em um só jogo, e o servidor confere a mão inteira;
  - a primeira batida válida vence.
- Monte acabou: o descarte vira monte, menos a carta do topo, que continua à vista.
- Tempo: 30 s para comprar e 60 s para descartar.

## Escolhas do Submundo (onde os regulamentos não dizem)

| Ponto | Escolha |
|---|---|
| Quem abre a mão | O jogador à direita do carteador (lugar seguinte); o carteador gira a cada mão. |
| Cartas iguais de parceiros na vaza | A vaza é da dupla (empate só entre adversários). |
| Quem abre a vaza seguinte | Quem jogou a maior carta. No empate, quem jogou primeiro uma das cartas empatadas. |
| Aumentar em vez de responder | Aumentar aceita o pedido anterior. Se a outra dupla correr, quem aumentou recebe o valor aceito (ex.: 3 → 6 e correr = 3 pontos para quem pediu o 6). |
| Mão de 11 / Mão de 10 | Os dois da dupla votam. Joga se os dois votarem "jogar"; um "correr" encerra. Correr da Mão de 10 (Mineiro) dá 2 tentos à outra dupla. |
| 10 a 10 no Mineiro | Mão normal valendo 4, sem truco. |
| Tempo no Truco | Vez: 30 s, joga a primeira carta. Resposta ao truco: 20 s, corre. Decisão da Mão de 11/10: 30 s, corre. |
| Pife: carta pega do descarte | Não pode ser descartada na mesma vez. |
| Pife: limite | 400 rodadas sem batida = empate, entradas devolvidas sem taxa. |
| Quedas de conexão | A partida segue (o tempo joga pela pessoa). Sem conexão por mais de 2 min: na espera sai com devolução; em jogo é desistência (W.O.). |
| Truco: lugares | Ordem de entrada. 1º e 3º formam uma dupla, 2º e 4º a outra. |

## Dinheiro

- **Entrada fixa por partida**, cobrada uma vez. Pedidos de truco mudam os pontos da mão, não a entrada.
- **Pote** = entrada × lugares. **Taxa da casa** = 5% do pote nas mesas de fichas compradas (configurável por mesa, 0 a 20%). Grátis: 0%.
- **Truco:** o líquido vai para a dupla vencedora, metade para cada. A ficha ímpar fica com quem entrou primeiro na mesa.
- **Pife:** 100% do líquido para o vencedor.
- **A mesa decide a carteira.** O cliente não escolhe; carteira diferente da mesa é recusada.
- **Fichas compradas:** só humanos com conta, cadastro completo (quando exigido), limite de perda do dia e regra de IP/aparelho, como no Poker.
- **Uma vez só.** Cada movimento tem referência única no livro-razão:

  | Movimento | Referência |
  |---|---|
  | Entrada | `cg:<partida>:in:<jogador>:<tentativa>` |
  | Devolução | `cg:<partida>:refund:<jogador>:<tentativa>` |
  | Prêmio | `cg:<partida>:prize:<jogador>` |
  | Taxa | `cg:<partida>:fee` |

  A partida passa a `settling` com o resultado gravado. Os prêmios saem na mesma transação que a troca `settling → settled`.
  Evento repetido não paga de novo, e reinício do servidor também não.
- **Reinício:** partida em espera ou em jogo é cancelada e as entradas voltam (uma vez). Partida já terminada (`settling`) é liquidada.
- **Livro-razão fora do ar na entrada:** o lugar não vale. Se a cobrança for confirmada depois, ela volta sozinha.
- **Conferência:** o monitor soma as contas `cardgames:<partida>:pot`. Prêmios, devoluções e taxas recusados geram alerta.
- **Limite de perda do dia:** o Jogo responsável conta entradas, prêmios e devoluções do Truco e do Pife.

## Painel (aba "Truco e Pife")

- Mesas por modalidade: carteira, entrada, taxa, nome, ativa/pausada. A prévia mostra pote, taxa e prêmio.
- "Ativar/Pausar fichas compradas" por modalidade (só o proprietário). As mesas pagas começam **pausadas**.
- Partidas com filtros e totais de 30 dias: entradas, devoluções, prêmios e taxa.

## O que foi testado

- `backend/tests/cardgames_engine.test.mjs` (18 testes): regras de cada modalidade e erros corrigidos do motor de origem.
- `backend/tests/cardgames_money.test.mjs` (9 testes): entrada, devolução, prêmio, taxa, reinício, livro-razão fora do ar, privacidade e reconexão.
- `e2e/qa_cartas_ws.mjs` (48 verificações, servidor real), com 4 sessões em cada Truco e 2 no Pife:
  - compra no sandbox com confirmação repetida;
  - partidas completas;
  - reconexão;
  - privacidade;
  - mesmo saldo nas três modalidades;
  - reinício com partida paga em jogo.
- `e2e/qa_cartas_ui.py` (28 verificações, celular 390 px): Arena, salão, confirmação, mesa, sem saldo → compra → volta para a mesa, recarregar no meio da partida e painel.
  - Prints em `docs/screenshots/truco_pife/`.
