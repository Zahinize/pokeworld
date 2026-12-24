/**
 * Global app/UI state. Gameplay simulation lives outside React (GameSession);
 * the store receives event-driven, throttled updates for the UI.
 */
import { DEV_HOOKS } from '@/devHooks';
import { create } from 'zustand';
import { legacyKit } from '@/data/kits';
import type { BallId } from '@/data/types';
import { BALLS, BALL_ORDER, STARTING_INVENTORY } from '@/data/balls';
import { loadGame, saveGame, resetGame, emptyLevelStats, type SaveData, type CollectionEntry, type Settings, type CurrentRun, type LevelStats } from '@/persistence';
import { foldCareer, type BattleReportRow } from '@/persistence/career';
import { BOSS_CATCHES_KEPT } from '@/persistence/schema';
import type { Profile } from '@/data/frames';
import type { BoardKey } from '@/net/api';
import type { MissionState } from '@/engine/sim/mission';
import type { BerryHudSnapshot } from '@/engine/sim/berries';
import type { ChestHudSnapshot } from '@/engine/sim/chest';
import { SPECIES } from '@/data/species';

export type Screen = 'loading' | 'start' | 'login' | 'worlds' | 'leaderboard' | 'board' | 'profile' | 'trainer' | 'defeat' | 'menu' | 'levels' | 'brief' | 'play' | 'complete' | 'collection' | 'settings' | 'arena';

export interface Toast {
  id: number;
  kind: 'catch' | 'info' | 'warn' | 'event' | 'miss' | 'alert';
  title: string;
  body?: string;
  speciesId?: string;
  shiny?: boolean;
  missionTarget?: boolean;
  /** Item icon (a berry) shown in place of a sprite. */
  icon?: string;
  ttl: number;
  /** Which notifications reach the player (USER RULING 2026-11-18): only KOs, berries, the treasure chest and
   *  "X is hunting you!" — a toast without a channel is dropped on every platform. */
  channel?: 'ko' | 'berry' | 'chest' | 'hunt';
}

/** A slot of the berry bar (R T Y U I) or the held-item bar (G H J K). */
export interface SlotTip { bar: 'berry' | 'loot'; i: number }
/** Holding a slot's key, or pressing on the slot, this long shows its info card instead of using the item. */
export const SLOT_HOLD_MS = 350;

export interface HudState {
  ballType: BallId;
  /** 'auto' lets the game pick the ball for the current target; manual selection pins. */
  ballMode: 'auto' | 'pinned';
  lureRemaining: number;
  lureCooldown: number;
  /** Seconds of dive time left on the Poké Ball restock; null when stocked. */
  restockLeft: number | null;
  predatorAlert: boolean;
  huntingSpecies: string | null;
  timeOfDay: number;
  /** The time of day as the HUD names it (Day, Evening, Night, Dawn). */
  timeLabel: string;
  zoneLabel: string;
  depth: number;
  atRisk: string[];
  nearestTarget: { speciesId: string; distance: number; dx: number; dz: number } | null;
  playerHp: number;
  playerHitSeq: number;
  recovering: number;
  /** Lifelines left this run (hearts under the mission label). */
  lives: number;
  /** Who knocked the player out (shown on the recovery overlay); sky = a sky legendary did it. */
  koBy: { name: string; sky: boolean } | null;
  /** Riding a caught sky legendary: its species id while mounted. */
  riding: string | null;
  /** The player owns at least one rideable sky legendary. */
  rideAvail: boolean;
  /** The mount picker overlay is open. */
  ridePicker: boolean;
  party: {
    list: string[];
    downed: string[];
    active: ({ token: string; speciesId: string; shiny: boolean; hp: number; maxHp: number; /** armour left, 1 intact → 0 cracked (COMBAT.ARMOR) */ def: number; spDef: number; moves: [string, string]; moveTypes: [string, string]; cd: [number, number]; cdMax: [number, number]; dueling: boolean } | null)[];
  };
  bossBar: { name: string; hp: number; maxHp: number; def: number; spDef: number } | null;
  bossIntro: { label: string; bosses: { speciesId: string; shiny: boolean }[]; text: string; final: boolean } | null;
  swapPrompt: { slot: 0 | 1; from: string; to: string } | null;
  hint: string | null;
  /** The slingshot's predicted flight would hit a wild Pokémon right now (touch). */
  slingHot: boolean;
  /** The touch attack circle would fire right now: the crosshair is on a wild, or the team's quarry is in reach. */
  attackHot: boolean;
  /** Catching allowed right now: true on solo levels (L1/L2); never on companion levels, where the team fights everywhere. */
  catchMode: boolean;
  /** First-run tutorial banner: current step + copy; null once done/skipped. */
  tutorial: { step: string; text: string; i: number; n: number } | null;
  fps: number;
  ecoSummary: string[];
  /** The berry bar: this heart's bag, held berries, running effects and the nearest floor berry (null outside a dive). */
  berries: BerryHudSnapshot | null;
  /** The treasure chest (L1/L2): state, dwell progress, Master Ball hits, pointer, the loot bar and the equipped weapon. */
  chest: ChestHudSnapshot | null;
}

