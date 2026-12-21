import type { BallId } from '@/data/types';
import type { BerrySnapshot } from '@/engine/sim/berries';
import type { ReefDropSnapshot } from '@/engine/sim/chest';
import { STARTING_INVENTORY } from '@/data/balls';
import { defaultProfile, type Profile } from '@/data/frames';

export const SAVE_VERSION = 1;

export interface CollectionEntry {
  speciesId: string;
  seen: boolean;
  caught: number;
  firstCaughtLevel: number | null;
  firstCaughtAt: number | null;
  /** Every DISTINCT kit caught for this token, in catch order, with how many times (kits.caughtKit): a Pokémon keeps
   *  the moves it spawned with for life, and two Gyarados with different moves are two party picks — the party token
   *  `gyarados#1` is kits[1] (USER RULING 2026-12-20). Entries from before get one kit from kits.legacyKit on load. */
  kits?: CaughtKit[];
}

export interface CaughtKit { moves: [string, string]; n: number }

export interface RunObjectiveProgress { id: string; caught: number; guardianCaught: boolean }

/** The leaderboard bosses whose catching party is remembered (portraits on their Catchers boards). */
export type BossPartyKey = 'kyogre' | 'wailord';
export const BOSS_PARTY_KEYS: readonly BossPartyKey[] = ['kyogre', 'wailord'];
/** One boss catch: the party fielded (≤6 tokens) and when (ms epoch). The profile shows the latest few per boss. */
/** One boss catch: the party and its time (ms epoch). `at` 0 marks a catch from before catches were timestamped (shown as "earlier"). */
export interface BossCatch { party: string[]; at: number }
/** How many catches the trainer card keeps per boss (USER FEEDBACK 2026-12-13). */
export const BOSS_CATCHES_KEPT = 3;

export interface CurrentRun {
  levelId: number;
  seed: number;
  startedAt: number;
  objectives: RunObjectiveProgress[];
  caught: number;
  total: number;
  /** Lifelines left in this run (COMBAT.PLAYER_LIVES at the start). */
  lives: number;
  /** The treasure chest was emptied (L1/L2): a resumed run finds it open and bare. */
  chestLooted?: boolean;
  /** This heart's berries (bag, floor, drops still owed): a resumed run carries on with them instead of rolling a
   *  fresh batch. Null while a lifeline is being lost — the next heart starts fresh anyway. */
  berries?: BerrySnapshot | null;
  /** The dive's stray chest item (L1/L2): still owed, lying on the sand, or none. Undefined = an older save (roll afresh). */
  lootDrop?: ReefDropSnapshot | null;
  /** Burrows still open on the sand (L1/L2 bottom dwellers): an ambush hole lasts ten minutes and comes back on resume. */
  holes?: HoleSnapshot[];
  /** Dive clock (seconds played) and this dive's running tallies, so a resumed dive keeps its time, balls and
   *  damage for the leaderboard instead of starting its records afresh. Undefined = an older save. */
  elapsed?: number;
  run?: RunCounters;
  /** Sittings this run has taken: 1 for a dive played straight through; every resume adds one. The clear time is
   *  the dive clock summed over all of them (USER RULING 2026-12-09). Undefined = an older save (one sitting). */
  sittings?: number;
}

export interface HoleSnapshot { x: number; z: number; r: number; t: number; ambush: boolean; by: number }

/** One dive's tallies (GameSession.run): the raw material of the per-level leaderboard records. */
export interface RunCounters {
  /** Balls thrown by hand or launcher plus laser shots (GameSession.ballsUsed). */
  balls: number;
  /** Every catch, trophy and companion KO credited to the collection this dive. */
  catches: number;
  /** Catches made with a thrown ball (not a laser, not a companion) — the accuracy numerator. */
  ballCatches: number;
  livesLost: number;
  /** Chest loot items taken plus stray reef drops picked up. */
  treasures: number;
}
export const emptyRunCounters = (): RunCounters => ({ balls: 0, catches: 0, ballCatches: 0, livesLost: 0, treasures: 0 });

/** Lifetime records on one level (progression.levels[levelId]), beside progression.bestTimes. `bestBalls` uses 0 as "unset". */
export interface LevelStats {
  /** Clears without losing a lifeline. */
  flawless: number;
  /** Fewest balls on a clear (0 = none yet). */
  bestBalls: number;
  /** Most catches in a single dive, cleared or wiped. */
  bestHaul: number;
}
export const LEVEL_STAT_KEYS = ['flawless', 'bestBalls', 'bestHaul'] as const satisfies readonly (keyof LevelStats)[];
export const emptyLevelStats = (): LevelStats => ({ flawless: 0, bestBalls: 0, bestHaul: 0 });

