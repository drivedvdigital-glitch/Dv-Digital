# API de integração do D&VFly (DVHub Application)

Cria páginas de produto **sem abrir a tela**. Seu script manda o HTML da LP; o servidor copia o
modelo, coloca o HTML no 2º bloco, deixa só o rodapé pedido, vincula o produto e publica — pelo
**mesmo código** do botão Publicar do editor (`app/app/lib/page-publish.server.ts`). Não existe uma
"publicação da API" diferente da publicação da tela.

| | |
|---|---|
| URL base | `https://app.megaakciok.shop/api/v1` (o mesmo endereço do app) |
| Autenticação | `Authorization: Bearer <chave>` (ou `X-Api-Key: <chave>`) |
| Formato | JSON, UTF-8 |
| Ambiente de teste | não há servidor separado: use `"simular": true` (confere tudo e não grava nada) ou `"publicar": false` (cria como rascunho) |
| Limite | 60 pedidos por minuto (todos juntos); 10 chaves erradas seguidas de um mesmo endereço = 15 min de espera |
| Tamanho | HTML até 1 MB por pedido. Depois de compilada, a página respeita o limite da Shopify: 256 KB para página de produto, 64 KB para página normal |

## 1. Ligar a API (uma vez, no servidor)

Sem chave configurada, a API **não existe** (404 em tudo). Para ligar:

- **VM (Windows):**
  `powershell -ExecutionPolicy Bypass -File C:\dvfly\deploy\windows\chave-api.ps1`
  O script gera a chave, grava no `app\.env`, reinicia o app, confirma no `/healthz`
  (`"apiDeIntegracao": true`) e **copia a chave para a área de transferência**. A chave nunca
  aparece inteira na tela, só o tamanho e os 4 últimos caracteres.
- **Vercel ou outro servidor:** rode `npm run gerar-chave-api` e coloque a linha `DVFLY_API_KEY=…`
  nas variáveis de ambiente. A chave precisa ter **no mínimo 32 caracteres**; uma chave mais curta
  é recusada e o `/healthz` mostra o motivo em `apiProblema`.

A chave publica em lojas de produção. Guarde-a só no servidor e no seu script, nunca no git.
Trocar a chave derruba na hora quem ainda usa a antiga.

## 2. Testar a chave

```bash
curl -H "Authorization: Bearer SUA_CHAVE" https://app.megaakciok.shop/api/v1
```

Resposta: `{"ok":true,"versao":1,"lojas":[{"dominio":"…myshopify.com","nome":"…","producao":true,"sem_acesso":null}]}`.
O `dominio` é o valor que vai no campo `loja`. Quando `sem_acesso` vem preenchido, abra o app pelo
admin daquela loja para renovar o acesso.

## 3. Criar ou atualizar uma página: `POST /api/v1/paginas`

```json
{
  "loja": "minha-loja.myshopify.com",
  "template": "template",
  "nome": "529-CO-W-set",
  "html": "<div id=\"lp-529\">…a LP…</div>",
  "rodape": "white",
  "produto": 8812345678901,
  "publicar": true
}
```

