/**
 * POST a FULL stats snapshot derived from the client's local save. The server merges
 * rather than replaces — counters take max, completedLevels unions, bestTimes take min, and
 * the per-level records take max per field except fewest balls (min, with 0 meaning
 * "unset") — so stale blob reads, multi-device play and cleared localStorage can never
 * regress stats. The post may also carry the client's whole save (`save` + `saveAt`): that is the cloud save
 * (`_lib/cloudSave.ts`), kept last-writer-wins and handed back on login so any device resumes the journey.
 * A junk or oversized save is ignored; the stats still merge.
 */
import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { methodGuard, readJson, sendJson } from './_lib/http.js';
import { requireUser, userKey, emptyLevelStats, LEVEL_STAT_KEYS, LEVEL_MIN_FIELDS, emptyCareer, frameInputsFromStats, type UserStats, type LevelStats, type Career } from './_lib/auth.js';
import { putJSON } from './_lib/store.js';
import { parseCloudSave, SAVE_MAX_BYTES, storeCloudSave } from './_lib/cloudSave.js';
import { MOVE_ID_RE, TOKEN_RE, TRAINER_IDS, frameUnlocked, parseProfile, type Profile } from '../src/data/frames.js';

const num = (v: unknown, cap = 1_000_000) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(cap, Math.floor(v)) : 0;
const LEVEL_KEY = /^\d{1,3}$/;
const LEVEL_CAPS: Partial<Record<keyof LevelStats, number>> = { bestBalls: 100_000 };

function sanitizeLevels(raw: unknown): Record<string, LevelStats> {
  const out: Record<string, LevelStats> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 100)) {
    if (!LEVEL_KEY.test(k) || !v || typeof v !== 'object') continue;
    const lv = emptyLevelStats();
    for (const f of LEVEL_STAT_KEYS) lv[f] = num((v as Record<string, unknown>)[f], LEVEL_CAPS[f]);
    out[k] = lv;
  }
  return out;
}

/** A species token: `kingdra`, `gyarados__shiny`. */
const TOKEN = TOKEN_RE;
const CAUGHT_MAX = 400, PARTNERS_MAX = 12, MOVES_MAX = 6;

/** Every caught token: strings matching the token shape, deduped, sorted, bounded. */
function sanitizeCaught(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((t): t is string => typeof t === 'string' && TOKEN.test(t)))].sort().slice(0, CAUGHT_MAX);
}
function sanitizeCareer(v: unknown): Career {
  const out = emptyCareer();
  if (!v || typeof v !== 'object') return out;
  const c = v as Record<string, unknown>;
  out.damageDealt = num(c.damageDealt, 1e9); out.kos = num(c.kos, 1e7); out.dives = num(c.dives, 1e7);
  const seenT = new Set<string>(), seenM = new Set<string>();
  if (Array.isArray(c.partners)) {
    for (const p of c.partners) {
      if (!p || typeof p !== 'object') continue;
      const { t, dealt, kos, dives } = p as Record<string, unknown>;
      if (typeof t !== 'string' || !TOKEN.test(t) || seenT.has(t)) continue;
      seenT.add(t); out.partners.push({ t, dealt: num(dealt, 1e9), kos: num(kos, 1e7), dives: num(dives, 1e7) });
      if (out.partners.length >= PARTNERS_MAX) break;
    }
  }
  if (Array.isArray(c.moves)) {
    for (const mv of c.moves) {
      if (!mv || typeof mv !== 'object') continue;
      const { m, n } = mv as Record<string, unknown>;
      const count = num(n, 1e7);
      if (typeof m !== 'string' || !MOVE_ID_RE.test(m) || seenM.has(m) || count <= 0) continue;
      seenM.add(m); out.moves.push({ m, n: count });
      if (out.moves.length >= MOVES_MAX) break;
    }
  }
  return out;
}
/** Union: a catch is never un-caught. */
const mergeCaught = (a: string[], b: string[]) => [...new Set([...a, ...b])].sort().slice(0, CAUGHT_MAX);
/** Counters only grow: max per total, max per field per partner / move, re-ranked and re-capped. */
function mergeCareer(oldC: Career, inc: Career): Career {
  const partners = new Map(oldC.partners.map((p) => [p.t, { ...p }]));
  for (const p of inc.partners) {
    const o = partners.get(p.t);
    partners.set(p.t, o ? { t: p.t, dealt: Math.max(o.dealt, p.dealt), kos: Math.max(o.kos, p.kos), dives: Math.max(o.dives, p.dives) } : { ...p });
  }
  const moves = new Map(oldC.moves.map((m) => [m.m, m.n]));
  for (const m of inc.moves) moves.set(m.m, Math.max(moves.get(m.m) ?? 0, m.n));
  return {
    damageDealt: Math.max(oldC.damageDealt, inc.damageDealt), kos: Math.max(oldC.kos, inc.kos), dives: Math.max(oldC.dives, inc.dives),
    partners: [...partners.values()].sort((a, b) => b.dealt - a.dealt).slice(0, PARTNERS_MAX),
    moves: [...moves.entries()].map(([m, n]) => ({ m, n })).sort((a, b) => b.n - a.n).slice(0, MOVES_MAX),
  };
}
/** The card, checked against the MERGED stats so a lower snapshot never strips an earned frame: a frame the stats
 *  don't unlock falls back to driftwood; a Pokémon avatar needs that exact token caught (a shiny face needs the shiny);
 *  a post without a profile (older client) keeps the stored one. The latest valid card replaces the old. */
