/**
 * GameSession: runs a level. Owns the simulation objects (Ecosystem, BallSystem, PlayerController),
 * consumes events, and publishes throttled UI state to the store + sound to the audio manager.
 * React renders what the session computes; it never drives the simulation.
 */
import { DEV_HOOKS } from '@/devHooks';
import { FESTIVAL } from '@/data/festival';
import { placeFloes, floeSolid, type Floe } from './world/floes';
import { getLevel, isFinalLevel, type LevelConfig, type BossPhase } from '@/data/levels';
import { faintSeconds, IDLE_CLIP, CAST_CLIP, DOJO_SHINY } from '@/data/personality';
import { generateEcosystem, type GeneratedEcosystem } from './ecosystem/generator';
import { Ecosystem } from './world/Ecosystem';
import { BallSystem } from './sim/balls';
import { aimThrowThird, computeThrow, previewBallPath, slingDir, THROW_LIFT } from './sim/ballPreview';
import { ARRIVAL, ARRIVAL_LEVEL, ARRIVAL_LINES, arrivalAt, boatAt, newArrivalFrame, type ArrivalFrame, type ArrivalSetup, type BoatPose } from './cinematic/arrival';
import { setMenuMusicEarly } from '@/audio/menuMusic';
import { voiceClip } from '@/data/trainerLines';
import { FINALE, FINALE_CARD, FINALE_LINES, finaleAt, finaleBoatAt, type FinaleSetup } from './cinematic/finale';
import { chaseCamera, chaseSide } from './player/chaseCamera';
import { TRAINERS } from '@/data/trainers';
import { pickBall } from './sim/autoBall';
import { createTutorial, advanceTutorial, type TutorialState, type TutorialObs } from './sim/tutorial';
import { buildDemoPath, demoPose, buildArcLUT, arcT, buildHeroShot, heroPose, mixPose, type DemoPath, type HeroShot } from './sim/demoPath';
import { DEMO, DEMO_LEVEL } from '@/data/demo';
import { TUTORIAL, TUTORIAL_STEPS, tutorialText } from '@/data/tutorial';
import { SkyLife, type SkyBird } from './sky/SkyLife';
import { SkyCombat } from './sky/SkyCombat';
import { PlayerController, type InputState } from './player/PlayerController';
import { createMission, applyCatch, applyBossDefeat, catchPhaseDone, objectiveDone, type MissionState } from './sim/mission';
import { randomSeed, RNG } from './rng';
import { BerrySystem } from './sim/berries';
import { BERRIES, BERRY_KEYS, berryBlurb, berrySetKindFor, type BerryId } from '@/data/berries';
import { ChestSystem } from './sim/chest';
import { CHEST, CHEST_ICONS, LOOT, LOOT_KEYS, LOOT_ORDER, laserFraction, restockFor, type LootId } from '@/data/chest';
import { maxHpOf, combatStatsOf, preloadSpeciesData } from '@/pokeapi/client';
import { preloadSprites, disposeSheetsExcept, loadSpriteSheet, releaseSheet, sheetKey, type SpriteSheet } from '@/render/pokemon/sprites';
import { useStore, type Toast, type RunResult } from '@/state/store';
import { Audio, type WhaleSource } from '@/audio/AudioManager';
import { BALL_ORDER, STARTING_INVENTORY } from '@/data/balls';
import type { BallId } from '@/data/types';
import { GAME } from '@/data/gameConfig';
import { COMBAT, COMMANDER, LEGION, WHIRLPOOL, DIVE, PRIMAL, FLOAT_WHALE } from '@/data/combatConfig';
import { kitOf, effectiveRange, stagesOf } from './sim/moveSystem';
import { computeDamage, armorShown } from './sim/combat';
import { getMove, isSupportive, movesFor } from '@/data/moves';
import { caughtKit, kitOfToken } from '@/data/kits';
import { SPECIES, SPECIES_LIST, getSpecies, makeToken, baseSpeciesId, isShinyToken, tokenLabel, speciesTokenOf } from '@/data/species';
import { lightingAt, type LightingState } from './world/lighting';
import { zoneAt, ZONES } from './world/zones';
import { isDiving, type Entity } from './ai/types';
import { len3 } from './ai/steering';
import { emptyRunCounters, type CurrentRun, type RunCounters } from '@/persistence';
import { BEHAVIOR_GROUPS } from '@/data/behaviorGroups';
import { SKY, SKY_SPECIES_IDS, SKY_COMMON_SPECIES_IDS } from '@/data/sky';
import { seasonActive } from '@/data/season';
import { festivalSky, festivalSnow } from './world/festivalSky';
import { dressDemoCast } from './sim/demoCast';
import { floorY } from './world/terrain';
import { resolveQuality, batterySaverActive } from '@/render/power';

/** Exit pointer lock if held (desktop). Safe to call anywhere. */
function releasePointer() {
  try { if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock?.(); } catch { /* ignore */ }
}

export type SessionPhase = 'idle' | 'preparing' | 'ready' | 'arrival' | 'playing' | 'paused' | 'completing' | 'complete' | 'finale' | 'defeated';

export interface FxEvent { type: 'catch' | 'escape' | 'hit' | 'ko' | 'lure' | 'splash' | 'laser'; x: number; y: number; z: number; t: number; size: number; color?: string; /** laser: where the beam ends. */ to?: { x: number; y: number; z: number } }

/** Floating combat number consumed by the renderer. */
export interface DamageNumber { text: string; color: string; x: number; y: number; z: number; t: number; big: boolean }

export class GameSession {
  phase: SessionPhase = 'idle';
  level: LevelConfig = getLevel(1);
  seed = 0;
  gen: GeneratedEcosystem | null = null;
  eco: Ecosystem | null = null;
  balls = new BallSystem();
  sky: SkyLife | null = null;
  /** Sky Pokémon fighting with their moves (flock retaliation, rampage defence). */
  skyCombat: SkyCombat | null = null;
  /** Live slingshot aim (touch): written by TouchControls at pointer rate, read by ThrowArc. */
  slingAim = { active: false, yawOff: 0, pitchOff: 0, power: 1, armed: false };
  /** The on-screen Poké Ball's center in NDC, measured by TouchControls on layout. */
  slingNdc = { x: 0.72, y: -0.6 };
  /** Live camera projection (written by CameraRig) — the hand offsets track orientation. */
  camFov = 70;
  camAspect = 0.46;
  private surfaceAtkReady = new Map<number, number>();
  private rampageSurge = false;
  private flockDefendToastAt = 0;
  private orderToastAt = 0;
  private gulpToastAt = 0;
  private maulSoundAt = 0;
  private whaleToastAt = 0;
  /** The trainer is inside Basculegion's surge lane and not braced (for tests and the HUD). */
  surgeSwept = false;
  private surgeCurrentWas = 0;
  /** What the crosshair is on (species only) — drives auto ball selection. */
  private aimSpecies: ReturnType<typeof getSpecies> | null = null;
  /** Attract mode: the real reef runs a slow cinematic loop behind the menu screens. */
  demo = false;
  /** Move-testing arena (DEV): one companion, one immortal dummy boss, click to cast. */
  arena = false;
  arenaBossId = -1;
  private arenaAnchor = { x: 0, y: -12, z: 0 };
  /** Dojo target: 'dummy' (the default) or 'me' — the companion is held at the far side of the stage and shoots at the
   *  trainer, whose HP never drops here, so a bolt's speed, line and dodge window can be felt first-hand (BOLT). */
  arenaTarget: 'dummy' | 'me' = 'dummy';
  private arenaHoldT = 0;
  /** Dojo knock-out review: the fielded species comes back on its own once the fallen body is gone. */
  private arenaRefield: { speciesId: string; t: number } | null = null;
  private demoPath: DemoPath | null = null;
  private demoLUT: Float32Array | null = null;
  private demoT = 0;
  private demoHero: HeroShot | null = null;
  private demoClock = 0; // seconds since the demo began: the opening shot runs first, then the lap
  private demoLoopS: number = DEMO.MIN_LOOP_S;
  private demoLegT = 0; // Reef Festival: seconds until Articuno is cued back once it has left
  private floeToastT = 0; // Reef Festival: cooldown on the "fight on the ice" toast
  /** First-run tutorial (level 1, until settings.tutorialDone). Null once finished/skipped. */
  private tutorial: TutorialState | null = null;
  private tutObs = { threwWater: false, threwSky: false, caughtWater: 0, caughtSky: 0 };
  private tutScan = { wildNearDist: Infinity, skyBirdNear: false };
  private tutScanAcc = 0;
  private tutDoneT = 0;
  player = new PlayerController();
  input: InputState = { forward: 0, strafe: 0, up: 0, sprint: false, lookDX: 0, lookDY: 0 };
  mission: MissionState | null = null;
  sheets = new Map<string, SpriteSheet>();
  timeOfDay = 0.4;
  lighting: LightingState = lightingAt(0.4);
  /** The dive clock: seconds PLAYED on this run, over every sitting — it stops while paused and carries across quit
   *  and resume (CurrentRun.elapsed), so a level paused today and cleared tomorrow records the time spent diving,
   *  never the hours in between (USER RULING 2026-12-09). */
  elapsed = 0;
  /** Sittings this run has taken (1 = straight through); shown beside the clear time. */
  sittings = 1;
  ballsUsed = 0;
  /** This dive's leaderboard tallies (catches, ball catches, lifelines lost, treasures): saved with the run, reported at its end. */
  run: RunCounters = emptyRunCounters();
  /** The trainer caught in a Whirlpool (WHIRLPOOL): seconds left, the spell, its spins, the next drain, the drain, and who. */
  playerTrap: { t: number; dur: number; turns: number; next: number; dmg: number; by: string } | null = null;
  lureCooldown = 0;
  playerHp: number = COMBAT.PLAYER_MAX_HP;
  /** This heart's berries: floor drops, the bag, held berries and running effects (see sim/berries.ts). */
  berries = new BerrySystem('solo', new RNG(randomSeed()));
  private berryHudKey = '';
  /** The treasure chest (L1/L2): its state machine and loot bag. Its defence lives in the ecosystem. */
  chest = new ChestSystem(null, new RNG(randomSeed()));
  private chestHudKey = '';
  private lootKey = '';
  private chestToastT = 0;
  private chestSwarmToastT = 0;
  /** Companion party for this level: up to 6 species; slots 0/1 are active in the reef. */
  party: string[] = [];
  /** Entity ids of the active companions (index = formation slot), -1 = empty/downed. */
  activePartners: [number, number] = [-1, -1];
  /** Species knocked out this level (out until the level ends). */
  downedSpecies: string[] = [];
  /** Bench HP memory: token -> HP fraction + when it was benched (eco time). */
  private benchHp = new Map<string, { frac: number; at: number }>();
  /** Pending automatic reserve send-outs after a knockout: [slot, sim time]. */
  private autoSend: [number, number][] = [];
  /** Boss waves: index of the next wave to unleash (-1 = no boss level or all done). */
  private bossWave = -1;
  private bossPhaseActive = false;
  /** Current wave lifecycle: bosses hover dormant until the player accepts the challenge. */
  private bossEncounter: 'none' | 'dormant' | 'greeting' | 'battle' = 'none';
  private pendingWaveConfig: BossPhase | null = null;
  /** Live boss entity ids. */
  bossIds: number[] = [];
  /** Camera shake seconds remaining (Kyogre arrival). */
  shakeT = 0;
  /** Kyogre's Primal Reversion (PRIMAL): the dive's roll, forced for E2E / tuning (`pw.forcePrimal = true`). */
  forcePrimal: boolean | undefined = undefined;
  /** Reversion visuals for the renderer: a drained wild's life streaming into Kyogre (stream, from x/y/z to the boss
   *  `toId`) and the burst of the true form (burst, at the boss). */
  primalFx: { kind: 'stream' | 'burst'; x: number; y: number; z: number; toId: number; t: number; dur: number }[] = [];
  /** The storm over the reef, 0 or 1: a rampaging sky legendary, or Primal Kyogre's Primordial Sea. */
  get storm(): number { return this.sky?.rampaging || this.eco?.primordialSea ? 1 : 0; }
  /** The Reef Festival (src/data/season.ts) dresses every reef, menu and dive alike: gifts, festive halos, the odd snow flurry (see `snow`), the ice floes. The menu reef alone also gets the Santa hats, the festival's own night, the aurora and the showcase cast — a dive's roster goes bare-headed and its sky keeps the reef's own colours. */
  get festive(): boolean { return seasonActive(); }
  /** How hard it snows right now, 0..1: always on the menu reef; in a dive the occasional flurry of `festivalSnow` (a few per play session, a little heavier after dark). 0 out of season. */
  snow = 0;
  /** The festival's ice floes on this reef (empty out of season). */
  floes: Floe[] = [];
  /** Where the festival's gifts lie: the opening shot's subject on the menu reef; the start and every school's anchor on a dive. Fresh array. */
  get festivalSites(): { x: number; y: number; z: number }[] {
    if (this.demo) return this.demoHero ? [{ x: this.demoHero.sx, y: this.demoHero.sy, z: this.demoHero.sz }] : [];
    return this.gen ? [this.gen.playerStart, ...this.gen.groups.map((g) => g.anchor)] : [];
  }
  /** Per-companion battle report for this level (keyed by species id). */
  battleStats = new Map<string, { dealt: number; taken: number; kills: number; assists: number }>();
  /** Partner casts per move id this dive — the career's favourite-move tally. */
  private castCounts = new Map<string, number>();
  private countCast(moveId: string) { this.castCounts.set(moveId, (this.castCounts.get(moveId) ?? 0) + 1); }
  /** Damage attribution: recent partner damagers per victim, and the last hitter overall. */
  private recentDmg = new Map<number, Map<string, number>>();
  private lastHitter = new Map<number, { speciesId: string; isPartner: boolean }>();

  /** Collection/party token for an entity (shiny variants tracked separately). */
  /** A companion's token is its PARTY token (the individual it was picked as, `gyarados#1`); a wild's is its species token. */
  private partnerTokens = new Map<number, string>();
  private tok(e: Entity): string { return this.partnerTokens.get(e.id) ?? makeToken(e.species.id, e.isShiny); }
  /** What the HUD calls a boss: its token's label, "Primal " in front once Kyogre has taken its true form. */
  private bossLabel(e: Entity): string { return (e.primal?.state === 'primal' ? 'Primal ' : '') + tokenLabel(this.tok(e)); }

  private statsOf(speciesId: string) {
    let st = this.battleStats.get(speciesId);
    if (!st) { st = { dealt: 0, taken: 0, kills: 0, assists: 0 }; this.battleStats.set(speciesId, st); }
    return st;
  }

