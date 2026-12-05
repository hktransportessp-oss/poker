// Falas do dealer (pt-BR). Mesma estrutura de eventos de sempre.
const n = (x) => Number(x || 0).toLocaleString('pt-BR');

const messages = {
  playerJoined: [
    (p) => `${p.name} nos honra com sua presença.`,
    (p) => `${p.name} chega como se fosse o dono do lugar.`,
    (p) => `Olha só quem resolveu aparecer: ${p.name}.`,
    (p) => `Um novo desafiante surge: ${p.name}.`,
    (p) => `${p.name} puxa uma cadeira. Vamos ver essas cartas.`,
    (p) => `${p.name} entrou na arena.`,
    (p) => `Que ótimo, mais uma vítima. Bem-vindo(a), ${p.name}.`,
    (p) => `${p.name} entrou. Tem uma pilha de fichas prestes a encolher.`,
  ],
  playerLeft: [
    (p) => `${p.name} abandona a mesa de raiva. Brincadeira... talvez.`,
    (p) => `${p.name} junta as fichas e some. Não esqueça nada!`,
    (p) => `E... ${p.name} caiu fora. Sem reembolso.`,
    (p) => `${p.name} cansou. Esperto(a) ou com medo?`,
    (p) => `${p.name} sai. O jogo continua sem piedade.`,
    (p) => `${p.name} foi embora. Sobra mais para nós.`,
    (p) => `Já vai tarde, ${p.name}. A mesa ficou mais leve.`,
    (p) => `${p.name} se foi. Escapou de mais vexame.`,
  ],
  playerKicked: [
    (p) => `${p.name} foi gentilmente escoltado(a) para fora pelo admin.`,
    (p) => `O admin mostrou a porta para ${p.name}.`,
    (p) => `${p.name} foi chutado(a) da mesa. Justiça de mesa.`,
    (p) => `E as cortinas se fecham para ${p.name}.`,
  ],
  lobbyCreated: [
    (p) => `${p.name} abre uma nova mesa. Carne fresca!`,
    (p) => `Nasce uma nova arena. ${p.name} é o anfitrião.`,
    (p) => `Bem-vindos à mesa de ${p.name}. Boa sorte!`,
    (p) => `Uma nova mesa para os esperançosos. Que comece o sofrimento.`,
    (p) => `${p.name} criou uma mesa. Vamos ver quem reclama primeiro.`,
  ],
  gameStarted: [
    () => `Embaralha e distribui! Vamos tomar umas decisões ruins.`,
    () => `As cartas estão no ar. Que a sorte esteja a seu favor... ou não.`,
    () => `A primeira mão começa. Nervos de aço são obrigatórios.`,
    () => `O dealer distribui as cartas. Hora de apostar.`,
    () => `Hora de separar os peixes da isca.`,
    () => `Que comece a comédia de erros.`,
  ],
  handComplete: [
    (p) => `${p.names} embolsa ${n(p.winnings)} fichas com ${p.hand}. Sorte de principiante?`,
    (p) => `${p.hand}! ${p.names} leva ${n(p.winnings)}. Conta pra gente como fez.`,
    (p) => `Com ${p.hand}, ${p.names} prova que a sorte favorece os audazes.`,
    (p) => `${p.names} arrasta o pote — ${n(p.winnings)}. Os ricos ficam mais ricos.`,
    (p) => `${p.hand} resolve. ${p.names} recolhe ${n(p.winnings)}.`,
    (p) => `${p.names} ganha ${n(p.winnings)} com ${p.hand}. É assim que se faz.`,
    (p) => `Boom! ${p.names} leva tudo — ${p.hand} por ${n(p.winnings)}.`,
    (p) => `Até cego em tiroteio acerta de vez em quando. ${p.names} ganha.`,
    (p) => `${p.names} ganhou de verdade. Alguém previu isso?`,
  ],
  fold: [
    (p) => `${p.name} descarta como um profissional.`,
    (p) => `${p.name} desiste mais rápido que promessa de dieta na segunda-feira.`,
    (p) => `${p.name} decide que não vale a dor.`,
    (p) => `${p.name} pula fora. Vive para lutar na próxima mão.`,
    (p) => `${p.name} joga as cartas fora. Prudência é a mãe da sobrevivência.`,
    (p) => `Fold! ${p.name} não quer nem saber dessa briga.`,
    (p) => `${p.name} recua. Até coelho assustado aguenta mais.`,
    (p) => `${p.name} desiste. Dava pra ganhar com essa mão, brincadeira.`,
  ],
  check: [
    (p) => `${p.name} bate na mesa. Vivendo perigosamente com um check.`,
    (p) => `${p.name} passa. Sem coragem, sem glória.`,
    (p) => `Check de ${p.name}. Jogando na calma.`,
    (p) => `${p.name} passa. Vamos ver mais uma carta.`,
    (p) => `Fraqueza detectada — ${p.name} dá check.`,
    (p) => `${p.name} passa. Rezando por uma carta de graça?`,
  ],
  call: [
    (p) => `${p.name} paga ${n(p.amount)}. É esse o espírito!`,
    (p) => `${p.name} cobre a aposta. Boa sorte, você vai precisar.`,
    (p) => `${p.name} coloca ${n(p.amount)}. A trama se complica.`,
    (p) => `${p.name} paga. Espero que essas cartas valham a pena.`,
    (p) => `${p.name} joga fora ${n(p.amount)} nessa mão. Coragem, hein.`,
    (p) => `${p.name} paga. Já podia dar gorjeta pro dealer.`,
  ],
  raise: [
    (p) => `${p.name} aumenta para ${n(p.amount)}. Jogada grande, vamos ver se compensa.`,
    (p) => `${p.name} coloca mais ${n(p.amount)} na mesa. Confiança ou blefe?`,
    (p) => `Raise! ${p.name} faz ${n(p.amount)}. Alguém está se sentindo corajoso.`,
    (p) => `${p.name} sobe para ${n(p.amount)}. A pressão aumenta.`,
    (p) => `${p.name} eleva as apostas — ${n(p.amount)} para pagar.`,
    (p) => `Aumentando com lixo? ${p.name} acabou de fazer ${n(p.amount)}.`,
    (p) => `${p.name} aumenta. Tentando comprar respeito?`,
  ],
  allin: [
    (p) => `${p.name} vai all-in com ${n(p.amount)}! Tudo ou nada!`,
    (p) => `ALL IN! ${p.name} arrisca tudo: ${n(p.amount)}. Coração disparando.`,
    (p) => `${p.name} empurra a pilha — ${n(p.amount)} fichas. É agora!`,
    (p) => `${p.name} vai all-in. Hora do suor frio!`,
    (p) => `${p.name} esvazia o pente — ${n(p.amount)} no meio da mesa.`,
    (p) => `All-in do desespero! ${p.name} aposta tudo.`,
    (p) => `${p.name} se despede de ${n(p.amount)} fichas. All in!`,
  ],
  sideBetPlaced: [
    (p) => `${p.bettor} aposta ${n(p.amount)} em ${p.target}. Aposta paralela, o verdadeiro jogo.`,
    (p) => `Aposta paralela: ${p.bettor} acha que ${p.target} vai ganhar. Vamos ver.`,
    (p) => `${p.bettor} apoia ${p.target} com ${n(p.amount)}. Lealdade ou burrice?`,
    (p) => `Mais uma aposta paralela de ${p.bettor}. Doando fichas para a causa.`,
    (p) => `${p.bettor} joga ${n(p.amount)} em ${p.target}. Vamos torcer para a sorte existir.`,
  ],
  sideBetWin: [
    (p) => `Aposta paralela paga! ${p.bettor} embolsa ${n(p.amount + p.profit)} em ${p.target}. Será que é vidente?`,
    (p) => `${p.bettor} ganha ${n(p.amount + p.profit)} na aposta paralela. Ganhou, ganhou!`,
    (p) => `A aposta paralela compensa para ${p.bettor}. Até relógio parado acerta a hora duas vezes por dia.`,
  ],
  sideBetRefund: [
    (p) => `A aposta paralela de ${p.bettor}, de ${n(p.amount)}, é devolvida — o oponente amarelou.`,
    (p) => `O fold salva a aposta paralela de ${p.bettor}. ${n(p.amount)} devolvidos.`,
    (p) => `${p.bettor} recebe o dinheiro de volta. Escapou por pouco.`,
  ],
  achievementEarned: [
    (p) => `🏆 ${p.player} conquistou "${p.name}" — ${p.desc} Direito de se gabar ativado.`,
    (p) => `Conquista desbloqueada: ${p.name}. ${p.player} está um pouco menos péssimo(a).`,
  ],
  pause: [
    (p) => `${p.name} pausou o jogo. Hora do lanchinho.`,
    (p) => `Hora do intervalo! ${p.name} apertou o pause.`,
    (p) => `⏸️ ${p.name} para o relógio. Vai um cafezinho?`,
    (p) => `${p.name} pausou. Provavelmente conferindo o saldo.`,
  ],
  resume: [
    (p) => `${p.name} retoma a ação. Bora, bora!`,
    (p) => `E voltamos! ${p.name} reinicia o relógio.`,
    (p) => `▶️ ${p.name} manda o jogo rolar.`,
    (p) => `${p.name} retoma. Mais decisões ruins a caminho.`,
  ],
  reset: [
    (p) => `Mesa reiniciada por ${p.name}. Todo mundo começa igual... de novo.`,
    (p) => `${p.name} limpou o quadro. Fichas novas para todos.`,
    (p) => `${p.name} apertou reset. Alguém devia estar perdendo.`,
  ],
  sitIn: [
    (p) => `${p.name} entra no jogo. Vamos ver se a carteira acompanha a boca.`,
    (p) => `${p.name} entra na partida. Fichas carregadas.`,
    (p) => `${p.name} senta. O jogo cresce.`,
    (p) => `Sangue novo! ${p.name} se senta.`,
    (p) => `${p.name} senta. Preparem as fichas para doação.`,
  ],
  communityFlop: [
    () => `O dealer abre o flop. Três cartas, infinitas possibilidades.`,
    () => `Flop! A mesa começa a contar uma história.`,
    () => `O flop revela quem são os verdadeiros burros.`,
  ],
  communityTurn: [
    () => `O turn queima e vira. As coisas estão esquentando.`,
    () => `Carta do turn. Agora sim estamos chegando em algum lugar.`,
    () => `A vez da dor.`,
  ],
  communityRiver: [
    () => `River! Última chance de chorar.`,
    () => `O river completa a mesa. Acabou.`,
    () => `O rio de lágrimas.`,
  ],
};

export function getDealerMessage(event, params = {}) {
  const pool = messages[event];
  if (!pool || pool.length === 0) return null;
  const fn = pool[Math.floor(Math.random() * pool.length)];
  if (typeof fn !== 'function') return null;
  try {
    return fn(params);
  } catch (e) {
    return null;
  }
}