function verifyProfile(raw: unknown, st: UserStats, prev: Profile | undefined): Profile {
  if (raw === undefined) return prev ?? { avatar: null, frame: 'driftwood' };
  const p = parseProfile(raw);
  const inputs = frameInputsFromStats(st);
  const frame = frameUnlocked(p.frame, inputs) ? p.frame : 'driftwood';
  let avatar = p.avatar;
  if (avatar?.kind === 'pokemon' && !inputs.caught.includes(avatar.token)) avatar = null;
  if (avatar?.kind === 'trainer' && !(TRAINER_IDS as readonly string[]).includes(avatar.id)) avatar = null;
  return { avatar, frame };
}
const BOSS_PARTY_KEYS = ['kyogre', 'wailord'] as const;
type BossParties = NonNullable<UserStats['bossParties']>;
function sanitizeBossParties(v: unknown): BossParties {
  const out: BossParties = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of BOSS_PARTY_KEYS) {
    const list = (v as Record<string, unknown>)[k];
    if (!Array.isArray(list)) continue;
    const tokens = list.filter((t): t is string => typeof t === 'string' && TOKEN.test(t)).slice(0, 6);
    if (tokens.length) out[k] = tokens;
  }
  return out;
}
/** Latest non-empty party wins; an empty or missing one never erases a stored party (a cleared localStorage re-posts {}). */
function mergeBossParties(oldP: BossParties, inc: BossParties): BossParties {
  const out: BossParties = { ...oldP };
  for (const k of BOSS_PARTY_KEYS) if (inc[k]?.length) out[k] = inc[k];
  return out;
}

const BOSS_CATCHES_KEPT = 3;
type BossCatches = NonNullable<UserStats['bossCatches']>;
/** kyogre / wailord → ≤ 3 { party (≤ 6 tokens), at (a past ms epoch; 0 = a catch from before timestamps) }, newest first; junk entries dropped. */
function sanitizeBossCatches(v: unknown): BossCatches {
  const out: BossCatches = {};
  if (!v || typeof v !== 'object') return out;
  const latest = Date.now() + 86_400_000;
  for (const k of BOSS_PARTY_KEYS) {
    const list = (v as Record<string, unknown>)[k];
    if (!Array.isArray(list)) continue;
    const kept = list.flatMap((e) => {
      if (!e || typeof e !== 'object') return [];
      const { party, at } = e as { party?: unknown; at?: unknown };
      if (!Array.isArray(party) || typeof at !== 'number' || !Number.isFinite(at) || at < 0 || at > latest) return [];
      const tokens = party.filter((t): t is string => typeof t === 'string' && TOKEN.test(t)).slice(0, 6);
      return tokens.length ? [{ party: tokens, at: Math.round(at) }] : [];
    }).sort((a, b) => b.at - a.at).slice(0, BOSS_CATCHES_KEPT);
    if (kept.length) out[k] = kept;
  }
  return out;
}
/** Union by (time, party), newest first, the latest three kept — so two devices never lose each other's catches. */
function mergeBossCatches(oldC: BossCatches, inc: BossCatches): BossCatches {
  const out: BossCatches = {};
  for (const k of BOSS_PARTY_KEYS) {
    const seen = new Set<string>();
    const all = [...(inc[k] ?? []), ...(oldC[k] ?? [])].filter((c) => { const id = `${c.at}|${c.party.join()}`; if (seen.has(id)) return false; seen.add(id); return true; })
      .sort((a, b) => b.at - a.at).slice(0, BOSS_CATCHES_KEPT);
    if (all.length) out[k] = all;
  }
  return out;
}

