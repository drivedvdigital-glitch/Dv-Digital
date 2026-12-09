# D&VFly — regras do projeto

Construtor visual de páginas para Shopify (app privado, lojas próprias). O PageFly é a
**referência de funcionalidade**, nunca de código.

## Regras inegociáveis

- **NÃO copiar** código, CSS, HTML, JS, ícones, imagens, textos de interface ou templates do
  PageFly. Replicamos **conceitos e funcionalidades**, escritos do zero, com identidade D&VFly.
- **NÃO usar** nome, logo ou marca do PageFly no produto. Citar em `docs/` (pesquisa interna) é ok.
- **NÃO commitar segredos.** O GitHub bloqueia push com `shpss_…` — credenciais vivem só em
  `app/.env` (não versionado). O `.env.example` fica com valores vazios. Vale também para
  valor **inventado**: o scanner reconhece o formato, não a validade, e um `shpss_` + 32
  caracteres num teste derruba o push. Fixture de teste não imita formato de segredo.
- Documentação e interface em **pt-BR**; código e comentários em **inglês**.
- Branch de trabalho: `claude/dvfly-pagefly-research-skqx9r`. `git pull --rebase` antes de push.
  **Não abrir pull request.**

## Comandos (sempre na raiz, nunca dentro de `app/`)

| Comando | O quê |
|---|---|
| `INICIAR-DVFLY.cmd` (Windows, duplo clique) | pull + setup + servidor + túnel, com o endereço público copiado |
| `npm run setup` | dependências dos 3 pacotes + `.env` + banco |
| `npm run dev` | servidor em `http://localhost:5173` |
| `npm test` | testes do compilador + do pacote Shopify |
| `npm run typecheck` | `tsc` do app |
| `npm run build` / `npm start` | build de produção e servidor próprio `app/server.mjs` (`trust proxy`; `NODE_ENV=production`, credenciais no ambiente) |
| `PUBLICAR-DVFLY.cmd` / `PUBLICAR-DVFLY-VM.cmd` | publica uma versão nova no servidor (Vercel / VM). O que está no ar só muda aqui |
| `PUBLICAR-APPS-SHOPIFY.cmd` (Windows, duplo clique) | `shopify app deploy` dos 3 apps em sequência (escopos e webhooks na Shopify); resumo por app no fim |
| `npm run gerar-chave` | gera a `DVFLY_TOKEN_KEY` (criptografa o acesso das lojas no banco) |
| `npm run gerar-chave-api` | gera a `DVFLY_API_KEY` da API de integração (na VM: `deploy\windows\chave-api.ps1`) |
| `npm run migrar-dados` | copia o banco local (SQLite) para o Postgres do servidor |
| `npm run fix:duplicados` | remove `node_modules` órfão (React duplicado) |

Configuração: toda variável de ambiente é lida em `app/app/lib/config.server.ts` (lista em
`docs/CONFIGURACAO_E_MECANISMOS.md` §6). Constante que um componente de rota usa vem de
`app/app/lib/shared.ts`, nunca de um módulo `.server.ts` (o Vite recusa o bundle).

## Arquitetura em 30 segundos

- `packages/compiler/` — **o único renderizador** (invariante I1): documento de blocos → HTML+CSS
  deduplicado. Preview do editor e publicação chamam a MESMA função. Editor-only: `nodeIds`,
  `editorHints`.
- `packages/shopify/` — instalação gerenciada + token exchange (`session.ts`; client credentials
  só para lojas da própria organização em dev), `upsertPage` pela id lembrada, deploy multi-loja
  com lojas independentes, templates de produto por página.
  **Vários apps da Shopify no mesmo servidor** (`SHOPIFY_CLIENT_ID_2`…): a distribuição custom
  amarra um app a UMA loja, então loja em outra organização = app próprio. A credencial sai do
  `aud` do ID token (`credentialsFor`) — a escolha só decide com qual segredo a assinatura é
  conferida; forjada continua recusada. `Store.clientId` lembra o app de cada loja, e o App
  Bridge de cada tela recebe o Client ID **daquela** loja.
