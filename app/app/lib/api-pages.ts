/**
 * The integration API's pure half (`/api/v1/paginas`, docs/API.md): reading
 * the request and turning a template page into the page asked for.
 *
 * No server imports on purpose — every rule here is tested without a database
 * or a store (app/tests/api-pages.test.ts). The route does the I/O around it.
 *
 * Field names are Portuguese because they are the CONTRACT a script on the
 * other side types (`nome`, `rodape`, `publicar`), the same words the screens
 * use; identifiers in this file stay English like the rest of the code.
 */
import { BLOCK_LABELS, type DocNode, type DocTree } from './doc-ops.ts';

/** Raw HTML accepted per request. Shopify's own ceilings (64 KB page body, 256 KB section) are checked at publish. */
export const MAX_HTML_BYTES = 1024 * 1024;
/** The whole JSON body: the HTML plus the fields, with room for escaping. */
export const MAX_BODY_BYTES = 3 * 1024 * 1024;

export interface ApiPageRequest {
  /** The page to copy: its id, or its title as the page list shows it. */
  template: string;
  /** Title of the new page; also the upsert key (per store). */
  nome: string;
  html?: string;
  /** Where to fetch the HTML from instead (https only). */
  htmlUrl?: string;
  /** Which HTML block receives `html`: the Nth HTML block (1 = first), or a block's name. */
  bloco: number | string;
  /** Name (or part of it) of the footer block to show; the other footers are hidden. */
  rodape?: string;
  /** Product to link: numeric id, gid, handle or exact title. */
  produto?: string;
  publicar: boolean;
  /** Store domain (`x` or `x.myshopify.com`) or its name in the app. Optional with one store. */
  loja?: string;
  /** Handle for a regular page (`/pages/<url>`); defaults to one made from `nome`. */
  url?: string;
  /** Check everything, write nothing. */
  simular: boolean;
  /** The product is linked to another page: move it to this one instead of refusing. */
  substituirVinculo: boolean;
}

export interface ApiProblem {
  status: number;
  code: string;
  message: string;
  field?: string;
  /** Extra data for the caller (the options it could have meant, etc.). */
  details?: Record<string, unknown>;
}

export const problem = (
  status: number,
  code: string,
  message: string,
  extra: { field?: string; details?: Record<string, unknown> } = {},
): ApiProblem => ({ status, code, message, ...extra });

const KNOWN = new Set([
  'template',
  'nome',
  'html',
  'html_url',
  'bloco',
  'rodape',
  'produto',
  'publicar',
  'loja',
  'url',
  'simular',
  'substituir_vinculo',
]);

/**
 * Validates the JSON body. Strict on purpose: an unknown field is an error,
 * because a typo (`rodapé`, `publish`) silently ignored becomes a page that is
 * wrong in a way nobody asked for — and is found by a customer.
 */
