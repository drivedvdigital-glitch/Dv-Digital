/**
 * Publishing a page that was just saved — the one implementation the editor's
 * "Publicar" button and the integration API (`/api/v1/paginas`) both call.
 *
 * Moved out of the editor route unchanged when the API arrived: two copies of
 * this logic would drift, and the day they did a page published by script
 * would not be the page the editor publishes (the A/B hold, the retirement of
 * the other kind, the Shopify size ceilings all live here).
 */
import { compile, toFragment, type Doc } from './compiler.server.ts';
import { LIQUID_OPEN, stripLiquidMarkers } from '../../../packages/compiler/src/liquid.ts';
import { PAGE_BODY_LIMIT_BYTES, SOLO_SUFFIX, TEMPLATE_LIMIT_BYTES } from './shared.ts';
import { db } from './db.server.ts';
import { adoptEntryPage, liveEntriesAmong } from './ab.server.ts';
import { deploymentKind, kindLabel, otherKindDeployments, retireOtherKind } from './publish.server.ts';
import { readThemeStyle, storeForThemeStyle } from './theme-style.server.ts';
import {
  clientForStore,
  deployPage,
  deployProductPage,
  ProductionNotAllowedError,
  productSuffix,
  storeUnusableReason,
  toStore,
} from './shopify.server.ts';

export interface PublishInput {
  pageId: string;
  title: string;
  handle: string;
  pageType: 'regular' | 'product';
  showChrome: boolean;
  productContentAbove: boolean;
  bareLayout: boolean;
  remFromTheme: boolean;
  doc: Doc;
  /** The version the save just recorded; the deployments point at it. */
  versionId: string;
  storeIds: string[];
  /** The store whose admin (or API key holder) asked: never gated as "another production store". */
  currentShop: string;
  /** "Publicar em" ticked for production stores other than `currentShop`. */
  confirmedOthers: boolean;
}

export interface PublishOutcome {
  ok: boolean;
  saved: boolean;
  message: string;
  urls?: string[];
  needsProductionConfirm?: boolean;
}