- `app/` — React Router 7 + Prisma (**SQLite na sua máquina, Postgres no servidor** — o
  provider sai de `DATABASE_URL` via `app/scripts/prisma-schema.mjs`; `prisma/schema.prisma`
  é gerado e não versionado, o template é a fonte). Hospedar: `docs/HOSPEDAGEM.md`.
  Telas próprias (tokens `--dv-*`, claro/escuro); editor
  em tela cheia (árvore / canvas / inspetor). **Toda rota de tela/dados chama `requireShop`**
  (ID token da Shopify; exceções por desenho: `/bounce`, webhooks com HMAC, `/` que só
  redireciona, `/api/chave`, que existe **porque** o token está falhando e por isso é
  guardada pela senha de acesso, e `/ab/hit`, a contagem de cliques que o navegador do
  VISITANTE manda da vitrine — só soma 1 num teste no ar, com limite por IP, e responde 204
  vazio para tudo, e `/api/v1/*`, a **API de integração** (`docs/API.md`), que um script chama sem
  sessão no admin: guardada pela `DVFLY_API_KEY` (≥ 32 caracteres; sem chave = 404), freio de
  chave errada por IP e 60 pedidos/min. Ela cria a página copiando um modelo, põe o HTML no bloco
  pedido, mostra só o rodapé pedido (achado pelo NOME do bloco), vincula o produto e publica
  pelo MESMO `publishSaved` do botão Publicar (`page-publish.server.ts`) — upsert por nome+loja); a loja se instala sozinha ao abrir o app (`installStore`). `DVFLY_AUTH=off` só
  em dev. Loaders nunca devolvem token/segredo de loja ao cliente.
  **Senha de acesso** (`DVFLY_ACCESS_KEY`, `access.server.ts`): loja instalada mas não
  liberada para em `/liberar` — a trava mora DENTRO do `requireShop`, que é a única porta por
  onde toda tela e todo dado já passam; portão em outro lugar é portão que a próxima rota
  esquece. Liberação é por loja e permanente (`Store.authorizedAt`). Vazio = sem trava.
- **Teste A | B** (`/app/testes`, `docs/TESTE_AB.md`): o produto da URL do anúncio aponta
  para um layout nosso cujo `<head>` sorteia a versão por peso ANTES do `content_for_header`
  (`packages/shopify/src/split.ts`) e troca a URL mantendo a query (utm, fbclid). Sorteio só
  por porcentagem — nunca por user agent, IP ou plataforma (isso seria cloaking); robô é
  redirecionado igual e só fica fora da CONTA. A versão A pode ser a própria URL de entrada,
  **sem redirecionamento**: a entrada renderiza uma CÓPIA do modelo da A ligada a uma CÓPIA do
  layout dela com o script no `<head>` (o tema nunca é editado); sem layout onde o script caiba,
  volta ao `?view=<modelo que tinha>`. Cópias refeitas a cada gravação do teste e a cada
  publicação de página no produto de entrada (que NÃO o tira do teste). Canonical das versões
  → entrada pelo metafield `dvfly.ab_entry`, lido só pelos layouts do D&VFly
  (`canonicalAware`); sai ao pausar/encerrar/excluir, e só dos produtos DESTE teste — **um
  teste no ar por produto** (`claimedByOthers`), checado antes de gravar qualquer coisa.
  Cliques: só chegada de fora (recarregar/voltar/navegação interna não contam — senão a A,
  onde se recarrega, perde conversão), somados na memória e gravados a cada 2 s (`flushHits`
  antes de ler; na Vercel, na hora). Pedidos por produto da versão, só dentro dos períodos no
  ar (`AbTest.liveSpans`; pausa não conta), de uma cópia
  leve dos pedidos (sem dado de cliente; a busca da Shopify não filtra por produto), escopo
  `read_orders`. **Meta de cliques** opcional (`AbTest.clickGoal`): conferida a cada lote
  gravado (`checkClickGoal`) e ao abrir tela/lista; atingida, o teste é PAUSADO (mesmo
  `pause()`, dados ficam, `goalReachedAt`), e voltar a rodar com a meta já passada é recusado.
  **Início programado** (`AbTest.startAt`, gravado do relógio da loja via `zonedToUtc`):
  `startDueTests` a cada 30 s e ao abrir tela/lista chama o MESMO `goLive`, depois das mesmas
  conferências; se não puder, larga a programação e guarda `startError` (sem tentar para sempre).
  Vencedor só com amostra mínima (~5 pedidos esperados por versão) e 95%.
  **Encerrar com a vencedora** troca os handles dos dois produtos (`swapProductHandles`: handle
  temporário, `redirectNewHandle: false`, desfaz sozinho se falhar no meio, confere os handles
  ANTES de tirar o teste do ar); "Desfazer troca" troca de volta (`AbTest.promotedVariantId`).
