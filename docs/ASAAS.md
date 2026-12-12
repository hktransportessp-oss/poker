# Pix pelo Asaas — compra de fichas

O Submundo cobra a compra de fichas por **Pix no Asaas**. O jogador vê o QR Code e o "copia e cola". Quando o Pix chega, as fichas entram sozinhas na carteira de fichas compradas.

## Como funciona

1. O jogador escolhe o pacote e confirma.
   - O servidor cadastra o jogador no Asaas, só na primeira compra, com o nome e o CPF do cadastro conferido.
   - Depois cria a cobrança Pix, que vence no fim do dia.
2. A tela mostra o QR Code e o código copia e cola. A cada 4 segundos ela pergunta se o pagamento chegou.
3. O Asaas avisa o Submundo (webhook) quando o Pix é pago.
4. **Antes de creditar, o servidor consulta a cobrança no próprio Asaas.** Só credita se ela estiver paga e com o mesmo valor do pacote. Um aviso falso não gera fichas, mesmo com o token vazado.
5. **Crédito único.** Cada cobrança credita uma vez só, mesmo com avisos repetidos ou o servidor reiniciando.
6. **Aviso perdido.** A cada 2 minutos o servidor confere os Pix em aberto e credita o que já estiver pago.
7. **Pix vencido** (`PAYMENT_OVERDUE`) ou apagado: a cobrança falha e nada é cobrado.
8. **Estorno ou contestação depois do crédito:** gera um alerta crítico no painel (aba Segurança). As fichas **não** são tiradas sozinhas, porque podem já ter sido usadas: a decisão é sua.

## Configurar (ambiente de teste do Asaas)

1. **Crie a conta de teste** em https://sandbox.asaas.com. Em Integrações, gere uma **chave de API**: ela começa com `$aact_hmlg_`.
2. **Gere um token para o webhook** (32 caracteres ou mais) na VPS:
   ```bash
   openssl rand -hex 24
   ```
3. **Cadastre o webhook no Asaas** (Integrações → Webhooks):
   - URL: `https://submundopoker.tech/api/payments/webhook/asaas`
   - Token de autenticação: o valor gerado no passo 2
   - Eventos de cobrança: `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`, `PAYMENT_OVERDUE`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED` e os de chargeback
4. **Coloque no `/etc/poker.env`** (nunca no GitHub):
   ```
   PURCHASED_WALLET=local          # ou formance
   PAYMENTS_MODE=asaas
   ASAAS_API_KEY=$aact_hmlg_...
   ASAAS_WEBHOOK_TOKEN=<token do passo 2>
   ```
5. **Reinicie o jogo:** `systemctl restart poker`.
   - No registro deve aparecer: "Pix pelo Asaas ativo (ambiente de teste do Asaas)".
   - Se faltar a chave ou o token, aparece o aviso e a compra fica desligada.

No ambiente de teste, o Pix é pago pelo painel do Asaas de teste. Nenhum dinheiro de verdade passa.

## Dinheiro real (só depois de advogado e contador)

São necessárias **três** configurações juntas. Sem qualquer uma delas, a compra fica desligada:

```
ASAAS_ENV=production
ASAAS_API_KEY=$aact_prod_...
PAYMENTS_REAL_MONEY=yes
```

Também troque o webhook para a conta de produção do Asaas, com outro token.

Antes de ligar:
- **Livro oficial:** use `PURCHASED_WALLET=formance`. O `local` é um livro simulado.
- **Jogo com prêmio em dinheiro** tem exigências legais e fiscais próprias no Brasil. Ligue só com aprovação do advogado e do contador.

## O que ainda não usa o Asaas

**Saque de fichas compradas para Pix.** Continua no provedor simulado. A transferência do Asaas (`POST /v3/transfers`) não tem chave de idempotência. Para ligar o saque com segurança, falta usar a "validação de saque via webhook" do Asaas, para que um reenvio nunca pague duas vezes.

## Testes

- `backend/tests/asaas.test.mjs` usa um Asaas falso no lugar da API real. Cobre:
  - configuração segura;
  - cliente criado uma vez só;
  - cobrança e QR Code;
  - token do webhook;
  - aviso falso;
  - valor diferente;
  - Asaas fora do ar;
  - aviso perdido;
  - vencimento, estorno e cobrança de fora do jogo;
  - id de cobrança repetido.
- `e2e/fake_asaas.mjs` é o Asaas falso para rodar o jogo localmente com `ASAAS_BASE_URL=http://localhost:3999/v3`.
