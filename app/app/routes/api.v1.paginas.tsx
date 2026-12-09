import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { apiGate, problemResponse } from '../lib/api-auth.server.ts';
import { MAX_BODY_BYTES, normalizeName, parseApiRequest, problem } from '../lib/api-pages.ts';
import {
  describePage,
  fetchHtml,
  resolveProduct,
  resolveStore,
  resolveTemplate,
  serialized,
  upsertPage,
} from '../lib/api-pages.server.ts';
import { db } from '../lib/db.server.ts';

/**
 * POST /api/v1/paginas — create (or update, by name) a page from a template,
 * with the LP's HTML in one of its blocks, linked to a product, published or
 * as a draft. GET — what the app knows about a page (`?id=` or `?nome=&loja=`).
 *
 * Contract and examples: docs/API.md. Behind `apiGate` (API key), not
 * `requireShop`: the caller is a script, which has no admin session.
 */
export async function action({ request }: ActionFunctionArgs) {
  const refused = apiGate(request);
  if (refused) return refused;
  if (request.method !== 'POST') {
    return problemResponse(problem(405, 'metodo_nao_aceito', 'Use POST para criar/atualizar e GET para consultar.'), { Allow: 'GET, POST' });
  }

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > 0 && declared > 3 * 1024 * 1024) {
    return problemResponse(problem(413, 'corpo_grande_demais', 'O pedido passa de 3 MB.'));
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    return problemResponse(problem(413, 'corpo_grande_demais', 'O pedido passa de 3 MB.'));
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return problemResponse(problem(400, 'json_invalido', 'O corpo não é um JSON válido (Content-Type: application/json, texto em UTF-8).'));
  }
  const parsed = parseApiRequest(json);
  if (!parsed.ok) return problemResponse(parsed.problem);
  const req = parsed.value;

  const store = await resolveStore(req.loja);
  if (!store.ok) return problemResponse(store.problem);
  const template = await resolveTemplate(req.template, store.value);
  if (!template.ok) return problemResponse(template.problem);

  let html = req.html;
  if (html === undefined) {
    const fetched = await fetchHtml(req.htmlUrl!);
    if (!fetched.ok) return problemResponse(fetched.problem);
    html = fetched.value;
  }

  const product = req.produto ? await resolveProduct(store.value, req.produto) : null;
  if (product && !product.ok) return problemResponse(product.problem);

  try {
    const result = await serialized(`${store.value.id}:${normalizeName(req.nome)}`, () =>
      upsertPage({ req, store: store.value, template: template.value, html: html!, product: product ? product.value : null }),
    );
    if (!result.ok) return problemResponse(result.problem);
    const b = result.value.body;
    console.info(
      `[dvfly] api: ${b.simulado ? 'simulou' : b.criada ? 'criou' : 'atualizou'} "${req.nome}" em ${store.value.domain}` +
        (b.simulado ? '' : ` (${b.publicada ? 'no ar' : 'rascunho'}, HTTP ${result.value.status})`),
    );
    return Response.json(result.value.body, { status: result.value.status, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[dvfly] api: erro inesperado', error);
    return problemResponse(
      problem(500, 'erro_interno', `Erro inesperado: ${error instanceof Error ? error.message : error}. Mandar o mesmo pedido de novo é seguro (atualiza a mesma página).`),
    );
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  const refused = apiGate(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const id = params.get('id')?.trim();
  if (id) {
    const page = await db.page.findUnique({ where: { id } });
    if (!page) return problemResponse(problem(404, 'pagina_nao_encontrada', `Nenhuma página com id "${id}".`));
    return Response.json({ ok: true, pagina: await describePage(page) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const nome = params.get('nome')?.trim();
  if (!nome) return problemResponse(problem(400, 'campo_invalido', 'Consulte com ?id=<id> ou ?nome=<nome>&loja=<domínio>.', { field: 'nome' }));
  const store = await resolveStore(params.get('loja')?.trim() || undefined);
  if (!store.ok) return problemResponse(store.problem);
  const pages = (await db.page.findMany({ where: { ownerStoreId: store.value.id } })).filter(
    (p) => normalizeName(p.title) === normalizeName(nome),
  );
  if (pages.length === 0) return problemResponse(problem(404, 'pagina_nao_encontrada', `${store.value.label} não tem página chamada "${nome}".`));
  return Response.json({ ok: true, paginas: await Promise.all(pages.map(describePage)) }, { headers: { 'Cache-Control': 'no-store' } });
}
