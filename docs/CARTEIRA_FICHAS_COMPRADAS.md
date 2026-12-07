# Carteira de fichas compradas

O jogador tem **duas carteiras**, cada uma com saldo disponível, fichas em jogo e extrato próprios:

| | Fichas de treino | Fichas compradas |
|---|---|---|
| Onde fica o saldo | SQLite do Submundo (`users.chips`, como sempre) | Formance Ledger (serviço separado) |
| Mesas | mesas de treino (inclusive as com adversários automáticos) | mesas marcadas como "Fichas compradas" no painel |
| Adversários automáticos | só aqui | **nunca** |
| Como entra saldo | bônus de boas-vindas e diário | compra confirmada pelo provedor |
| Ranking | conta | não conta |

A regra da mesa decide a carteira (`official_tables.wallet`: `training` ou `purchased`). Quem decide é o servidor: se o cliente indicar outra carteira ao sentar, recebe `wrong_wallet`. Mesa criada por jogador é sempre de treino. Torneios e mesas com adversários automáticos não aceitam fichas compradas.

Nesta etapa **não existe** saque, transferência entre jogadores, conversão em dinheiro nem Pix real. O modelo de resgate ainda precisa ser definido.

## Como funciona

**Contas no Formance** (ativo `SMCHIP`, quantidades inteiras; o valor cobrado usa `BRL/2`, em centavos):

| Conta | Para quê |
|---|---|
| `world` | origem de toda ficha criada por compra confirmada |
| `users:<id>:available` | saldo disponível do jogador |
| `tables:<mesa>:pool` | fichas de quem está sentado na mesa (entradas entram, pilhas finais saem) |
| `treasury:brl:received` | valor cobrado, em centavos, na mesma transação do crédito |

**Referências únicas** (também usadas como `Idempotency-Key`):

| Operação | Referência | Lançamentos |
|---|---|---|
| Compra confirmada | `purchase:<cobrança>` | `world → available` (fichas) e `world → treasury` (centavos) |
| Entrada na mesa | `buyin:<reserva>` | `available → pool` |
| Saída da mesa | `cashout:<reserva>` | `pool → available` (pilha final, maior ou menor que a entrada) |

Os metadados da transação ligam tudo: `paymentId`, `providerRef`, `chargeCents`, `userId`, `lobbyId`, `seat`, `buyIn`, `finalStack`, `net`.

**Segurança contra duplicidade e perda.** Antes de falar com o Formance, cada operação é gravada no SQLite (`purchased_ops`) com o corpo exato que será enviado. Se a rede cair ou o servidor reiniciar, a operação continua pendente e é reenviada a cada 15 segundos com a mesma referência; o Formance aplica uma única vez. Em cima disso:

- notificação do provedor repetida (mesmo `eventId`, ou outro `eventId` da mesma cobrança) não gera saldo: há trava no evento, no status da cobrança, na operação e no Formance;
- o Formance nunca deixa conta de jogador ou de mesa ficar negativa;
- o jogador só pode ter **uma reserva por vez**, em qualquer carteira: as mesmas fichas não ficam em duas mesas;
- ao fim de cada mão a pilha de cada jogador é gravada. Se o servidor cair, a devolução usa essa pilha (a mão interrompida volta ao início), uma única vez;
- se o Formance estiver fora do ar, a carteira de treino segue normal, a entrada em mesa comprada é recusada com aviso e nada se perde.

## Variáveis de ambiente

Tudo vai em `/etc/poker.env` (modelo em `deploy/poker.env.example`). Nada disso entra no Git.

| Variável | Exemplo | O que faz |
|---|---|---|
| `PURCHASED_WALLET` | `off` | `off` desligada (padrão), `local` livro simulado no SQLite, `formance` serviço Formance |
| `FORMANCE_URL` | `http://127.0.0.1:9000` | endereço HTTP do Formance (API `/v3`) |
| `FORMANCE_LEDGER` | `submundo` | nome do ledger (criado sozinho na primeira vez) |
| `FORMANCE_TOKEN` | *(vazio)* | token Bearer, só se o Formance exigir autenticação |
| `FORMANCE_TIMEOUT_MS` | `8000` | tempo máximo de cada chamada |
| `PAYMENTS_MODE` | `disabled` | `disabled` (padrão) ou `sandbox` (provedor simulado). **Não há modo de compra real** |
| `PAYMENTS_SANDBOX_IN_PRODUCTION` | `yes` | confirmação para ligar o sandbox com `NODE_ENV=production` |
| `PAYMENTS_WEBHOOK_SECRET` | *(longo e aleatório)* | assina as notificações do provedor (HMAC-SHA256). Sem ele, só o botão interno do sandbox funciona |
| `CHIP_PACKAGES` | `[{"id":"p10","chips":10000,"cents":1000}]` | pacotes à venda. Os padrões são só exemplos de sandbox |
| `PURCHASED_RECONCILE_MS` | `15000` | intervalo do reenvio de operações pendentes |

