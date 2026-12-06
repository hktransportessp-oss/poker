# Artes dos personagens (avatares e dealer)

## O que está integrado
- **12 retratos adultos** em vetor semirrealista, um arquivo por retrato em `frontend/public/avatars/` (cerca de 5 KB cada). O navegador só baixa os que aparecem na tela (`loading="lazy"`). Gerados por `python3 tools/avatars/build_portraits.py`.
- Os 6 ids originais (estrategista, dama, veterano, sombra, blefadora, cartola) continuam valendo: quem já escolheu um deles mantém a escolha. Novos: banqueiro, diplomata, apostador, ruiva, capitao, madame.
- Se um arquivo não carregar, o componente usa o desenho vetorial embutido (os 6 originais) ou o retrato padrão `sombra`.
- **Dealer** com colete azul-marinho, camisa e detalhes creme, em 6 quadros (`frontend/public/dealer/dealer-strip.png`, pose parada em `dealer-idle.png`). Gerado por `python3 tools/sprites/build_dealer.py`. A animação segue o evento de distribuição e não bloqueia as ações.

## Ainda falta
- Arte pintada/fotorrealista: as artes são vetores estilizados. Para trocar por ilustrações pintadas, gere as imagens com os prompts abaixo e salve como `frontend/public/avatars/<id>.webp` (512x512) mantendo o enquadramento; depois ajuste `src` em `components/Avatar.jsx`.
- Dealer pintado com quadros extras (hoje 6 quadros).

## Prompts sugeridos (retrato, busto, fundo escuro, luz suave, sem texto)
Base: "retrato semirrealista de busto de [descrição], adulto, expressão de jogador de pôquer, iluminação de estúdio suave, fundo grafite escuro, sem texto nem marcas".
- estrategista: homem de 40 anos, cabelo castanho repartido, óculos retangulares, terno grafite e gravata prata.
- dama: mulher de 45 anos, coque escuro, batom vinho, vestido preto e broche de espadas prateado.
- veterano: homem de 63 anos, pele morena, cabelo e barba grisalhos, cardigã azul-marinho.
- sombra: pessoa adulta de capuz escuro, metade do rosto na sombra.
- blefadora: mulher de 35 anos, cabelo longo ondulado castanho, argolas douradas, jaqueta bordô.
- cartola: homem de 50 anos, cartola preta, bigode, olhos azuis, fraque e camisa creme.
- banqueiro: homem negro de 38 anos, barba curta aparada, terno azul-marinho e lenço creme.
- diplomata: mulher negra de 56 anos, cachos curtos com fios grisalhos, óculos redondos dourados, blazer esmeralda.
- apostador: homem asiático de 28 anos, cabelo preto penteado para trás, barba rala, jaqueta de couro.
- ruiva: mulher de 30 anos, sardas, cabelo ruivo ondulado, olhos verdes, casaco azul-marinho.
- capitao: homem de 48 anos, careca, bigode, pele oliva, gola alta azul-marinho.
- madame: mulher de 66 anos, cabelo prateado em corte chanel, colar de pérolas, blusa creme.
- dealer: "crupiê de clube, colete azul-marinho, camisa creme, viseira azul com faixa creme, pose de distribuir cartas; sequência de 6 quadros com o mesmo personagem e fundo transparente".
