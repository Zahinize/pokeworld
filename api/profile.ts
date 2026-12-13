/**
 * GET /api/profile?u=<username> — a trainer's public card: name, title, when they joined, and their synced stats
 * (the profile page opened from a leaderboard row or a #trainer/<name> link). No session needed; read-rate-limited
 * in its own bucket so browsing cards never blocks sign-ins.
 */
import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { methodGuard, sendJson } from './_lib/http.js';
import { publicProfile, rateLimit, userKey, USERNAME_RE, type UserDoc } from './_lib/auth.js';
import { getJSON } from './_lib/store.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!rateLimit(req, 120, 60_000, 'read')) return sendJson(res, 429, { error: 'rate_limited' });
  const u = new URL(req.url ?? '/', 'http://x').searchParams.get('u') ?? '';
  if (!USERNAME_RE.test(u)) return sendJson(res, 400, { error: 'bad_username' });
  const doc = (await getJSON(userKey(u.toLowerCase()))) as UserDoc | null;
  if (!doc || doc.v !== 1 || !doc.stats) return sendJson(res, 404, { error: 'not_found' });
  sendJson(res, 200, { user: publicProfile(doc) });
}