- Decisões e porquês: `docs/ARQUITETURA.md` (invariantes I1–I7), `docs/UX_FLUXOS.md` (U1–U7),
  histórico honesto em `docs/PROGRESSO.md` — **atualizar a cada entrega**, incluindo o que falhou.
  Estado real do código × plataforma × concorrente: `docs/CONFIGURACAO_E_MECANISMOS.md`
  (auditoria de 15/09, com o plano P0/P1/P2 antes de hospedar). Instalar numa loja:
  `docs/INSTALACAO.md` + `shopify.app.toml` na raiz.

## Armadilhas já pagas (não repagar)

- Polaris + React 18: `disabled={false}` DESABILITA (usar `x || undefined`); `defaultvalue` não
  existe (usar `value`); botões não carregam `name`/`value` (intent via `useSubmit`). Ver
  `app/README.md`.
- Efeito colateral dentro de updater do `setState` corrompe em StrictMode (updaters rodam 2×).
- **HTML colado é do autor**: nunca mover `style=""` para classe (a classe perde na cascata
  para o CSS do próprio autor e para o tema) nem deixar nosso reset alcançar o que está
  dentro de `[data-dvf-raw]`. Medir com o render comparado, não no olho.
  **Liquid no HTML colado RODA na loja** (`packages/compiler/src/liquid.ts`): a seção da
  página é `{% raw %}`, mas o bloco HTML com `{% %}`/`{{ }}` sai cercado por
  `<!--dvf-liquid-->` e o `productSectionLiquid` deixa esse trecho FORA do raw
  (`{% include 'gtm-roteador' %}`, variáveis que o snippet definiu). A otimização roda com o
  Liquid trocado por marcadores inertes (`withLiquidProtected`). "Rodar o Liquid na loja"
  desligado (`liquid: false`) = texto. Página comum: a Shopify nunca roda Liquid no CORPO da
  Page, então página comum com Liquid ganha modelo próprio (`page.dvfly-pg-<id>` + seção,
  `ensurePageLiquidTemplate`); sem Liquid, volta ao modelo normal e os arquivos saem.
  **Bloco escondido (olho) não mostra nada, mas o CÓDIGO de bloco HTML roda** (`codeOnly`:
  tags Liquid + `<script>`): o include fica escondido justamente para rodar sem aparecer.
- **Medir sempre COM o tema da loja por cima.** Documento nu mente: o tema tem
  `html{font-size:62.5%}` (1rem = 10px: o `rem` do HTML colado é convertido para px pelo
  compilador — a 16px por padrão, o visual que o Miguel aprovou, ou à raiz do tema
  (`themeRootPx`) quando a página liga "Seguir o tamanho de texto do tema"; a escolha é do
  dono da página, não do compilador), `body{letter-spacing;line-height}`
  que desce para tudo, e classes (`.price`) que colidem com as do autor. Isolar com
  especificidade de **uma classe** — ganha do tema, perde do autor. `all:revert` apaga
  também atributo de apresentação (`<img width>`, `<svg viewBox>`): esses elementos ficam de
  fora e são limpos propriedade a propriedade.
- **O App Bridge exige `apiKey` E `shop`** ("missing required configuration fields"), e lê os
  dois da query da própria página ou de `<meta name="shopify-*">` — **nunca** de dentro de um
  parâmetro codificado como o `to` do bounce. Sem o `shop` ele lança e aborta: `window.shopify`
  não existe, e a tela acusa "o script não carregou" **com o script carregado**. Três vezes eu
  culpei o navegador do lojista por isto. Mensagem de erro não adivinha culpado: diz o que foi
  observado e manda abrir o console, onde o App Bridge escreve o motivo exato.
- **O canvas do editor tem que carregar o CSS do tema** (`api.theme-style` →
  `themeHead()`), senão o editor mostra Times New Roman e o visitante vê outra página.
