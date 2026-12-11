# Avisos de terceiros — Truco e Pife

## Truco Brasil (robertohbr1/Truco) — licença MIT

Partes de `backend/cardgames/truco/engine.js` (ordem de força das cartas, cálculo da manilha a partir da vira,
força dos naipes da manilha e montagem do baralho de 40 cartas) foram adaptadas de:

- Projeto: Truco Brasil — https://github.com/robertohbr1/Truco
- Commit usado: `5881722c6f4b7a24e5b01cc37013006df0401dfa`
- Autor: ROBERTO HAHN BRUM
- Licença declarada no README do projeto: MIT (o repositório não traz o arquivo LICENSE; o texto padrão da licença MIT segue abaixo).

Alterações feitas pelo Submundo: manilha do Mineiro corrigida (A♠ em vez de 7♠); valor de quem corre de um aumento
(quem corre do Seis dá 3 pontos a quem pediu o Seis); pedido de truco só na vez do jogador; carta coberta validada no
servidor e escondida dos outros; Mão de 11, Mão de Ferro e Mão de 10; motor reescrito para rodar no servidor.

```
MIT License

Copyright (c) 2026 ROBERTO HAHN BRUM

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

## Consultados, sem código copiado

- caarlosandree/truco-multiplayer (MIT, © 2026 Carlos André Sabino) — referência de fluxo de sala e respostas ao truco.
- jambolo/online-rummy (MIT) — referência de sala e reconexão.
- cgomesu/Pife (sem licença) — consultado apenas para a ordem do turno; nenhum trecho foi copiado.
