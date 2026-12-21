/**
 * POST /api/auth/google — "Sign in with Google" (USER REQUEST 2026-12-20), two shapes of body:
 *  { credential }                      the ID token from the Google button. A linked trainer is signed in
 *                                      (200: user + cloud save, like /login); a new Google user gets
 *                                      { register: true, ticket, suggest, name } and picks a trainer name.
 *  { ticket, username, displayName? }  the second step: claims the name, creates the account (no password;
 *                                      Google is its only sign-in), links the subject and signs in (201).
 * 503 google_unconfigured until the client id is set (the page hides the button then too).
 */
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { methodGuard, readJson, sendJson, setSessionCookie } from '../_lib/http.js';
import { emptyStats, googleKey, makeSession, publicUser, rateLimit, USERNAME_RE, userKey, type GoogleLink, type UserDoc } from '../_lib/auth.js';
import { googleClientId, makeTicket, usernameSeed, verifyGoogleIdToken, verifyTicket } from '../_lib/google.js';
import { getJSON, putJSON } from '../_lib/store.js';
import { readCloudSave } from '../_lib/cloudSave.js';

/** A free trainer name near the seed: the seed, then seed2…seed9, then a few random tails. */
async function suggestUsername(seed: string): Promise<string> {
  const base = seed.slice(0, 20);
  const free = async (u: string) => !(await getJSON(userKey(u)));
  if (await free(base)) return base;
  for (let i = 2; i <= 9; i++) { const u = `${base.slice(0, 19)}${i}`; if (await free(u)) return u; }
  for (let i = 0; i < 3; i++) { const u = `${base.slice(0, 16)}${Math.floor(1000 + Math.random() * 9000)}`; if (await free(u)) return u; }
  return base;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!methodGuard(req, res, 'POST')) return;
  const clientId = googleClientId();
  if (!clientId) return sendJson(res, 503, { error: 'google_unconfigured', message: 'Google sign-in is not set up on this server' });
  if (!rateLimit(req)) return sendJson(res, 429, { error: 'too_many_attempts' });
  const body = (await readJson(req)) as { credential?: unknown; ticket?: unknown; username?: unknown; displayName?: unknown } | null;

  // ---- step one: the ID token ----
  if (typeof body?.credential === 'string') {
    const id = await verifyGoogleIdToken(body.credential, clientId);
    if (!id) return sendJson(res, 401, { error: 'bad_google_token', message: 'Google sign-in failed — try again' });
    const link = (await getJSON(googleKey(id.sub))) as GoogleLink | null;
    if (link) {
      const doc = (await getJSON(userKey(link.username))) as UserDoc | null;
      if (doc) {
        setSessionCookie(req, res, makeSession(doc.username));
        return sendJson(res, 200, { user: publicUser(doc), save: await readCloudSave(doc.username) });
      }
    }
    const name = (id.name || id.givenName).slice(0, 24);
    return sendJson(res, 200, { register: true, ticket: makeTicket(id.sub, name), suggest: await suggestUsername(usernameSeed(id)), name });
  }

  // ---- step two: the trainer name ----
  const t = verifyTicket(body?.ticket);
  if (!t) return sendJson(res, 400, { error: 'bad_ticket', message: 'That Google sign-in expired — tap the Google button again' });
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  if (!USERNAME_RE.test(username)) return sendJson(res, 400, { error: 'bad_username', message: 'Trainer name: 3–20 letters, numbers or _' });
  let displayName = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
  if (!displayName) displayName = t.name || username;
  if (displayName.length > 24) displayName = displayName.slice(0, 24);

  if (await getJSON(googleKey(t.sub))) return sendJson(res, 409, { error: 'google_linked', message: 'This Google account already has a trainer — tap the Google button to sign in' });
  const lower = username.toLowerCase();
  const key = userKey(lower);
  if (await getJSON(key)) return sendJson(res, 409, { error: 'username_taken', message: 'That trainer name is taken' });

  const now = Date.now();
  const doc: UserDoc = { v: 1, username: lower, displayName, passwordHash: '', salt: '', google: { sub: t.sub, linkedAt: now }, createdAt: now, updatedAt: now, stats: emptyStats() };
  await putJSON(key, doc);
  await putJSON(googleKey(t.sub), { v: 1, username: lower, linkedAt: now } satisfies GoogleLink);
  setSessionCookie(req, res, makeSession(lower));
  sendJson(res, 201, { user: publicUser(doc), save: null });
}
