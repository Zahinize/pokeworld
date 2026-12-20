/**
 * GET /api/auth/username?u=<name> — is this trainer name free? Backs the live check under the name field
 * (USER REQUEST 2026-12-20: verify the username against the DB while the user chooses it). Own, roomier
 * rate bucket: a person typing makes a handful of these a minute. Names are already enumerable through
 * signup's 409, so this reveals nothing new.
 */
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { methodGuard, sendJson } from '../_lib/http.js';
import { rateLimit, USERNAME_RE, userKey } from '../_lib/auth.js';
import { getJSON } from '../_lib/store.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!rateLimit(req, 60, 60_000, 'lookup')) return sendJson(res, 429, { error: 'too_many_attempts' });
  const u = new URL(req.url ?? '/', 'http://x').searchParams.get('u')?.trim() ?? '';
  if (!USERNAME_RE.test(u)) return sendJson(res, 400, { error: 'bad_username', valid: false, available: false });
  sendJson(res, 200, { valid: true, available: !(await getJSON(userKey(u.toLowerCase()))) });
}
