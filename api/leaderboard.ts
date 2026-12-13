/**
 * Public leaderboard aggregated from every user document, cached 30s per instance per view: six global boards plus
 * four per level (1–4). The bundle (no query) carries the top 15 of every board; `?board=<key>[&level=N]` returns one
 * board in full (top 100) with how many trainers are on it and, for a signed-in caller, their own rank even when it
 * is off the page. Zero or unset values are left out, ties broken by who got there first. Times are raw seconds — the
 * client formats. O(users) on a cold cache — fine to ~1k players; the escape hatch is a precomputed leaderboard.json
 * updated on stats POST.
 */
import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { methodGuard, parseCookies, sendJson, SESSION_COOKIE } from './_lib/http.js';
import { emptyLevelStats, requireUser, type LevelStats, type UserDoc } from './_lib/auth.js';
import { listJSON } from './_lib/store.js';
import type { FrameId, ProfileAvatar } from '../src/data/frames.js';

interface Row { username: string; displayName: string; value: number; detail?: string; party?: string[]; avatar?: ProfileAvatar & { frame: FrameId } }
/** Rows per board in the bundle, and in a single-board query. */
export const TOP = 15;
export const QUERY_TOP = 100;
const LEVEL_IDS = ['1', '2', '3', '4'] as const;
const TTL = 30_000;

interface RankOpts {
  lowerIsBetter?: boolean;
  /** Secondary key, same direction as the value, consulted on a tie before "who got there first". */
  tiebreak?: (u: UserDoc) => number;
  detail?: (u: UserDoc) => string | undefined;
  /** Species tokens drawn as portraits on the row (the Catchers boards). */
  party?: (u: UserDoc) => string[] | undefined;
}
interface Scored { u: UserDoc; v: number }
/** Everyone on a board, best first: null/0 leaves a user off; `lowerIsBetter` for times and fewest-of boards. */
function score(users: UserDoc[], value: (u: UserDoc) => number | null, opts: RankOpts = {}): Scored[] {
  const scored: Scored[] = [];
  for (const u of users) { const v = value(u); if (v !== null && Number.isFinite(v) && v > 0) scored.push({ u, v }); }
  const dir = opts.lowerIsBetter ? 1 : -1;
  const tb = opts.tiebreak ?? (() => 0);
  scored.sort((a, b) => dir * (a.v - b.v) || dir * (tb(a.u) - tb(b.u)) || a.u.updatedAt - b.u.updatedAt || a.u.username.localeCompare(b.u.username));
  return scored;
}
/** The framed avatar a trainer shows on every row, once they have set one. */
function rowAvatar(u: UserDoc): Row['avatar'] | undefined {
  const p = u.stats.profile;
  return p?.avatar ? { ...p.avatar, frame: p.frame ?? 'driftwood' } : undefined;
}
function toRows(scored: Scored[], top: number, opts: RankOpts = {}): Row[] {
  return scored.slice(0, top).map(({ u, v }) => {
    const row: Row = { username: u.username, displayName: u.displayName, value: v };
    const d = opts.detail?.(u); if (d) row.detail = d;
    const p = opts.party?.(u); if (p?.length) row.party = p.slice(0, 6);
    const a = rowAvatar(u); if (a) row.avatar = a;
    return row;
  });
}
const rank = (users: UserDoc[], value: (u: UserDoc) => number | null, opts: RankOpts = {}) => toRows(score(users, value, opts), TOP, opts);

const lv = (u: UserDoc, id: string): LevelStats => ({ ...emptyLevelStats(), ...(u.stats.levels?.[id] ?? {}) });
// sum of the best times over the levels a user has cleared (Infinity while one of them is untimed)
const timeTotal = (u: UserDoc) => u.stats.completedLevels.reduce((s, l) => s + (u.stats.bestTimes[String(l)] ?? Infinity), 0);

