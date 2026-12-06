# Mesas permanentes, torneios agendados e histórico de mãos

Só fichas virtuais (sem dinheiro real).

## Mesas oficiais (painel admin → Mesas oficiais)
- Campos: nome, sala, lugares (2–10, padrão 6), blinds, entrada mínima/máxima (mesa livre) ou fichas iniciais (torneio), pública/privada (privada exige senha).
- Entrar → sentar: o servidor valida vaga, faixa de entrada, saldo da carteira e inscrição (torneios). Ao sair, as fichas voltam à carteira (uma única vez, idempotente).
- **Encerrar**: bloqueia novas mãos, deixa a mão atual terminar, devolve as fichas de cada jogador uma vez e fecha a mesa. **Reabrir/Reiniciar** usa as regras salvas.

## Torneios agendados (painel admin → Torneios; lobby → aba Torneios)
- Admin define nome, sala, horário, mín./máx. de inscritos, fichas iniciais, blind inicial e minutos por nível.
- A mesa abre `TOURNAMENT_OPEN_MIN` (padrão 15) minutos antes. No horário: se sentaram menos que o mínimo, o torneio é cancelado com motivo; senão começa e a classificação final é salva.
- Reinício do servidor: antes do início a mesa é recriada; durante a partida o torneio é cancelado (sem persistência de mão em andamento).
- Multi-mesa (balanceamento e mesa final), denúncia/silenciar no chat e ranking de temporada: **próximas entregas**.

## Histórico de mãos
Cada mão encerrada recebe um ID (`Mão #123` no histórico da mesa). Painel admin → Mãos: busca por ID ou por nome de jogador/mesa; mostra cartas reais (somente admin).

## Depende da configuração do Render
- Disco persistente em `DB_PATH` (senão carteira, mesas e torneios somem a cada deploy no plano gratuito).
- Regra de rewrite `/*` → `/index.html` no site estático para links diretos (`/convite/:id`, `/admin`).
- Plano gratuito dorme após inatividade: o primeiro acesso demora e reconecta ("Reconectando…").

## Testes
`cd backend && npm test` (38 testes) · `python3 e2e/qa_mesas.py` (lobby Mesas/Torneios, entrada com valor, admin).
