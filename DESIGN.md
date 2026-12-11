# DESIGN.md — Submundo Poker

Sistema visual do Submundo Poker (Texas Hold'em com fichas virtuais, sem dinheiro real). Segue a estrutura de nove seções do [Awesome DESIGN.md](https://github.com/VoltAgent/awesome-design-md) e usa o PokerTH Web Client como referência funcional (assentos que não pulam durante a mão e prévia de temas).

**Fonte da verdade no código:** as variáveis CSS de `frontend/src/styles/themes.css` (tema `submundo`, padrão) e os tokens `--ds-*` no topo do mesmo arquivo. Se este documento e o código divergirem, o código vale e este arquivo deve ser corrigido.
**Referência visual:** print "Mesa de poker Submundo em ação" (mesa oval vertical, 6 lugares, jogador local embaixo, ações em 2 colunas). Os nomes, cartas e valores do print são só exemplos.

---

## 1. Visual Theme & Atmosphere

- **Clima:** clube fechado, noturno, sóbrio. Preto grafite com prata; nada de dourado ou neon no tema padrão.
- **Densidade:** média-alta. A informação da mão (assentos, pote, cartas, ações) cabe numa tela de celular em retrato sem rolar.
- **Princípios:**
  1. A mesa é o protagonista; menus, chat e configurações ficam fora da área de jogada.
  2. Contraste forte onde se decide (cartas, valores, botões); matizes discretos no resto.
  3. Uma única cor de "estado": o verde discreto marca de quem é a vez. Vermelho só para risco (Desistir, tempo acabando); âmbar só para aviso.
  4. Os assentos não mudam de lugar durante a mão. O jogador local fica embaixo.
- **Temas:** `clube` (Clube Verde, **padrão** desde dez/2026), `submundo`, `midnight`, `emerald`, `crimson`, `frost`, `neon`, `aurora`. Todos preenchem as mesmas variáveis. O `clube` usa a interface do `submundo` (botões prata, placas grafite: as regras `.theme-submundo` valem para os dois) e muda só a mesa: feltro verde iluminado no centro com textura de tecido, aro de couro acolchoado mais grosso, cartas de índice grande (valor grande no canto, naipe grande no canto oposto), pote em dourado `#f0c86e` e saldos em azul `#8cc4ff`. Quem nunca escolheu tema vê o `clube`; escolhas feitas são respeitadas.
- **Menu da mesa:** dentro da partida só existem o **chat** e **Encerrar partida** (seta do cabeçalho no celular, botão no canto superior direito no desktop), que abre uma confirmação explicando o que acontece com as fichas. Dono da mesa e administrador veem ali também Pausar e Reiniciar. Mesa, verso, retrato, som, animações, visão da mesa e Modo Noob ficam na área do cliente (salão → ☰ → **Mesa, baralho e jogo**) e valem a partir da próxima mesa aberta. "Mãos anteriores" fica no chat; o convite por link, no cartão da mesa no salão.

## 2. Color Palette & Roles

Tema `submundo` (variáveis em `themes.css`). Razões de contraste calculadas pela fórmula WCAG 2.x, usando o trecho **mais claro** de cada degradê (pior caso). No tema Submundo os botões são prata (Pagar/Passar) e grafite com contorno prata; os demais temas mantêm botões coloridos com texto branco ≥ 4,5:1.

| Papel | Variável | Valor | Uso | Contraste |
|---|---|---|---|---|
| Fundo | `--bg-solid` / `--bg-gradient` | `#060708` → `#0d0f12` → `#1b1e23` | Tela inteira | — |
| Texto principal | `--text-primary` | `#f1f2f4` | Nomes, valores, títulos | 17,1:1 sobre `#0d0f12` |
| Texto apagado | `--text-muted` | `#8d949e` | Rótulos, blinds, dicas | 6,3:1 |
| Prata (acento) | `--accent` | `#c9ced6` | Ícones, links, foco | 12,1:1 |
| Prata suave | `--accent-soft` | `rgba(201,206,214,.14)` | Fundo de chips/abas ativas | — |
| Feltro | `--table-felt` | `#292c32 → #1d1f24 → #131417` | Superfície da mesa (grafite fosco, quase preto como no print aprovado) | texto principal ≥ 14:1 |
| Borda da mesa | `--table-rim` | gradiente prata escovado `#e9ecef … #7a808a … #b9bec6` | Aro da mesa | 8,8:1 (UI, mín. 3:1) |
| Placa do assento | `--seat-bg` sobre `--ds-plate` | `rgba(10,11,14,.88)` sobre `#0e0f12` | Nome + fichas | texto apagado 6,3:1 |
| Borda do assento | `--seat-border` | `rgba(201,206,214,.26)` | Contorno | — |
| Carta (face) | `--card-bg` | `#f6f6f4` | Cartas | — |
| Carta (tinta preta) | `--card-suit-black` / `--card-text` | `#15181d` | Naipes ♠ ♣ e valores | 16,4:1 |
| Carta (tinta vermelha) | `--card-suit-red` | `#b3261e` | Naipes ♥ ♦ | 6,0:1 (era 5,0:1) |
| **Vez do jogador** | `--ds-turn` | `#7ee2a8` | Contorno do assento, relógio, "Sua vez", anel do cronômetro | 12,2:1 sobre a placa |
| Texto sobre o verde | `--ds-turn-ink` | `#06311c` | "Sua vez" | 9,1:1 |
| Fichas (valor) | `--ds-chips-text` | `var(--text-primary)` | Saldo do assento (sem verde) | 17:1 |
| Botão primário (prata) | `--button-primary` | `#d5d9df` + texto `#10131c` | Confirmar, Entrar | 13,1:1 |
| Pagar / Passar | `.action-btn--call`, `--check` | prata escovado `#f4f6f8 → #aeb4bc` + texto `#10131c` (tema Submundo) | Ação principal | ≥ 8:1 |
| Desistir · Aumentar · All-in | `--fold`, `--raise`, `--allin` | grafite `#32353c → #181a1e` + contorno prata `--ds-silver-line` + texto `#f1f2f4` (tema Submundo) | Ações secundárias | ≥ 12:1 |
| Alerta de tempo | `TimerRing` | `#7ee2a8` (> 10 s) → `#f7b731` (5–10 s) → `#dc2626` (< 5 s) | Anel do cronômetro | — |

Fichas por valor (`ChipStack`): 1 azul · 5 vermelho · 25 verde · 100 preto · 500 magenta · 1K dourado · 5K roxo · 25K ciano · 100K platina. **Sempre** com o número impresso na ficha de cima (a cor nunca é a única pista).

**Regras de contraste:** texto ≥ 4,5:1; texto grande e componentes de interface (bordas, ícones) ≥ 3:1; o estado "vez" nunca depende só da cor (há contorno, relógio numérico e o texto "Sua vez").

## 3. Typography Rules

| Papel | Família | Tamanho/peso | Uso |
|---|---|---|---|
| Marca/títulos | `--font-display` (Cinzel, Georgia, serif) | 17–20 px · 700 · caixa alta · espaçamento 0,08em | "SUBMUNDO POKER", modais |
| Interface | `--font-body` (Outfit, Segoe UI, system-ui) | 11–16 px | Todo o resto |

Só duas famílias: Cinzel apenas na marca ("SUBMUNDO POKER", caixa alta, espaçamento 0,08em) e Outfit em todo o resto, inclusive títulos do salão e da página inicial. A Source Serif 4 saiu do projeto.
| Nome no assento | body | 11 px (celular) / 12,8 px (desktop) · 700 | Truncar com reticências |
| Fichas no assento | monoespaçada | 10 px (celular) / 12,5 px · 600 | Alinha dígitos |
| Pote | body | 15 px · "Pote" 400 + valor 800 | Centro da mesa |
| Botões de ação | body | 14,4 px (celular) · 800 · caixa alta | Alvos de 48 px |
| Campos numéricos | body | **16 px mínimo** | Evita o zoom automático do iPhone |
| Cartas | body | índice 9–18 px conforme `--card-w` | Cartas pequenas ainda legíveis |

Valores grandes são abreviados (1,2K · 3M) nos assentos e escritos por extenso no pote.

## 4. Component Stylings

**Assento** (`.seat2`, `PlayerSeat.jsx`): cadeira escura (`--ds-chair-*`) → cartas em leque levemente giradas (±4°) saindo por trás → placa (`.seat2-plate`) com nome e fichas. Marcadores no canto superior direito da placa: **D** (prata), **SB** (azul), **BB** (vermelho).
- *Repouso:* borda `--seat-border`.
- *Vez:* borda e anel `--ds-turn` + brilho `--ds-turn-glow`, relógio numérico `Ns` à direita e anel de tempo. No jogador local, selo **Sua vez** abaixo da placa.
- *Desistiu:* opacidade 55 % e escala de cinza, etiqueta DESISTIU.
- *All-in:* etiqueta ALL-IN pulsante, anel vermelho.
- *Vencedor:* anel dourado e faixa com nome, combinação e "+N fichas".
- *Jogador local:* cartas 30 % maiores, face visível; adversários mostram o verso do baralho escolhido.

**Cartas comunitárias:** sempre cinco lugares reservados; vazios têm contorno tracejado (`.comm-slot`). Cartas viradas com `--card-bg`, tinta de alto contraste.

**Pote** (`.pot-pill`): pílula com ficha + "Pote N". **Apostas** (`.bet-marker`): pílula pequena com ficha prata + valor, entre o assento e o centro, sempre dentro do feltro (no máximo 72% do raio da elipse). O dealer encolhe para não ficar na frente de uma aposta.

**Botões de ação** (`.action-btn`): altura `--ds-touch` (48 px), raio `--ds-radius-md`, texto 800 em caixa alta. Estados: repouso · `:hover` (brilho prata) · `:active`/toque (afunda 1 px, encolhe 2 %, fundo mais claro e anel prata) · `:focus-visible` (contorno 3 px `--ds-focus`, afastado 2 px) · `:disabled` (opacidade 45 %). O valor aparece dentro do botão (Pagar 20, All-in 1000).

**Painel Aumentar** (`.raise-panel`): campo numérico (16 px), controle deslizante, atalhos Mín · 25 % · 50 % · Pote · Máx e botão Confirmar. Mantém-se inteiro dentro da área visível mesmo com o teclado aberto (`--vvh`).

**Aviso do dealer/sistema** (`.table-notice`): uma linha pequena, fundo escuro e contorno discreto; no celular fica numa linha reservada logo abaixo do cabeçalho (nunca sobre cartas, pote ou assentos); no desktop, no canto inferior esquerdo. Substitui a faixa laranja.

**Verso da carta:** padrão `submundo` (preto, trama prateada discreta, medalhão com o símbolo Submundo e borda prata). Os outros versos continuam disponíveis em Aparência. Preferências antigas (`midnight` / `classic` sem marca de escolha) migram para o padrão Submundo; escolhas feitas depois são respeitadas (`pokerThemeChosen`, `pokerCardBackChosen`).

**Verde:** só no destaque do turno (contorno, relógio, "Sua vez", anel do cronômetro). Saldos, pote, apostas e CALL usam prata/branco.

**Barra de espera** (`.wait-bar`): quando não é a vez, ocupa o lugar dos botões com "Vez de <nome>" para a mesa não pular.

**Cabeçalho da partida (celular):** marca (46 px) + linha com seta (Encerrar partida) · nome da mesa · blinds · chat (todos ≥ 44 px). Sem engrenagem.

**Prévia de temas** (`AppearanceModal` + `MiniTable`): miniatura de mesa com 6 lugares, cinco cartas e pote, renderizada com as variáveis do próprio tema (classe `theme-<id>`); uma miniatura por tema e uma grande para o tema ativo, mais o verso da carta e as preferências do jogo. Aberta só no salão (☰ → Mesa, baralho e jogo, ou tocando no retrato). A escolha é salva no navegador.

## 5. Layout Principles

- **Escala de espaçamento:** `--ds-space-1…6` = 4 · 8 · 12 · 16 · 24 · 32 px.
- **Raios:** `--ds-radius-sm` 8 · `md` 12 · `lg` 18 · `pill` 999.
- **Retrato (celular):** `computeStageLayout` em `hooks/useViewport.js` divide a tela em: cabeçalho (100 px + área segura superior) · mesa · controles (142 px + área segura inferior). Mesa oval vertical; assentos numa elipse com o jogador local embaixo; o tamanho do assento diminui até nenhum par se sobrepor.
- **Composição principal:** 6 lugares (topo, dois à esquerda, dois à direita, local embaixo). De 2 a 10 lugares usa a mesma elipse; se algum assento fica na altura das cartas, as cinco comunitárias usam só o vão entre eles.
- **Desktop:** mesa horizontal larga, assentos fora do aro, barra de ações compacta no canto inferior direito (nunca sobre o assento local), classificação à esquerda.
- **Fora da área de jogada:** chat e configurações no cabeçalho (celular) ou nos cantos (desktop); a classificação vira só ícone em telas ≤ 480 px.
- **Ordem de empilhamento:** felt < apostas < assentos < mensagens do dealer (z 35) < ações e painel Aumentar (z 50) < modais.

## 6. Depth & Elevation

| Nível | Uso | Sombra |
|---|---|---|
| 0 | Fundo | — |
| 1 | Placa do assento | `--ds-elev-seat` |
| 2 | Cadeira | `--ds-elev-chair` |
| 3 | Mesa | `0 20px 60px rgba(0,0,0,.6)` + brilho do tema |
| 4 | Barra de ações, painéis | `--ds-elev-panel` + desfoque 14 px |
| 5 | Modais | fundo `rgba(0,0,0,.7)` |

Desfoque (`backdrop-filter`) só em painéis; o modo desempenho remove efeitos pesados.

## 7. Do's and Don'ts

**Fazer**
- Usar variáveis (`--ds-*`, `--seat-*`, `--card-*`) em vez de cores soltas.
- Mostrar o valor a pagar dentro do botão Pagar.
- Reservar sempre os cinco lugares de cartas comunitárias.
- Manter alvos de toque ≥ 44 px (botões de ação 48 px).
- Respeitar `env(safe-area-inset-*)` e a altura visível (`--vvh`).

**Evitar**
- Verde fora do estado "vez" e do saldo; vermelho fora de risco.
- Informação só por cor (sempre cor + texto/forma/número).
- Campos com fonte < 16 px no celular.
- Mensagens fixas cobrindo pote ou cartas; mensagens do dealer são temporárias e ficam abaixo dos controles.
- Mostrar cartas privadas de outros jogadores, em tela, DOM ou logs.

## 8. Responsive Behavior

| Largura | Comportamento |
|---|---|
| 320 px | Assento mínimo ~64–80 px; nomes truncados; classificação só ícone; 10 jogadores ficam densos mas sem sobreposição |
| 375 / 390 px | Composição principal; cabeçalho completo |
| 430 px | Assentos e cartas maiores |
| ≥ 768 px (e ≥ 520 px de altura) | Layout de desktop |
| Paisagem em celular | Cabeçalho de uma linha, ações em linha, reserva menor |

- Ações em **duas colunas** no celular (grade 2×2); em desktop, uma linha compacta.
- Teclado aberto: a mesa não se reorganiza (usa a altura estável); o painel Aumentar rola dentro de `--vvh` e mantém campo e Confirmar visíveis.
- Alvos de toque: 44 px mínimo, 48 px nas ações.

## 9. Agent Prompt Guide

**Cores rápidas (tema padrão):** fundo `#0d0f12` · feltro `#2b2e34` · prata `#c9ced6` · texto `#f1f2f4` · apagado `#8d949e` · carta `#f6f6f4` / tinta `#15181d` / vermelho `#b3261e` · vez `#7ee2a8` · saldo `#5fd08a`.

**Prompts prontos**
- "Crie um componente de assento do Submundo Poker: cadeira escura, duas cartas em leque atrás de uma placa com nome (11 px, 700) e fichas em verde `--ds-chips-text`; no estado de vez, contorno `--ds-turn` e relógio numérico."
- "Adicione um botão de ação de 48 px com rótulo em caixa alta 800 e o valor dentro do botão; use `--ds-radius-md`, estados hover/active/disabled/foco."
- "Ajuste o layout para 320 px sem sobreposição entre assentos e sem rolagem horizontal; mantenha as cinco cartas comunitárias visíveis."
- "Antes de entregar, rode `python3 e2e/qa_mobile.py 2,6,10 320x640,375x667,390x844,430x932` e confira cortes, 5 comunitárias e barra × jogador local."

**Checklist de revisão:** contraste ≥ 4,5:1 · alvos ≥ 44 px · sem rolagem horizontal · sem cartas alheias no DOM · cor nunca é a única pista · variáveis em vez de valores soltos.

## Página inicial (visitante)

- **Mesma identidade do jogo:** fundo grafite, Outfit, e a mesa no estilo Clube Verde (feltro verde, aro de couro, pote dourado, saldos azuis); nada de azul royal ou madeira. Os valores ficam em `styles/arena.css` (fixos: a vitrine usa sempre o tema padrão, seja qual for o tema salvo no navegador).
- **Primeira dobra:** título "Poker, truco e pife entre amigos", uma frase do que é o Submundo, a mesa e os botões **Ver as regras** (grafite) e **Criar conta** (prata). Cabem antes do menu inferior de 320 × 640 para cima.
- **Mesa da home** (`components/HomeTable.jsx`): mão fictícia vista do seu lugar, no desenho da mesa real (feltro grafite, aro prata, retratos do jogo, cinco lugares de cartas comunitárias, selo "Sua vez"). O único movimento automático é o flop sendo distribuído e a vez acendendo; com movimento reduzido fica tudo parado.
- **Como funciona:** três fatos reais com naipes desenhados (fichas de treino, mesas e torneios, salas do grupo). Se a vitrine pública (`/api/arena`) tiver mesas abertas ou torneio marcado, aparece uma linha com as contagens, sem nomes.
- **Textos:** frase normal, sem caixa alta e sem prometer o que o jogo não faz. Os valores (10.000 fichas iniciais, bônus diário de 2.000) vêm de `backend/auth.js` e `backend/wallet.js`: se mudarem lá, mude aqui.

## Retratos e dealer (Submundo)

- **Retratos**: seis personagens originais em grafite e prata (`frontend/src/components/Avatar.jsx`): Estrategista, Dama de Espadas, Veterano, Sombra, Blefadora e Cartola. Cada um tem silhueta própria (topete, cabelo curto com franja, careca com barba, capuz, coque, cartola) e expressões para vez, vitória, desistência e all-in. A escolha é feita em Aparência (e no cadastro), fica salva na conta (`users.avatar`) e viaja no estado da mesa, então todos veem o mesmo retrato. O retrato fica atrás das cartas, acima do assento: nome, saldo e cronômetro continuam na placa. Ferramenta de conferência: `frontend/retratos.html` (dev).
- **Dealer**: colete grafite com ♠ prata, viseira de crupiê. Sprite de 6 quadros gerado por `tools/sprites/build_dealer.py` (fluxo da skill sprite-pipeline: quadro-semente, tira inteira, escala e âncora únicas, prévia). A animação dispara no início da mão e a cada nova carta comunitária; sem movimento reduzido e com a tira carregada. Caso contrário, só a pose estática. O tamanho se ajusta à faixa livre entre os assentos de cima e as cartas comunitárias.
