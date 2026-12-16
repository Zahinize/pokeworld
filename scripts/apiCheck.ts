/**
 * End-to-end checks for the account/leaderboard API against the fs storage backend:
 * a real node:http server routes /api/* to the same handlers Vercel runs.
 * Run with `npm run check:api`.
 */
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

process.env.DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'pokeworld-api-'));
delete process.env.BLOB_READ_WRITE_TOKEN;

// import AFTER env is set (store.ts reads env lazily anyway, but be safe)
const signup = (await import('../api/auth/signup')).default;
const login = (await import('../api/auth/login')).default;
const logout = (await import('../api/auth/logout')).default;
const me = (await import('../api/auth/me')).default;
const stats = (await import('../api/stats')).default;
const leaderboard = (await import('../api/leaderboard')).default;
const profile = (await import('../api/profile')).default;

const routes: Record<string, (req: any, res: any) => Promise<void> | void> = {
  '/api/auth/signup': signup, '/api/auth/login': login, '/api/auth/logout': logout,
  '/api/auth/me': me, '/api/stats': stats, '/api/leaderboard': leaderboard, '/api/profile': profile,
};

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://x').pathname;
  const h = routes[pathname];
  if (!h) { res.statusCode = 404; return res.end('{}'); }
  try { await h(req, res); if (!res.writableEnded) res.end(); }
  catch (e) { console.error(e); res.statusCode = 500; res.end('{}'); }
});
await new Promise<void>((r) => server.listen(0, r));
const port = (server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;

let failures = 0;
const ok = (m: string) => console.log('  ✓', m);
const fail = (m: string) => { failures++; console.error('  ✗', m); };
const expect = (cond: boolean, m: string) => (cond ? ok(m) : fail(m));

async function call(pathname: string, opts: { method?: string; body?: unknown; cookie?: string } = {}) {
  const r = await fetch(base + pathname, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.cookie ? { cookie: opts.cookie } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const setCookie = r.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  return { status: r.status, json: (await r.json().catch(() => null)) as any, cookie };
}

console.log('API checks (fs backend at', process.env.DATA_DIR, ')');

// ---- signup / login ----
const s1 = await call('/api/auth/signup', { body: { username: 'Ash_K', password: 'pikachu123', displayName: 'Ash Ketchum' } });
expect(s1.status === 201 && s1.json?.user?.username === 'ash_k', 'signup 201, identity lowercased');
expect(!!s1.cookie && s1.cookie.startsWith('pw_session='), 'signup sets session cookie');
expect(!JSON.stringify(s1.json).includes('passwordHash'), 'response never leaks the hash');

const dup = await call('/api/auth/signup', { body: { username: 'ash_k', password: 'whatever123' } });
expect(dup.status === 409, 'duplicate username (case-insensitive) → 409');

const badpw = await call('/api/auth/login', { body: { username: 'ash_k', password: 'wrong-pass' } });
expect(badpw.status === 401, 'wrong password → 401');
const ghost = await call('/api/auth/login', { body: { username: 'nobody', password: 'wrong-pass' } });
expect(ghost.status === 401, 'unknown user → same 401');

const li = await call('/api/auth/login', { body: { username: 'ASH_K', password: 'pikachu123' } });
expect(li.status === 200 && !!li.cookie, 'login works case-insensitively, sets cookie');

const me1 = await call('/api/auth/me', { cookie: li.cookie });
expect(me1.status === 200 && me1.json.user.displayName === 'Ash Ketchum', 'me with cookie → user');
const me2 = await call('/api/auth/me');
expect(me2.status === 401, 'me without cookie → 401');
const forged = await call('/api/auth/me', { cookie: 'pw_session=ash_k.9999999999.forgedsig' });
expect(forged.status === 401, 'forged session signature rejected');

// ---- stats merge ----
const L1 = { flawless: 1, bestBalls: 12, bestHaul: 9 };
const snap1 = {
  totalCaught: 30, distinctSpecies: 12, shinyCaught: 2, completedLevels: [1, 2], bestTimes: { '1': 120, '2': 300 }, kyogreCaught: 1, wailordCaught: 1,
  ballsThrown: 60, ballCatches: 27, flawlessClears: 1, treasures: 5, bossesDefeated: 2,
  levels: { '1': L1, '2': { ...L1, bestBalls: 0 }, 'x': L1, '7': 'junk' },
  // the catching parties: a seventh token is cut, a junk token dropped, an unknown boss ignored
  bossParties: { kyogre: ['gyarados__shiny', 'kingdra', 'lapras', 'feraligatr', 'drednaw__shiny', 'barraskewda', 'seventh'], wailord: ['bad token!', 'lapras', 7], dondozo: ['x'] },
  // the latest catches: four posted → three kept newest first; junk entries, future times and junk tokens dropped
  bossCatches: { kyogre: [{ party: ['kingdra'], at: 1_700_000_000_000 }, { party: ['lapras', 'bad token!'], at: 1_700_000_300_000 }, { party: ['gyarados__shiny'], at: 1_700_000_200_000 }, { party: ['wingull'], at: 1_700_000_100_000 }, { party: ['kyogre'], at: 9_999_999_999_999 }, 'junk'], wailord: [{ party: [], at: 5 }, { party: ['lapras'], at: 0 }, { party: ['kingdra'], at: -1 }], dondozo: [{ party: ['x'], at: 1 }] },
  // the profile page: every caught token, the partner career, the card (a frame the stats don't unlock yet)
  caught: ['gyarados__shiny', 'kingdra', 'lapras', 'feraligatr', 'drednaw__shiny', 'barraskewda', 'kyogre', 'wailord', 'bad token!', 7, 'kingdra'],
  career: { damageDealt: 5000, kos: 40, dives: 3, partners: [{ t: 'kingdra', dealt: 3000, kos: 25, dives: 3 }, { t: 'gyarados__shiny', dealt: 2000, kos: 15, dives: 2 }, { t: 'bad token!', dealt: 1 }], moves: [{ m: 'hydroPump', n: 120 }, { m: 'bad move!', n: 3 }, { m: 'surf', n: 'x' }] },
  profile: { avatar: { kind: 'pokemon', token: 'gyarados__shiny', emotion: 'Joyous' }, frame: 'dexmaster' },
};
const p1 = await call('/api/stats', { body: snap1, cookie: li.cookie });
expect(p1.status === 200 && p1.json.stats.totalCaught === 30, 'stats snapshot stored');
expect(p1.json.stats.ballsThrown === undefined && p1.json.stats.treasures === undefined && p1.json.stats.levels['1'].bestHaul === 9, 'retired scalars (Sharpshooters & co.) dropped, per-level records stored');
expect(JSON.stringify(Object.keys(p1.json.stats.levels).sort()) === '["1","2"]', 'sanitize drops non-level keys and non-object levels');
{
  const c = p1.json.stats.career, pr = p1.json.stats.profile;
  expect(JSON.stringify(p1.json.stats.caught) === '["barraskewda","drednaw__shiny","feraligatr","gyarados__shiny","kingdra","kyogre","lapras","wailord"]', 'caught list: sorted, deduped, junk dropped');
  expect(c.damageDealt === 5000 && c.kos === 40 && c.dives === 3 && c.partners.length === 2 && c.partners[0].t === 'kingdra' && c.moves.length === 1 && c.moves[0].n === 120, 'career stored; junk partners / moves dropped');
  expect(pr.frame === 'driftwood' && pr.avatar.kind === 'pokemon' && pr.avatar.token === 'gyarados__shiny' && pr.avatar.emotion === 'Joyous', 'profile: a frame the stats do not unlock falls back to driftwood; a caught avatar is kept');
}
expect(p1.json.stats.bossParties.kyogre.length === 6 && p1.json.stats.bossParties.kyogre[5] === 'barraskewda' && JSON.stringify(p1.json.stats.bossParties.wailord) === '["lapras"]' && !('dondozo' in p1.json.stats.bossParties), 'boss parties: six tokens max, junk tokens and unknown bosses dropped');
expect(JSON.stringify(p1.json.stats.bossCatches) === JSON.stringify({ kyogre: [{ party: ['lapras'], at: 1_700_000_300_000 }, { party: ['gyarados__shiny'], at: 1_700_000_200_000 }, { party: ['wingull'], at: 1_700_000_100_000 }], wailord: [{ party: ['lapras'], at: 0 }] }), 'boss catches: three kept newest first; an undated (at 0) legacy catch kept; junk, empty, negative, future and unknown-boss entries dropped');

// a LOWER re-post (cleared localStorage) must not regress anything; better bestTime must win
const p2 = await call('/api/stats', { body: {
  totalCaught: 5, distinctSpecies: 3, shinyCaught: 0, completedLevels: [3], bestTimes: { '1': 90 }, kyogreCaught: 0, wailordCaught: 0,
  ballsThrown: 10, ballCatches: 1, flawlessClears: 0, treasures: 'nope', bossesDefeated: -4,
  levels: { '1': { flawless: 0, bestBalls: 7, bestHaul: 2 }, '2': { bestBalls: 9 }, '3': { bestHaul: 1 } },
  bossParties: { kyogre: [], wailord: ['kingdra'] },
  bossCatches: { kyogre: [{ party: ['kingdra'], at: 1_700_000_400_000 }, { party: ['lapras'], at: 1_700_000_300_000 }], wailord: [{ party: ['kingdra'], at: 1_700_000_500_000 }] },
  caught: ['kingdra'],
  career: { damageDealt: 100, kos: 50, dives: 1, partners: [{ t: 'kingdra', dealt: 3500, kos: 1, dives: 1 }, { t: 'lapras', dealt: 10, kos: 0, dives: 1 }], moves: [{ m: 'hydroPump', n: 5 }, { m: 'iceBeam', n: 9 }] },
  profile: { avatar: { kind: 'trainer', id: 'misty' }, frame: 'kelp' },
}, cookie: li.cookie });
const st = p2.json.stats;
expect(st.totalCaught === 30 && st.shinyCaught === 2 && st.kyogreCaught === 1, 'max-merge: counters never regress');
expect(JSON.stringify(st.completedLevels) === '[1,2,3]', 'completedLevels union');
expect(st.bestTimes['1'] === 90 && st.bestTimes['2'] === 300, 'bestTimes take the minimum');
expect(st.levels['1'].flawless === 1 && st.levels['1'].bestHaul === 9, 'per-level counts max-merge');
expect(st.levels['1'].bestBalls === 7 && st.levels['2'].bestHaul === 9, 'fewest balls: a better value wins; a 0 never overrides a record');
expect(st.levels['2'].bestBalls === 9, 'fewest balls: a real value replaces an unset 0');
expect(st.bossParties.kyogre.length === 6 && JSON.stringify(st.bossParties.wailord) === '["kingdra"]', 'boss parties: the latest non-empty party wins, an empty one never erases');
expect(st.bossCatches.kyogre.map((c: { at: number }) => c.at).join() === '1700000400000,1700000300000,1700000200000' && st.bossCatches.wailord.map((c: { at: number }) => c.at).join() === '1700000500000,0', 'boss catches: union by time + party, newest three kept across posts, the undated legacy catch last');
{
  const c = st.career, p = c.partners;
  expect(c.damageDealt === 5000 && c.kos === 50 && c.dives === 3, 'career totals max-merge');
  expect(p.length === 3 && p[0].t === 'kingdra' && p[0].dealt === 3500 && p[0].kos === 25 && p[0].dives === 3 && p[2].t === 'lapras', 'career partners: max per field per token, union, ranked by damage');
  expect(c.moves.length === 2 && c.moves[0].m === 'hydroPump' && c.moves[0].n === 120 && c.moves[1].n === 9, 'career moves: max per move, ranked');
  expect(st.profile.frame === 'kelp' && st.profile.avatar.kind === 'trainer' && st.profile.avatar.id === 'misty', 'profile: an unlocked frame (L2 cleared) is kept; the latest valid card replaces the old');
  expect(st.caught.length === 8, 'caught list: union, never shrinks');
}
expect(JSON.stringify(Object.keys(st.levels).sort()) === '["1","2","3"]' && st.levels['3'].bestHaul === 1 && st.levels['3'].flawless === 0, 'level keys union, missing fields default to 0');
const noAuth = await call('/api/stats', { body: snap1 });
expect(noAuth.status === 401, 'stats without session → 401');

// ---- cloud save: the whole save rides with the stats post, last writer wins, handed back on login / me ----
{
  const saveA = { version: 1, trainer: { id: 'ash' }, progression: { unlockedLevel: 4, completedLevels: [1, 2, 3] }, collection: { kingdra: { speciesId: 'kingdra', seen: true, caught: 3 } } };
  const c1 = await call('/api/stats', { body: { save: saveA, saveAt: 1_700_000_000_000 }, cookie: li.cookie });
  expect(c1.status === 200 && c1.json.saveAt === 1_700_000_000_000 && c1.json.stats.totalCaught === 30, 'a save-only post: stored, saveAt echoed, the merged stats untouched');
  const li2 = await call('/api/auth/login', { body: { username: 'ash_k', password: 'pikachu123' } });
  expect(li2.json.save?.at === 1_700_000_000_000 && li2.json.save.data.trainer.id === 'ash' && li2.json.save.data.progression.unlockedLevel === 4, 'login returns the cloud save (a fresh device restores the journey)');
  const me3 = await call('/api/auth/me', { cookie: li.cookie });
  expect(me3.json.save?.at === 1_700_000_000_000 && me3.json.save.data.collection.kingdra.caught === 3, 'me returns the cloud save');
  const stale = await call('/api/stats', { body: { save: { ...saveA, trainer: { id: 'misty' } }, saveAt: 1_699_999_999_000 }, cookie: li.cookie });
  const after = await call('/api/auth/me', { cookie: li.cookie });
  expect(stale.json.saveAt === 1_700_000_000_000 && after.json.save.data.trainer.id === 'ash', 'an older save never overwrites a newer one (saveAt on record echoed)');
  const newer = await call('/api/stats', { body: { save: { ...saveA, progression: { unlockedLevel: 4, completedLevels: [1, 2, 3, 4] } }, saveAt: 1_700_000_001_000 }, cookie: li.cookie });
  expect(newer.json.saveAt === 1_700_000_001_000 && (await call('/api/auth/me', { cookie: li.cookie })).json.save.data.progression.completedLevels.length === 4, 'a newer save replaces the stored one');
  const freshDevice = await call('/api/stats', { body: { save: { version: 1, trainer: { id: 'misty' }, progression: { unlockedLevel: 1, completedLevels: [] }, stats: { totalCaught: 0 } }, saveAt: 1_800_000_000_000 }, cookie: li.cookie });
  expect(freshDevice.json.saveAt === 1_700_000_001_000 && (await call('/api/auth/me', { cookie: li.cookie })).json.save.data.progression.completedLevels.length === 4, "a fresh device's empty save, though written later, never displaces the journey (progress rank wins)");
  const ahead = await call('/api/stats', { body: { save: { ...saveA, progression: { unlockedLevel: 4, completedLevels: [1, 2, 3, 4] }, stats: { totalCaught: 1 } }, saveAt: 1_600_000_000_000 }, cookie: li.cookie });
  expect(ahead.json.saveAt === 1_600_000_000_000, 'a copy with one more catch replaces the stored one even with an older write time');
  const back = await call('/api/stats', { body: { save: { ...saveA, progression: { unlockedLevel: 4, completedLevels: [1, 2, 3, 4] }, stats: { totalCaught: 1 } }, saveAt: 1_700_000_001_000 }, cookie: li.cookie });
  expect(back.json.saveAt === 1_700_000_001_000, 'a level copy written later takes over');
  const junk = await call('/api/stats', { body: { save: 'not a save', saveAt: 1_700_000_002_000 }, cookie: li.cookie });
  const noStamp = await call('/api/stats', { body: { save: saveA }, cookie: li.cookie });
  const huge = await call('/api/stats', { body: { save: { ...saveA, pad: 'x'.repeat(210_000) }, saveAt: 1_700_000_003_000 }, cookie: li.cookie });
  expect(junk.status === 200 && junk.json.saveAt === null && noStamp.json.saveAt === null && huge.status === 200 && huge.json.saveAt === null, 'junk, unstamped or oversized saves are ignored; the stats post still succeeds');
  expect((await call('/api/auth/me', { cookie: li.cookie })).json.save.at === 1_700_000_001_000 && (await call('/api/auth/me', { cookie: li.cookie })).json.save.data.stats.totalCaught === 1, 'the stored save survives the ignored posts');
  const pr0 = await call('/api/profile?u=ash_k');
  expect(!JSON.stringify(pr0.json).includes('"save"') && !JSON.stringify(pr0.json).includes('kingdra":{'), 'the public profile never carries the cloud save');
  const saves = await fs.readdir(path.join(process.env.DATA_DIR!, 'saves'));
  expect(saves.length === 1 && /^[0-9a-f]{64}\.json$/.test(saves[0]), 'cloud saves stored under their own HMAC keys, apart from the user docs');
}

// ---- second user + leaderboard ----
const s2 = await call('/api/auth/signup', { body: { username: 'misty', password: 'starmie12345' } });
await call('/api/stats', { body: {
  totalCaught: 99, distinctSpecies: 40, shinyCaught: 5, completedLevels: [1, 2, 3, 4], bestTimes: { '1': 60, '2': 60, '3': 60, '4': 60 }, kyogreCaught: 3, wailordCaught: 0,
  ballsThrown: 40, ballCatches: 40, flawlessClears: 3, treasures: 0, bossesDefeated: 6,
  levels: { '1': { flawless: 2, bestBalls: 5, bestHaul: 12 } },
  caught: ['lapras'],
  profile: { avatar: { kind: 'pokemon', token: 'kyogre', emotion: 'Normal' }, frame: 'tide' },
}, cookie: s2.cookie });
{
  const mp = await call('/api/auth/me', { cookie: s2.cookie });
  expect(mp.json.user.stats.profile.frame === 'tide' && mp.json.user.stats.profile.avatar === null, 'profile: Tide unlocked by a Kyogre catch; an avatar not among the caught tokens is dropped');
}

const lb = await call('/api/leaderboard');
expect(lb.status === 200 && Array.isArray(lb.json.boards.topCatchers), 'leaderboard responds');
expect(lb.json.boards.topCatchers[0]?.username === 'misty' && lb.json.boards.topCatchers[0]?.value === 99, 'top catchers ranked by totalCaught');
expect(lb.json.boards.levelCompletion[0]?.username === 'misty' && lb.json.boards.levelCompletion[0]?.value === 4 && lb.json.boards.levelCompletion[0]?.detail === 'best 4:00', 'level completion ranked by DISTINCT completed levels, best-time detail');
expect(lb.json.boards.kyogre[0]?.username === 'misty' && lb.json.boards.kyogre.length === 2, 'kyogre board: both catchers, misty first');
expect(lb.json.boards.wailord.length === 1 && lb.json.boards.wailord[0]?.username === 'ash_k', 'wailord board excludes zero-catch users');
{
  const mine = lb.json.boards.kyogre.find((r: any) => r.username === 'ash_k'), theirs = lb.json.boards.kyogre.find((r: any) => r.username === 'misty');
  expect(mine?.party?.length === 6 && mine.party[0] === 'gyarados__shiny' && theirs && !('party' in theirs) && JSON.stringify(lb.json.boards.wailord[0].party) === '["kingdra"]' && !('party' in lb.json.boards.topCatchers[0]), 'catchers boards carry the catching party; a user without one has no party field; other boards never do');
}
const b = lb.json.boards;
expect(b.shinyHunters[0]?.username === 'misty' && b.shinyHunters[0]?.value === 5 && b.speciesCollectors[1]?.value === 12, 'shiny hunters and species collectors boards');
expect(!('speedrunners' in b) && !('sharpshooters' in b) && !('ironTrainers' in b) && !('treasureHunters' in b) && !('bossSlayers' in b) && Object.keys(b).length === 6, 'retired boards absent: exactly six global boards');
const l1 = lb.json.levels['1'], l2 = lb.json.levels['2'];
expect(l1.fastestDive[0]?.username === 'misty' && l1.fastestDive[0]?.value === 60 && l1.fastestDive[1]?.value === 90, 'level 1 fastest dive ascending');
expect(l1.fewestBalls[0]?.value === 5 && l1.fewestBalls[1]?.value === 7 && l2.fewestBalls.length === 1 && l2.fewestBalls[0]?.value === 9, 'fewest balls ascending; an unset 0 is left off');
expect(l1.biggestHaul[0]?.value === 12 && l1.biggestHaul[1]?.value === 9 && l1.flawless[0]?.value === 2 && l1.flawless[1]?.value === 1 && l2.flawless.length === 1, 'biggest haul and flawless clears rank by their field, zeros left off');
expect(JSON.stringify(Object.keys(l2).sort()) === '["biggestHaul","fastestDive","fewestBalls","flawless"]' && lb.json.levels['4'].biggestHaul.length === 0, 'exactly four boards per level, empty where nobody dived');
expect(!JSON.stringify(lb.json).includes('passwordHash') && !JSON.stringify(lb.json).includes('salt'), 'leaderboard leaks no secrets');
{
  const tc = lb.json.boards.topCatchers;
  expect(tc[1]?.username === 'ash_k' && tc[1].avatar?.kind === 'trainer' && tc[1].avatar.frame === 'kelp' && !('avatar' in tc[0]) && l1.fastestDive[1]?.avatar?.frame === 'kelp', 'rows on every board carry the framed avatar; a trainer without one has no avatar field');
}

// ---- public profile ----
const pr = await call('/api/profile?u=ASH_K');
expect(pr.status === 200 && pr.json.user.username === 'ash_k' && pr.json.user.displayName === 'Ash Ketchum' && typeof pr.json.user.createdAt === 'number' && typeof pr.json.user.title === 'string', 'profile 200: name, joined date, title');
expect(pr.json.user.stats.career.partners[0].t === 'kingdra' && pr.json.user.stats.profile.frame === 'kelp' && pr.json.user.stats.bossParties.kyogre.length === 6 && pr.json.user.stats.bossCatches.kyogre.length === 3 && pr.json.user.stats.caught.length === 8, 'profile carries career, card, boss parties, boss catches and caught list');
expect(!JSON.stringify(pr.json).includes('passwordHash') && !JSON.stringify(pr.json).includes('"salt"'), 'profile leaks no secrets');
expect((await call('/api/profile?u=nobody')).status === 404 && (await call('/api/profile?u=bad%20name!')).status === 400 && (await call('/api/profile')).status === 400, 'profile: 404 unknown, 400 malformed or missing');

// ---- storage layout: user files must be HMAC-keyed, not username-named ----
const files = await fs.readdir(path.join(process.env.DATA_DIR!, 'users'));
expect(files.length === 2 && files.every((f) => /^[0-9a-f]{64}\.json$/.test(f)), 'user docs stored under HMAC keys (no guessable names)');

// ---- one board in full (?board=), with the caller's own rank ----
{
  // 15 filler trainers written straight to the store (HTTP signups would trip the shared sign-in rate limit)
  const { putJSON } = await import('../api/_lib/store');
  const { userKey, emptyStats } = await import('../api/_lib/auth');
  const { TOP, QUERY_TOP } = await import('../api/leaderboard');
  for (let i = 1; i <= 15; i++) await putJSON(userKey(`filler${i}`), { v: 1, username: `filler${i}`, displayName: `Filler ${i}`, passwordHash: 'x', salt: 'x', createdAt: i, updatedAt: i, stats: { ...emptyStats(), totalCaught: 100 + i } });
  expect(TOP === 15 && QUERY_TOP === 100, 'bundle rows capped at 15, a board query at 100');
  const bq = await call('/api/leaderboard?board=topCatchers', { cookie: li.cookie });
  expect(bq.status === 200 && bq.json.board === 'topCatchers' && bq.json.rows.length === 17 && bq.json.total === 17 && bq.json.rows[0].username === 'filler15', 'board query: every trainer on the board, best first');
  expect(bq.json.me?.rank === 17 && bq.json.me.value === 30, 'board query: the signed-in caller gets their own rank');
  const bq2 = await call('/api/leaderboard?board=topCatchers');
  expect(bq2.status === 200 && !('me' in bq2.json), 'board query without a session has no me');
  const bl = await call('/api/leaderboard?board=fastestDive&level=1', { cookie: li.cookie });
  expect(bl.json.level === 1 && bl.json.rows.length === 2 && bl.json.rows[0].username === 'misty' && bl.json.me?.rank === 2 && bl.json.me.value === 90, 'level board query ranks ascending with the caller\'s rank');
  expect((await call('/api/leaderboard?board=nope')).status === 400 && (await call('/api/leaderboard?board=fastestDive')).status === 400 && (await call('/api/leaderboard?board=topCatchers&level=9')).status === 400, 'board query: unknown board, missing or bad level → 400');
}

// ---- logout ----
const lo = await call('/api/auth/logout', { method: 'POST', cookie: li.cookie });
expect(lo.status === 200 && lo.cookie === 'pw_session=', 'logout clears the cookie');

server.close();
await fs.rm(process.env.DATA_DIR!, { recursive: true, force: true });
if (failures) { console.error(`\n${failures} API check(s) FAILED`); process.exit(1); }
console.log('\nAPI checks passed.');
