# Cadastro verificado (nome completo, CPF, nascimento)

## Modos (`REGISTRATION_MODE`, no backend)
| Valor | O que o cadastro pede | Acesso ao jogo |
|---|---|---|
| `off` (padrão) | usuário e senha, como antes | aprovação do admin |
| `declared` | + data de nascimento (18+ checado no servidor) | aprovação do admin |
| `required` | + nome completo, CPF e nascimento; consulta ao Datavalid | aprovação do admin **e** "Dados cadastrais conferidos" |

Valor desconhecido vira `required`. Falha do Datavalid **nunca** muda o modo: o cadastro fica "Verificação pendente".

## Situações exibidas no painel
Idade declarada · Verificação pendente · Dados cadastrais conferidos · Dados divergentes · Conta antiga (sem verificação).
No modo `required`, só `pending` e `divergent` travam o acesso; a trava está em `login` e em `userFromToken` (usado por `/me`, rotas autenticadas e entrada no WebSocket). Sessões já abertas caem quando a situação deixa de ser válida.

## Variáveis de ambiente no Render (backend)
| Variável | Uso |
|---|---|
| `REGISTRATION_MODE` | `off`, `declared` ou `required` |
| `DATAVALID_URL` | endpoint de validação de pessoa física (v5), conforme o contrato Serpro |
| `DATAVALID_CONSUMER_KEY` / `DATAVALID_CONSUMER_SECRET` | credenciais OAuth2 (client_credentials) |
| `DATAVALID_BEARER` | alternativa: token fixo (ex.: demonstração) |
| `DATAVALID_TOKEN_URL` | opcional; padrão `https://gateway.apiserpro.serpro.gov.br/token` |
| `DATAVALID_RFB_TEMPLATE_ID` | id do template de privacidade da RFB |
| `DATAVALID_NAME_MIN` | similaridade mínima do nome (0–1, padrão 0.9) |
| `DATAVALID_TIMEOUT_MS` | padrão 8000 |
| `CPF_HASH_PEPPER` | segredo para o hash do CPF (impede CPF duplicado) |
| `VERIFY_MAX_ATTEMPTS` | tentativas de correção por conta (padrão 5) |

## Dados guardados
Tabela `user_identity` (separada de `users`): nome, CPF normalizado (com zeros), hash do CPF, nascimento, data/resultado da consulta. A resposta completa do Datavalid **não** é guardada. CPF, nascimento e respostas não vão para logs, `/me`, listas, estado de mesa; o painel recebe só nome e CPF mascarado.

## Contas antigas
A migração marca todas como `legacy` e preserva o acesso. Para exigir verificação depois:
`UPDATE users SET verification='pending' WHERE verification='legacy' AND username != '<admin>';`
e peça que informem os dados (tela de login → "Corrigir dados"). Contas `pending` sem dados em `user_identity` precisam enviar os dados pela rota `/api/verification/correct`.

## Pendência de validação real
O formato exato da resposta do Datavalid v5 e a URL de produção **não foram validados** contra o Serpro (documentação inacessível ao robô, sem credenciais de sandbox). `datavalid.js` trata qualquer resposta não reconhecida como inconclusiva (cadastro pendente). Teste no sandbox oficial antes de ligar `required` e ajuste `interpretResponse` se necessário.