interface AppState {
  screen: Screen;
  save: SaveData;
  loadStatus: 'new' | 'loaded' | 'recovered';
  isTouch: boolean;
  /** Attract mode is loaded and rendering — menu screens float over the live reef. */
  demoLive: boolean;
  /** The arrival scene is playing: the HUD stays away and this caption (if any) is on screen. */
  arrival: { speaker: string; text: string; card?: boolean } | null | false;
  paused: boolean;
  mission: MissionState | null;
  levelId: number;
  seed: number;
  hud: HudState;
  toasts: Toast[];
  lastCatch: { speciesId: string; shiny?: boolean; missionTarget: boolean; objectiveLabel?: string } | null;
  completeStats: {
    levelId: number; total: number; caught: number; timeSec: number; ballsUsed: number; worldComplete?: boolean;
    /** Sittings the cleared run took (the clear time spans them all); 1 or undefined = played straight through. */
    sittings?: number;
    roster?: { speciesId: string; dealt: number; taken: number; kills: number; assists: number }[];
  } | null;
  overlay: 'none' | 'mission' | 'collection' | 'pause' | 'settings' | 'howto';
  /** The berry or held-item slot whose info card is showing (a key, the mouse or a finger held on it — USER 2026-12-24). */
  slotTip: SlotTip | null;

  // actions
  boot(): void;
  /** `from` is where the Settings screen's Back returns (the menu by default; the landing page sets itself). */
  setScreen(s: Screen, from?: Screen): void;
  settingsReturn: Screen;
  selectTrainer(id: string): void;
  setSettings(patch: Partial<Settings>): void;
  setInventory(inv: Record<BallId, number>): void;
  setLoot(loot: SaveData['loot']): void;
  setRestoration(secondsLeft: number | null): void;
  /** `moves`: the kit this individual spawned with (kits.caughtKit) — a new pair becomes a new party pick (CollectionEntry.kits), a repeat counts on its pick. */
  recordCatch(speciesId: string, levelId: number, moves?: [string, string]): void;
  recordSeen(speciesId: string): void;
  setCurrentRun(run: CurrentRun | null): void;
  setSavedParty(party: string[]): void;
  /** Remember the party that just caught a leaderboard boss (its Catchers board shows it as portraits). */
  setBossParty(boss: 'kyogre' | 'wailord', party: string[]): void;
  /** The trainer's card: avatar + frame (synced; the server re-checks the unlocks). */
  setProfile(profile: Profile): void;
  /** The profile screen's subject: an account username, or null for the local trainer. */
  profileUser: string | null;
  /** Where the profile's Back returns. */
  profileFrom: Screen;
  openProfile(username: string | null): void;
  /** The full-board screen's subject. */
  boardView: { key: BoardKey; levelId?: number } | null;
  openBoard(key: BoardKey, levelId?: number): void;
  completeLevel(levelId: number, timeSec: number): void;
  /** A dive ends, cleared or wiped: fold its tallies into the level records and the global counters. */
  recordRunResult(r: RunResult): void;
  resetAll(): void;
  setMission(m: MissionState | null): void;
  setLevel(levelId: number, seed: number): void;
  setHud(patch: Partial<HudState>): void;
  setSlotTip(tip: SlotTip | null): void;
  pushToast(t: Omit<Toast, 'id'>): void;
  popToast(id: number): void;
  setLastCatch(c: AppState['lastCatch']): void;
  setPaused(p: boolean): void;
  setArrival(a: { speaker: string; text: string; card?: boolean } | null | false): void;
  setOverlay(o: AppState['overlay']): void;
  setCompleteStats(s: AppState['completeStats']): void;
  setIsTouch(v: boolean): void;
  setDemoLive(v: boolean): void;
  incBallsThrown(): void;
}

