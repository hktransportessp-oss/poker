# Verificação em duas etapas por e-mail

Cada jogador pode ligar, em **Meu cadastro → Verificação em duas etapas**. Com ela ligada, depois da senha certa o login
pede um código de 6 dígitos mandado ao e-mail confirmado da conta. Só a senha não basta para entrar.

## Como funciona para o jogador

1. Confirmar o e-mail em "Meu cadastro" (já existia).
2. Tocar em **Ligar verificação por e-mail** e digitar o código que chegou.
3. Nos próximos logins: senha → código do e-mail → salão.
   - **"Lembrar este aparelho por 30 dias"** vem marcado: naquele aparelho o código não é pedido de novo por 30 dias.
     O aparelho fica lembrado por um token secreto guardado nele mesmo; o servidor guarda só o hash do token.
   - **Mandar outro código:** pode pedir de novo a cada 60 s, até 5 vezes por login.
4. **Desligar** também pede um código no e-mail atual, e esquece todos os aparelhos lembrados.
5. **Esquecer aparelhos:** faz todos pedirem o código de novo.

## Regras de segurança

- O código vale **10 minutos** e aceita **5 tentativas**. Depois disso, nem o código certo vale; é preciso entrar de novo.
- Cada código serve **uma vez só**. Um novo login invalida o código anterior.
- Senha errada não manda código, e o limite de senhas erradas continua igual.
- Códigos e tokens ficam guardados só como **hash**. A chave do serviço de e-mail e os códigos nunca vão para o log.
- **Trocar o e-mail:** com a verificação ligada, não dá. É preciso desligar antes, o que exige o código no e-mail atual.
  Assim, uma sessão roubada não consegue redirecionar os códigos.
- **Jogador que perdeu o acesso ao e-mail:** o dono tem o botão **Desligar verificação em 2 etapas** no painel
  (aba Jogadores).
  - O botão encerra as sessões da conta e fica registrado no histórico de ações.
  - Confirme a identidade da pessoa antes, por exemplo pelo "Falar com a casa" e pelo cadastro.
- **Conta do admin:** a recuperação é pelo terminal da VPS (`node scripts/admin-password.mjs`), que também desliga a
  verificação. O painel não mexe na conta do admin.
- **Sem serviço de e-mail configurado:** ninguém consegue ligar a verificação, então ninguém fica trancado do lado de fora.
- **Serviço fora do ar ou cota do dia esgotada:** quem já tem a verificação ligada vê um aviso claro. Aparelhos lembrados
  continuam entrando normalmente.

## Configurar o envio de e-mail pelo painel (sem terminal)

1. No Resend, crie a chave: **API Keys → Create API Key**, permissão **Sending access**. Toque em copiar.
2. No Submundo, abra **Painel admin → Configurações → Envio de e-mail** e preencha:
   - **Serviço:** Resend;
   - **Remetente:** `Submundo Poker <nao-responda@mail.submundopoker.tech>`, que é o domínio verificado no Resend;
   - **Chave de API:** cole a chave e toque em **Salvar**.
3. Ponha seu e-mail e toque em **Testar envio**.

Como a chave fica guardada:
- cifrada no banco (AES-256-GCM, a mesma chave `KYC_ENC_KEY` dos documentos do cadastro);
- nunca volta para a tela, que mostra só os 4 últimos caracteres;
- nunca vai para o log;
- só o dono acessa a seção;
- salvar e apagar ficam no histórico de ações, sem a chave.

Se `MESSAGING_MODE` estiver definido no `/etc/poker.env`, o arquivo vale e o painel avisa isso.

## Configurar o envio de e-mail pelo arquivo do servidor (grátis)

Os dois serviços abaixo têm plano gratuito. Escolha **um** e coloque as variáveis só em `/etc/poker.env` (nunca no Git).

| Serviço | Plano grátis | Variáveis |
|---|---|---|
| Resend | 100 e-mails por dia, 3.000 por mês | `MESSAGING_MODE=resend`, `RESEND_API_KEY`, `MAIL_FROM` |
| Brevo | 300 e-mails por dia | `MESSAGING_MODE=brevo`, `BREVO_API_KEY`, `MAIL_FROM` |

`MAIL_FROM` é o remetente, por exemplo `Submundo Poker <nao-responda@submundopoker.tech>`.

Passos:

1. Crie a conta no serviço e adicione o domínio `submundopoker.tech`.
2. O serviço mostra os registros de DNS (SPF, DKIM e, no Resend, um MX do subdomínio de envio). Cadastre-os no DNS da
   Hostinger. Sem isso, os códigos tendem a cair no spam.
3. Gere a chave de API e coloque no `/etc/poker.env` junto com `MESSAGING_MODE` e `MAIL_FROM`.
4. Reinicie o serviço (`systemctl restart poker`).
5. Ligue a verificação na sua conta de teste e faça um login de outro aparelho.

O limite diário pesa pouco: o código só é pedido em aparelho novo, ou depois de 30 dias. Os mesmos e-mails também
servem para os códigos de confirmação do cadastro completo.

## Rotas

| Rota | O que faz |
|---|---|
| `POST /api/login` | Com a verificação ligada e sem aparelho lembrado, responde `{ twoFactor, challenge, to }` em vez da sessão. Aceita `trustToken`. |
| `POST /api/login/code` | `{ challenge, code, remember }` → sessão (e `trustToken` se `remember`). |
| `POST /api/login/code/resend` | `{ challenge }` → novo código. |
| `POST /api/account/2fa/status` | Ligada ou não, e-mail mascarado, e-mail confirmado, serviço disponível, aparelhos lembrados. |
| `POST /api/account/2fa/start` | `{ purpose: 'enable' \| 'disable' }` → manda o código. |
| `POST /api/account/2fa/confirm` | `{ purpose, code }` → liga ou desliga. |
| `POST /api/account/2fa/forget-devices` | Esquece os aparelhos lembrados. |
| `POST /api/admin/user-2fa-off` | Dono: desliga para um jogador e encerra as sessões dele. |
| `POST /api/admin/mail-config` / `mail-config-save` / `mail-config-clear` / `mail-test` | Dono: envio de e-mail pelo painel. |

## Arquivos

- `backend/twoFactor.js`: códigos, desafios de login e aparelhos lembrados.
- `backend/messaging.js`: modos `resend` e `brevo`. `backend/mailSettings.js`: chave salva pelo painel (cifrada).
- Banco: migração v18, com as tabelas `login_challenges`, `trusted_devices` e `two_factor_codes` e a coluna
  `users.two_factor`.
- `frontend/src/components/LoginCode.jsx` (tela do código), `AccountModal.jsx` (ligar e desligar) e
  `admin/PlayersTab.jsx` (suporte).
- Testes: `backend/tests/two_factor.test.mjs` e `backend/tests/admin_password.test.mjs`.
