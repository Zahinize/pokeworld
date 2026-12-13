/**
 * Leaderboard sync: derive a full stats snapshot from the local save and push it,
 * fire-and-forget. Full snapshots + server-side max-merge make every push idempotent.
 */
import type { SaveData } from '@/persistence/schema';
import { baseSpeciesId, isShinyToken } from '@/data/species';
import { useStore } from '@/state/store';
import { apiPushStats } from './api';
import { useAuth } from '@/state/auth';
import type { FrameInputs } from '@/data/frames';

/** How many partners / moves the career sync carries (the server keeps the same caps). */
export const CAREER_SYNC_PARTNERS = 12;
export const CAREER_SYNC_MOVES = 6;

/** The counts the boards and the frame rules read, derived from the collection. */
export function deriveCounts(save: SaveData) {
  let shinyCaught = 0, kyogreCaught = 0, wailordCaught = 0;
  const species = new Set<string>();
  const caught: string[] = [];
  for (const [token, entry] of Object.entries(save.collection)) {
    if (!entry || entry.caught <= 0) continue;
    const base = baseSpeciesId(token);
    species.add(base); caught.push(token);
    if (isShinyToken(token)) shinyCaught += entry.caught;
    if (base === 'kyogre') kyogreCaught += entry.caught;
    if (base === 'wailord') wailordCaught += entry.caught;
  }
  const flawless = Object.values(save.progression.levels).reduce((s, l) => s + (l?.flawless ?? 0), 0);
  return { shinyCaught, kyogreCaught, wailordCaught, distinctSpecies: species.size, caught: caught.sort(), flawless };
}
/** What the frame unlock rules read, from the local save. */
export function frameInputsFromSave(save: SaveData): FrameInputs {
  const c = deriveCounts(save);
  return { completedLevels: save.progression.completedLevels, kyogreCaught: c.kyogreCaught, wailordCaught: c.wailordCaught, flawless: c.flawless, shinyCaught: c.shinyCaught, distinctSpecies: c.distinctSpecies, caught: c.caught };
}
/** The avatar a save shows: the picked one, else the trainer picture. */
export const ownAvatar = (save: SaveData) => save.profile.avatar ?? (save.trainer ? { kind: 'trainer' as const, id: save.trainer.id } : null);
/** The career as synced: totals plus the top partners / moves. */
export function careerSnapshot(save: SaveData) {
  const c = save.career;
  const partners = Object.entries(c.partners).sort((a, b) => b[1].dealt - a[1].dealt).slice(0, CAREER_SYNC_PARTNERS)
    .map(([t, p]) => ({ t, dealt: p.dealt, kos: p.kos, dives: p.dives }));
  const moves = Object.entries(c.moves).sort((a, b) => b[1] - a[1]).slice(0, CAREER_SYNC_MOVES).map(([m, n]) => ({ m, n }));
  return { damageDealt: c.damageDealt, kos: c.kos, dives: save.stats.runsEnded, partners, moves };
}

export function buildSnapshot(save: SaveData) {
  const { shinyCaught, kyogreCaught, wailordCaught, distinctSpecies, caught } = deriveCounts(save);
  const st = save.stats;
  return {
    totalCaught: st.totalCaught,
    distinctSpecies,
    shinyCaught,
    completedLevels: save.progression.completedLevels,
    bestTimes: save.progression.bestTimes,
    kyogreCaught,
    wailordCaught,
    // the per-level boards (flawless, bestBalls, bestHaul; Fastest Dive reads bestTimes)
    levels: save.progression.levels,
    // the party fielded at the last Kyogre / Wailord catch (portraits on the Catchers boards)
    bossParties: save.bossParties ?? {},
    // the latest catches per boss with their times (the trainer card's Boss teams)
    bossCatches: save.bossCatches ?? {},
    // the profile page: every caught token (the avatar pool and the Primal frame), the partner career, the card
    caught,
    career: careerSnapshot(save),
    profile: { avatar: ownAvatar(save), frame: save.profile.frame },
  };
}

let timer: ReturnType<typeof setTimeout> | null = null;
let lastPush = 0;

/** Push now (level completions, dive results, login) or trailing-throttled (catch spam). */
export function pushStats(immediate = false) {
  if (useAuth.getState().status !== 'authed') return;
  const doPush = () => {
    lastPush = Date.now();
    apiPushStats(buildSnapshot(useStore.getState().save));
  };
  if (immediate) { if (timer) { clearTimeout(timer); timer = null; } doPush(); return; }
  if (timer) return;
  const wait = Math.max(0, 15_000 - (Date.now() - lastPush));
  timer = setTimeout(() => { timer = null; doPush(); }, wait);
}

/** Wire save-change listeners once at app boot. */
export function startSync() {
  let prevCaught = -1, prevLevels = -1, prevRuns = -1, prevProfile = '';
  useStore.subscribe((s) => {
    const profile = JSON.stringify(s.save.profile); // a new avatar or frame shows on the boards after the next push
    if (prevProfile && profile !== prevProfile) pushStats();
    prevProfile = profile;
    const caught = s.save.stats.totalCaught;
    const levels = s.save.progression.completedLevels.length;
    const runs = s.save.stats.runsEnded; // a dive ended (cleared or wiped): its records are final, push them now
    if ((prevLevels !== -1 && levels !== prevLevels) || (prevRuns !== -1 && runs !== prevRuns)) pushStats(true);
    else if (prevCaught !== -1 && caught !== prevCaught) pushStats();
    prevCaught = caught; prevLevels = levels; prevRuns = runs;
  });
}