  /** Credit the killing blow and any recent partner damagers when a victim goes down. */
  private creditTakedown(victimId: number) {
    const last = this.lastHitter.get(victimId);
    const recent = this.recentDmg.get(victimId);
    if (last?.isPartner) this.statsOf(last.speciesId).kills++;
    if (recent) {
      for (const [sp, t] of recent) {
        if (this.elapsed - t > 12) continue;
        if (last?.isPartner && sp === last.speciesId) continue;
        this.statsOf(sp).assists++;
      }
    }
    this.recentDmg.delete(victimId);
    this.lastHitter.delete(victimId);
  }
  /** Seconds left of the downed-recovery countdown (0 = not recovering). */
  recoveringT = 0;
  /** Lifelines left this run: every KO costs one, the last wipes the level (COMBAT.PLAYER_LIVES). */
  lives: number = COMBAT.PLAYER_LIVES;
  /** Why the last defeat screen came up: the party fell, or the lifelines ran out. */
  defeatCause: 'party' | 'lives' = 'party';
  /** The party's battle report at the moment of defeat (companion levels), for the defeat screen — a lost L3/L4 fight is
   *  the one worth analysing (USER FEEDBACK 2026-12-13). */
  defeatRoster: { speciesId: string; dealt: number; taken: number; kills: number; assists: number }[] | null = null;
  /** Post-respawn calm: incoming damage ignored. */
  private calmT = 0;
  private regenGrace = 0;
  prepareProgress = 0;
  private hudAcc = 0;
  private audioAcc = 0;
  private seenAcc = 0;
  private saveAcc = 0;
  private completeTimer = -1;
  private huntToastCooldown = 0;
  private familyToastCooldown = 0;
  private ballToastCooldown = 0;
  /** Poké Ball restock: seconds of dive time left, null when stocked. Ticks in update() only — so never while paused,
   *  in a menu or in a background tab — and is written to the save with the run. */
  private restockLeft: number | null = null;
  private hintStep = 0;
  private hintTimer = 0;
  private listeners = new Set<() => void>();
  /** Camera-facing info for the renderer (set by camera rig). */
  camYaw = 0;
  /** How this dive is being seen right now (CameraRig writes it each frame from the setting; riding, the dojo and
   *  the menu reef are always first-person). */
  viewMode: 'first' | 'third' = 'first';
  /** Where aim rays start: the trainer's eyes, or the chase camera in third-person view (CameraRig writes it). */
  aimOrigin = { x: 0, y: 0, z: 0 };
  /** Aim rays ignore anything nearer than this along the ray: in third person, everything up to the trainer. */
  aimNear = 0.5;
  /** The arrival scene while it plays (the boat, the goodbye, the dive in): its setup, its clock and this frame's
   *  picture (src/engine/cinematic/arrival.ts). `ready` waits on the renderer having the crew's models. */
  arrival: { kind: 'arrival'; t: number; wait: number; ready: boolean; setup: ArrivalSetup; frame: ArrivalFrame; line: number; cue: number; boatAt(out: BoatPose, t: number): BoatPose } | null = null;
  /** The finale while it plays (the Sea World complete: the thumbs-up, the swim up, the boat, the island ahead —
   *  src/engine/cinematic/finale.ts). The same shape as the arrival, so one renderer draws both. */
  finale: { kind: 'finale'; t: number; wait: number; ready: boolean; setup: FinaleSetup; frame: ArrivalFrame; line: number; cue: number; boatAt(out: BoatPose, t: number): BoatPose } | null = null;
  /** The boat scene on screen right now, whichever it is. */
  get cine() { return this.phase === 'arrival' ? this.arrival : this.phase === 'finale' ? this.finale : null; }
  /** The renderer has the picked trainer's body loaded (the arrival waits for it). */
  trainerBodyReady = false;
  /** The trainer's body language for the renderer: seconds since the last throw or shot, hit taken and order given
   *  (large = long ago). */
  trainerFx = { throwT: 9, hurtT: 9, orderT: 9, hurtSide: 1 };
  /** Visual effects queue consumed by the renderer. */
  fx: FxEvent[] = [];
  private pushFx(type: FxEvent['type'], x: number, y: number, z: number, size = 1, color?: string, to?: FxEvent['to']) { this.fx.push({ type, x, y, z, t: 0, size, color, to }); if (this.fx.length > 24) this.fx.shift(); }
  /** Floating combat numbers (design §6). */
  numbers: DamageNumber[] = [];
  pushNumber(text: string, color: string, x: number, y: number, z: number, big = false) {
    this.numbers.push({ text, color, x, y, z, t: 0, big });
    if (this.numbers.length > 24) this.numbers.shift();
  }

  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const l of this.listeners) l(); }

  /** Generate the ecosystem + preload species HP and sprites. Resolves when the level can start. */
  async prepare(levelId: number, seed?: number, resume?: CurrentRun | null): Promise<void> {
    if (this.demo) this.endDemo(); // a real dive always wins over the menu backdrop
    this.phase = 'preparing';
    this.resumedDive = !!resume;
    this.level = getLevel(levelId);
    this.seed = seed ?? randomSeed();
    this.prepareProgress = 0;
    this.gen = generateEcosystem(this.level, this.seed);
    // Species data (HP, stats) for everything this level can show — including the bosses, which spawn later via spawnBoss
    const ids = Array.from(new Set([
      ...this.gen.spawns.map((s) => s.speciesId),
      ...(this.level.bossPhases ?? []).flatMap((ph) => ph.bosses),
      ...SKY_SPECIES_IDS, // the world above the waves is part of every level
    ]));
    // Sprite sheets only for what the reef shows from the start. The bosses (5–9 MB each) load when their wave
    // rises and the sky legendaries when one is on its way (ensureSheets) — holding every late arrival from
    // the first second was a third of the sprite memory of a dive.
    const spriteIds = Array.from(new Set([...this.gen.spawns.map((s) => s.speciesId), ...SKY_COMMON_SPECIES_IDS]));
    // Release the previous dive's sheets (and any party/shiny variants) before decoding new ones —
    // otherwise the sprite cache grows across levels until it holds the entire roster.
    const keep = new Set<string>(spriteIds);
    for (const t of this.party) { const b = baseSpeciesId(t); for (const v of ['front', 'back', 'shiny', 'shinyback'] as const) keep.add(sheetKey(b, v)); }
    disposeSheetsExcept(keep);
    for (const k of [...this.sheets.keys()]) if (!keep.has(k)) this.sheets.delete(k);
    // Also preload the full roster's HP quietly (cheap, cached) so reinforcements/respawns are instant
    let hpDone = 0, spDone = 0;
    const prog = () => { this.prepareProgress = (hpDone / ids.length) * 0.3 + (spDone / spriteIds.length) * 0.7; this.emit(); };
    await Promise.all([
      preloadSpeciesData(ids, (d) => { hpDone = d; prog(); }),
      preloadSprites(spriteIds, (d) => { spDone = d; prog(); }).then((m) => { for (const [k, v] of m) this.sheets.set(k, v); }),
    ]);
    // the Lapras ferry sails AWAY from the trainer, so it needs its back sheet like a companion does
    if (ids.includes('lapras') && !this.sheets.has(sheetKey('lapras', 'back'))) loadSpriteSheet('lapras', 'back').then((sh) => this.sheets.set(sheetKey('lapras', 'back'), sh));
    // shiny predators draw from their shiny sheets
    for (const sp of this.gen.spawns) if (sp.shiny && !this.sheets.has(sheetKey(sp.speciesId, 'shiny'))) loadSpriteSheet(sp.speciesId, 'shiny').then((sh) => this.sheets.set(sheetKey(sp.speciesId, 'shiny'), sh));
    // the shiny flocks draw from their shiny sheets
    for (const f of SKY.FLOCKS) if (f.shiny && !this.sheets.has(sheetKey(f.speciesId, 'shiny'))) loadSpriteSheet(f.speciesId, 'shiny').then((sh) => this.sheets.set(sheetKey(f.speciesId, 'shiny'), sh));
    // Cramorant floats with its catch in its beak: the Gulping form sheet
    if (!this.sheets.has(sheetKey('cramorant', 'gulping'))) loadSpriteSheet('cramorant', 'gulping').then((sh) => this.sheets.set(sheetKey('cramorant', 'gulping'), sh));
    this.eco = new Ecosystem(this.gen, maxHpOf, { touch: useStore.getState().isTouch }); // phones/tablets: slower L1/L2 predators
    this.floes = this.eco.floes = this.festive ? placeFloes(this.gen, new RNG((this.seed ^ 0xf10e) >>> 0)) : [];
    this.playerTrap = null;
    this.eco.onPlayerTrap = (casterId, _moveId, dmg) => this.trapPlayer(casterId, dmg);
    this.eco.onPlayerDive = (casterId) => this.divePlayer(casterId);
    this.chest = new ChestSystem(this.gen.chest ? { x: this.gen.chest.x, y: this.gen.chest.y, z: this.gen.chest.z } : null, new RNG(randomSeed()));
    this.chestHudKey = ''; this.chestToastT = 0; this.chestSwarmToastT = 0;
    if (this.chest.present) { this.chest.setLoot(useStore.getState().save.loot); this.lootKey = JSON.stringify(this.chest.lootSnapshot()); } // the bag is the save's: it outlives hearts, resumes and dives
    if (!(resume && resume.seed === this.seed)) this.chest.rollReefDrop(); // a fresh dive rolls its stray reef drop (a resume restores it in applyResume)
    this.mission = createMission(levelId, this.seed, this.gen.objectives);
    this.lives = COMBAT.PLAYER_LIVES;
    if (resume && resume.seed === this.seed) this.applyResume(resume);
    this.balls = new BallSystem();
    this.sky = new SkyLife(this.seed ^ 0x51ab1e, (sid) => combatStatsOf(sid).maxHp);
    this.bindFloeRaids(this.eco, this.sky);
    this.surfaceAtkReady.clear();
    const ps = this.gen.playerStart;
    this.player.reset(ps.x, ps.y, ps.z, this.initialYaw(ps.x, ps.z));
    // berries roll on their own random seed: the level seed is resumable, so timings off it would be guessable
    this.berries = new BerrySystem(berrySetKindFor(this.level), new RNG(randomSeed()));
    // a resumed heart carries its berries on (bag, floor, the drops still owed): quitting and resuming never
    // earns a fresh batch — that only comes with a new lifeline
    if (resume && resume.seed === this.seed && resume.berries) this.berries.restore(resume.berries); else this.berries.startHeart();
    this.berryHudKey = '';
    this.timeOfDay = this.level.timeOfDay;
    this.lighting = lightingAt(this.timeOfDay, this.lighting);
    this.elapsed = 0; this.sittings = 1; this.ballsUsed = 0; this.lureCooldown = 0; this.completeTimer = -1; this.hintStep = 0; this.hintTimer = 0;
    this.run = emptyRunCounters();
    if (resume && resume.seed === this.seed) {
      // the dive clock and tallies carry on: a resumed clear is still one dive for the records, its time the sum of every sitting
      this.elapsed = Math.max(0, resume.elapsed ?? 0);
      this.sittings = Math.max(1, resume.sittings ?? 1) + 1;
      if (resume.run) { this.run = { ...resume.run }; this.ballsUsed = resume.run.balls; }
    }
    this.playerHp = COMBAT.PLAYER_MAX_HP; this.recoveringT = 0; this.calmT = 0; this.regenGrace = 0; this.ride = null;
    this.bossWave = this.level.bossPhases?.length ? 0 : -1; this.bossPhaseActive = false; this.bossIds = []; this.shakeT = 0; this.autoSend = [];
    this.bossEncounter = 'none'; this.pendingWaveConfig = null; this.eco.bossesActive = true;
    this.battleStats.clear(); this.castCounts.clear(); this.recentDmg.clear(); this.lastHitter.clear();
    this.eco.onPlayerDamage = (amount, casterId) => {
      const attacker = this.eco?.byId.get(casterId) ?? this.skyCombat?.shimById.get(casterId);
      // elite = a shiny (reef or sky) or a legendary: it keeps a harder hit under the level's cap
      const bird = this.skyCombat && casterId <= -1000 ? this.sky?.birds.find((b) => b.id === this.skyCombat!.birdIdOf(casterId)) : undefined;
      const elite = !!attacker && (attacker.isShiny || !!bird?.shiny || attacker.species.rarity === 'legendary');
      // the chest fight has its own, lower per-hit cap (CHEST.HIT_CAP) for anyone fighting around the chest
      const ch = this.eco?.chest;
      const pl = this.player;
      const chestFight = ch && attacker && !attacker.isBoss && (attacker.chestGuard || len3(pl.x - ch.x, pl.y - ch.y, pl.z - ch.z) < CHEST.SWARM_R)
        ? (this.eco!.chestGuardiansAlive() > 0 ? 'guard' : 'swarm') : undefined;
      this.applyPlayerDamage(amount, attacker ? { name: attacker.species.name, sky: !!attacker.species.skyOnly && attacker.species.secondary.includes('legendary'), elite, chestFight } : undefined);
    };
    this.prepareProgress = 1;
    this.phase = 'ready';
    const store = useStore.getState();
    store.setLevel(levelId, this.seed);
    store.setMission(this.mission);
    // first-run tutorial: level 1 only, until completed or skipped (replayable from Settings)
    this.tutorial = levelId === 1 && !store.save.settings.tutorialDone ? createTutorial() : null;
    this.tutObs.threwWater = this.tutObs.threwSky = false; this.tutObs.caughtWater = this.tutObs.caughtSky = 0;
    this.tutScan.wildNearDist = Infinity; this.tutScan.skyBirdNear = false; this.tutScanAcc = 0; this.tutDoneT = 0;
    store.setHud({ ballType: 'pokeball', ballMode: 'auto', lureRemaining: 0, lureCooldown: 0, predatorAlert: false, huntingSpecies: null, hint: null, tutorial: null, atRisk: [], nearestTarget: null, timeOfDay: this.timeOfDay, ecoSummary: this.summaryLines(), lives: this.lives, recovering: 0, koBy: null, berries: this.berries.hudSnapshot(this.player), chest: this.chest.hudSnapshot(this.player, this.eco.chestGuardiansAlive()) });
    if (!resume) {
      store.setInventory({ ...STARTING_INVENTORY });
      store.setRestoration(null);
    }
    this.restockLeft = useStore.getState().save.restoration.secondsLeft; // a resumed dive picks its countdown up where it stopped
    store.setHud({ restockLeft: this.restockLeft });
    // Background: warm the remaining roster's HP cache
    preloadSpeciesData().catch(() => {});
    this.emit();
  }

  /** Look toward the first mission school so there is an immediate target. */
  private initialYaw(px: number, pz: number): number {
    const g = this.gen?.groups[0];
    if (!g) return 0;
    return Math.atan2(-(g.anchor.x - px), -(g.anchor.z - pz));
  }

  private applyResume(run: CurrentRun) {
    if (!this.eco || !this.mission) return;
    // Apply previously-made progress: mark objectives and remove the corresponding Pokémon from the reef.
    for (const ro of run.objectives) {
      const o = this.mission.objectives.find((x) => x.id === ro.id);
      if (!o) continue;
      o.caught = Math.min(o.required, ro.caught);
      o.guardianCaught = o.guardianRequired && ro.guardianCaught;
      let toRemove = o.caught;
      for (const e of this.eco.alive.slice()) {
        if (e.objectiveId !== o.id) continue;
        if (e.role === 'guardian' && o.guardianCaught) { e.state = 'caught'; e.animT = 10; continue; }
        if (e.role !== 'guardian' && toRemove > 0) { e.state = 'caught'; e.animT = 10; toRemove--; }
      }
    }
    this.mission.caught = this.mission.objectives.reduce((n, o) => n + o.caught + (o.guardianCaught ? 1 : 0), 0);
    this.mission.complete = this.mission.caught >= this.mission.total;
    this.lives = Math.max(1, Math.min(COMBAT.PLAYER_LIVES_MAX, run.lives ?? COMBAT.PLAYER_LIVES)); // lost hearts stay lost across a resume (blue hearts too)
    if (run.lootDrop !== undefined) this.chest.restoreDrop(run.lootDrop); else this.chest.rollReefDrop(); // older saves: roll as a new dive would
    if (run.holes) this.eco.restoreHoles(run.holes); // the ambush burrows the reef remembers
    if (run.chestLooted && this.eco.chest) {
      // the chest was emptied before the break: it stays open and bare, its guardians long gone — no farming it
      for (const id of this.eco.chest.guardIds) { const g = this.eco.byId.get(id); if (g) { g.state = 'caught'; g.animT = 10; } }
      this.chest.markLooted(); this.eco.chestMode = 'off';
    }
    this.eco.update(0.016, this.eco.player, 0); // flush removals
  }

  /** A Whirlpool closed on the trainer: TURNS spins of camera, no swimming, a drain on every spin (WHIRLPOOL). */
  private trapPlayer(casterId: number, dmg: number) {
    if (this.phase !== 'playing' || this.recoveringT > 0 || this.calmT > 0 || !this.eco) return;
    const W = WHIRLPOOL;
    const turns = W.TURNS[0] + Math.floor(Math.random() * (W.TURNS[1] - W.TURNS[0] + 1));
    const dur = turns * W.TURN_SECONDS;
    const byE = this.eco.byId.get(casterId); const by = byE?.species;
    this.playerTrap = { t: dur, dur, turns, next: W.TURN_SECONDS, dmg: Math.max(1, Math.round(dmg * W.PLAYER_DRAIN_MULT)), by: byE ? this.bossLabel(byE) : 'the reef' };
    this.clearSlingAim();
    if (this.ride) this.dismount(true);
    const p = this.player; const [fx, fy, fz] = p.forward();
    this.pushNumber('WHIRLED', '#9fe8ff', p.x + fx * 2, p.y + fy * 2, p.z + fz * 2, true);
    Audio.bubble(4);
    this.toast('hunt', { kind: 'warn', title: 'Caught in a whirlpool!', body: `${by?.name ?? 'Something'} has you spinning — ${turns} turns, then it lets go.`, speciesId: by?.id, ttl: 3 });
  }

  /** A Dive (DIVE) burst out beneath the trainer: the hit already landed — the surge from below lifts them and rocks the view. */
  private divePlayer(casterId: number) {
    if (this.phase !== 'playing' || this.recoveringT > 0 || !this.eco) return;
    const by = this.eco.byId.get(casterId)?.species;
    this.player.vy += DIVE.PLAYER_LIFT;
    this.shakeT = Math.max(this.shakeT, 0.45);
    const p = this.player;
    this.pushFx('splash', p.x, p.y - 1.2, p.z, 2.2, '#bfefff');
    Audio.dig(true);
    this.toast('hunt', { kind: 'warn', title: 'Hit from below!', body: `${by?.name ?? 'Something'} dived under you and burst up through the water.`, speciesId: by?.id, ttl: 3 });
  }

  summaryLines(): string[] {
    const s = this.gen?.summary; if (!s) return [];
    return [
      ...s.schools.map((x) => `School · ${x}`),
      ...s.passives.map((x) => `Drifters · ${x}`),
      ...s.curious.map((x) => `Explorer · ${x}`),
      ...s.predators.map((x) => `Predator · ${x}`),
      ...s.bottom.map((x) => `Floor · ${x}`),
      ...s.defensive.map((x) => `Defensive · ${x}`),
      ...s.ambient.map((x) => `Ambient · ${x}`),
    ];
  }

  /** This dive was prepared from a saved run (a resume), not started fresh. */
  private resumedDive = false;
  /** Whether this dive opens with the arrival scene: EVERY fresh Level 1 dive (USER RULINGS 2026-12-23: Level 1
   *  only — the trainer comes to the reef by boat at the start of the journey, never on a later level — and each time
   *  that journey is started afresh, not once per trainer). Never a resumed dive, never with reduced motion. */
  wantsArrival(resumed = this.resumedDive): boolean {
    const save = useStore.getState().save;
    return this.phase === 'ready' && !resumed && !this.demo && !this.arena && this.level.id === ARRIVAL_LEVEL && !!save.trainer && !save.settings.reducedMotion;
  }
  /** The arrival is about to play or is playing (the renderer fetches the two friends' models while this holds). */
  get arrivalDue(): boolean { return this.phase === 'arrival' || this.wantsArrival(); }
  /** Play the arrival: the reef lives, nothing can reach the trainer, the camera belongs to the scene. */
  startArrival() {
    const store = useStore.getState(), ps = this.gen?.playerStart;
    if (this.phase !== 'ready' || !ps || !store.save.trainer) { this.start(); this.pause(); return; }
    const diver = store.save.trainer.id, crew = TRAINERS.map((t) => t.id).filter((id) => id !== diver).slice(0, 2) as [string, string];
    const yaw0 = this.player.yaw;
    // where the dive's own camera will be: the chase camera's spot, or the trainer's eyes
    const end = { x: ps.x, y: ps.y, z: ps.z, dist: 0 };
    if (store.save.settings.view === 'third') chaseCamera(end, { x: ps.x, y: ps.y, z: ps.z, yaw: yaw0, pitch: 0 }, this.eco?.obstacles ?? [], GAME.THIRD.DIST, 1 / 60, chaseSide(this.camAspect, store.isTouch));
    const setup: ArrivalSetup = { ps: { x: ps.x, y: ps.y, z: ps.z }, yaw0, diver, crew, end };
    this.arrival = { kind: 'arrival', t: 0, wait: 0, ready: false, setup, frame: arrivalAt(newArrivalFrame(), 0, setup), line: -1, cue: 0, boatAt: (o, t) => boatAt(o, t, setup) };
    this.phase = 'arrival';
    store.setArrival(null);
    Audio.init(); Audio.startAmbience();
    Audio.preloadVoices([0, 1, 2].map((i) => voiceClip('arrival', diver, i)));
    this.emit();
  }
  /** The renderer has the crew aboard: the scene may run. */
  arrivalReady() { if (this.arrival) this.arrival.ready = true; if (this.finale) this.finale.ready = true; }
  /** Skip to the end of the arrival (or reach it): the dive begins, paused for the controls prompt like any other. */
  finishArrival() {
    const a = this.arrival; if (!a || this.phase !== 'arrival') return;
    const store = useStore.getState();
    this.arrival = null; this.phase = 'ready';
    Audio.releaseVoices();
    store.setArrival(false);
    this.start(); this.pause();
  }
  private updateArrival(dt: number) {
    const a = this.arrival, eco = this.eco; if (!a || !eco) return;
    dt = Math.min(dt, 0.05);
    this.input.lookDX = 0; this.input.lookDY = 0;
    // the world keeps living: light, the reef, the sky — with the trainer out of everyone's reach
    this.timeOfDay = (this.timeOfDay + dt / (this.level.dayCycleMinutes * 60)) % 1;
    lightingAt(this.timeOfDay, this.lighting);
    const p = this.player;
    eco.update(dt, { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, speed: 0, huntable: false, lureActive: false }, this.lighting.nightness);
    this.sky?.update(dt, this.lighting, this.timeOfDay, p.x, p.z);
    eco.drainEvents();
    // the crew's models are a few megabytes: wait for them a while, then play regardless
    if (!a.ready || !this.trainerBodyReady) { a.wait += dt; if (a.wait < 8) return; a.ready = true; }
    const A = ARRIVAL;
    if (a.cue === 0) { Audio.boatEngine(A.STOP); a.cue = 1; }
    a.t += dt;
    if (a.cue === 1 && a.t >= A.MASK) { Audio.maskSnap(); a.cue = 2; }
    if (a.cue === 2 && a.t >= A.SPLASH) { Audio.splash(); Audio.bubble(3); a.cue = 3; }
    arrivalAt(a.frame, a.t, a.setup);
    if (a.frame.line !== a.line) {
      a.line = a.frame.line;
      const ln = a.line >= 0 ? (ARRIVAL_LINES[a.setup.diver] ?? ARRIVAL_LINES.kai)[a.line] : null;
      useStore.getState().setArrival(ln ? { speaker: ln[0], text: ln[1] } : null);
      if (ln) Audio.voice(voiceClip('arrival', a.setup.diver, a.line));     // the line is heard as well as read
    }
    if (a.t >= A.DURATION) this.finishArrival();
  }

  /** Whether the finale can play: the last level has just been cleared and its reef is still here. */
  wantsFinale(): boolean {
    const st = useStore.getState();
    return this.phase === 'complete' && !!this.eco && !this.demo && !this.arena && isFinalLevel(this.level.id) && !!st.save.trainer && !st.save.settings.reducedMotion;
  }
  /** DEV (the #finale page): play the finale on a freshly prepared last level, without clearing it first. */
  previewFinale(): boolean {
    if (this.phase !== 'ready' || !isFinalLevel(this.level.id)) return false;
    this.phase = 'complete';
    if (this.startFinale()) return true;
    this.phase = 'ready'; return false;
  }
  /** Play the finale (USER REQUEST 2026-12-22), from where the trainer is when the world is won. */
  startFinale() {
    const store = useStore.getState(), eco = this.eco;
    if (!this.wantsFinale() || !eco || !store.save.trainer) return false;
    const hero = store.save.trainer.id, crew = TRAINERS.map((t) => t.id).filter((id) => id !== hero).slice(0, 2) as [string, string];
    this.ride = null; this.clearSlingAim(); this.pendingThrows.length = 0;
    eco.cancelFerry();   // no Lapras ferry rising beside the boat: the scene belongs to the three friends
    const p = this.player;
    // the thumbs-up happens where the trainer is — brought down under the surface (they may have won from a bird's
    // back) and kept off the sand
    const x = p.x, z = p.z, y = Math.max(floorY(x, z) + 2.2, Math.min(p.y, -5));
    // the camera stands in front of them: the first of a few directions whose spot is in open water
    let yaw0 = p.yaw + Math.PI;
    for (const off of [Math.PI, 2.4, -2.4, 1.6, -1.6, 0.8, -0.8, 0]) {
      const yw = p.yaw + off, cx = x - Math.sin(yw) * 3.5 + Math.cos(yw) * 0.6, cz = z - Math.cos(yw) * 3.5 - Math.sin(yw) * 0.6, cy = y + 0.22;
      if (cy < floorY(cx, cz) + 0.6) continue;
      if (eco.obstacles.some((o) => Math.hypot(o.x - cx, o.y - cy, o.z - cz) < o.r + 0.5 || Math.hypot(o.x - (x + cx) / 2, o.y - cy, o.z - (z + cz) / 2) < o.r + 0.3)) continue;
      yaw0 = yw; break;
    }
    const isl = SKY.ISLANDS[1];   // the broad forested plateau
    const setup: FinaleSetup = { ps: { x, y, z }, yaw0, hero, crew, sx: x, sz: z, island: { x: Math.cos(isl.angle) * isl.r, z: Math.sin(isl.angle) * isl.r } };
    this.finale = { kind: 'finale', t: 0, wait: 0, ready: false, setup, frame: finaleAt(newArrivalFrame(), 0, setup), line: -1, cue: 0, boatAt: (o, t) => finaleBoatAt(o, t, setup) };
    this.phase = 'finale';
    store.setArrival(null);
    Audio.init(); Audio.startAmbience();
    Audio.preloadVoices((FINALE_LINES[hero] ?? []).map((_, i) => voiceClip('finale', hero, i)));
    this.emit();
    return true;
  }
  /** The finale is over (or skipped): the reef is given back and the game returns to the landing page. */
  finishFinale() {
    if (!this.finale || this.phase !== 'finale') return;
    this.finale = null;
    // the landing page first, so its tune (already playing since the boat left) carries straight through
    const store = useStore.getState();
    store.setArrival(false); store.setOverlay('none'); store.setScreen('start');
    this.end();
    setMenuMusicEarly(false);
  }
  /** Leave whichever boat scene is playing. */
  skipCine() { if (this.phase === 'finale') this.finishFinale(); else this.finishArrival(); }
  private updateFinale(dt: number) {
    const a = this.finale, eco = this.eco; if (!a || !eco) return;
    dt = Math.min(dt, 0.05);
    this.input.lookDX = 0; this.input.lookDY = 0;
    this.timeOfDay = (this.timeOfDay + dt / (this.level.dayCycleMinutes * 60)) % 1;
    lightingAt(this.timeOfDay, this.lighting);
    const p = this.player;
    eco.update(dt, { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, speed: 0, huntable: false, lureActive: false }, this.lighting.nightness);
    this.sky?.update(dt, this.lighting, this.timeOfDay, p.x, p.z);
    eco.drainEvents();
    if (!a.ready || !this.trainerBodyReady) { a.wait += dt; if (a.wait < 8) return; a.ready = true; }
    const F = FINALE;
    a.t += dt;
    if (a.cue === 0 && a.t >= F.THUMB + 0.15) { Audio.victory(); a.cue = 1; }
    if (a.cue === 1 && a.t >= F.KICK) { Audio.bubble(3); a.cue = 2; }
    if (a.cue === 2 && a.t >= F.BREACH) { Audio.splash(); a.cue = 3; }
    if (a.cue === 3 && a.t >= F.RUN_AT) { Audio.boatEngine(F.STOP - F.RUN_AT); a.cue = 4; }
    if (a.cue === 4 && a.t >= F.MASK_UP) { Audio.maskSnap(); a.cue = 5; }
    if (a.cue === 5 && a.t >= F.HAUL + 0.3) { Audio.splash(); a.cue = 6; }
    if (a.cue === 6 && a.t >= F.SHAKE[0]) { Audio.cheer(); a.cue = 8; }
    if (a.cue === 8 && a.t >= F.AWAY) { Audio.boatAway(F.DURATION - F.AWAY); setMenuMusicEarly(true); a.cue = 9; }
    finaleAt(a.frame, a.t, a.setup);
    const card = a.t >= F.CARD;
    const line = card ? 99 : a.frame.line;
    if (line !== a.line) {
      a.line = line;
      const ln = line >= 0 && line < 99 ? (FINALE_LINES[a.setup.hero] ?? FINALE_LINES.kai)[line] : null;
      useStore.getState().setArrival(card ? { speaker: '', text: FINALE_CARD, card: true } : ln ? { speaker: ln[0], text: ln[1] } : null);
      if (ln && !card) Audio.voice(voiceClip('finale', a.setup.hero, line));
    }
    if (a.t >= F.DURATION) this.finishFinale();
  }

  start() {
    if (this.phase !== 'ready' && this.phase !== 'paused') return;
    this.pendingThrows.length = 0;
    this.phase = 'playing';
    Audio.init(); Audio.startAmbience();
    this.persistRun();
    this.emit();
  }
  /** Only campaign dives feed the leaderboard — never the menu demo or the dev arena. */
  private get recordsStats() { return !this.demo && !this.arena && this.level.id <= 4; }
  /** The dive as the leaderboard sees it. */
  private runResult(cleared: boolean): RunResult {
    return { levelId: this.level.id, cleared, ...this.run, balls: this.ballsUsed, roster: this.companionsEnabled ? this.battleRoster() : [], casts: Object.fromEntries(this.castCounts) };
  }
  pause() { if (this.phase === 'playing') { this.phase = 'paused'; this.clearSlingAim(); Audio.setMusicPaused(true); useStore.getState().setPaused(true); this.emit(); } }
  resume() { if (this.phase === 'paused') { this.phase = 'playing'; Audio.setMusicPaused(false); useStore.getState().setPaused(false); this.emit(); } }
  end() {
    // "Quit to menu · progress is saved": the run, its clock included, is written now — not left at the last autosave
    if (this.phase === 'playing' || this.phase === 'paused') this.persistRun();
    disposeSheetsExcept(new Set());   // leaving the reef: give back every sheet
    this.sheets.clear();
    this.ride = null;
    if (this.arrival || this.finale) { this.arrival = null; this.finale = null; useStore.getState().setArrival(false); }
    setMenuMusicEarly(false); Audio.releaseVoices();
    this.phase = 'idle'; this.eco = null; this.gen = null; this.mission = null; this.sky = null; this.clearSlingAim();
    this.persistLoot();
    this.tutorial = null; useStore.getState().setHud({ tutorial: null, berries: null, chest: null });
    this.berries.endHeart([]);
    this.party = []; this.activePartners = [-1, -1]; this.downedSpecies = [];
    releasePointer();
    Audio.stopAmbience();
    useStore.getState().setPaused(false);
    this.emit();
  }

  get playing() { return this.phase === 'playing'; }

  // ------------------------------------------------------------------ Player actions

  selectBall(type: BallId) {
    const store = useStore.getState();
    store.setHud({ ballType: type, ballMode: 'pinned' });
    Audio.uiClick();
  }

  /** Back to automatic ball selection. */
  clearBallPin() {
    useStore.getState().setHud({ ballMode: 'auto' });
    Audio.uiClick();
  }
  cycleBall(dir: 1 | -1) {
    const store = useStore.getState();
    const inv = store.save.inventory;
    const cur = BALL_ORDER.indexOf(store.hud.ballType);
    for (let i = 1; i <= BALL_ORDER.length; i++) {
      const next = BALL_ORDER[(cur + dir * i + BALL_ORDER.length * 2) % BALL_ORDER.length];
      if (inv[next] > 0) { this.selectBall(next); return; }
    }
  }

  clearSlingAim() { this.slingAim.active = false; this.slingAim.armed = false; }

  /** Camera-space launch offsets so a touch throw starts exactly ON the on-screen Poké
   *  Ball — derived from the live fov/aspect and the ball's measured NDC position, which
   *  is what makes it hold in portrait AND landscape alike. */
  handOffsets() {
    const fwd = GAME.HAND_FWD_TOUCH;
    const tv = Math.tan(((this.camFov * Math.PI) / 180) / 2);
    const th = tv * this.camAspect;
    return { right: this.slingNdc.x * th * fwd, down: -this.slingNdc.y * tv * fwd, fwd };
  }

  /**
   * Attract mode: load a real level-1 reef and let it live behind the menu — schools,
   * feeding, guardians, predators, the surface and the sky — while a slow cinematic
   * camera laps it. No HUD, no mission, no audio, no collection side effects: every
   * event the ecosystem emits is discarded unseen.
   */
  async startDemo(): Promise<void> {
    if (this.demo || this.phase !== 'idle') return;
    this.demo = true;
    try {
      // the Reef Festival (src/data/season.ts) adds the Lapras ferry and an ice crew around the opening shot, cues
      // Articuno, and — where the device can afford its sheet — a Kyogre cruising the deep as an ordinary giant
      const festive = seasonActive();
      this.level = festive ? { ...DEMO_LEVEL, ferry: true } : DEMO_LEVEL; // the showcase cast: a packed reef, not the mission roster
      this.seed = randomSeed();
      const gen = generateEcosystem(this.level, this.seed);
      const hero = buildHeroShot(gen);
      if (festive) dressDemoCast(gen, hero, new RNG(this.seed ^ 0xfe57));
      const st = useStore.getState();
      const saver = batterySaverActive(st.save.settings.batterySaver);
      const rich = festive && !saver && resolveQuality(st.save.settings.quality, st.isTouch, saver) !== 'low';
      const ids = Array.from(new Set([...gen.spawns.map((s) => s.speciesId), ...SKY_SPECIES_IDS, ...(rich ? ['kyogre'] : [])]));
      const spriteIds = Array.from(new Set([...gen.spawns.map((s) => s.speciesId), ...SKY_COMMON_SPECIES_IDS])); // a legendary's sheet loads if one crosses
      const keep = new Set<string>(spriteIds);
      for (const t of this.party) { const b = baseSpeciesId(t); for (const v of ['front', 'back', 'shiny', 'shinyback'] as const) keep.add(sheetKey(b, v)); }
      disposeSheetsExcept(keep);
      for (const k of [...this.sheets.keys()]) if (!keep.has(k)) this.sheets.delete(k);
      await Promise.all([
        preloadSpeciesData(ids),
        preloadSprites(spriteIds).then((m) => { for (const [k, v] of m) this.sheets.set(k, v); }),
      ]);
      if (!this.demo) return; // the player headed into a real dive while we loaded
      // the ferry sails away from the camera, so it needs its back sheet (as in prepare())
      if (festive && ids.includes('lapras') && !this.sheets.has(sheetKey('lapras', 'back'))) loadSpriteSheet('lapras', 'back').then((sh) => this.sheets.set(sheetKey('lapras', 'back'), sh));
      // Articuno's sheet (several MB) loads behind the live demo rather than holding the landing page back; ensureSheets would catch it too
      if (festive && !this.sheets.has('articuno')) loadSpriteSheet('articuno', 'front').then((sh) => this.sheets.set('articuno', sh));
      this.gen = gen;
      this.eco = new Ecosystem(gen, maxHpOf);
      this.floes = this.eco.floes = festive ? placeFloes(gen, new RNG((this.seed ^ 0xf10e) >>> 0)) : [];
        this.eco.onPlayerDamage = () => {}; // nothing hurts the camera
      this.eco.peaceful = true; // …and nothing even tries: no proximity hostility, retaliation or chest guard at the camera (USER RULING 2026-11-22)
      this.eco.time = GAME.PREDATOR_GRACE; // the menu reef appears mid-life: no quiet opening
      this.balls = new BallSystem();
      this.sky = new SkyLife(this.seed ^ 0x51ab1e, (sid) => combatStatsOf(sid).maxHp);
      this.sky.peaceful = true; // flocks dive for fish, never at the camera
      this.sky.nightFlocks = true; // …and fly all night: the festival's landing is a moonlit reef, and the flocks are in the show
      this.bindFloeRaids(this.eco, this.sky); // …they do raid the ice crew on the floes: a fight on the landing page
      if (festive) {
        const lap = this.eco.alive.find((e) => e.species.id === 'lapras');
        if (lap) lap.t2 = DEMO.FESTIVE.FERRY_T2; // the ferry calls seconds into the show, in front of the camera…
        this.eco.ferryStandoff = DEMO.FESTIVE.FERRY_STANDOFF; // …but not in its face
        if (rich) {
          // NOT a boss (spawnBoss would draw a dormant silhouette or charge the camera): a giant that wanders the deep
          const a = hero.phi0 + Math.PI, x = hero.sx + Math.cos(a) * 30, z = hero.sz + Math.sin(a) * 30;
          const y = Math.min(-9, Math.max(floorY(x, z) + 7, -26));
          this.eco.spawn({ speciesId: 'kyogre', role: 'solo', groupIndex: -1, ambient: true, zone: zoneAt(x, z).id, pos: { x, y, z } });
        }
        // Articuno crosses the hero camera's view: its pass point is where the camera looks half a crossing after launch
        const passK = (DEMO.FESTIVE.LEGENDARY_FIRST_S + SKY.LEGENDARY_PASS_DURATION / 2) / DEMO.HERO_S;
        const vy = heroPose(hero, passK, DEMO.FESTIVE.HERO_PITCH_MIN).yaw;
        this.sky.primeLegendary('articuno', DEMO.FESTIVE.LEGENDARY_FIRST_S, Math.atan2(-Math.cos(vy), -Math.sin(vy)));
        this.demoLegT = DEMO.FESTIVE.LEGENDARY_REPRIME_S;
      }
      this.timeOfDay = festive ? DEMO.FESTIVE.TIME_OF_DAY : DEMO.TIME_OF_DAY;
      this.demoPath = buildDemoPath(gen);
      this.demoLUT = buildArcLUT(this.demoPath);
      const lapLen = this.demoLUT[this.demoLUT.length - 1];
      this.demoLoopS = Math.max(DEMO.MIN_LOOP_S, Math.min(DEMO.MAX_LOOP_S, lapLen / DEMO.CRUISE));
      this.demoT = 0;
      this.demoHero = hero;
      this.demoClock = 0;
      const pose = heroPose(this.demoHero, 0, festive ? DEMO.FESTIVE.HERO_PITCH_MIN : undefined);
      this.lighting = lightingAt(this.timeOfDay, this.lighting);
      if (festive) festivalSky(this.lighting, pose.yaw);
      this.player.reset(pose.x, pose.y, pose.z, pose.yaw);
      this.shakeT = 0;
      useStore.getState().setDemoLive(true);
      this.emit();
    } catch (e) {
      console.error('attract mode failed to start — menu keeps its static backdrop', e);
      this.demo = false;
    }
  }

  /**
   * The move dojo: an empty reef, your chosen companion at your side, and an immortal
   * Dondozo dummy 14m ahead. Clicks cast moves straight at the dummy (a guaranteed target),
   * so every move's design/animation/feel can be reviewed without aiming or stakes.
   * DEV playtesting rig — entered via #arena, never part of the campaign flow.
   */
  async startArena(): Promise<void> {
    if (this.demo) this.endDemo();
    if (this.arena) return;
    this.phase = 'preparing';
    this.level = {
      ...getLevel(1), id: 99, name: 'Move Arena', title: 'MOVE ARENA', subtitle: 'The Dojo',
      companions: true, bossPhases: [], timeOfDay: 0.35, dayCycleMinutes: 999,
      spawn: { schools: 0, passiveGroups: 0, curious: 0, predators: 0, bottom: 0, defensive: 0, ambient: { schools: 0, drifters: 0, giants: 0, legendaryChance: 0 } },
      mission: { schoolGroups: [], passiveGroups: [], curious: 0, bottom: 0, defensive: 0 },
    };
    this.seed = 777;
    this.gen = generateEcosystem(this.level, this.seed);
    await Promise.all([
      preloadSpeciesData(['dondozo']),
      preloadSprites(['dondozo']).then((m) => { for (const [k, v] of m) this.sheets.set(k, v); }),
    ]);
    this.eco = new Ecosystem(this.gen, maxHpOf);
    this.eco.onPlayerDamage = () => {};
    this.eco.time = GAME.PREDATOR_GRACE;
    this.balls = new BallSystem();
    this.sky = null;
    this.mission = null;
    this.tutorial = null;
    this.restockLeft = null;
    const ps = this.gen.playerStart;
    this.player.reset(ps.x, ps.y, ps.z, 0);
    this.timeOfDay = 0.35; this.lighting = lightingAt(this.timeOfDay, this.lighting);
    this.elapsed = 0; this.ballsUsed = 0; this.lureCooldown = 0; this.completeTimer = -1; this.hintStep = 2; this.hintTimer = 0;
    this.playerHp = COMBAT.PLAYER_MAX_HP; this.recoveringT = 0; this.calmT = 0; this.regenGrace = 0; this.ride = null;
    this.bossWave = -1; this.bossPhaseActive = false; this.bossIds = []; this.shakeT = 0; this.autoSend = [];
    this.bossEncounter = 'none'; this.pendingWaveConfig = null; this.eco.bossesActive = true;
    this.battleStats.clear(); this.castCounts.clear(); this.recentDmg.clear(); this.lastHitter.clear();
    this.party = []; this.activePartners = [-1, -1]; this.downedSpecies = [];
    const [fx, , fz] = this.player.forward();
    this.arenaAnchor = { x: ps.x + fx * 14, y: ps.y, z: ps.z + fz * 14 };
    const boss = this.eco.spawnBoss('dondozo', this.arenaAnchor.x, this.arenaAnchor.z, false);
    boss.y = this.arenaAnchor.y;
    this.arenaBossId = boss.id;
    this.eco.immortalId = boss.id; // the dummy survives any hit — HP clamps at 1 and refills
    const store = useStore.getState();
    store.setLevel(99, this.seed);
    store.setMission(null);
    store.setHud({ ballType: 'pokeball', ballMode: 'auto', lureRemaining: 0, lureCooldown: 0, predatorAlert: false, huntingSpecies: null, hint: null, tutorial: null, slingHot: false, atRisk: [], nearestTarget: null, timeOfDay: this.timeOfDay, ecoSummary: [], bossBar: null, bossIntro: null, berries: null, chest: null });
    this.arena = true;
    this.phase = 'playing';
    this.arenaSelect('corsola');
    this.emit();
  }

  /** Swap the fielded test companion. */
  arenaSelect(speciesId: string) {
    if (!this.arena || !this.eco) return;
    this.arenaRefield = null;
    this.downedSpecies = [];
    // DOJO_SHINY species are fielded as shinies here, so the shiny look and clips can be reviewed (USER REQUEST 2026-12-18)
    this.setParty([makeToken(speciesId, DOJO_SHINY.has(speciesId))]);
    // the dojo reviews the species' TRUE kit — strip the companion all-damage override
    const partner = this.eco.byId.get(this.activePartners[0]);
    if (partner) partner.kitOverride = undefined;
    // a sky Pokémon fights from the air, so the stage moves to the waterline: the dummy
    // rises until its back breaks the swell, and the trainer hangs just under it — the
    // underwater camera sees both the surfaced dummy and the bird hovering above the water
    // (from above, the surface hides everything beneath it)
    const sky = !!getSpecies(speciesId).skyOnly;
    const boss = this.eco.byId.get(this.arenaBossId);
    this.arenaAnchor.y = sky ? -Math.max(0.8, (boss?.species.size ?? 5) * 0.45) : (this.gen?.playerStart.y ?? this.arenaAnchor.y);
    if (sky) { this.player.y = -1.7; this.player.vy = 0; }
  }

  /** Fire the companion's move at the dummy — guaranteed target, zero aim required. */
  arenaCast(moveSlot: 0 | 1 = 0): boolean {
    if (!this.arena || !this.eco) return false;
    // the dojo is entered via #arena, skipping the Enter-Reef click that unlocks WebAudio —
    // this call IS inside the player's click, so it is the gesture that unlocks sound
    Audio.init();
    const partner = this.eco.byId.get(this.activePartners[0]);
    const boss = this.eco.byId.get(this.arenaBossId);
    if (!partner || !boss) return false;
    if (!this.eco.moves.ready(partner, moveSlot)) return false;
    const mv = kitOf(partner)[moveSlot];
    if (isSupportive(mv)) return this.eco.moves.cast(partner, moveSlot, { kind: 'entity', id: partner.id });
    if (this.arenaTarget === 'me') {
      // the companion is parked across the stage (held there through the wind-up and the flight) and fires at the trainer
      this.arenaHoldT = 1.6;
      this.arenaHoldPartner(partner);
      return this.eco.moves.cast(partner, moveSlot, { kind: 'player' });
    }
    return this.orderCast(partner, moveSlot, boss);
  }

  /** The dojo's firing spot for Target: me — 10 m up the stage's line (inside every ranged move's reach), a step to the side of the dummy's line. */
  private arenaHoldPartner(partner: Entity) {
    const ps = this.gen?.playerStart; if (!ps) return;
    const ax = this.arenaAnchor.x - ps.x, az = this.arenaAnchor.z - ps.z;
    const al = Math.hypot(ax, az) || 1;
    const fx = ax / al, fz = az / al;
    partner.x = ps.x + fx * 10 + fz * 4; partner.z = ps.z + fz * 10 - fx * 4; partner.y = this.arenaAnchor.y;
    partner.vx = partner.vy = partner.vz = 0;
  }

  /** Knock the fielded companion out on the spot, to review its FAINT choreography; it is re-fielded once the body is gone. */
  arenaKnockOut(): boolean {
    if (!this.arena || !this.eco) return false;
    Audio.init();
    const partner = this.eco.byId.get(this.activePartners[0]);
    if (!partner || partner.state === 'ko') return false;
    partner.hp = 0;
    this.eco.knockOut(partner, this.arenaBossId);
    this.arenaRefield = { speciesId: partner.species.id, t: faintSeconds(partner.species.id) + 0.6 };
    return true;
  }

  /** Fresh dummy on demand. */
  arenaResetBoss() {
    const boss = this.arena ? this.eco?.byId.get(this.arenaBossId) : undefined;
    if (boss) boss.hp = boss.maxHp;
  }

  /** The dojo keeps everyone alive and the dummy anchored — a stage, not a fight. */
  private arenaTick() {
    const eco = this.eco;
    if (!eco) return;
    this.playerHp = COMBAT.PLAYER_MAX_HP; this.recoveringT = 0;
    const boss = eco.byId.get(this.arenaBossId);
    if (boss) {
      boss.mcd[0] = 9; boss.mcd[1] = 9;              // the dummy never fights back
      // …not even its giant charge lunge: hold the charge countdown so one is never even
      // SCHEDULED (knocking it out of 'charging' after the fact made the boss AI re-enter
      // and re-announce the charge every think — an alarm+breach siren loop at ~10Hz)
      boss.t2 = 999;
      if (boss.state === 'charging') { boss.state = 'wander'; boss.stateT = 0; }
      boss.vx *= 0.7; boss.vy *= 0.7; boss.vz *= 0.7; // and holds its ground
      boss.x += (this.arenaAnchor.x - boss.x) * 0.02;
      boss.y += (this.arenaAnchor.y - boss.y) * 0.02;
      boss.z += (this.arenaAnchor.z - boss.z) * 0.02;
      if (boss.hp < boss.maxHp * 0.06) boss.hp = boss.maxHp; // immortal punching bag
    }
    // safety floor only — a constant refill would hide what heal moves like Aqua Ring restore
    const partner = eco.byId.get(this.activePartners[0]);
    if (partner && partner.hp < partner.maxHp * 0.2) partner.hp = partner.maxHp;
    // Target: me — hold the shooter on its spot until the bolt has flown, then let it swim back to your side
    if (partner && this.arenaHoldT > 0) { this.arenaHoldT -= 1 / 60; this.arenaHoldPartner(partner); }
    // a knocked-out review subject swims back in once its body is gone
    if (this.arenaRefield) { this.arenaRefield.t -= 1 / 60; if (this.arenaRefield.t <= 0) { const id = this.arenaRefield.speciesId; this.arenaRefield = null; this.arenaSelect(id); } }
  }

  endArena() {
    if (!this.arena) return;
    this.arena = false;
    this.arenaBossId = -1;
    this.end();
  }

  endDemo() {
    if (!this.demo) return;
    this.demo = false;
    this.demoPath = null; this.demoLUT = null; this.demoHero = null;
    this.eco = null; this.sky = null; this.gen = null;
    useStore.getState().setDemoLive(false);
  }

  private updateDemo(dt: number) {
    const eco = this.eco;
    if (!eco || !this.demoPath || !this.demoLUT) return;
    dt = Math.min(dt, 0.05);
    this.demoClock += dt;
    const festive = this.festive;
    this.timeOfDay = (this.timeOfDay + (dt * (festive ? DEMO.FESTIVE.DAY_DRIFT : DEMO.DAY_DRIFT)) / (this.level.dayCycleMinutes * 60)) % 1;
    lightingAt(this.timeOfDay, this.lighting);
    this.snow = festive ? 1 : 0;
    const p = this.player;
    const px = p.x, py = p.y, pz = p.z;
    // the opening shot first (landing page), easing into the lap's first pose; then the lap, forever
    let pose: { x: number; y: number; z: number; yaw: number; pitch: number };
    if (this.demoHero && this.demoClock < DEMO.HERO_S) {
      pose = heroPose(this.demoHero, this.demoClock / DEMO.HERO_S, festive ? DEMO.FESTIVE.HERO_PITCH_MIN : undefined);
      const bl = (this.demoClock - (DEMO.HERO_S - DEMO.HERO_BLEND_S)) / DEMO.HERO_BLEND_S;
      if (bl > 0) { const lp = { ...demoPose(this.demoPath, arcT(this.demoLUT, 0)) }; pose = mixPose(pose, lp, bl * bl * (3 - 2 * bl)); }
      this.demoT = 0;
    } else {
      this.demoT = (this.demoT + dt) % this.demoLoopS;
      pose = demoPose(this.demoPath, arcT(this.demoLUT, this.demoT / this.demoLoopS));
    }
    p.x = pose.x; p.y = pose.y; p.z = pose.z; p.yaw = pose.yaw; p.pitch = pose.pitch;
    if (festive) festivalSky(this.lighting, pose.yaw); // the moon rides ahead-right of wherever the camera looks
    p.vx = (p.x - px) / dt; p.vy = (p.y - py) / dt; p.vz = (p.z - pz) / dt;
    p.speed = Math.hypot(p.vx, p.vy, p.vz);
    p.swayT += dt * 0.7; // gentle breathing
    eco.playerYaw = p.yaw;
    // menu drama: predators (and ambushing bottom dwellers) shake off their rest between
    // hunts much faster than in a real dive — and the ones near the camera are hungrier
    // still, so chases and guardian stand-offs happen where the viewer is looking
    for (const e of eco.alive) {
      if (e.huntCooldown > 3 && (e.behavior === 'predator' || e.species.secondary.includes('predator'))) {
        const near = Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) < DEMO.HUNT_NEAR_R;
        e.huntCooldown -= ((near ? DEMO.HUNT_HASTE_NEAR : DEMO.HUNT_HASTE) - 1) * dt;
      }
    }
    eco.update(dt, { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, speed: p.speed, lureActive: false }, this.lighting.nightness);
    this.sky?.update(dt, this.lighting, this.timeOfDay, p.x, p.z);
    // the festival's Articuno: cued back a little while after each crossing ends (its sheet stays loaded — the demo
    // never runs the legendaryVanish handler that releases it in play)
    if (festive && this.sky && this.sky.legendaryIdx < 0) {
      this.demoLegT -= dt;
      if (this.demoLegT <= 0) { this.sky.primeLegendary('articuno', 2); this.demoLegT = DEMO.FESTIVE.LEGENDARY_REPRIME_S; }
    }
    this.ensureSheets(dt);
    // a display, not a play session: drain and discard everything
    eco.drainEvents(); this.balls.drainEvents();
    if (this.sky) for (const ev of this.sky.drainEvents()) if (ev.type === 'floeStrike') this.handleFloeStrike(ev, false); // the ice fights are real even here
  }

  private sheetTick = 0;
  /**
   * Once a second: every Pokémon alive in the reef or the sky has its sheet loading or loaded. Sheets are
   * loaded on demand now — bosses when their wave rises, legendaries when one crosses, species a resume
   * brought back — so this is what keeps a late arrival from swimming invisible (the renderer skips a
   * species whose sheet is missing; `loadSpriteSheet` is a cache hit once a load is under way).
   */
  private ensureSheets(dt: number) {
    this.sheetTick -= dt;
    if (this.sheetTick > 0) return;
    this.sheetTick = 1;
    const want = (id: string, variant: 'front' | 'shiny' | 'idle' | 'strike' | 'shinyidle' | 'shinystrike' | 'primalidle' | 'primalshinyidle') => {
      const key = sheetKey(id, variant);
      if (this.sheets.has(key) || !SPECIES[id]) return;
      loadSpriteSheet(id, variant).then((sh) => this.sheets.set(key, sh));
    };
    if (this.eco) for (const e of this.eco.alive) {
      want(e.species.id, 'front'); if (e.isShiny) want(e.species.id, 'shiny');
      // the drawn clips, a few KB each: the behaviour clip, and a cast clip of its own where there is one — a shiny's
      // are cut from its shiny sheet
      if (IDLE_CLIP[e.species.id]) want(e.species.id, e.isShiny ? 'shinyidle' : 'idle');
      if (e.primal?.fated && IDLE_CLIP[e.species.id]) want(e.species.id, e.isShiny ? 'primalshinyidle' : 'primalidle'); // a fated Kyogre: its Primal form's own cut, ready before it reverts
      if (CAST_CLIP[e.species.id] === 'strike') want(e.species.id, e.isShiny ? 'shinystrike' : 'strike');
    }
    if (this.sky) for (const b of this.sky.birds) { if (b.state === 'gone') continue; want(b.speciesId, 'front'); if (b.shiny) want(b.speciesId, 'shiny'); }
  }

  /** Fire whatever is in hand along `dir`: Poké Balls by hand (at `power`), the chest's Ball Launcher, or the Catch Laser. */
  fire(dirX: number, dirY: number, dirZ: number, power = 1): boolean {
    const w = this.chest.weapon;
    if (w === 'laserGun') return this.fireLaser(dirX, dirY, dirZ);
    if (w === 'ballGun') return this.throwBall(dirX, dirY, dirZ, GAME.THROW_SPEED * CHEST.GUN.SPEED_MUL, 'launcher');
    return this.throwBall(dirX, dirY, dirZ, GAME.THROW_SPEED * power);
  }

  /** The launcher throws faster and connects wider: the slingshot preview and lock-on follow these. */
  get throwSpeedMul(): number { return this.chest.weapon === 'ballGun' ? CHEST.GUN.SPEED_MUL : 1; }
  get throwHitMul(): number { return this.chest.weapon === 'ballGun' ? CHEST.GUN.HIT_MUL : 1; }
  /** Third-person throws fly faster (GAME.THIRD.THROW_SPEED): the engine and both previews multiply by this. */
  get viewThrowMul(): number { return this.viewMode === 'third' ? GAME.THIRD.THROW_SPEED : 1; }
  /** Hand throws wound up but not yet released (third person): the ball leaves when `t` runs out, aimed then. */
  private pendingThrows: { t: number; type: BallId; dyaw: number; dpitch: number; speed: number }[] = [];
  private releaseThrows(dt: number) {
    for (let i = this.pendingThrows.length - 1; i >= 0; i--) {
      const th = this.pendingThrows[i];
      th.t -= dt;
      if (th.t > 0) continue;
      this.pendingThrows.splice(i, 1);
      // where the crosshair is now, plus whatever the throw was offset by when it began (a slingshot's drag)
      const p = this.player, lim = Math.PI / 2 - 0.05;
      const yaw = p.yaw + th.dyaw, pitch = Math.max(-lim, Math.min(lim, p.pitch + th.dpitch)), cp = Math.cos(pitch);
      const { origin: [ox, oy, oz], dir: [dx, dy, dz] } = this.throwSolution(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp, th.speed);
      this.balls.throw(th.type, ox, oy, oz, dx, dy + THROW_LIFT, dz, th.speed, 1);
      Audio.throwBall();
    }
  }

  /** Throw the selected ball along the look direction — from the bag, or from the Ball Launcher's own magazine
   *  (which never touches the bag and never starts the restock). Returns false if nothing could be thrown. */
  throwBall(dirX: number, dirY: number, dirZ: number, speed: number = GAME.THROW_SPEED, source: 'hands' | 'launcher' = 'hands'): boolean {
    if (!this.playing || !this.eco || this.recoveringT > 0) return false;
    // companion levels catch at the SURFACE only — underwater, the team does the fighting
    if (!this.catchingAllowed) return false;
    const store = useStore.getState();
    let type = store.hud.ballType;
    const launcher = source === 'launcher';
    let inv: Record<BallId, number> | null = null;
    if (launcher) {
      const mag = this.chest.loot.ballGun;
      if (!mag) return false;
      if (mag[type] <= 0 || store.hud.ballMode === 'auto') type = pickBall(this.aimSpecies, mag);
      if (mag[type] <= 0) { const alt = BALL_ORDER.find((b) => mag[b] > 0); if (!alt) return false; type = alt; }
      this.chest.consumeGunBall(type);
      if (type !== store.hud.ballType) store.setHud({ ballType: type });
    } else {
      inv = { ...store.save.inventory };
      if (inv[type] <= 0) {
        const alt = BALL_ORDER.find((b) => inv![b] > 0);
        if (!alt) return false;
        type = alt; store.setHud({ ballType: alt });
      }
      inv[type] -= 1;
      store.setInventory(inv);
    }
    store.incBallsThrown();
    this.ballsUsed++;
    const p = this.player;
    // touch throws fly out of the on-screen Poké Ball (low-right) and converge onto the aim ray
    this.trainerFx.throwT = 0;
    speed *= this.viewThrowMul;
    if (this.viewMode === 'third' && !launcher) {
      // a hand throw seen from behind: the arm winds up first, and the ball leaves the hand when it comes through
      const dyaw = Math.atan2(-dirX, -dirZ) - p.yaw, dpitch = Math.asin(Math.max(-1, Math.min(1, dirY))) - p.pitch;
      this.pendingThrows.push({ t: GAME.THIRD.WINDUP, type, dyaw: Math.atan2(Math.sin(dyaw), Math.cos(dyaw)), dpitch, speed });
    } else {
      const { origin: [ox, oy, oz], dir: [tdx, tdy, tdz] } = this.throwSolution(dirX, dirY, dirZ, speed);
      this.balls.throw(type, ox, oy, oz, tdx, tdy + THROW_LIFT, tdz, speed, launcher ? CHEST.GUN.HIT_MUL : 1);
      if (launcher) Audio.launcher(); else Audio.throwBall();
    }
    if (store.hud.ballMode === 'pinned') store.setHud({ ballMode: 'auto' }); // a pin lasts one throw
    if (this.tutorial) { if (dirY > 0.3) this.tutObs.threwSky = true; else this.tutObs.threwWater = true; }
    if (this.hintStep === 0) { this.hintStep = 1; this.hintTimer = 0; }
    if (inv) {
      const total = BALL_ORDER.reduce((n, b) => n + inv![b], 0);
      if (total === 0 && this.restockLeft === null) {
        const base = this.level.restockSeconds ?? GAME.RESTORE_DURATION_MS / 1000;
        const boosted = this.chest.takeTimerCharge(); // a Restock Timer charge, if there is one, pays for TIMER_CUT seconds of it
        this.setRestock(restockFor(base, boosted));
        // No duration in the copy — players discover the longer L3/L4 wait from the countdown itself
        store.pushToast({ kind: 'warn', title: 'Out of Poké Balls', body: boosted ? `Your supply is being restored — a Restock Timer charge took ${CHEST.TIMER_CUT} s off the wait.` : 'Your supply is being restored — watch the countdown.', ttl: 5 });
        if (boosted) this.syncChestHud(); // the banner's ×2 badge reads the snapshot
      }
    }
    if (launcher) { this.handleChestEvents(); this.syncChestHud(); }
    return true;
  }

  /** The first wild the laser's ray crosses within range (bosses, companions and the ferry are never targets). */
  private laserTarget(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): Entity | null {
    const eco = this.eco; if (!eco) return null;
    const L = CHEST.LASER;
    let hit: Entity | null = null, hitT: number = L.RANGE;
    for (const e of eco.alive) {
      if (e.isBoss || e.role === 'partner') continue; // the laser never catches a boss
      const st = e.state;
      if (st === 'ko' || st === 'caught' || st === 'captureAttempt' || st === 'removed' || st === 'ferryRise' || st === 'ferry' || st === 'ferryVoyage' || st === 'ferryDisembark' || st === 'burrow' || st === 'ambush' || isDiving(e)) continue;
      const ex = e.x - ox, ey = e.y - oy, ez = e.z - oz;
      const t = ex * dx + ey * dy + ez * dz;
      if (t <= 0 || t > hitT) continue;
      const r = e.species.size * 0.5 + L.HIT_PAD;
      const px = ox + dx * t - e.x, py = oy + dy * t - e.y, pz = oz + dz * t - e.z;
      if (px * px + py * py + pz * pz <= r * r) { hit = e; hitT = t; }
    }
    return hit;
  }

  /** The chest's Catch Laser: a hitscan along `dir`. Each shot takes 1/N of a wild's HP by its stage, and the
   *  shot that empties it CAPTURES it (Ecosystem.autoCapture) — collection, mission credit, the works. */
  private fireLaser(dirX: number, dirY: number, dirZ: number): boolean {
    const eco = this.eco;
    if (!this.playing || !eco || this.recoveringT > 0 || !this.catchingAllowed) return false;
    if (!this.chest.consumeLaser()) { this.handleChestEvents(); return false; }
    const store = useStore.getState();
    const { origin: [ox0, oy0, oz0], dir: [dx, dy, dz] } = this.throwSolution(dirX, dirY, dirZ);
    this.trainerFx.throwT = 0;
    // the bolt leaves the muzzle of the laser the trainer is holding (WeaponView), a little past the hand
    const ox = ox0 + dx * 0.45, oy = oy0 + dy * 0.45 - 0.02, oz = oz0 + dz * 0.45;
    const hit = this.laserTarget(ox, oy, oz, dx, dy, dz);
    const R = CHEST.LASER.RANGE;
    const end = hit ? { x: hit.x, y: hit.y, z: hit.z } : { x: ox + dx * R, y: oy + dy * R, z: oz + dz * R };
    this.pushFx('laser', ox, oy, oz, 1, LOOT.laserGun.color, end);
    Audio.laser();
    this.ballsUsed++;
    if (hit) {
      const before = hit.hp;
      eco.damage(hit, laserFraction(hit.species.stage, hit.maxHp), 'laser', -2);
      this.pushFx('hit', hit.x, hit.y, hit.z, hit.species.size, LOOT.laserGun.color);
      if (hit.state !== 'caught') this.pushNumber(`-${Math.round(before - hit.hp)}`, LOOT.laserGun.color, hit.x, hit.y + hit.species.size * 0.5, hit.z, false);
      this.handleEcoEvents(); // the catch, if this was the finishing shot, lands right away
    }
    this.handleChestEvents(); this.syncChestHud();
    return true;
  }

  /** Loot bar slot `slot` (keys G H J K, or a tap): equip the launcher or the laser, arm the timer, eat a blue heart. */
  useLoot(slot: number): boolean {
    if (!this.playing || this.recoveringT > 0 || this.arena || !this.eco) return false;
    const store = useStore.getState();
    const ok = this.chest.use(slot, {
      lives: this.lives, maxLives: COMBAT.PLAYER_LIVES_MAX, setLives: (n) => { this.lives = n; store.setHud({ lives: n }); this.persistRun(); },
      // J during a restock spends a charge on it right now (TIMER_CUT seconds off what is left)
      restockLeft: this.restockLeft,
      cutRestock: (left) => this.setRestock(left),
    });
    this.handleChestEvents(); this.syncChestHud();
    return ok;
  }

  /** A notification on one of the allowed channels (everything else is dropped by the store). */
  private toast(channel: NonNullable<Toast['channel']>, t: Omit<Toast, 'id' | 'channel'>) { useStore.getState().pushToast({ ...t, channel }); }

  private handleChestEvents() {
    const evs = this.chest.drainEvents();
    if (!evs.length) return;
    const store = useStore.getState(); const c = this.chest.pos;
    const keyOf = (id: LootId) => LOOT_KEYS[LOOT_ORDER.indexOf(id)];
    const how = (id: LootId) => (store.isTouch ? 'Tap it in the loot bar' : `Press ${keyOf(id)}`);
    const p = this.player; const [fx, fy, fz] = p.forward();
    for (const ev of evs) {
      switch (ev.type) {
        case 'unlocked':
          Audio.uiConfirm();
          this.toast('chest', { kind: 'event', title: 'The treasure chest is unguarded!', body: `Stay on top of it for ${CHEST.DWELL_SECONDS} s, or land ${CHEST.MASTER_HITS} Master Balls on it — the reef will defend it.`, icon: CHEST_ICONS.closed, ttl: 7 });
          break;
        case 'hit':
          Audio.chestHit();
          if (c) this.pushNumber(`${ev.n} / ${ev.needed}`, '#ffd166', c.x, c.y + 1.2, c.z, false);
          break;
        case 'rejected':
          if (ev.reason === 'open' || this.chestToastT > 0) break;
          this.chestToastT = 6;
          this.toast('chest', ev.reason === 'locked'
            ? { kind: 'warn', title: 'The chest is guarded', body: 'Catch the shiny Blastoise and the shiny Feraligatr first.', icon: CHEST_ICONS.closed, ttl: 4 }
            : { kind: 'info', title: 'Only Master Balls open it', body: `${CHEST.MASTER_HITS} of them — or stay on the chest for ${CHEST.DWELL_SECONDS} s.`, icon: CHEST_ICONS.closed, ttl: 4 });
          break;
        case 'opening':
          Audio.chestOpen();
          if (c) this.pushFx('catch', c.x, c.y + 0.8, c.z, 1.6);
          this.toast('chest', { kind: 'event', title: ev.how === 'master' ? `${CHEST.MASTER_HITS} Master Balls — the chest opens!` : 'The chest opens!', body: 'Swim to it to take what is inside.', icon: CHEST_ICONS.open, ttl: 5 });
          break;
        case 'open': break;
        case 'looted':
          Audio.lootPickup();
          this.run.treasures += ev.loot.length;
          for (const id of ev.loot) this.toast('chest', { kind: 'catch', title: `${LOOT[id].name} acquired`, body: `${how(id)} · ${LOOT[id].blurb}`, icon: LOOT[id].icon, ttl: 7 });
          break;
        case 'equip':
          Audio.uiClick();
          if (ev.weapon === 'hands') this.toast('chest', { kind: 'info', title: 'Back to throwing by hand', ttl: 2.5 });
          else this.toast('chest', { kind: 'info', title: `${LOOT[ev.weapon].name} equipped`, icon: LOOT[ev.weapon].icon, ttl: 4,
            body: ev.weapon === 'ballGun' ? (store.isTouch ? 'Drag the launcher to aim, release to fire' : 'Left click fires · 1–4 still pick the ball') : (store.isTouch ? 'Tap the laser to fire at the crosshair' : 'Left click fires at the crosshair') });
          break;
        case 'use':
          if (ev.id === 'blueHeart') {
            Audio.restore();
            this.pushNumber(`+${CHEST.HEART_LIVES} ♥`, '#60a5fa', p.x + fx * 2, p.y + fy * 2 - 0.2, p.z + fz * 2, true);
            this.toast('chest', { kind: 'catch', title: 'Blue Heart', body: `${ev.lives} lifelines now`, icon: LOOT.blueHeart.icon, ttl: 4 });
          } else if (ev.id === 'timer') {
            Audio.uiConfirm();
            const left = ev.left ?? 0;
            this.toast('chest', ev.cut
              ? { kind: 'info', title: `Restock Timer · −${CHEST.TIMER_CUT} s`, body: `${left} charge${left === 1 ? '' : 's'} left — each later restock starts ${CHEST.TIMER_CUT} s shorter on its own.`, icon: LOOT.timer.icon, ttl: 4 }
              : { kind: 'info', title: `Restock Timer · ${left} charge${left === 1 ? '' : 's'}`, body: `Your next ${left} Poké Ball restock${left === 1 ? ' is' : 's are'} ${CHEST.TIMER_CUT} s shorter — press J during a restock to cut it now.`, icon: LOOT.timer.icon, ttl: 4 });
          }
          break;
        case 'blocked':
          Audio.uiClick();
          this.toast('chest', ev.reason === 'empty'
            ? { kind: 'warn', title: `No ${LOOT[ev.id].name}`, body: 'Open the treasure chest at the heart of the reef.', icon: LOOT[ev.id].icon, ttl: 3 }
            : { kind: 'warn', title: 'Lifelines are full', body: `You already have ${COMBAT.PLAYER_LIVES_MAX} — the heart keeps.`, icon: LOOT.blueHeart.icon, ttl: 3 });
          break;
        case 'weaponEmpty':
          Audio.uiClick();
          this.toast('chest', { kind: 'info', title: `${LOOT[ev.weapon as LootId].name} is empty`, body: 'Back to throwing by hand.', icon: LOOT[ev.weapon as LootId].icon, ttl: 3 });
          break;
        // the stray reef drop (CHEST.REEF_DROP): announced and picked up like a berry, stacked into the bag like chest loot
        case 'drop':
          this.toast('chest', { kind: 'event', title: `A ${LOOT[ev.id].name} washed onto the reef`, body: 'Search the sea floor — a gold pointer picks it up within 50 m.', icon: LOOT[ev.id].icon, ttl: 5 });
          this.persistRun();
          break;
        case 'dropPickup':
          Audio.lootPickup();
          this.run.treasures++;
          this.pushFx('lure', ev.x, ev.y + 0.3, ev.z, 0.9, LOOT[ev.id].color);
          this.toast('chest', { kind: 'catch', title: `${LOOT[ev.id].name} acquired`, body: `${how(ev.id)} · ${LOOT[ev.id].blurb}`, icon: LOOT[ev.id].icon, ttl: 7 });
          this.persistRun();
          break;
      }
    }
  }

  /** Publish the chest + loot bar when something about it changed (hud tick, and right after a key press). */
  private syncChestHud() {
    const store = useStore.getState();
    if (this.arena || !this.eco || !this.chest.present) { if (store.hud.chest) store.setHud({ chest: null }); return; }
    const snap = this.chest.hudSnapshot(this.player, this.eco.chestGuardiansAlive());
    if (!snap) return;
    if (snap.nearest) snap.nearest = { distance: Math.round(snap.nearest.distance * 2) / 2, dx: Math.round(snap.nearest.dx * 10) / 10, dz: Math.round(snap.nearest.dz * 10) / 10 };
    if (snap.drop) snap.drop = { id: snap.drop.id, distance: Math.round(snap.drop.distance * 2) / 2, dx: Math.round(snap.drop.dx * 10) / 10, dz: Math.round(snap.drop.dz * 10) / 10 };
    snap.dwell01 = Math.round(snap.dwell01 * 50) / 50;
    const key = JSON.stringify(snap);
    if (key === this.chestHudKey) return;
    this.chestHudKey = key;
    store.setHud({ chest: snap });
    this.persistLoot();
  }

  /** The bag is the save's (SaveData.loot): written whenever it changes, so it outlives hearts, resumes and dives. */
  private persistLoot() {
    if (!this.chest.present) return;
    const loot = this.chest.lootSnapshot();
    const key = JSON.stringify(loot);
    if (key === this.lootKey) return;
    this.lootKey = key;
    useStore.getState().setLoot(loot);
  }

  /** Damage from wild/predator moves. Ignored while recovering or during post-respawn calm. No single hit
   *  takes more than the level's PLAYER_HIT_CAP (a shiny or legendary attacker gets SHINY_MULT× more). */
  applyPlayerDamage(amount: number, by?: { name: string; sky: boolean; elite?: boolean; chestFight?: 'guard' | 'swarm' }) {
    if (this.recoveringT > 0 || this.calmT > 0 || this.phase !== 'playing') return;
    const C = COMBAT.PLAYER_HIT_CAP;
    let cap = Math.round(COMBAT.PLAYER_MAX_HP * (C.FRAC[this.level.id] ?? C.DEFAULT) * (by?.elite ? C.SHINY_MULT : 1));
    if (by?.chestFight) cap = Math.min(cap, Math.round(COMBAT.PLAYER_MAX_HP * CHEST.HIT_CAP[by.chestFight]));
    amount = Math.min(amount, cap);
    this.playerHp = Math.max(0, this.playerHp - amount);
    { const [fx, fy, fz] = this.player.forward(); this.pushNumber(`-${Math.round(amount)}`, '#ff5a6e', this.player.x + fx * 2, this.player.y + fy * 2 - 0.4, this.player.z + fz * 2, true); } // the number is what actually landed (post-cap)
    // a held Sitrus/Figy is eaten the instant a hit lands under its threshold — including the hit that would have KO'd
    const pinch = this.berries.trainerPinch(this.playerHp, COMBAT.PLAYER_MAX_HP);
    if (pinch > 0) this.playerHp = Math.min(COMBAT.PLAYER_MAX_HP, this.playerHp + pinch);
    this.regenGrace = COMBAT.PLAYER_REGEN_GRACE;
    const store = useStore.getState();
    store.setHud({ playerHp: this.playerHp, playerHitSeq: store.hud.playerHitSeq + 1 });
    if (this.playerHp <= 0) this.beginRecovery(by ?? null);
  }

  private beginRecovery(by: { name: string; sky: boolean } | null = null) {
    this.clearSlingAim();
    this.berries.endHeart(this.activePartnerEntities()); // berries belong to the heart that found them
    this.syncBerryHud();
    if (this.ride) this.dismount(true); // knocked off the bird
    // a lifeline is spent; the fourth fall wipes the level — the trainer starts it from scratch
    this.lives = Math.max(0, this.lives - 1);
    this.run.livesLost++;
    const store0 = useStore.getState();
    store0.setHud({ lives: this.lives });
    if (this.lives <= 0) {
      store0.setCurrentRun(null); // nothing to resume: the level's progress is gone
      this.triggerDefeat('lives');
      return;
    }
    this.persistRun();
    store0.pushToast(this.lives === 1
      ? { channel: 'ko', kind: 'alert', title: 'Last lifeline!', body: `One more fall and Level ${this.level.id} starts over — every catch here undone.`, ttl: 7 }
      : { channel: 'ko', kind: 'warn', title: 'Lifeline lost', body: `${this.lives} left. Lose them all and this level resets.`, ttl: 6 });
    this.recoveringT = COMBAT.PLAYER_RECOVERY_SECONDS;
    this.input.forward = this.input.strafe = this.input.up = 0;
    Audio.ko();
    useStore.getState().setHud({ recovering: this.recoveringT, koBy: by });
  }

  private finishRecovery() {
    const eco = this.eco!;
    const spot = eco.randomSafePlayerSpot(COMBAT.PLAYER_RESPAWN_SAFE_DIST);
    this.player.reset(spot.x, spot.y, spot.z, this.player.yaw);
    this.berries.startHeart(); // a fresh batch washes in over the next two minutes
    this.playerHp = Math.round(COMBAT.PLAYER_MAX_HP * COMBAT.PLAYER_RESPAWN_HP_FRAC);
    this.calmT = COMBAT.PLAYER_RESPAWN_CALM;
    this.recoveringT = 0;
    Audio.restore();
    const store = useStore.getState();
    store.setHud({ playerHp: this.playerHp, recovering: 0, koBy: null });
  }

  // ------------------------------------------------------------------ Berries

  /** The alive active companions (empty on solo levels). */
  private activePartnerEntities(): Entity[] {
    const out: Entity[] = [];
    if (!this.eco) return out;
    for (const id of this.activePartners) { const e = id >= 0 ? this.eco.byId.get(id) : undefined; if (e && e.state !== 'ko') out.push(e); }
    return out;
  }

  /** Eat the berry in hotbar `slot` (keys R T Y U I, or a tap on the berry bar). */
  useBerry(slot: number): boolean {
    if (!this.playing || this.recoveringT > 0 || this.arena || !this.eco) return false;
    const ok = this.berries.use(slot, {
      trainerHp: this.playerHp, trainerMaxHp: COMBAT.PLAYER_MAX_HP,
      setTrainerHp: (hp) => { this.playerHp = hp; useStore.getState().setHud({ playerHp: Math.round(hp) }); },
      partners: this.activePartnerEntities(),
    });
    this.handleBerryEvents();
    this.syncBerryHud();
    return ok;
  }

  private handleBerryEvents() {
    const evs = this.berries.drainEvents();
    if (!evs.length) return;
    // the bag changed hands: write it down now, so quitting right after a pickup cannot replay the heart's berries
    if (evs.some((ev) => ev.type !== 'blocked' && ev.type !== 'expire')) this.persistRun();
    const store = useStore.getState(); const eco = this.eco;
    const team = this.berries.kind === 'companion';
    const keyOf = (id: BerryId) => BERRY_KEYS[this.berries.set.indexOf(id)];
    const p = this.player; const [fx, fy, fz] = p.forward();
    const trainerNumber = (text: string, color: string) => this.pushNumber(text, color, p.x + fx * 2, p.y + fy * 2 - 0.2, p.z + fz * 2, false);
    const entityNumber = (id: number | undefined, text: string, color: string) => { const t = id !== undefined ? eco?.byId.get(id) : undefined; if (t) this.pushNumber(text, color, t.x, t.y + t.species.size * 0.5, t.z, false); };
    const toasted = new Set<string>(); // one Oran feeds two companions: toast the berry once per batch
    const once = (k: string) => { if (toasted.has(k)) return false; toasted.add(k); return true; };
    for (const ev of evs) {
      const B = BERRIES[ev.id]; const fxc = B.effect;
      const blurb = berryBlurb(ev.id, this.berries.kind); // (the companion set speaks in the companion's own percentages)
      switch (ev.type) {
        case 'spawn':
          this.toast('berry', { kind: 'event', title: 'A berry washed onto the reef', body: 'Search the sea floor — a green pointer picks it up within 50 m.', icon: B.icon, ttl: 5 });
          break;
        case 'pickup':
          Audio.berryPickup();
          this.pushFx('lure', ev.x, ev.y + 0.3, ev.z, 0.7, B.color);
          this.toast('berry', { kind: 'catch', title: `${B.name} acquired`, body: `${store.isTouch ? 'Tap it in the berry bar' : `Press ${keyOf(ev.id)}`} · ${blurb}`, icon: B.icon, ttl: 5 });
          break;
        case 'apply':
          if (once(`apply:${ev.id}`)) { Audio.berryEat(); this.toast('berry', { kind: 'info', title: `${B.name} eaten`, body: fxc.type === 'healNow' ? (team ? `Each companion +${Math.round(fxc.teamFrac * 100)}% of its HP` : `+${fxc.amount} HP`) : blurb, icon: B.icon, ttl: 4 }); }
          if (ev.amount) { if (ev.targetKind === 'trainer') trainerNumber(`+${ev.amount}`, '#4ade80'); else entityNumber(ev.targetId, `+${ev.amount}`, '#4ade80'); }
          break;
        case 'held':
          if (once(`held:${ev.id}`)) { Audio.berryEat(); this.toast('berry', { kind: 'info', title: `${B.name} held`, body: `${team ? 'Both companions hold it — ' : ''}${blurb.replace('Held: ', '')}`, icon: B.icon, ttl: 4 }); }
          break;
        case 'consume': {
          Audio.berryEat();
          const label = fxc.type === 'atkHeld' ? 'ATK↑' : fxc.type === 'spdHeld' ? 'SPD↑' : `+${ev.amount}`;
          const color = fxc.type === 'healHeld' ? '#4ade80' : '#7ff0c9';
          if (ev.targetKind === 'trainer') trainerNumber(label, color); else entityNumber(ev.targetId, label, color);
          const who = ev.targetKind === 'trainer' ? 'You' : (ev.targetId !== undefined ? eco?.byId.get(ev.targetId)?.species.name : undefined) ?? 'A companion';
          const what = fxc.type === 'healHeld' ? `+${ev.amount} HP` : fxc.type === 'atkHeld' ? `+${ev.amount}% Attack for ${fxc.duration} s` : fxc.type === 'spdHeld' ? `+${ev.amount}% Speed for ${fxc.duration} s` : '';
          this.toast('berry', { kind: 'info', title: `${B.name} kicked in`, body: `${who === 'You' ? 'You ate it' : `${who} ate it`} · ${what}`, icon: B.icon, ttl: 4 });
          break;
        }
        case 'refund':
          this.toast('berry', { kind: 'info', title: `${B.name} back in the bag`, body: 'A held berry only waits on one Pokémon at a time.', icon: B.icon, ttl: 3 });
          break;
        case 'expire':
          if (once(`expire:${ev.id}`)) this.toast('berry', { kind: 'info', title: `${B.name} wore off`, icon: B.icon, ttl: 3 });
          break;
        case 'blocked':
          Audio.uiClick();
          if (once(`blocked:${ev.id}:${ev.reason}`)) this.toast('berry', {
            kind: 'warn', icon: B.icon, ttl: 2.5,
            title: ev.reason === 'empty' ? `No ${B.name}` : ev.reason === 'noTarget' ? 'No companion in the water' : `${B.name} already held`,
            body: ev.reason === 'empty' ? 'Berries wash onto the sea floor during each lifeline — follow the green pointer.' : ev.reason === 'noTarget' ? 'Send a companion out first.' : undefined,
          });
          break;
      }
    }
  }

  /** Publish the berry bar when something about it changed (every 0.12 s tick, and right after a key press). */
  private syncBerryHud() {
    const store = useStore.getState();
    if (this.arena || !this.eco) { if (store.hud.berries) store.setHud({ berries: null }); return; }
    const snap = this.berries.hudSnapshot(this.player);
    if (snap.nearest) snap.nearest = { ...snap.nearest, distance: Math.round(snap.nearest.distance * 2) / 2, dx: Math.round(snap.nearest.dx * 10) / 10, dz: Math.round(snap.nearest.dz * 10) / 10 };
    for (const f of snap.effects) f.remaining = Math.round(f.remaining * 10) / 10;
    const key = JSON.stringify(snap);
    if (key === this.berryHudKey) return;
    this.berryHudKey = key;
    store.setHud({ berries: snap });
  }

  // ------------------------------------------------------------------ Riding sky legendaries

  /** Species id of the mount while airborne, or null. */
  ride: string | null = null;

  /** Caught sky legendaries — the rideable stable. */
  get rideOptions(): string[] {
    const col = useStore.getState().save.collection;
    return SPECIES_LIST.filter((sp) => sp.skyOnly && sp.rarity === 'legendary' && (col[sp.id]?.caught ?? 0) > 0).map((sp) => sp.id);
  }

  /** B key / HUD chip (surface only): dismount if riding, mount straight away with one bird,
   *  else open the hotkey stable — gameplay never pauses, Z/X/C/V picks the bird. */
  toggleRide() {
    if (this.phase !== 'playing' || this.recoveringT > 0) return;
    const store = useStore.getState();
    if (this.ride) { this.dismount(); return; }
    if (store.hud.ridePicker) { store.setHud({ ridePicker: false }); return; }
    if (!this.eco?.playerAtSurface) return;   // the call only works from the open air
    const options = this.rideOptions;
    if (options.length === 0) {
      store.pushToast({ kind: 'warn', title: 'No sky legendary yet', body: 'Catch one crossing the sky, then ride it above the waves.', ttl: 4 });
      return;
    }
    if (options.length === 1) { this.mount(options[0]); return; }
    store.setHud({ ridePicker: true });
  }

  /** Climb onto a caught sky legendary and take to the air (from the surface). */
  mount(speciesId: string) {
    if (this.phase !== 'playing' || this.recoveringT > 0 || !this.rideOptions.includes(speciesId)) return;
    if (!this.ride && !this.eco?.playerAtSurface) return;
    const sp = getSpecies(speciesId);
    if (!this.sheets.has(speciesId)) loadSpriteSheet(speciesId, 'front').then((sh) => this.sheets.set(speciesId, sh));
    // you sit on its back, so you SEE its back — the back sheet is the riding view
    if (!this.sheets.has(sheetKey(speciesId, 'back'))) loadSpriteSheet(speciesId, 'back').then((sh) => this.sheets.set(sheetKey(speciesId, 'back'), sh));
    this.ride = speciesId;
    this.player.rideSpeed = Math.max(SKY.RIDE.MIN_SPEED, sp.speed);
    // the bird scoops you out of the water
    this.player.y = Math.max(this.player.y, SKY.RIDE.ALT_MIN + 1.5);
    this.player.vy = Math.max(this.player.vy, 4);
    Audio.playCry(sp.dexId, 0.6);
    const store = useStore.getState();
    store.setHud({ ridePicker: false, riding: speciesId });
    store.pushToast({ kind: 'event', title: `You're riding ${sp.name}!`, body: 'Fly where you look — press B to land.', speciesId, ttl: 5 });
  }

  /** Slide off the mount and splash back into the sea. */
  dismount(silent = false) {
    if (!this.ride) return;
    this.ride = null;
    this.player.rideSpeed = null;
    this.player.vy = Math.min(this.player.vy, -2); // drop toward the water
    if (!silent) Audio.breach();
    useStore.getState().setHud({ riding: null, ridePicker: false });
  }

  // ------------------------------------------------------------------ Boss phases

  /** The pending boss wave config, if the catch phase is done and a wave hasn't spawned yet. */
  private get pendingWave(): BossPhase | null {
    if (this.bossWave < 0 || this.bossPhaseActive) return null;
    return this.level.bossPhases?.[this.bossWave] ?? null;
  }

  private updateBossPhase(dt: number) {
    const eco = this.eco!;
    const wave = this.pendingWave;
    if (wave && this.mission && catchPhaseDoneUpTo(this.mission, this.bossWave)) {
      this.unleashWave(wave);
      return;
    }
    if (!this.bossPhaseActive) return;
    // Dormant bosses wait for the challenge: approach → greeting dialog
    if (this.bossEncounter === 'dormant' && this.phase === 'playing' && this.recoveringT <= 0) {
      const p = this.player;
      const near = this.bossIds.some((id) => { const e = eco.byId.get(id); return e && len3(e.x - p.x, e.y - p.y, e.z - p.z) < 30; });
      if (near) this.openBossGreeting();
      return;
    }
    if (this.bossEncounter !== 'battle') return;
    // wave over?
    const alive = this.bossIds.filter((id) => { const e = eco.byId.get(id); return e && e.state !== 'removed' && e.state !== 'ko' && e.state !== 'caught'; });
    if (alive.length === 0 && this.bossIds.length > 0) {
      this.bossPhaseActive = false;
      this.bossEncounter = 'none';
      this.bossIds = [];
      eco.bossCurrent = 0;
      eco.primordialSea = false; eco.vortices.length = 0; // the Primordial Sea lifts with its Kyogre
      this.bossWave++;
      Audio.stopBossMusic(2);
      useStore.getState().setHud({ bossBar: null });
    } else {
      // strongest living boss on the bar
      let bar: { name: string; hp: number; maxHp: number; def: number; spDef: number } | null = null;
      for (const id of alive) { const e = eco.byId.get(id)!; if (!bar || e.maxHp > bar.maxHp) bar = { name: this.bossLabel(e), hp: Math.round(e.hp), maxHp: e.maxHp, def: armorShown(e.armor.def), spDef: armorShown(e.armor.spDef) }; }
      useStore.getState().setHud({ bossBar: bar });
    }
  }

  private unleashWave(wave: BossPhase) {
    const eco = this.eco!;
    // Safety net: make sure every boss sheet is in memory (covers resumes and future dynamic waves)
    for (const b of wave.bosses) if (!this.sheets.has(b)) loadSpriteSheet(b, 'front').then((sh) => this.sheets.set(b, sh));
    const store = useStore.getState();
    const site = ZONES[wave.site];
    // ~20% of encounters roll shiny (3x HP & Attack, separate trophy) — some waves force it,
    // and bringing a BOSS of your own provokes them: every boss rises SHINY for a fair fight
    const partyHasBoss = this.party.some((t) => getSpecies(baseSpeciesId(t)).bossOnly);
    // ...and so does a party at the shiny cap (three shinies, water, sky or mixed): every boss rises SHINY
    const partyFullShiny = this.party.filter(isShinyToken).length >= COMBAT.PARTY_SHINY_MAX;
    this.bossIds = wave.bosses.map((b, i) => {
      const shiny = !!wave.shiny || partyHasBoss || partyFullShiny || Math.random() < 0.2;
      if (shiny) loadSpriteSheet(b, 'shiny').then((sh) => { this.sheets.set(sheetKey(b, 'shiny'), sh); });
      // Kyogre's Primal Reversion (PRIMAL): half of all dives — rolled here like shiny, the primal sheet loaded only then
      const primal = b === 'kyogre' && (this.forcePrimal ?? Math.random() < PRIMAL.CHANCE);
      if (primal) { const v = shiny ? 'primalshiny' : 'primal'; if (!this.sheets.has(sheetKey(b, v))) loadSpriteSheet(b, v).then((sh) => { this.sheets.set(sheetKey(b, v), sh); }); }
      return eco.spawnBoss(b, site.cx + (i - (wave.bosses.length - 1) / 2) * 6, site.cz + (i % 2) * 4, shiny, { primal }).id;
    });
    // Commander duos fight as one: later bosses stay glued to the first (Tatsugiri rides Dondozo)
    for (let i = 1; i < this.bossIds.length; i++) { const e = eco.byId.get(this.bossIds[i]); if (e) e.pairBossId = this.bossIds[0]; }
    this.bossPhaseActive = true;
    this.bossEncounter = 'dormant';
    this.pendingWaveConfig = wave;
    eco.bossesActive = false; // they wait, glowing in their lair, until challenged
    this.emit();
  }

  /** The player swam up to the dormant bosses: pause and present the challenge. */
  private openBossGreeting() {
    this.bossEncounter = 'greeting';
    this.pause();
    releasePointer();
    const wave = this.pendingWaveConfig!;
    Audio.legendary();
    const eco = this.eco!;
    const bosses = this.bossIds.map((id) => { const e = eco.byId.get(id); return { speciesId: e?.species.id ?? wave.bosses[0], shiny: !!e?.isShiny }; });
    const final = isFinalLevel(this.level.id) && this.bossWave === (this.level.bossPhases?.length ?? 1) - 1;
    useStore.getState().setHud({ bossIntro: { label: wave.label, bosses, text: wave.arrivalToast, final } });
    this.emit();
  }

  /** "I'm ready!" — the battle (and the environmental drama) begins. */
  startBossBattle() {
    if (this.bossEncounter !== 'greeting') return;
    const eco = this.eco!;
    const wave = this.pendingWaveConfig!;
    this.bossEncounter = 'battle';
    eco.bossesActive = true;
    if (wave.event !== 'none') { eco.bossCurrent = wave.event === 'currents+shake' ? 2 : 1; for (const g of eco.groups) { g.alarm = 1; if (g.threatId < 0) g.threatId = this.bossIds[0]; } }
    if (wave.event === 'currents+shake') this.shakeT = 5;
    // the bosses announce themselves — full-volume cries as the battle opens
    this.bossIds.forEach((id, i) => { const e = eco.byId.get(id); if (e) Audio.playCry(e.species.dexId, 1, i * 0.7); });
    const store = useStore.getState();
    store.setHud({ bossIntro: null });
    this.resume();
    Audio.startBossMusic(); // USER RULING 2026-11-19: Gym Leader Rush for every L3/L4 boss fight
    this.emit();
  }

  private triggerDefeat(cause: 'party' | 'lives' = 'party') {
    if (this.phase === 'defeated') return;
    this.defeatCause = cause;
    this.defeatRoster = this.companionsEnabled ? this.battleRoster() : null;
    if (this.recordsStats) useStore.getState().recordRunResult(this.runResult(false)); // a wipe still counts its haul and ball catches
    this.dismount(true);
    this.phase = 'defeated';
    this.recoveringT = 0; this.calmT = 0;
    releasePointer();
    Audio.stopBossMusic(1.2);
    Audio.escape(); Audio.ko();
    const store = useStore.getState();
    store.setHud({ bossBar: null });
    store.setScreen('defeat');
    this.emit();
  }

  // ------------------------------------------------------------------ Companions

  /** Whether this level supports companions (levels 3+). */
  get companionsEnabled() { return !!this.level.companions; }

  // ---------------------------------------------------------------- companion-level combat mode
  /** Companion levels (L3/L4) battle through the team everywhere — under the reef and on the swell alike. Poké Balls
   *  never come out: a knocked-out wild is a catch, reef rules. Solo levels catch with balls as always. */
  get catchingAllowed() { return !this.companionsEnabled; }
  /** The wild the player ordered the team onto: the fight persists until one side drops. */
  focusTargetId = -1;
  private focusAcc = 0;

  /** Commanded focus: once the player clicks a target, the team keeps the fight going — re-ordering whenever a
   *  partner idles — until the target (or the team) drops. */
  private updateCombatMode(dt: number) {
    if (!this.companionsEnabled || !this.eco || this.focusTargetId === -1) return; // -1 = no quarry (a bird's stand-in has a NEGATIVE id)
    const eco = this.eco;
    this.focusAcc += dt;
    if (this.focusAcc < 0.6) return;
    this.focusAcc = 0;
    const t = eco.byId.get(this.focusTargetId) ?? eco.externalCaster(this.focusTargetId);
    if (!t || t.state === 'ko' || t.state === 'caught' || t.state === 'removed' || t.state === 'faint') { this.focusTargetId = -1; return; }
    if (t.id <= -1000 && this.sky && this.skyCombat) { // a bird: keep its stand-in targetable while the team is on it
      const b = this.sky.birds.find((x) => x.id === this.skyCombat!.birdIdOf(t.id));
      if (b) this.skyCombat.orderShim(b);
    }
    for (const id of this.activePartners) {
      const partner = id >= 0 ? eco.byId.get(id) : undefined;
      if (!partner || partner.state === 'ko' || partner.state === 'removed') continue;
      if (partner.duelWith !== -1 || partner.orderTarget !== -1) continue; // mid-fight already
      const kit = kitOf(partner);
      const slot = ([0, 1] as const).find((i) => eco.moves.ready(partner, i) && kit[i].kind === 'damage');
      if (slot !== undefined) this.orderCast(partner, slot, t);
    }
  }

  /** Set the party (≤6 species) and send out the first two. Call after prepare(), before/at start. */
  setParty(tokens: string[]) {
    tokens = tokens.filter((t) => this.arena || this.level.companions || !getSpecies(baseSpeciesId(t)).skyOnly); // sky Pokémon fight from the air on companion levels (and in the dojo)
    if (!this.arena) { let shinies = 0; tokens = tokens.filter((t) => !isShinyToken(t) || ++shinies <= COMBAT.PARTY_SHINY_MAX); } // at most three shinies (the brief enforces it too)
    if (!this.eco) return;
    this.party = tokens.slice(0, COMBAT.PARTY_SIZE);
    // Load the party's sheets in the background; the renderer picks them up when ready
    for (const t of this.party) {
      const id = baseSpeciesId(t);
      const variants = isShinyToken(t) ? (['shiny', 'shinyback'] as const) : (['front', 'back'] as const);
      for (const v of variants) loadSpriteSheet(id, v).then((sh) => this.sheets.set(sheetKey(id, v), sh));
    }
    this.downedSpecies = [];
    this.benchHp.clear();
    for (const id of this.activePartners) if (id >= 0) this.eco.removePartner(id);
    this.activePartners = [-1, -1];
    const col = useStore.getState().save.collection; // each companion fields the kit it was caught with (kits.kitOfToken)
    this.partnerTokens.clear();
    this.party.slice(0, COMBAT.ACTIVE_COMPANIONS).forEach((t, i) => { const e = this.eco!.addPartner(baseSpeciesId(t), i, isShinyToken(t), this.arena ? undefined : kitOfToken(t, col)); this.partnerTokens.set(e.id, t); this.activePartners[i] = e.id; });
    this.syncPartyHud();
  }

  /** Send out the next available reserve into `slot`. Returns the species sent, if any. */
  sendNextReserve(slot: 0 | 1): string | null {
    if (!this.eco) return null;
    const activeTokens = this.activePartners.map((id) => { const e = id >= 0 ? this.eco!.byId.get(id) : undefined; return e ? this.tok(e) : undefined; });
    const next = this.party.find((t) => !this.downedSpecies.includes(t) && !activeTokens.includes(t));
    if (!next) return null;
    if (!this.swapPartner(slot, next)) return null;
    return next;
  }

  /** Swap the active companion in `slot` for a reserve species. */
  swapPartner(slot: 0 | 1, token: string): boolean {
    if (!this.eco || !this.party.includes(token) || this.downedSpecies.includes(token)) return false;
    const otherSlot = slot === 0 ? 1 : 0;
    const other = this.eco.byId.get(this.activePartners[otherSlot]);
    if (other && this.tok(other) === token) return false; // already out in the other slot
    if (this.activePartners[slot] >= 0) {
      // remember the outgoing companion's wounds — swapping must never be a free full-heal
      const out = this.eco.byId.get(this.activePartners[slot]);
      if (out) { this.benchHp.set(this.tok(out), { frac: out.hp / out.maxHp, at: this.eco.time }); this.berries.onPartnerGone(out, false); }
      this.eco.removePartner(this.activePartners[slot]);
    }
    const fielded = this.eco.addPartner(baseSpeciesId(token), slot, isShinyToken(token), kitOfToken(token, useStore.getState().save.collection));
    this.partnerTokens.set(fielded.id, token);
    this.applyBenchHp(fielded, token);
    this.activePartners[slot] = fielded.id;
    Audio.uiConfirm();
    this.syncPartyHud();
    return true;
  }

  /** Restore a returning companion's remembered HP, regenerated at the bench rate while it rested. */
  private applyBenchHp(e: Entity, token: string) {
    const m = this.benchHp.get(token);
    if (!m || !this.eco) return;
    const frac = Math.min(1, m.frac + Math.max(0, this.eco.time - m.at) * COMBAT.BENCH_REGEN_FRAC_PER_SEC);
    e.hp = Math.max(1, Math.round(e.maxHp * frac));
    if (frac >= 1) this.benchHp.delete(token); else this.benchHp.set(token, { frac, at: this.eco.time });
  }

  /** Aim exactly like a Poké Ball: cast the companion's move along the camera ray. */
  castPartnerMove(slot: 0 | 1, moveSlot: 0 | 1): boolean {
    if (!this.playing || !this.eco || this.recoveringT > 0) return false;
    const partner = this.eco.byId.get(this.activePartners[slot]);
    // Empty slot? The same control sends out the next reserve.
    if (!partner || partner.state === 'ko') { this.sendNextReserve(slot); return false; }
    const move = kitOf(partner)[moveSlot];
    // Supportive moves need no aim: self-buffs cast instantly; Heal Pulse finds the most-hurt teammate
    if (isSupportive(move)) {
      if (!this.eco.moves.ready(partner, moveSlot)) return false;
      let target = partner;
      if (!move.selfTarget && move.effect?.type === 'heal') {
        for (const id of this.activePartners) {
          const o = id >= 0 ? this.eco.byId.get(id) : undefined;
          if (o && o !== partner && o.state !== 'ko' && o.hp / o.maxHp < target.hp / target.maxHp) target = o;
        }
      }
      return this.eco.moves.cast(partner, moveSlot, { kind: 'entity', id: target.id });
    }
    const target = this.aimedEntity(45);
    if (!target) return false;
    return this.orderCast(partner, moveSlot, target);
  }

  /**
   * One-button attack (right-click): auto-picks the strongest ready move across the active
   * companions and fires it at whatever the crosshair is on. Zero keybinds to remember.
   */
  commandAttack(forgiving = false): boolean {
    if (!this.playing || !this.eco || this.recoveringT > 0) return false;
    const eco = this.eco;
    const target = this.attackTarget(forgiving) ?? this.aimedSkyTarget();
    if (!target) return false;
    this.trainerFx.orderT = 0;
    // companion levels: the click marks the team's quarry — they fight it until it drops
    if (this.companionsEnabled && !this.catchingAllowed) this.focusTargetId = target.id;
    const air = target.id <= -1000 ? SKY.COMPANION_AIR_REACH_BONUS : 0; // a bird: moves carry further into open air
    let best: { partner: Entity; slot: 0 | 1; score: number } | null = null;
    for (const id of this.activePartners) {
      const partner = id >= 0 ? eco.byId.get(id) : undefined;
      if (!partner || partner.state === 'ko' || partner.state === 'removed') continue;
      if (partner.duelWith !== -1 && partner.duelWith !== target.id) continue; // busy with its own fight
      const kit = kitOf(partner);
      for (const slot of [0, 1] as const) {
        if (!eco.moves.ready(partner, slot)) continue;
        const d = Math.hypot(target.x - partner.x, target.y - partner.y, target.z - partner.z);
        // prefer power, then moves already in range (no chase delay)
        const score = kit[slot].power + (d <= effectiveRange(partner, kit[slot]) + air + partner.species.size * 0.5 ? 25 : 0);
        if (!best || score > best.score) best = { partner, slot, score };
      }
    }
    if (!best) {
      // nothing ready: send out a reserve if a slot is empty, otherwise brief feedback
      if (this.activePartners.some((id) => id < 0) && this.party.length > 0) { this.sendNextReserve(this.activePartners[0] < 0 ? 0 : 1); return false; }
      return false;
    }
    return this.orderCast(best.partner, best.slot, target);
  }
  private swapCooldownT = 0;

  /** The crosshair's wild — or, for the touch attack circle (`forgiving`), the team's current quarry
   *  while it is still alive and within reach, so repeat taps keep firing without a pixel-perfect aim. */
  private attackTarget(forgiving: boolean): Entity | null {
    const aimed = this.aimedEntity(45);
    if (aimed || !forgiving || !this.eco || this.focusTargetId === -1) return aimed;
    const t = this.eco.byId.get(this.focusTargetId) ?? this.eco.externalCaster(this.focusTargetId);
    if (!t || t.state === 'ko' || t.state === 'caught' || t.state === 'removed' || t.state === 'faint') return null;
    const p = this.player;
    return Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) <= 45 ? t : null;
  }

  /** Touch, companion level, underwater: does the attack circle have something to fire at? */
  private updateAttackHot() {
    const store = useStore.getState();
    const hot = store.isTouch && this.playing && !!this.eco && this.companionsEnabled && !this.catchingAllowed && !!this.attackTarget(true);
    if (hot !== store.hud.attackHot) store.setHud({ attackHot: hot });
  }

  /** 9/0 keys and the low-HP banner: swap `slot` for the healthiest reserve. */
  swapSlotWithBest(slot: 0 | 1): boolean {
    if (!this.eco || this.swapCooldownT > 0) return false;
    const activeTokens = this.activePartners.map((id) => { const e = id >= 0 ? this.eco!.byId.get(id) : undefined; return e ? this.tok(e) : undefined; });
    const reserves = this.party.filter((t) => !this.downedSpecies.includes(t) && !activeTokens.includes(t));
    if (!reserves.length) return false;
    // healthiest = full HP (reserves rest in their balls); shinies and higher stages first for drama
    const best = reserves.sort((a, b) => (Number(isShinyToken(b)) - Number(isShinyToken(a))) || (getSpecies(baseSpeciesId(b)).stage - getSpecies(baseSpeciesId(a)).stage))[0];
    const out = activeTokens[slot];
    if (!this.swapPartner(slot, best)) return false;
    this.swapCooldownT = 2;
    return true;
  }

  private orderCast(partner: Entity, moveSlot: 0 | 1, target: Entity): boolean {
    const eco = this.eco!;
    if (!eco.moves.ready(partner, moveSlot)) return false;
    if (partner.duelWith !== -1 && partner.duelWith !== target.id) return false; // locked in its own fight
    const move = kitOf(partner)[moveSlot];
    const d = Math.hypot(target.x - partner.x, target.y - partner.y, target.z - partner.z);
    const air = target.id <= -1000 ? SKY.COMPANION_AIR_REACH_BONUS : 0; // a bird's stand-in: moves carry further into open air
    if (d <= effectiveRange(partner, move) + air + partner.species.size * 0.5) {
      eco.moves.cast(partner, moveSlot, { kind: 'entity', id: target.id });
    } else {
      partner.orderTarget = target.id; partner.orderMove = moveSlot; partner.nextThink = eco.time;
    }
    return true;
  }

  /** The sky Pokémon under the crosshair (companion levels): its stand-in, kept targetable while the order lasts, so the
   *  team can be sent at a bird in the air exactly like at a reef wild — a KO is a catch. The ray tolerance widens
   *  with distance: birds are small and far. */
  private aimedSkyTarget(maxDist = 110): Entity | null {
    if (!this.companionsEnabled || !this.sky || !this.skyCombat) return null;
    const p = this.aimOrigin;
    const [fx, fy, fz] = this.player.forward();
    let best: SkyBird | null = null, bestT = maxDist;
    for (const b of this.sky.birds) {
      if ((b.state !== 'flying' && b.state !== 'swimming' && b.state !== 'attacking' && b.state !== 'diving' && b.state !== 'rampage') || b.fade < 0.5) continue;
      const dx = b.x - p.x, dy = b.y + b.vis * 0.45 - p.y, dz = b.z - p.z;
      const t = dx * fx + dy * fy + dz * fz;
      if (t < this.aimNear || t > bestT) continue;
      const px = dx - fx * t, py = dy - fy * t, pz = dz - fz * t;
      const r = b.r + 0.6 + t * 0.06;
      if (px * px + py * py + pz * pz <= r * r) { best = b; bestT = t; }
    }
    return best ? this.skyCombat.orderShim(best) : null;
  }

  /** First wild Pokémon intersecting the camera ray (within maxDist). */
  private aimedEntity(maxDist: number): Entity | null {
    const [fx, fy, fz] = this.player.forward();
    return this.rayEntity(fx, fy, fz, maxDist);
  }
  /** First wild along the aim ray in direction `f` (from aimOrigin, past aimNear); `rayT` is then its distance. */
  private rayT = 0;
  private rayEntity(fx: number, fy: number, fz: number, maxDist: number): Entity | null {
    const eco = this.eco!;
    const p = this.aimOrigin;
    let best: Entity | null = null, bestT = maxDist;
    for (const e of eco.alive) {
      if (e.role === 'partner' || e.state === 'ko' || e.state === 'caught' || e.state === 'removed') continue;
      const dx = e.x - p.x, dy = e.y - p.y, dz = e.z - p.z;
      const t = dx * fx + dy * fy + dz * fz;
      if (t < this.aimNear || t > bestT) continue;
      const px = dx - fx * t, py = dy - fy * t, pz = dz - fz * t;
      const r = e.species.size * 0.5 + 0.45;
      if (px * px + py * py + pz * pz <= r * r) { best = e; bestT = t; }
    }
    this.rayT = bestT;
    return best;
  }

  /** Where a throw or a shot along `dir` starts and which way it really flies. First person: off the shoulder (or
   *  out of the on-screen ball on touch). Third person: out of the trainer's hand, converging on what the crosshair
   *  is on — the aimed wild's distance, else GAME.THIRD.FOCUS. The engine and the arc preview both ask here. */
  throwSolution(dirX: number, dirY: number, dirZ: number, speed: number = GAME.THROW_SPEED * this.throwSpeedMul * this.viewThrowMul): { origin: [number, number, number]; dir: [number, number, number] } {
    const touch = useStore.getState().isTouch;
    if (this.viewMode !== 'third') return computeThrow(this.player, dirX, dirY, dirZ, touch, touch ? this.handOffsets() : undefined);
    return aimThrowThird(this.player, this.aimOrigin, dirX, dirY, dirZ, this.aimFocus(dirX, dirY, dirZ), speed);
  }
  /** How far along the aim ray a third-person throw converges: the wild the ray is on; else the wild nearest the
   *  ray within GAME.THIRD.ASSIST radians (a near miss of the crosshair is thrown at that wild's range, not at open
   *  water's); else GAME.THIRD.FOCUS. */
  private aimFocus(fx: number, fy: number, fz: number): number {
    const eco = this.eco; if (!eco) return GAME.THIRD.FOCUS;
    if (this.rayEntity(fx, fy, fz, 70)) return Math.max(this.aimNear + 1, this.rayT);
    const p = this.aimOrigin; let bestA: number = GAME.THIRD.ASSIST, bestT = -1;
    for (const e of eco.alive) {
      if (e.role === 'partner' || e.state === 'ko' || e.state === 'caught' || e.state === 'removed') continue;
      const dx = e.x - p.x, dy = e.y - p.y, dz = e.z - p.z;
      const t = dx * fx + dy * fy + dz * fz;
      if (t < this.aimNear + 1 || t > 70) continue;
      const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - t * t));
      const a = Math.atan2(Math.max(0, off - e.species.size * 0.5), t);
      if (a < bestA) { bestA = a; bestT = t; }
    }
    return bestT > 0 ? bestT : GAME.THIRD.FOCUS;
  }

  private syncPartyHud() {
    const eco = this.eco;
    const active = this.activePartners.map((id) => {
      const e = id >= 0 ? eco?.byId.get(id) : undefined;
      if (!e || e.state === 'ko' || e.state === 'removed') return null;
      const kit = kitOf(e);
      return { token: this.tok(e), speciesId: e.species.id, shiny: e.isShiny, hp: Math.round(e.hp), maxHp: e.maxHp, def: armorShown(e.armor.def), spDef: armorShown(e.armor.spDef), moves: [kit[0].name, kit[1].name] as [string, string], moveTypes: [kit[0].type, kit[1].type] as [string, string], cd: [e.mcd[0], e.mcd[1]] as [number, number], cdMax: [kit[0].cooldown, kit[1].cooldown] as [number, number], dueling: e.duelWith !== -1 };
    });
    // Low-HP swap suggestion: the game tells you exactly what to press, when it matters
    let swapPrompt: { slot: 0 | 1; from: string; to: string } | null = null;
    if (this.phase === 'playing' && this.swapCooldownT <= 0) {
      const activeTokens = active.map((a) => a?.token);
      const reserves = this.party.filter((t) => !this.downedSpecies.includes(t) && !activeTokens.includes(t));
      if (reserves.length) {
        for (const slot of [0, 1] as const) {
          const a = active[slot];
          if (a && a.hp / a.maxHp < 0.35) { swapPrompt = { slot, from: a.token, to: reserves.sort((x, y) => (Number(isShinyToken(y)) - Number(isShinyToken(x))) || (getSpecies(baseSpeciesId(y)).stage - getSpecies(baseSpeciesId(x)).stage))[0] }; break; }
        }
      }
    }
    useStore.getState().setHud({ party: { list: this.party.slice(), downed: this.downedSpecies.slice(), active: active as any }, swapPrompt });
  }

  activateLure(): boolean {
    if (!this.playing || !this.eco || this.lureCooldown > 0 || this.eco.lureRemaining > 0 || this.recoveringT > 0) return false;
    this.eco.activateLure();
    this.lureCooldown = GAME.LURE_COOLDOWN + GAME.LURE_DURATION;
    Audio.lure();
    this.pushFx('lure', this.player.x, this.player.y, this.player.z, 1);
    return true;
  }

  // ------------------------------------------------------------------ Frame update

  update(dt: number) {
    if (this.demo) { this.updateDemo(dt); return; }
    if (this.phase === 'arrival') { this.updateArrival(dt); return; }
    if (this.phase === 'finale') { this.updateFinale(dt); return; }
    if (this.phase !== 'playing' && this.phase !== 'completing') { this.input.lookDX = 0; this.input.lookDY = 0; return; }
    const eco = this.eco!;
    dt = Math.min(dt, 0.05);
    this.elapsed += dt;
    { const f = this.trainerFx; f.throwT += dt; f.hurtT += dt; f.orderT += dt; }
    if (this.pendingThrows.length) this.releaseThrows(dt);
    this.ensureSheets(dt);
    // Player HP: recovery countdown, post-respawn calm, regen
    if (this.recoveringT > 0) {
      this.recoveringT -= dt;
      this.input.forward = this.input.strafe = this.input.up = 0; this.input.sprint = false;
      if (this.recoveringT <= 0) this.finishRecovery();
    } else {
      if (this.calmT > 0) this.calmT -= dt;
      if (this.regenGrace > 0) this.regenGrace -= dt;
      else if (this.playerHp < COMBAT.PLAYER_MAX_HP) this.playerHp = Math.min(COMBAT.PLAYER_MAX_HP, this.playerHp + COMBAT.PLAYER_REGEN_PER_SEC * dt);
    }
    // Day cycle
    this.timeOfDay = (this.timeOfDay + dt / (this.level.dayCycleMinutes * 60)) % 1;
    lightingAt(this.timeOfDay, this.lighting);
    const festPhase = (this.seed % 1000) * 0.00628;
    this.snow = this.festive ? festivalSnow(eco.time, this.lighting.nightness, festPhase) : 0;
    if (this.floeToastT > 0) this.floeToastT -= dt;
    // Player
    const inp = this.phase === 'playing' ? this.input : { forward: 0, strafe: 0, up: 0, sprint: false, lookDX: 0, lookDY: 0 };
    if (eco.bossCurrent > 0) { const c = eco.bossCurrent; this.player.vx += Math.cos(eco.time * 0.4) * c * 2.4 * dt; this.player.vz += Math.sin(eco.time * 0.33) * c * 2.4 * dt; this.player.vy += Math.sin(eco.time * 0.5) * c * 0.8 * dt; }
    // Basculegion's Upstream Surge: swept back down the lane unless a reef rock stands between you and it
    { const sg = eco.surgePushAt(this.player.x, this.player.y, this.player.z); this.surgeSwept = !!sg; if (sg) { this.player.vx += sg.dx * LEGION.SURGE_PUSH * dt; this.player.vz += sg.dz * LEGION.SURGE_PUSH * dt; } }
    // Whirlpool on the trainer (WHIRLPOOL): the view turns through the funnel's spins, the swim is lost, each spin drains
    let swim = inp;
    if (this.playerTrap) {
      const tr = this.playerTrap;
      tr.t -= dt; tr.next -= dt;
      this.player.yaw += ((Math.PI * 2 * tr.turns) / tr.dur) * dt;
      swim = { ...inp, forward: 0, strafe: 0, up: 0, lookDX: 0, lookDY: 0 };
      if (tr.next <= 0 && tr.t > 0) { tr.next += WHIRLPOOL.TURN_SECONDS; this.applyPlayerDamage(tr.dmg, { name: tr.by, sky: false }); }
      if (tr.t <= 0 || this.recoveringT > 0) this.playerTrap = null;
    }
    // third person: the trainer's body is at the player point, so it stays at the waterline instead of rising over it
    this.player.surfaceMaxY = this.viewMode === 'third' && !this.ride ? SKY.SURFACE_MAX_THIRD_Y : SKY.SURFACE_MAX_Y;
    this.player.update(dt, swim, eco.obstacles);
    if (this.floes.length) { // the festival's slabs are solid for the trainer too: round them or under them
      const p = this.player, fix = floeSolid(this.floes, p.x, p.y, p.z, 0.6);
      if (fix) { if (fix.y < p.y && p.vy > 0) p.vy = 0; p.x = fix.x; p.y = fix.y; p.z = fix.z; }
    }
    this.input.lookDX = 0; this.input.lookDY = 0;
    // Simulation
    const p = this.player;
    eco.playerYaw = p.yaw;
    eco.wildSpeedMul = this.berries.wildSpeedMul; // Nanab Berry
    eco.update(dt, { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, speed: p.speed, huntable: this.phase === 'playing' && this.recoveringT <= 0 && this.calmT <= 0 && !this.arena, lureActive: eco.lureRemaining > 0, trapped: !!this.playerTrap }, this.lighting.nightness);
    this.sky?.update(dt, this.lighting, this.timeOfDay, p.x, p.z);
    if (this.sky) {
      if (!this.skyCombat || this.skyCombat.sky !== this.sky) this.bindSkyCombat(eco, this.sky);
      this.skyCombat!.wildSpeedMul = this.berries.wildSpeedMul;
      this.skyCombat!.update(dt, p, eco.time);
    } else this.skyCombat = null;
    // legendary storm: heavy currents while a rampage lasts (cleared when calm returns)
    if (this.sky?.rampaging) { eco.bossCurrent = Math.max(eco.bossCurrent, SKY.RAMPAGE_STORM); this.rampageSurge = true; }
    else if (this.rampageSurge) { this.rampageSurge = false; if (!this.bossPhaseActive) eco.bossCurrent = 0; }
    this.updateSurfaceCombat();
    this.updateCombatMode(dt);
    this.balls.catchMissMul = this.berries.catchMissMul; // Razz Berry
    this.balls.update(dt, eco, this.sky);
    // camera shake always decays (rampages shake on any level, not just boss waves)
    // and is hard-capped so no event can ever leave the camera trembling for long
    if (this.shakeT > 0) this.shakeT = Math.min(5, this.shakeT) - dt;
    for (let i = this.primalFx.length - 1; i >= 0; i--) { const f = this.primalFx[i]; f.t += dt; if (f.t >= f.dur) this.primalFx.splice(i, 1); }
    if (this.lureCooldown > 0) this.lureCooldown = Math.max(0, this.lureCooldown - dt);
    if (this.swapCooldownT > 0) this.swapCooldownT -= dt;
    if (this.bossWave >= 0 || this.bossPhaseActive) this.updateBossPhase(dt);
    // Team wipe halts the run immediately in companion levels — boss battle or not
    if (this.companionsEnabled && !this.arena && this.party.length > 0 && this.downedSpecies.length >= this.party.length && this.phase === 'playing') this.triggerDefeat(); // the dojo's knock-out review is no wipe
    for (let i = this.autoSend.length - 1; i >= 0; i--) {
      const [slot, at] = this.autoSend[i];
      if (eco.time < at) continue;
      this.autoSend.splice(i, 1);
      if (this.phase === 'playing' && this.activePartners[slot as 0 | 1] < 0) this.sendNextReserve(slot as 0 | 1);
    }
    for (let i = this.fx.length - 1; i >= 0; i--) { this.fx[i].t += dt; if (this.fx[i].t > 1.4) this.fx.splice(i, 1); }
    for (let i = this.numbers.length - 1; i >= 0; i--) { this.numbers[i].t += dt; if (this.numbers[i].t > 1.1) this.numbers.splice(i, 1); }
    // Events
    this.handleEcoEvents();
    this.handleBallEvents();
    this.handleSkyEvents();
    if (!this.arena) { this.berries.update(dt, p, eco, this.activePartnerEntities()); this.handleBerryEvents(); }
    if (!this.arena && this.chest.present) {
      this.chest.update(dt, p, eco.chestGuardiansAlive(), eco);
      eco.chestMode = this.chest.state === 'looted' ? 'off' : eco.chestGuardiansAlive() > 0 ? 'guard' : 'swarm';
      this.handleChestEvents();
    }
    if (this.chestToastT > 0) this.chestToastT -= dt;
    if (this.chestSwarmToastT > 0) this.chestSwarmToastT -= dt;
    this.updateTutorial(dt);
    if (this.arena) this.arenaTick();
    // Throttled UI / audio / persistence
    this.hudAcc += dt; if (this.hudAcc > 0.12) { this.hudAcc = 0; this.updateHud(); this.updateAutoBall(); this.updateSlingHot(); this.updateAttackHot(); this.syncBerryHud(); this.syncChestHud(); if (this.companionsEnabled) this.syncPartyHud(); }
    this.audioAcc += dt; if (this.audioAcc > 0.1) { this.updateAudio(this.audioAcc); this.audioAcc = 0; }
    this.seenAcc += dt; if (this.seenAcc > 2 && !this.arena) { this.seenAcc = 0; this.updateSeen(); }
    this.saveAcc += dt; if (this.saveAcc > 20 && !this.arena) { this.saveAcc = 0; this.persistRun(); }
    this.updateRestoration(dt);
    this.updateHints(dt);
    if (this.huntToastCooldown > 0) this.huntToastCooldown -= dt;
    if (this.familyToastCooldown > 0) this.familyToastCooldown -= dt;
    if (this.ballToastCooldown > 0) this.ballToastCooldown -= dt;
    if (this.phase === 'completing') {
      this.completeTimer -= dt;
      if (this.completeTimer <= 0) this.finishLevel();
    }
  }

  /** Feed the pure tutorial step machine its observations; publish the banner on change. */
  private updateTutorial(dt: number) {
    if (!this.tutorial) return;
    const store = useStore.getState();
    if (this.tutDoneT > 0) { // 'done': the banner lingers briefly, then the tutorial retires
      this.tutDoneT -= dt;
      if (this.tutDoneT <= 0) { this.tutorial = null; store.setHud({ tutorial: null }); }
      return;
    }
    const p = this.player;
    // proximity scans are throttled — the step machine itself runs every frame
    this.tutScanAcc += dt;
    if (this.tutScanAcc > 0.15) {
      this.tutScanAcc = 0;
      let near = Infinity;
      this.eco?.hash.query(p.x, p.y, p.z, TUTORIAL.APPROACH_DIST + 4, (e) => {
        if (e.isBoss || e.role === 'partner') return;
        if (e.state === 'ko' || e.state === 'caught' || e.state === 'captureAttempt' || e.state === 'removed') return;
        const d = Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z);
        if (d < near) near = d;
      });
      this.tutScan.wildNearDist = near;
      let birdNear = false;
      if (this.sky) for (const b of this.sky.birds) {
        if ((b.state !== 'flying' && b.state !== 'swimming' && b.state !== 'rampage' && b.state !== 'attacking') || b.fade < 0.5) continue;
        if (Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) <= TUTORIAL.SKY_RANGE) { birdNear = true; break; }
      }
      this.tutScan.skyBirdNear = birdNear;
    }
    const obs: TutorialObs = {
      moved: p.speed * dt,
      wildNearDist: this.tutScan.wildNearDist,
      playerY: p.y,
      pitch: p.pitch,
      skyBirdNear: this.tutScan.skyBirdNear,
      threwWater: this.tutObs.threwWater,
      threwSky: this.tutObs.threwSky,
      caughtWater: this.tutObs.caughtWater,
      caughtSky: this.tutObs.caughtSky,
    };
    this.tutObs.threwWater = this.tutObs.threwSky = false; this.tutObs.caughtWater = this.tutObs.caughtSky = 0;
    const changed = advanceTutorial(this.tutorial, obs, dt);
    this.syncTutorialHud();
    if (changed && this.tutorial.step === 'done') {
      this.tutDoneT = TUTORIAL.DONE_LINGER;
      store.setSettings({ tutorialDone: true });
      Audio.uiConfirm();
    }
  }

  private syncTutorialHud() {
    const store = useStore.getState();
    if (!this.tutorial) { if (store.hud.tutorial) store.setHud({ tutorial: null }); return; }
    const t = this.tutorial;
    const text = tutorialText(t.step, store.isTouch, Math.min(t.catches, TUTORIAL.CATCH_COUNT));
    const cur = store.hud.tutorial;
    if (!cur || cur.step !== t.step || cur.text !== text) {
      store.setHud({ tutorial: { step: t.step, text, i: TUTORIAL_STEPS.indexOf(t.step), n: TUTORIAL_STEPS.length - 1 } });
    }
  }

  /** Skip stays skipped: the flag persists, and Settings offers a replay. */
  skipTutorial() {
    if (!this.tutorial) return;
    this.tutorial = null;
    const store = useStore.getState();
    store.setSettings({ tutorialDone: true });
    store.setHud({ tutorial: null });
  }

  /** While the slingshot is drawn: would the predicted flight HIT a wild right now?
   *  Uses the exact same contact test as the real ball (balls.ts), walked along the
   *  previewed path, so the red "locked on" state never lies. Published at hud cadence. */
  private updateSlingHot() {
    const store = useStore.getState();
    const aim = this.slingAim;
    const eco = this.eco;
    if (!store.isTouch || !aim.active || !eco) { if (store.hud.slingHot) store.setHud({ slingHot: false }); return; }
    const p = this.player;
    const [adx, ady, adz] = aim.armed ? slingDir(p, aim) : p.forward();
    const power = aim.armed && this.throwSpeedMul === 1 ? aim.power : 1; // the launcher always fires flat out
    const { origin, dir } = this.throwSolution(adx, ady, adz);
    if (this.chest.weapon === 'laserGun') { // the laser is a straight line: hot when its ray crosses a wild
      const hotL = !!this.laserTarget(origin[0], origin[1], origin[2], dir[0], dir[1], dir[2]);
      if (hotL !== store.hud.slingHot) store.setHud({ slingHot: hotL });
      return;
    }
    const { pts, n } = previewBallPath(origin[0], origin[1], origin[2], dir[0], dir[1], dir[2], GAME.THROW_SPEED * power * this.throwSpeedMul * this.viewThrowMul, { steps: 64, dt: 1 / 30, obstacles: eco.obstacles });
    let hot = false;
    for (let i = 0; i < n && !hot; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      eco.hash.query(x, y, z, 6, (e, d2) => {
        if (hot) return;
        if (e.state === 'captureAttempt' || e.state === 'ko' || e.state === 'caught') return;
        if (e.role === 'partner' || e.isBoss) return; // bosses deflect balls: no false confidence
        const r = e.species.size * 0.48 + GAME.BALL_HIT_RADIUS * this.throwHitMul;
        if (d2 < r * r) hot = true;
      });
      if (!hot && this.sky?.hitTest(x, y, z)) hot = true;
    }
    if (hot !== store.hud.slingHot) store.setHud({ slingHot: hot });
  }

  /** What is the crosshair on? Cone test over reef AND sky — then let the ball pick itself. */
  private updateAutoBall() {
    const store = useStore.getState();
    const eco = this.eco;
    if (!eco) return;
    const p = this.aimOrigin;
    const [fx, fy, fz] = this.player.forward();
    let best: ReturnType<typeof getSpecies> | null = null, bestDot = 0.92;
    const consider = (x: number, y: number, z: number, speciesId: string) => {
      const dx = x - p.x, dy = y - p.y, dz = z - p.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < this.aimNear + 1 || d > 60) return;
      const dot = (dx * fx + dy * fy + dz * fz) / d;
      if (dot > bestDot) { bestDot = dot; best = getSpecies(speciesId); }
    };
    eco.hash.query(p.x + fx * 25, p.y + fy * 25, p.z + fz * 25, 35, (e) => {
      if (e.isBoss || e.role === 'partner') return;
      if (e.state === 'ko' || e.state === 'caught' || e.state === 'captureAttempt') return;
      consider(e.x, e.y, e.z, e.species.id);
    });
    if (this.sky) for (const b of this.sky.birds) {
      if ((b.state !== 'flying' && b.state !== 'swimming' && b.state !== 'rampage' && b.state !== 'attacking') || b.fade < 0.5) continue;
      consider(b.x, b.y + b.vis * 0.45, b.z, b.speciesId);
    }
    this.aimSpecies = best;
    if (store.hud.ballMode === 'auto') {
      const desired = pickBall(best, this.chest.weapon === 'ballGun' && this.chest.loot.ballGun ? this.chest.loot.ballGun : store.save.inventory);
      if (desired !== store.hud.ballType) store.setHud({ ballType: desired }); // silent — no click
    }
  }

  private handleEcoEvents() {
    const eco = this.eco!; const store = useStore.getState(); const p = this.player;
    const near = (e: Entity | undefined, r: number) => !!e && len3(e.x - p.x, e.y - p.y, e.z - p.z) < r;
    for (const ev of eco.drainEvents()) {
      switch (ev.type) {
        case 'hit': {
          const e = eco.byId.get(ev.entityId);
          if (e) this.pushNumber(`-${ev.damage}`, '#ff8091', e.x, e.y + e.species.size * 0.5, e.z, ev.damage >= e.maxHp * 0.3);
          if (e?.role === 'partner') this.statsOf(this.tok(e)).taken += ev.damage;
          if (ev.by === 'predator' && near(e, 45)) Audio.predatorHit();
          break;
        }
        case 'cast': {
          const e = eco.byId.get(ev.casterId) ?? this.skyCombat?.shimById.get(ev.casterId);
          if (near(e, 45)) Audio.moveCast(ev.style, ev.moveId, e?.species.id);
          if (e?.role === 'partner') this.countCast(ev.moveId);
          break;
        }
        case 'moveHit': {
          const t = eco.byId.get(ev.targetId);
          if (t) this.pushFx('hit', t.x, t.y, t.z, t.species.size, getMove(ev.moveId).color);
          if (t && ev.moveId === 'whirlpool') this.pushFx('splash', t.x, t.y + t.species.size * 0.3, t.z, t.species.size * 0.9, '#bfefff'); // every spin throws spray
          if (t && ev.moveId === 'dive') { this.pushFx('splash', t.x, t.y - t.species.size * 0.3, t.z, t.species.size * 1.3, '#bfefff'); if (near(t, 45)) Audio.dig(true); } // the burst from below
          if (near(t, 45)) Audio.moveHit();
          const caster = eco.byId.get(ev.casterId);
          if (caster) {
            if (caster.role === 'partner') {
              this.statsOf(this.tok(caster)).dealt += ev.damage;
              let recent = this.recentDmg.get(ev.targetId);
              if (!recent) { recent = new Map(); this.recentDmg.set(ev.targetId, recent); }
              recent.set(this.tok(caster), this.elapsed);
            }
            this.lastHitter.set(ev.targetId, { speciesId: this.tok(caster), isPartner: caster.role === 'partner' });
          }
          break;
        }
        case 'playerHit': {
          Audio.playerHurt(); this.trainerFx.hurtT = 0; this.trainerFx.hurtSide = this.trainerFx.hurtSide > 0 ? -1 : 1;
          const p2 = this.player; const [fx2, fy2, fz2] = p2.forward(); // the damage number itself is pushed by applyPlayerDamage, post-cap
          this.pushFx('hit', p2.x + fx2 * 1.5, p2.y + fy2 * 1.5, p2.z + fz2 * 1.5, 1);
          break;
        }
        case 'effect': {
          const t = eco.byId.get(ev.targetId);
          if (!t) break;
          const label = ev.effect === 'defDrop' ? 'DEF↓' : ev.effect === 'atkDrop' ? 'ATK↓' : ev.effect === 'defUp' ? 'DEF↑' : ev.effect === 'speedUp' ? 'SPD↑' : ev.effect === 'conceal' ? 'POOF' : ev.effect === 'freeze' ? 'FROZEN' : ev.effect === 'push' ? 'BLOWN' : ev.effect === 'trap' ? 'WHIRLED' : ev.effect.toUpperCase();
          this.pushNumber(label, ev.effect === 'defUp' || ev.effect === 'speedUp' ? '#7ff0c9' : '#ffd166', t.x, t.y + t.species.size * 0.6, t.z, false);
          if (ev.effect === 'freeze' && near(t, 45)) Audio.freezeCrack();
          break;
        }
        case 'heal': {
          const t = eco.byId.get(ev.targetId);
          if (t) this.pushNumber(`+${ev.amount}`, '#4ade80', t.x, t.y + t.species.size * 0.5, t.z, false);
          break;
        }
        case 'ko': {
          const e = eco.byId.get(ev.entityId);
          if (e?.role !== 'partner') this.creditTakedown(ev.entityId);
          if (near(e, 60)) Audio.ko();
          if (e) this.pushFx('ko', e.x, e.y, e.z, e.species.size);
          break;
        }
        case 'alarm': {
          const g = eco.groups[ev.groupId];
          const first = g ? eco.byId.get(g.memberIds[0]) ?? eco.byId.get(g.guardianId) : undefined;
          if (g && near(first, 40)) Audio.alarm();
          // Wishiwashi answer alarm by massing, not fleeing — call it out the first time it's seen
          if (g?.speciesId === 'wishiwashi' && g.memberIds.length >= 3 && near(first, 55) && this.ballToastCooldown <= 0) {
            this.ballToastCooldown = 45;
            store.pushToast({ kind: 'event', title: 'The Wishiwashi school forms up!', body: 'Alone they are nearly nothing — together they are a wall.', speciesId: 'wishiwashi', ttl: 4 });
          }
          break;
        }
        case 'ferry': {
          const e = eco.byId.get(ev.entityId);
          if (near(e, 180)) {   // the call carries: it may be setting out from the far side of the reef
            Audio.playCry(getSpecies('lapras').dexId, 0.3);
            store.pushToast({ kind: 'event', title: 'A Lapras rises to the surface', body: 'The reef’s gentle ferry — the little ones are gathering alongside.', speciesId: 'lapras', ttl: 5 });
          }
          break;
        }
        case 'ferrySurface': {
          // the ferry breaks the surface: a crown of spray and a ring on the water (no boom — gentle giant)
          const e = eco.byId.get(ev.entityId);
          if (e && near(e, 90)) this.pushFx('splash', e.x, GAME.SURFACE_Y, e.z, e.species.size, '#e0f2fe');
          break;
        }
        case 'ferrySail': {
          const e = eco.byId.get(ev.entityId);
          if (e && near(e, 90)) {
            Audio.playCry(getSpecies('lapras').dexId, 0.35);
            store.pushToast({ kind: 'event', title: 'The Lapras ferry sets sail', body: `${ev.riders} aboard — it's carrying them across the reef.`, speciesId: 'lapras', ttl: 5 });
          }
          break;
        }
        case 'ferryCall': {
          // the ferry call: Lapras sings out at a different pitch each time
          const e = eco.byId.get(ev.entityId);
          if (e && near(e, 90)) Audio.playCry(getSpecies('lapras').dexId, 0.32, 0, ev.pitch);
          break;
        }
        case 'leap': {
          // Mantine clears the water (Remoraid and all): spray on the way out and on the way back in
          const e = eco.byId.get(ev.entityId);
          if (e && near(e, 100)) {
            this.pushFx('splash', ev.x, GAME.SURFACE_Y, ev.z, ev.size * (ev.phase === 'splash' ? 1.1 : 0.8), '#e0f2fe');
            if (ev.phase === 'launch' && e.species.id === 'mantine') {
              Audio.breach();
              if (this.familyToastCooldown <= 0) {
                store.pushToast({ kind: 'event', title: ev.mantyke > 0 ? `Mantine leaps with ${ev.mantyke} Mantyke!` : 'Mantine leaps!', body: `${ev.height.toFixed(0)}m clear of the waves — Remoraid clinging under its wings.`, speciesId: 'mantine', ttl: 4 });
                this.familyToastCooldown = 25;
              }
            }
          }
          break;
        }
        case 'fury': break; // the reef fights back at a sky raider (+50 % Attack/HP) — seen in the fight, never announced (user ruling: only "hunting you" alerts)
        case 'familyDefend': {
          // the Mantine family turns on whoever struck one of them
          const root = eco.byId.get(ev.rootId);
          if (root && near(root, 70) && this.familyToastCooldown <= 0) {
            const vsYou = ev.attackerId === -2;
            const atk = vsYou ? null : eco.byId.get(ev.attackerId);
            store.pushToast({ kind: 'warn', title: vsYou ? 'Mantine’s family turns on you!' : 'Mantine’s family fights back',
              body: vsYou ? 'Strike one and the whole family answers — Mantyke, Remoraid and all.' : `${ev.count} of them turn on the ${atk?.species.name ?? 'attacker'}.`, speciesId: 'mantine', ttl: 4 });
            this.familyToastCooldown = 15;
          }
          break;
        }
        case 'ferryHop': {
          // a rider leaves the water for the shell, or splashes back down at journey's end
          if (near(eco.byId.get(ev.entityId), 70)) this.pushFx('splash', ev.x, GAME.SURFACE_Y, ev.z, ev.size * 0.55, '#e0f2fe');
          break;
        }
        case 'ferryReply': {
          // a little one answers — its own cry, soft, a beat later
          const e = eco.byId.get(ev.entityId);
          if (e && near(e, 60)) Audio.playCry(e.species.dexId, 0.12, ev.delay, 0.9 + Math.random() * 0.3);
          break;
        }
        case 'huntStart': {
          const pred = eco.byId.get(ev.predatorId), t = eco.byId.get(ev.targetId);
          if (pred && ev.targetId === -2 && this.huntToastCooldown <= 0) {
            // the predator is hunting YOU
            store.pushToast({ channel: 'hunt', kind: 'warn', title: `${pred.isShiny ? 'SHINY ' : ''}${pred.species.name} is hunting you!`, body: pred.isShiny ? 'Twice the bite, twice the HP, and it will not stop. Catch it, or let your team deal with it.' : 'Catch it, fight it with your team, or get out of its water.', speciesId: pred.species.id, ttl: 4 });
            this.huntToastCooldown = 12;
          }
          // a hunt on a fish or a school is not announced (user ruling): the predator alert chip and the
          // mission panel's at-risk marker still show it
          void t;
          break;
        }
        case 'reinforce': break;
        case 'respawn': break;
        case 'legendary': {
          Audio.legendary();
          break;
        }
        case 'breach': {
          const e = eco.byId.get(ev.entityId);
          if (near(e, 70)) Audio.breach();
          break;
        }
        case 'inflate': { if (near(eco.byId.get(ev.entityId), 30)) Audio.inflate(); break; }
        case 'partnerDown': {
          const downed = eco.byId.get(ev.entityId);
          if (downed) this.berries.onPartnerGone(downed, true); // a held berry goes down with it
          const token = downed ? this.tok(downed) : ev.speciesId;
          this.downedSpecies.push(token);
          const slot = this.activePartners.indexOf(ev.entityId);
          if (slot >= 0) {
            this.activePartners[slot as 0 | 1] = -1;
            this.autoSend.push([slot, (this.eco?.time ?? 0) + 2.5]); // a reserve dives in on its own
          }
          Audio.ko();
          this.syncPartyHud();
          break;
        }
        case 'duelStart': break;
        case 'faint': break;
        case 'autoCaught': {
          const e = eco.byId.get(ev.entityId);
          if (ev.by === 'partner') this.creditTakedown(ev.entityId);
          if (e) { this.pushFx('catch', e.x, e.y, e.z, e.species.size); this.onCaught(e, ev.by === 'partner', ev.by === 'laser'); }
          break;
        }
        case 'chestSwarm': {
          if (ev.count >= 3 && this.chestSwarmToastT <= 0) {
            this.chestSwarmToastT = 12;
            Audio.alarm();
            store.pushToast({ channel: 'chest', kind: 'alert', title: 'The reef defends the chest!', body: `${ev.count} Pokémon turn on you — open it fast, or back off.`, icon: CHEST_ICONS.closed, ttl: 5 });
          }
          break;
        }
        case 'guardianDefends': break;
        case 'recovered': break;
        case 'feedChatter': {
          // soft nibble-cries from a grazing school, carrying only a short distance
          const e = eco.byId.get(ev.entityId);
          if (e) {
            const d = len3(e.x - p.x, e.y - p.y, e.z - p.z);
            const vol = GAME.FEED_CRY_VOLUME * Math.max(0, 1 - d / 35);
            if (vol > 0.015) Audio.playCry(e.species.dexId, vol);
          }
          break;
        }
        case 'bossSpawn': break;
        case 'bossCharge': {
          const e = eco.byId.get(ev.entityId);
          if (near(e, 60)) { Audio.alarm(); Audio.breach(); }
          break;
        }
        // ---- the Level 3 commander duo (COMBAT.COMMANDER lore)
        case 'bossOrder': {
          const c = eco.byId.get(ev.entityId);
          if (near(c, 70)) {
            Audio.playCry(getSpecies('tatsugiri').dexId, 0.8);
            if (this.elapsed > this.orderToastAt) { this.orderToastAt = this.elapsed + 18; store.pushToast({ kind: 'alert', title: 'Tatsugiri gives the order!', body: 'Dondozo charges on command — take the commander down and the big fish turns slow and dumb.', speciesId: 'tatsugiri', ttl: 5 }); }
          }
          break;
        }
        case 'bossAmbush': {
          const e = eco.byId.get(ev.entityId);
          if (near(e, 80)) { Audio.alarm(); Audio.breach(); store.pushToast({ kind: 'alert', title: 'It was a trap!', body: `Tatsugiri feigned weakness — Dondozo lunges from behind at ${ev.targetKind === 'player' ? 'you' : 'your companion'}!`, speciesId: 'dondozo', ttl: 5 }); }
          break;
        }
        case 'bossShelter': {
          const c = eco.byId.get(ev.entityId);
          if (near(c, 80)) {
            if (ev.inside) { Audio.bubble(2); store.pushToast({ kind: 'warn', title: "Tatsugiri hides in Dondozo's mouth", body: 'Nothing can reach it in there. Stagger Dondozo — punish a charge — to flush it out.', speciesId: 'tatsugiri', ttl: 6 }); }
            else { Audio.playCry(getSpecies('tatsugiri').dexId, 0.7); store.pushToast({ kind: 'event', title: 'Tatsugiri is exposed!', body: `Dondozo is staggered — ${COMMANDER.EXPOSE_FOR} seconds before the commander dives back in.`, speciesId: 'tatsugiri', ttl: 5 }); }
          }
          break;
        }
        case 'burrow': {
          // a bottom dweller and the sand (COMBAT.BOTTOM): sand puffs where it digs, along its tunnel and where it erupts;
          // the ambush after a failed ball is the one that gets a warning — it is coming for YOU
          const SAND = '#d9c79a';
          const close = len3(ev.x - p.x, ev.y - p.y, ev.z - p.z) < 45;
          if (ev.phase === 'trail') { if (close) this.pushFx('splash', ev.x, ev.y + 0.15, ev.z, ev.size * 0.45, SAND); break; }
          if (close) { this.pushFx('splash', ev.x, ev.y + 0.2, ev.z, ev.size * (ev.phase === 'erupt' ? 1.5 : 0.9), SAND); Audio.dig(ev.phase === 'erupt'); }
          if (ev.phase === 'ambush' && this.phase === 'playing') {
            const e = eco.byId.get(ev.entityId);
            if (e) this.toast('hunt', { kind: 'warn', title: `${e.species.name} dug in!`, body: 'It is tunnelling toward you under the sand — watch for the trail, and move.', speciesId: e.species.id, ttl: 4 });
          }
          this.persistRun(); // the burrows are part of the run save (an ambush hole lasts ten minutes)
          break;
        }
        case 'devour': {
          this.pushFx('hit', ev.x, ev.y, ev.z, 0.9, '#c084fc'); // a Corsola branch gnawed off — seen, never announced
          break;
        }
        case 'bossGulp': {
          const e = eco.byId.get(ev.entityId);
          if (e) { this.pushFx('splash', e.x, e.y, e.z, e.species.size * 0.4); this.pushNumber(`+${ev.healed}`, '#7ff0c9', e.x, e.y + e.species.size * 0.6, e.z, false); }
          if (near(e, 80)) {
            Audio.bubble(3);
            if (this.elapsed > this.gulpToastAt) {
              this.gulpToastAt = this.elapsed + 8;
              const whale = ev.speciesId === 'wailord';
              store.pushToast({ kind: 'warn', title: `${getSpecies(ev.speciesId).name} swallows a ${getSpecies(ev.eaten).name} whole!`, body: whale ? `+${ev.healed} HP — and a fed Wailord spouts harder. Break the herd before it charges through.` : `+${ev.healed} HP. The glutton feeds on the reef — lure or scatter the schools and it goes hungry.`, speciesId: ev.speciesId, ttl: 5 });
            }
          }
          break;
        }
        // ---- Basculegion (COMBAT LEGION lore)
        case 'bossSouls': {
          const e = eco.byId.get(ev.entityId);
          if (e) { this.pushFx('lure', e.x, e.y, e.z, e.species.size); this.pushNumber(`+${ev.hp}`, '#c4b5fd', e.x, e.y + e.species.size * 0.7, e.z, true); }
          store.pushToast({ kind: 'alert', title: `Basculegion wears ${ev.souls} fallen souls`, body: `${ev.fallen} reef Pokémon fell on this dive — every soul is +${Math.round(LEGION.SOUL_HP * 100)}% HP and one extra Wave Crash.`, speciesId: 'basculegion', shiny: !!e?.isShiny, ttl: 7 });
          break;
        }
        case 'bossSoulSpent': {
          const e = eco.byId.get(ev.entityId);
          if (e) { this.pushFx('hit', e.x, e.y + e.species.size * 0.5, e.z, e.species.size * 0.4, '#c4b5fd'); if (near(e, 70)) Audio.bubble(2); }
          break;
        }
        case 'bossRespects': {
          const e = eco.byId.get(ev.entityId);
          if (e) this.pushFx('lure', e.x, e.y, e.z, e.species.size * 0.8);
          Audio.legendary();
          store.pushToast({ kind: 'alert', title: 'Last Respects', body: `Basculegion absorbs ${getSpecies(ev.fallen).name}'s soul — its next attack hits ${Math.round(LEGION.RESPECT_ATK * 100 * ev.stacks)}% harder. Send the next companion fast.`, speciesId: 'basculegion', shiny: !!e?.isShiny, ttl: 6 });
          break;
        }
        case 'bossSurge': {
          const e = eco.byId.get(ev.entityId);
          if (ev.phase === 'start') {
            this.surgeCurrentWas = eco.bossCurrent; eco.bossCurrent = Math.max(eco.bossCurrent, 2.6); // the whole reef feels the current
            Audio.breach();
            if (near(e, 90)) store.pushToast({ kind: 'alert', title: 'Upstream Surge!', body: 'Basculegion drives a current down the lane — get behind a reef rock or be swept back, then dodge the rush.', speciesId: 'basculegion', shiny: !!e?.isShiny, ttl: 5 });
          } else { eco.bossCurrent = this.surgeCurrentWas; }
          break;
        }
        case 'bossHungry': {
          const e = eco.byId.get(ev.entityId);
          if (near(e, 80) && this.elapsed > this.gulpToastAt) {
            this.gulpToastAt = this.elapsed + 8;
            const whale = ev.speciesId === 'wailord';
            store.pushToast({ kind: 'event', title: whale ? 'Wailord swallows only seawater' : 'Dondozo snaps at empty water', body: whale ? 'The herd was broken — no meal, no healing.' : "Nothing within reach to swallow — it's hungry, and it can't heal.", speciesId: ev.speciesId, ttl: 5 });
          }
          break;
        }
        // ---- Wailord, the Float Whale (FLOAT_WHALE lore): sound and picture; the toasts ride no channel (2026-11-18 ruling)
        case 'bossBreach': {
          const e = eco.byId.get(ev.entityId);
          if (ev.phase === 'windup') { if (near(e, 70)) Audio.alarm(); }
          else if (ev.phase === 'launch') {
            this.pushFx('splash', ev.x, GAME.SURFACE_Y, ev.z, ev.size * 0.7);
            if (near(e, 90)) { Audio.splash(); if (!ev.second && this.elapsed > this.whaleToastAt) { this.whaleToastAt = this.elapsed + 20; store.pushToast({ kind: 'alert', title: 'Wailord breaches!', body: `The shock of the crash spreads across the surface — dive below ${FLOAT_WHALE.SHOCK_SAFE_DEPTH} m.`, speciesId: 'wailord', shiny: !!e?.isShiny, ttl: 5 }); } }
          } else {
            this.pushFx('splash', ev.x, GAME.SURFACE_Y, ev.z, ev.size * 1.3);
            if (near(e, 110)) { Audio.breach(); Audio.splash(); }
            if (near(e, 60)) this.shakeT = Math.max(this.shakeT, 0.7);
          }
          break;
        }
        case 'bossBounce': {
          const e = eco.byId.get(ev.entityId);
          this.pushFx('splash', ev.x, ev.y, ev.z, ev.size * 0.6);
          if (near(e, 80)) { Audio.bubble(4); Audio.splash(); }
          break;
        }
        case 'bossSound': {
          const e = eco.byId.get(ev.entityId);
          if (ev.phase === 'dive') { if (near(e, 90)) Audio.sounding(); }
          else if (ev.phase === 'warn') { if (len3(ev.x - p.x, ev.y - p.y, ev.z - p.z) < 60) Audio.alarm(); }
          else {
            this.pushFx('splash', ev.x, ev.y, ev.z, ev.size * 0.9);
            if (near(e, 90)) Audio.breach();
            if (near(e, 40)) this.shakeT = Math.max(this.shakeT, 0.45);
          }
          break;
        }
        case 'bossHerd': {
          const e = eco.byId.get(ev.entityId);
          this.pushFx(ev.phase === 'gather' ? 'lure' : 'hit', ev.x, ev.y, ev.z, 3);
          if (ev.phase === 'broken' && near(e, 90)) { Audio.bubble(3); store.pushToast({ kind: 'event', title: 'The herd scatters!', body: 'Wailord gets no meal from that one.', speciesId: 'wailord', shiny: !!e?.isShiny, ttl: 4 }); }
          break;
        }
        case 'bossRush': {
          // the charge at the team: the rush of water off it; the alarm only when it is the trainer it is coming for
          const e = eco.byId.get(ev.entityId);
          this.pushFx('splash', ev.x, ev.y, ev.z, ev.size * 0.5);
          if (near(e, 80)) { Audio.bubble(5); if (ev.targetId === -2) Audio.alarm(); }
          break;
        }
        case 'bossSnap': {
          // the Maw on the reef: water rushing into the opening jaws (the clip itself is the renderer's, on whale.snapAt)
          const e = eco.byId.get(ev.entityId);
          this.pushFx('lure', ev.x, ev.y, ev.z, 2.2);
          if (near(e, 80)) Audio.draught();
          break;
        }
        case 'bossMaul': {
          // a reef Pokémon bitten, crushed or run down by the Float Whale (its own 'ko' event carries the body and the KO sound)
          const e = eco.byId.get(ev.entityId);
          this.pushFx(ev.how === 'bite' ? 'hit' : 'splash', ev.x, ev.y, ev.z, Math.max(1.2, ev.size * 1.4), ev.how === 'bite' ? '#ff6b6b' : '#e0f2fe');
          if (near(e, 80) && (this.elapsed < this.maulSoundAt || this.elapsed - this.maulSoundAt > 0.15)) { this.maulSoundAt = this.elapsed; if (ev.how === 'bite') Audio.chomp(); else Audio.bubble(4); } // (three in one bite: one clap)
          if (ev.how === 'bite' && near(e, 30)) this.shakeT = Math.max(this.shakeT, 0.2);
          if (e && ev.healed > 0) this.pushNumber(`+${ev.healed}`, '#7ff0c9', e.x, e.y + e.species.size * 0.6, e.z, false);
          break;
        }
        case 'bossGulpRun': {
          const e = eco.byId.get(ev.entityId);
          if (near(e, 90)) { Audio.alarm(); store.pushToast({ kind: 'alert', title: 'One Gulp!', body: `Wailord charges through the ${ev.herded} Pokémon it herded — break the ball, and stay out of its lane.`, speciesId: 'wailord', shiny: !!e?.isShiny, ttl: 5 }); }
          break;
        }
        case 'bossPod': {
          const e = eco.byId.get(ev.entityId);
          if (e) { this.pushFx('lure', e.x, e.y, e.z, e.species.size); e.talkT = 1.2; }
          Audio.nobleRoar(); Audio.playCry(getSpecies('wailord').dexId, 0.9);
          store.pushToast({ kind: 'alert', title: 'Noble Roar — the pod answers!', body: `${ev.count} Wailmer come to its side, and your team hits ${Math.round((1 - FLOAT_WHALE.ROAR_ATK) * 100)}% softer for ${FLOAT_WHALE.ROAR_FOR} s. Hurt a Wailmer and Wailord strikes back at once.`, speciesId: 'wailord', shiny: !!e?.isShiny, ttl: 7 });
          break;
        }
        case 'bossProtect': {
          const e = eco.byId.get(ev.entityId);
          if (e) e.talkT = 0.9;
          if (near(e, 90)) Audio.playCry(getSpecies('wailord').dexId, 0.8, 0, 0.85);
          store.pushToast({ kind: 'alert', title: 'The pod protects its own', body: ev.taken ? 'A Wailmer was taken — Wailord turns on whoever did it.' : 'A Wailmer was hurt — Wailord turns on whoever did it.', speciesId: 'wailord', shiny: !!e?.isShiny, ttl: 5 });
          break;
        }
        case 'bossAmnesia': {
          const e = eco.byId.get(ev.entityId);
          if (ev.phase === 'start') {
            if (e) this.pushFx('lure', e.x, e.y, e.z, e.species.size * 0.8);
            if (near(e, 90)) Audio.bubble(5);
            store.pushToast({ kind: 'alert', title: 'Wailord used Amnesia', body: `Its Sp. Def is up ${Math.round((FLOAT_WHALE.AMNESIA_SPDEF - 1) * 100)}% for ${FLOAT_WHALE.AMNESIA_FOR} s — physical moves are the answer.`, speciesId: 'wailord', shiny: !!e?.isShiny, ttl: 6 });
          }
          break;
        }
        // ---- Kyogre's Primal Reversion (PRIMAL)
        case 'bossPrimal': {
          const e = eco.byId.get(ev.entityId);
          if (!e) break;
          const top = e.y + e.species.size * e.scaleMul * 0.6;
          if (ev.phase === 'begin') {
            this.shakeT = Math.max(this.shakeT, PRIMAL.SHAKE);
            Audio.primalReversion();
            Audio.playCry(e.species.dexId, 1, 0, 0.8); // a deeper roar
            this.pushNumber('PRIMAL', '#67e8f9', e.x, top, e.z, true);
            this.pushNumber('REVERSION', '#67e8f9', e.x, top - 1.2, e.z, true);
          } else if (ev.phase === 'drain') {
            this.primalFx.push({ kind: 'stream', x: ev.x ?? e.x, y: ev.y ?? e.y, z: ev.z ?? e.z, toId: e.id, t: 0, dur: 0.7 });
            if (ev.x !== undefined) this.pushNumber('DRAINED', '#9fe8ff', ev.x, (ev.y ?? 0) + 0.8, ev.z ?? 0, false);
            if (near(e, 70)) Audio.bubble(2);
          } else {
            this.primalFx.push({ kind: 'burst', x: e.x, y: e.y, z: e.z, toId: e.id, t: 0, dur: 1.2 });
            Audio.playCry(e.species.dexId, 1, 0.1, 0.75);
            Audio.bubble(4);
            this.pushNumber('PRIMORDIAL', '#67e8f9', e.x, top + 1.0, e.z, true);
            this.pushNumber('SEA', '#67e8f9', e.x, top - 0.4, e.z, true);
            this.shakeT = Math.max(this.shakeT, 1.5);
          }
          break;
        }
        case 'bossDefeated': {
          const sp = getSpecies(ev.speciesId);
          const token = makeToken(sp.id, ev.shiny);
          this.creditTakedown(ev.entityId);
          if (this.mission) {
            const out = applyBossDefeat(this.mission, ev.speciesId);
            if (out.counted) { this.mission = out.mission; store.setMission(this.mission); }
          }
          // A defeated boss is yours — into the collection, trophy-style (shinies as their own entry), with its signature kit for life
          store.recordCatch(token, this.level.id, caughtKit(sp.id, undefined));
          // the team that did it: its Catchers board shows these six as portraits
          if (!this.arena && (sp.id === 'kyogre' || sp.id === 'wailord') && this.party.length) store.setBossParty(sp.id, this.party.map(speciesTokenOf)); // the boards draw species portraits: individuals fold to their species token
          this.run.catches++;
          store.setLastCatch({ speciesId: sp.id, shiny: ev.shiny, missionTarget: true, objectiveLabel: ev.shiny ? 'SHINY boss defeated' : 'Boss defeated' });
          Audio.levelComplete();
          Audio.playCry(sp.dexId, 0.25, 0.4); // a last, low cry as it sinks
          const primal = eco.byId.get(ev.entityId)?.primal?.state === 'primal';
          store.pushToast({ channel: 'ko', kind: 'catch', title: `${primal ? 'Primal ' : ''}${tokenLabel(token)} defeated — added to your collection!`, body: ev.shiny ? 'A SHINY trophy — its full power now fights for you.' : 'Wear it proudly: defeated bosses can join your party in future dives.', speciesId: sp.id, shiny: ev.shiny, missionTarget: true, ttl: 6 });
          this.pushFx('catch', eco.byId.get(ev.entityId)?.x ?? 0, eco.byId.get(ev.entityId)?.y ?? 0, eco.byId.get(ev.entityId)?.z ?? 0, sp.size);
          if (this.mission?.complete && this.phase === 'playing') { this.phase = 'completing'; this.completeTimer = 2.2; }
          // the commander falls first: Dondozo is lost without it (COMBAT.COMMANDER — slow, dumb, aimless)
          if (ev.speciesId === 'tatsugiri' && this.bossIds.some((id) => { const b = eco.byId.get(id); return b?.species.id === 'dondozo' && b.state !== 'ko' && b.state !== 'caught' && b.state !== 'removed'; })) {
            store.pushToast({ kind: 'event', title: 'Dondozo is lost without its commander', body: 'Slow, dumb and aimless now — its charges come late and miss. Finish it.', speciesId: 'dondozo', ttl: 6 });
          }
          break;
        }
        case 'duelEnd': break;
        case 'huntEnd': break;
      }
    }
  }

  private handleBallEvents() {
    const store = useStore.getState();
    for (const ev of this.balls.drainEvents()) {
      switch (ev.type) {
        case 'hit': Audio.ballHit(); this.pushFx('hit', ev.entity.x, ev.entity.y, ev.entity.z, ev.entity.species.size); break;
        case 'bossDeflect': {
          Audio.escape();
          this.pushFx('hit', ev.entity.x, ev.entity.y, ev.entity.z, ev.entity.species.size);
          break;
        }
        case 'shake': Audio.ballShake(ev.index); break;
        case 'miss': Audio.miss(); break;
        case 'escaped': {
          Audio.escape(); this.pushFx('escape', ev.entity.x, ev.entity.y, ev.entity.z, ev.entity.species.size);
          break;
        }
        case 'caught': this.onCaught(ev.entity); break;
        case 'thrown': break;
        case 'chestHit': this.chest.onChestHit(ev.ballType); this.handleChestEvents(); this.syncChestHud(); break;
        case 'splash': if (ev.entering) Audio.miss(); break; // soft plop on water entry
        case 'skyHit': {
          Audio.ballHit();
          this.pushFx('hit', ev.ball.x, ev.ball.y, ev.ball.z, getSpecies(ev.speciesId).size);
          // the rest of its group turns on you — moves, not threats
          const struck = this.sky?.birds.find((b) => b.id === ev.ball.skyTargetId);
          if (struck && this.skyCombat && this.eco) {
            const n = this.skyCombat.retaliate(struck, this.eco.time);
            if (n > 0) {
              const sp = getSpecies(ev.speciesId);
              Audio.playCry(sp.dexId, 0.5, 0.1, 1.15);
              useStore.getState().pushToast({ kind: 'alert', title: `The ${sp.name} flock turns on you!`, body: `${n} of them are attacking — dive to get out of reach, or catch them all`, speciesId: sp.id, ttl: 5 });
            }
          }
          break;
        }
        case 'skyCaught': this.onSkyCaught(ev.speciesId, ev.ball, false, !!this.sky?.birds.find((b) => b.id === ev.birdId)?.shiny); break;
        case 'skyEscaped': {
          const sp = getSpecies(ev.speciesId);
          Audio.escape(); this.pushFx('escape', ev.ball.x, ev.ball.y, ev.ball.z, sp.size);
          break;
        }
      }
    }
  }

  /** A sky Pokémon joins the Collection — never the reef party, never mission credit. */
  private onSkyCaught(speciesId: string, at: { x: number; y: number; z: number }, byCompanion = false, shiny = false) {
    const store = useStore.getState();
    this.tutObs.caughtSky++;
    const sp = getSpecies(speciesId);
    Audio.catchSuccess();
    Audio.playCry(sp.dexId, 0.5, 0.25);
    this.pushFx('catch', at.x, at.y, at.z, sp.size);
    store.recordCatch(makeToken(sp.id, shiny), this.level.id, caughtKit(sp.id, undefined)); // a shiny is its own collection entry, like a shiny boss; a bird keeps its sky kit
    this.run.catches++; if (!byCompanion) this.run.ballCatches++;
    store.setLastCatch({ speciesId: sp.id, missionTarget: false, objectiveLabel: undefined });
    const legendary = sp.rarity === 'legendary';
    store.pushToast({
      channel: byCompanion ? 'ko' : undefined, // a team KO is a knock-out notification; a ball catch has its own card
      kind: 'catch',
      title: byCompanion ? `KO! ${sp.name} joins your collection` : legendary ? `LEGENDARY! Caught ${sp.name}!` : shiny ? `SHINY! Caught ${sp.name}!` : `Caught ${sp.name}!`,
      body: 'Sky Pokémon — flies with your team on Levels 3 and 4',
      speciesId: sp.id, missionTarget: false, ttl: legendary ? 6 : 4,
    });
  }

  /** Wire the sky's fighters into the reef's move system: stand-in casters, birds as targets. */
  private bindSkyCombat(eco: Ecosystem, sky: SkyLife) {
    const sc = new SkyCombat(sky, eco, combatStatsOf);
    this.skyCombat = sc;
    eco.externalCaster = (id) => sc.shimById.get(id);
    // dives come down on the reef's schooling guardians (and the trainer): where the fights are
    sky.diveSpots = (maxDepth) => eco.alive
      .filter((e) => e.species.secondary.includes('guardian') && e.role !== 'partner' && e.y > -maxDepth && e.state !== 'ko' && e.state !== 'caught' && e.state !== 'captureAttempt')
      .map((e) => ({ x: e.x, z: e.z }));
    // …and on the trainer's team: a dive aimed at the trainer may land on a submerged companion instead
    sky.teamSpots = () => eco.alive.filter((e) => e.role === 'partner' && e.state !== 'ko' && e.state !== 'removed' && e.y < -0.5).map((e) => ({ x: e.x, z: e.z }));
    // Cramorant's fishing: small ambient fish near the surface (Arrokuda first); a snatched fish leaves the reef in its beak
    const edibleFish = (e: Entity) => e.species.stage === 0 && e.ambient && !e.objectiveId && e.role !== 'partner' && !e.isBoss && e.species.size <= 1.0
      && e.state !== 'ko' && e.state !== 'caught' && e.state !== 'captureAttempt' && e.state !== 'removed';
    sky.fishSpots = (_prefer, maxDepth) => eco.alive.filter((e) => edibleFish(e) && e.y > -maxDepth).map((e) => ({ id: e.id, speciesId: e.species.id, x: e.x, y: e.y, z: e.z }));
    sky.fishAt = (id) => { const e = eco.byId.get(id); return e && edibleFish(e) ? { x: e.x, y: e.y, z: e.z, speciesId: e.species.id } : null; };
    sky.snatchFish = (id) => eco.snatchFish(id);
    eco.skyHooks = {
      body: (id) => {
        const b = sky.birds.find((x) => x.id === id);
        if (!b || (b.state !== 'flying' && b.state !== 'swimming' && b.state !== 'rampage' && b.state !== 'attacking' && b.state !== 'diving') || b.fade < 0.5) return null;
        return { x: b.x, y: b.y + b.vis * 0.45, z: b.z, size: b.vis, cs: combatStatsOf(b.speciesId), maxHp: b.maxHp };
      },
      damage: (id, amount, casterId, moveId) => {
        const b = sky.birds.find((x) => x.id === id);
        if (!b) return;
        const cy = b.y + b.vis * 0.45;
        // its kin wound a rampaging legend at half strength — and enough of them can bring it down
        if (b.legendary && casterId <= -1000) amount = Math.max(1, Math.round(amount * SKY.DEFEND_LEGENDARY_DMG_MULT));
        sky.applyDamage(id, amount, false); // a flock's kill is a death, never a catch
        if (b.legendary && b.hp <= 0) {
          const sp = getSpecies(b.speciesId);
          useStore.getState().pushToast({ kind: 'event', title: `The flock brought down ${sp.name}!`, body: 'It fell to its own kin — the sky is calm again.', speciesId: sp.id, ttl: 6 });
        }
        this.pushFx('hit', b.x, cy, b.z, b.vis * 0.5, getMove(moveId).color);
        this.pushNumber(`-${amount}`, '#ff8091', b.x, cy + 0.6, b.z, amount >= b.maxHp * 0.3);
        if (Math.hypot(b.x - this.player.x, cy - this.player.y, b.z - this.player.z) < 60) Audio.moveHit();
        void casterId;
      },
      damageExternal: (e, amount, casterId, moveId) => {
        // a raider under the reef, hit back: the wound lands on the bird (a companion's KO is a catch, a wild's is not)
        const b = sky.birds.find((x) => x.id === sc.birdIdOf(e.id));
        if (!b) return;
        const cy = b.y + b.vis * 0.45;
        const byTeam = eco.byId.get(casterId)?.role === 'partner';
        sky.applyDamage(b.id, amount, byTeam);
        this.pushFx('hit', b.x, cy, b.z, b.vis * 0.5, getMove(moveId).color);
        this.pushNumber(`-${amount}`, '#ff8091', b.x, cy + 0.6, b.z, amount >= b.maxHp * 0.3);
        if (Math.hypot(b.x - this.player.x, cy - this.player.y, b.z - this.player.z) < 60) Audio.moveHit();
      },
    };
  }

  /**
   * Companions at the waterline fight the sky (L3/L4): they auto-engage flyers and legendaries with their own
   * moves — a KO is a catch, reef rules. Water and sky companions alike breathe fine up here; the swell is just
   * more of the battlefield.
   */
  private updateSurfaceCombat() {
    const eco = this.eco, sky = this.sky;
    if (!eco || !sky || !this.companionsEnabled) return;
    for (const slot of [0, 1] as const) {
      const id = this.activePartners[slot];
      if (id < 0) continue;
      const e = eco.byId.get(id);
      if (!e || e.state === 'ko' || e.state === 'removed') continue;
      const atSurface = e.y > -Math.max(0.8, e.species.size * 0.5);
      if (!atSurface) continue;
      if ((e.state as string) === 'ko') continue;
      // auto-engage: nearest sky Pokémon within the strongest damage move's reach
      if (eco.time < (this.surfaceAtkReady.get(id) ?? 0)) continue;
      const kit = kitOf(e);
      let mi: 0 | 1 = 0;
      if (kit[1].kind === 'damage' && (kit[0].kind !== 'damage' || effectiveRange(e, kit[1]) > effectiveRange(e, kit[0]))) mi = 1;
      if (kit[mi].kind !== 'damage') continue;
      const move = kit[mi];
      const reach = effectiveRange(e, move) + SKY.COMPANION_AIR_REACH_BONUS; // attacks carry further in open air
      let best: (typeof sky.birds)[number] | null = null, bd = Infinity;
      for (const b of sky.birds) {
        if ((b.state !== 'flying' && b.state !== 'swimming' && b.state !== 'rampage' && b.state !== 'attacking') || b.fade < 0.5) continue;
        const d = len3(b.x - e.x, b.y + b.vis * 0.45 - e.y, b.z - e.z);
        if (d < bd) { bd = d; best = b; }
      }
      if (!best || bd > reach) continue;
      const cy = best.y + best.vis * 0.45;
      eco.moves.pushVisual('wave', move, e.x, e.y + e.species.size * 0.15, e.z, best.x, cy, best.z, Math.max(0.14, bd / 30));
      eco.moves.pushVisual('impact', move, best.x, cy, best.z, best.x, cy, best.z, 0.5);
      const st = combatStatsOf(best.speciesId);
      const dmg = computeDamage(combatStatsOf(e.species.id), st, best.maxHp, move, stagesOf(e));
      sky.applyDamage(best.id, dmg);
      this.pushNumber(`-${dmg}`, '#ff8091', best.x, cy + 0.6, best.z, dmg >= best.maxHp * 0.3);
      this.statsOf(this.tok(e)).dealt += dmg;
      this.countCast(move.id); // a surface strike is a cast too
      this.surfaceAtkReady.set(id, eco.time + move.cooldown);
    }
  }

  /**
   * An enraged legendary fires its signature move into the reef: canonical VFX from the
   * bird to the strike point, then an area blast that wounds or kills anything caught in
   * it — wild Pokémon, companions, and the trainer alike.
   */
  private resolveLegendaryBlast(speciesId: string, bx: number, by: number, bz: number, birdId: number) {
    const eco = this.eco;
    if (!eco) return;
    const sp = getSpecies(speciesId);
    const move = movesFor(speciesId)[0]; // its signature move (Oblivion Wing, Sacred Fire, ...)
    // strike point: a living Pokémon near the player if there is one, else the water near them
    const p = this.player;
    let tx = p.x + (Math.random() - 0.5) * 24, ty = -2 - Math.random() * 6, tz = p.z + (Math.random() - 0.5) * 24;
    let best: Entity | null = null, bd = Infinity;
    eco.hash.query(p.x, p.y, p.z, 38, (e, d2) => {
      if (e.state === 'ko' || e.state === 'caught' || e.state === 'captureAttempt' || e.isBoss) return;
      if (d2 < bd) { bd = d2; best = e; }
    });
    const skyPrey = this.sky?.birds.filter((sb) => !sb.legendary && (sb.state === 'flying' || sb.state === 'swimming' || sb.state === 'attacking') && sb.fade > 0.5
      && Math.hypot(sb.x - p.x, sb.z - p.z) < 45) ?? [];
    if (skyPrey.length && Math.random() < 0.35) { // its own kin are not spared
      const sb = skyPrey[Math.floor(Math.random() * skyPrey.length)];
      tx = sb.x; ty = sb.y + sb.vis * 0.45; tz = sb.z;
    } else if (best && Math.random() < 0.75) { const b2 = best as Entity; tx = b2.x; ty = b2.y; tz = b2.z; }
    else if (Math.random() < 0.35) { tx = p.x; ty = p.y; tz = p.z; } // sometimes it aims at YOU
    const dist = len3(tx - bx, ty - by, tz - bz);
    eco.moves.pushVisual('wave', move, bx, by - sp.size * 0.2, bz, tx, ty, tz, Math.max(0.16, dist / 30));
    eco.moves.pushVisual('impact', move, tx, ty, tz, tx, ty, tz, 0.6);
    // area damage at the strike point — water Pokémon AND any sky Pokémon caught in it
    const R = SKY.RAMPAGE_BLAST_RADIUS;
    eco.hash.query(tx, ty, tz, R, (e) => {
      if (e.state === 'ko' || e.state === 'caught' || e.state === 'captureAttempt') return;
      const dmg = Math.max(1, Math.round(e.maxHp * SKY.RAMPAGE_BLAST_DMG_FRAC));
      eco.damageAbs(e, dmg, -1, 'special'); // a legendary's storm is special damage
      this.pushNumber(`-${dmg}`, '#ff8091', e.x, e.y + e.species.size * 0.5, e.z, true);
    });
    if (this.sky) {
      for (const sb of this.sky.birds) {
        if (sb.legendary || (sb.state !== 'flying' && sb.state !== 'swimming' && sb.state !== 'attacking') || sb.fade < 0.5) continue;
        const cy2 = sb.y + sb.vis * 0.45;
        if (len3(sb.x - tx, cy2 - ty, sb.z - tz) > R) continue;
        const dmg = Math.max(1, Math.round(sb.maxHp * SKY.RAMPAGE_BLAST_DMG_FRAC));
        this.sky.applyDamage(sb.id, dmg, false); // a storm kill is a death, not a catch
        this.pushNumber(`-${dmg}`, '#ff8091', sb.x, cy2 + 0.6, sb.z, true);
        // its whole group turns on the legendary
        if (this.skyCombat) {
          const n = this.skyCombat.defend(sb, birdId, eco.time);
          if (n > 0 && this.elapsed > this.flockDefendToastAt) {
            this.flockDefendToastAt = this.elapsed + 12;
            const fs = getSpecies(sb.speciesId);
            useStore.getState().pushToast({ kind: 'event', title: `The ${fs.name} flock turns on ${sp.name}!`, body: 'Its own kin fight back with everything they have', speciesId: fs.id, ttl: 5 });
          }
        }
      }
    }
    if (len3(p.x - tx, p.y - ty, p.z - tz) < R + 1.5) this.applyPlayerDamage(SKY.RAMPAGE_PLAYER_DMG, { name: sp.name, sky: true });
    this.shakeT = Math.max(this.shakeT, 0.6);
    Audio.breach();
  }

  /** Reef Festival: the sky's dives may go for whoever rests on the ice floes (FESTIVAL.RAID). */
  private bindFloeRaids(eco: Ecosystem, sky: SkyLife) {
    sky.floeSitters = () => eco.floes.length ? eco.alive.filter((e) => e.state === 'floeRest').map((e) => ({ id: e.id, x: e.x, y: e.y, z: e.z })) : [];
    sky.floes = eco.floes; // …and the slabs are solid to its paddlers and plunges
  }

  /** A sky raider stoops on a floe sitter (SkyLife divePhase 3): the sitter takes STRIKE_FRAC, and in play the raider gets a
   *  SkyCombat stand-in the reef's moves can target — the sitter and every other sitter within JOIN_M on the slab answer
   *  from the deck with their moves for FIGHT_S (Ecosystem.deckFight), plus a reflexive snap (BITE_CHANCE). A sitter worn under
   *  FLOE.LEAVE_HP slips into the water (floeThink); a bird under RAID.FLEE_HP breaks off. On the menu reef, which runs no
   *  move system for the sky, the snap is the whole answer. `toasts` only in play (no HUD on the menu reef). */
  private handleFloeStrike(ev: { birdId: number; entityId: number; speciesId: string }, toasts: boolean) {
    const eco = this.eco, sky = this.sky;
    if (!eco || !sky) return;
    const e = eco.byId.get(ev.entityId);
    if (!e || e.state !== 'floeRest') return;
    const R = FESTIVAL.RAID;
    const b = sky.birds.find((x) => x.id === ev.birdId);
    const shim = b && this.skyCombat && this.skyCombat.sky === sky ? this.skyCombat.orderShim(b, R.FIGHT_S + 2) : null;
    // the stand-in's id (or, without one, a stand-in-shaped id below -1000) so the source never collides with a reef entity
    eco.damage(e, R.STRIKE_FRAC, 'predator', shim ? shim.id : -1000 - ev.birdId);
    this.pushFx('hit', e.x, e.y + e.species.size * 0.3, e.z, 0.9, '#ffd27a');
    if (shim) for (const s of eco.alive) if (s.state === 'floeRest' && len3(s.x - e.x, 0, s.z - e.z) < R.JOIN_M) { s.retaliateTarget = shim.id; s.t2 = s.stateT + R.FIGHT_S; }
    if (b && Math.random() < R.BITE_CHANCE) {
      sky.applyDamage(b.id, Math.max(1, Math.round(b.maxHp * R.BITE_FRAC)), false);
      this.pushFx('hit', b.x, b.y + b.vis * 0.3, b.z, 0.8, '#cfeaff');
      e.talkT = 0.7;
    }
    const p = this.player;
    if (toasts && this.floeToastT <= 0 && p.y > -8 && len3(e.x - p.x, 0, e.z - p.z) < R.TOAST_R) {
      this.floeToastT = R.TOAST_GAP_S;
      const bird = getSpecies(ev.speciesId);
      useStore.getState().pushToast({ kind: 'event', title: `${bird.name} raids the ice!`, body: `${e.species.name} fights back from the floe — surface and watch.`, speciesId: bird.id, ttl: 5 });
    }
  }

  private handleSkyEvents() {
    if (!this.sky) return;
    const store = useStore.getState();
    const p = this.player;
    for (const ev of this.sky.drainEvents()) {
      switch (ev.type) {
        case 'cry': {
          // flock chatter only carries when the player is near the surface
          if (p.y > -6) {
            const d = len3(ev.x - p.x, ev.y - p.y, ev.z - p.z);
            const vol = SKY.FLOCK_CRY_VOLUME * Math.max(0, 1 - d / 140);
            if (vol > 0.01) Audio.playCry(ev.dexId, vol);
          }
          break;
        }
        case 'legendaryEnter': {
          const sp = getSpecies(ev.speciesId);
          Audio.playCry(sp.dexId, 0.55, 0.3); // its cry rolls across the water
          store.pushToast({ kind: 'event', title: `A wild ${sp.name} crosses the sky!`, body: "Surface and look up — it won't stay long…", speciesId: sp.id, ttl: 6 });
          break;
        }
        case 'legendaryVanish': {
          // its sheet (5–10 MB) goes with it — unless it is also a mount or a party member of yours
          const id = ev.speciesId;
          if (this.ride !== id && !this.party.some((t) => baseSpeciesId(t) === id)) { releaseSheet(id); this.sheets.delete(id); }
          break;
        }
        case 'floeStrike': this.handleFloeStrike(ev, true); break;
        case 'dive': {
          // a sea bird crashes through the surface after prey — splash, panic in the shallows,
          // and sometimes it actually comes up with breakfast
          if (p.y > -8 && len3(ev.x - p.x, ev.y - p.y, ev.z - p.z) < 90) Audio.miss(); // the plop carries near the surface
          this.pushFx('hit', ev.x, 0, ev.z, 1.6, '#cfeaff');
          const eco = this.eco;
          if (eco) {
            let snatched: Entity | null = null;
            for (const t of eco.alive) {
              if (t.y < -4 || t.species.stage !== 0 || t.species.size > 1.0 || t.role === 'partner') continue;
              if (t.state === 'ko' || t.state === 'caught' || t.state === 'captureAttempt') continue;
              const dd = len3(t.x - ev.x, 0, t.z - ev.z);
              if (dd > SKY.DIVE.SCARE_RADIUS) continue;
              const k = (SKY.DIVE.SCARE_RADIUS - dd) / SKY.DIVE.SCARE_RADIUS;
              const dn = dd || 1;
              t.vx += ((t.x - ev.x) / dn) * 4 * k; t.vy -= 2.5 * k; t.vz += ((t.z - ev.z) / dn) * 4 * k;
              if (t.groupId >= 0) { const g = eco.groups[t.groupId]; g.alarm = Math.max(g.alarm, 0.6); }
              if (!snatched && t.ambient && !t.objectiveId && dd < SKY.DIVE.SNATCH_RADIUS && t.y > -3) snatched = t;
            }
            if (snatched) { snatched.state = 'caught'; snatched.stateT = 0; snatched.animT = 0; } // the bird got one
          }
          // the splash began a raid: a few seconds of trouble under the swell for anything close — seen,
          // not announced (user ruling: no raid toasts, shiny or plain; only "hunting you" alerts)
          break;
        }
        case 'raidFlee': break; // the bird climbs out on its own; nothing to announce
        case 'birdSplash': {
          // Cramorant going under after a fish, or coming back up with it: a plop, a ring of foam, nothing announced
          if (p.y > -8 && len3(ev.x - p.x, 0 - p.y, ev.z - p.z) < 70) Audio.miss();
          this.pushFx('hit', ev.x, 0, ev.z, ev.up ? 1.3 : 1.0, '#cfeaff');
          break;
        }
        case 'gulp': {
          this.pushFx('hit', ev.x, ev.y, ev.z, 0.8, '#cfeaff'); // the bite, seen from below
          break;
        }
        case 'skyKo': {
          // a companion KO is a catch — same rule as the reef
          this.onSkyCaught(ev.speciesId, ev, true, ev.shiny);
          break;
        }
        case 'legendaryRampage': {
          const sp = getSpecies(ev.speciesId);
          Audio.alarm(); Audio.playCry(sp.dexId, 0.85);
          this.shakeT = Math.max(this.shakeT, 1.2);
          store.pushToast({ kind: 'alert', title: `${sp.name} is ENRAGED!`, body: 'Its fury darkens the sky and churns the sea — take cover or finish the catch!', speciesId: sp.id, ttl: 6 });
          break;
        }
        case 'legendaryBlast': {
          this.resolveLegendaryBlast(ev.speciesId, ev.x, ev.y, ev.z, ev.birdId);
          break;
        }
      }
    }
  }

  private onCaught(e: Entity, byCompanion = false, byLaser = false) {
    const store = useStore.getState();
    this.tutObs.caughtWater++;
    Audio.catchSuccess();
    Audio.playCry(e.species.dexId, 0.5, 0.25); // every catch is greeted by the Pokémon's own cry
    this.pushFx('catch', e.x, e.y, e.z, e.species.size);
    const token = this.tok(e); // a shiny is its own trophy and its own party pick — never folded into the plain form
    store.recordCatch(token, this.level.id, caughtKit(e.species.id, e.kitOverride)); // the moves it spawned with are its for life (USER RULING 2026-12-20)
    this.run.catches++; if (!byCompanion && !byLaser) this.run.ballCatches++;
    let missionTarget = false, label: string | undefined;
    if (this.mission) {
      const out = applyCatch(this.mission, e);
      this.mission = out.mission;
      missionTarget = out.counted;
      if (out.counted) {
        const o = this.mission.objectives.find((x) => x.id === out.objectiveId)!;
        label = out.asGuardian ? `${o.label} · Guardian` : `${o.label} · ${o.caught} / ${o.required}`;
      }
      store.setMission(this.mission);
    }
    store.setLastCatch({ speciesId: e.species.id, shiny: e.isShiny, missionTarget, objectiveLabel: label });
    store.pushToast({ channel: byCompanion || byLaser ? 'ko' : undefined, kind: 'catch', title: byLaser ? `Lasered! Caught ${e.isShiny ? 'SHINY ' : ''}${e.species.name}!` : byCompanion ? `KO! ${tokenLabel(token)} joins your collection` : e.isShiny ? `SHINY! Caught ${e.species.name}!` : `Caught ${e.species.name}!`, body: missionTarget ? label : e.isShiny ? 'A SHINY trophy — it fights for you at double strength' : 'Added to collection · not a mission target', speciesId: e.species.id, shiny: e.isShiny, missionTarget, ttl: e.isShiny ? 6 : 4 });
    this.persistRun();
    if (this.mission?.complete && this.phase === 'playing') {
      this.phase = 'completing'; this.completeTimer = 1.6;
      releasePointer(); // give the cursor back right away — the level-complete UI needs it
    }
  }

  private finishLevel() {
    const store = useStore.getState();
    this.phase = 'complete';
    releasePointer();
    Audio.stopBossMusic(2);
    Audio.levelComplete();
    const roster = this.companionsEnabled ? this.battleRoster() : undefined;
    store.setCompleteStats({ levelId: this.level.id, total: this.mission!.total, caught: this.mission!.caught, timeSec: Math.round(this.elapsed), sittings: this.sittings, ballsUsed: this.ballsUsed, worldComplete: isFinalLevel(this.level.id), roster });
    if (this.recordsStats) store.recordRunResult(this.runResult(true)); // the leaderboard records, before completeLevel clears the run
    store.completeLevel(this.level.id, Math.round(this.elapsed));
    store.setScreen('complete');
    this.emit();
  }

  /** Every party member with its damage dealt/taken, KOs and assists this dive (the complete and defeat screens). */
  private battleRoster() {
    return this.party.map((t) => ({ speciesId: t, ...(this.battleStats.get(t) ?? { dealt: 0, taken: 0, kills: 0, assists: 0 }) }));
  }

  /** Persist the current run immediately (used on page hide / visibility loss). */
  flush() { this.persistRun(); }

  private persistRun() {
    // 'defeated' too: a wipe has already cleared the run, and neither the tab-hidden flush nor the autosave may write it back
    if (!this.mission || this.phase === 'complete' || this.phase === 'finale' || this.phase === 'defeated' || this.phase === 'idle' || this.phase === 'preparing') return;
    const store = useStore.getState();
    if (this.restockLeft !== store.save.restoration.secondsLeft) store.setRestoration(this.restockLeft);
    store.setCurrentRun({
      levelId: this.level.id, seed: this.seed, startedAt: Date.now() - this.elapsed * 1000,
      elapsed: this.elapsed, sittings: this.sittings, run: { ...this.run, balls: this.ballsUsed },
      objectives: this.mission.objectives.map((o) => ({ id: o.id, caught: o.caught, guardianCaught: o.guardianCaught })),
      caught: this.mission.caught, total: this.mission.total, lives: this.lives,
      chestLooted: this.chest.state === 'looted',
      lootDrop: this.chest.dropSnapshot(),
      holes: this.eco?.holeSnapshot() ?? [],
      berries: this.recoveringT > 0 ? null : this.berries.snapshot(), // mid-recovery the next heart rolls fresh anyway
    });
  }

  /** Start, cut or clear the restock countdown: the save and the HUD banner follow. */
  private setRestock(secondsLeft: number | null) {
    this.restockLeft = secondsLeft;
    useStore.getState().setRestoration(secondsLeft);
  }

  /** The restock counts dive time: this runs from update(), which a pause, a menu or a hidden tab stops — the HUD
   *  banner re-renders only when the displayed second changes. */
  private updateRestoration(dt: number) {
    if (this.restockLeft === null || this.arena) return;
    this.restockLeft = Math.max(0, this.restockLeft - dt);
    const store = useStore.getState();
    if (this.restockLeft > 0) {
      if (Math.ceil(this.restockLeft) !== Math.ceil(store.hud.restockLeft ?? -1)) store.setHud({ restockLeft: this.restockLeft });
    } else {
      store.setInventory({ ...STARTING_INVENTORY });
      this.setRestock(null);
      store.setHud({ ballType: 'pokeball' });
      Audio.restore();
      store.pushToast({ kind: 'info', title: 'Poké Balls restored', body: '8 Poké · 4 Great · 3 Ultra · 2 Master', ttl: 4 });
    }
  }

  private updateHud() {
    const eco = this.eco!; const store = useStore.getState(); const p = this.player;
    const hunting = eco.huntingNear(45);
    // nearest outstanding mission target (group targets, stage-catch candidates, or the boss itself)
    let nearest: { speciesId: string; distance: number; dx: number; dz: number } | null = null;
    if (this.mission && !this.mission.complete) {
      const open = this.mission.objectives.filter((o) => !objectiveDone(o));
      const stageOpen = open.find((o) => o.kind === 'stageCatch');
      const bossOpen = open.filter((o) => o.kind === 'boss');
      // Bosses only matter once the catch phase is over and they're in the water
      const bossSpecies = this.bossPhaseActive ? new Set(bossOpen.map((o) => o.speciesId)) : null;
      const eligible = (e: Entity): boolean => {
        if (e.role === 'partner' || e.state === 'ko' || e.state === 'caught' || e.state === 'removed') return false;
        if (e.isBoss) return !!bossSpecies && bossSpecies.has(e.species.id);
        if (bossSpecies) return false; // boss phase: the arrow leads to the boss
        if (e.objectiveId) {
          const o = open.find((x) => x.id === e.objectiveId);
          if (o) return e.role === 'guardian' ? o.guardianRequired && !o.guardianCaught : o.caught < o.required;
        }
        return !!stageOpen && e.species.stage >= (stageOpen.minStage ?? 1);
      };
      let bestD = Infinity;
      for (const e of eco.alive) {
        if (!eligible(e)) continue;
        const d = len3(e.x - p.x, e.y - p.y, e.z - p.z);
        if (d < bestD) { bestD = d; nearest = { speciesId: e.species.id, distance: d, dx: e.x - p.x, dz: e.z - p.z }; }
      }
    }
    // at-risk objectives: an eligible entity is damaged or being hunted
    const atRisk: string[] = [];
    if (this.mission) {
      for (const o of this.mission.objectives) {
        if (objectiveDone(o)) continue;
        let risk = false;
        for (const e of eco.alive) {
          if (e.objectiveId !== o.id) continue;
          if ((e.hpBarT > 0 && e.hp < e.maxHp * 0.6)) { risk = true; break; }
        }
        if (!risk) for (const pr of eco.alive) { if (pr.behavior === 'predator' && (pr.state === 'approach' || pr.state === 'circle' || pr.state === 'rush')) { const t = eco.byId.get(pr.targetId); if (t?.objectiveId === o.id) { risk = true; break; } } }
        if (risk) atRisk.push(o.id);
      }
    }
    const zone = zoneAt(p.x, p.z);
    store.setHud({
      playerHp: Math.round(this.playerHp), recovering: Math.max(0, this.recoveringT),
      lureRemaining: eco.lureRemaining, lureCooldown: this.lureCooldown,
      predatorAlert: !!hunting, huntingSpecies: hunting ? hunting.species.id : null,
      timeOfDay: this.timeOfDay, timeLabel: this.lighting.label, zoneLabel: zone.label, depth: -p.y, atRisk, nearestTarget: nearest,
      catchMode: this.catchingAllowed,
      riding: this.ride, rideAvail: this.rideOptions.length > 0,
      // diving closes the stable — the call only works from the open air
      ...(store.hud.ridePicker && !this.ride && !eco.playerAtSurface ? { ridePicker: false } : null),
    });
  }

  private updateAudio(dt: number) {
    const eco = this.eco!; const p = this.player;
    const whales: WhaleSource[] = [];
    for (const e of eco.alive) if (e.behavior === 'giant' && e.species.size >= 2.8) whales.push({ id: e.id, x: e.x, y: e.y, z: e.z, size: e.species.size });
    // no predator tension drone: a hunting predator makes no sound of its own (USER RULING 2026-11-19)
    Audio.update(dt, { x: p.x, y: p.y, z: p.z, speed: p.speed }, whales, this.lighting.nightness, eco.time);
  }

  private updateSeen() {
    const eco = this.eco!; const p = this.player; const store = useStore.getState();
    const [fx, fy, fz] = p.forward();
    for (const e of eco.alive) {
      const dx = e.x - p.x, dy = e.y - p.y, dz = e.z - p.z;
      const d = len3(dx, dy, dz);
      if (d > 30 + e.species.size * 4) continue;
      const dot = (dx * fx + dy * fy + dz * fz) / (d || 1);
      if (dot > 0.55) store.recordSeen(e.species.id);
    }
  }

  private updateHints(dt: number) {
    const store = useStore.getState();
    if (this.arena) { if (store.hud.hint) store.setHud({ hint: null }); return; }
    // the tutorial banner IS the hint while it runs — never two instructions at once.
    // And once the tutorial has been completed (or skipped), the hints retire for good:
    // the tutorial covers every control a player needs.
    if (this.tutorial || store.save.settings.tutorialDone) { if (store.hud.hint) store.setHud({ hint: null }); return; }
    if (!store.save.settings.showHints) { if (store.hud.hint) store.setHud({ hint: null }); return; }
    this.hintTimer += dt;
    const isTouch = store.isTouch;
    let hint: string | null = null;
    // companion levels underwater: throwing is off, the TEAM fights — hint accordingly
    if (!this.catchingAllowed) {
      const teamHint = `${isTouch ? 'Tap' : 'Click'} a wild Pokémon or a sky raider — your team fights it until it drops, and a knock-out is a catch`;
      if (this.elapsed > 2 && this.hintStep === 0 && teamHint !== store.hud.hint) store.setHud({ hint: teamHint });
      return;
    }
    if (this.hintStep === 0) hint = this.elapsed > 2 ? (isTouch ? 'Touch the Poké Ball and drag to aim — release to throw' : 'Click to throw a Poké Ball at the Pokémon in your crosshair') : null;
    else if (this.hintStep === 1 && this.hintTimer < 8) hint = isTouch ? 'Pull further to throw harder · drag up to reach the sky' : 'Balls pick themselves — press 1–4 to override · Tab for the mission';
    else if (this.hintStep === 1) { this.hintStep = 2; }
    if (hint !== store.hud.hint) store.setHud({ hint });
  }
}

/** Non-boss objectives complete AND all earlier waves' bosses defeated. */
function catchPhaseDoneUpTo(m: MissionState, wave: number): boolean {
  if (!catchPhaseDone(m)) return false;
  // bosses of earlier waves are counted through their objectives; the wave index only advances
  // when the previous wave died, so reaching here with wave N means waves < N are done.
  void wave;
  return true;
}

export const session = new GameSession();
// E2E / tuning hook: `pw.timeOfDay = 0.72`, `pw.sky.forceNextLegendary = 'lugia'`, …
if (typeof window !== 'undefined' && DEV_HOOKS) (window as any).pw = session;
