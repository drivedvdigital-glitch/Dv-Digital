# LPs prontas para colar

Para pedir uma LP nova a um gerador de HTML, use `skill-criador-lp/SKILL.md` (formato padrão:
primeira dobra, seções que convertem, texto, imagens e regras técnicas). Serve como skill do
Claude ou colado no início do pedido em qualquer gerador. `PROMPT_GERADOR_LP.md` é a versão
anterior, só com as regras técnicas.

**LP nova a partir de um modelo:** `base/lp-base.html` é a LP genérica com todos os tamanhos
aprovados (primeira dobra, fotos, botões, seções), e `base/PROMPT_BASE.md` é o texto para colar
junto no gerador, dizendo o que manter e o que trocar.

HTML de landing pages já otimizadas para colar no bloco de HTML do editor. O compilador faz o
resto na publicação (srcset, preload da primeira imagem, lazy nas outras).

| Arquivo | Página | Entregue em |
|---|---|---|
| `mini-plancha-lp.html` | `snevy.co/products/mini-plancha` | 21/09/2026 — ver `docs/PROGRESSO.md`, "A LP da Mini Plancha, lida inteira" |
| `camara-endoscopica-lp.html` | Cámara Endoscópica HD | 07/10/2026 — ver `docs/PROGRESSO.md`, "LP da Cámara Endoscópica" |
| `pelador-lp.html` | Pelador automático | 07/10/2026 — fonte de reserva estreita nos títulos |
| `purecolor-lp.html` | PureColor Peinador y Cubridor de Canas | 27/10/2026 — ver `docs/PROGRESSO.md`, "LP da PureColor no formato padrão" |
| `powerband-lp.html` | PowerBand Pro (bandas de resistencia) | 27/10/2026 — kit escolhido na LP (1 ou 2) abre o popup do EasySell na mesma oferta |
| `titangrip-lp.html` | TitanGrip (barra con ventosas) | 28/10/2026 — formato padrão; o botão da oferta leva 1/2/4 unidades ao EasySell |
| `guirnalda-lp.html` | Guirnalda LED 1.000 · 50 m (Cálido / Multicolor / Blanco) | 13/11/2026 — cor esgotada na loja aparece como AGOTADO sozinha; a cor escolhida nas fotos da oferta vai para o EasySell (`ES_VARIANT_SELECTOR_OVERRIDE`) com o id da variante do produto onde a página está (pelo nome da cor — serve no teste A/B); padrão Cálido; todos os botões abrem o formulário |
| `extensor-wifi-lp.html` | Extensor Wi-Fi (`snevy.store/products/extensor-wifi`) | 11/11/2026 — formato padrão, fotos e avatares no lugar; todo botão confere se o formulário do EasySell abriu e, se não, abre pelo `window.openTysloForm` |
| `mochila-viaje-lp.html` | Mochila de viaje (`ofertasscolomb.store/products/maleta-viaje`) | 07/12/2026 — feita da LP base; cor (Negro / Rosado / Lila / Gris) escolhida na oferta vai ao EasySell; `?variant=` do anúncio já marca a cor; esgotada pelo estoque ou pelo "(AGOTADO)" no nome; seção de opiniões pronta e escondida (`hidden`) até ter opiniões reais |
| `pistola-pintura-lp.html` | Pistola pulverizadora (`ofertasscolomb.store/products/pistola-pintura`) | 07/12/2026 — LP do Miguel + seção de opiniões pronta e escondida (`hidden`) até ter opiniões reais. Preço da LP ($199.900 / $399.900) ≠ Shopify ($219.900, sem comparação) |

Como usar: abrir o arquivo no GitHub → botão **Raw** → selecionar tudo (Ctrl+A) → copiar → no
editor, selecionar o bloco de HTML → apagar o conteúdo → colar → Publicar.

As imagens marcadas `data-mpp-placeholder` são quadrados de exemplo desenhados no próprio
HTML: trocar pelas fotos reais.
