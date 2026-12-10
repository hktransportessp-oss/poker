# Segurança e jogo responsável

Este documento explica o que o servidor vigia sozinho, o que aparece para o dono da casa e o que o jogador controla.

## O que é vigiado

| Alerta | Quando dispara | Gravidade |
|---|---|---|
| Mesmo aparelho | Duas ou mais contas entram pelo mesmo aparelho (id guardado no navegador) | Atenção |
| Mesma origem na mesa | Alguém tenta sentar numa mesa paga onde já está outra conta do mesmo aparelho ou do mesmo IP. A entrada é recusada. | Atenção |
| Passagem de fichas | Um jogador perde para o mesmo adversário 70% ou mais do que perdeu, em pelo menos 20 mãos e 100 big blinds, quase sem volta | Crítico |
| Desistências suspeitas | Três ou mais desistências com metade da pilha já apostada em 24 horas | Atenção |
| Ritmo de robô | Depois de 200 jogadas: tempo de decisão quase sempre igual (variação abaixo de 15%) ou mais de 80% das decisões abaixo de 0,7 s | Atenção |
| Fechamento não bate | Fichas criadas diferentes das fichas existentes, ou compras creditadas diferentes das fichas criadas | Crítico |
| Conta da mesa | A conta das mesas pagas no livro-razão difere das fichas em jogo por três conferências seguidas | Crítico |
| Operações paradas | Alguma operação da carteira está pendente há mais de 10 minutos | Atenção |
| Operações recusadas | O livro-razão recusou saída, taxa ou prêmio | Crítico |
| Livro-razão fora do ar | O livro-razão não responde | Crítico |

A conferência do dinheiro roda a cada 15 minutos e também pelo botão **Conferir agora**. Um alerta igual não se repete enquanto o anterior estiver aberto.

Somente as mesas pagas entram na análise de passagem de fichas e desistências. As mesas de treino ficam de fora.

## Painel do dono: aba Segurança

- Resultado da última conferência do dinheiro.
- Alertas abertos, revistos e arquivados. Cada alerta mostra os jogadores envolvidos, com **Ver** (perfil) e **Bloquear** (pede confirmação e desconecta na hora).
- Perfil do jogador: mãos e resultado nas mesas pagas, para quem mais perdeu e de quem mais ganhou, tempo de decisão, contas que usam o mesmo aparelho, últimos acessos (IP e aparelho) e situação no jogo responsável.
- Lista de pausas e autoexclusões ativas.

Toda revisão de alerta fica registrada na auditoria.

## Jogo responsável (menu do salão)

O jogador pode:

- **Limitar compras** por dia, semana e mês (em reais).
- **Limitar a perda do dia** nas mesas pagas (em fichas). Fichas que ainda estão na mesa contam como perdidas até ele sair.
- **Limitar o tempo de sessão** (em minutos).
- **Escolher o lembrete de tempo de jogo**: 15, 30, 60 (padrão), 90 ou 120 minutos. O lembrete mostra há quanto tempo ele joga e o resultado do dia. O jogador pode continuar ou encerrar e voltar ao salão.
- **Fazer uma pausa** de 24 horas, 7 dias ou 30 dias.
- **Se autoexcluir** por 6 meses, 1 ano ou para sempre.

Regras que protegem o jogador:

- Diminuir um limite vale na hora. Aumentar ou retirar um limite só vale 24 horas depois.
- Pausa e autoexclusão pedem que o jogador digite CONFIRMAR. Depois disso não podem ser encurtadas, nem pelo jogador nem pelo painel. Só podem ser estendidas.
- Em pausa ou autoexclusão o jogador ainda vê a carteira e o extrato, mas não senta em mesas, não entra em torneios e não compra fichas.

## Variáveis de ambiente

| Variável | Para que serve | Padrão |
|---|---|---|
| `ALERT_WEBHOOK_URL` | Endereço que recebe alertas críticos (formato aceito por Slack e Discord: `{text, content}`) | desligado |
| `SECURITY_SAME_IP` | `allow` deixa duas contas do mesmo IP na mesma mesa paga (útil em testes locais, onde todos têm o mesmo IP). O bloqueio por aparelho continua. | bloqueia |
| `MONITOR_INTERVAL_MS` | Intervalo da conferência do dinheiro | 900000 (15 min) |
| `REALITY_TICK_MS` | Frequência com que o servidor verifica se é hora do lembrete | 60000 (1 min) |

O IP vem do último valor de `X-Forwarded-For` (quando há proxy) ou do endereço da conexão. Configure o proxy para sobrescrever esse cabeçalho.

## Limites desta versão

- Os alertas avisam. Eles não bloqueiam contas sozinhos, exceto a entrada de duas contas da mesma origem na mesma mesa paga.
- Contas no mesmo IP podem ser pessoas diferentes (mesma casa, mesmo Wi-Fi). Por isso o IP só impede a mesa, e a decisão de bloquear fica com o dono.
- O id do aparelho fica no navegador e some se o jogador limpar os dados do site.
- Antes de operar com dinheiro real, consulte um advogado sobre as regras de apostas aplicáveis, inclusive as exigências de jogo responsável.
