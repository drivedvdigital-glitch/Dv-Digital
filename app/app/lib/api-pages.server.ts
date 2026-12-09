/**
 * The integration API's I/O half: finding the store, the template, the
 * product, fetching `html_url`, and the upsert itself. The rules live in
 * `api-pages.ts`; the door in `api-auth.server.ts`; the publish is the
 * editor's own (`page-publish.server.ts`).
 */
import { lookup } from 'node:dns/promises';

import type { Page, Store as StoreRow } from '@prisma/client';

import { findProduct, type ProductSummary } from '../../../packages/shopify/src/products.ts';
import { COMPILER_VERSION, compile, toFragment, type Doc } from './compiler.server.ts';
import { fillTemplate, isPrivateAddress, MAX_HTML_BYTES, normalizeName, problem, slugify, type ApiPageRequest, type ApiProblem } from './api-pages.ts';
import { db } from './db.server.ts';
import type { DocTree } from './doc-ops.ts';
import { publishSaved } from './page-publish.server.ts';
import { applyLinkNow, deploymentKind } from './publish.server.ts';
import { clientFor, storeUnusableReason } from './shopify.server.ts';

type Outcome<T> = { ok: true; value: T } | { ok: false; problem: ApiProblem };
const fail = (p: ApiProblem) => ({ ok: false as const, problem: p });

/** `loja` as a domain (with or without .myshopify.com) or the store's name in the app; optional with one store. */
export async function resolveStore(loja: string | undefined): Promise<Outcome<StoreRow>> {
  const stores = await db.store.findMany({ where: { uninstalledAt: null }, orderBy: { createdAt: 'asc' } });
  const listing = stores.map((s) => ({ dominio: s.domain, nome: s.label }));
  if (!loja) {
    if (stores.length === 1) return { ok: true, value: stores[0] };
    return fail(
      problem(400, 'loja_obrigatoria', `Este servidor atende ${stores.length} lojas: diga qual em "loja" (o domínio .myshopify.com).`, {
        field: 'loja',
        details: { lojas: listing },
      }),
    );
  }
  const wanted = loja.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const domain = wanted.includes('.') ? wanted : `${wanted}.myshopify.com`;
  const found =
    stores.find((s) => s.domain === domain) ??
    stores.filter((s) => normalizeName(s.label) === normalizeName(loja)).at(0);
  if (!found) {
    return fail(problem(404, 'loja_nao_encontrada', `Nenhuma loja com o app instalado se chama "${loja}".`, { field: 'loja', details: { lojas: listing } }));
  }
  const unusable = storeUnusableReason(found);
  if (unusable) return fail(problem(409, 'loja_sem_acesso', `${found.label}: ${unusable}.`, { field: 'loja' }));
  return { ok: true, value: found };
}

/**
 * The template page: by id, else by title — the store's own page first (the
 * list files pages by store, and two stores may each have a "template"), then
 * a page of no store, then the only one with that title anywhere.
 */
export async function resolveTemplate(ref: string, store: StoreRow): Promise<Outcome<Page>> {
  const byId = await db.page.findUnique({ where: { id: ref } });
  if (byId) return { ok: true, value: byId };
  const titled = (await db.page.findMany({ orderBy: { createdAt: 'asc' } })).filter(
    (p) => normalizeName(p.title) === normalizeName(ref),
  );
  const pick = (rows: Page[]) => (rows.length === 1 ? rows[0] : null);
  const chosen =
    pick(titled.filter((p) => p.ownerStoreId === store.id)) ??
    (titled.some((p) => p.ownerStoreId === store.id) ? null : pick(titled.filter((p) => p.ownerStoreId === null))) ??
    (titled.some((p) => p.ownerStoreId === store.id || p.ownerStoreId === null) ? null : pick(titled));
  if (chosen) return { ok: true, value: chosen };
  if (titled.length === 0) {
    return fail(problem(404, 'template_nao_encontrado', `Nenhuma página se chama "${ref}" (nem tem esse id).`, { field: 'template' }));
  }
  return fail(
    problem(409, 'template_ambiguo', `${titled.length} páginas se chamam "${ref}". Mande o id da que serve de modelo.`, {
      field: 'template',
      details: { candidatos: titled.map((p) => ({ id: p.id, nome: p.title })) },
    }),
  );
}

