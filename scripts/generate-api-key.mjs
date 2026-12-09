/**
 * Prints a fresh DVFLY_API_KEY (`npm run gerar-chave-api`).
 *
 * The key of the integration API (docs/API.md): whoever holds it creates and
 * publishes pages on every store of this server, so it is long and random —
 * 32 bytes, base64url (43 characters, no "+", "/" or "=" to escape in a
 * header or a .env). It lives in two places only: the server's environment
 * and the script that calls the API. Never in git.
 */
import { randomBytes } from 'node:crypto';

const key = randomBytes(32).toString('base64url');

console.log('');
console.log('  DVFLY_API_KEY=' + key);
console.log('');
console.log('  1. No servidor: esta linha no app\\.env (VM: rode deploy\\windows\\chave-api.ps1, que');
console.log('     faz isso sozinho) ou no painel (Vercel: Settings → Environment Variables).');
console.log('  2. No seu script: a mesma chave, no cabeçalho Authorization: Bearer <chave>.');
console.log('');
console.log('  Trocar a chave derruba na hora quem estiver usando a antiga.');
console.log('');