/** One finished dive, as GameSession reports it. */
export interface RunResult {
  levelId: number;
  cleared: boolean;
  balls: number;
  catches: number;
  ballCatches: number;
  livesLost: number;
  treasures: number;
  /** The fielded party's battle report (empty when companions were off) and casts per move id — the career fold. */
  roster: BattleReportRow[];
  casts: Record<string, number>;
}

const levelStatsOf = (s: SaveData, levelId: number): LevelStats => s.progression.levels[String(levelId)] ?? emptyLevelStats();
const withLevel = (s: SaveData, levelId: number, lv: LevelStats): SaveData =>
  ({ ...s, progression: { ...s.progression, levels: { ...s.progression.levels, [String(levelId)]: lv } } });
/** Lower-is-better record where 0 means "none yet". */
const minRecord = (prev: number, v: number) => (prev > 0 ? Math.min(prev, v) : v);

let toastId = 1;

/** Deep equality for the small plain values the HUD holds (numbers, strings, flat objects, short arrays). */
function sameValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || depth > 4) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) { const y = b as unknown[]; if (a.length !== y.length) return false; for (let i = 0; i < a.length; i++) if (!sameValue(a[i], y[i], depth + 1)) return false; return true; }
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>, keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  for (const k of keys) if (!sameValue(x[k], y[k], depth + 1)) return false;
  return true;
}

