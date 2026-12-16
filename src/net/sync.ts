/**
 * Leaderboard sync: derive a full stats snapshot from the local save and push it,
 * fire-and-forget. Full snapshots + server-side max-merge make every push idempotent.
 * The same post carries the WHOLE save as the account's cloud save; login and the background /me hand it back,
 * and `adoptCloudSave` takes it over when this device has never played as that trainer or the cloud copy is
 * newer (USER FEEDBACK 2026-12-16: a login on a fresh device must restore the journey, never restart it).
 */
import type { SaveData } from '@/persistence/schema';
import { lastSavedAt, migrateSave, saveGame } from '@/persistence';
import { saveSupersedes } from '@/persistence/progress';
import { baseSpeciesId, isShinyToken } from '@/data/species';
import { useStore } from '@/state/store';
import { apiPushStats, type CloudSave } from './api';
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
    // the cloud save: the whole save, stamped with this device's last local write (last writer wins on the server)
    save,
    saveAt: lastSavedAt(),
  };
}

/** Whether a device should take the cloud save over its own: always when it has never played as this trainer
 *  (`status` 'new'), otherwise only when the cloud copy supersedes the local one — further along, or level with it
 *  and written later (`saveSupersedes`; a fresh device's empty save can never displace a journey). */
export const shouldAdoptCloudSave = (status: 'new' | 'loaded' | 'recovered', local: { at: number; data: unknown }, remote: CloudSave | null): boolean =>
  !!remote && (status === 'new' || saveSupersedes(remote, local));

/** The screens where the save is live in a dive: never swap it underneath one. */
const IN_DIVE = new Set(['brief', 'play', 'complete', 'defeat', 'arena']);

/** Take the account's cloud save over the local one when it is the one to keep; returns whether it did. The adopted
 *  save is repaired by `migrateSave`, written under this trainer's local key and booted. A device that already had
 *  a save keeps its own settings (quality, audio, battery saver are per device). */
export function adoptCloudSave(remote: CloudSave | null): boolean {
  const st = useStore.getState();
  if (!shouldAdoptCloudSave(st.loadStatus, { at: lastSavedAt(), data: st.save }, remote) || IN_DIVE.has(st.screen)) return false;
  const incoming = migrateSave(remote!.data);
  saveGame(st.loadStatus === 'new' ? incoming : { ...incoming, settings: st.save.settings });
  st.boot();
  return true;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let lastPush = 0;

/** Push now (level completions, dive results, login, the page hiding) or trailing-throttled (catch spam and every other
 *  save change). `keepalive` lets a push fired as the page hides outlive it. */
export function pushStats(immediate = false, keepalive = false) {
  if (useAuth.getState().status !== 'authed') return;
  const doPush = () => {
    lastPush = Date.now();
    apiPushStats(buildSnapshot(useStore.getState().save), keepalive);
  };
  if (immediate) { if (timer) { clearTimeout(timer); timer = null; } doPush(); return; }
  if (timer) return;
  const wait = Math.max(0, 15_000 - (Date.now() - lastPush));
  timer = setTimeout(() => { timer = null; doPush(); }, wait);
}

/** Wire the save-change listener once at app boot: EVERY change to the save reaches the cloud (USER RULING
 *  2026-12-16 — progress lives in the DB, localStorage is a cache). Level clears, dive results and a trainer pick go
 *  up at once; everything else (catches, inventory, loot, party, run progress, settings, the card) rides the throttle. */
export function startSync() {
  let prev = useStore.getState().save;
  useStore.subscribe((s) => {
    if (s.save === prev) return; // HUD ticks and screen changes leave the save object alone
    const was = prev; prev = s.save;
    const milestone = s.save.progression.completedLevels.length !== was.progression.completedLevels.length
      || s.save.stats.runsEnded !== was.stats.runsEnded // a dive ended (cleared or wiped): its records are final
      || s.save.trainer?.id !== was.trainer?.id;        // a new account's first choice must not wait on a catch
    pushStats(milestone);
  });
}