export async function publishSaved(input: PublishInput): Promise<PublishOutcome> {
  const { pageId, title, handle, pageType, showChrome, productContentAbove, bareLayout, remFromTheme, doc, versionId, storeIds } = input;
  const currentShop = input.currentShop;
  if (storeIds.length === 0) {
    return { ok: false, message: 'Escolha ao menos uma loja.', saved: true };
  }
  const rows = await db.store.findMany({ where: { id: { in: storeIds } } });
  const unreachable = rows.map((r) => [r.label, storeUnusableReason(r)] as const).filter(([, why]) => why);
  if (unreachable.length > 0) {
    return { ok: false, message: `Sem acesso a ${unreachable.map(([l, why]) => `${l} (${why})`).join('; ')}.`, saved: true };
  }
  // The `rem` base of pasted HTML: the browser's 16px unless the page asks
  // for the theme's root, read from the store this editor was opened in —
  // the same store whose theme the canvas rendered against, so what was
  // approved there is what ships (I1). (Every store the page goes to gets
  // the same bytes; a page is designed once, not once per store.)
  const rootPx = remFromTheme
    ? (await readThemeStyle((await storeForThemeStyle(currentShop))?.domain)).rootPx
    : undefined;
  const compiled = compile(doc, { rootPx });
  const fragment = toFragment(compiled);
  const confirmouOutras = input.confirmedOthers;

  // The ceilings are Shopify's, not ours: the page body column (64 KB) on the
  // regular track, the theme section file (256 KB) for a product page.
  // Refusing here, with the number, beats a cryptic API error — and comes
  // before anything on the stores is touched.
  const fragmentBytes = Buffer.byteLength(fragment, 'utf8');
  const limit = pageType === 'product' ? TEMPLATE_LIMIT_BYTES : Math.min(PAGE_BODY_LIMIT_BYTES, TEMPLATE_LIMIT_BYTES);
  if (fragmentBytes > limit) {
    return {
      ok: false,
      saved: true,
      message:
        `A página compilada tem ${(fragmentBytes / 1024).toFixed(1)} KB e o limite da Shopify para ` +
        (pageType === 'product' ? 'um arquivo de seção do tema' : 'o corpo de uma página') +
        ` é ${(limit / 1024).toFixed(0)} KB. Reduza blocos de HTML colado ou divida a página.`,
    };
  }

  // A page that was live as the other kind (type changed after publishing)
  // is taken down as that kind first; publishing over it would strand it.
  // Taking something off a production store is as deliberate as publishing
  // to one, so the confirmation covers both before anything happens.
  //
  // The store you OPENED the app from is not one of them. Publishing into the
  // store whose admin you are standing in is the normal act, it is what the
  // button says it does, and "Despublicar" undoes it. Asking to confirm it
  // every time taught the only lesson a confirmation must never teach: tick it
  // without reading. What deserves the gate is the other store — the one you
  // are not looking at, in another country, that a stray click would change.
  const retiring = await otherKindDeployments(pageId, pageType);
  const production = [...rows, ...retiring.map((d) => d.store)].filter(
    (s, i, all) => s.isProduction && s.domain !== currentShop && all.findIndex((x) => x.id === s.id) === i,
  );
  if (production.length > 0 && !confirmouOutras) {
    return { ok: false, saved: true, message: new ProductionNotAllowedError(production.map(toStore)).message, needsProductionConfirm: true };
  }
  // Passada a regra desta tela, o deploy ESTÁ autorizado — e é preciso dizer
  // isso à biblioteca.
  //
  // `deployPage` tem um portão próprio, e ele conta TODA loja de produção,
  // inclusive aquela cujo admin você está usando. Enquanto a loja nova estava
  // (por defeito) marcada como "não produção", os dois portões concordavam por
  // acidente; consertar a marca acordou o de baixo, e publicar na própria loja
  // passou a ser recusado com uma mensagem escrita para quem chama a
  // biblioteca por script ("Passe allowProduction: true"). A política mora
  // aqui, numa regra só; lá embaixo fica a trava que protege os outros
  // chamadores, e esta tela responde por ela.
  const allowProduction = true;
  const retired = await retireOtherKind(pageId, pageType);
  if (retired.failed.length > 0) {
    return {
      ok: false,
      saved: true,
      message: `Antes de publicar como ${kindLabel(pageType)}, não consegui tirar do ar a versão anterior em ${retired.failed.join('; ')}.`,
    };
  }
  // Said in the result: a store not in this publish lost its old version too.
  const retiredNote =
    retired.retired.length > 0
      ? ` Tirada do ar como ${kindLabel(pageType === 'product' ? 'regular' : 'product')} em: ${retired.retired.join(', ')}.`
      : '';

  if (pageType === 'product') {
    return publishProductPage({ pageId, title, fragment, headHints: compiled.headHints, bytes: fragmentBytes, rows, versionId: versionId, productContentAbove, showChrome, bareLayout, allowProduction, retiredNote });
  }

  // Each store's page from the last publish, so a renamed handle updates the
  // SAME live page (Shopify adds the redirect) instead of creating a twin.
  const previous = await db.deployment.findMany({ where: { pageId }, include: { store: true } });
  const existingIds = Object.fromEntries(
    previous.filter((d) => deploymentKind(d.shopifyGid) === 'regular').map((d) => [d.store.domain, d.shopifyGid]),
  );

  try {
    const result = await deployPage(
      rows.map(toStore),
      {
        title,
        handle,
        // Shopify never runs Liquid in a Page body: the body is the
        // Liquid-free copy, and a page WITH Liquid renders from its own
        // template instead (`liquidPage` below).
        body: stripLiquidMarkers(fragment),
        // "Mostrar cabeçalho e rodapé" off binds the page to the D&VFly
        // chrome-less template; on returns it to the theme's default.
        templateSuffix: showChrome ? null : SOLO_SUFFIX,
      },
      {
        publish: true,
        allowProduction,
        bindSoloTemplate: !showChrome,
        existingIds,
        clientFor: clientForStore,
        liquidPage: { pageId, title, fragment, chrome: showChrome },
      },
    );

    for (const target of result.succeeded) {
      const row = rows.find((r) => r.domain === target.store.domain)!;
      await db.deployment.upsert({
        where: { pageId_storeId: { pageId, storeId: row.id } },
        create: {
          pageId,
          storeId: row.id,
          versionId: versionId,
          shopifyGid: target.page!.id,
          isPublished: true,
          bytes: fragmentBytes,
        },
        update: {
          versionId: versionId,
          shopifyGid: target.page!.id,
          isPublished: true,
          publishedAt: new Date(),
          bytes: fragmentBytes,
        },
      });
    }

    const failed = result.failed;
    return {
      ok: failed.length === 0,
      saved: true,
      message:
        (failed.length === 0
          ? `Publicado em ${result.succeeded.length} loja(s).`
          : `${result.succeeded.length} ok, ${failed.length} com erro: ${failed
              .map((f) => `${f.store.label} — ${f.error}`)
              .join('; ')}`) +
        retiredNote +
        (fragment.includes(LIQUID_OPEN) && result.succeeded.length > 0
          ? ' O Liquid dos blocos HTML roda na loja (a página usa um modelo próprio do D&VFly no tema).'
          : ''),
      urls: result.succeeded.map((t) => `https://${t.store.domain}/pages/${t.page!.handle}`),
    };
  } catch (error) {
    if (error instanceof ProductionNotAllowedError) {
      return { ok: false, saved: true, message: error.message, needsProductionConfirm: true };
    }
    throw error;
  }
}

/**
 * A product page goes into each store's theme as a template + section, and
 * every linked product on that store is pointed at it. The section is a
 * Liquid file, so the 256 KB theme-file ceiling is the one that applies.
 */
