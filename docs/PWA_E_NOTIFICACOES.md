# App instalável (PWA), notificações e caixa de mensagens

## O que o jogador vê
- **Instalar:**
  - No Android (Chrome), "App e notificações" no menu do salão mostra **Instalar aplicativo** quando o navegador oferece a instalação.
  - No iPhone (Safari), a mesma tela mostra o passo a passo: Compartilhar → Adicionar à Tela de Início.
- **Abrir:** o ícone (ficha verde com S) abre a Arena (`/?origem=app`). Com sessão salva, o jogador segue para o salão como no navegador. Se precisar entrar, volta para o destino pedido depois do login.
- **Notificações:**
  - A permissão só é pedida quando o jogador toca em **Ativar notificações**.
  - A tela mostra os estados ativado, desativado, bloqueado, incompatível e "no iPhone, instale o app primeiro".
  - No iPhone, o push só funciona no app instalado (iOS 16.4 ou mais novo).
- **Promoções:** a opção "Quero receber promoções e novidades" é separada da permissão do aparelho. Campanhas de promoção respeitam as duas. Avisos de serviço respeitam só a permissão.
- **Mensagens:** o sino no salão abre a caixa de mensagens, com histórico e lidas/não lidas. Funciona mesmo com o push desligado. Cada campanha gera uma mensagem por conta.
- **Navegador:** quem não instala continua usando o site normalmente.

## Painel → PWA e notificações
O acesso é controlado no servidor pelas permissões `notifications` (ver) e `notifications_send` (disparar). O proprietário tem as duas. O painel mostra:
- **Números:** instalações detectadas, ativas em 7 e 30 dias, assinaturas push válidas, contas vinculadas e quem aceita promoções.
- **Distribuição:** por Android, iPhone e outros, com a última atividade.
- **Regiões aproximadas:** "Localização indisponível" quando não há dado.
- **Lista de instalações:** com filtros de plataforma, região e atividade.
- **Nova campanha:**
  - título, mensagem e destino interno: Arena, salão, torneios, carteira ou caixa de mensagens;
  - canal (caixa, push ou os dois) e tipo (promoção ou serviço);
  - segmento por plataforma, região e atividade;
  - prévia, **Enviar teste para mim**, **Calcular público** e confirmação.
- **Histórico:** autor, data, público, situação, mensagens lidas e abertas, push aceitos, falhas, exibidos e cliques.

**Instalação detectada** é um id aleatório guardado no app. Ele é criado e contado no evento de instalação do Android (`appinstalled`) ou na primeira abertura em modo instalado (Android e iPhone). Reenviar o mesmo id só atualiza a linha. Acesso pelo navegador não conta. O número não é o de aparelhos físicos: no iPhone, o Safari e o app instalado guardam dados separados. Não há fingerprinting.

**Push aceito** quer dizer que o serviço de push (Google, Apple, Mozilla) recebeu a mensagem. **Exibida** quer dizer que o app confirmou que mostrou a notificação. Algumas confirmações não voltam (aparelho desligado, economia de bateria).

## Envio
- A fila fica no SQLite (`push_deliveries`), com uma linha por campanha e assinatura. É processada em lotes de 50 a cada `PUSH_TICK_MS` e retomada depois de reinício.
- Falha temporária (429, 5xx ou rede) tenta de novo até 4 vezes, com espera crescente.
- Resposta 404 ou 410 do serviço marca a assinatura como inválida.
- O destino do clique é validado no servidor (lista fechada de rotas internas) e de novo no service worker.
- Endereços de assinatura só são aceitos de serviços de push conhecidos (Google FCM, Apple, Mozilla, Windows).

## Mesa: reconexão e atualização
- Ao voltar do segundo plano, desbloquear a tela ou trocar de rede, o app manda um `ping`. Sem resposta em 3 s, reconecta na hora e o servidor reenvia o estado da mesa.
- As jogadas ficam travadas até o estado chegar.
- Cada jogada leva um id do ponto de decisão. Toque duplo ou reenvio depois de reconectar é ignorado pelo servidor.
- Versão nova do app nunca recarrega na mesa. O aviso "Nova versão" aparece fora da mesa, e a troca também acontece quando o app vai para o segundo plano fora da mesa.
- O service worker guarda só arquivos públicos (HTML, JS, CSS, ícones, imagens). `/api`, sessão, carteira, painel e estado da mesa vêm sempre do servidor. Sem conexão, o app abre e mostra "Reconectando".

