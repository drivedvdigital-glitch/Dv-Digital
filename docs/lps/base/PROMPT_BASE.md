# Prompt para criar LP a partir da base

Cole o texto abaixo no seu gerador de LP (Claude, ChatGPT etc.), **junto com o arquivo
`lp-base.html`** desta pasta e os dados do produto. Troque o que está entre [colchetes].

---

Vou te mandar um HTML chamado **LP BASE**. Ele **não é uma LP para copiar o texto**: é a
**base de tamanhos, estrutura e regras técnicas** das minhas landing pages. Todos os tamanhos
dele (fontes, fotos, botões, espaços) já foram testados no celular e aprovados. Crie a LP do
produto abaixo **usando essa base**: mantenha os tamanhos e a estrutura, troque só o que eu
listar como "pode trocar".

**Produto:** [nome, o que é, como se usa, o que vem na caixa, cores/variações]
**Preço:** [$ agora] · antes [$ antigo] · [X% OFF] · economia [$]
**País / idioma da página:** [Colômbia / espanhol]
**Entrega e pagamento:** [envio grátis · pagamento na entrega · prazo]
**Nota e quantidade de avaliações:** [ex.: 4.9 · +1.000 clientes — ou deixe vazio]
**Depoimentos:** [nome, cidade, texto, foto de cada um — ou "sem depoimentos"]
**Fotos:** [links da Shopify de cada foto — ou "faça os prompts das fotos"]
**Cor da marca e fundo:** [ex.: azul #2F86F5, página escura]

## NÃO MUDE (tamanhos da base)

| Parte | Tamanho na base |
|---|---|
| Largura da página | até 1040px, margem lateral 20px |
| Ordem da primeira dobra | nota → título → subtítulo → foto → preço → economia → botão → selos |
| Nota (estrelas / número / contagem) | 14px / 15px / 12px |
| Título principal (h1) | **exatamente 2 linhas** com `<br>`; entre 24px e 50px pela fórmula abaixo |
| Subtítulo | 14–17px, até 40 caracteres por linha |
| Foto da primeira dobra | **quadrada**, largura toda até 480px (no computador, até 38% da altura da tela) |
| Preço / riscado / selo de desconto / economia | 38–54px / 15px / 13px / 13px |
| Botão da primeira dobra | 52px de altura, texto 19px |
| Selos da primeira dobra | 12px |
| Demais botões | mínimo 56px de altura, texto 21px |
| Faixa rolando | texto 17px |
| Espaço entre seções | 44–80px |
| Título de seção / texto de apoio | 30–46px / 16px |
| Cartões (título / texto) | 23–24px / 15px |
| Perguntas do FAQ / respostas | 20px / 15px |
| Barra fixa (preço / botão) | 26px / 48px de altura |
| Aviso legal | 12px |

**Tamanho do título:** na linha `calc((100vw - 40px) / 10)` do `.hero h1`, troque o **10**
pelo divisor do seu título: **divisor = 0,43 × letras da linha mais longa** (contando espaços).
Ex.: "PEINE APLICADOR FÁCIL DE USAR" = 29 letras → 0,43 × 29 = 12,5. A linha mais longa tem no
máximo 30 letras. Nunca tire as `@font-face` "lp-x-t1/t2/t3": são elas que mantêm o título em 2
linhas antes da fonte carregar.

## Tamanho de cada foto

| Foto | Tamanho | Mostra |
|---|---|---|
| 01 · primeira dobra | 1080 × 1080 (1:1) | o produto, bonito, o que a pessoa recebe |
| 02 · dor | 1200 × 900 (4:3) | a pessoa vivendo o problema |
| 03–05 · passos | 800 × 800 (1:1) | mãos fazendo cada passo |
| 06–08 · dia a dia | 1200 × 900 (4:3) | o produto em uso, cada foto quebra uma objeção |
| 09 · oferta | 1600 × 1000 (16:10) | o que chega na caixa |
| avatares | 400 × 400 (1:1) | rosto da pessoa do depoimento |

Toda `<img>` leva `width` e `height` com os pixels reais da foto. Só a foto 01 fica sem
`loading="lazy"`.

## PODE TROCAR

1. **O id:** troque `lp-x` por um id do produto (ex.: `lp-guirnalda`) **em todo o arquivo**:
   no `<div id>`, nos seletores do CSS, nas `@font-face`, no `@keyframes` e nos ids
   `lp-x-hero`, `lp-x-dolor`, `lp-x-oferta` e `lp-x-sticky`.
2. **As cores:** só no bloco `CORES` do CSS e em `--cor-principal-lp` (a cor do botão do
   formulário).
3. **Os textos:** todos, no idioma da página.
4. **As fotos:** troque cada quadro "FOTO 0X" pelo link da foto real, no tamanho da tabela.
5. **Preços e nota:** no `LP_CONFIG` (no fim do código) **e** no HTML, os dois iguais.
6. **Seções:** dá para tirar uma seção inteira (ex.: Opiniões, se não houver depoimentos)
   ou repetir cartões. Não mude a ordem da primeira dobra.

## REGRAS TÉCNICAS (manter como na base)

- Todo botão de compra: `href="javascript:void(0)"` e a classe `es-popup-button-overwrite`
  (abre o EasySell). Mantenha o script do fim **inteiro**: ele abre o formulário mesmo se o
  EasySell não reconhecer o botão, mostra a barra fixa e pinta os botões do formulário.
- Um único `<style>` no começo, um único `<script>` no fim e exatamente um `<h1>`.
- Tudo dentro do `<div id="lp-…">`; nada de `<html>`, `<head>` ou `<body>`.
- Nada de Liquid (`{{ }}`, `{% %}`), biblioteca externa, emoji como ícone ou vídeo
  automático. Ícones são SVG pequenos, como na base.
- Sem rolagem para o lado em 320px.

## ENTREGA

Devolva o HTML completo num único bloco de código. Depois, em poucas linhas:
- quais fotos ainda são quadro provisório, com um prompt de imagem para cada uma;
- a linha mais longa do título e o divisor que você usou;
- qualquer dado que ficou em branco por eu não ter mandado.

---

Módulos que não estão na base, com exemplos prontos nesta pasta:
- **kit de 1 ou 2 unidades** escolhido na LP e levado ao formulário: `powerband-lp.html`;
- **escolha de cor (variante)** com as fotos e "AGOTADO" automático: `guirnalda-lp.html`.