/**
 * The HTML at `html_url`: https only, public addresses only (checked on every
 * hop — redirects are followed by hand, up to 3), 15 s, 1 MB.
 */
export async function fetchHtml(url: string): Promise<Outcome<string>> {
  let current = url;
  const refuse = (message: string) => fail(problem(422, 'html_url_falhou', message, { field: 'html_url' }));
  for (let hop = 0; hop < 4; hop++) {
    const parsed = new URL(current);
    if (parsed.protocol !== 'https:') return refuse(`"html_url" levou a um endereço que não é https (${parsed.origin}).`);
    try {
      const addresses = await lookup(parsed.hostname, { all: true });
      if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
        return refuse(`"${parsed.hostname}" não é um endereço público da internet.`);
      }
    } catch {
      return refuse(`Não achei o endereço "${parsed.hostname}".`);
    }
    let response: Response;
    try {
      response = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { Accept: 'text/html, text/plain' } });
    } catch (error) {
      return refuse(`Não consegui baixar o HTML de "${current}": ${error instanceof Error ? error.message : error}.`);
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      current = new URL(response.headers.get('location')!, current).toString();
      continue;
    }
    if (!response.ok) return refuse(`"${current}" respondeu ${response.status}.`);
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > MAX_HTML_BYTES) return refuse(`O HTML de "${current}" passa de ${MAX_HTML_BYTES / 1024} KB.`);
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_HTML_BYTES) return refuse(`O HTML de "${current}" passa de ${MAX_HTML_BYTES / 1024} KB.`);
    if (!text.trim()) return refuse(`"${current}" veio vazio.`);
    return { ok: true, value: text };
  }
  return refuse('"html_url" redirecionou mais de 3 vezes.');
}

export async function resolveProduct(store: StoreRow, ref: string): Promise<Outcome<ProductSummary>> {
  let result;
  try {
    result = await findProduct(clientFor(store), ref);
  } catch (error) {
    return fail(problem(502, 'shopify_erro', `A Shopify não respondeu à busca do produto: ${error instanceof Error ? error.message : error}`, { field: 'produto' }));
  }
  if ('found' in result) return { ok: true, value: result.found };
  if ('ambiguous' in result) {
    return fail(
      problem(409, 'produto_ambiguo', `${result.ambiguous.length} produtos se chamam "${ref}" em ${store.label}. Mande o ID do produto.`, {
        field: 'produto',
        details: { candidatos: result.ambiguous.map((p) => ({ id: p.id.split('/').pop(), handle: p.handle, nome: p.title })) },
      }),
    );
  }
  return fail(problem(404, 'produto_nao_encontrado', `Produto "${ref}" não encontrado em ${store.label}.`, { field: 'produto' }));
}

/** The store's public host (`ofertasscolomb.store`), for the URL the caller gets; the myshopify domain if Shopify does not say. */
export async function publicHost(store: StoreRow): Promise<string> {
  try {
    const data = await clientFor(store).graphql<{ shop: { primaryDomain: { host: string } | null } }>(
      `query DvflyPrimaryDomain { shop { primaryDomain { host } } }`,
    );
    return data.shop.primaryDomain?.host || store.domain;
  } catch {
    return store.domain;
  }
}

/** One write at a time per (store, name): two identical calls in flight must not create twins. */
const inFlight = new Map<string, Promise<unknown>>();
export async function serialized<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = inFlight.get(key) ?? Promise.resolve();
  const mine = before.catch(() => undefined).then(work);
  inFlight.set(key, mine);
  try {
    return await mine;
  } finally {
    if (inFlight.get(key) === mine) inFlight.delete(key);
  }
}