export function parseApiRequest(body: unknown): { ok: true; value: ApiPageRequest } | { ok: false; problem: ApiProblem } {
  const bad = (field: string, message: string) => ({ ok: false as const, problem: problem(400, 'campo_invalido', message, { field }) });
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, problem: problem(400, 'json_invalido', 'O corpo tem que ser um objeto JSON.') };
  }
  const b = body as Record<string, unknown>;
  const unknown = Object.keys(b).filter((k) => !KNOWN.has(k));
  if (unknown.length > 0) {
    return {
      ok: false,
      problem: problem(400, 'campo_desconhecido', `Campo(s) que a API não conhece: ${unknown.join(', ')}. Campos aceitos: ${[...KNOWN].join(', ')}.`, {
        field: unknown[0],
      }),
    };
  }
  const str = (k: string, max: number): string | undefined | false => {
    const v = b[k];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string') return false;
    const t = v.trim();
    if (!t || t.length > max) return false;
    return t;
  };
  const bool = (k: string): boolean | undefined | null => {
    const v = b[k];
    if (v === undefined || v === null) return undefined;
    return typeof v === 'boolean' ? v : null;
  };

  const template = str('template', 255);
  if (!template) return bad('template', 'Informe "template": o id ou o nome da página a copiar.');
  const nome = str('nome', 255);
  if (!nome) return bad('nome', 'Informe "nome": o nome da página nova (até 255 caracteres, limite da Shopify).');

  let html: string | undefined;
  if (b.html !== undefined && b.html !== null) {
    if (typeof b.html !== 'string' || !b.html.trim()) return bad('html', '"html" tem que ser um texto com o HTML da LP.');
    if (Buffer.byteLength(b.html, 'utf8') > MAX_HTML_BYTES) {
      return { ok: false, problem: problem(413, 'html_grande_demais', `"html" passa de ${MAX_HTML_BYTES / 1024} KB.`, { field: 'html' }) };
    }
    html = b.html;
  }
  const htmlUrl = str('html_url', 2048);
  if (htmlUrl === false) return bad('html_url', '"html_url" tem que ser um endereço https.');
  if (htmlUrl !== undefined) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(htmlUrl);
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.protocol !== 'https:') return bad('html_url', '"html_url" tem que ser um endereço https://.');
  }
  if (html !== undefined && htmlUrl !== undefined) return bad('html', 'Mande "html" OU "html_url", não os dois.');
  if (html === undefined && htmlUrl === undefined) return bad('html', 'Mande o HTML da LP em "html" (ou um link para ele em "html_url").');

  let bloco: number | string = 2;
  if (b.bloco !== undefined && b.bloco !== null) {
    if (typeof b.bloco === 'number' && Number.isInteger(b.bloco) && b.bloco >= 1) bloco = b.bloco;
    else if (typeof b.bloco === 'string' && b.bloco.trim()) bloco = /^\d+$/.test(b.bloco.trim()) ? Number(b.bloco.trim()) : b.bloco.trim();
    else return bad('bloco', '"bloco" é o número do bloco HTML (1 = o primeiro, padrão 2) ou o nome dele na Estrutura.');
  }

  const rodape = str('rodape', 120);
  if (rodape === false) return bad('rodape', '"rodape" é o nome do rodapé a manter (ex.: "white" ou "saude").');

  let produto: string | undefined;
  if (b.produto !== undefined && b.produto !== null) {
    if (typeof b.produto === 'number' && Number.isInteger(b.produto) && b.produto > 0) produto = String(b.produto);
    else if (typeof b.produto === 'string' && b.produto.trim()) produto = b.produto.trim();
    else return bad('produto', '"produto" é o ID do produto na Shopify (o número da URL do admin), o handle ou o nome exato.');
  }

  const publicar = bool('publicar');
  if (publicar === null) return bad('publicar', '"publicar" é true ou false (sem aspas).');
  const simular = bool('simular');
  if (simular === null) return bad('simular', '"simular" é true ou false (sem aspas).');
  const substituir = bool('substituir_vinculo');
  if (substituir === null) return bad('substituir_vinculo', '"substituir_vinculo" é true ou false (sem aspas).');

  const loja = str('loja', 255);
  if (loja === false) return bad('loja', '"loja" é o domínio da loja (ex.: minha-loja.myshopify.com) ou o nome dela no app.');
  const url = str('url', 255);
  if (url === false || (url !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(url))) {
    return bad('url', '"url" é o final do endereço da página: letras minúsculas, números e hífen (ex.: 529-co-w-set).');
  }

  return {
    ok: true,
    value: {
      template,
      nome,
      html,
      htmlUrl,
      bloco,
      rodape: rodape || undefined,
      produto,
      publicar: publicar ?? false,
      loja: loja || undefined,
      url: url || undefined,
      simular: simular ?? false,
      substituirVinculo: substituir ?? false,
    },
  };
}

/** Case, accents and spacing never decide a match: "Rodapé  Saúde" = "rodape saude". */
export function normalizeName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** The name the Estrutura panel shows for a block: the one given by renaming, else the type's label. */
export function blockName(node: DocNode): string {
  const given = typeof node.props?.name === 'string' ? node.props.name.trim() : '';
  return given || BLOCK_LABELS[node.type] || node.type;
}

/** Every block, in the order the Estrutura panel lists them (depth first). */
export function walk(nodes: DocNode[], out: DocNode[] = []): DocNode[] {
  for (const node of nodes) {
    out.push(node);
    if (node.children) walk(node.children, out);
  }
  return out;
}

const isFooter = (node: DocNode) => /rodape|footer/.test(normalizeName(blockName(node)));

export interface FillResult {
  doc: DocTree;
  /** What was done, in words: the response repeats it so a wrong guess is visible. */
  filled: { position: number; name: string };
  footer: { shown: string; hidden: string[] } | null;
}

/**
 * The template's document with the LP in the chosen HTML block and only the
 * chosen footer visible. The template itself is never touched (deep copy).
 *
 * Footers are found by NAME — blocks whose name contains "rodapé" or "footer"
 * (rename them in Estrutura: "Rodapé white", "Rodapé saúde"). Content is never
 * guessed from: a footer's HTML need not contain the word that names it.
 */