- Túnel dev: origem `https` × servidor `http` dispara o CSRF do React Router →
  `allowedActionOrigins` em `app/react-router.config.ts`. O `react-router dev` copia o
  `app/.env` INTEIRO para `process.env` antes de ler esse arquivo: uma variável vazia
  (`X=""`) chega como string vazia, não como ausente — tratar com `|| padrão`, nunca `??`.
- Workspace npm: instalar dentro de `app/` quebra tudo (React duplicado). Sempre na raiz.
- **Windows: caminho de arquivo ≠ URL de arquivo.** Mordeu três vezes no mesmo dia, sempre
  em código que o Linux aceita:
  1. `import.meta.url === \`file://${process.argv[1]}\`` é sempre FALSO lá (`C:\x\y.mjs` ×
     `file:///C:/x/y.mjs`) — o script não roda, não fala nada e sai 0. Arquivo feito para ser
     executado não adivinha se está sendo executado: separe biblioteca de CLI.
  2. `await import('C:\...')` morre com `ERR_UNSUPPORTED_ESM_URL_SCHEME` (o loader lê a letra
     do drive como esquema) — use `new URL('./x.js', import.meta.url).href`.
  3. Tarefa agendada não herda o PATH de agora: chame o executável pelo **caminho completo**.
  4. **Parêntese no caminho quebra o Shopify CLI**: em `C:\Users\Miguel (DV)\Dv-Digital` ele
     diz `TOML file not found: C:/shopify.app.toml` com o arquivo na frente dele (procura o
     TOML subindo as pastas com padrão de busca, e `(DV)` é grupo nesse padrão). Conserto sem
     mover nada: `cmd /c mklink /J C:\DvDigital "C:\Users\Miguel (DV)\Dv-Digital"`.
  5. **Enter sobrando do comando colado responde a primeira pergunta**: `irm …/x.ps1 | iex`
     colado com uma linha em branco no fim deixa esse Enter no buffer do console, e a primeira
     `Read-Host` do script o consome sem ninguém digitar nada. Mordeu no `adicionar-app`: o
     Client ID chegou vazio, o secret foi parar na pergunta seguinte, o script desistiu com o
     par completo na mão do operador — e a chave secreta já impressa na tela. `$Host.UI.RawUI.
     FlushInputBuffer()` antes da primeira pergunta, e pergunta que **valida e repete** em vez
     de desistir. Onde vazio significa algo destrutivo (o `senha.ps1` desliga a trava), vazio
     pede confirmação por palavra. **Segredo nunca por `Read-Host` normal** (ele ecoa, e o eco
     vai para o print): `-AsSecureString` — `-MaskInput` só existe no PowerShell 7 e a VM é 5.1
     — confirmando na tela só o tamanho e os 4 últimos caracteres.
  6. **Nome de variável no PowerShell não diferencia maiúsculas**: `foreach ($porta in 80, 443)`
     escreveu por cima do `$Porta` do app. O app subiu na 443 e respondia perfeitamente em
     `127.0.0.1:443`; o Caddy procurava na 3000 e devolvia 502 para o mundo. Toda checagem
     local dizia que estava tudo certo — porque nenhuma passava pelo proxy. **Medir o caminho
     do visitante**: `curl --resolve dominio:443:127.0.0.1` bate no Caddy sem sair da máquina.
  7. **Comando externo que falha NÃO para o script** (PowerShell 5.1): `git fetch` recusado e o
     ATUALIZAR dizia "já está na versão mais nova". Todo comando externo que importa confere
     `$LASTEXITCODE`. E com `$ErrorActionPreference='Stop'`, `2>&1` num comando externo aborta
     ao primeiro byte no stderr (o git escreve progresso ali): essas linhas rodam em 'Continue'.
- **npm 12 vai BLOQUEAR script de instalação** não aprovado (hoje só avisa): o campo
  `allowScripts` na raiz já aprova `prisma`, `@prisma/*` e `esbuild`. Dependência nova com
  postinstall entra ali, senão a VM para de compilar no dia em que o npm subir de versão.
- **Cliente do Prisma é gerado por provider**: um client gerado para SQLite não fala com
  Postgres (o `/healthz` acusa `banco: erro`). O `npm run build` regenera — buildar com a
  `DATABASE_URL` do destino, sempre.
