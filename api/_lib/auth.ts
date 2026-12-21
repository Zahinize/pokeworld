/**
 * Accounts without dependencies: scrypt password hashing, HMAC-signed session tokens,
 * and HMAC-derived storage keys (Vercel Blob is public-read, so user documents live at
 * unguessable URLs — the username never appears in the key).
 */
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import type { ApiRequest } from './http.js';
import { parseCookies, SESSION_COOKIE } from './http.js';
import { getJSON } from './store.js';
import { titleFor, type FrameInputs, type Profile } from '../../src/data/frames.js';

const scrypt = (pw: string, salt: string) =>
  new Promise<Buffer>((res, rej) => scryptCb(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));

export const SECRET = process.env.SESSION_SECRET ?? 'dev-secret-do-not-deploy';
if (process.env.BLOB_READ_WRITE_TOKEN && !process.env.SESSION_SECRET) {
  console.warn('[pokeworld] SESSION_SECRET is not set — using the dev fallback IN PRODUCTION. Set it now.');
}

export { USERNAME_RE } from '../../src/data/username.js';
import { USERNAME_RE } from '../../src/data/username.js';

/** Lifetime records on one level (best times live in `bestTimes`). `bestBalls` is lower-is-better with 0 meaning "unset". */
export interface LevelStats {
  flawless: number;
  bestBalls: number;
  bestHaul: number;
}
export const LEVEL_STAT_KEYS = ['flawless', 'bestBalls', 'bestHaul'] as const;
/** Per-level fields where lower is better (0 = unset, never overrides a real value). */
export const LEVEL_MIN_FIELDS: ReadonlySet<keyof LevelStats> = new Set(['bestBalls']);
export const emptyLevelStats = (): LevelStats => ({ flawless: 0, bestBalls: 0, bestHaul: 0 });

export interface UserStats {
  totalCaught: number;
  distinctSpecies: number;
  shinyCaught: number;
  completedLevels: number[];
  bestTimes: Record<string, number>;
  kyogreCaught: number;
  wailordCaught: number;
  /** Per-level records keyed by level id. Older documents lack this: read with `?? {}` / `?? 0`. (Documents may still
   *  carry ballsThrown/ballCatches/flawlessClears/treasures/bossesDefeated from the boards retired 2026-12-07; ignored.) */
  levels: Record<string, LevelStats>;
  /** The party fielded at the last Kyogre / Wailord catch (≤ 6 species tokens such as `kingdra`, `gyarados__shiny`) —
   *  portraits on the Catchers boards. Older documents lack it: read with `?? {}`. */
  bossParties?: { kyogre?: string[]; wailord?: string[] };
  /** The latest catches per boss (newest first, ≤ 3): the party fielded and when (ms epoch). Optional: older documents. */
  bossCatches?: { kyogre?: BossCatch[]; wailord?: BossCatch[] };
  /** Every token caught at least once (sorted) — the avatar pool and the Primal frame's proof. Optional: older documents. */
  caught?: string[];
  /** The partner career as synced: totals and the top partners / moves (max-merged, counters only grow). */
  career?: Career;
  /** The trainer's card. The server re-checks the frame's unlock and the avatar's catch on every post. */
  profile?: Profile;
}
export interface BossCatch { party: string[]; at: number }
export interface CareerPartner { t: string; dealt: number; kos: number; dives: number }
export interface Career { damageDealt: number; kos: number; dives: number; partners: CareerPartner[]; moves: { m: string; n: number }[] }
export const emptyCareer = (): Career => ({ damageDealt: 0, kos: 0, dives: 0, partners: [], moves: [] });
export interface UserDoc {
  v: 1;
  username: string;      // lowercase identity
  displayName: string;
  /** Empty for a trainer who signs in with Google only (no password was ever set). */
  passwordHash: string;
  salt: string;
  /** Set when the account signs in with Google: the stable Google subject it is linked to (2026-12-20). */
  google?: { sub: string; linkedAt: number };
  createdAt: number;
  updatedAt: number;
  stats: UserStats;
}