| Campo | Obrigatório | O que é |
|---|---|---|
| `template` | sim | A página que serve de modelo: o **nome** dela na lista (ex.: `template`) ou o **id** (o final da URL do editor, `/app/pages/<id>`). Com o mesmo nome em lojas diferentes, vale o modelo da loja pedida. O modelo **nunca** é alterado. |
| `nome` | sim | Nome da página nova. É também a **chave do upsert**: o mesmo `nome` na mesma loja atualiza a mesma página. |
| `html` | sim\* | O HTML da LP, inteiro, como você cola no bloco. Liquid (`{% include %}`) roda na loja, igual ao editor. |
| `html_url` | sim\* | Em vez de `html`: um link **https** onde o servidor busca o HTML. Aceita só endereço público, até 1 MB, 15 s e 3 redirecionamentos. \*Mande `html` **ou** `html_url`. |
| `bloco` | não | Qual bloco HTML recebe o conteúdo: o número (1 = o primeiro bloco HTML na Estrutura) ou o **nome** do bloco. Padrão: **2**. |
| `rodape` | não | Qual rodapé fica visível (ex.: `white` ou `saude`). Veja §5. Sem este campo, os rodapés ficam como estão no modelo. |
| `produto` | não | O produto a vincular: o **ID** da Shopify (o número na URL do admin, ex.: `…/products/8812345678901`, é o mais seguro), o handle (`maleta-viaje`) ou o nome exato. Com produto, a página é de produto e aparece na URL do produto. |
| `publicar` | não | `true` publica na hora. `false` (padrão) salva como rascunho; se a página **já estava no ar**, a versão no ar continua até a próxima publicação. |
| `loja` | só com 2+ lojas | O domínio `.myshopify.com` (com ou sem o final) ou o nome da loja no app. |
| `url` | não | Só para página normal (sem produto): o final do endereço `/pages/<url>`. Padrão: feito a partir do `nome` (`529-co-w-set`). |
| `simular` | não | `true` confere tudo (loja, modelo, bloco, rodapé, produto, tamanho) e devolve o plano **sem gravar nada**. É o ambiente de teste. |
| `substituir_vinculo` | não | O produto já está em outra página: `true` traz o produto para esta, em vez de recusar. |

Um campo que a API não conhece é **erro**, não é ignorado: um `rodapé` com acento ou um `publish`
em inglês viraria uma página errada sem ninguém perceber.

### Resposta (201 criada / 200 atualizada)

```json
{
  "ok": true,
  "id": "cmxg…",
  "nome": "529-CO-W-set",
  "criada": true,
  "publicada": true,
  "url": "https://sualoja.com/products/maleta-viaje",
  "tipo": "produto",
  "loja": "minha-loja.myshopify.com",
  "versao": "cmxg…",
  "bloco": { "posicao": 2, "nome": "HTML" },
  "rodape": { "mostrado": "Rodapé white", "escondidos": ["Rodapé saúde"] },
  "produto": { "id": "8812345678901", "handle": "maleta-viaje", "nome": "Mochila de viaje" },
  "tamanho_kb": 14.8,
  "mensagem": "Modelo de produto publicado em 1 loja(s), aplicado a 1 produto(s)."
}
```

- `url` sai com o **domínio público** da loja. Num rascunho, ela vem `null` e o endereço que a
  página terá aparece em `url_quando_publicada`.
- `bloco` e `rodape` repetem **o que foi feito**. Se o bloco errado recebeu a LP, isso aparece aqui.
- A página aparece na lista do app, na loja pedida, e abre no editor como qualquer outra. Cada
  chamada grava uma versão (rótulo `API`) no histórico.

### Idempotência

O mesmo `nome` na mesma loja **sempre atualiza a mesma página** (mesmo `id`, mesma URL). A página
é refeita a partir do modelo a cada chamada, então o resultado depende só do pedido:

- mandar de novo depois de um erro de rede é seguro;
- uma edição feita à mão no editor é substituída na próxima chamada com aquele `nome`.

Duas chamadas iguais ao mesmo tempo são feitas uma depois da outra, nunca em paralelo.

## 4. Erros

O formato é sempre o mesmo, com o código HTTP certo:

```json
{ "ok": false, "erro": { "codigo": "produto_nao_encontrado", "mensagem": "Produto \"999\" não encontrado em Loja X.", "campo": "produto" } }
```