interface BoardSpec { value: (u: UserDoc) => number | null; opts: RankOpts }
const GLOBAL_SPECS: Record<string, BoardSpec> = {
  topCatchers: { value: (u) => u.stats.totalCaught, opts: { tiebreak: (u) => u.stats.distinctSpecies, detail: (u) => `${u.stats.distinctSpecies} species` } },
  // more levels first, the quicker total of best times on a tie
  levelCompletion: { value: (u) => u.stats.completedLevels.length, opts: { tiebreak: (u) => -timeTotal(u), detail: (u) => (Number.isFinite(timeTotal(u)) ? `best ${fmtTime(timeTotal(u))}` : undefined) } },
  kyogre: { value: (u) => u.stats.kyogreCaught, opts: { party: (u) => u.stats.bossParties?.kyogre } },
  wailord: { value: (u) => u.stats.wailordCaught, opts: { party: (u) => u.stats.bossParties?.wailord } },
  shinyHunters: { value: (u) => u.stats.shinyCaught, opts: {} },
  speciesCollectors: { value: (u) => u.stats.distinctSpecies, opts: {} },
};
const LEVEL_SPECS: Record<string, (id: string) => BoardSpec> = {
  fastestDive: (id) => ({ value: (u) => u.stats.bestTimes[id] ?? null, opts: { lowerIsBetter: true } }),
  fewestBalls: (id) => ({ value: (u) => lv(u, id).bestBalls, opts: { lowerIsBetter: true } }),
  flawless: (id) => ({ value: (u) => lv(u, id).flawless, opts: {} }),
  biggestHaul: (id) => ({ value: (u) => lv(u, id).bestHaul, opts: {} }),
};
/** A board by key: global keys take no level, level keys need one of 1–4. */
export function boardSpec(key: string, level: string | null): BoardSpec | null {
  if (level === null) return GLOBAL_SPECS[key] ?? null;
  if (!(LEVEL_IDS as readonly string[]).includes(level)) return null;
  return LEVEL_SPECS[key]?.(level) ?? null;
}

const validUsers = (users: UserDoc[]) => users.filter((u) => u && u.v === 1 && u.stats);

function build(users: UserDoc[]) {
  const valid = validUsers(users);
  const boards = Object.fromEntries(Object.entries(GLOBAL_SPECS).map(([k, s]) => [k, rank(valid, s.value, s.opts)]));
  const levels = Object.fromEntries(LEVEL_IDS.map((id) => [id, Object.fromEntries(Object.entries(LEVEL_SPECS).map(([k, mk]) => { const s = mk(id); return [k, rank(valid, s.value, s.opts)]; }))]));
  return { generatedAt: Date.now(), boards, levels };
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// one cache entry per view: the bundle, and each single board asked for (a cold key lists users itself)
const caches = new Map<string, { at: number; data: unknown; scored?: Scored[] }>();
const fresh = (key: string) => { const c = caches.get(key); return c && Date.now() - c.at < TTL ? c : null; };

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!methodGuard(req, res, 'GET')) return;
  const q = new URL(req.url ?? '/', 'http://x').searchParams;
  const board = q.get('board');
  if (board === null) {
    const hit = fresh('bundle');
    if (hit) return sendJson(res, 200, hit.data);
    const data = build((await listJSON('users/')) as UserDoc[]);
    caches.set('bundle', { at: Date.now(), data });
    return sendJson(res, 200, data);
  }
  const level = q.get('level');
  const spec = boardSpec(board, level);
  if (!spec) return sendJson(res, 400, { error: 'bad_board' });
  const key = `board:${board}:${level ?? '-'}`;
  let entry = fresh(key);
  if (!entry) {
    const scored = score(validUsers((await listJSON('users/')) as UserDoc[]), spec.value, spec.opts);
    const data = { generatedAt: Date.now(), board, ...(level === null ? {} : { level: Number(level) }), rows: toRows(scored, QUERY_TOP, spec.opts), total: scored.length };
    entry = { at: Date.now(), data, scored };
    caches.set(key, entry);
  }
  // the caller's own rank, never cached: it is theirs alone
  let me: { rank: number; value: number } | undefined;
  if (parseCookies(req)[SESSION_COOKIE]) {
    const doc = await requireUser(req);
    const i = doc ? entry.scored!.findIndex((s) => s.u.username === doc.username) : -1;
    if (i >= 0) me = { rank: i + 1, value: entry.scored![i].v };
  }
  sendJson(res, 200, me ? { ...(entry.data as object), me } : entry.data);
}
