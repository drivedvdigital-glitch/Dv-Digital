import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  // Shopify loads the app at its App URL with ?shop=&host=. That lands here.
  index('routes/home.tsx'),
  route('app', 'routes/app.tsx', [
    index('routes/app._index.tsx'),
    route('pages/:id', 'routes/app.pages.$id.tsx'),
    route('testes', 'routes/app.testes._index.tsx'),
    route('testes/:id', 'routes/app.testes.$id.tsx'),
    // Antes de publicar outro tema: gravar nele o que as páginas e os testes precisam (theme-prep.ts).
    route('tema', 'routes/app.tema.tsx'),
  ]),
  route('api/preview/:id', 'routes/api.preview.$id.tsx'),
  route('api/pages/:id/export', 'routes/api.pages.$id.export.tsx'),
  // Saúde do processo, sem autenticação por desenho (o proxy e o painel do
  // servidor perguntam, e nenhum dos dois tem token da Shopify).
  route('healthz', 'routes/healthz.tsx'),
  route('api/theme-style', 'routes/api.theme-style.tsx'),
  // "A chave guardada aqui é a que a Shopify usou para assinar?" — chamada da
  // própria VM, protegida pela senha de acesso e não pelo token da Shopify,
  // porque é justamente o token que está falhando quando alguém pergunta.
  route('api/chave', 'routes/api.chave.tsx'),
  route('api/products', 'routes/api.products.tsx'),
  // API de integração (docs/API.md): um script cria e publica páginas sem
  // abrir o editor. Protegida pela chave DVFLY_API_KEY, não pelo token da
  // Shopify — quem chama é um programa, sem sessão no admin. Sem chave = 404.
  route('api/v1', 'routes/api.v1.tsx'),
  route('api/v1/paginas', 'routes/api.v1.paginas.tsx'),
  route('preview/:id', 'routes/preview.$id.tsx'),
  // Session-token bounce and Shopify webhooks (see auth.server.ts / webhooks.$topic.tsx).
  route('bounce', 'routes/bounce.tsx'),
  // A loja instalou o app mas ninguém digitou a senha de acesso: é aqui que
  // ela para (access.server.ts). Fora de /app de propósito — o layout de /app
  // já instala a loja, e o bloqueio tem que vir antes disso.
  route('liberar', 'routes/liberar.tsx'),
  route('webhooks/:topic', 'routes/webhooks.$topic.tsx'),
  // Contagem de cliques do Teste A | B, enviada pelo navegador do VISITANTE
  // na vitrine da loja: sem token da Shopify por desenho (ab.hit.tsx).
  route('ab/hit', 'routes/ab.hit.tsx'),
] satisfies RouteConfig;