## Rodar em sandbox

**1. Sem Formance (mais simples).** O livro simulado usa as mesmas regras (referência única, saldo nunca negativo) e guarda tudo no SQLite:

```bash
cd backend
PURCHASED_WALLET=local PAYMENTS_MODE=sandbox ADMIN_USERNAME=Dono ADMIN_PASSWORD=senhaAdmin1 node server.js
```

No painel Admin, crie uma mesa livre com **Carteira da mesa = Fichas compradas**. No celular: toque no saldo → aba **Fichas compradas** → **Comprar fichas** → escolha um pacote (fica "Aguardando pagamento") → **Simular pagamento (teste)** → as fichas aparecem. Sente na mesa nova e confira o extrato.

Para repetir a notificação como o provedor faria (`PAYMENTS_WEBHOOK_SECRET=teste` no servidor):

```bash
BODY='{"type":"payment.paid","eventId":"evt-1","providerRef":"<providerRef da cobrança>","amountCents":1000}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac 'teste' -hex | sed 's/^.* //')
curl -s -X POST http://127.0.0.1:3000/api/payments/webhook/simulated -H "x-signature: $SIG" -d "$BODY"
```

Enviar de novo responde `duplicate: true` e o saldo não muda.

**2. Com o Formance de verdade.** O repositório [formancehq/ledger](https://github.com/formancehq/ledger) está na **v3** (versão candidata a lançamento, `v3.0.0-rc.5` quando isto foi escrito; não usa PostgreSQL). A integração segue o `openapi.yml` dessa versão. Para um nó único de teste (imagem `ghcr.io/formancehq/ledger` ou `go run .`, conforme o guia `docs/ops/deployment.md` do repositório):

```bash
ledger run --node-id 1 --cluster-id submundo-dev --bind-addr 127.0.0.1:7777 --grpc-port 8888 \
  --wal-dir ./wal/node-1 --data-dir ./data/node-1 --http-port 9000 --bootstrap
```

Depois, no servidor do Submundo: `PURCHASED_WALLET=formance FORMANCE_URL=http://127.0.0.1:9000 PAYMENTS_MODE=sandbox`. Confira `curl http://127.0.0.1:9000/readyz` antes. Mantenha a porta do Formance fechada para a internet (`ufw` já nega tudo que não é SSH e nginx).

> **Aviso.** Os testes automáticos do Submundo exercitam o cliente do Formance contra um servidor de teste que imita a API `/v3` (`backend/tests/fakeFormance.mjs`). Eles provam que o pedido sai no formato do contrato e que as respostas e os erros são tratados, mas **não substituem uma rodada contra o Formance real**. Faça essa rodada na sandbox (compra, entrada, saída, reinício) antes de qualquer uso com dinheiro.

## Antes de vender de verdade (decisões pendentes)

- Escolher e contratar o provedor de pagamento (Pix) e implementar a verificação das notificações dele no lugar do provedor simulado.
- Definir o modelo de resgate (saque, prazos, limites) e a revisão jurídica, de cadastro verificado e de jogo responsável.
- Formance v3 está em versão candidata. Um nó único serve para teste; o próprio projeto recomenda 3 nós para produção. Definir backup do livro e janela de manutenção.
- Se um jogador sai com a conexão caída no meio da mão, a regra atual do jogo vale (assento guardado e saída ao fim do prazo).
- Não há rake (taxa da casa) nesta etapa: a soma das pilhas é igual à soma das entradas.

## Testes

```bash
cd backend && npm test          # inclui purchased_unit, purchased_formance e purchased_server
python3 e2e/qa_carteira_dupla.py # celular 390 px (backend com PURCHASED_WALLET=local PAYMENTS_MODE=sandbox)
```
