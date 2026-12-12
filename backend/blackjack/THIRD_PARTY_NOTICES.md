# Avisos de terceiros — Blackjack 21

## Afterhand (sheehanlloyd/Afterhand) — licença MIT

Partes de `backend/blackjack/hand.js` e `backend/blackjack/engine.js` (valor da mão e ás suave, blackjack natural,
par para dividir, ações válidas, dobrar, dividir com limite de mãos e ases divididos, seguro, rendição, compra do
dealer no 17 suave, liquidação de cada mão e saneamento das regras) foram adaptadas de:

- Projeto: Afterhand — https://github.com/sheehanlloyd/Afterhand
- Commit usado: `3e216eb`
- Arquivos de origem: `lib/games/blackjack/engine.ts`, `lib/games/blackjack/hand.ts`, `lib/games/blackjack/types.ts`,
  `lib/games/deck.ts`; casos de teste de `tests/blackjack-engine.test.ts` adaptados em
  `backend/tests/blackjack_engine.test.mjs`.

Alterações feitas pelo Submundo: motor convertido de TypeScript para JavaScript do Node e para uma rodada com vários
lugares contra o mesmo dealer (cada mão liquidada individualmente); o saldo saiu do motor (o servidor cobra cada aposta
extra na carteira de treino antes de aplicar a ação); embaralhamento com `crypto.randomInt` no servidor; pagamentos em
fichas inteiras (3:2 arredonda para baixo, apostas em múltiplos de 10); o treinador de estratégia, o histórico de
decisões e o estado do navegador não foram usados; seguro e rendição continuam no motor, desligados na regra da casa.

```
MIT License

Copyright (c) 2026 Afterhand

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Referências consultadas sem cópia de código

- BlackJack (AdityaRajSingh/BlackJack, commit `b348cdf`, licença MIT): referência visual para a mesa, a disposição das
  cartas e a posição do dealer. A interface foi escrita do zero em React com a identidade do Submundo; nenhum arquivo,
  imagem ou trecho de código desse projeto foi copiado.
- Card Room (hrashid13/card-room): consultado apenas como exemplo de navegação com vários jogos no mesmo salão. O
  repositório não declara licença, por isso nada dele foi copiado.
