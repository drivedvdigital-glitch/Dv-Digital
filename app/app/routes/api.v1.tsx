import type { LoaderFunctionArgs } from 'react-router';

import { apiGate } from '../lib/api-auth.server.ts';
import { db } from '../lib/db.server.ts';
import { storeUnusableReason } from '../lib/shopify.server.ts';

/**
 * GET /api/v1 — "is my key right, and which stores can I name?" The first
 * call any integration makes: it proves the key and lists the `loja` values
 * the other routes accept, with the reason a store cannot be used, if any.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const refused = apiGate(request);
  if (refused) return refused;
  const stores = await db.store.findMany({ where: { uninstalledAt: null }, orderBy: { createdAt: 'asc' } });
  return Response.json(
    {
      ok: true,
      api: 'dvfly',
      versao: 1,
      lojas: stores.map((s) => ({ dominio: s.domain, nome: s.label, producao: s.isProduction, sem_acesso: storeUnusableReason(s) })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