async function publishProductPage(input: {
  pageId: string;
  title: string;
  fragment: string;
  /** The hero preload, for the head of the page's own bare layout. */
  headHints: string;
  bytes: number;
  rows: Awaited<ReturnType<typeof db.store.findMany>>;
  versionId: string;
  productContentAbove: boolean;
  showChrome: boolean;
  bareLayout: boolean;
  allowProduction: boolean;
  retiredNote: string;
}) {
  const links = await db.productLink.findMany({ where: { pageId: input.pageId }, include: { store: true } });
  // A product that is the entry URL of a live A/B test stays in the test.
  const held = await liveEntriesAmong(links);
  const isHeld = (l: { storeId: string; productGid: string }) =>
    held.some((t) => t.storeId === l.storeId && t.entryProductGid === l.productGid);
  const productsByDomain: Record<string, string[]> = {};
  for (const link of links) if (!isHeld(link)) (productsByDomain[link.store.domain] ??= []).push(link.productGid);

  try {
    const result = await deployProductPage(
      input.rows.map(toStore),
      {
        pageId: input.pageId,
        title: input.title,
        fragment: input.fragment,
        contentAbove: input.productContentAbove,
        chrome: input.showChrome,
        bare: input.bareLayout,
        headHints: input.headHints,
        productsByDomain,
      },
      { allowProduction: input.allowProduction, clientFor: clientForStore },
    );
    // The held entries now show this page as their own (version A).
    const heldNotes: string[] = [];
    for (const test of held) {
      if (!result.succeeded.some((t) => t.store.domain === test.store.domain)) continue;
      try {
        await adoptEntryPage(test, productSuffix(input.pageId));
        heldNotes.push(`"${test.entryTitle}" está no Teste A | B "${test.name}" e continua nele (esta página é o que ele mostra como ele mesmo)`);
      } catch (error) {
        heldNotes.push(`"${test.entryTitle}" (Teste A | B "${test.name}"): ${error instanceof Error ? error.message : error}`);
      }
    }
    for (const target of result.succeeded) {
      const row = input.rows.find((r) => r.domain === target.store.domain)!;
      await db.deployment.upsert({
        where: { pageId_storeId: { pageId: input.pageId, storeId: row.id } },
        create: {
          pageId: input.pageId,
          storeId: row.id,
          versionId: input.versionId,
          shopifyGid: `template:product.${target.suffix}`,
          isPublished: true,
          bytes: input.bytes,
        },
        update: {
          versionId: input.versionId,
          shopifyGid: `template:product.${target.suffix}`,
          isPublished: true,
          publishedAt: new Date(),
          bytes: input.bytes,
        },
      });
    }
    const unbound = result.succeeded
      .filter((t) => (t.bound ?? 0) === 0 && (t.failedProducts?.length ?? 0) === 0)
      .filter((t) => !held.some((h) => h.store.domain === t.store.domain))
      .map((t) => t.store.label);
    const bound = result.succeeded.reduce((n, t) => n + (t.bound ?? 0), 0);
    // A product that refused the template (deleted or archived since it was
    // linked) is named by title, with the fix: unlink it.
    const titleOf = (domain: string, id: string) =>
      links.find((l) => l.store.domain === domain && l.productGid === id)?.productTitle ?? id;
    const refused = result.succeeded.flatMap((t) =>
      (t.failedProducts ?? []).map((f) => `"${titleOf(t.store.domain, f.id)}" em ${t.store.label}`),
    );
    const failed = result.failed;
    const summary =
      `Modelo de produto publicado em ${result.succeeded.length} loja(s), aplicado a ${bound} produto(s).` +
      (unbound.length > 0
        ? ` Em ${unbound.join(', ')} nenhum produto está vinculado ainda — vincule em Configurações da página → Produtos vinculados.`
        : '') +
      (refused.length > 0
        ? ` Não aceitou o modelo: ${refused.join('; ')} — o produto pode ter sido excluído ou arquivado; desvincule em Configurações da página → Produtos vinculados.`
        : '') +
      (heldNotes.length > 0 ? ` ${heldNotes.join('; ')}.` : '');
    return {
      ok: failed.length === 0 && refused.length === 0,
      saved: true,
      message:
        (failed.length === 0
          ? summary
          : `${summary} ${failed.length} com erro: ${failed.map((f) => `${f.store.label} — ${f.error}`).join('; ')}`) +
        input.retiredNote,
      urls: result.succeeded.flatMap((t) =>
        links
          .filter((l) => l.store.domain === t.store.domain && !t.failedProducts?.some((f) => f.id === l.productGid))
          .map((l) => `https://${t.store.domain}/products/${l.productHandle}`),
      ),
    };
  } catch (error) {
    if (error instanceof ProductionNotAllowedError) {
      return { ok: false, saved: true, message: error.message, needsProductionConfirm: true };
    }
    throw error;
  }
}