| HTTP | `codigo` | Quando |
|---|---|---|
| 400 | `json_invalido`, `campo_invalido`, `campo_desconhecido`, `loja_obrigatoria` | pedido malformado; `campo` diz qual. `loja_obrigatoria` traz a lista de lojas |
| 401 | `nao_autorizado` | sem chave ou chave errada |
| 404 | `loja_nao_encontrada`, `template_nao_encontrado`, `produto_nao_encontrado`, `pagina_nao_encontrada` | — |
| 409 | `template_ambiguo`, `produto_ambiguo`, `nome_ambiguo`, `bloco_ambiguo`, `rodape_ambiguo` | mais de um candidato; a resposta lista os candidatos com id |
| 409 | `produto_em_outra_pagina` | o produto já está vinculado a outra página (diz qual). Para mover, mande `substituir_vinculo: true` |
| 409 | `nome_igual_template`, `loja_sem_acesso` | o `nome` é o do próprio modelo / o acesso à loja expirou (abra o app pelo admin dela) |
| 413 | `html_grande_demais`, `corpo_grande_demais` | HTML acima de 1 MB / pedido acima de 3 MB |
| 422 | `bloco_nao_encontrado`, `rodape_nao_encontrado`, `rodape_sem_blocos`, `html_url_falhou` | a resposta lista os blocos/rodapés que existem |
| 429 | `limite_por_minuto`, `muitas_tentativas` | respeite o cabeçalho `Retry-After` (segundos) |
| 502 | `publicacao_falhou` | a página **foi salva**, mas a Shopify recusou a publicação. `id` vem junto; repetir o mesmo pedido publica a mesma página |
| 502 | `shopify_erro` | a Shopify não respondeu (busca do produto) |
| 503 | `api_mal_configurada` | a chave do servidor é curta demais |

## 5. Rodapés: como a API sabe qual é qual

Pelo **nome do bloco** na Estrutura do modelo. Nunca pelo conteúdo, porque o HTML de um rodapé não
precisa conter a palavra que o identifica.

1. Abra o modelo (`template`) no editor.
2. Renomeie cada rodapé (duplo clique no nome, ou F2) com a palavra **Rodapé** no nome, por exemplo
   `Rodapé white` e `Rodapé saúde`.
3. Mande `"rodape": "white"` ou `"rodape": "saude"`. Maiúsculas e acentos não importam.

O rodapé pedido fica visível e os outros ficam **escondidos** (o olho da Estrutura): eles não vão
para a página publicada, mas continuam no documento. Se nenhum bloco tem "Rodapé" ou "footer" no
nome, a resposta é `rodape_sem_blocos`, com esta instrução.

O bloco que recebe a LP também pode ser chamado pelo nome (`"bloco": "LP"`) se você renomeá-lo,
em vez de depender de ele ser o 2º.

## 6. Consultar: `GET /api/v1/paginas`

- `?id=<id>` devolve uma página.
- `?nome=529-CO-W-set&loja=minha-loja` devolve as páginas com esse nome na loja.

A resposta traz o tipo, onde está publicada, as URLs e os produtos vinculados.

## 7. Exemplos

### curl

```bash
curl -X POST https://app.megaakciok.shop/api/v1/paginas \
  -H "Authorization: Bearer $DVFLY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"loja":"minha-loja","template":"template","nome":"529-CO-W-set","html":"<p>LP</p>","rodape":"white","produto":8812345678901,"simular":true}'
```

### Python (`lp_auto.py`)

O cliente pronto está em [`docs/api/dvfly_api.py`](api/dvfly_api.py). Ele usa só a biblioteca
padrão, sem `pip install`. Para trocar o passo do navegador:

```python
from dvfly_api import publicar_pagina

res = publicar_pagina(
    template="template",
    nome="529-CO-W-set",
    html=open("lp.html", encoding="utf-8").read(),
    rodape="white",            # produto W = white
    produto=8812345678901,     # ID do produto na Shopify
    publicar=True,
    loja="minha-loja.myshopify.com",
)
print(res["url"])
```

A chave é lida da variável de ambiente `DVFLY_API_KEY`, e a URL base de `DVFLY_API_URL`
(padrão `https://app.megaakciok.shop/api/v1`). Em caso de erro, a função lança `DvflyApiError`
com `.codigo`, `.status` e `.mensagem`. Ela tenta de novo sozinha quando recebe 429 (esperando o
`Retry-After`) ou um erro de rede. Repetir é seguro por causa da idempotência.

## 8. E o webhook?

Não precisa. O webhook serviria para o servidor **puxar** o HTML de você, e isso já existe:
mande `html_url` em vez de `html` (publique o HTML onde quiser, num link https público, e mande o
link). O pedido continua partindo do seu script, que é quem sabe quando a LP está pronta. Um
webhook da Shopify ("produto criado") dispararia antes de a LP existir.