function sanitize(body: Record<string, unknown>): UserStats {
  const levels = Array.isArray(body.completedLevels)
    ? [...new Set(body.completedLevels.filter((x): x is number => Number.isInteger(x) && x >= 1 && x <= 100))].slice(0, 100)
    : [];
  const bt: Record<string, number> = {};
  if (body.bestTimes && typeof body.bestTimes === 'object') {
    for (const [k, v] of Object.entries(body.bestTimes as Record<string, unknown>).slice(0, 100)) {
      if (LEVEL_KEY.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) bt[k] = Math.min(86_400, v);
    }
  }
  return {
    totalCaught: num(body.totalCaught), distinctSpecies: num(body.distinctSpecies, 10_000),
    shinyCaught: num(body.shinyCaught), completedLevels: levels, bestTimes: bt,
    kyogreCaught: num(body.kyogreCaught, 10_000), wailordCaught: num(body.wailordCaught, 10_000),
    levels: sanitizeLevels(body.levels),
    bossParties: sanitizeBossParties(body.bossParties),
    bossCatches: sanitizeBossCatches(body.bossCatches),
    caught: sanitizeCaught(body.caught),
    career: sanitizeCareer(body.career),
  };
}

/** Lower-is-better record where 0 means "none yet": a 0 never wins, a real value replaces a 0. */
const minSet = (a: number, b: number) => (a > 0 && b > 0 ? Math.min(a, b) : Math.max(a, b));

function mergeLevels(oldL: Record<string, LevelStats>, inc: Record<string, LevelStats>): Record<string, LevelStats> {
  const out: Record<string, LevelStats> = {};
  for (const k of new Set([...Object.keys(oldL), ...Object.keys(inc)])) {
    const a = { ...emptyLevelStats(), ...(oldL[k] ?? {}) }, b = { ...emptyLevelStats(), ...(inc[k] ?? {}) };
    const lv = emptyLevelStats();
    for (const f of LEVEL_STAT_KEYS) lv[f] = LEVEL_MIN_FIELDS.has(f) ? minSet(a[f], b[f]) : Math.max(a[f], b[f]);
    out[k] = lv;
  }
  return out;
}

function merge(oldS: UserStats, inc: UserStats): UserStats {
  const bestTimes = { ...oldS.bestTimes };
  for (const [k, v] of Object.entries(inc.bestTimes)) bestTimes[k] = bestTimes[k] ? Math.min(bestTimes[k], v) : v;
  return {
    totalCaught: Math.max(oldS.totalCaught, inc.totalCaught),
    distinctSpecies: Math.max(oldS.distinctSpecies, inc.distinctSpecies),
    shinyCaught: Math.max(oldS.shinyCaught, inc.shinyCaught),
    completedLevels: [...new Set([...oldS.completedLevels, ...inc.completedLevels])].sort((a, b) => a - b),
    bestTimes,
    kyogreCaught: Math.max(oldS.kyogreCaught, inc.kyogreCaught),
    wailordCaught: Math.max(oldS.wailordCaught, inc.wailordCaught),
    // documents written before this field existed read as {} (retired scalars on old documents are dropped here)
    levels: mergeLevels(oldS.levels ?? {}, inc.levels),
    bossParties: mergeBossParties(oldS.bossParties ?? {}, inc.bossParties ?? {}),
    bossCatches: mergeBossCatches(oldS.bossCatches ?? {}, inc.bossCatches ?? {}),
    caught: mergeCaught(oldS.caught ?? [], inc.caught ?? []),
    career: mergeCareer(oldS.career ?? emptyCareer(), inc.career ?? emptyCareer()),
    profile: oldS.profile,
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!methodGuard(req, res, 'POST')) return;
  const doc = await requireUser(req);
  if (!doc) return sendJson(res, 401, { error: 'not_signed_in' });
  const body = (await readJson(req, SAVE_MAX_BYTES + 64 * 1024)) as Record<string, unknown> | null;
  if (!body) return sendJson(res, 400, { error: 'bad_body' });
  const merged = merge(doc.stats, sanitize(body));
  merged.profile = verifyProfile(body.profile, merged, doc.stats.profile);
  doc.stats = merged;
  doc.updatedAt = Date.now();
  await putJSON(userKey(doc.username), doc);
  const cloud = body.save === undefined ? null : parseCloudSave(body.save, body.saveAt);
  const saveAt = cloud ? await storeCloudSave(doc.username, cloud) : null;
  sendJson(res, 200, { stats: doc.stats, saveAt });
}