export function fillTemplate(
  template: DocTree,
  input: { html: string; bloco: number | string; rodape?: string },
): { ok: true; value: FillResult } | { ok: false; problem: ApiProblem } {
  const doc = JSON.parse(JSON.stringify(template)) as DocTree;
  const all = walk(doc.root);
  const htmlBlocks = all.filter((n) => n.type === 'html');
  const listing = htmlBlocks.map((n, i) => `${i + 1} = "${blockName(n)}"`);

  let target: DocNode | undefined;
  if (typeof input.bloco === 'number') {
    target = htmlBlocks[input.bloco - 1];
  } else {
    const wanted = normalizeName(input.bloco);
    const named = htmlBlocks.filter((n) => normalizeName(blockName(n)) === wanted);
    if (named.length > 1) {
      return {
        ok: false,
        problem: problem(409, 'bloco_ambiguo', `O modelo tem ${named.length} blocos HTML chamados "${input.bloco}". Renomeie um deles na Estrutura ou mande o número.`, {
          field: 'bloco',
          details: { blocos_html: listing },
        }),
      };
    }
    target = named[0];
  }
  if (!target) {
    return {
      ok: false,
      problem: problem(
        422,
        'bloco_nao_encontrado',
        htmlBlocks.length === 0
          ? 'O modelo não tem nenhum bloco HTML para receber o conteúdo.'
          : `O modelo não tem o bloco HTML "${input.bloco}". Blocos HTML dele: ${listing.join(', ')}.`,
        { field: 'bloco', details: { blocos_html: listing } },
      ),
    };
  }
  target.props = { ...target.props, html: input.html };
  // The LP block itself is shown even if the template kept it hidden.
  delete target.hidden;

  let footer: FillResult['footer'] = null;
  if (input.rodape) {
    const footers = all.filter((n) => n !== target && isFooter(n));
    const names = footers.map(blockName);
    if (footers.length === 0) {
      return {
        ok: false,
        problem: problem(
          422,
          'rodape_sem_blocos',
          'O modelo não tem bloco de rodapé com nome. Na Estrutura do modelo, renomeie cada rodapé com a palavra "Rodapé" (ex.: "Rodapé white" e "Rodapé saúde") — é pelo nome que a API sabe qual é qual.',
          { field: 'rodape' },
        ),
      };
    }
    const wanted = normalizeName(input.rodape);
    const chosen = footers.filter((n) => normalizeName(blockName(n)).includes(wanted));
    if (chosen.length !== 1) {
      return {
        ok: false,
        problem: problem(
          chosen.length === 0 ? 422 : 409,
          chosen.length === 0 ? 'rodape_nao_encontrado' : 'rodape_ambiguo',
          chosen.length === 0
            ? `Nenhum rodapé do modelo tem "${input.rodape}" no nome. Rodapés dele: ${names.map((n) => `"${n}"`).join(', ')}.`
            : `Mais de um rodapé tem "${input.rodape}" no nome: ${chosen.map((n) => `"${blockName(n)}"`).join(', ')}. Use um nome mais completo.`,
          { field: 'rodape', details: { rodapes: names } },
        ),
      };
    }
    for (const node of footers) {
      if (node === chosen[0]) delete node.hidden;
      else node.hidden = true;
    }
    footer = { shown: blockName(chosen[0]), hidden: footers.filter((n) => n !== chosen[0]).map(blockName) };
  }

  return {
    ok: true,
    value: { doc, filled: { position: htmlBlocks.indexOf(target) + 1, name: blockName(target) }, footer },
  };
}

/** A page handle from a name: "529-CO-W-set" → "529-co-w-set". */
export function slugify(text: string): string {
  const slug = normalizeName(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 200);
  return slug || 'pagina';
}

/**
 * Requests per minute, all callers together. In memory and per process, like
 * the other brakes: it is protection against a runaway loop on the caller's
 * side (a script that retries forever), not accounting.
 */
export class RateWindow {
  private hits: number[] = [];
  private readonly max: number;
  private readonly windowMs: number;
  constructor(max: number, windowMs: number = 60_000) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** Milliseconds to wait, or 0 when this request may go (and is counted). */
  take(now: number = Date.now()): number {
    this.hits = this.hits.filter((t) => now - t < this.windowMs);
    if (this.hits.length >= this.max) return this.windowMs - (now - this.hits[0]);
    this.hits.push(now);
    return 0;
  }
}

/**
 * Private, loopback and link-local addresses: what `html_url` must never
 * reach. The API key holder is trusted, but a key that leaks must not turn
 * the server into a way to read the machine's own network.
 */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(v4);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80');
}
