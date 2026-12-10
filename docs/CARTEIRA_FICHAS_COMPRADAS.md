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
| `house:rake` | taxa da casa nas mesas (ver `docs/TAXA_DA_CASA.md`) |
| `house:fees` | taxa da casa nas inscrições de torneio |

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
| `PURCHASED_RECONCILE_MS` | `15000` | intervalo do reenvio de operações pendentes |

## Preços e entradas no painel

Tudo abaixo se configura no painel do administrador. Compras e pagamentos reais seguem **desligados**; os preços e as entradas funcionam no modo de teste.

**Pacotes de fichas** (aba *Pacotes*): nome, quantidade de fichas, preço em reais e ordem de exibição; o administrador cria, edita, ativa e desativa. "Comprar fichas" mostra só os pacotes ativos, na ordem. O preço, a quantidade e o nome ficam gravados na própria cobrança no momento da compra: mudar um pacote depois não altera cobranças anteriores. Um pacote de exemplo (10.000 fichas por R$ 10,00) é criado só se ainda não existir nenhum. A variável `CHIP_PACKAGES` deixou de existir.

**Mesas** (aba *Mesas oficiais*): carteira aceita (treino ou compradas), entrada mínima e máxima em fichas, blinds e lugares. Exemplo: entrada de 1.000 a 5.000, blinds 10/20. O servidor valida o valor e reserva as fichas da carteira da mesa ao sentar. Mesa de fichas compradas nunca tem adversários automáticos.

**Torneios** (aba *Torneios*): inscrição gratuita ou em fichas; se for em fichas, a carteira (treino ou compradas) e o valor. A **pilha inicial** é outro campo (exemplo: inscrição de 2.000 e pilha de 10.000 fichas de torneio).
- A inscrição é cobrada uma única vez. Repetir o pedido, ou pedir ao mesmo tempo, não cobra de novo.
- O valor e a carteira cobrados ficam gravados na inscrição. Depois que alguém se inscreve, carteira e valor do torneio não mudam mais.
- Se o torneio for cancelado (pelo administrador, por falta de jogadores ou porque o servidor reiniciou), cada inscrição cobrada volta para a carteira de origem, uma única vez. Quem desistir antes do início também recebe de volta.
- Fichas de treino: a cobrança e a inscrição acontecem na mesma transação do SQLite. Fichas compradas: mesmo esquema de diário e referência única do livro-razão (`tfee:<torneio>:<jogador>:<rodada>` e `trefund:...`), com a conta `tournaments:<torneio>:entries`. Se o livro-razão estiver fora do ar, a inscrição fica "processando" e só vale (e só dá direito a sentar) depois de cobrada; se o torneio for cancelado nesse intervalo, a devolução acontece sozinha depois da cobrança.
- As inscrições cobradas ficam na conta do torneio depois que ele termina. **Prêmio** é outra coisa, registrado à parte no *Financeiro*.

**Financeiro** (só o proprietário): registra o prêmio ligado ao torneio (terminado) e ao vencedor (a colocação precisa bater), em reais. **O pagamento é simulado**: "Pagar (simulado)" só marca o prêmio como pago, uma única vez, sem mover dinheiro. O resumo mostra compras (teste), inscrições cobradas e devolvidas por torneio e os prêmios.

**Permissões** (aba *Acessos*, só o proprietário): três permissões separadas, que ele concede e retira por jogador:

| Permissão | O que libera |
|---|---|
| `packages_edit` | criar, editar, ativar e desativar pacotes |
| `tables_config` | criar e editar mesas oficiais (carteira, entradas, blinds, lugares) |
| `tournaments_config` | agendar, editar e cancelar torneios (inscrição, carteira, pilha, vagas, horário) |

Quem tem só uma delas vê no painel apenas a aba dela; o resto (jogadores, ajuste de fichas, Financeiro, Acessos, auditoria) é do proprietário.

**Auditoria** (aba *Configurações → Alterações recentes*): cada alteração de pacote, mesa, torneio e permissão registra quem fez, a data, o valor anterior e o novo (por exemplo `Preço: R$ 100,00 → R$ 90,00`). Salvar sem mudar nada não gera registro.

**Para o jogador**: antes de confirmar, a tela mostra o preço em reais e a carteira que recebe (compra de pacote), a inscrição em fichas, a carteira usada e a pilha inicial (torneio), e a entrada em fichas com a carteira (mesa). Se o preço mudou entre a tela e o toque em confirmar, a operação é recusada (`package_changed` / `terms_changed`) e a pessoa confirma de novo com os valores novos.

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