export interface Settings {
  audioEnabled: boolean;
  volume: number;
  /** Menu music (the home screens' anime-style tune) and boss themes; effects and ambience stay on. */
  musicEnabled: boolean;
  ambience: 'deep-sea';
  sensitivity: number;
  invertY: boolean;
  quality: 'auto' | 'high' | 'medium' | 'low';
  /** Battery saver: render at 1× resolution, 30 fps and a lighter reef. Auto = when discharging at or under 30%.
   *  Default OFF (USER RULING 2026-12-20: keep it off in Settings; the shipped Auto default is migrated to off). */
  batterySaver: 'auto' | 'on' | 'off';
  showHints: boolean;
  reducedMotion: boolean;
  /** Collapse the in-game mission panel to a mini pill. */
  missionCollapsed: boolean;
  /** The pre-dive controls screen was shown once; afterwards touch auto-dives and desktop gets a minimal click bar. */
  controlsSeen: boolean;
  /** First-run tutorial finished (or skipped). Settings can reset it for a replay. */
  tutorialDone: boolean;
  /** How a dive is seen: over the trainer's shoulder, or through their eyes (USER RULING 2026-12-21: third-person is the default). */
  view: 'third' | 'first';
}

/** One partner's lifetime tallies (profile page). */
export interface PartnerCareer { dealt: number; taken: number; kos: number; dives: number }
export const PARTNER_CAREER_KEYS = ['dealt', 'taken', 'kos', 'dives'] as const satisfies readonly (keyof PartnerCareer)[];
/** Lifetime battle record across every dive: totals, per fielded token, and casts per move id (2026-12-13). */
export interface Career { damageDealt: number; kos: number; partners: Record<string, PartnerCareer>; moves: Record<string, number> }
export const emptyCareer = (): Career => ({ damageDealt: 0, kos: 0, partners: {}, moves: {} });

export interface SaveData {
  version: number;
  createdAt: number;
  updatedAt: number;
  trainer: { id: string } | null;
  progression: {
    unlockedLevel: number; completedLevels: number[];
    /** Best clear time per level id, seconds. */
    bestTimes: Record<string, number>;
    /** Per-level leaderboard records, keyed by level id. */
    levels: Record<string, LevelStats>;
  };
  inventory: Record<BallId, number>;
  /** Poké Ball restock: seconds of DIVE time left — it ticks only while the trainer is playing, never while paused,
   *  in a menu or in another tab (no wall-clock deadline to wait out elsewhere). */
  restoration: { secondsLeft: number | null };
  collection: Record<string, CollectionEntry>;
  currentRun: CurrentRun | null;
  /** Last-used companion party (species ids, ≤6). */
  party: string[];
  /** The party fielded the last time each leaderboard boss was caught (≤6 tokens) — synced, shown as portraits on
   *  that boss's Catchers board (2026-12-13). */
  bossParties: Partial<Record<BossPartyKey, string[]>>;
  /** The latest `BOSS_CATCHES_KEPT` catches per boss, newest first, with their timestamps — the profile's Boss teams. */
  bossCatches: Partial<Record<BossPartyKey, BossCatch[]>>;
  /** The partner career (folded in at dive end) and the trainer's profile card (avatar + frame), both synced. */
  career: Career;
  profile: Profile;
  /** The trainer whose arrival scene (the boat, the goodbye, the dive) has played on this save; a new pick plays it again. */
  arrivalSeenFor: string | null;
  /** Treasure-chest loot (L1/L2): the launcher's magazine, laser rounds, timer charges, blue hearts. Survives
   *  heart losses, resumes and later dives. */
  loot: { ballGun: Record<BallId, number> | null; laserGun: number | null; timer: number | null; blueHeart: number | null };
  settings: Settings;
  stats: {
    totalCaught: number; levelsCompleted: number;
    /** Balls thrown by hand or launcher (not laser shots) — the accuracy denominator. */
    ballsThrown: number;
    /** Catches made with a thrown ball — the accuracy numerator. */
    ballCatches: number;
    /** Clears without losing a lifeline. */
    flawlessClears: number;
    /** Chest loot taken plus reef drops picked up. */
    treasures: number;
    /** Dives ended (cleared or wiped) — bumps once per result so the leaderboard sync fires. */
    runsEnded: number;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  // New trainers see the reef at its best — 'auto' stays available as an explicit downgrade path.
  audioEnabled: true, volume: 0.8, musicEnabled: true, ambience: 'deep-sea', sensitivity: 1, invertY: false, quality: 'high', batterySaver: 'off', showHints: true, reducedMotion: false, missionCollapsed: false, controlsSeen: false, tutorialDone: false, view: 'third',
};

export function createNewSave(): SaveData {
  const now = Date.now();
  return {
    version: SAVE_VERSION,
    createdAt: now, updatedAt: now,
    trainer: null,
    progression: { unlockedLevel: 1, completedLevels: [], bestTimes: {}, levels: {} },
    inventory: { ...STARTING_INVENTORY },
    restoration: { secondsLeft: null },
    collection: {},
    currentRun: null,
    party: [],
    bossParties: {},
    bossCatches: {},
    career: emptyCareer(),
    profile: defaultProfile(),
    arrivalSeenFor: null,
    loot: { ballGun: null, laserGun: null, timer: null, blueHeart: null },
    settings: { ...DEFAULT_SETTINGS },
    stats: { totalCaught: 0, levelsCompleted: 0, ballsThrown: 0, ballCatches: 0, flawlessClears: 0, treasures: 0, runsEnded: 0 },
  };
}
