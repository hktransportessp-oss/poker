# Taxa da casa e prêmios

## Mesas (rake por pote)

- Só em mesa cash. Mesa de **fichas compradas**: 10% do pote com teto de **3 big blinds** (padrão). Mesa de **treino**: sem taxa, a não ser que o painel defina uma (útil para ensinar).
- **Sem flop, sem taxa:** mão que termina antes do flop não paga nada. Se o flop saiu (inclusive num all-in), paga.
- Taxa = piso(pote × percentual), limitada ao teto. Com potes paralelos, cada pote paga a sua parte, na proporção do tamanho.
- O vencedor recebe o pote menos a taxa. A mesa mostra a regra embaixo do pote e, no fim da mão, quanto foi cobrado.
- Configurável por mesa oficial no painel (Mesas oficiais → Taxa da casa por pote / Teto da taxa). Mesa criada por jogador nunca cobra.
- Código: `backend/game/Rake.js` (cálculo), `PotManager.runShowdown` e `Game.checkForSoloSurvivor` (cobrança), `house.recordHandRake` (registro).

## Torneios (taxa sobre as inscrições)

- Das inscrições cobradas, a casa fica com `house_pct` (padrão **10%**, editável por torneio no painel) e o resto é o prêmio.
- Prêmio pago **sozinho** quando o torneio termina, pela tabela de premiação (`house.payoutShares`): até 3 inscritos o 1º leva tudo; 4–6: 65/35; 7–12: 50/30/20; 13–20: 40/25/15/12/8; mais que isso, 7 a 9 lugares.
- Torneio de treino paga no saldo de treino; torneio de fichas compradas paga pelo livro-razão. Uma única vez (`tournaments.prize_status`).
- O registro manual de prêmios em reais (aba Financeiro) continua existindo, à parte.

## Livro-razão (fichas compradas)

| Operação | Referência | Lançamento |
|---|---|---|
| Taxa de uma mão | `rake:<mesa>:<mão>` | `tables:<mesa>:pool → house:rake` |
| Prêmio de torneio | `tprize:<torneio>:<jogador>` | `tournaments:<id>:entries → users:<id>:available` |
| Taxa do torneio | `thouse:<torneio>` | `tournaments:<id>:entries → house:fees` |

As referências são únicas: repetir, perder a rede ou reiniciar o servidor nunca cobra nem paga duas vezes.

## Relatórios

- **Painel → Receita da casa:** totais por carteira e tipo, por dia e por mesa/torneio, e saldo de `house:rake` e `house:fees` no livro-razão.
- **Carteira do jogador → Taxa paga:** quanto o jogador pagou nos últimos 30 dias. A taxa de cada mão é atribuída a quem pôs fichas no pote, na proporção do que pôs (`rake_paid`), base da futura devolução de parte da taxa.
- **Apostas paralelas** não existem nas mesas de fichas compradas.
