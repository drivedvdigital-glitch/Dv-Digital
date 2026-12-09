import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ShopifyClient } from '../src/client.ts';
import { findProduct, swapProductHandles } from '../src/products.ts';

/** A store with products by id → handle; handles unique, like Shopify's. */
function fakeStore(initial: Record<string, string>, failOn?: (id: string, handle: string, n: number) => boolean) {
  const handles = { ...initial };
  const writes: Array<[string, string]> = [];
  const client = {
    domain: 'loja.myshopify.com',
    async graphql(query: string, variables: Record<string, any>) {
      if (/DvflyProductHandle\(/.test(query)) {
        const h = handles[variables.id];
        return { product: h ? { handle: h } : null };
      }
      if (/DvflyProductHandleSet/.test(query)) {
        const { id, handle, redirectNewHandle } = variables.product;
        assert.equal(redirectNewHandle, false);
        if (failOn?.(id, handle, writes.length)) return { productUpdate: { product: null, userErrors: [{ message: 'falha simulada' }] } };
        if (Object.entries(handles).some(([other, h]) => other !== id && h === handle)) {
          return { productUpdate: { product: null, userErrors: [{ field: ['handle'], message: 'Handle has already been taken' }] } };
        }
        handles[id] = handle;
        writes.push([id, handle]);
        return { productUpdate: { product: { id, handle }, userErrors: [] } };
      }
      throw new Error(query.slice(0, 40));
    },
  } as unknown as ShopifyClient;
  return { client, handles, writes };
}

describe('swapProductHandles', () => {
  it('swaps the two URLs through a temporary handle', async () => {
    const { client, handles, writes } = fakeStore({ e: 'cinta-led', w: 'cinta-led-2', x: 'outro' });
    await swapProductHandles(client, { id: 'e', handle: 'cinta-led' }, { id: 'w', handle: 'cinta-led-2' });
    assert.deepEqual(handles, { e: 'cinta-led-2', w: 'cinta-led', x: 'outro' });
    assert.equal(writes.length, 3);
    assert.match(writes[0][1], /^cinta-led-dvfly-troca-/);
  });

  it('a failure in the middle is undone: both products end where they started', async () => {
    const { client, handles } = fakeStore({ e: 'cinta-led', w: 'cinta-led-2' }, (id, _h, n) => n === 2 && id === 'e');
    await assert.rejects(
      swapProductHandles(client, { id: 'e', handle: 'cinta-led' }, { id: 'w', handle: 'cinta-led-2' }),
      /foi desfeita/,
    );
    assert.deepEqual(handles, { e: 'cinta-led', w: 'cinta-led-2' });
  });

  it('refuses before writing anything when a handle is not what was expected', async () => {
    const { client, writes } = fakeStore({ e: 'cinta-led-novo', w: 'cinta-led-2' });
    await assert.rejects(
      swapProductHandles(client, { id: 'e', handle: 'cinta-led' }, { id: 'w', handle: 'cinta-led-2' }),
      /Nada foi trocado/,
    );
    assert.equal(writes.length, 0);
  });
});

describe('findProduct', () => {
  const node = (id: string, handle: string, title: string) => ({ id: `gid://shopify/Product/${id}`, handle, title, templateSuffix: null, featuredMedia: null });
  const catalog = [node('1', 'maleta-viaje', 'Mochila de viaje'), node('2', 'pistola-pintura', 'Pistola'), node('3', 'pistola-2', 'Pistola')];
  const calls: string[] = [];
  const client = {
    domain: 'loja.myshopify.com',
    async graphql(query: string, variables: Record<string, any>) {
      const name = /query (\w+)/.exec(query)![1];
      calls.push(name);
      if (name === 'DvflyProductById') return { product: catalog.find((p) => p.id === variables.id) ?? null };
      if (name === 'DvflyProductByHandle') return { productByIdentifier: catalog.find((p) => p.handle === variables.handle) ?? null };
      if (name === 'DvflyProductByTitle') {
        const t = /title:"(.*)"/.exec(variables.query)![1].toLowerCase();
        return { products: { nodes: catalog.filter((p) => p.title.toLowerCase().includes(t)) } };
      }
      throw new Error(name);
    },
  } as unknown as ShopifyClient;

  it('takes the numeric id the admin shows, the gid, the handle and the exact title', async () => {
    assert.equal((await findProduct(client, '1') as any).found.handle, 'maleta-viaje');
    assert.equal((await findProduct(client, 'gid://shopify/Product/2') as any).found.handle, 'pistola-pintura');
    assert.equal((await findProduct(client, 'maleta-viaje') as any).found.title, 'Mochila de viaje');
    assert.equal((await findProduct(client, 'mochila de VIAJE') as any).found.handle, 'maleta-viaje');
  });

  it('an id that does not exist is missing — never a title search', async () => {
    calls.length = 0;
    assert.deepEqual(await findProduct(client, '999'), { missing: true });
    assert.deepEqual(calls, ['DvflyProductById']);
  });

  it('two products with the same title are reported, not picked between', async () => {
    const result = await findProduct(client, 'Pistola');
    assert.ok('ambiguous' in result);
    assert.equal((result as any).ambiguous.length, 2);
  });
});
