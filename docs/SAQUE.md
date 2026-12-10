# Saque por Pix

O jogador troca fichas compradas por reais, por Pix, na chave CPF do próprio cadastro. A casa ainda não escolheu o provedor de Pix. Por isso o saque vem **desligado** e só funciona em **modo de teste**, com um provedor simulado. O modo de teste não envia dinheiro.

> Antes de pagar dinheiro real a jogadores, consulte um advogado sobre as regras de apostas e de prevenção à lavagem de dinheiro que se aplicam à casa.

## Como funciona

1. **Pedido.** Na carteira, aba "Fichas compradas", o jogador toca em **Sacar**, digita o valor, confere e confirma.
   - Exige cadastro conferido (nome completo e CPF verificados).
   - O Pix vai só para a chave CPF do titular. Não é possível informar outra chave.
   - Respeita o valor mínimo e os limites por dia e por mês.
   - Permite um saque em andamento por vez.
   - Usa apenas fichas disponíveis. Fichas que estão numa mesa não entram.
   - Jogador em pausa ou autoexclusão pode sacar.
2. **Fichas separadas.** As fichas saem do saldo e ficam numa conta só deste saque (`withdrawals:<id>:hold`). Elas não somem e não podem ser usadas em mesas.
3. **Revisão.** O saque espera a aprovação do dono, na aba **Saques** do painel, quando:
   - o valor está acima do limite de aprovação automática;
   - é o primeiro saque da conta;
   - há alerta de segurança aberto com o jogador;
   - o jogador jogou poucas mãos nas mesas pagas;
   - ou `WITHDRAW_REVIEW_ALL=yes` está ligado.

   Caso contrário, o saque é aprovado sozinho. O dono recebe aviso no webhook de alertas quando há saque esperando.
4. **Envio.** O Pix vai ao provedor. O id do saque é a chave de idempotência: reenviar nunca paga duas vezes.
5. **Pago.** O provedor confirma por notificação assinada. As fichas separadas voltam para `world`, ou seja, saem de circulação.
6. **Não pago.** Se o dono recusa (com motivo que o jogador vê), o jogador cancela durante a análise ou o banco recusa o Pix, as fichas voltam para o saldo disponível, uma única vez.

A conferência do dinheiro (aba Segurança) passa a checar: fichas criadas = compras creditadas − saques pagos.

## Câmbio

`WITHDRAW_CHIPS_PER_REAL` fichas valem R$ 1,00. O padrão é 1.000, o mesmo do pacote de exemplo (10.000 fichas por R$ 10). Se os pacotes tiverem outro preço, ajuste o câmbio. Se o câmbio do saque for melhor que o preço da compra, a casa perde dinheiro em cada compra seguida de saque.

## Variáveis de ambiente

| Variável | Para que serve | Padrão |
|---|---|---|
| `PAYOUTS_MODE` | `sandbox` liga o provedor simulado. Qualquer outro valor deixa o saque desligado. | desligado |
| `PAYOUTS_SANDBOX_IN_PRODUCTION` | `yes` permite o modo de teste com `NODE_ENV=production` | não |
| `PAYOUTS_WEBHOOK_SECRET` | Segredo da assinatura das notificações de Pix (usa `PAYMENTS_WEBHOOK_SECRET` se vazio) | — |
| `PAYOUT_SANDBOX_DELAY_MS` | Tempo até o "banco" simulado confirmar | 4000 |
| `PAYOUT_SANDBOX_FAIL_CENTS` | Valor (em centavos) que o simulador sempre recusa, para testar a devolução | — |
| `WITHDRAW_CHIPS_PER_REAL` | Fichas por R$ 1,00 | 1000 |
| `WITHDRAW_MIN_CENTS` | Saque mínimo | 2000 (R$ 20) |
| `WITHDRAW_DAY_MAX_CENTS` | Máximo por jogador por dia | 500000 (R$ 5.000) |
| `WITHDRAW_MONTH_MAX_CENTS` | Máximo por jogador por mês | 2000000 (R$ 20.000) |
| `WITHDRAW_REVIEW_ABOVE_CENTS` | A partir deste valor, sempre revisão | 50000 (R$ 500) |
| `WITHDRAW_MIN_HANDS_AUTO` | Mãos em mesas pagas para aprovação automática | 20 |
| `WITHDRAW_REVIEW_ALL` | `yes` manda todo saque para revisão | não |
| `WITHDRAW_TICK_MS` | Intervalo da rotina que reenvia Pix parado | 30000 |

## Ligar um provedor real

1. Crie `backend/purchased/<provedor>Payouts.js` com o mesmo contrato do provedor simulado, descrito no topo de `payouts.js`:
   - `name`;
   - `send({ id, cents, pixKey, holderName, holderCpf })`, que devolve `{ providerRef }`, ou lança `PayoutError` (definitiva ou temporária).
2. Faça o provedor chamar `POST /api/payouts/webhook/<name>` com `{ eventId, type: 'payout.paid' | 'payout.failed', providerRef, reason? }`, assinado em `x-signature`. Se o provedor usar outro formato, traduza dentro do módulo antes de chamar `processPayoutWebhook`.
3. Ligue o provedor em `withdrawals.init` para um novo valor de `PAYOUTS_MODE`.
4. Teste primeiro no ambiente de testes do provedor e com valores pequenos.
