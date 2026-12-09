/**
 * The door of the integration API (`/api/v1`, docs/API.md).
 *
 * The one family of routes besides webhooks that does not stand behind a
 * Shopify ID token — by design: its caller is a script on the operator's own
 * machine, which has no admin session to take a token from. What stands in
 * its place:
 *
 * 1. **No key configured, no API.** `DVFLY_API_KEY` empty = 404 for every
 *    path, the same answer as a route that does not exist. Turning the API on
 *    is a decision taken on the server, never a default.
 * 2. **A long key.** Under 32 characters the server refuses to use it (and
 *    says so in /healthz): this key publishes to production stores.
 * 3. **Wrong keys are counted per address**: 10 wrong in a row and that
 *    address waits 15 minutes. A right key clears its count.
 * 4. **A ceiling on requests** (60 per minute, every caller together): a
 *    retry loop gone wrong on the other side must not hammer the stores.
 *
 * The key travels in a header (`Authorization: Bearer …` or `X-Api-Key`),
 * never in the URL — Caddy's access log writes URLs down.
 */
import { AttemptLimiter, keyMatches, waitLabel } from './access.ts';
import { problem, RateWindow, type ApiProblem } from './api-pages.ts';
import { config } from './config.server.ts';

export const API_KEY_MIN_LENGTH = 32;

/** Why the configured key cannot be used, or null when it can (or none is set). */
export function apiKeyProblem(): string | null {
  if (!config.apiKey) return null;
  if (config.apiKey.length < API_KEY_MIN_LENGTH) {
    return `DVFLY_API_KEY tem ${config.apiKey.length} caracteres; o mínimo é ${API_KEY_MIN_LENGTH}. Gere uma com npm run gerar-chave-api.`;
  }
  return null;
}

/** Is the API answering at all? For /healthz. */
export const apiEnabled = (): boolean => Boolean(config.apiKey) && apiKeyProblem() === null;

const wrongKeys = new AttemptLimiter(10, 15 * 60 * 1000);
const perMinute = new RateWindow(60);

/** The caller's address as the proxy saw it; "local" when called on the machine itself. */
export function callerAddress(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
}

function presentedKey(request: Request): string {
  const auth = request.headers.get('authorization') ?? '';
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (bearer) return bearer[1].trim();
  return (request.headers.get('x-api-key') ?? '').trim();
}

export function problemResponse(p: ApiProblem, headers: Record<string, string> = {}): Response {
  return Response.json(
    { ok: false, erro: { codigo: p.code, mensagem: p.message, ...(p.field ? { campo: p.field } : {}), ...(p.details ?? {}) } },
    { status: p.status, headers: { 'Cache-Control': 'no-store', ...headers } },
  );
}

/**
 * Null when the request may go on; otherwise the answer to send. Every API
 * route calls this first, before reading the body.
 */
export function apiGate(request: Request): Response | null {
  if (!config.apiKey) return new Response('Not Found', { status: 404 });
  const misconfigured = apiKeyProblem();
  if (misconfigured) {
    console.warn(`[dvfly] api: recusada — ${misconfigured}`);
    return problemResponse(problem(503, 'api_mal_configurada', 'A chave da API configurada no servidor é curta demais e foi desligada. Veja /healthz.'));
  }

  const now = Date.now();
  const address = callerAddress(request);
  const wait = wrongKeys.blockedFor(address, now);
  if (wait > 0) {
    return problemResponse(problem(429, 'muitas_tentativas', `Muitas chaves erradas deste endereço. Tente de novo em ${waitLabel(wait)}.`), {
      'Retry-After': String(Math.ceil(wait / 1000)),
    });
  }
  const key = presentedKey(request);
  if (!key || !keyMatches(key, config.apiKey)) {
    wrongKeys.fail(address, now);
    console.warn(`[dvfly] api: chave ${key ? 'errada' : 'ausente'} de ${address}`);
    return problemResponse(
      problem(401, 'nao_autorizado', key ? 'Chave da API errada.' : 'Mande a chave no cabeçalho: Authorization: Bearer <chave>.'),
      { 'WWW-Authenticate': 'Bearer' },
    );
  }
  wrongKeys.clear(address);

  const rate = perMinute.take(now);
  if (rate > 0) {
    return problemResponse(problem(429, 'limite_por_minuto', 'Mais de 60 pedidos no último minuto. Espere e tente de novo.'), {
      'Retry-After': String(Math.ceil(rate / 1000)),
    });
  }
  return null;
}