export const useStore = create<AppState>((set, get) => ({
  screen: 'loading',
  settingsReturn: 'menu',
  profileUser: null,
  profileFrom: 'menu',
  boardView: null,
  save: loadGame().save,
  loadStatus: 'new',
  isTouch: false,
  demoLive: false,
  arrival: false,
  paused: false,
  mission: null,
  levelId: 1,
  seed: 0,
  hud: { ballType: 'pokeball', ballMode: 'auto', lureRemaining: 0, lureCooldown: 0, restockLeft: null, predatorAlert: false, huntingSpecies: null, timeOfDay: 0.4, timeLabel: 'Day', zoneLabel: '', depth: 0, atRisk: [], nearestTarget: null, playerHp: 100, playerHitSeq: 0, recovering: 0, lives: 4, koBy: null, riding: null, rideAvail: false, ridePicker: false, party: { list: [], downed: [], active: [null, null] }, bossBar: null, bossIntro: null, swapPrompt: null, hint: null, tutorial: null, slingHot: false, attackHot: false, catchMode: true, fps: 60, ecoSummary: [], berries: null, chest: null },
  toasts: [],
  lastCatch: null,
  completeStats: null,
  overlay: 'none',
  slotTip: null,

  boot() {
    const { save, status } = loadGame();
    set({ save, loadStatus: status, hud: { ...get().hud, restockLeft: save.restoration.secondsLeft } });
  },
  setScreen(screen, from) { set(from ? { screen, settingsReturn: from } : { screen }); },
  selectTrainer(id) {
    const save = { ...get().save, trainer: { id } };
    saveGame(save); set({ save });
  },
  setSettings(patch) {
    const save = { ...get().save, settings: { ...get().save.settings, ...patch } };
    saveGame(save); set({ save });
  },
  setInventory(inventory) {
    const save = { ...get().save, inventory: { ...inventory } };
    saveGame(save); set({ save });
  },
  setLoot(loot) {
    const save = { ...get().save, loot: { ...loot, ballGun: loot.ballGun ? { ...loot.ballGun } : null } };
    saveGame(save); set({ save });
  },
  setRestoration(secondsLeft) {
    const save = { ...get().save, restoration: { secondsLeft } };
    saveGame(save); set({ save, hud: { ...get().hud, restockLeft: secondsLeft } });
  },
  recordCatch(speciesId, levelId, moves) {
    const s = get().save;
    const prev: CollectionEntry = s.collection[speciesId] ?? { speciesId, seen: true, caught: 0, firstCaughtLevel: null, firstCaughtAt: null };
    const mv = moves ?? legacyKit(speciesId);
    const kits = [...(prev.kits ?? [])];
    const same = kits.findIndex((k) => k.moves[0] === mv[0] && k.moves[1] === mv[1]);
    if (same >= 0) kits[same] = { ...kits[same], n: kits[same].n + 1 }; else kits.push({ moves: mv, n: 1 });
    const entry: CollectionEntry = { ...prev, seen: true, caught: prev.caught + 1, firstCaughtLevel: prev.firstCaughtLevel ?? levelId, firstCaughtAt: prev.firstCaughtAt ?? Date.now(), kits };
    const save = { ...s, collection: { ...s.collection, [speciesId]: entry }, stats: { ...s.stats, totalCaught: s.stats.totalCaught + 1 } };
    saveGame(save); set({ save });
  },
  recordSeen(speciesId) {
    const s = get().save;
    if (s.collection[speciesId]?.seen) return;
    const entry: CollectionEntry = s.collection[speciesId] ? { ...s.collection[speciesId], seen: true } : { speciesId, seen: true, caught: 0, firstCaughtLevel: null, firstCaughtAt: null };
    const save = { ...s, collection: { ...s.collection, [speciesId]: entry } };
    saveGame(save); set({ save });
  },
  setCurrentRun(run) {
    const save = { ...get().save, currentRun: run };
    saveGame(save); set({ save });
  },
  setSavedParty(party) {
    const save = { ...get().save, party: party.slice(0, 6) };
    saveGame(save); set({ save });
  },
  setProfile(profile) {
    const save = { ...get().save, profile };
    saveGame(save); set({ save });
  },
  openProfile(username) { set((s) => ({ profileUser: username, profileFrom: s.screen === 'profile' ? s.profileFrom : s.screen, screen: 'profile' })); },
  openBoard(key, levelId) { set({ boardView: levelId === undefined ? { key } : { key, levelId }, screen: 'board' }); },
  setBossParty(boss, party) {
    const s = get().save, p = party.slice(0, 6);
    const catches = [{ party: p, at: Date.now() }, ...(s.bossCatches[boss] ?? [])].slice(0, BOSS_CATCHES_KEPT);
    const save = { ...s, bossParties: { ...s.bossParties, [boss]: p }, bossCatches: { ...s.bossCatches, [boss]: catches } };
    saveGame(save); set({ save });
  },
  completeLevel(levelId, timeSec) {
    const s = get().save;
    const completed = s.progression.completedLevels.includes(levelId) ? s.progression.completedLevels : [...s.progression.completedLevels, levelId];
    const unlocked = Math.max(s.progression.unlockedLevel, Math.min(4, levelId + 1));
    const best = s.progression.bestTimes[String(levelId)];
    const bestTimes = { ...s.progression.bestTimes, [String(levelId)]: best ? Math.min(best, timeSec) : timeSec };
    const save = { ...s, progression: { ...s.progression, unlockedLevel: unlocked, completedLevels: completed, bestTimes }, currentRun: null, stats: { ...s.stats, levelsCompleted: s.stats.levelsCompleted + 1 } };
    saveGame(save); set({ save });
  },
  recordRunResult(r) {
    const s = get().save;
    const lv = levelStatsOf(s, r.levelId);
    const flawless = r.cleared && r.livesLost === 0;
    const next: LevelStats = {
      flawless: lv.flawless + (flawless ? 1 : 0),
      bestBalls: r.cleared ? minRecord(lv.bestBalls, Math.max(1, r.balls)) : lv.bestBalls,
      bestHaul: Math.max(lv.bestHaul, r.catches), // a wiped dive's haul still counts
    };
    const save = withLevel(s, r.levelId, next);
    save.stats = {
      ...s.stats,
      ballCatches: s.stats.ballCatches + r.ballCatches,
      flawlessClears: s.stats.flawlessClears + (flawless ? 1 : 0),
      treasures: s.stats.treasures + r.treasures,
      runsEnded: s.stats.runsEnded + 1,
    };
    save.career = foldCareer(s.career, r.roster, r.casts); // the partner career: lifetime tallies per fielded token
    saveGame(save); set({ save });
  },
  resetAll() {
    const save = resetGame();
    set({ save, screen: 'start', mission: null, toasts: [], lastCatch: null });
  },
  setMission(mission) { set({ mission }); },
  setLevel(levelId, seed) { set({ levelId, seed }); },
  // Only what actually changed is written (performance pass, 2026-12-24): the engine pushes fresh objects several
  // times a second — the boss bar every frame — and most of them say what the HUD already shows. A field whose value
  // is the same keeps its old reference, so the components reading it do not re-render; a patch that changes nothing
  // does not touch the store at all.
  setHud(patch) {
    const hud = get().hud; let next: HudState | null = null;
    for (const k of Object.keys(patch) as (keyof HudState)[]) {
      if (sameValue(hud[k], patch[k])) continue;
      (next ??= { ...hud } as HudState)[k] = patch[k] as never;
    }
    if (next) set({ hud: next });
  },
  pushToast(t) {
    if (!t.channel) return; // only the four allowed channels show (see Toast.channel)
    const id = toastId++;
    const toasts = [...get().toasts, { ...t, id }].slice(-5);
    set({ toasts });
  },
  popToast(id) { set({ toasts: get().toasts.filter((t) => t.id !== id) }); },
  setLastCatch(lastCatch) { set({ lastCatch }); },
  setPaused(paused) { set({ paused }); },
  setArrival(arrival) { set({ arrival }); },
  setOverlay(overlay) { set({ overlay }); },
  setSlotTip(tip) { const cur = get().slotTip; if (cur === tip || (cur && tip && cur.bar === tip.bar && cur.i === tip.i)) return; set({ slotTip: tip }); },
  setCompleteStats(completeStats) { set({ completeStats }); },
  setIsTouch(isTouch) { set({ isTouch }); },
  setDemoLive(demoLive) { set({ demoLive }); },
  incBallsThrown() { const s = get().save; const save = { ...s, stats: { ...s.stats, ballsThrown: s.stats.ballsThrown + 1 } }; set({ save }); },
}));

export const totalBalls = (inv: Record<BallId, number>) => BALL_ORDER.reduce((n, b) => n + (inv[b] ?? 0), 0);
if (typeof window !== 'undefined' && DEV_HOOKS) (window as any).pwUI = useStore; // DEV handle, like window.pw
export const ballName = (b: BallId) => BALLS[b].name;
export const speciesName = (id: string) => SPECIES[id]?.name ?? id;
export { STARTING_INVENTORY };