- **Segredo de loja nunca em texto puro no banco** (exigência da doc de hospedagem da
  Shopify): entra por `seal()` e sai por `toStore()`/`appCredentials()`. Em produção o app
  se recusa a subir sem `DVFLY_TOKEN_KEY`.
- **Chave secreta de app não se confere no olho.** Com vários apps de mesmo `name` em
  organizações diferentes, copiar do app errado é um clique, e o único juiz era abrir o admin
  e ler o 401. O servidor guarda em memória (30 min) o último ID token recusado por app, e
  `/api/chave` diz se uma chave — a guardada ou uma candidata — produz a assinatura daquele
  token. `adicionar-app.ps1` pergunta isso ANTES de gravar. **De fora essa rota não existe**
  (404 antes de olhar a senha: o Caddy carimba `X-Forwarded-For` em tudo que passa por ele, e
  os scripts chamam `127.0.0.1` direto), tem o mesmo freio de tentativas do `/liberar`, e a
  senha vai no CORPO — o filtro do log do Caddy só apaga o que está nomeado nele.
  **Chave da Shopify tem 38 caracteres** (`shpss_` + 32): a da terceira loja entrou com 37 e
  custou uma tarde. Contar caracteres pega o que nenhuma leitura no olho pega.
  **Caminho aberto à internet nunca indexa por dado que o token declara**: a memória é indexada
  pelo app que o servidor resolveu, guarda um anel por app, e o veredito é "assina ALGUM" —
  positivo inforjável, ruído entra ao lado da prova e não por cima dela. Ordem: abrir o app na loja (pode
  falhar), depois colar a chave. Três respostas, não duas: certa, errada e **"não tenho token
  para testar"** — a terceira não é a segunda.

## Regras de interface (aprendidas da referência, adotadas como nossas)

- **Linguagem visual = a do admin da Shopify**, desenhada por nós: tokens `--dv-*` em
  `app/app/ui/theme.tsx` (cinzas neutros, superfície branca com borda-fio, **um** botão
  primário escuro por tela, secundário branco com borda, `plain` em linhas de tabela), badges
  tintadas sem borda, rótulos em caixa normal (nunca VERSALETES), cor só onde há significado.
- **Ícone só de `app/app/ui/icons.tsx`** (grade 16, traço 1.5) — nunca emoji nem caractere
  tipográfico (⠿ ✕ ⧉ ↑) fazendo papel de ícone. Bloco novo ganha ícone em `BLOCK_ICONS`.
- Editor: trilho de ícones à esquerda com um painel por vez (Construir = Estrutura +
  Elementos; Configurações da página; Ajuda). Os dois primeiros ficam visíveis juntos de
  propósito — a inserção é relativa ao bloco selecionado.

- **Desabilitar explicando, nunca esconder**: controle indisponível fica visível, cinza,
  com o motivo escrito ao lado ("Disponível depois de publicar").
- Estado vazio sempre aponta a rota exata do conserto ("Geral → URL da imagem").
- Limite de plataforma é dito nomeando a origem ("limite da Shopify") — nunca escondido
  nem assumido como culpa nossa.
- Contagens exibidas vêm sempre de dados, nunca hardcoded.
- **Fricção proporcional à reversibilidade**: ação reversível (duplicar, excluir bloco)
  não pede confirmação — o Ctrl+Z cobre; ação destrutiva de página inteira pede gesto
  extra explícito. Confirmação que aparece sempre ensina a marcar sem ler: "Publicar em"
  só pede confirmação para loja de produção **que não é a loja onde você está** (publicar
  na loja cujo admin você abriu é o ato normal, e o Despublicar desfaz).
- **Toda ação sobre um bloco tem três caminhos e um nome**: botões nomeados no inspetor
  ("↑ Subir", "✕ Excluir"), barra flutuante no canvas, menu do botão direito (árvore e
  canvas) — mais o atalho no tooltip. Ícone sozinho nunca é a única porta.
- Consequência reversível avisa o caminho de volta ("Bloco excluído · Ctrl+Z desfaz").
- Onde uma ação vai acontecer é dito antes do clique ("Entra dentro de «Seção»").

## Cultura de verificação

Testar **dirigindo o app de verdade** (Playwright contra as rotas, cliques reais), não só teste
unitário. Página publicada nunca carrega resíduo do editor. Nunca declarar pronto sem ter visto
funcionar.
