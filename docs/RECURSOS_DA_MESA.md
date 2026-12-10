# Recursos da mesa e da área do cliente

## Banco de tempo
Cada jogador tem 30 segundos extras (`TIME_BANK_START_S`). Quando os 20 segundos da vez acabam, o banco entra sozinho. O relógio fica azul e mostra ⏳. O tempo usado é descontado. A cada 10 mãos o jogador ganha mais 5 segundos, até 60 (`TIME_BANK_MAX_S`). Se o banco acaba, o servidor passa (se der) ou desiste, como antes.

## Ausente (mesas cash)
- "Encerrar partida" → **Ficar ausente**: vale a partir da próxima mão. O jogador não recebe cartas e não paga blinds. As fichas e o lugar ficam guardados.
- Uma barra mostra **Voltar ao jogo**.
- Quem deixa o relógio acabar duas vezes seguidas fica ausente sozinho.
- Depois de 10 minutos ausente (`SIT_OUT_MAX_MS`), o lugar é liberado e as fichas voltam para a carteira.
- Em torneio não existe ausente: as fichas seguem na mesa.

## Estatísticas e nível
Menu do salão → **Minhas estatísticas**:
- mãos jogadas;
- VPIP (entra no pote) e PFR (aumenta antes do flop);
- mãos ganhas e maior ganho numa mão;
- resultado no treino e em fichas compradas.

O nível (1 + raiz de mãos/10) aparece ao lado do nome na mesa. Ele mostra só experiência e não dá vantagem.

## Devolução de taxa (rakeback)
O dono define o percentual em Painel → Receita da casa (0 a 50%; 0 desliga, que é o padrão). O jogador resgata em "Minhas estatísticas", a partir de 10 fichas. O valor volta na mesma carteira em que a taxa foi paga. Em fichas compradas, sai da conta `house:rake` do livro-razão.

## Falar com a casa
Menu do salão → **Falar com a casa**:
- o jogador abre um chamado: compra ou saque, problema na mesa, conta, denúncia ou outro;
- vê as respostas ("nova resposta") e pode responder.

O dono responde em Painel → **Suporte**. Novo chamado avisa no webhook de alertas.

## Filtro de mesas
Com mais de 3 mesas, o salão mostra filtros: todas, fichas compradas, treino e faixas de blinds.