## Variáveis de ambiente
| Variável | Onde | Para que serve |
|---|---|---|
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | backend | Chaves do push. Gere uma vez com `npx web-push generate-vapid-keys` e guarde no `.env` da VPS, fora do Git. **Nunca troque:** trocar invalida todas as assinaturas. Sem elas, o servidor cria `vapid.json` ao lado do banco, o que serve só para teste. |
| `VAPID_SUBJECT` | backend | `mailto:` de contato da casa (ex.: `mailto:contato@seudominio.com`). |
| `PUSH_ENABLED` | backend | `off` desliga o push (a caixa de mensagens continua). |
| `PUSH_TICK_MS` | backend | Intervalo da fila (padrão 15000). |
| `GEO_SOURCE` | backend | `cloudflare` liga a localização aproximada. |
| `TRUSTED_PROXIES` | backend | Proxies locais confiáveis (padrão `127.0.0.1/32,::1/128`, o Nginx). |
| `CF_IP_RANGES` | backend | Substitui a lista de faixas da Cloudflare embutida, se ela mudar. |
| `VITE_API_BASE=same-origin` | build do frontend | API e WebSocket (`/ws`) no mesmo domínio HTTPS. |

## Para publicar (depois da revisão do PR)
1. **Domínio com HTTPS:** push e instalação exigem HTTPS; o IP sem certificado não serve. Aponte o domínio para a VPS pela Cloudflare (proxy laranja).
2. **Cloudflare:**
   - SSL/TLS em **Full (strict)**, com certificado de origem no Nginx.
   - **WebSockets** ligado.
   - Rules → Transform Rules → Managed Transforms: ligar **Add visitor location headers**.
   - Cache Rules:
     - **Bypass cache** para `/api/*`, `/ws*`, `/admin*`, `/sw.js`, `/manifest.webmanifest`, `/` e `/index.html`;
     - cache normal para `/assets/*`, que tem nome com hash.
   - Não ligar Rocket Loader nem Auto Minify no `sw.js`.
3. **Nginx:** a configuração do repositório (`deploy/nginx-poker.conf`) já traz essas regras; aplique com o `install.sh`, como explica o `docs/DEPLOY_VPS.md`. As regras equivalentes, para referência:
   ```nginx
   location = /sw.js               { add_header Cache-Control "no-cache, no-store, must-revalidate"; try_files $uri =404; }
   location = /manifest.webmanifest { add_header Cache-Control "no-cache"; default_type application/manifest+json; try_files $uri =404; }
   location = /index.html          { add_header Cache-Control "no-cache"; }
   location /assets/               { add_header Cache-Control "public, max-age=31536000, immutable"; }
   location /api/                  { add_header Cache-Control "no-store" always; proxy_pass http://127.0.0.1:3000; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
   location /ws                    { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_read_timeout 3600s; }
   ```
4. **Chaves VAPID:** coloque no `.env` da VPS e faça backup delas.
5. **Teste em aparelhos reais:** instalar e abrir pelo ícone, ativar as notificações, mandar o teste pelo painel, tocar na notificação e conferir a contagem.

## Testes que dependem de aparelho ou de HTTPS com VAPID
- Instalação real pelo prompt do Chrome no Android e pela Tela de Início no iPhone.
- Assinatura e chegada do push. Nos testes automáticos, o navegador sem interface não tem serviço de push; a fila foi testada com um envio simulado, incluindo aceito, falha temporária e assinatura vencida.
- Clique na notificação abrindo o app.
- Troca real de Wi-Fi para 4G/5G. Foi simulada uma conexão morta sem aviso, como depois do segundo plano.
- Localização pela Cloudflare. Foi testada com cabeçalhos simulados, incluindo a recusa quando a origem não é confiável.