/** A handle no other page uses; suffixed only when needed. */
async function freeHandle(wanted: string, exceptId?: string): Promise<string> {
  const clash = await db.page.findFirst({ where: { handle: wanted, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
  return clash ? `${wanted}-${Date.now().toString(36)}` : wanted;
}

export interface UpsertResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * The whole request once the inputs are known: create or update the page
 * named `nome` in `store`, link the product, and publish if asked.
 *
 * Upsert by name per store: the same `nome` twice updates the SAME page (same
 * id, same URL), rebuilt from the template each time — so the result depends
 * only on the request, never on what the page looked like before.
 */
export async function upsertPage(input: {
  req: ApiPageRequest;
  store: StoreRow;
  template: Page;
  html: string;
  product: ProductSummary | null;
}): Promise<Outcome<UpsertResult>> {
  const { req, store, template, html, product } = input;

  const filled = fillTemplate(JSON.parse(template.doc) as DocTree, { html, bloco: req.bloco, rodape: req.rodape });
  if (!filled.ok) return filled;
  const doc = filled.value.doc as unknown as Doc;

  const same = (await db.page.findMany({ where: { ownerStoreId: store.id } })).filter(
    (p) => normalizeName(p.title) === normalizeName(req.nome),
  );
  if (same.some((p) => p.id === template.id)) {
    return fail(problem(409, 'nome_igual_template', `"${req.nome}" é o nome do próprio modelo — a API nunca escreve por cima do modelo.`, { field: 'nome' }));
  }
  if (same.length > 1) {
    return fail(
      problem(409, 'nome_ambiguo', `${same.length} páginas de ${store.label} já se chamam "${req.nome}". Renomeie ou exclua as repetidas.`, {
        field: 'nome',
        details: { paginas: same.map((p) => p.id) },
      }),
    );
  }
  const existing = same[0] ?? null;
  const pageType: 'regular' | 'product' = product ? 'product' : template.pageType === 'product' ? 'product' : 'regular';

  // One product renders one template: a product already on another page is
  // either moved here (asked for) or reported.
  const clash = product
    ? await db.productLink.findFirst({
        where: { storeId: store.id, productGid: product.id, ...(existing ? { NOT: { pageId: existing.id } } : {}) },
        include: { page: true },
      })
    : null;
  if (clash && !req.substituirVinculo) {
    return fail(
      problem(409, 'produto_em_outra_pagina', `O produto "${product!.title}" está vinculado à página "${clash.page.title}". Mande "substituir_vinculo": true para trazê-lo para esta.`, {
        field: 'produto',
        details: { pagina_atual: { id: clash.pageId, nome: clash.page.title } },
      }),
    );
  }

  // Shopify's ceilings, before anything is written: compiled the way publish compiles.
  const compiled = compile(doc, {});
  const bytes = Buffer.byteLength(toFragment(compiled), 'utf8');

  const plan = {
    acao: existing ? 'atualizar' : 'criar',
    id: existing?.id ?? null,
    nome: req.nome,
    loja: store.domain,
    modelo: { id: template.id, nome: template.title },
    tipo: pageType === 'product' ? 'produto' : 'normal',
    bloco: { posicao: filled.value.filled.position, nome: filled.value.filled.name },
    rodape: filled.value.footer ? { mostrado: filled.value.footer.shown, escondidos: filled.value.footer.hidden } : null,
    produto: product ? { id: product.id.split('/').pop(), handle: product.handle, nome: product.title } : null,
    tira_produto_de: clash ? { id: clash.pageId, nome: clash.page.title } : null,
    publicar: req.publicar,
    tamanho_kb: Math.round(bytes / 102.4) / 10,
  };
  if (req.simular) return { ok: true, value: { status: 200, body: { ok: true, simulado: true, plano: plan } } };

  const handle = existing ? (req.url ? await freeHandle(req.url, existing.id) : existing.handle) : await freeHandle(req.url ?? slugify(req.nome));
  const settings = {
    title: req.nome,
    handle,
    doc: JSON.stringify(doc),
    pageType,
    showChrome: template.showChrome,
    productContentAbove: template.productContentAbove,
    bareLayout: template.bareLayout,
    remFromTheme: template.remFromTheme,
  };
  const page = existing
    ? await db.page.update({ where: { id: existing.id }, data: settings })
    : await db.page.create({ data: { ...settings, ownerStoreId: store.id } });
  const version = await db.version.create({
    data: { pageId: page.id, doc: settings.doc, compilerVersion: COMPILER_VERSION, label: 'API' },
  });

  const notes: string[] = [];
  if (product) {
    if (clash) {
      // Publishing points the product at this page right after; only a draft
      // has to hand the product back to the theme in the meantime.
      if (!req.publicar) await applyLinkNow(clash.pageId, store.id, product.id, false).catch(() => undefined);
      await db.productLink.delete({ where: { id: clash.id } });
      notes.push(`O produto saiu da página "${clash.page.title}".`);
    }
    // The page's products on this store become exactly the one asked for.
    const others = await db.productLink.findMany({ where: { pageId: page.id, storeId: store.id, NOT: { productGid: product.id } } });
    for (const link of others) {
      try {
        await applyLinkNow(page.id, store.id, link.productGid, false);
      } catch (error) {
        notes.push(`"${link.productTitle}" não voltou ao modelo do tema: ${error instanceof Error ? error.message : error}.`);
      }
      await db.productLink.delete({ where: { id: link.id } });
      notes.push(`"${link.productTitle}" foi desvinculado (a página agora é de "${product.title}").`);
    }
    await db.productLink.upsert({
      where: { pageId_storeId_productGid: { pageId: page.id, storeId: store.id, productGid: product.id } },
      create: { pageId: page.id, storeId: store.id, productGid: product.id, productHandle: product.handle, productTitle: product.title },
      update: { productHandle: product.handle, productTitle: product.title },
    });
  }

  let published: Awaited<ReturnType<typeof publishSaved>> | null = null;
  if (req.publicar) {
    published = await publishSaved({
      pageId: page.id,
      title: page.title,
      handle: page.handle,
      pageType,
      showChrome: page.showChrome,
      productContentAbove: page.productContentAbove,
      bareLayout: page.bareLayout,
      remFromTheme: page.remFromTheme,
      doc,
      versionId: version.id,
      storeIds: [store.id],
      // The API key holder publishes to the store it named, as the editor
      // publishes to the store it was opened from: no "other production
      // store" gate, because there is no other store in the request.
      currentShop: store.domain,
      confirmedOthers: false,
    });
  } else if (product) {
    // A draft of a page that is ALREADY live as a product template: the link
    // applies at once, as in the editor.
    await applyLinkNow(page.id, store.id, product.id, true).catch(() => undefined);
  }

  const deployment = await db.deployment.findUnique({ where: { pageId_storeId: { pageId: page.id, storeId: store.id } } });
  const live = Boolean(deployment?.isPublished);
  const host = await publicHost(store);
  const path =
    pageType === 'product'
      ? product
        ? `/products/${product.handle}`
        : null
      : `/pages/${page.handle}`;
  const url = path ? `https://${host}${path}` : null;
  const liveAsProduct = deployment ? deploymentKind(deployment.shopifyGid) === 'product' : pageType === 'product';

  const body: Record<string, unknown> = {
    ok: published ? published.ok : true,
    id: page.id,
    nome: page.title,
    criada: !existing,
    publicada: live,
    url: live ? url : null,
    url_quando_publicada: live ? undefined : url,
    tipo: liveAsProduct ? 'produto' : 'normal',
    loja: store.domain,
    versao: version.id,
    bloco: plan.bloco,
    rodape: plan.rodape,
    produto: plan.produto,
    tamanho_kb: plan.tamanho_kb,
    mensagem: [published?.message ?? (existing ? 'Página atualizada (rascunho).' : 'Página criada (rascunho).'), ...notes].join(' '),
  };
  if (published && !published.ok) {
    return {
      ok: true,
      value: {
        // The page IS saved (and linked); what failed is the store. The id
        // comes back so a retry with the same `nome` hits the same page.
        status: 502,
        body: { ...body, ok: false, erro: { codigo: 'publicacao_falhou', mensagem: published.message } },
      },
    };
  }
  return { ok: true, value: { status: existing ? 200 : 201, body } };
}

/** What GET /api/v1/paginas answers about one page. */
export async function describePage(page: Page): Promise<Record<string, unknown>> {
  const [deployments, links] = await Promise.all([
    db.deployment.findMany({ where: { pageId: page.id }, include: { store: true } }),
    db.productLink.findMany({ where: { pageId: page.id }, include: { store: true } }),
  ]);
  return {
    id: page.id,
    nome: page.title,
    tipo: page.pageType === 'product' ? 'produto' : 'normal',
    atualizada_em: page.updatedAt.toISOString(),
    lojas: deployments.map((d) => ({
      loja: d.store.domain,
      publicada: d.isPublished,
      urls:
        deploymentKind(d.shopifyGid) === 'product'
          ? links.filter((l) => l.storeId === d.storeId).map((l) => `https://${d.store.domain}/products/${l.productHandle}`)
          : [`https://${d.store.domain}/pages/${page.handle}`],
    })),
    produtos: links.map((l) => ({ loja: l.store.domain, id: l.productGid.split('/').pop(), handle: l.productHandle, nome: l.productTitle })),
  };
}
