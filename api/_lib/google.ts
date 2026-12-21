/**
 * "Sign in with Google" on the server, without a dependency: the ID token (a JWT the Google Identity
 * Services button hands the page) is verified here against Google's published RS256 keys — signature,
 * issuer, audience (our OAuth client id), expiry — and reduced to the stable `sub` plus a name hint.
 * A first-time Google user then picks a trainer name (USER REQUEST 2026-12-20); between the two calls
 * the verified identity travels in an HMAC-signed, ten-minute `ticket` so the token is checked once.
 * GOOGLE_JWKS_URL exists for the test harness (scripts/apiCheck.ts signs with its own key); production
 * always reads Google's certs.
 */
import { createPublicKey, createHmac, timingSafeEqual, verify as verifySignature } from 'node:crypto';
import { SECRET } from './auth.js';

/** The OAuth 2.0 client id (…apps.googleusercontent.com). One value serves the page (VITE_) and the API. */
export const googleClientId = () => process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '';
const JWKS_URL = () => process.env.GOOGLE_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const TICKET_TTL_S = 10 * 60;

export interface GoogleIdentity { sub: string; name: string; givenName: string; emailLocal: string; emailVerified: boolean }

interface Jwk { kid: string; kty: string; alg?: string; n: string; e: string }
let jwks: { keys: Jwk[]; at: number } | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000;

async function fetchJwks(): Promise<Jwk[]> {
  const r = await fetch(JWKS_URL(), { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`jwks ${r.status}`);
  const body = (await r.json()) as { keys?: Jwk[] };
  return Array.isArray(body.keys) ? body.keys : [];
}

/** The key for a token's `kid`, refetching once when it is unknown (Google rotates keys) or the cache is stale. */
async function jwkFor(kid: string): Promise<Jwk | null> {
  const fresh = jwks && Date.now() - jwks.at < JWKS_TTL_MS;
  let hit = fresh ? jwks!.keys.find((k) => k.kid === kid) : undefined;
  if (!hit) {
    try { jwks = { keys: await fetchJwks(), at: Date.now() }; } catch { return null; }
    hit = jwks.keys.find((k) => k.kid === kid);
  }
  return hit ?? null;
}

const b64u = (s: string) => Buffer.from(s, 'base64url');
const json = (s: string): Record<string, unknown> | null => { try { const v = JSON.parse(b64u(s).toString('utf8')); return v && typeof v === 'object' ? v : null; } catch { return null; } };

/** The identity behind a Google ID token, or null when anything about it is off. */
export async function verifyGoogleIdToken(token: string, clientId: string): Promise<GoogleIdentity | null> {
  if (!clientId || typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const header = json(parts[0]), payload = json(parts[1]);
  if (!header || !payload || header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const jwk = await jwkFor(header.kid);
  if (!jwk || jwk.kty !== 'RSA') return null;
  let ok = false;
  try {
    const key = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: 'jwk' });
    ok = verifySignature('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, b64u(parts[2]));
  } catch { ok = false; }
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  if (!ISSUERS.has(String(payload.iss))) return null;
  if (payload.aud !== clientId) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now - 60) return null;
  if (typeof payload.iat === 'number' && payload.iat > now + 300) return null;
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 64) return null;
  const email = typeof payload.email === 'string' ? payload.email : '';
  return {
    sub: payload.sub,
    name: typeof payload.name === 'string' ? payload.name.trim() : '',
    givenName: typeof payload.given_name === 'string' ? payload.given_name.trim() : '',
    emailLocal: email.split('@')[0] ?? '',
    emailVerified: payload.email_verified === true,
  };
}

// ---- the registration ticket: "<base64url payload>.<sig>" ----
const hmacB64 = (msg: string) => createHmac('sha256', SECRET).update(msg).digest('base64url');

export interface Ticket { sub: string; name: string; exp: number }

export function makeTicket(sub: string, name: string): string {
  const body = Buffer.from(JSON.stringify({ sub, name: name.slice(0, 24), exp: Math.floor(Date.now() / 1000) + TICKET_TTL_S })).toString('base64url');
  return `${body}.${hmacB64(`gticket:${body}`)}`;
}

export function verifyTicket(ticket: unknown): Ticket | null {
  if (typeof ticket !== 'string' || ticket.length > 512) return null;
  const i = ticket.lastIndexOf('.');
  if (i < 0) return null;
  const body = ticket.slice(0, i), sig = Buffer.from(ticket.slice(i + 1));
  const want = Buffer.from(hmacB64(`gticket:${body}`));
  if (sig.length !== want.length || !timingSafeEqual(sig, want)) return null;
  const t = json(body);
  if (!t || typeof t.sub !== 'string' || typeof t.exp !== 'number' || t.exp * 1000 < Date.now()) return null;
  return { sub: t.sub, name: typeof t.name === 'string' ? t.name : '', exp: t.exp };
}

/** A trainer-name seed from what Google knows: the given name, else the full name, else the mailbox — letters, digits and _. */
export function usernameSeed(id: { givenName: string; name: string; emailLocal: string }): string {
  for (const raw of [id.givenName, id.name, id.emailLocal]) {
    const s = raw.normalize('NFKD').replace(/[^A-Za-z0-9_]/g, '').slice(0, 20);
    if (s.length >= 3) return s;
  }
  return 'Trainer';
}
