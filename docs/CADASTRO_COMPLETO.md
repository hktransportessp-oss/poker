# Cadastro completo

Com `REGISTRATION_MODE=complete`, o cadastro segue o padrão das casas profissionais. A conta é criada em 4 etapas:

1. **Conta:** usuário, senha (repetida), e-mail e celular com DDD.
2. **Dados pessoais:** nome completo, CPF e data de nascimento (18+). Profissão é opcional. Os dados são conferidos na Receita Federal pelo Datavalid, se configurado.
3. **Endereço:** CEP (preenche rua, bairro e cidade pelo ViaCEP quando possível), número, complemento e UF.
4. **Declarações:** pessoa politicamente exposta (PEP) sim/não com o cargo, 18 anos ou mais, Termos de Uso, Política de Privacidade, regras de jogo responsável e, opcional, promoções.

Cada CPF, e-mail e celular só pode ter uma conta. Ou a conta é criada inteira, ou nada é gravado.

Depois de entrar, o jogador completa em **Meu cadastro**, no menu do salão:
- confirma o e-mail e o celular com códigos de 6 dígitos (valem 15 min; até 5 tentativas; 1 reenvio por minuto; 6 por dia);
- envia frente e verso do documento (CNH, RG, Passaporte ou RNE) e uma selfie segurando o documento. A foto é reduzida no aparelho antes do envio.

O dono confere em **Painel → Cadastros** e aprova ou recusa com motivo, que o jogador vê. Se o CPF ainda não foi conferido automaticamente, aprovar confirma nome, CPF e nascimento pelo documento. Quem declara PEP abre um alerta em Segurança.

## Trava das fichas compradas
No modo `complete`, comprar fichas, sentar em mesa paga, entrar em torneio pago e sacar exigem o cadastro completo. A mensagem de bloqueio diz o que falta. As fichas de treino continuam livres. `KYC_FOR_MONEY=on|off` força a regra em qualquer modo.

Contas antigas também completam tudo por "Meu cadastro", inclusive nome, CPF e nascimento. Com conferência pendente, o jogador entra normalmente; só o dinheiro fica travado.

## Envio dos códigos
| Variável | Para que serve |
|---|---|
| `MESSAGING_MODE` | `log` (padrão fora de produção): o código vai para o log e aparece na tela de teste. `webhook`: POST em `MESSAGING_WEBHOOK_URL` com `{channel: 'email'|'sms', to, subject, text}`, assinado em `x-signature` com `MESSAGING_WEBHOOK_SECRET`. Serve para ligar Resend, SendGrid, Zenvia, Twilio etc. `resend` ou `brevo`: e-mail direto pela API (veja `docs/VERIFICACAO_EM_DUAS_ETAPAS.md`; SMS nesses modos não sai). `off`: não envia (padrão em produção até configurar). |

## Documentos
- As imagens são aceitas só em JPG, PNG ou WEBP (10 KB a 5 MB). O tipo é conferido pelo conteúdo, não pelo nome do arquivo.
- Ficam cifradas (AES-256-GCM) na pasta `kyc/`, ao lado do banco.
- Defina `KYC_ENC_KEY` (64 caracteres hex). Sem ela, uma chave é criada em `kyc.key` só para teste. Guarde a chave fora do servidor e faça backup dela junto com a pasta `kyc/`.
- Só o dono vê as imagens, e cada abertura fica na auditoria.

## O que falta para operar de verdade
- Ligar o envio de e-mail e SMS (`MESSAGING_MODE=webhook`) e o Datavalid.
- Revisar Termos e Política de Privacidade com um advogado, inclusive o prazo de guarda dos documentos (LGPD) e as regras de apostas.
- Para volume grande, trocar a conferência manual da selfie por um serviço de biometria com prova de vida. O ponto de troca é `kyc.review`.