export const emptyStats = (): UserStats => ({
  totalCaught: 0, distinctSpecies: 0, shinyCaught: 0,
  completedLevels: [], bestTimes: {}, kyogreCaught: 0, wailordCaught: 0,
  levels: {}, bossParties: {}, bossCatches: {}, caught: [], career: emptyCareer(), profile: { avatar: null, frame: 'driftwood' },
});

/** What the frame unlock rules read, from a synced document. */
export const frameInputsFromStats = (st: UserStats): FrameInputs => ({
  completedLevels: st.completedLevels ?? [], kyogreCaught: st.kyogreCaught ?? 0, wailordCaught: st.wailordCaught ?? 0,
  flawless: Object.values(st.levels ?? {}).reduce((s, l) => s + (l?.flawless ?? 0), 0),
  shinyCaught: st.shinyCaught ?? 0, distinctSpecies: st.distinctSpecies ?? 0, caught: st.caught ?? [],
});

const hmacHex = (msg: string) => createHmac('sha256', SECRET).update(msg).digest('hex');
const hmacB64 = (msg: string) => createHmac('sha256', SECRET).update(msg).digest('base64url');

/** Storage key for a user document — unguessable without SESSION_SECRET. */
export const userKey = (username: string) => `users/${hmacHex(`user:${username.toLowerCase()}`)}`;
/** Storage key for the Google-subject → username link (the subject never appears in the key either). */
export const googleKey = (sub: string) => `gidx/${hmacHex(`google:${sub}`)}`;
/** The document behind googleKey. */
export interface GoogleLink { v: 1; username: string; linkedAt: number }

export async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt)).toString('hex');
  return { hash, salt };
}

export async function verifyPassword(password: string, salt: string, expectedHex: string): Promise<boolean> {
  const got = await scrypt(password, salt);
  const want = Buffer.from(expectedHex, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Burn the same scrypt cost on unknown users so login timing can't enumerate accounts. */
export const dummyVerify = () => scrypt('dummy-password', 'dummy-salt').then(() => false);

// ---- sessions: "<usernameLower>.<expEpochSec>.<sig>" (usernames are dot-free) ----

export function makeSession(usernameLower: string, days = 30): string {
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  return `${usernameLower}.${exp}.${hmacB64(`sess:${usernameLower}.${exp}`)}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [user, expStr, sig] = parts;
  if (!USERNAME_RE.test(user) || user !== user.toLowerCase()) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return null;
  const want = Buffer.from(hmacB64(`sess:${user}.${expStr}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return user;
}

/** The authenticated user document for a request, or null. */
export async function requireUser(req: ApiRequest): Promise<UserDoc | null> {
  const user = verifySessionToken(parseCookies(req)[SESSION_COOKIE]);
  if (!user) return null;
  const doc = (await getJSON(userKey(user))) as UserDoc | null;
  return doc && doc.username === user ? doc : null;
}

// ---- best-effort per-instance rate limit (scrypt cost is the real brake) ----
const attempts = new Map<string, number[]>();
/** `bucket` keeps unrelated endpoints from draining each other's budget (sign-ins vs. public reads). */
export function rateLimit(req: ApiRequest, max = 10, windowMs = 60_000, bucket = 'auth'): boolean {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const arr = (attempts.get(key) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  attempts.set(key, arr);
  if (attempts.size > 5000) attempts.clear(); // crude memory bound
  return arr.length <= max;
}

/** Public projection: never leak hash/salt. */
export const publicUser = (d: UserDoc) => ({ username: d.username, displayName: d.displayName, createdAt: d.createdAt, stats: d.stats }); // createdAt: the page discards a local save older than the account (auth.bindSave)
/** The public profile card: what any trainer may see of another (no hash/salt, no email — there is none). */
export const publicProfile = (d: UserDoc) => ({ username: d.username, displayName: d.displayName, createdAt: d.createdAt, title: titleFor(frameInputsFromStats(d.stats)), stats: d.stats });
