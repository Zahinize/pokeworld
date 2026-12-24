/**
 * Ecosystem simulation: owns all Pokémon entities and groups, runs throttled AI, integrates movement,
 * handles HP / damage / KO, predator respawn, mission reinforcement and the lure.
 * Renderer-agnostic; emits EcoEvents consumed by the game session.
 */
import { floeThink, floeSitY } from '../ai/floeThink';
import { nearestFloe, floeSolid, floeBottom, type Floe } from './floes';
import type { Entity, Group, EcoEvent, PlayerSnapshot, Vec3, EntityRole, EntityState, WhaleState } from '../ai/types';
import { faintSeconds, IDLE_SURGE } from '@/data/personality';
import { underSand, isDiving, HOLE_OPEN, type Hole } from '../ai/types';
import type { SimContext } from '../ai/behaviors';
import { memberThink, groupThink, guardianThink, predatorThink, curiousThink, bottomThink, defensiveThink, giantThink, soloDrifterThink, ferryRiderThink, seatOf, wingSlotOf } from '../ai/behaviors';

const tmpSeat = { x: 0, y: 0, z: 0 };
import type { GeneratedEcosystem, SpawnSpec, MissionObjective } from '../ecosystem/generator';
import { REEF_SHINY_SALT } from '../ecosystem/generator';
import { SpatialHash } from '../spatialHash';
import { RNG } from '../rng';
import { getSpecies, reefShinyAble } from '@/data/species';
import type { BehaviorGroup, ZoneId } from '@/data/types';
import { GAME } from '@/data/gameConfig';
import { SKY, skyPartnerScale } from '@/data/sky';
import { COMBAT, BOSS_TUNING, BOSS_SHINY_MULT, BOSS_FIGHT_SPEED_MULT, BOSS_ATTACK_RATE_MULT, BOSS_ATK_MULT, COMMANDER, LEGION, WHIRLPOOL, PRIMAL, FLOAT_WHALE, type BossTuning } from '@/data/combatConfig';
import { normalizeHp, type CombatStats } from '@/pokeapi/hp';
import { computeDamage, wearArmor, type DamageCategory } from '../sim/combat';
import { getMove, type MoveConfig } from '@/data/moves';
import { type SkyBodyRef, MoveSystem, type MoveTarget } from '../sim/moveSystem';
import { combatStatsOf } from '@/pokeapi/client';
import { isSupportive } from '@/data/moves';
import { rollKit, companionKitFor, fixedKitIds, kitRollable, KIT_SALT } from '@/data/kits';
import { kitOf, effectiveRange, offenseOf, stagesOf, PLAYER_STATS } from '../sim/moveSystem';
import { floorY } from './terrain';
import type { Obstacle } from './terrain';
import { ZONES, zoneAt } from './zones';

function zoneAtSafe(x: number, z: number) { return zoneAt(x, z).id; }
import { len3 } from '../ai/steering';
import { CHEST } from '@/data/chest';

/** Holes kept on the sand at once (render pool in BurrowLayer matches). */
export const MAX_HOLES = 48;

export interface DamageInfo { entity: Entity; amount: number; by: 'predator' | 'ball' | 'laser'; sourceId: number }

export class Ecosystem {
  entities: Entity[] = [];
  alive: Entity[] = [];
  byId = new Map<number, Entity>();
  groups: Group[] = [];
  obstacles: Obstacle[];
  events: EcoEvent[] = [];
  /** The treasure chest (L1/L2, src/data/chest.ts) and its two shiny guardians. */
  chest: { x: number; y: number; z: number; guardIds: number[] } | null = null;
  /** guard: the guardians answer anyone near the chest · swarm: guardians gone, the reef defends it · off: looted. */
  chestMode: 'guard' | 'swarm' | 'off' = 'guard';
  /** Attract mode (USER RULING 2026-11-22): nothing on the reef turns on the trainer — no proximity hostility, no
   *  retaliation, no chest guard or swarm — the menu must not look like a game that only bites. Hunting the trainer is
   *  already off there (the demo never marks the player huntable). */
  peaceful = false;
  /** Holes in the sand (COMBAT.BOTTOM): a resting dweller's closes BURROW.FADE s after it leaves; an ambush's stays
   *  AMBUSH.HOLE_SECONDS (ten minutes, saved with the run). Oldest dropped past MAX_HOLES. */
  holes: Hole[] = [];
  private chestAcc = 0;
  private swarmAcc = 0;
  hash = new SpatialHash<Entity>(10);
  time = 0;
  nightness = 0;
  player: PlayerSnapshot = { x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  lureUntil = -1;
  private rng: RNG;
  /** The shiny roll's own stream (REEF_SHINY_SALT): a reinforcement's roll never disturbs the sim's randomness. */
  private shinyRng: RNG;
  /** the move-kit roll's own stream (kits.ts) — layouts and every other draw stay as they were */
  private kitRng: RNG;
  /** false: every spawn carries its species' fixed signature kit (the sim's move scenarios pin a caster's move this way) */
  rollKits = true;
  private readonly genSeed: number;
  private nextId = 1;
  private groupThinkAcc = 0;
  private reinforceAcc = 0;
  private pendingReinforce = new Map<string, number>();
  private pendingRespawn: { at: number; speciesId: string; zone: ZoneId; shiny?: boolean }[] = [];
  /** Sim times of recent wild KOs — the reef's losses drive how fast it refills (COMBAT.KO_PRESSURE). */
  private koTimes: number[] = [];
  private nextPredatorPlayerCastAt = 0;
  private nextChestPlayerCastAt = 0;
  /** The posse (COMBAT.PREDATOR_HUNT.HUNTERS_MIN): how many predators this level keeps on the trainer. */
  private hunterQuota: number;
  private hpOf: (speciesId: string) => number;
  moves!: MoveSystem;
  /** Session hook: apply damage to the player (set by GameSession; no-op headless). */
  onPlayerDamage: (amount: number, casterId: number, moveId: string) => void = () => {};
  /** A Whirlpool closed on the trainer (WHIRLPOOL): the session whirls the camera and runs the drain. */
  onPlayerTrap: (casterId: number, moveId: string, dmg: number) => void = () => {};
  /** A Dive (DIVE) burst out beneath the trainer (the hit itself is reported through onPlayerDamage). */
  onPlayerDive: (casterId: number, moveId: string) => void = () => {};
  /** Sky birds fight through stand-in entities (SkyCombat): the move system finds them here. */
  externalCaster: (id: number) => Entity | undefined = () => undefined;
  skyHooks: { body(id: number): SkyBodyRef | null; damage(id: number, amount: number, casterId: number, moveId: string): void; damageExternal(e: Entity, amount: number, casterId: number, moveId: string): void } | null = null;
  /** Camera yaw, used for companion formation (set by the session each frame). */
  playerYaw = 0;
  /** True while the trainer floats at the waterline — companions ride up with them. */
  playerAtSurface = false;
  /** A Lapras ferry is surfaced right now (the reef's truce window). */
  get ferryActive(): boolean { return !!this.ctx.ferry; }
  private ctx: SimContext;
  /** The ferry's minimum surfacing distance from the trainer (SimContext.ferryStandoff); the menu's festival sets it. */
  ferryStandoff = 0;
  /** Reef Festival ice floes (SimContext.floes); GameSession places them in season. */
  floes: Floe[] = [];
  private current: Vec3 = { x: 0, y: 0, z: 0 };
  objectives: MissionObjective[];
  readonly seed: number;

  constructor(gen: GeneratedEcosystem, hpOf: (speciesId: string) => number, opts?: { touch?: boolean }) {
    this.touch = !!opts?.touch;
    this.seed = gen.seed;
    this.rng = new RNG(gen.seed ^ 0x51ed);
    this.shinyRng = new RNG((gen.seed ^ 0x51ed) ^ REEF_SHINY_SALT);
    this.kitRng = new RNG((gen.seed ^ 0x51ed) ^ KIT_SALT);
    this.genSeed = gen.seed;
    this.hpOf = hpOf;
    this.obstacles = gen.obstacles;
    this.objectives = gen.objectives;
    this.elitePredators = gen.elitePredators;
    this.levelId = gen.levelId;
    this.missionMinStage = gen.objectives.find((o) => o.kind === 'stageCatch')?.minStage ?? null;
    if (gen.chest) this.chest = { x: gen.chest.x, y: gen.chest.y, z: gen.chest.z, guardIds: [] };
    this.hunterQuota = COMBAT.PREDATOR_HUNT.HUNTERS_MIN[gen.levelId] ?? 0;
    const rngFn = () => this.rng.next();
    this.ctx = {
      time: 0, isNight: false, nightness: 0, player: this.player, rng: rngFn, obstacles: this.obstacles,
      groups: this.groups, byId: this.byId, hash: this.hash, events: this.events,
      predatorGraceOver: false, playerGraceOver: false, nasty: COMBAT.PREDATOR_HUNT.LEVEL_NASTY[gen.levelId] ?? 1, partners: [], current: this.current, ferry: null, ferryStandoff: 0, floes: [], floeSeats: [],
      damage: (t, f, by, src) => this.damage(t, f, by, src),
      devour: (p, f) => this.devour(p, f),
      cast: (e, slot, target) => {
        // predators share one cast gap at the trainer (COMBAT.PREDATOR_HUNT.TRAINER_CAST_GAP)
        // the chest's defence has its own, shorter shared gap at the trainer — for EVERY caster around the chest,
        // schools included (the predators' gap never covered them): a swarm the trainer can still survive
        // The rule is the TRAINER's: anyone casting at a trainer within SWARM_R of the chest shares it (a hunter sniping
        // from outside the ring included), and it outlives the loot — a looted chest stops recruiting, nothing more.
        if (target.kind === 'player' && this.chest && (e.chestGuard || len3(this.player.x - this.chest.x, this.player.y - this.chest.y, this.player.z - this.chest.z) < CHEST.SWARM_R)) {
          if (this.time < this.nextChestPlayerCastAt) return false;
          const okC = this.moves.cast(e, slot, target);
          if (okC) this.nextChestPlayerCastAt = this.time + (this.chestMode === 'guard' ? CHEST.GUARD_CAST_GAP : CHEST.SWARM_CAST_GAP);
          return okC;
        }
        // bottom dwellers' lunges and ambush strikes at the trainer share the predators' gap (COMBAT.BOTTOM)
        const atTrainer = target.kind === 'player' && (e.behavior === 'predator' || e.behavior === 'bottom');
        if (atTrainer && this.time < this.nextPredatorPlayerCastAt) return false;
        const ok = this.moves.cast(e, slot, target);
        if (ok && atTrainer) this.nextPredatorPlayerCastAt = this.time + COMBAT.PREDATOR_HUNT.TRAINER_CAST_GAP;
        return ok;
      },
      pickMove: (e, dist, preferUtility, damageOnly) => this.moves.pickMove(e, dist, preferUtility, damageOnly),
      moveReady: (e, slot) => this.moves.ready(e, slot),
      digHole: (e) => this.digHole(e, 'dig'),
    };
    this.moves = new MoveSystem({
      time: 0,
      byId: this.byId,
      events: this.events,
      player: this.player,
      damageAbs: (t, amount, sourceId, category) => this.damageAbs(t, amount, sourceId, category),
      damagePlayer: (amount, casterId, moveId) => {
        this.events.push({ type: 'playerHit', casterId, moveId, damage: amount });
        this.onPlayerDamage(amount, casterId, moveId);
        // a raiding bird that strikes the trainer is met by the nearest free companion (L3/L4)
        const src = this.externalCaster(casterId);
        if (src && this.raiderUnderReef(src) && src.duelWith === -1) { const p = this.nearestFreePartner(this.player.x, this.player.y, this.player.z, COMBAT.RAID_DUEL_ASSIST_R); if (p) this.startDuel(p, src); }
      },
      trapPlayer: (casterId, moveId, dmg) => this.onPlayerTrap(casterId, moveId, dmg),
      divePlayer: (casterId, moveId) => this.onPlayerDive(casterId, moveId),
      floeCeiling: (x, z) => (this.floes.length && this.floes.some((f) => Math.hypot(f.x - x, f.z - z) < f.r) ? floeBottom() : null),
      weatherMult: (move) => this.weatherMult(move),
      rng: rngFn,
      externalCaster: (id) => this.externalCaster(id),
      skyBody: (id) => this.skyHooks?.body(id) ?? null,
      damageSky: (id, amount, casterId, moveId) => this.skyHooks?.damage(id, amount, casterId, moveId),
      damageExternal: (e, amount, casterId, moveId) => this.skyHooks?.damageExternal(e, amount, casterId, moveId),
    });
    // Groups
    gen.groups.forEach((gs, i) => {
      const g: Group = {
        id: i, kind: gs.kind, speciesId: gs.speciesId, guardianSpeciesId: gs.guardianSpeciesId, guardianId: -1, memberIds: [],
        zone: gs.zone, anchor: { ...gs.anchor }, anchorTarget: { ...gs.anchor }, anchorSpeed: gs.kind === 'school' || gs.kind === 'ambientSchool' ? 0.55 + this.rng.next() * 0.35 : 0.3 + this.rng.next() * 0.2,
        radius: gs.radius, alarm: 0, threatId: -1, nextAnchorChange: 4 + this.rng.next() * 10, feedUntil: 0, nextFeedAt: GAME.FEED_PERIOD[0] * (0.3 + ((this.groups.length * 0.618) % 1) * 0.7), nextFeedCry: 0, followId: -1, objectiveId: gs.objectiveId, guardianNextPass: 15 + this.rng.next() * 20, initialSize: 0, avenging: false,
      };
      this.groups.push(g);
    });
    // Entities
    const spawnIdToEntity: number[] = [];
    gen.spawns.forEach((sp, i) => { spawnIdToEntity[i] = this.spawn(sp).id; });
    if (gen.chest && this.chest) this.chest.guardIds = gen.chest.guardSpawnIdx.map((i) => spawnIdToEntity[i]);
    gen.groups.forEach((gs, i) => { if (gs.followsSpawn !== undefined) this.groups[i].followId = spawnIdToEntity[gs.followsSpawn]; });
    for (const g of this.groups) g.initialSize = g.memberIds.length;
  }

  // ---------------------------------------------------------------------------------------------
  // Spawning
  // ---------------------------------------------------------------------------------------------

  spawn(sp: SpawnSpec): Entity {
    const s = getSpecies(sp.speciesId);
    const maxHp = this.hpOf(s.id);
    const behavior: BehaviorGroup = s.primary;
    const defaultState = (): EntityState => {
      if (sp.role === 'guardian') return 'orbit';
      if (sp.role === 'member' || sp.role === 'companion') return behavior === 'schooling' ? 'school' : 'drift';
      switch (behavior) {
        case 'predator': return 'patrol';
        case 'curious': return 'wander';
        case 'bottom': return 'rest';
        case 'defensive': return 'wander';
        case 'giant': return 'wander';
        case 'passive': return 'drift';
        default: return 'wander';
      }
    };
    const e: Entity = {
      id: this.nextId++, species: s, behavior, role: sp.role, groupId: sp.groupIndex, objectiveId: sp.objectiveId, ambient: sp.ambient,
      x: sp.pos.x, y: sp.pos.y, z: sp.pos.z, vx: 0, vy: 0, vz: 0, dx: 0, dy: 0, dz: 0,
      maxSpeed: s.speed, speedMul: 0.85 + this.rng.next() * 0.3, spdMul: 1, spdBase: 1, cdRate: 1, hunter: false, boostT: 0, wasChasing: false, phase: this.rng.next() * Math.PI * 2, scaleMul: 1,
      state: defaultState(), stateT: 0, nextThink: this.rng.next() * 0.3, lod: 0,
      hp: maxHp, maxHp, hpBarT: 0, flashT: 0, animT: 0,
      home: { ...sp.pos }, target: { x: 0, y: sp.pos.y, z: 0 }, wander: { x: this.rng.next() - 0.5, y: 0, z: this.rng.next() - 0.5 },
      targetId: -1, huntCooldown: 8 + this.rng.next() * 14, curiosityCooldown: 8 + this.rng.next() * 20, threatId: -1, threatT: 99,
      lured: false, lureOrbit: this.rng.next() * Math.PI * 2, facing: 1, zone: sp.zone, t1: behavior === 'bottom' ? 10 + this.rng.next() * 30 : 0,
      // the Lapras ferry surfaces for the first time within the first minute or so of a dive
      t2: s.id === 'lapras' ? GAME.FERRY_FIRST[0] + this.rng.next() * (GAME.FERRY_FIRST[1] - GAME.FERRY_FIRST[0])
        : s.id === 'mantine' ? 10 + this.rng.next() * 15   // the first leap comes early
        : 120 + this.rng.next() * 200,
      cs: combatStatsOf(s.id), mcd: [this.rng.next() * 2, this.rng.next() * 2],
      atkStage: 1, atkStageUntil: 0, defStage: 1, defStageUntil: 0, armor: { def: 1, spDef: 1 }, atkBonus: 0, berrySpd: 1, chestGuard: !!sp.chestGuard,
      stunT: 0, slowT: 0, blindT: 0, hotRate: 0, hotT: 0, hotAcc: 0,
      concealT: 0, concealDur: 0, veilT: 0, veilDur: 0, castFrom: -1, castAt: -1, jetT: 0, jetColor: '#7dd3fc', wingT: 0, wakeT: 0, aboardT: 0, talkT: 0, talkDelay: 0, rideK: 0, leapWith: -1, leapDelay: 0, podN: 0, hopT: 0, hopDur: 0, hopH: 0, hx: 0, hy: 0, hz: 0, hx2: 0, hy2: 0, hz2: 0, frozenT: 0, kbx: 0, kby: 0, kbz: 0, kbT: 0,
      retaliateN: 0, retaliateWindowT: 0, retaliateTarget: -1, furyT: 0, furyHp: 0, proxT: 0,
      burrow: { ambushT: 0, lungeT: 0, emergeT: 0 }, // one field, not three: see Entity.burrow
      trap: { t: 0, dur: 1, turns: 0, next: 0, dmg: 0, by: -1, cx: 0, cy: 0, cz: 0 }, // Whirlpool, likewise one field
      dive: { t: 0, dur: 1, phase: 0, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 }, // Dive, likewise
      duelWith: -1, faintT: 0, orderTarget: -1, orderMove: -1, partnerSlot: -1, isBoss: false, isShiny: false, pairBossId: -1,
      baitT: 0, shelterT: 0, exposeT: 0, orderT: 0, baitAt: 0, gulpT: 0, gulpAt: 0, gulpN: 0, dumbT: 0,
      souls: 0, respectN: 0, surgeT: 0, surgeAt: 0,
    };
    if (behavior === 'bottom') e.y = floorY(e.x, e.z) + s.size * 0.42;
    if (behavior === 'predator' || behavior === 'curious' || behavior === 'giant' || behavior === 'defensive') { e.target.x = e.x; e.target.z = e.z; }
    if (sp.shiny) {
      e.isShiny = true;
      if (behavior === 'predator' || sp.chestGuard) {
        // a shiny predator or chest guardian: twice the HP and Attack, its own sheet (PokemonLayer), its own trophy
        const m = COMBAT.PREDATOR_HUNT.SHINY_MULT;
        e.maxHp = Math.round(e.maxHp * m); e.hp = e.maxHp;
        e.cs = { ...e.cs, atk: e.cs.atk * m, spAtk: e.cs.spAtk * m };
      } else {
        // a SHINY reef wild (COMBAT.REEF_SHINY, USER REQUEST 2026-12-20): HP, Attack and armour up, twice as hard to
        // catch (catching.ts), its own trophy and party pick
        const R = COMBAT.REEF_SHINY;
        e.maxHp = Math.round(e.maxHp * R.HP_MULT); e.hp = e.maxHp;
        e.cs = { ...e.cs, atk: e.cs.atk * R.ATK_MULT, spAtk: e.cs.spAtk * R.ATK_MULT, def: e.cs.def * R.DEF_MULT, spDef: e.cs.spDef * R.DEF_MULT };
      }
    }
    if (this.elitePredators && behavior === 'predator' && sp.role !== 'partner' && !sp.boss) {
      // companion levels: every wild predator is an elite — twice the HP and Attack, twice the speed (on top of a
      // shiny lead's own doubling) — it runs the team down and must be fought
      const E = COMBAT.ELITE_PREDATORS;
      e.maxHp = Math.round(e.maxHp * E.HP); e.hp = e.maxHp;
      e.cs = { ...e.cs, atk: e.cs.atk * E.ATK, spAtk: e.cs.spAtk * E.ATK };
      e.spdBase = E.SPEED;
    }
    // every spawn carries its own two moves, rolled from the species' learnset pool (kits.ts, USER REQUEST 2026-12-20);
    // companions get theirs in addPartner (bound to the dive seed, so the brief shows them), bosses keep their signatures
    if (this.rollKits && sp.role !== 'partner' && !sp.boss && kitRollable(s)) e.kitOverride = rollKit(s.id, this.kitRng);
    const missionTarget = !!sp.objectiveId || (this.missionMinStage !== null && s.stage >= this.missionMinStage); // a mission group member, or any wild the stage-catch counts
    if (this.elitePredators && (behavior === 'predator' || missionTarget) && sp.role !== 'partner' && !sp.boss) {
      // companion levels: predators and mission Pokémon are hunters — faster, quicker on the trigger, and they
      // get a chase burst (with a bubble stream) the moment they go for the trainer or the team
      const H = COMBAT.HUNTERS;
      e.hunter = true; e.spdBase *= H.SPEED; e.cdRate = 1 / H.COOLDOWN;
    }
    // the level's own pace for the reef's hunters and explorers (COMBAT.WILD_PACE: L1/L2 predators ×1.5, curious ×1.3)
    if (sp.role !== 'partner' && !sp.boss && (behavior === 'predator' || behavior === 'curious')) {
      e.spdBase *= COMBAT.WILD_PACE[behavior][this.levelId] ?? 1;
      // phones and tablets: L1/L2 predators at half pace — the small screen needs the time (COMBAT.WILD_PACE_TOUCH, USER RULING 2026-12-21)
      if (this.touch) e.spdBase *= COMBAT.WILD_PACE_TOUCH[behavior]?.[this.levelId] ?? 1;
    }
    e.spdMul = e.spdBase;
    this.entities.push(e); this.alive.push(e); this.byId.set(e.id, e);
    if (sp.groupIndex >= 0) {
      const g = this.groups[sp.groupIndex];
      if (sp.role === 'guardian') { g.guardianId = e.id; g.avenging = false; if (s.primary === 'giant') g.followId = e.id; }
      else g.memberIds.push(e.id);
    }
    return e;
  }

  // ---------------------------------------------------------------------------------------------
  // Damage / HP
  // ---------------------------------------------------------------------------------------------

  damage(t: Entity, fraction: number, by: 'predator' | 'ball' | 'laser', sourceId: number) {
    if (t.state === 'ko' || t.state === 'caught' || t.state === 'removed') return;
    const amount = Math.max(1, Math.round(t.maxHp * fraction));
    this.applyDamage(t, amount, by, sourceId, by === 'ball' ? 'physical' : 'both'); // a ball's impact is physical
  }

  /** Absolute damage from a move (MoveSystem). */
  /** The move-dojo dummy: this entity's HP clamps at 1 — it can never be knocked out. */
  immortalId = -1;

  damageAbs(t: Entity, amount: number, sourceId: number, category: DamageCategory = 'both') {
    if (t.state === 'ko' || t.state === 'caught' || t.state === 'removed') return;
    this.applyDamage(t, amount, 'predator', sourceId, category);
    // Wild retaliation vs the attacker (design §7) — predators fight back too when wilds strike them,
    // and a sky raider's stand-in is fair game like anything else
    const src = this.byId.get(sourceId) ?? this.externalCaster(sourceId);
    const pod = this.podOf.size > 0 && (this.podOf.has(t.id) || (!!src && this.podOf.has(src.id))); // Wailord's pod never locks a duel: it screens and slams, and its own are avenged by the whale
    if (pod && src?.role === 'partner' && this.podOf.has(t.id)) this.podHurt(t, src);
    if (src?.role === 'partner' && t.role !== 'partner') this.herdHurt(t);
    if (src && (t.state as EntityState) !== 'ko' && (t.behavior !== 'giant' || sourceId <= -1000) && t.id !== this.immortalId) this.maybeRetaliate(t, sourceId); // the dojo dummy never fights back; giants answer sky raiders
    // Companions auto-defend: getting hit locks a duel with the attacker (bosses brawl, never 1v1-lock).
    // A sky raider under the reef is a duel opponent too (L3/L4): its stand-in mirrors the bird, so the
    // companion circles and fires at the bird itself until it bolts for the sky.
    if (!pod && t.role === 'partner' && src && (this.byId.has(src.id) || this.raiderUnderReef(src)) && !src.isBoss && t.duelWith === -1 && src.duelWith === -1 && (t.state as EntityState) !== 'ko') this.startDuel(t, src);
    // …and a raider that strikes a reef Pokémon right next to a companion is answered by that companion
    if (src && t.role !== 'partner' && this.raiderUnderReef(src) && src.duelWith === -1) {
      const p = this.nearestFreePartner(t.x, t.y, t.z, COMBAT.RAID_DUEL_ASSIST_R);
      if (p) this.startDuel(p, src);
    }
    // A wild that strikes a companion gets dueled right back
    if (!pod && src?.role === 'partner' && t.role !== 'partner' && t.behavior !== 'predator' && !t.isBoss && (t.state as EntityState) !== 'ko' && (t.state as EntityState) !== 'faint' && t.duelWith === -1 && src.duelWith === -1) this.startDuel(src, t);
    // Group revenge: a guardian-less group swarms any predator that attacks a member (design §7)
    if (src && src.behavior === 'predator' && t.groupId >= 0) {
      const g = this.groups[t.groupId];
      if (g.avenging) this.groupRevenge(g, t, sourceId);
    }
  }

  /** The Mantine family (lore): a Mantine, the Mantyke it leads and the Remoraid under its wings
   *  are one family. Strike any of them — predator, wild or trainer — and every one in reach turns
   *  on the attacker together. Returns the family's Mantine for `e`, or null if it has none. */
  private familyRoot(e: Entity): Entity | null {
    const ok = (m: Entity | undefined) => !!m && m.species.id === 'mantine' && m.state !== 'ko' && m.state !== 'caught' && m.state !== 'removed';
    if (ok(e)) return e;
    if (e.groupId < 0) return null;
    const g = this.groups[e.groupId];
    if (!g) return null;
    const lead = g.guardianId >= 0 ? this.byId.get(g.guardianId) : g.followId >= 0 ? this.byId.get(g.followId) : undefined;
    return ok(lead) ? lead! : null;
  }

  private familyDefend(victim: Entity, attackerId: number) {
    const root = this.familyRoot(victim);
    if (!root || (this.terrorAt >= 0 && attackerId === this.terrorId)) return; // (not against the Float Whale in its fight: the family runs with the rest)
    if (attackerId !== -2) {
      const a = this.byId.get(attackerId);
      if (!a || a.state === 'ko' || a.state === 'caught' || a.state === 'removed' || this.familyRoot(a) === root) return;  // never on itself
    }
    let n = 0;
    const leaping = root.state === 'leapRun' || root.state === 'leapAir';   // mid-leap, the family lands first
    const join = (m: Entity | undefined) => {
      if (!m || m.role === 'partner') return;
      if (m.state === 'ko' || m.state === 'caught' || m.state === 'captureAttempt' || m.state === 'faint' || m.state === 'duel' || m.state === 'retaliate') return;
      if (m.state === 'leapRun' || m.state === 'leapAir') return;              // mid-leap: it lands first
      if (leaping && (m === root || m.species.id === 'remoraid')) return;      // carried riders too
      if (len3(m.x - victim.x, m.y - victim.y, m.z - victim.z) > 40) return;
      m.state = 'retaliate'; m.stateT = 0; m.retaliateTarget = attackerId; if (attackerId <= -1000) this.enrage(m);
      m.nextThink = this.time + n * 0.15;   // a ripple, not a volley
      n++;
    };
    join(root);
    for (const g of this.groups) {
      if (g.guardianId !== root.id && g.followId !== root.id) continue;
      for (const id of g.memberIds) join(this.byId.get(id));
    }
    if (n > 0) this.events.push({ type: 'familyDefend', rootId: root.id, attackerId, count: n });
  }

  /** All members near the victim turn and cast at the attacker, staggered (capped for sanity + perf). */
  private groupRevenge(g: Group, victim: Entity, attackerId: number) {
    let casters = 0;
    this.events.push({ type: 'revenge', groupId: g.id, attackerId });
    for (const id of g.memberIds) {
      if (casters >= COMBAT.REVENGE_MAX_CASTERS) break;
      const m = this.byId.get(id);
      if (!m || m.state === 'ko' || m.state === 'caught' || m.state === 'captureAttempt' || m.state === 'retaliate') continue;
      if (len3(m.x - victim.x, m.y - victim.y, m.z - victim.z) > COMBAT.REVENGE_RADIUS) continue;
      m.state = 'retaliate'; m.stateT = 0; m.retaliateTarget = attackerId; if (attackerId <= -1000) this.enrage(m);
      m.nextThink = this.time + casters * COMBAT.REVENGE_STAGGER;
      casters++;
    }
  }

  private applyDamage(t: Entity, amount: number, by: 'predator' | 'ball' | 'laser', sourceId: number, category: DamageCategory = 'both') {
    if (t.isBoss && !this.bossesActive) return; // dormant bosses cannot be harmed — challenge them first
    if (t.shelterT > 0) return; // Tatsugiri in Dondozo's mouth: nothing reaches it
    t.hp = Math.max(t.id === this.immortalId ? 1 : 0, t.hp - amount);
    wearArmor(t, amount, category); // the defence the hit ran into wears with it (COMBAT.ARMOR)
    t.hpBarT = GAME.HEALTH_BAR_TTL;
    t.flashT = 0.35;
    // hit recoil: shoved away from whatever hurt it — pain the player can SEE
    const shover = this.byId.get(sourceId) ?? (by !== 'predator' ? this.player : null);
    if (shover && amount > 0 && t.state !== 'caught' && t.state !== 'removed') {
      const dx = t.x - shover.x, dy = t.y - shover.y, dz = t.z - shover.z;
      const d = len3(dx, dy, dz) || 1;
      const pow = (4.5 + Math.min(6, (amount / t.maxHp) * 14)) / Math.max(1, t.species.size * 0.55); // giants barely budge
      t.kbx = (dx / d) * pow; t.kby = (dy / d) * pow * 0.4; t.kbz = (dz / d) * pow;
      t.kbT = 0.25;
    }
    this.events.push({ type: 'hit', entityId: t.id, by, damage: amount });
    if (amount > 0 && t.hp > 0) this.familyDefend(t, sourceId);   // the Mantine family fights as one
    if (t.hp <= 0) {
      const src = this.byId.get(sourceId);
      // a KO by your team is a catch — straight into the roster; the chest's catch laser finishes the same way
      if ((src?.role === 'partner' || by === 'laser') && t.role !== 'partner' && !t.isBoss) { this.autoCapture(t, by === 'laser' ? 'laser' : 'partner'); return; }
      else this.knockOut(t, by === 'predator' ? sourceId : -1);
    }
    else if (by === 'predator' && t.groupId >= 0) { const g = this.groups[t.groupId]; g.alarm = 1; g.threatId = sourceId; }
  }

  /** Retaliation roll (anti-chaos window enforced). `attackerId` may be -2 for the player. */
  maybeRetaliate(t: Entity, attackerId: number) {
    // a boss runs its own AI and nothing else: the generic retaliation used to knock a predator-type boss
    // (Basculegion) out of its charge mid-lunge, so the charge timer never reset and it charged every ~7 s
    if (t.isBoss) return;
    if (this.terrorAt >= 0 && attackerId === this.terrorId) return; // nothing answers the Float Whale in its fight: the reef runs from it (FLOAT_WHALE, the Terror of the Reef)
    if (this.peaceful && attackerId === -2) return; // the menu reef never answers the camera
    if (t.state === 'ko' || t.state === 'caught' || t.state === 'removed' || t.state === 'captureAttempt' || t.state === 'retaliate' || t.state === 'faint' || t.state === 'duel' || underSand(t) || isDiving(t)) return;
    if (t.retaliateWindowT <= 0) { t.retaliateWindowT = COMBAT.RETALIATE_WINDOW; t.retaliateN = 0; }
    const vsRaider = attackerId <= -1000; // a sky Pokémon under the reef: every hit it lands draws an answer
    const vsPlayer = attackerId === -2;   // the trainer: every reef Pokémon answers, whatever its temperament
    const hostile = vsRaider || vsPlayer;
    if (!hostile && t.retaliateN >= COMBAT.RETALIATE_MAX_IN_WINDOW) return;
    const s = t.species;
    let p = vsPlayer
      ? COMBAT.RETALIATE_VS_PLAYER_BASE + s.aggression * COMBAT.RETALIATE_AGGRESSION_W
      : COMBAT.RETALIATE_VS_PREDATOR_BASE + s.aggression * COMBAT.RETALIATE_AGGRESSION_W - s.fear * COMBAT.RETALIATE_FEAR_W;
    if (vsPlayer && t.behavior === 'predator') p = COMBAT.PREDATOR_VS_PLAYER_CHANCE;
    if (this.ctx.ferry) p *= GAME.FERRY_TRUCE_MULT; // the ferry truce: the reef settles down to watch
    p = Math.min(0.9, Math.max(0.1, p));
    if (hostile) p = 1;
    if (this.rng.next() > p) return;
    t.retaliateN++;
    t.state = 'retaliate'; t.stateT = 0; t.retaliateTarget = attackerId;
    if (vsRaider) this.enrage(t);
    t.vx *= 0.3; t.vy *= 0.3; t.vz *= 0.3;
    t.nextThink = this.time; // think immediately
  }

  knockOut(t: Entity, bySourceId = -1) {
    if (t.duelWith !== -1) {
      const other = this.byId.get(t.duelWith) ?? this.externalCaster(t.duelWith); // a reef wild, or a raiding bird's stand-in
      if (t.role === 'partner') { if (other) { other.duelWith = -1; if (other.state === 'duel') { other.state = other.id <= -1000 ? 'wander' : 'flee'; other.stateT = 0; } } this.events.push({ type: 'duelEnd', partnerId: t.id, wildId: t.duelWith, reason: 'partnerDown' }); }
      else if (other?.role === 'partner') this.endDuel(other, 'gone');
      t.duelWith = -1;
    }
    t.state = 'ko'; t.stateT = 0; t.animT = 0; t.vx *= 0.2; t.vz *= 0.2; t.vy = 0;
    const by = bySourceId >= 0 ? this.byId.get(bySourceId) : undefined;
    if (t.role === 'partner') {
      this.events.push({ type: 'partnerDown', entityId: t.id, speciesId: t.species.id });
      // Last Respects: a Basculegion in the fight absorbs the fallen companion — its next attack hits harder
      if (this.bossesActive) for (const b of this.alive) {
        if (!b.isBoss || b.species.id !== 'basculegion' || b.state === 'ko' || b.state === 'caught' || b.state === 'removed') continue;
        b.respectN = Math.min(LEGION.RESPECT_MAX, b.respectN + 1);
        // a wisp too — but only RESPECT_MAX of them in the whole fight (gulpN counts them here): unlimited, every
        // downed companion bought another Wave Crash that downed the next one, and the souls never ran out
        if (b.gulpN < LEGION.RESPECT_MAX) { b.gulpN++; b.souls++; }
        b.atkStage = 1 + LEGION.RESPECT_ATK * b.respectN; b.atkStageUntil = this.time + LEGION.RESPECT_WINDOW;
        this.events.push({ type: 'bossRespects', entityId: b.id, fallen: t.species.id, stacks: b.respectN });
      }
    }
    this.events.push({ type: 'ko', entityId: t.id, speciesId: t.species.id, bySpeciesId: by?.species.id });
    if (t.isBoss) { this.events.push({ type: 'bossDefeated', entityId: t.id, speciesId: t.species.id, how: 'ko', shiny: t.isShiny }); return; }
    if (t.role !== 'partner') { this.koTimes.push(this.time); this.fallen++; } // the reef's losses: the faster they fall, the faster they come back
    const mul = this.respawnMul();
    // Predators KO'd by wild Pokémon (or companions) return to the reef after 2 minutes (less under pressure)
    if (t.behavior === 'predator' && !t.chestGuard) this.pendingRespawn.push({ at: this.time + (GAME.PREDATOR_RESPAWN_MS / 1000) * mul, speciesId: t.species.id, zone: t.zone, shiny: t.isShiny });
    // Solo wilds with no school or objective to refill them come back too (never the ferry Lapras)
    else if (t.role !== 'partner' && t.groupId < 0 && !t.objectiveId && t.species.id !== 'lapras') this.pendingRespawn.push({ at: this.time + COMBAT.KO_PRESSURE.SOLO_RESPAWN * mul, speciesId: t.species.id, zone: t.zone });
  }

  /** Begin a capture attempt: the Pokémon freezes in place while the ball shakes. */
  beginCaptureAttempt(e: Entity) {
    e.state = 'captureAttempt'; e.stateT = 0; e.vx = e.vy = e.vz = 0; e.dx = e.dy = e.dz = 0;
    // The group's guardian defends its own: catching a guarded Pokémon provokes the guardian
    if (e.role !== 'guardian' && e.groupId >= 0) {
      const g = this.groups[e.groupId];
      const guardian = g.guardianId >= 0 ? this.byId.get(g.guardianId) : undefined;
      if (guardian && guardian.state !== 'ko' && guardian.state !== 'caught' && guardian.state !== 'captureAttempt'
          && this.rng.next() < COMBAT.GUARDIAN_DEFEND_CATCH_CHANCE) {
        guardian.state = 'retaliate'; guardian.stateT = 0; guardian.retaliateTarget = -2;
        guardian.nextThink = this.time;
        g.alarm = 1; if (g.threatId < 0) g.threatId = -2;
        this.events.push({ type: 'guardianDefends', guardianId: guardian.id, speciesId: guardian.species.id });
      }
    }
  }

  /** Capture failed: the Pokémon breaks out and bolts — and may turn its moves on the trainer. */
  breakOut(e: Entity) {
    if (e.state !== 'captureAttempt') return;
    e.state = 'wander'; e.stateT = 0; // out of the ball — the retaliation roll refuses a Pokémon still "in" one
    if (this.startAmbush(e)) return; // a bottom dweller digs in and comes for the trainer under the sand (COMBAT.BOTTOM.AMBUSH)
    this.maybeRetaliate(e, -2);
    if ((e.state as EntityState) === 'retaliate') return; // stands its ground for a beat, then the AI resumes
    e.state = 'flee'; e.stateT = 0; e.threatId = -2; e.threatT = 0;
    if (e.groupId >= 0) { const g = this.groups[e.groupId]; g.alarm = Math.max(g.alarm, 0.6); g.threatId = -2; }
    // give it an immediate kick away from the player
    const dx = e.x - this.player.x, dy = e.y - this.player.y, dz = e.z - this.player.z;
    const d = len3(dx, dy, dz) || 1;
    const sp = e.species.burst;
    e.vx = (dx / d) * sp; e.vy = (dy / d) * sp * 0.5; e.vz = (dz / d) * sp;
    e.nextThink = this.time + 0.8;
  }

  /** A solo bottom dweller that just broke out of a ball digs in on the spot and tunnels at the trainer with
   *  STAT_MULT× speed and Attack (COMBAT.BOTTOM.AMBUSH); bottomThink runs the tunnel and the strike. */
  startAmbush(e: Entity): boolean {
    if (e.behavior !== 'bottom' || e.role !== 'solo' || e.isBoss || this.peaceful) return false;
    const A = COMBAT.BOTTOM.AMBUSH;
    e.state = 'ambush'; e.stateT = 0; e.targetId = -2; e.t1 = A.MAX_SECONDS;
    e.vx = e.vy = e.vz = 0; e.dx = e.dy = e.dz = 0;
    e.burrow.ambushT = A.BOOST_SECONDS;
    e.atkStage = Math.max(e.atkStage, A.STAT_MULT); e.atkStageUntil = Math.max(e.atkStageUntil, this.time + A.BOOST_SECONDS);
    this.digHole(e, 'ambush');
    e.nextThink = this.time;
    return true;
  }

  /** Open a hole under a dweller (small or big, COMBAT.BOTTOM.BURROW) and announce the dig. */
  digHole(e: Entity, phase: 'dig' | 'ambush'): Hole {
    const B = COMBAT.BOTTOM.BURROW;
    const big = this.rng.next() < B.BIG_CHANCE;
    const hole: Hole = { x: e.x, z: e.z, r: e.species.size * (big ? B.HOLE_R[1] : B.HOLE_R[0]), t: HOLE_OPEN, ambush: phase === 'ambush', by: e.id };
    this.holes.push(hole);
    if (this.holes.length > MAX_HOLES) this.holes.splice(0, this.holes.length - MAX_HOLES);
    this.events.push({ type: 'burrow', entityId: e.id, speciesId: e.species.id, phase, x: e.x, y: floorY(e.x, e.z), z: e.z, size: e.species.size });
    return hole;
  }

  /** The holes worth saving with the run: ambush holes (their remaining life, an occupied one gets the full span) and
   *  closing rest holes; one still occupied by a resting dweller is not saved — the digger will not be there on resume. */
  holeSnapshot(): Hole[] {
    const out: Hole[] = [];
    for (const h of this.holes) {
      if (h.t >= HOLE_OPEN && !h.ambush) continue;
      out.push({ x: +h.x.toFixed(2), z: +h.z.toFixed(2), r: +h.r.toFixed(2), t: h.t >= HOLE_OPEN ? COMBAT.BOTTOM.AMBUSH.HOLE_SECONDS : +h.t.toFixed(1), ambush: h.ambush, by: -1 });
    }
    return out;
  }

  restoreHoles(holes: Hole[]) { this.holes = holes.filter((h) => h.t > 0).slice(-MAX_HOLES).map((h) => ({ ...h, by: -1 })); }

  /** No Lapras ferry from here on (the finale: the scene is the trainer's celebration with their friends, USER
   *  FEEDBACK 2026-12-22). A ferry under way is called off at once — the Lapras slips back under and wanders, its
   *  riders are back in the sea — and it does not call again for the rest of this reef's life. */
  cancelFerry() {
    for (const e of this.alive) {
      if (e.species.id === 'lapras' && e.role !== 'partner') {
        e.t2 = Infinity;
        if (e.state === 'ferryRise' || e.state === 'ferry' || e.state === 'ferryVoyage' || e.state === 'ferryDisembark') { e.state = 'wander'; e.stateT = 0; e.target.y = e.home.y; }
      }
      if (e.rideK > 0 || e.aboardT > 0) { e.rideK = 0; e.aboardT = 0; e.hopT = 0; }
    }
    this.ctx.ferry = null;
  }

  /** Capture succeeded. */
  capture(e: Entity) {
    e.state = 'caught'; e.stateT = 0; e.animT = 0;
    if (e.behavior === 'predator' && !e.chestGuard) this.pendingRespawn.push({ at: this.time + GAME.PREDATOR_RESPAWN_MS / 1000, speciesId: e.species.id, zone: e.zone, shiny: e.isShiny }); // the chest guardians never return
  }

  private remove(e: Entity) {
    e.state = 'removed';
    this.byId.delete(e.id);
    const i = this.alive.indexOf(e);
    if (i >= 0) this.alive.splice(i, 1);
    if (e.groupId >= 0) {
      const g = this.groups[e.groupId];
      if (g.guardianId === e.id) { g.guardianId = -1; if (g.guardianSpeciesId) g.avenging = true; }
      const j = g.memberIds.indexOf(e.id);
      if (j >= 0) g.memberIds.splice(j, 1);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Lure
  // ---------------------------------------------------------------------------------------------

  activateLure() {
    this.lureUntil = this.time + GAME.LURE_DURATION;
    const p = this.player;
    for (const e of this.alive) {
      if (e.behavior === 'predator' || e.behavior === 'giant' || e.behavior === 'bottom' || e.role === 'partner' || e.isBoss) continue;
      if (e.state === 'ko' || e.state === 'captureAttempt') continue;
      if (len3(e.x - p.x, e.y - p.y, e.z - p.z) < GAME.LURE_RADIUS) { e.lured = true; e.nextThink = this.time; }
    }
  }
  private endLure() {
    for (const e of this.alive) e.lured = false;
    this.lureUntil = -1;
  }
  get lureRemaining(): number { return this.lureUntil < 0 ? 0 : Math.max(0, this.lureUntil - this.time); }

  // ---------------------------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------------------------

  update(dt: number, player: PlayerSnapshot, nightness: number) {
    this.playerAtSurface = player.y > -1.2;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.moves.setTime(this.time);
    Object.assign(this.player, player);
    this.nightness = nightness;
    const ctx = this.ctx;
    ctx.time = this.time; ctx.nightness = nightness; ctx.isNight = nightness > 0.55; ctx.predatorGraceOver = this.time > GAME.PREDATOR_GRACE;
    ctx.playerGraceOver = this.time > COMBAT.PREDATOR_HUNT.PLAYER_GRACE;
    // the trainer's living companions: prey for the posse and for raiders, exactly like the trainer
    ctx.partners.length = 0;
    for (const e of this.alive) if (e.role === 'partner' && e.state !== 'ko' && e.state !== 'removed' && e.state !== 'caught') ctx.partners.push(e);
    const cur = 0.3 + this.bossCurrent * 2.2;
    this.current.x = Math.cos(this.time * 0.025) * cur; this.current.z = Math.sin(this.time * 0.031) * cur;
    if (this.lureUntil >= 0 && this.time >= this.lureUntil) this.endLure();
    const luring = this.lureUntil >= 0;

    // Rebuild spatial hash with live, interactable entities
    this.hash.clear();
    for (const e of this.alive) if (e.state !== 'ko' && e.state !== 'caught' && !underSand(e) && !isDiving(e)) this.hash.insert(e); // under the sand or mid-Dive: nobody finds it
    // holes close: an open one starts its countdown the moment its digger is out of the sand (or gone for good)
    for (let i = this.holes.length - 1; i >= 0; i--) {
      const h = this.holes[i];
      if (h.t >= HOLE_OPEN) { const d = this.byId.get(h.by); if (!d || !underSand(d)) h.t = h.ambush ? COMBAT.BOTTOM.AMBUSH.HOLE_SECONDS : COMBAT.BOTTOM.BURROW.FADE; continue; }
      h.t -= dt;
      if (h.t <= 0) this.holes.splice(i, 1);
    }

    // A surfaced ferry Lapras draws the little ones to its side
    ctx.ferry = null; ctx.ferryStandoff = this.ferryStandoff;
    ctx.floes = this.floes;
    if (this.floes.length) { // who is on (or swimming to) which floe
      ctx.floeSeats.length = this.floes.length; ctx.floeSeats.fill(0);
      for (const e of this.alive) if (e.state === 'floeRest' || e.state === 'floeClimb') { const i = nearestFloe(this.floes, e.target.x, e.target.z); if (i >= 0) ctx.floeSeats[i]++; }
    }
    for (const e of this.alive) if (e.state === 'ferry' || e.state === 'ferryVoyage' || e.state === 'ferryDisembark') { ctx.ferry = e; break; }

    // Groups (~4Hz)
    this.groupThinkAcc += dt;
    if (this.groupThinkAcc >= 0.25) {
      const gdt = this.groupThinkAcc; this.groupThinkAcc = 0;
      for (const g of this.groups) {
        if (g.kind === 'pack' || (g.memberIds.length === 0 && g.guardianId < 0)) continue;
        let anyLured = false;
        if (luring) for (const id of g.memberIds) { const m = this.byId.get(id); if (m?.lured) { anyLured = true; break; } }
        groupThink(g, ctx, gdt, anyLured);
      }
    }

    this.chestAggro(dt);

    // Per-entity think (LOD throttled) + integration
    const px = player.x, py = player.y, pz = player.z;
    for (let i = this.alive.length - 1; i >= 0; i--) {
      const e = this.alive[i];
      if (!e) continue; // a boss that swallowed several of the reef this frame (the One Gulp) shortened the list under the cursor
      e.stateT += dt;
      // Timers
      if (e.hpBarT > 0) e.hpBarT -= dt;
      if (e.flashT > 0) e.flashT -= dt;
      const cdt = dt * (e.isBoss ? BOSS_ATTACK_RATE_MULT : e.cdRate); // swagger: a boss's moves come back faster; hunters (L3/L4) at 2×
      if (e.hunter) {
        // the chase burst: fires once as the hunter turns on the trainer (-2) or a companion, runs CHASE_SECONDS
        const tgt = e.state === 'retaliate' ? e.retaliateTarget : (e.state === 'approach' || e.state === 'circle' || e.state === 'rush' || e.state === 'duel') ? (e.state === 'duel' ? e.duelWith : e.targetId) : -1;
        const chasing = tgt === -2 || (tgt >= 0 && this.byId.get(tgt)?.role === 'partner');
        if (chasing && !e.wasChasing) e.boostT = COMBAT.HUNTERS.CHASE_SECONDS;
        e.wasChasing = chasing;
        if (e.boostT > 0) { e.boostT -= dt; e.wakeT = Math.max(e.wakeT, 0.7); } // bubbles boil off it while it surges
        e.spdMul = e.spdBase * (e.boostT > 0 ? COMBAT.HUNTERS.CHASE_SPEED : 1);
      } else if (e.boostT > 0 && e.isBoss && e.state === 'charging') {
        // a boss's charge keeps its tuned speed: the behaviour clip's surge on top of it more than doubled the lunge
        // (57 m/s against a 1 s telegraph)
        e.boostT -= dt; e.spdMul = e.spdBase;
      } else if (e.boostT > 0) {
        // the surge of a drawn behaviour clip (IDLE_SURGE, 2026-12-19): the renderer sets boostT to the clip's length as
        // Gyarados's / Basculegion's serpent surge starts; the fish really moves at that pace — no bubble wake (USER FEEDBACK)
        e.boostT -= dt;
        e.spdMul = e.spdBase * (e.boostT > 0 ? (IDLE_SURGE[e.species.id] ?? 1) : 1);
      }
      if (e.behavior === 'bottom') {
        // the ambush boost (COMBAT.BOTTOM.AMBUSH.STAT_MULT× speed; Attack rides atkStage), the lunge clock, the hole's fade
        if (e.burrow.ambushT > 0) e.burrow.ambushT -= dt;
        if (e.burrow.lungeT > 0) e.burrow.lungeT -= dt;
        if (e.burrow.emergeT > 0) e.burrow.emergeT -= dt;
        const boost = e.burrow.ambushT > 0 ? COMBAT.BOTTOM.AMBUSH.STAT_MULT : 1;
        e.spdMul = e.hunter ? e.spdMul * boost : e.spdBase * boost;
      }
      if (e.mcd[0] > 0) e.mcd[0] -= cdt;
      if (e.mcd[1] > 0) e.mcd[1] -= cdt;
      if (e.stunT > 0) e.stunT -= dt;
      if (e.slowT > 0) e.slowT -= dt;
      if (e.blindT > 0) e.blindT -= dt;
      if (e.concealT > 0) e.concealT -= dt;
      if (e.veilT > 0) e.veilT -= dt;
      if (e.jetT > 0) e.jetT -= dt;
      if (e.wingT > 0) e.wingT -= dt;
      if (e.wakeT > 0) e.wakeT -= dt;
      if (e.talkT > 0) e.talkT -= dt;
      if (e.talkDelay > 0) { e.talkDelay -= dt; if (e.talkDelay <= 0) e.talkT = 0.9; } // the reply lands
      if (e.aboardT > 0) e.aboardT -= dt;
      if (e.frozenT > 0) e.frozenT -= dt;
      if (e.retaliateWindowT > 0) e.retaliateWindowT -= dt;
      if (e.exposeT > 0) e.exposeT -= dt;
      if (e.orderT > 0) e.orderT -= dt;
      if (e.dumbT > 0) e.dumbT -= dt;
      if (e.furyT > 0) { e.furyT -= dt; if (e.furyT <= 0 && e.furyHp > 0) { e.maxHp -= e.furyHp; e.hp = Math.min(e.hp, e.maxHp); e.furyHp = 0; } }
      if (e.proxT > 0) e.proxT -= dt;
      else if (this.trainerTooClose(e)) { e.proxT = COMBAT.TRAINER_HOSTILITY.COOLDOWN; this.maybeRetaliate(e, -2); }
      if (e.atkStage !== 1 && this.time >= e.atkStageUntil) e.atkStage = 1;
      if (e.defStage !== 1 && this.time >= e.defStageUntil) e.defStage = 1;
      if (e.hpBarT <= 0 && (e.armor.def < 1 || e.armor.spDef < 1)) { // left alone: the armour re-hardens
        const r = COMBAT.ARMOR.REGEN_PER_SEC * dt;
        e.armor.def = Math.min(1, e.armor.def + r); e.armor.spDef = Math.min(1, e.armor.spDef + r);
      }
      if (e.hotT > 0) {
        e.hotT -= dt;
        e.hp = Math.min(e.maxHp, e.hp + e.hotRate * dt);
        // surface the regen: one green +N tick per second of the veil, remainder at the end
        e.hotAcc += e.hotRate * dt;
        if (e.hotAcc >= e.hotRate || e.hotT <= 0) {
          const amt = Math.round(e.hotAcc);
          if (amt > 0) this.events.push({ type: 'heal', targetId: e.id, amount: amt });
          e.hotAcc = 0;
        }
      }
      if (e.hp < e.maxHp && e.state !== 'ko') e.hp = Math.min(e.maxHp, e.hp + e.maxHp * GAME.HP_REGEN_PER_SEC * dt);

      if (e.state === 'faint') {
        e.faintT -= dt;
        e.animT += dt;
        e.y -= dt * 0.25; e.vx *= 0.96; e.vz *= 0.96; e.x += e.vx * dt; e.z += e.vz * dt;
        const fy = floorY(e.x, e.z) + e.species.size * 0.4;
        if (e.y < fy) e.y = fy;
        e.hpBarT = 1; // keep the bar visible while catchable
        if (e.faintT <= 0) {
          e.state = 'flee'; e.stateT = 0; e.hp = Math.max(1, Math.round(e.maxHp * COMBAT.FAINT_RECOVER_HP_FRAC));
          e.threatId = -2; e.threatT = 0; e.nextThink = this.time;
          this.events.push({ type: 'recovered', entityId: e.id, speciesId: e.species.id });
        }
        continue;
      }
      if (e.state === 'ko') {
        e.animT += dt; e.y -= dt * 0.35; e.vx *= 0.97; e.vz *= 0.97; e.x += e.vx * dt; e.z += e.vz * dt;
        // the festival's slabs are solid for a sinking body too: it slips under one, never through it (2026-12-19, once the
        // seven new FAINT choreographies kept bodies up to 3 s — long enough for a drifting corpse to cross a floe)
        if (this.floes.length && !e.species.skyOnly) { const fix = floeSolid(this.floes, e.x, e.y, e.z, e.species.size * 0.35); if (fix) { e.x = fix.x; e.y = fix.y; e.z = fix.z; } }
        if (e.animT > faintSeconds(e.species.id)) this.remove(e); // a species with a FAINT choreography keeps its body a little longer
        continue;
      }
      if (e.state === 'caught') { e.animT += dt; if (e.animT > 0.5) this.remove(e); continue; }
      if (e.state === 'captureAttempt') { e.vx = e.vy = e.vz = 0; continue; }
      if (isDiving(e)) { e.vx = e.vy = e.vz = 0; continue; } // mid-Dive (DIVE): the MoveSystem owns its position until it bursts out
      if (e.whale && this.bossesActive) { this.terrorId = e.id; this.terrorAt = this.time; } // the reef runs from a fighting Float Whale (whaleFear)
      if (e.whale && this.bossesActive && this.whaleScripted(e, dt)) continue; // Wailord in the air, on a Bounce, sounding or rising (FLOAT_WHALE): the arc owns its position
      if (e.trap.t > 0) this.tickTrap(e, dt); // whirled: the funnel owns its position (it is stunned for the spell, so the stun branch keeps it there)
      if (e.stunT > 0) { e.vx *= 0.9; e.vy *= 0.9; e.vz *= 0.9; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; continue; }
      // Kyogre's Primal Reversion (PRIMAL) runs every frame, not at the think rate: the trigger lands on the tick it drops
      // under half, the telegraph is timed in real seconds, and the body holds fast while it gathers
      if (e.primal && this.bossesActive && this.primalTick(e, dt)) { e.vx *= 0.8; e.vy *= 0.8; e.vz *= 0.8; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; continue; }

      const d = len3(e.x - px, e.y - py, e.z - pz);
      e.lod = d < GAME.AI_NEAR_DIST ? 0 : d < GAME.AI_MID_DIST ? 1 : 2;
      if (e.whale && this.bossesActive) this.whaleTick(e, dt); // the Float Whale fights every frame, wherever the trainer is: its timings are in real seconds
      else if (this.time >= e.nextThink) {
        const interval = e.lod === 0 ? 1 / GAME.AI_NEAR_HZ : e.lod === 1 ? 1 / GAME.AI_MID_HZ : 1 / GAME.AI_FAR_HZ;
        const tdt = Math.max(interval, this.time - (e.nextThink - interval));
        this.think(e, Math.min(tdt, 1.0));
        e.nextThink = this.time + interval * (0.9 + this.rng.next() * 0.2);
      }
      this.integrate(e, dt);
    }

    this.moves.update(dt);
    this.tickVortices(dt, !!player.trapped);
    if (this.shocks.length) this.tickShocks(dt);

    // Housekeeping (~every 5s)
    this.reinforceAcc += dt;
    if (this.reinforceAcc > 5) { this.reinforceAcc = 0; this.checkReinforcements(); }
    this.processRespawns();
    this.processReinforcements();
    this.enforcePosse(); // every frame: a hunter that breaks off is replaced before anyone notices
  }

  /** Keep the level's quota of predators on the trainer's trail (COMBAT.PREDATOR_HUNT.HUNTERS_MIN). */
  private enforcePosse() {
    if (this.hunterQuota <= 0 || this.ctx.player.huntable !== true || !this.ctx.playerGraceOver) return;
    const H = COMBAT.PREDATOR_HUNT;
    const p = this.player;
    // the prey is the TEAM: the trainer and every living companion (companion levels) — the posse grows by
    // TEAM_EXTRA_PER_COMPANION per companion and is spread so nobody on the team is left alone
    const partners = this.ctx.partners;
    const quota = this.hunterQuota + partners.length * H.TEAM_EXTRA_PER_COMPANION;
    const isHunter = (e: Entity) => e.behavior === 'predator' && e.role === 'solo';
    const chasing = (e: Entity) => e.state === 'approach' || e.state === 'circle' || e.state === 'rush';
    /** -2 trainer, a companion's id, or -1 if this hunter is not on the team. */
    const teamTarget = (e: Entity): number => {
      if ((e.targetId === -2 && chasing(e)) || (e.state === 'retaliate' && e.retaliateTarget === -2)) return -2;
      if (e.targetId >= 0 && chasing(e)) { const t = this.byId.get(e.targetId); if (t?.role === 'partner') return t.id; }
      return -1;
    };
    const load = new Map<number, number>([[-2, 0]]);
    for (const pt of partners) load.set(pt.id, 0);
    let hunting = 0;
    for (const e of this.alive) { if (!isHunter(e)) continue; const t = teamTarget(e); if (t !== -1 && load.has(t)) { load.set(t, load.get(t)! + 1); hunting++; } }
    if (hunting >= quota) return;
    // conscripts: idle roamers first, then ones busy with fish — nearest first, within reach
    const cands = this.alive.filter((e) => isHunter(e) && teamTarget(e) === -1 && e.state !== 'ko' && e.state !== 'caught' && e.state !== 'captureAttempt' && e.state !== 'faint' && e.state !== 'duel' && e.state !== 'retaliate' && e.stunT <= 0);
    const rank = (e: Entity) => (e.state === 'patrol' || e.state === 'retreat' ? 0 : 1000) + len3(e.x - p.x, e.y - p.y, e.z - p.z);
    cands.sort((a, b) => rank(a) - rank(b));
    for (const e of cands) {
      if (hunting >= quota) break;
      // the least-hunted member of the team gets this one (the trainer on a tie)
      let pick = -2, least = load.get(-2)!;
      for (const [id, n] of load) if (n < least) { least = n; pick = id; }
      if (e.targetId >= 0) this.events.push({ type: 'huntEnd', predatorId: e.id });
      e.targetId = pick; e.state = 'approach'; e.stateT = 0; e.huntCooldown = 0; e.nextThink = this.time;
      this.events.push({ type: 'huntStart', predatorId: e.id, targetId: pick });
      load.set(pick, least + 1);
      hunting++;
    }
  }

  private think(e: Entity, dt: number) {
    if (this.terrorAt >= 0 && this.whaleFear(e)) return; // a Float Whale is fighting close by: it runs (FLOAT_WHALE, the Terror of the Reef)
    if (e.state === 'retaliate') { this.retaliateThink(e, dt); return; }
    if (e.state === 'flee' && e.groupId < 0 && e.behavior !== 'defensive' && e.behavior !== 'passive') {
      // generic post-breakout flee for solos
      if (e.stateT < 3) { e.dx = e.vx; e.dy = e.vy; e.dz = e.vz; e.maxSpeed = e.species.burst; return; }
      e.state = e.behavior === 'predator' ? 'patrol' : e.behavior === 'curious' ? 'wander' : e.behavior === 'bottom' ? 'retreat' : 'wander';
      e.stateT = 0;
    }
    // ferry riders: amphibious little ones near a surfaced Lapras clamber onto its shell
    if (this.ctx.ferry && e.species.amphibious && ferryRiderThink(e, this.ctx)) return;
    // the ice crew hauls out on the festival's floes now and then (floeThink drives the climb and the rest) — and a sitter
    // under a sky raid answers from the deck with its moves before the sit is driven
    if (e.state === 'floeRest' && e.retaliateTarget <= -1000) this.deckFight(e);
    if (this.ctx.floes.length && floeThink(e, this.ctx, dt)) return;
    if (e.isBoss) { this.bossThink(e, dt); return; }
    if (this.podOf.size && this.podOf.has(e.id) && this.podThink(e)) return; // a Wailmer of Wailord's pod (FLOAT_WHALE)
    if (e.role === 'partner') { this.partnerThink(e, dt); return; }
    if (e.state === 'duel') { this.duelWildThink(e, dt); return; }
    if (e.role === 'guardian' && e.groupId >= 0) {
      if (e.species.primary === 'giant') { giantThink(e, this.ctx, dt); return; } // Mantine glides; Mantyke trail behind it
      guardianThink(e, this.groups[e.groupId], this.ctx, dt); return;
    }
    if ((e.role === 'member' || e.role === 'companion') && e.groupId >= 0) { memberThink(e, this.groups[e.groupId], this.ctx, dt); return; }
    switch (e.behavior) {
      case 'predator': predatorThink(e, this.ctx, dt); break;
      case 'curious': curiousThink(e, this.ctx, dt); break;
      case 'bottom': bottomThink(e, this.ctx, dt); break;
      case 'defensive': defensiveThink(e, this.ctx, dt); break;
      case 'giant': giantThink(e, this.ctx, dt); break;
      case 'passive': soloDrifterThink(e, this.ctx, dt); break;
      default: curiousThink(e, this.ctx, dt);
    }
  }

  /** Tanks shell up and healers mend the team: cast a supportive utility when it's needed. */
  private partnerSupportCast(e: Entity): boolean {
    const kit = kitOf(e);
    for (const slot of [0, 1] as const) {
      const m = kit[slot];
      if (!isSupportive(m) || !this.moves.ready(e, slot)) continue;
      if (m.selfTarget) {
        if (e.hp < e.maxHp * 0.65) return this.moves.cast(e, slot, { kind: 'entity', id: e.id });
      } else if (m.effect?.type === 'heal') {
        // Heal Pulse: mend the most-hurt teammate in range (or itself)
        let best: Entity | null = e.hp < e.maxHp * 0.65 ? e : null;
        for (const o of this.alive) {
          if (o.role !== 'partner' || o === e || o.state === 'ko') continue;
          if (o.hp / o.maxHp >= 0.65) continue;
          if (len3(o.x - e.x, o.y - e.y, o.z - e.z) > effectiveRange(e, m) + 2) continue;
          if (!best || o.hp / o.maxHp < best.hp / best.maxHp) best = o;
        }
        if (best) return this.moves.cast(e, slot, { kind: 'entity', id: best.id });
      }
    }
    return false;
  }

  /** Companion AI: formation follow, commanded casts, duel auto-fighting, auto-defense. */
  private partnerThink(e: Entity, dt: number) {
    const p = this.player;
    // Duel: orbit the opponent and exchange moves automatically
    if (e.duelWith !== -1) {
      const w = this.byId.get(e.duelWith) ?? this.externalCaster(e.duelWith); // a reef wild, or a raiding bird's stand-in
      if (!w || w.state === 'removed' || w.state === 'caught' || w.state === 'ko') { this.endDuel(e, 'gone'); return; }
      const d = len3(w.x - e.x, w.y - e.y, w.z - e.z);
      if (d > COMBAT.DUEL_BREAK_DIST) { this.endDuel(e, 'separated'); return; }
      this.orbitOpponent(e, w, dt);
      if (!this.partnerSupportCast(e)) {
        const slot = this.moves.pickMove(e, d, false, true);
        if (slot !== -1) this.moves.cast(e, slot, { kind: 'entity', id: w.id });
      }
      return;
    }
    // Commanded cast: chase the ordered target until the move is in range
    if (e.orderTarget !== -1 && e.orderMove !== -1) {
      const t = this.byId.get(e.orderTarget) ?? this.externalCaster(e.orderTarget); // a reef wild, or a bird's stand-in the trainer pointed at
      if (!t || t.state === 'removed' || t.state === 'caught' || t.state === 'ko' || t.state === 'captureAttempt' || t.shelterT > 0) { e.orderTarget = -1; e.orderMove = -1; }
      else {
        const kit = kitOf(e);
        const move = kit[e.orderMove];
        const d = len3(t.x - e.x, t.y - e.y, t.z - e.z);
        const air = e.orderTarget <= -1000 ? SKY.COMPANION_AIR_REACH_BONUS : 0; // moves carry further into open air
        if (d <= effectiveRange(e, move) + air + e.species.size * 0.5) {
          if (this.moves.cast(e, e.orderMove, { kind: 'entity', id: t.id })) { e.orderTarget = -1; e.orderMove = -1; }
        } else {
          // a flyer dives after its target like any companion: the reef is its hunting ground too
          const k = e.species.burst * e.berrySpd / (d || 1);
          e.dx = (t.x - e.x) * k; e.dy = (t.y - e.y) * k; e.dz = (t.z - e.z) * k;
          e.maxSpeed = e.species.burst * e.berrySpd;
          return;
        }
      }
    }
    // Keep the team healthy even out of combat
    if ((e.hp < e.maxHp || this.alive.some((o) => o.role === 'partner' && o !== e && o.hp < o.maxHp * 0.65)) && this.rng.next() < 0.3) this.partnerSupportCast(e);
    // Formation follow: out in FRONT of the trainer, flanking the crosshair so they're always visible
    const side = e.partnerSlot === 0 ? -1 : 1;
    const cy = Math.cos(this.playerYaw), sy = Math.sin(this.playerYaw);
    const rx = cy, rz = -sy;             // camera right
    const fx = -sy, fz = -cy;            // camera forward
    // a flyer dives with its trainer and holds the same formation under the water; with the trainer up at the
    // surface it flies a little further ahead, low over the swell (drawn at flock scale), where it keeps fighting
    const flying = e.species.skyOnly && this.playerAtSurface;
    const ahead = flying ? 5.0 : 3.2, flank = flying ? 2.4 : 1.9;
    const tx = p.x + fx * ahead + rx * side * flank;
    const tz = p.z + fz * ahead + rz * side * flank;
    const ty = flying
      ? GAME.SURFACE_Y + 0.9 + skyPartnerScale(e.species.size) * 0.5 + Math.sin(this.time * 1.1 + e.phase * 6) * 0.2   // hovering low over the swell
      : this.playerAtSurface
      ? e.species.size * 0.22 + Math.sin(this.time * 1.4 + e.phase * 6) * 0.1  // riding the swell beside you
      : p.y - 0.55 + Math.sin(this.time * 1.4 + e.phase * 6) * 0.15;
    const d = len3(tx - e.x, ty - e.y, tz - e.z);
    if (d > 35) { // fell too far behind (sprinting trainer) — return to their side in a swirl of bubbles
      e.x = tx; e.y = ty; e.z = tz; e.vx = e.vy = e.vz = 0;
      return;
    }
    const speed = (d > 20 ? e.species.burst * 1.4 : d > 6 ? e.species.burst : e.species.speed * Math.min(1.6, 0.4 + d * 0.4)) * e.berrySpd; // Salac Berry: a faster companion
    const k = speed / (d || 1);
    e.dx = (tx - e.x) * k; e.dy = (ty - e.y) * k; e.dz = (tz - e.z) * k;
    e.maxSpeed = speed;
    void dt;
  }

  /** Wild side of a duel: circle the partner and fight back on its own cooldowns. */
  private duelWildThink(e: Entity, dt: number) {
    const partner = this.byId.get(e.duelWith);
    if (!partner || partner.state === 'removed' || partner.state === 'ko') { e.duelWith = -1; e.state = 'flee'; e.stateT = 0; return; }
    const d = len3(partner.x - e.x, partner.y - e.y, partner.z - e.z);
    if (d > COMBAT.DUEL_BREAK_DIST) { this.endDuel(partner, 'separated'); return; }
    // flee roll when badly hurt
    if (e.hp < e.maxHp * COMBAT.DUEL_FLEE_HP_FRAC && this.rng.next() < COMBAT.DUEL_FLEE_CHANCE * dt * 2) { this.endDuel(partner, 'fled'); return; }
    this.orbitOpponent(e, partner, dt);
    const slot = this.moves.pickMove(e, d, e.hp < e.maxHp * 0.5);
    if (slot !== -1) this.moves.cast(e, slot, { kind: 'entity', id: partner.id });
  }

  /** Shared duel movement: circle the opponent at 3–5 m with a little vertical life. */
  private orbitOpponent(e: Entity, o: Entity, dt: number) {
    e.lureOrbit += dt * (0.5 + e.cs.speed / 300);
    const r = COMBAT.DUEL_ORBIT_MIN + (e.id % 3) * ((COMBAT.DUEL_ORBIT_MAX - COMBAT.DUEL_ORBIT_MIN) / 2);
    const tx = o.x + Math.cos(e.lureOrbit) * r;
    const ty = o.y + Math.sin(this.time * 0.9 + e.phase * 4) * 0.8;
    const tz = o.z + Math.sin(e.lureOrbit) * r;
    const d = len3(tx - e.x, ty - e.y, tz - e.z) || 1;
    const speed = e.species.speed * 1.3 * e.berrySpd;
    e.dx = (tx - e.x) / d * speed; e.dy = (ty - e.y) / d * speed; e.dz = (tz - e.z) / d * speed;
    e.maxSpeed = speed;
  }

  /** Fury: fighting a sky raider, a reef Pokémon gets +50% Attack and HP for the fight (COMBAT.FURY). */
  enrage(e: Entity) {
    const F = COMBAT.FURY;
    if (e.furyHp <= 0) {
      const bonus = Math.round(e.maxHp * (F.HP_MULT - 1));
      e.maxHp += bonus; e.hp += bonus; e.furyHp = bonus;
      this.events.push({ type: 'fury', entityId: e.id, speciesId: e.species.id });
    }
    e.furyT = F.DURATION;
    e.atkStage = Math.max(e.atkStage, F.ATK_MULT); e.atkStageUntil = Math.max(e.atkStageUntil, this.time + F.DURATION);
  }

  /** The trainer has come close: a wild answers (any behaviour), unless it is busy with something that
   *  must not break — a ferry, a ride, a leap, a lure, a feed, the nurse's rounds, a capture, a duel. */
  private trainerTooClose(e: Entity): boolean {
    if (e.role === 'partner' || e.isBoss || e.id === this.immortalId || e.lured || e.rideK > 0 || e.aboardT > 0 || e.leapWith >= 0) return false;
    const st = e.state;
    // a predator already on the trainer's trail keeps hunting — a retaliation would only break its hunt
    if (e.behavior === 'predator' && e.targetId === -2 && (st === 'approach' || st === 'circle' || st === 'rush')) return false;
    if (e.behavior === 'bottom' && (underSand(e) || (st === 'rush' && e.targetId === -2))) return false; // digging, tunnelling or already lunging at the trainer
    if (st === 'ko' || st === 'caught' || st === 'captureAttempt' || st === 'retaliate' || st === 'duel' || st === 'faint' || st === 'removed'
      || st === 'feed' || st === 'lured' || st === 'support' || st === 'ferryRise' || st === 'ferry' || st === 'ferryVoyage' || st === 'ferryDisembark' || st === 'leapRun' || st === 'leapAir') return false;
    const p = this.player;
    return len3(p.x - e.x, p.y - e.y, p.z - e.z) < COMBAT.TRAINER_HOSTILITY.PROXIMITY_R + e.species.size * 0.5;
  }

  /** The chest's guardians still standing (caught or KO'd ones are gone for good). */
  chestGuardiansAlive(): number {
    if (!this.chest) return 0;
    let n = 0;
    for (const id of this.chest.guardIds) { const g = this.byId.get(id); if (g && g.state !== 'ko' && g.state !== 'caught' && g.state !== 'removed') n++; }
    return n;
  }

  /** The treasure chest's defence (src/data/chest.ts). guard: its guardians answer anyone inside AGGRO_R,
   *  re-armed every tick so the fight lasts as long as the trainer stays (retaliateThink lunges, casts and
   *  leashes them back to the chest). swarm: the guardians are gone — every wild within SWARM_R of the chest
   *  turns on a trainer within SWARM_TRIGGER_R, a staggered ripple every SWARM_PERIOD. off: looted. */
  private chestAggro(dt: number) {
    const c = this.chest;
    if (!c || this.chestMode === 'off' || this.peaceful) return;
    this.chestAcc += dt;
    if (this.chestAcc < 0.5) return;
    const tick = this.chestAcc; this.chestAcc = 0;
    const p = this.player;
    const d = len3(p.x - c.x, p.y - c.y, p.z - c.z);
    if (this.chestMode === 'guard') {
      if (d > CHEST.AGGRO_R) return;
      for (const id of c.guardIds) {
        const g = this.byId.get(id);
        if (!g || g.lured) continue;
        const st = g.state;
        if (st === 'retaliate' || st === 'captureAttempt' || st === 'ko' || st === 'caught' || st === 'removed' || st === 'duel') continue;
        g.state = 'retaliate'; g.stateT = 0; g.retaliateTarget = -2; g.nextThink = this.time;
      }
      return;
    }
    this.swarmAcc += tick;
    if (d > CHEST.SWARM_TRIGGER_R || this.swarmAcc < CHEST.SWARM_PERIOD) return;
    this.swarmAcc = 0;
    let n = 0;
    const R2 = CHEST.SWARM_R * CHEST.SWARM_R;
    this.hash.query(c.x, c.y, c.z, CHEST.SWARM_R, (m, d2) => {
      if (d2 > R2 || m.role === 'partner' || m.isBoss || m === this.ctx.ferry || m.id === this.immortalId || m.lured || m.rideK > 0 || m.aboardT > 0 || m.leapWith >= 0) return;
      const st = m.state;
      if (st === 'ko' || st === 'caught' || st === 'captureAttempt' || st === 'removed' || st === 'retaliate' || st === 'duel' || st === 'faint'
        || st === 'leapRun' || st === 'leapAir' || st === 'ferryRise' || st === 'ferry' || st === 'ferryVoyage' || st === 'ferryDisembark') return;
      m.state = 'retaliate'; m.stateT = 0; m.retaliateTarget = -2; m.nextThink = this.time + n * CHEST.SWARM_STAGGER;
      m.vx *= 0.3; m.vy *= 0.3; m.vz *= 0.3;
      n++;
    });
    if (n > 0) this.events.push({ type: 'chestSwarm', count: n });
  }

  /** How far the reef's recent losses have pushed it: 0 calm … 1 under siege (COMBAT.KO_PRESSURE). */
  get koPressure(): number {
    const K = COMBAT.KO_PRESSURE;
    while (this.koTimes.length && this.koTimes[0] < this.time - K.WINDOW) this.koTimes.shift();
    return Math.min(1, this.koTimes.length / K.REF);
  }
  /** Respawn/reinforcement delays shrink with pressure: ×1 calm, ×(1 − MAX_CUT) under siege. */
  private respawnMul(): number { return 1 - COMBAT.KO_PRESSURE.MAX_CUT * this.koPressure; }

  /** Face the attacker, fire the best ready move, then resume normal behavior (design §7). */
  /** Reef Festival: a floe sitter under a sky raid fights back from the deck with its moves. GameSession.handleFloeStrike
   *  points it (and the slab's other sitters) at the raider's SkyCombat stand-in for RAID.FIGHT_S after each strike; it holds
   *  its seat and fires — it never slides off to chase — and the rest stretches so it does not slip away mid-fight. */
  private deckFight(e: Entity) {
    const tgt = e.retaliateTarget;
    const a = this.externalCaster(tgt);
    if (!a || a.state === 'removed' || e.stateT > e.t2) { e.retaliateTarget = -1; return; }
    e.t1 = Math.max(e.t1, e.stateT + 3);
    const d = len3(a.x - e.x, a.y - e.y, a.z - e.z);
    e.facing = a.x < e.x ? -1 : 1;
    const slot = this.moves.pickMove(e, d, false, true);
    if (slot !== -1) this.ctx.cast(e, slot, { kind: 'entity', id: tgt });
  }

  private retaliateThink(e: Entity, dt: number) {
    const tgt = e.retaliateTarget;
    const vsRaider = tgt <= -1000; // vs a sky raider it keeps fighting until the window closes, not one cast
    const pos: Vec3 | null = tgt === -2 ? this.player : (() => { const a = this.byId.get(tgt) ?? this.externalCaster(tgt); return a && a.state !== 'ko' && a.state !== 'removed' && a.state !== 'caught' ? a : null; })();
    const guardian = e.role === 'guardian' && e.groupId >= 0;
    const g0 = guardian ? this.groups[e.groupId] : undefined;
    const leashed = !!g0 && Math.hypot(e.x - g0.anchor.x, e.z - g0.anchor.z) > g0.radius + GAME.GUARDIAN_LEASH; // a guardian never chases past its leash
    const defending = guardian && tgt === -2; // a guardian answering the trainer: a real fight, then home
    if (!pos || leashed || e.stateT > (vsRaider ? COMBAT.FURY.FIGHT_DURATION : defending ? COMBAT.GUARDIAN_DEFEND_DURATION : 3.5)) {
      e.state = guardian ? 'orbit' : e.behavior === 'predator' ? 'patrol' : e.groupId >= 0 ? 'scatter' : 'flee';
      e.stateT = 0; e.threatId = tgt; e.threatT = 0;
      // the school takes the alarm — except a guardian's own answer to the trainer, which is the guardian's
      // business: the school holds, and the guardian stays with it
      if (e.groupId >= 0 && !(guardian && tgt === -2)) { const g = this.groups[e.groupId]; g.alarm = 1; if (g.threatId < 0) g.threatId = tgt; }
      return;
    }
    const d = len3(pos.x - e.x, pos.y - e.y, pos.z - e.z);
    const vsPlayer = tgt === -2; // stat drops mean nothing to a trainer — use damage moves only
    const kit = kitOf(e).filter((m) => !vsPlayer || m.kind === 'damage');
    const reach = Math.max(...kit.map((m) => effectiveRange(e, m)));
    // a defending guardian LUNGES: it closes to a body length or two, not to move range — and fires on the way
    const closeTo = defending ? Math.min(reach * 0.85, 3.5 + e.species.size * 0.5) : reach * 0.85;
    if (d > closeTo) {
      // close the distance first — an avenging school visibly surges at its attacker
      const k = e.species.burst * 0.75 / (d || 1);
      e.dx = (pos.x - e.x) * k; e.dy = (pos.y - e.y) * k * 0.7; e.dz = (pos.z - e.z) * k;
      e.maxSpeed = e.species.burst * 0.75;
      if (defending && d <= reach && e.stateT > 0.3) { const slot = this.moves.pickMove(e, d, false, true); if (slot !== -1) this.ctx.cast(e, slot, { kind: 'player' }); }
    } else {
      // in range: hold, face, cast
      e.dx = (pos.x - e.x) * 0.15; e.dy = (pos.y - e.y) * 0.1; e.dz = (pos.z - e.z) * 0.15;
      e.maxSpeed = e.species.speed * 0.5;
      if (e.stateT > 0.3) {
        const slot = this.moves.pickMove(e, d, false, vsPlayer);
        if (slot !== -1) {
          // through the sim context so a predator's retaliation shares the reef-wide gap at the trainer
          if (this.ctx.cast(e, slot, tgt === -2 ? { kind: 'player' } : { kind: 'entity', id: tgt }) && !vsRaider && !defending) e.stateT = 10; // resolved on next think via the timeout branch
        }
      }
    }
    void dt;
  }

  private integrate(e: Entity, dt: number) {
    // Remoraid riding a leaping Mantine: carried through the run-up and the arc, hard-attached to
    // its wing slot (the giant integrates first — it was spawned first — so the slot is current)
    if (e.species.id === 'remoraid' && e.groupId >= 0) {
      const g = this.groups[e.groupId];
      const L = g && g.followId >= 0 ? this.byId.get(g.followId) : undefined;
      // (a frightened rider may let go during the run-up; nobody lets go in mid-air)
      const calm = e.state !== 'scatter' && e.state !== 'retaliate' && e.state !== 'flee' && e.state !== 'lured';
      if (L && L.species.id === 'mantine' && (L.state === 'leapAir' || (L.state === 'leapRun' && calm))) {
        wingSlotOf(L, e, tmpSeat);
        e.x = tmpSeat.x; e.y = tmpSeat.y; e.z = tmpSeat.z;
        e.vx = e.dx = L.vx; e.vy = e.dy = L.vy; e.vz = e.dz = L.vz;
        e.aboardT = 0.5; e.wakeT = Math.max(e.wakeT, L.wakeT);
        return;   // fully scripted this frame — no clamps, no drift
      }
    }
    // Tatsugiri sheltering in Dondozo's mouth: carried inside it every frame (the big fish integrates first);
    // and when Dondozo charges, the commander rides the lunge on its back rather than being left behind
    if (e.pairBossId >= 0 && (e.shelterT > 0 || e.baitT <= 0)) {
      const D = this.byId.get(e.pairBossId);
      if (D && D.state !== 'ko' && D.state !== 'removed' && D.state !== 'caught' && (e.shelterT > 0 || D.state === 'charging')) {
        if (e.shelterT > 0) { const m = this.mouthOf(D, this.player, this.tmpMouth); e.x = m.x; e.y = m.y; e.z = m.z; }
        else { e.x = D.x; e.y = D.y + D.species.size * 0.45; e.z = D.z; }
        e.vx = e.dx = D.vx; e.vy = e.dy = D.vy; e.vz = e.dz = D.vz;
        return;
      }
    }
    // Upstream Surge: a companion in the lane is carried back down the current every frame (its formation
    // steering would shrug off a mere shove) — unless it is braced behind rock, or its trainer is, close by
    if (e.role === 'partner' && this.surge && this.time <= this.surge.until && this.inSurgeLane(e.x, e.y, e.z)) {
      const sg = this.surge, pl = this.player;
      const braced = this.bracedAgainstSurge(e.x, e.y, e.z) || (len3(pl.x - e.x, pl.y - e.y, pl.z - e.z) < 8 && this.bracedAgainstSurge(pl.x, pl.y, pl.z));
      if (!braced) { e.x += sg.dx * LEGION.SURGE_PARTNER_PUSH * dt; e.z += sg.dz * LEGION.SURGE_PARTNER_PUSH * dt; }
    }
    const leaping = e.state === 'leapAir';
    const agility = e.whale && this.bossesActive ? FLOAT_WHALE.AGILITY : this.podOf.size && this.podOf.has(e.id) ? 1 : e.behavior === 'giant' ? 0.22 : e.behavior === 'bottom' ? 0.7 : e.state === 'rush' || e.state === 'scatter' || e.state === 'flee' ? 1.6 : 1.0;
    const k = Math.min(1, agility * 3.2 * dt);
    // Nanab Berry: the wild reef swims at a fraction of its pace — the steering target AND the cap scale,
    // so a cruiser under its cap slows too (companions and the ferry Lapras keep their stride)
    const wm = (e.role !== 'partner' && this.ctx.ferry !== e ? this.wildSpeedMul : 1) * e.spdMul; // …and an elite predator's own pace
    if (!leaping) { e.vx += (e.dx * wm - e.vx) * k; e.vy += (e.dy * wm - e.vy) * k; e.vz += (e.dz * wm - e.vz) * k; }
    else e.vy -= GAME.MANTINE_LEAP.GRAVITY * dt;   // ballistic: gravity only, forward speed carried
    const sp = len3(e.vx, e.vy, e.vz);
    const lim = Math.max(e.maxSpeed, 0.2) * 1.1 * (e.slowT > 0 ? 0.6 : 1) * wm;
    if (sp > lim && !leaping) { const f = lim / sp; e.vx *= f; e.vy *= f; e.vz *= f; }
    // wind-up brace: a caster mid-charge digs in and holds its spot, so the rear-back
    // (and the aqua cannon building around a dash user) plays out in place, not mid-glide
    if (e.castFrom >= 0 && e.castAt > this.time && !(e.whale && this.bossesActive)) { e.vx *= 0.88; e.vy *= 0.88; e.vz *= 0.88; } // (the Float Whale casts on the move)
    // Aqua Jet family: while the water comet wraps the body the ram is REAL — the jet IS
    // the movement, carried at full speed through the target (the cruise clamp above
    // would otherwise kill the surge the same frame it fires)
    if (e.jetT > 0 || e.wingT > 0) {
      const ram = Math.max(e.species.burst * 2.0, 11);
      const jv = len3(e.vx, e.vy, e.vz) || 1e-4;
      e.vx *= ram / jv; e.vy *= ram / jv; e.vz *= ram / jv;
    }
    // hit recoil: a direct shove outside the cruise clamp, decaying in a blink
    if (e.kbT > 0) {
      e.kbT -= dt;
      e.x += e.kbx * dt; e.y += e.kby * dt; e.z += e.kbz * dt;
      const kk = Math.max(0, 1 - dt * 5);
      e.kbx *= kk; e.kby *= kk; e.kbz *= kk;
    }
    if (this.bossCurrent > 0 && !e.isBoss) {
      // boss-event surge tosses the whole reef around
      const k = this.bossCurrent * dt;
      e.vx += Math.cos(this.time * 0.5 + e.y * 0.13 + e.phase) * 2.2 * k;
      e.vy += Math.sin(this.time * 0.7 + e.x * 0.05) * 0.9 * k;
      e.vz += Math.sin(this.time * 0.45 + e.phase * 2.0) * 2.2 * k;
    }
    // ferry hop: a scripted arc — from the waterline onto the shell (rideK 2, landing on the LIVE
    // seat so a drifting hull is still met) or off the shell into the sea (rideK 4, fixed splashdown)
    if (e.hopT > 0) {
      e.hopT -= dt;
      const k = 1 - Math.max(0, e.hopT) / Math.max(0.01, e.hopDur);
      let tx = e.hx2, ty = e.hy2, tz = e.hz2;
      if (e.rideK === 2 && this.ctx.ferry) { seatOf(this.ctx.ferry, e, tmpSeat); tx = tmpSeat.x; ty = tmpSeat.y; tz = tmpSeat.z; }
      const arc = Math.sin(k * Math.PI) * e.hopH;
      e.x = e.hx + (tx - e.hx) * k; e.y = e.hy + (ty - e.hy) * k + arc; e.z = e.hz + (tz - e.hz) * k;
      e.vx = e.vy = e.vz = 0;
      if (e.hopT <= 0) {
        if (e.rideK === 2) e.rideK = 3;
        else { e.rideK = 0; this.events.push({ type: 'ferryHop', entityId: e.id, x: e.x, y: e.y, z: e.z, size: e.species.size, off: true }); }
      }
    }
    e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
    // Hard constraints
    // the sand is everyone's floor — a sky companion dives the reef with its trainer; only the ceiling differs
    const fy = floorY(e.x, e.z) + e.species.size * (e.behavior === 'bottom' ? 0.35 : 0.45);
    if (underSand(e)) { e.y = fy - e.species.size * 0.7; e.vy = 0; } // in its hole or tunnelling: pinned under the sand
    else if (e.y < fy) { e.y = fy; if (e.vy < 0) e.vy = 0; }
    // nobody breaches: a surfaced trainer's companions wait fully submerged (and hidden),
    // so the open-air suffocation drain can never touch them — EXCEPT the Lapras ferry, which
    // comes all the way up and out, and the amphibious riders perched on its shell
    const onFloe = e.state === 'floeRest' || e.state === 'floeClimb';
    const ferrying = e.state === 'ferry' || e.state === 'ferryRise' || e.state === 'ferryVoyage' || e.state === 'ferryDisembark' || e.aboardT > 0 || onFloe;
    const fer = this.ctx.ferry;
    const top = e.species.skyOnly ? Infinity   // a flyer is as happy over the swell as under it
      : leaping ? GAME.SURFACE_Y + GAME.MANTINE_LEAP.HEIGHT[1] + e.species.size   // airborne: the arc owns the height
      : e.role === 'partner' ? GAME.SURFACE_Y + e.species.size * 0.35   // a companion rides the swell beside a surfaced trainer and fights from there
      : !ferrying ? -Math.max(0.8, e.species.size * 0.45)
      : onFloe ? floeSitY(e)   // hauled out on an ice floe (Reef Festival)
      : e.aboardT > 0 && fer ? fer.y + fer.species.size * 0.5 + e.species.size   // a rider may sit right up on the shell
      : GAME.SURFACE_Y + e.species.size;
    if (e.y > top) { e.y = top; if (e.vy > 0) e.vy = 0; }
    // splashdown: the leap ends when the body drops back under the swell — a short skid, then
    // cruise (Mantine) or back to the group (a Mantyke that leapt with it)
    if (leaping && e.vy < 0 && e.y < GAME.SURFACE_Y - 0.6) {
      const mantine = e.species.id === 'mantine';
      e.state = mantine ? 'wander' : e.groupId >= 0 ? 'drift' : 'wander'; e.stateT = 0;
      // the next launch lands ~PERIOD after this one: the run-up (~7s) and the air time (~2.5s) count
      if (mantine) e.t2 = Math.max(8, GAME.MANTINE_LEAP.PERIOD - 10) * (0.9 + this.rng.next() * 0.2);
      e.vy *= 0.35; e.wakeT = mantine ? 1.6 : 1.0;
      e.leapWith = -1;
      this.events.push({ type: 'leap', entityId: e.id, phase: 'splash', x: e.x, z: e.z, size: e.species.size, height: e.hopH, mantyke: mantine ? e.podN : 0 });
    }
    // the festival's slabs are solid: a wild or a companion at the swell goes round one or dips under it, never through
    // (its own sitters, the ferry and a leaping Mantine excepted — they are on or over it by design)
    if (this.floes.length && !ferrying && !leaping && !e.species.skyOnly) {
      const fix = floeSolid(this.floes, e.x, e.y, e.z, e.species.size * 0.35);
      if (fix) { if (fix.y < e.y && e.vy > 0) e.vy = 0; e.x = fix.x; e.y = fix.y; e.z = fix.z; }
    }
    const r = Math.hypot(e.x, e.z);
    if (r > GAME.WORLD_RADIUS - 2) { const f = (GAME.WORLD_RADIUS - 2) / r; e.x *= f; e.z *= f; }
    if (e.lod === 0) {
      // hard push-out from obstacles
      const rr0 = e.species.size * 0.35;
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        const dx = e.x - o.x, dy = e.y - o.y, dz = e.z - o.z;
        const rr = o.r + rr0;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.01; const push = (rr - d); e.x += (dx / d) * push; e.y += (dy / d) * push; e.z += (dz / d) * push; }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Mission robustness: reinforcement + predator respawn
  // ---------------------------------------------------------------------------------------------

  /** Living, catchable entities counting toward an objective. */
  aliveForObjective(objectiveId: string): { members: number; guardian: boolean } {
    let members = 0, guardian = false;
    for (const e of this.alive) {
      if (e.objectiveId !== objectiveId || e.state === 'ko' || e.state === 'caught') continue;
      if (e.role === 'guardian') guardian = true; else members++;
    }
    return { members, guardian };
  }

  private checkReinforcements() {
    // (The ferry Lapras is never replaced: catch it and the level's ferry is yours for good.)
    // Ambient life migrates back in when a school has been thinned out by predators
    for (const g of this.groups) {
      if (g.kind !== 'ambientSchool' && g.kind !== 'drifters') continue;
      // under pressure a school refills from the first loss, and sooner
      const keep = Math.ceil(g.initialSize * (0.5 + 0.5 * this.koPressure));
      if (g.initialSize >= 2 && g.memberIds.length < keep && !this.pendingReinforce.has(`group-${g.id}`)) this.pendingReinforce.set(`group-${g.id}`, this.time + 40 * this.respawnMul());
    }
    for (const o of this.objectives) {
      if (o.kind === 'boss') continue;
      const needMembers = Math.max(0, o.required - o.caught);
      const needGuardian = o.guardianRequired && !o.guardianCaught;
      const have = o.kind === 'stageCatch'
        ? { members: this.alive.filter((e) => e.role !== 'partner' && !e.isBoss && e.species.stage >= (o.minStage ?? 1) && e.state !== 'ko' && e.state !== 'caught').length, guardian: false }
        : this.aliveForObjective(o.id);
      const key = o.id;
      if ((needMembers > have.members || (needGuardian && !have.guardian)) && !this.pendingReinforce.has(key)) {
        this.pendingReinforce.set(key, this.time + GAME.REINFORCE_DELAY * this.respawnMul());
      }
    }
  }

  private farSpawnPos(zone: ZoneId, speciesId: string): Vec3 {
    const s = getSpecies(speciesId);
    const z = ZONES[zone];
    let best: Vec3 = { x: z.cx, y: -s.depth[0], z: z.cz }, bestD = -1;
    for (let i = 0; i < 10; i++) {
      const a = this.rng.next() * Math.PI * 2, r = z.radius * (0.5 + this.rng.next() * 0.45);
      const x = z.cx + Math.cos(a) * r, zz = z.cz + Math.sin(a) * r;
      const d = Math.hypot(x - this.player.x, zz - this.player.z);
      if (d > bestD) { bestD = d; const fy = floorY(x, zz); best = { x, y: Math.max(-(s.depth[0] + this.rng.next() * (s.depth[1] - s.depth[0])), fy + s.size + 1), z: zz }; }
    }
    return best;
  }

  private processReinforcements() {
    for (const [id, at] of this.pendingReinforce) {
      if (this.time < at) continue;
      this.pendingReinforce.delete(id);
      if (id.startsWith('group-')) {
        const g = this.groups[Number(id.slice(6))];
        if (!g) continue;
        const need = g.initialSize - g.memberIds.length;
        if (need <= 0) continue;
        const pos = this.farSpawnPos(g.zone, g.speciesId);
        g.anchor = { ...pos }; g.anchorTarget = { ...pos }; g.alarm = 0; g.threatId = -1;
        for (let i = 0; i < need; i++) this.spawn({ speciesId: g.speciesId, role: 'member', groupIndex: g.id, ambient: true, zone: g.zone, shiny: this.rollReefShiny(g.speciesId), pos: { x: pos.x + this.rng.range(-3, 3), y: pos.y + this.rng.range(-1, 1), z: pos.z + this.rng.range(-3, 3) } });
        this.events.push({ type: 'reinforce', speciesId: g.speciesId, count: need });
        continue;
      }
      const o = this.objectives.find((x) => x.id === id);
      if (!o || o.kind === 'boss') continue;
      const have = o.kind === 'stageCatch'
        ? { members: this.alive.filter((e) => e.role !== 'partner' && !e.isBoss && e.species.stage >= (o.minStage ?? 1) && e.state !== 'ko' && e.state !== 'caught').length, guardian: false }
        : this.aliveForObjective(o.id);
      const needMembers = Math.max(0, o.required - o.caught) - have.members;
      const needGuardian = o.guardianRequired && !o.guardianCaught && !have.guardian;
      if (needMembers <= 0 && !needGuardian) continue;
      if (o.groupIndex !== undefined) {
        const g = this.groups[o.groupIndex];
        // the school migrates in from the far side of its zone
        const pos = this.farSpawnPos(g.zone, g.speciesId);
        g.anchor = { ...pos }; g.anchorTarget = { ...pos }; g.alarm = 0; g.threatId = -1;
        const count = needMembers + 2;
        for (let i = 0; i < count; i++) this.spawn({ speciesId: g.speciesId, role: 'member', groupIndex: g.id, objectiveId: o.id, ambient: false, zone: g.zone, shiny: this.rollReefShiny(g.speciesId), pos: { x: pos.x + this.rng.range(-3, 3), y: pos.y + this.rng.range(-1, 1), z: pos.z + this.rng.range(-3, 3) } });
        if (needGuardian && g.guardianSpeciesId) this.spawn({ speciesId: g.guardianSpeciesId, role: 'guardian', groupIndex: g.id, objectiveId: o.id, ambient: false, zone: g.zone, shiny: this.rollReefShiny(g.guardianSpeciesId), pos: { x: pos.x + 4, y: pos.y, z: pos.z } });
        this.events.push({ type: 'reinforce', speciesId: g.speciesId, count, objectiveId: o.id });
      } else {
        // never top up with a Lapras — the ferry is exactly one per dive, handled above
        const pool = o.candidateSpecies.filter((id) => id !== 'lapras');
        for (let i = 0; i < needMembers && pool.length > 0; i++) {
          const sid = this.rng.pick(pool);
          const s = getSpecies(sid);
          const zone = this.rng.pick(s.habitat);
          this.spawn({ speciesId: sid, role: 'solo', groupIndex: -1, objectiveId: o.kind === 'stageCatch' ? undefined : o.id, ambient: o.kind === 'stageCatch', zone, shiny: this.rollReefShiny(sid), pos: this.farSpawnPos(zone, sid) });
          this.events.push({ type: 'reinforce', speciesId: sid, count: 1, objectiveId: o.id });
        }
      }
    }
  }

  /** A reinforcement rolls SHINY like the dive's first population did (COMBAT.REEF_SHINY; generator.ts). */
  private rollReefShiny(speciesId: string): boolean { return reefShinyAble(getSpecies(speciesId)) && this.shinyRng.next() < COMBAT.REEF_SHINY.CHANCE; }

  private processRespawns() {
    for (let i = this.pendingRespawn.length - 1; i >= 0; i--) {
      const r = this.pendingRespawn[i];
      if (this.time < r.at) continue;
      this.pendingRespawn.splice(i, 1);
      const e = this.spawn({ speciesId: r.speciesId, role: 'solo', groupIndex: -1, ambient: true, zone: r.zone, pos: this.farSpawnPos(r.zone, r.speciesId), shiny: r.shiny });
      e.huntCooldown = 15;
      this.events.push({ type: 'respawn', speciesId: r.speciesId });
    }
  }

  /** Next predator respawn countdown in seconds (for UI), or null. */
  get nextPredatorRespawn(): number | null {
    if (!this.pendingRespawn.length) return null;
    return Math.max(0, Math.min(...this.pendingRespawn.map((r) => r.at)) - this.time);
  }

  // ---------------------------------------------------------------------------------------------
  // Bosses
  // ---------------------------------------------------------------------------------------------

  /** Extra current force applied to everything while a boss event rages (set by the session). */
  bossCurrent = 0;
  /** Primal Kyogre's Primordial Sea (PRIMAL): heavy rain over the reef — Water moves ×RAIN_WATER_MULT, Fire moves fail. */
  primordialSea = false;
  /** Free whirlpools (PRIMAL.VORTEX_*): where, catch radius, seconds left, life, who opened them, the per-spin drain. */
  vortices: { x: number; y: number; z: number; r: number; t: number; dur: number; by: number; dmg: number }[] = [];
  /** Vortex re-catch grace by victim id (-2 = the trainer): sim time until which a vortex leaves them alone. */
  private vortexGrace = new Map<number, number>();
  private playerWasTrapped = false;
  /** The Primordial Sea's rule on a move's damage: Water ×RAIN_WATER_MULT, Fire ×0, anything else as cast. */
  weatherMult(move: MoveConfig): number { return this.primordialSea ? (move.type === 'water' ? PRIMAL.RAIN_WATER_MULT : move.type === 'fire' ? 0 : 1) : 1; }
  /** Nanab Berry: every wild (non-partner) reef Pokémon swims at this fraction of its speed; the ferry Lapras is exempt. */
  wildSpeedMul = 1;
  /** Bosses fight only when awakened (the session flips this after the challenge dialog). */
  bossesActive = true;
  /** Companion level: wild predators spawn at COMBAT.ELITE_PREDATORS multiples (see spawn). */
  elitePredators = false;
  /** The level being played (COMBAT.WILD_PACE is keyed by it). */
  levelId = 0;
  /** The dive is played on a phone or tablet (COMBAT.WILD_PACE_TOUCH slows the L1/L2 predators); set by the constructor. */
  readonly touch: boolean;
  /** The level's stage-catch objective, if any: every wild at or above this stage is a mission Pokémon (a hunter on L3/L4). */
  missionMinStage: number | null = null;

  /** A boss's stats from a base (the species' combat stats and HP, or the primal form's): HP × tuning × shiny, Attack and
   *  Sp. Atk × tuning × shiny × BOSS_ATK_MULT (rage: half again on top of the tuning), armour per side — physical moves
   *  meet def, special ones spDef. Returns the new max HP. */
  private applyBossTuning(e: Entity, base: CombatStats, baseHp: number, t: BossTuning, shiny: boolean): number {
    const shinyMult = shiny ? BOSS_SHINY_MULT : 1;
    const atkMult = t.atk * shinyMult * BOSS_ATK_MULT;
    e.maxHp = Math.round(baseHp * t.hp * shinyMult);
    e.cs = { ...base, atk: base.atk * atkMult, spAtk: base.spAtk * atkMult, def: base.def * t.def, spDef: base.spDef * t.spDef };
    return e.maxHp;
  }

  /** Spawn a boss at a site with its stat multipliers applied. Shiny bosses carry 2× HP & Attack. `primal` marks the
   *  Kyogre whose dive rolled the Primal Reversion (PRIMAL). */
  spawnBoss(speciesId: string, x: number, z: number, shiny = false, opts?: { primal?: boolean }): Entity {
    const s = getSpecies(speciesId);
    const fy = floorY(x, z);
    const y = Math.max(fy + s.size * 0.7 + 1.5, -(s.depth[0] + s.depth[1]) / 2);
    const e = this.spawn({ speciesId, role: 'solo', groupIndex: -1, ambient: true, zone: zoneAtSafe(x, z), pos: { x, y, z }, boss: true });
    const t = BOSS_TUNING[speciesId] ?? { hp: 1, atk: 1, def: 1, spDef: 1, chargeEvery: 20, chargeSpeed: 8 };
    e.isBoss = true;
    e.isShiny = shiny;
    e.hp = this.applyBossTuning(e, e.cs, e.maxHp, t, shiny);
    if (speciesId === 'kyogre') e.primal = { fated: !!opts?.primal, state: 'none', t: 0, drainT: 0, drained: 0, hp0: 0 };
    if (speciesId === 'wailord') e.whale = this.newWhale(); // the Float Whale's lore (FLOAT_WHALE)
    e.home = { x, y, z };
    e.state = 'wander'; e.stateT = 0;
    e.t2 = (3 + this.rng.next() * 2) / BOSS_ATTACK_RATE_MULT; // bosses open aggressively — first charge comes fast
    this.events.push({ type: 'bossSpawn', entityId: e.id, speciesId });
    return e;
  }

  // ---- Primal Reversion (PRIMAL)

  /** Kyogre's reversion, run every frame while the fight is on. Returns true when it owns the boss this tick (the
   *  telegraph): the first time a fated Kyogre drops under HP_TRIGGER it stops where it is for REVERT_T s — hit it all you
   *  like — drains the nearest wild Pokémon every DRAIN_EVERY s (they faint; their life is its surge, a share each), grows
   *  over the last GROW_T s, and at the end takes the primal form: primal stats through the boss tuning, HP surged to
   *  HEAL_TO of the new pool, the Primordial Sea, and VORTEX_N whirlpools opened around the trainer. */
  private primalTick(e: Entity, dt: number): boolean {
    const pr = e.primal!;
    if (pr.state === 'none') {
      if (!pr.fated || e.hp > e.maxHp * PRIMAL.HP_TRIGGER || e.state === 'ko' || e.state === 'caught' || e.state === 'removed') return false;
      pr.state = 'reverting'; pr.t = PRIMAL.REVERT_T; pr.drainT = 0.4; pr.drained = 0; pr.hp0 = e.hp;
      e.state = 'wander'; e.stateT = 0; // a charge in flight ends here
      this.bossCurrent = Math.max(this.bossCurrent, PRIMAL.CURRENT);
      this.events.push({ type: 'bossPrimal', entityId: e.id, phase: 'begin' });
    }
    if (pr.state !== 'reverting') return false;
    // held fast: nature's energy pours in
    e.dx = e.dy = e.dz = 0; e.maxSpeed = 0;
    if (((pr.t * 2.5) | 0) !== (((pr.t - dt) * 2.5) | 0)) e.flashT = Math.max(e.flashT, 0.12);
    pr.drainT -= dt;
    if (pr.drainT <= 0 && pr.drained < PRIMAL.DRAIN_MAX) {
      pr.drainT = PRIMAL.DRAIN_EVERY;
      const w = this.nearestDrainable(e);
      if (w) {
        pr.drained++;
        const target = this.primalSurgeTarget(e, pr.hp0);
        e.hp = Math.min(e.maxHp, e.hp + Math.max(0, (target - pr.hp0) / PRIMAL.DRAIN_MAX));
        this.events.push({ type: 'bossPrimal', entityId: e.id, phase: 'drain', victimId: w.id, x: w.x, y: w.y, z: w.z });
        this.damageAbs(w, w.hp + 1, e.id);
      }
    }
    if (pr.t <= PRIMAL.GROW_T) e.scaleMul = 1 + (PRIMAL.SCALE - 1) * (1 - Math.max(0, pr.t) / PRIMAL.GROW_T);
    pr.t -= dt;
    if (pr.t > 0) return true;
    // the true form
    pr.state = 'primal'; pr.t = 0; e.scaleMul = PRIMAL.SCALE;
    const t = BOSS_TUNING[e.species.id] ?? { hp: 1, atk: 1, def: 1, spDef: 1, chargeEvery: 20, chargeSpeed: 8 };
    const frac = e.hp / e.maxHp;
    const newMax = this.applyBossTuning(e, this.primalBaseStats(e), normalizeHp(PRIMAL.STATS), t, e.isShiny);
    e.hp = Math.min(newMax, Math.max(Math.round(frac * newMax), Math.round(newMax * PRIMAL.HEAL_TO)));
    e.hpBarT = 2;
    this.primordialSea = true;
    this.spawnVortices(e);
    this.events.push({ type: 'bossPrimal', entityId: e.id, phase: 'done' });
    e.t2 = 1 / BOSS_ATTACK_RATE_MULT; // and it comes back swinging: the next charge is near
    return true;
  }

  /** The primal form's un-tuned combat stats: the species' own, scaled per stat by the raw primal/base ratio (see
   *  PRIMAL.STATS on why not the curve). */
  private primalBaseStats(e: Entity): CombatStats {
    const base = combatStatsOf(e.species.id), raw = e.species.fallbackStats, pr = PRIMAL.STATS;
    return { maxHp: normalizeHp(pr), atk: base.atk * pr.atk / raw.atk, def: base.def * pr.def / raw.def, spAtk: base.spAtk * pr.spAtk / raw.spAtk, spDef: base.spDef * pr.spDef / raw.spDef, speed: base.speed * pr.speed / raw.speed };
  }

  /** The HP the surge aims at: HEAL_TO of the primal pool this boss will have. */
  private primalSurgeTarget(e: Entity, hp0: number): number {
    const t = BOSS_TUNING[e.species.id] ?? { hp: 1, atk: 1, def: 1, spDef: 1, chargeEvery: 20, chargeSpeed: 8 };
    const newMax = Math.round(normalizeHp(PRIMAL.STATS) * t.hp * (e.isShiny ? BOSS_SHINY_MULT : 1));
    return Math.max(hp0, newMax * PRIMAL.HEAL_TO);
  }

  /** The nearest wild Kyogre may drain: alive, in the open, within DRAIN_R — never a companion, a boss, the dojo dummy,
   *  a caught or fainted one, or one mid-capture. */
  private nearestDrainable(e: Entity): Entity | null {
    let best: Entity | null = null, bestD = PRIMAL.DRAIN_R;
    for (const w of this.alive) {
      if (w === e || w.isBoss || w.role === 'partner' || w.id === this.immortalId) continue;
      if (w.state === 'ko' || w.state === 'caught' || w.state === 'removed' || w.state === 'faint' || w.state === 'captureAttempt' || underSand(w) || isDiving(w)) continue;
      const d = len3(w.x - e.x, w.y - e.y, w.z - e.z);
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }

  /** VORTEX_N free whirlpools around the trainer (PRIMAL): on a ring VORTEX_NEAR–VORTEX_FAR m out, spread about the
   *  trainer→Kyogre axis so they open between you and it and at your flanks, never within VORTEX_MIN_D of you, at your
   *  depth. Each catches like a cast Whirlpool, with Kyogre's offense (and the rain's boost) behind the drain. */
  private spawnVortices(e: Entity) {
    const p = this.player;
    const n = PRIMAL.VORTEX_N[0] + Math.floor(this.rng.next() * (PRIMAL.VORTEX_N[1] - PRIMAL.VORTEX_N[0] + 1));
    const base = Math.atan2(e.z - p.z, e.x - p.x);
    const move = getMove('whirlpool');
    const dmg = Math.max(1, Math.round(computeDamage(offenseOf(e), PLAYER_STATS, COMBAT.PLAYER_MAX_HP, move, stagesOf(e), { atk: 1, def: 1 }, () => this.rng.next()) * this.weatherMult(move)));
    this.vortices.length = 0;
    for (let i = 0; i < n; i++) {
      const a = base + (i - (n - 1) / 2) * (Math.PI * 2 / Math.max(n, 3)) * 0.9 + (this.rng.next() - 0.5) * 0.4;
      const r = PRIMAL.VORTEX_NEAR + this.rng.next() * (PRIMAL.VORTEX_FAR - PRIMAL.VORTEX_NEAR);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const y = Math.min(GAME.SURFACE_Y - 2.5, Math.max(floorY(x, z) + 2.5, p.y));
      this.vortices.push({ x, y, z, r: PRIMAL.VORTEX_R, t: PRIMAL.VORTEX_DUR, dur: PRIMAL.VORTEX_DUR, by: e.id, dmg });
    }
    this.vortexGrace.clear();
    this.vortexGrace.set(-2, this.time + 0.6); // a breath to see them open
  }

  /** The free whirlpools' tick: anyone inside one — trainer, companion or wild — not already whirled and past their
   *  grace is caught exactly as a cast Whirlpool catches (the trainer through onPlayerTrap). Released victims get
   *  VORTEX_GRACE before any vortex may take them again. */
  private tickVortices(dt: number, trapped: boolean) {
    const vs = this.vortices;
    if (trapped !== this.playerWasTrapped) { if (!trapped) this.vortexGrace.set(-2, this.time + PRIMAL.VORTEX_GRACE); this.playerWasTrapped = trapped; }
    if (vs.length === 0) return;
    const W = WHIRLPOOL, p = this.player;
    for (let i = vs.length - 1; i >= 0; i--) {
      const v = vs[i];
      v.t -= dt;
      if (v.t <= 0) { vs.splice(i, 1); continue; }
      if (v.t < 0.6) continue; // unwinding
      if (!trapped && (this.vortexGrace.get(-2) ?? 0) <= this.time && len3(p.x - v.x, p.y - v.y, p.z - v.z) < v.r) {
        this.vortexGrace.set(-2, this.time + 1); // the session marks them trapped from the next tick
        this.onPlayerTrap(v.by, 'whirlpool', v.dmg);
      }
      for (const w of this.alive) {
        if (w.isBoss || w.trap.t > 0 || w.state === 'ko' || w.state === 'caught' || w.state === 'removed' || w.state === 'captureAttempt' || underSand(w) || isDiving(w)) continue;
        if ((this.vortexGrace.get(w.id) ?? 0) > this.time) continue;
        if (len3(w.x - v.x, w.y - v.y, w.z - v.z) >= v.r + w.species.size * 0.3) continue;
        const turns = W.TURNS[0] + Math.floor(this.rng.next() * (W.TURNS[1] - W.TURNS[0] + 1));
        const dur = turns * W.TURN_SECONDS;
        const by = this.byId.get(v.by);
        // the spin drain is half of a FRESH hit (intact armour, like the opening hit was rolled against), fixed for the trap
        const drain = Math.max(1, Math.round((by ? computeDamage(offenseOf(by), w.cs, w.maxHp, getMove('whirlpool'), stagesOf(by), stagesOf(w), () => this.rng.next()) * this.weatherMult(getMove('whirlpool')) : v.dmg) * W.SPIN_DRAIN_MULT));
        w.trap = { t: dur, dur, turns, next: W.TURN_SECONDS, dmg: drain, by: v.by, cx: v.x, cy: v.y, cz: v.z };
        w.stunT = Math.max(w.stunT, dur);
        this.vortexGrace.set(w.id, this.time + dur + PRIMAL.VORTEX_GRACE);
        this.events.push({ type: 'effect', targetId: w.id, effect: 'trap', magnitude: 1 });
      }
    }
  }

  /** Whirled (WHIRLPOOL): one lap of the funnel per spin, lifted a little as it goes, rolled over by the renderer,
   *  and drained for SPIN_DRAIN_MULT of the move's damage on every spin. Ends with the spell; the stun ends with it too. */
  private tickTrap(e: Entity, dt: number) {
    const W = WHIRLPOOL, tr = e.trap;
    tr.t -= dt; tr.next -= dt;
    const k = Math.min(1, 1 - tr.t / tr.dur);
    const ang = k * tr.turns * Math.PI * 2;
    const r = e.species.size * e.scaleMul * W.ORBIT_R_MULT;
    e.x = tr.cx + Math.cos(ang) * r; e.z = tr.cz + Math.sin(ang) * r;
    e.y = Math.min(GAME.SURFACE_Y - 0.5, tr.cy + k * e.species.size * W.LIFT);
    e.vx = e.vy = e.vz = 0;
    if (tr.next <= 0 && tr.t > 0) {
      tr.next += W.TURN_SECONDS;
      this.events.push({ type: 'moveHit', casterId: tr.by, targetId: e.id, moveId: 'whirlpool', damage: tr.dmg });
      this.damageAbs(e, tr.dmg, tr.by, 'special'); // a Whirlpool's turn is special damage
    }
    if (tr.t <= 0) { tr.t = 0; e.stunT = Math.min(e.stunT, 0.2); } // let go: it comes to its senses almost at once
  }

  /** Aggressive boss AI: guard the site, brawl with partners/player, telegraphed violent charges. */
  /** The living Dondozo that `e` rides (Tatsugiri's half of the commander duo), if any. */
  private pairOf(e: Entity): Entity | undefined {
    const pair = e.pairBossId >= 0 ? this.byId.get(e.pairBossId) : undefined;
    return pair && pair.state !== 'ko' && pair.state !== 'removed' && pair.state !== 'caught' ? pair : undefined;
  }

  /** The living commander riding `boss` (Tatsugiri on Dondozo), if any — sheltered or not. */
  private commanderOf(boss: Entity): Entity | undefined {
    for (const o of this.alive) if (o.isBoss && o.pairBossId === boss.id && o.state !== 'ko' && o.state !== 'caught' && o.state !== 'removed') return o;
    return undefined;
  }

  /** Dondozo's mouth: a third of a body ahead of its centre, on the side it is moving (or facing `toward`). */
  private mouthOf(boss: Entity, toward: Vec3, out: Vec3): Vec3 {
    let fx = boss.vx, fz = boss.vz;
    if (fx * fx + fz * fz < 0.04) { fx = toward.x - boss.x; fz = toward.z - boss.z; }
    const l = Math.hypot(fx, fz) || 1;
    out.x = boss.x + (fx / l) * boss.species.size * 0.35; out.y = boss.y - boss.species.size * 0.05; out.z = boss.z + (fz / l) * boss.species.size * 0.35;
    return out;
  }

  /** A bottom hunter eats a named prey it has reached (Toxapex, Mareanie, Omastar on their shellfish): the
   *  fish is gone at once — no body, no KO toast — and the eater mends a little. Mission fish are never eaten. */
  private devour(p: Entity, f: Entity) {
    if (f.isBoss || f.role === 'partner' || f.objectiveId || f.state === 'ko' || f.state === 'caught' || f.state === 'removed' || f.state === 'captureAttempt') return;
    if (f.duelWith !== -1) { const d = this.byId.get(f.duelWith); if (d?.role === 'partner') this.endDuel(d, 'gone'); }
    f.hp = 0;
    this.remove(f);
    this.koTimes.push(this.time); this.fallen++; // the reef's loss all the same — pressure brings replacements faster
    p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.2));
    p.hpBarT = GAME.HEALTH_BAR_TTL;
    this.events.push({ type: 'devour', predatorId: p.id, speciesId: p.species.id, eaten: f.species.id, x: f.x, y: f.y, z: f.z });
  }

  /** A sea bird's catch (Cramorant): a small ambient fish leaves the reef in the bird's beak — the catch
   *  animation plays, no body is left. Mission fish, companions and bosses are never taken. */
  snatchFish(id: number): boolean {
    const f = this.byId.get(id);
    if (!f || f.isBoss || f.role === 'partner' || f.objectiveId || f.state === 'ko' || f.state === 'caught' || f.state === 'removed' || f.state === 'captureAttempt') return false;
    if (f.duelWith !== -1) { const d = this.byId.get(f.duelWith); if (d?.role === 'partner') this.endDuel(d, 'gone'); }
    f.state = 'caught'; f.stateT = 0; f.animT = 0;
    this.koTimes.push(this.time); this.fallen++;
    return true;
  }

  /** What a gluttonous Dondozo can swallow: a reef wild smaller than itself that is not a companion, a boss, a
   *  mission target, a ferry rider, or already out of play. */
  private edibleBy(boss: Entity, f: Entity): boolean {
    if (f === boss || f.isBoss || f.role === 'partner' || f.species.skyOnly || f.id === this.immortalId || f.objectiveId) return false;
    const st = f.state;
    if (st === 'ko' || st === 'caught' || st === 'removed' || st === 'captureAttempt' || st === 'faint' || st === 'ferryRise' || st === 'ferry' || st === 'ferryVoyage' || st === 'ferryDisembark' || st === 'leapRun' || st === 'leapAir') return false;
    if (f.aboardT > 0 || f.rideK > 0) return false;
    return f.species.size < boss.species.size * 0.6;
  }

  /** Swallowed whole: the fish is gone at once (no body, no KO toast) and Dondozo heals. */
  private swallow(boss: Entity, f: Entity, healFrac: number = COMMANDER.GULP_HEAL) {
    if (f.duelWith !== -1) { const p = this.byId.get(f.duelWith); if (p?.role === 'partner') this.endDuel(p, 'gone'); }
    f.hp = 0;
    this.remove(f);
    this.koTimes.push(this.time); this.fallen++; // the reef's loss all the same — pressure brings replacements faster
    const healed = Math.round(boss.maxHp * healFrac);
    boss.hp = Math.min(boss.maxHp, boss.hp + healed);
    boss.gulpN++;
    boss.hpBarT = GAME.HEALTH_BAR_TTL;
    this.events.push({ type: 'bossGulp', entityId: boss.id, speciesId: boss.species.id, eaten: f.species.id, healed });
  }

  /** Aggressive boss AI: guard the site, brawl with partners/player, telegraphed violent charges.
   *  The Level 3 duo adds the Pokédex lore (COMBAT.COMMANDER): Tatsugiri commands, baits and shelters;
   *  Dondozo obeys, ambushes, gulps — and is slow and dumb once its commander is gone. */
  private bossThink(e: Entity, dt: number) {
    const C = COMMANDER;
    const pair = this.pairOf(e);
    // Dondozo fell (or was taken) with Tatsugiri in its mouth: the shelter is gone with it — the commander is spat out and
    // exposed. Without this it stayed "inside" a corpse for good: unreachable, regenerating, an unwinnable Level 3 (found
    // 2026-12-11 when faster bosses made the timing land on it).
    if (e.pairBossId >= 0 && !pair && e.shelterT > 0) {
      e.shelterT = 0; e.baitT = 0; e.exposeT = C.EXPOSE_FOR;
      this.events.push({ type: 'bossShelter', entityId: e.id, inside: false });
    }
    if (pair) {
      // ---- the commander (Tatsugiri): rides at the partner boss's side — never leaves Dondozo (lore)
      const saddle = (speedMul = 1) => {
        const tx = pair.x + Math.sin(this.time * 0.8 + e.phase) * 1.2;
        const ty = pair.y + pair.species.size * 0.45;
        const tz = pair.z + Math.cos(this.time * 0.7 + e.phase) * 1.2;
        const d = len3(tx - e.x, ty - e.y, tz - e.z) || 1;
        const sp = Math.max(pair.species.burst, e.species.burst) * (this.bossesActive ? BOSS_FIGHT_SPEED_MULT : 1) * speedMul;
        const k = Math.min(1, d / 3);
        e.dx = (tx - e.x) / d * sp * k; e.dy = (ty - e.y) / d * sp * k; e.dz = (tz - e.z) / d * sp * k;
        e.maxSpeed = sp;
        if (d > 30) { e.x = tx; e.y = ty; e.z = tz; e.vx = e.vy = e.vz = 0; } // never separated
      };
      if (!this.bossesActive) { saddle(); e.state = 'rest'; return; }
      e.state = 'wander';
      // Mouth Shelter: hidden inside Dondozo's mouth — untouchable, unseen — until Dondozo is staggered
      if (e.shelterT > 0) {
        const m = this.mouthOf(pair, this.player, this.tmpMouth);
        e.x = m.x; e.y = m.y; e.z = m.z; e.vx = pair.vx; e.vy = pair.vy; e.vz = pair.vz; e.dx = e.dy = e.dz = 0; e.maxSpeed = 0;
        e.baitT = 0;
        const staggered = pair.state === 'charging' && pair.stateT >= COMBAT.CHARGE_TELEGRAPH + 1.3; // the recovery window
        if (staggered) { e.shelterT = 0; e.exposeT = C.EXPOSE_FOR; this.events.push({ type: 'bossShelter', entityId: e.id, inside: false }); }
        return;
      }
      if (e.hp < e.maxHp * C.SHELTER_HP && e.exposeT <= 0) {
        e.shelterT = 1; e.baitT = 0;
        if (e.duelWith !== -1) { const dp = this.byId.get(e.duelWith); if (dp?.role === 'partner') this.endDuel(dp, 'gone'); }
        this.events.push({ type: 'bossShelter', entityId: e.id, inside: true });
        return;
      }
      // Feigned Weakness: drift out, float limp with a near-empty bar — whoever closes in springs the ambush
      if (e.baitT > 0) {
        e.baitT -= dt;
        const d = len3(e.target.x - e.x, e.target.y - e.y, e.target.z - e.z) || 1;
        const sp = d > 1.5 ? e.species.burst * 1.2 : 0.5;
        e.dx = (e.target.x - e.x) / d * sp; e.dy = (e.target.y - e.y) / d * sp - 0.15 + Math.sin(this.time * 1.6 + e.phase) * 0.25; e.dz = (e.target.z - e.z) / d * sp;
        e.maxSpeed = Math.max(sp, 0.6);
        e.hpBarT = GAME.HEALTH_BAR_TTL - 0.25; // the bar stays up — and lies (HealthBars shows BAIT_FAKE_HP)
        // the bite: trainer or companion within reach of the bait
        let victim: Entity | null = null, vd = C.BAIT_TRIGGER_R;
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko') continue;
          const dd = len3(pt.x - e.x, pt.y - e.y, pt.z - e.z);
          if (dd < vd) { vd = dd; victim = pt; }
        }
        const pd = len3(this.player.x - e.x, this.player.y - e.y, this.player.z - e.z);
        const playerBit = pd < vd;
        if ((victim || playerBit) && pair.state !== 'charging') {
          const tgt: Vec3 = playerBit ? this.player : victim!;
          const dx = tgt.x - pair.x, dy = tgt.y - pair.y, dz = tgt.z - pair.z;
          const l = len3(dx, dy, dz) || 1;
          pair.wander.x = dx / l; pair.wander.y = dy / l; pair.wander.z = dz / l;
          pair.state = 'charging'; pair.stateT = COMBAT.CHARGE_TELEGRAPH * (1 - C.AMBUSH_TELEGRAPH_MULT); pair.t1 = 0;
          this.events.push({ type: 'bossAmbush', entityId: pair.id, targetKind: playerBit ? 'player' : 'partner' });
          e.baitT = 0; e.baitAt = this.time + C.BAIT_EVERY;
        } else if (e.baitT <= 0) {
          e.baitAt = this.time + C.BAIT_EVERY * 0.6; // nobody bit — try again sooner
        }
        return;
      }
      if (e.baitAt === 0) e.baitAt = this.time + C.BAIT_FIRST;
      if (this.time > e.baitAt && pair.state !== 'charging' && pair.gulpT <= 0 && e.hp > e.maxHp * 0.6) {
        // drift out between Dondozo and whoever is closest — the trap is laid toward the prey
        let fx = this.player.x, fy = this.player.y, fz = this.player.z, bd = len3(fx - pair.x, fy - pair.y, fz - pair.z);
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko') continue;
          const dd = len3(pt.x - pair.x, pt.y - pair.y, pt.z - pair.z);
          if (dd < bd) { bd = dd; fx = pt.x; fy = pt.y; fz = pt.z; }
        }
        const dx = fx - pair.x, dz = fz - pair.z; const l = Math.hypot(dx, dz) || 1;
        e.target.x = pair.x + (dx / l) * C.BAIT_DIST; e.target.y = Math.max(floorY(e.target.x, e.target.z) + 1.2, (pair.y + fy) * 0.5); e.target.z = pair.z + (dz / l) * C.BAIT_DIST;
        e.baitT = C.BAIT_FOR;
        return;
      }
      saddle();
      // command support from the saddle: cast at whatever threatens the pair
      let focus: Entity | null = null; let bestD = 26;
      for (const pt of this.alive) {
        if (pt.role !== 'partner' || pt.state === 'ko') continue;
        const dd = len3(pt.x - e.x, pt.y - e.y, pt.z - e.z);
        if (dd < bestD) { bestD = dd; focus = pt; }
      }
      const pd = len3(this.player.x - e.x, this.player.y - e.y, this.player.z - e.z);
      const slot = this.moves.pickMove(e, focus ? bestD : pd, false, !focus);
      if (slot !== -1 && (focus || pd < 20)) this.moves.cast(e, slot, focus ? { kind: 'entity', id: focus.id } : { kind: 'player' });
      return;
    }
    if (!this.bossesActive) {
      // Dormant: hover at the lair, radiating menace but touching no one
      const tx = e.home.x + Math.sin(this.time * 0.25 + e.phase) * 2;
      const ty = e.home.y + Math.sin(this.time * 0.5 + e.phase * 3) * 0.8;
      const tz = e.home.z + Math.cos(this.time * 0.22 + e.phase) * 2;
      const d = len3(tx - e.x, ty - e.y, tz - e.z) || 1;
      const sp = e.species.speed * 0.4;
      e.dx = (tx - e.x) / d * sp; e.dy = (ty - e.y) / d * sp; e.dz = (tz - e.z) / d * sp;
      e.maxSpeed = sp;
      e.state = 'rest';
      return;
    }
    if (e.state === 'rest') { e.state = 'wander'; e.stateT = 0; }
    if (e.primal?.state === 'reverting') { e.dx = e.dy = e.dz = 0; e.maxSpeed = 0; return; } // Kyogre mid-reversion (PRIMAL, primalTick): it holds, gathers, and attacks nothing
    const t = BOSS_TUNING[e.species.id] ?? { hp: 1, atk: 1, def: 1, spDef: 1, chargeEvery: 20, chargeSpeed: 8 };
    const p = this.player;
    // Basculegion: the fight opens — it rises wearing the souls of everything that fell on this reef
    const legion = e.species.id === 'basculegion';
    if (legion && e.surgeAt === 0) {
      e.surgeAt = this.time + LEGION.SURGE_FIRST;
      e.souls = Math.max(LEGION.SOULS_MIN, Math.min(LEGION.SOULS_MAX, Math.floor(this.fallen * LEGION.SOULS_PER_KO)));
      const bonus = Math.round(e.maxHp * LEGION.SOUL_HP * e.souls);
      e.maxHp += bonus; e.hp += bonus;
      this.events.push({ type: 'bossSouls', entityId: e.id, souls: e.souls, fallen: this.fallen, hp: bonus });
    }
    const respect = legion ? 1 + LEGION.RESPECT_ATK * e.respectN : 1; // Last Respects: the next attack
    // the duo: Dondozo with (or without) its commander
    const duo = e.species.id === 'dondozo';
    const cmd = duo ? this.commanderOf(e) : undefined;
    const dumb = duo && !cmd;              // leaderless: slow, aimless, forgetful
    const chargeGap = () => t.chargeEvery * (cmd ? C.ORDER_CHARGE_MULT : dumb ? C.DUMB_CHARGE_MULT : 1) * (0.8 + this.rng.next() * 0.4) / BOSS_ATTACK_RATE_MULT;
    // choose a focus: nearest living partner, else the player
    let focus: Vec3 = p; let focusEnt: Entity | null = null; let bestD = len3(p.x - e.x, p.y - e.y, p.z - e.z);
    for (const pt of this.alive) {
      if (pt.role !== 'partner' || pt.state === 'ko') continue;
      const d = len3(pt.x - e.x, pt.y - e.y, pt.z - e.z);
      if (d < bestD + 4) { bestD = d; focus = pt; focusEnt = pt; }
    }
    if (e.state === 'charging') {
      // telegraph, then lunge along the stored direction
      if (e.stateT < COMBAT.CHARGE_TELEGRAPH) {
        e.dx = e.dy = e.dz = 0; e.maxSpeed = 0.4; e.flashT = 0.2;
      } else if (e.stateT < COMBAT.CHARGE_TELEGRAPH + 1.3) {
        const sp = t.chargeSpeed * 1.9 * BOSS_FIGHT_SPEED_MULT; // swagger: the lunge comes half again as fast
        e.dx = e.wander.x * sp; e.dy = e.wander.y * sp; e.dz = e.wander.z * sp;
        e.maxSpeed = sp;
        // contact damage
        const pr = e.species.size * 0.55 + 1.1;
        let landed = false;
        if (len3(p.x - e.x, p.y - e.y, p.z - e.z) < pr && this.time > e.t1) {
          const [lo, hi] = COMBAT.CHARGE_PLAYER_DAMAGE;
          const dmg = Math.round((lo + this.rng.next() * (hi - lo)) * respect * BOSS_ATK_MULT);
          this.events.push({ type: 'playerHit', casterId: e.id, moveId: 'charge', damage: dmg });
          this.onPlayerDamage(dmg, e.id, 'charge');
          e.t1 = this.time + 1; // one player hit per charge
          landed = true;
        }
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko') continue;
          if (len3(pt.x - e.x, pt.y - e.y, pt.z - e.z) < pr && pt.flashT <= 0) {
            this.damageAbs(pt, Math.round(pt.maxHp * 0.4 * COMBAT.CHARGE_COMPANION_MULT * respect * BOSS_ATK_MULT), e.id, 'physical'); // a body check is physical
            landed = true;
          }
        }
        // the lunge ends a few metres beyond whoever it hit, or CHARGE_OVERSHOOT m past its mark when it missed — straight
        // into the recovery (the punish window opens right beside you, and the boss is back in the fight sooner)
        if (landed) e.t2 = -1; // (t2 is idle while charging: it marks the hit)
        const past = (e.x - focus.x) * e.wander.x + (e.y - focus.y) * e.wander.y + (e.z - focus.z) * e.wander.z;
        if (past > (e.t2 === -1 ? COMBAT.CHARGE_LANDED_PAST : COMBAT.CHARGE_OVERSHOOT)) e.stateT = COMBAT.CHARGE_TELEGRAPH + 1.3;
      } else if (e.stateT < COMBAT.CHARGE_TELEGRAPH + 1.3 + COMBAT.CHARGE_RECOVERY) {
        // recovery: winded, defenses softened — the punish window (and the commander's shelter opens). It does not
        // attack, but it is never a statue (USER REPORT 2026-12-23: a boss that sat dead still for four seconds after
        // every charge read as hung): it coasts a moment, then comes about and circles its mark at an easy pace,
        // settling back to its fighting range, ready for what comes next
        const rt = e.stateT - (COMBAT.CHARGE_TELEGRAPH + 1.3);
        const hx = focus.x - e.x, hz = focus.z - e.z, hd = Math.hypot(hx, hz) || 1;
        const way = e.phase > Math.PI ? 1 : -1;                                   // each boss keeps its own way round
        const range = 7 + e.species.size * 0.6, radial = Math.max(-1, Math.min(1, (hd - range) / 4));
        const sp = e.species.speed * BOSS_FIGHT_SPEED_MULT * COMBAT.CHARGE_RECOVERY_PACE * Math.min(1, rt / 0.7);
        e.dx = ((-hz / hd) * way * 0.8 + (hx / hd) * radial * 0.6) * sp;
        e.dz = ((hx / hd) * way * 0.8 + (hz / hd) * radial * 0.6) * sp;
        e.dy = Math.max(-sp * 0.4, Math.min(sp * 0.4, (focus.y - e.y) * 0.5));
        e.maxSpeed = Math.max(1, sp);
        e.defStage = 0.75; e.defStageUntil = this.time + 0.5;
      } else {
        e.state = 'wander'; e.stateT = 0; e.t2 = chargeGap();
        if (legion) {
          if (e.respectN > 0) { e.respectN = 0; e.atkStage = 1; e.atkStageUntil = 0; } // the absorbed souls went into that blow
          // a soul buys another Wave Crash — the MOVE, thrown at once as it comes out of the recovery (its cooldown is
          // waived), with the next charge on its usual gap. It used to buy another CHARGE 0.8 s later: with two to
          // eight souls the fight opened on half a minute of nothing but lunge, stand still, lunge — no move cast,
          // the charge alarm every seven seconds (USER REPORT 2026-12-23: "hangs", "a nagging sound repeatedly")
          if (e.souls > 0) {
            e.souls--;
            const crash = kitOf(e).findIndex((m) => m.id === 'waveCrash');
            if (crash === 0 || crash === 1) e.mcd[crash] = 0;
            this.events.push({ type: 'bossSoulSpent', entityId: e.id, left: e.souls });
          }
        }
      }
      return;
    }
    // Glutton's Gulp: hurt and hungry, Dondozo inhales the reef — fish are dragged to its mouth and swallowed
    if (duo) {
      if (e.gulpT > 0) {
        e.gulpT -= dt;
        const m = this.mouthOf(e, focus, this.tmpMouth);
        let nearest: Entity | null = null, nd = C.GULP_RADIUS;
        for (const f of this.alive) {
          if (!this.edibleBy(e, f)) continue;
          const dx = m.x - f.x, dy = m.y - f.y, dz = m.z - f.z; const d = len3(dx, dy, dz);
          if (d < nd) { nd = d; nearest = f; }
          if (d > C.GULP_PULL_R) continue;
          if (d < e.species.size * 0.45 + 0.8) { if (e.gulpN < C.GULP_MAX) this.swallow(e, f); continue; }
          const pull = C.GULP_PULL_SPEED * (1 - d / C.GULP_PULL_R) + 2;
          f.kbx = dx / d * pull; f.kby = dy / d * pull; f.kbz = dz / d * pull; f.kbT = 0.2;
        }
        if (nearest && e.gulpN < C.GULP_MAX) {
          const d = len3(nearest.x - e.x, nearest.y - e.y, nearest.z - e.z) || 1;
          const sp = e.species.burst * BOSS_FIGHT_SPEED_MULT;
          e.dx = (nearest.x - e.x) / d * sp; e.dy = (nearest.y - e.y) / d * sp; e.dz = (nearest.z - e.z) / d * sp; e.maxSpeed = sp;
        } else { e.dx = e.vx * 0.3; e.dy = 0; e.dz = e.vz * 0.3; e.maxSpeed = 1; }
        if (e.gulpT <= 0 && e.gulpN === 0) this.events.push({ type: 'bossHungry', entityId: e.id, speciesId: e.species.id });
        return;
      }
      if (e.hp < e.maxHp * C.GULP_HP && this.time > e.gulpAt && !(cmd && cmd.baitT > 0)) {
        let any = false;
        for (const f of this.alive) if (this.edibleBy(e, f) && len3(f.x - e.x, f.y - e.y, f.z - e.z) < C.GULP_RADIUS) { any = true; break; }
        if (any) { e.gulpT = C.GULP_FOR; e.gulpN = 0; e.gulpAt = this.time + C.GULP_EVERY; return; }
        e.gulpAt = this.time + C.HUNGRY_RETRY;
        this.events.push({ type: 'bossHungry', entityId: e.id, speciesId: e.species.id });
      }
    }
    // Feigned Weakness, Dondozo's half: lurk behind the bait, on the far side from the prey, and hold the charge
    if (cmd && cmd.baitT > 0) {
      const bx = cmd.target.x, bz = cmd.target.z;
      const dx = bx - focus.x, dz = bz - focus.z; const l = Math.hypot(dx, dz) || 1;
      const tx = bx + (dx / l) * C.LURK_BEHIND, tz = bz + (dz / l) * C.LURK_BEHIND, ty = cmd.target.y - e.species.size * 0.2;
      const d = len3(tx - e.x, ty - e.y, tz - e.z) || 1;
      const sp = e.species.speed * 1.2;
      e.dx = (tx - e.x) / d * sp * Math.min(1, d / 4); e.dy = (ty - e.y) / d * sp * Math.min(1, d / 4); e.dz = (tz - e.z) / d * sp * Math.min(1, d / 4);
      e.maxSpeed = sp;
      return;
    }
    // Upstream Surge: it drives a current down a lane — the team is swept back unless braced behind rock —
    // then rushes down the same lane
    if (legion) {
      if (e.surgeT > 0) {
        e.surgeT -= dt;
        const sg = this.surge;
        e.dx = e.vx * 0.2; e.dy = 0; e.dz = e.vz * 0.2; e.maxSpeed = 0.8; e.flashT = 0.15; // braced against its own current
        if (e.surgeT <= 0 || !sg) {
          if (sg) { e.wander.x = sg.dx; e.wander.y = 0; e.wander.z = sg.dz; }
          e.state = 'charging'; e.stateT = COMBAT.CHARGE_TELEGRAPH; e.t1 = 0; // the current WAS the telegraph
          e.surgeT = 0; e.surgeAt = this.time + LEGION.SURGE_EVERY; this.surge = null;
          this.events.push({ type: 'bossSurge', entityId: e.id, phase: 'rush' });
          this.events.push({ type: 'bossCharge', entityId: e.id, targetKind: focusEnt ? 'partner' : 'player' });
        }
        return;
      }
      const dF = len3(focus.x - e.x, focus.y - e.y, focus.z - e.z);
      if (this.time > e.surgeAt && dF < LEGION.SURGE_LEN * 0.8 && dF > 3) {
        const dx = focus.x - e.x, dz = focus.z - e.z; const l = Math.hypot(dx, dz) || 1;
        this.surge = { bossId: e.id, x: e.x, y: e.y, z: e.z, dx: dx / l, dz: dz / l, until: this.time + LEGION.SURGE_PUSH_FOR };
        e.surgeT = LEGION.SURGE_PUSH_FOR;
        this.events.push({ type: 'bossSurge', entityId: e.id, phase: 'start' });
        return;
      }
    }
    // brawl: keep mid range from the focus, cast whenever ready
    e.t2 -= dt;
    // a leaderless Dondozo loses the plot now and then: swims off toward nothing in particular
    if (dumb) {
      if (e.dumbT <= 0 && this.rng.next() < dt / C.DUMB_WANDER_EVERY) {
        e.dumbT = C.DUMB_WANDER_FOR;
        const a = this.rng.next() * Math.PI * 2;
        e.target.x = e.x + Math.cos(a) * 15; e.target.y = e.y + (this.rng.next() - 0.5) * 4; e.target.z = e.z + Math.sin(a) * 15;
      }
      if (e.dumbT > 0) { focus = e.target; focusEnt = null; }
    }
    const d = len3(focus.x - e.x, focus.y - e.y, focus.z - e.z);
    if (e.t2 <= 0 && d < 40 && !(dumb && e.dumbT > 0)) {
      // wind up a charge toward the focus — on the commander's order, or blindly
      e.state = 'charging'; e.stateT = 0; e.t1 = 0;
      let dx = focus.x - e.x, dy = focus.y - e.y, dz = focus.z - e.z;
      if (dumb) { // a dumb lunge: aimed off by up to DUMB_AIM_ERR either way
        const err = (this.rng.next() * 2 - 1) * C.DUMB_AIM_ERR, c = Math.cos(err), sn = Math.sin(err);
        const rx = dx * c - dz * sn, rz = dx * sn + dz * c; dx = rx; dz = rz;
      }
      const l = len3(dx, dy, dz) || 1;
      e.wander.x = dx / l; e.wander.y = dy / l; e.wander.z = dz / l;
      if (cmd) { cmd.orderT = 0.9; cmd.talkT = 1.0; cmd.flashT = 0.25; this.events.push({ type: 'bossOrder', entityId: cmd.id, bossId: e.id }); }
      this.events.push({ type: 'bossCharge', entityId: e.id, targetKind: focusEnt ? 'partner' : 'player' });
      return;
    }
    let hold = 7 + e.species.size * 0.6;
    // Closing in (2026-12-04): when no READY move reaches from the hold — Heavy Slam, Crunch and Body Slam are contact
    // moves — the boss comes in to the nearest ready move's reach, and drifts back out once it has used it
    {
      const kit = kitOf(e); let near = Infinity, fromHold = false;
      for (const i of [0, 1] as const) { if (!this.moves.ready(e, i)) continue; const r = effectiveRange(e, kit[i]) + e.species.size * 0.5 + 0.5; if (r >= hold) fromHold = true; near = Math.min(near, r); }
      if (!fromHold && near < hold) hold = Math.max(1.5, near - 0.5);
    }
    const k = (d - hold) / (d || 1);
    // swagger: a boss in a fight moves half again as fast — and one far out of position (back from a charge) closes at its burst
    const cruise = e.species.speed * 1.5;
    const sp = (d > hold + 5 ? Math.max(cruise, e.species.burst) : cruise) * BOSS_FIGHT_SPEED_MULT * (dumb ? C.DUMB_SPEED_MULT : 1);
    e.dx = (focus.x - e.x) * k * 0.35 + Math.sin(this.time * 0.7 + e.phase) * 0.4;
    e.dy = (focus.y - e.y) * k * 0.25;
    e.dz = (focus.z - e.z) * k * 0.35 + Math.cos(this.time * 0.6 + e.phase) * 0.4;
    e.maxSpeed = sp;
    // stay near the lair
    const dh = len3(e.home.x - e.x, 0, e.home.z - e.z);
    if (dh > 45) { e.dx += (e.home.x - e.x) * 0.05; e.dz += (e.home.z - e.z) * 0.05; }
    // cast at partners in range, or the player
    const slot = this.moves.pickMove(e, d, false, !focusEnt);
    if (slot !== -1 && d < 20 && this.moves.cast(e, slot, focusEnt ? { kind: 'entity', id: focusEnt.id } : { kind: 'player' }) && legion && e.respectN > 0) {
      e.respectN = 0; e.atkStageUntil = this.time + 1.5; // Last Respects rides this one move, then it is spent
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Wailord — the Float Whale (FLOAT_WHALE: quick, always attacking, hard to kill — USER RULING 2026-12-23)
  // ---------------------------------------------------------------------------------------------

  /** Breaching Shock rings in flight: where the whale crashed, seconds since, and who the ring has already reached
   *  (entity ids, −2 the trainer). Read by the renderer for the ring on the swell. */
  shocks: { bossId: number; x: number; z: number; t: number; hit: Set<number> }[] = [];
  /** Wailord's pod: Wailmer id → the Wailord it answers to. */
  podOf = new Map<number, number>();

  private newWhale(): WhaleState {
    return {
      mode: 'brawl', t: 0, dur: 0, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, h: 0,
      lastAtk: 0, lastCast: 0, bigAt: 0, lungs: false, beat: 0, herdAt: 0, rushId: -1, chain: 0, second: false, bounceAt: 0, hpMark: 0, markAt: 0, way: 1, focusId: -2,
      herdUntil: 0, herdX: 0, herdY: 0, herdZ: 0, herdIds: [], herdBroken: false, fed: 0, struck: [],
      snapIds: [], snapAt: -99, snapNext: 0, kills: 0,
      pod: false, protectMult: 0, protectId: -1, amnesia: 0, amnesiaUntil: 0, spDef0: 0,
    };
  }

  private whaleMode(e: Entity, mode: WhaleState['mode']) { const w = e.whale!; w.mode = mode; w.t = 0; e.state = mode === 'windup' || mode === 'run' || mode === 'air' || mode === 'rush' ? 'charging' : 'wander'; e.stateT = 0; }

  /** The highest a swimming whale's centre goes (the reef's surface clamp). */
  private whaleTop(e: Entity): number { return -Math.max(0.8, e.species.size * 0.45); }

  /** A charge-class hit on the trainer (the numbers every boss's charge uses), scaled. */
  private whaleHitPlayer(e: Entity, scale: number, moveId: string) {
    const [lo, hi] = COMBAT.CHARGE_PLAYER_DAMAGE;
    const dmg = Math.round((lo + this.rng.next() * (hi - lo)) * BOSS_ATK_MULT * scale);
    if (dmg <= 0) return;
    this.events.push({ type: 'playerHit', casterId: e.id, moveId, damage: dmg });
    this.onPlayerDamage(dmg, e.id, moveId);
  }

  /** Its prey: the companion that hurt the pod; else the most wounded companion within CHASE_R ("when chasing prey");
   *  else whoever of the team is nearest. Returns the entity, or null for the trainer. */
  private whalePrey(e: Entity): Entity | null {
    const w = e.whale!, W = FLOAT_WHALE, p = this.player;
    if (w.protectId >= 0) { const c = this.byId.get(w.protectId); if (c && c.role === 'partner' && c.state !== 'ko' && c.state !== 'removed') return c; w.protectId = -1; w.protectMult = 0; }
    let weak: Entity | null = null, weakK = 0.999, near: Entity | null = null, nearD = len3(p.x - e.x, p.y - e.y, p.z - e.z) + 4;
    for (const pt of this.alive) {
      if (pt.role !== 'partner' || pt.state === 'ko') continue;
      const d = len3(pt.x - e.x, pt.y - e.y, pt.z - e.z);
      if (d < nearD) { nearD = d; near = pt; }
      const k = pt.hp / pt.maxHp;
      if (d < W.CHASE_R && k < weakK) { weakK = k; weak = pt; }
    }
    return weak ?? near;
  }

  /** Fire a move at its prey now: the ready one, or — `waive` — the in-reach one with the least cooldown left. */
  private whaleCast(e: Entity, prey: Entity | null, d: number, waive: boolean): boolean {
    const w = e.whale!;
    if (e.stunT > 0 || e.castAt > this.time) return false;
    const kit = kitOf(e);
    const reach = Math.max(effectiveRange(e, kit[0]), effectiveRange(e, kit[1])) + e.species.size * 0.5 + 0.5;
    if (d > reach && w.protectMult <= 0) {
      // its prey is out of reach: whoever of the team IS in reach takes this one, while it closes on the prey
      const p = this.player; let bd = len3(p.x - e.x, p.y - e.y, p.z - e.z), best: Entity | null = null;
      for (const pt of this.alive) {
        if (pt.role !== 'partner' || pt.state === 'ko') continue;
        const pd = len3(pt.x - e.x, pt.y - e.y, pt.z - e.z);
        if (pd < bd) { bd = pd; best = pt; }
      }
      if (bd > reach) return false;
      prey = best; d = bd;
    }
    let slot = this.moves.pickMove(e, d, false, true);
    if (slot === -1 && waive) {
      for (const i of [0, 1] as const) {
        if (kit[i].kind !== 'damage' || d > effectiveRange(e, kit[i]) + e.species.size * 0.5 + 0.5) continue;
        if (slot === -1 || e.mcd[i] < e.mcd[slot]) slot = i;
      }
      if (slot !== -1) e.mcd[slot] = 0;
    }
    if (slot === -1) return false;
    if (w.protectMult > 0) { e.atkStage = w.protectMult; e.atkStageUntil = this.time + 1.5; } // The pod protects its own: this one move
    if (!this.moves.cast(e, slot, prey ? { kind: 'entity', id: prey.id } : { kind: 'player' })) return false;
    w.lastAtk = w.lastCast = this.time; w.protectMult = 0; w.protectId = -1;
    return true;
  }

  /** The Float Whale's fight, every frame (the scripted arcs are whaleScripted's): sets where it wants to swim and
   *  fires its attacks. */
  private whaleTick(e: Entity, dt: number) {
    const w = e.whale!, W = FLOAT_WHALE, p = this.player;
    const t = BOSS_TUNING[e.species.id];
    const size = e.species.size, top = this.whaleTop(e);
    if (w.lastAtk === 0) { // the fight opens
      w.lastAtk = this.time; w.bigAt = this.time + (3 + this.rng.next() * 2) / BOSS_ATTACK_RATE_MULT;
      w.hpMark = e.hp; w.markAt = this.time; w.way = e.phase > Math.PI ? 1 : -1; w.snapNext = this.time + W.SNAP_FIRST;
      if (e.state === 'rest') { e.state = 'wander'; e.stateT = 0; }
    }
    w.t += dt;
    // ---- once a fight: the pod, and Amnesia
    if (!w.pod && e.hp <= e.maxHp * W.POD_HP) this.whalePod(e);
    if (w.amnesia === 0 && e.hp <= e.maxHp * W.AMNESIA_HP) {
      w.amnesia = 1; w.amnesiaUntil = this.time + W.AMNESIA_FOR; w.spDef0 = e.cs.spDef;
      e.cs = { ...e.cs, spDef: e.cs.spDef * W.AMNESIA_SPDEF }; e.armor.spDef = 1; e.veilT = e.veilDur = 1.2; e.hpBarT = GAME.HEALTH_BAR_TTL;
      this.events.push({ type: 'bossAmnesia', entityId: e.id, phase: 'start' });
    }
    this.herdTick(e, dt);
    this.whaleSnap(e);
    // ---- its prey
    const prey = this.whalePrey(e);
    const focus: Vec3 = prey ?? p;
    w.focusId = prey ? prey.id : -2;
    let hx = focus.x - e.x, hz = focus.z - e.z, hd = Math.hypot(hx, hz);
    const d = len3(hx, focus.y - e.y, hz);
    if (hd < 0.5) { hx = Math.cos(e.phase * 3 + w.way); hz = Math.sin(e.phase * 3 + w.way); hd = 1; } // right over (or under) its prey, as after a ram: any way out will do
    const cruise = e.species.speed * 1.5 * BOSS_FIGHT_SPEED_MULT * W.PACE, burst = e.species.burst * BOSS_FIGHT_SPEED_MULT * W.BURST;
    const charge = t.chargeSpeed * 1.9 * BOSS_FIGHT_SPEED_MULT;
    const lowY = (x: number, z: number) => floorY(x, z) + size * 0.5 + 1;
    /** Circle the prey at ORBIT_R, at `pace` × its cruise; far out of position it closes at its burst. */
    const circle = (pace: number) => {
      const far = hd > W.ORBIT_R + 6;
      const sp = (far ? burst : cruise) * pace;
      const radial = Math.max(-1, Math.min(1, (hd - W.ORBIT_R) / 4));
      const tk = far ? 0.25 : 0.85, rk = far ? 1 : 0.6;
      e.dx = ((-hz / hd) * w.way * tk + (hx / hd) * radial * rk) * sp;
      e.dz = ((hx / hd) * w.way * tk + (hz / hd) * radial * rk) * sp;
      const ty = Math.max(lowY(e.x, e.z), Math.min(top - 0.5, focus.y));
      e.dy = Math.max(-sp * 0.6, Math.min(sp * 0.6, (ty - e.y) * 0.9));
      e.maxSpeed = sp;
      // stay near the lair
      const dh = Math.hypot(e.home.x - e.x, e.home.z - e.z);
      if (dh > 45) { e.dx += (e.home.x - e.x) * 0.05; e.dz += (e.home.z - e.z) * 0.05; }
      if (this.rng.next() < dt / 8) w.way = -w.way; // it comes about now and then
    };

    /** The charge at the team: straight at its prey, and through. */
    const rush = () => {
      const gx = focus.x - e.x, gy = focus.y - e.y, gz = focus.z - e.z, gl = len3(gx, gy, gz);
      if (gl > 0.5) { w.x0 = gx / gl; w.y0 = gy / gl; w.z0 = gz / gl; } else { w.x0 = hx / hd; w.y0 = 0; w.z0 = hz / hd; }
      w.rushId = prey ? prey.id : -2; w.h = prey ? 0 : 1; // a companion is run down; the trainer gets a straight line to swim out of
      w.x1 = focus.x; w.y1 = focus.y; w.z1 = focus.z;
      w.struck.length = 0; w.lastAtk = this.time;
      this.whaleMode(e, 'rush');
      this.events.push({ type: 'bossRush', entityId: e.id, targetId: w.rushId, x: e.x, y: e.y, z: e.z, size });
    };

    switch (w.mode) {
      case 'windup': {
        // the usual glow, still circling and still firing — then the run for the surface
        circle(1); e.flashT = 0.2;
        if (this.time - w.lastCast >= W.CAST_GAP && d < 22) this.whaleCast(e, prey, d, this.time - w.lastAtk > W.CAST_EVERY - W.CAST_SLACK); // (a wind-up that follows a charge closely must not stretch the gap)
        if (w.t >= COMBAT.CHARGE_TELEGRAPH) {
          // one more as it goes: the leap lands inside CAST_EVERY of it. Nobody in reach yet → it keeps closing a moment longer
          if (!this.whaleCast(e, prey, d, true) && this.time - w.lastAtk > 0.5 && w.t < COMBAT.CHARGE_TELEGRAPH + 1.5) return;
          // the leap lands on the spot above its prey as it leaves the water, launched BREACH_SPAN short of it
          const span = Math.min(W.BREACH_SPAN, hd);
          w.x1 = focus.x; w.z1 = focus.z;
          w.x0 = focus.x - (hx / hd) * span; w.z0 = focus.z - (hz / hd) * span;
          this.whaleMode(e, 'run');
        }
        return;
      }
      case 'run': {
        const ax = w.x0 - e.x, az = w.z0 - e.z, ay = top + 2 - e.y, al = len3(ax, ay, az) || 1;
        e.dx = ax / al * charge; e.dy = ay / al * charge; e.dz = az / al * charge; e.maxSpeed = charge; e.wakeT = 0.6;
        if ((e.y > top - 0.7 && Math.hypot(ax, az) < 4) || w.t > W.RUN_MAX) {
          let lx = w.x1 - e.x, lz = w.z1 - e.z; const ll = Math.hypot(lx, lz);
          if (ll > 16) { lx *= 16 / ll; lz *= 16 / ll; }
          w.x0 = e.x; w.y0 = e.y; w.z0 = e.z; w.x1 = e.x + lx; w.z1 = e.z + lz; w.y1 = top;
          w.h = W.BREACH_HEIGHT[0] + this.rng.next() * (W.BREACH_HEIGHT[1] - W.BREACH_HEIGHT[0]) - top; // the apex above the swell, measured from the clamp
          w.dur = W.AIR_FOR;
          this.whaleMode(e, 'air');
          this.events.push({ type: 'bossBreach', entityId: e.id, phase: 'launch', x: e.x, z: e.z, size, second: w.second });
        }
        return;
      }
      case 'recover': {
        // softened and not attacking, but swimming throughout (never a statue). A hungry whale with its herd in front of
        // it waits out BREACH_RECOVERY and gulps; otherwise RUSH_AFTER is all the breath it takes before it charges the team
        circle(0.6);
        e.defStage = 0.75; e.defStageUntil = this.time + 0.3;
        // (once it has waited past RUSH_AFTER it is waiting for its meal: what a bite on the reef heals meanwhile — the
        // Terror of the Reef — does not lift it back over GULP_HP and call the gulp off)
        const meal = (e.hp < e.maxHp * W.GULP_HP || w.t > W.RUSH_AFTER + 0.05) && this.time < w.herdUntil && !w.herdBroken && w.herdIds.length > 0;
        if (w.t >= (meal ? W.BREACH_RECOVERY : W.RUSH_AFTER)) {
          if (meal) {
            // the One Gulp: straight through the ball, mouth open
            const gx = w.herdX - e.x, gy = w.herdY - e.y, gz = w.herdZ - e.z, gl = len3(gx, gy, gz) || 1;
            w.x0 = gx / gl; w.y0 = gy / gl; w.z0 = gz / gl; w.x1 = w.herdX; w.y1 = w.herdY; w.z1 = w.herdZ;
            w.fed = 0; w.struck.length = 0; w.lastAtk = this.time;
            this.whaleMode(e, 'gulp');
            this.events.push({ type: 'bossGulpRun', entityId: e.id, herded: w.herdIds.length });
          } else rush();
        }
        return;
      }
      case 'rush': {
        const sp = charge * W.RUSH_SPEED, pr = size * 0.55 + 1.1;
        if (w.h === 0) {
          // still closing: it follows its prey until its body reaches it, then holds that line
          const tg = this.byId.get(w.rushId);
          if (tg && tg.role === 'partner' && tg.state !== 'ko' && tg.state !== 'removed') {
            const gx = tg.x - e.x, gy = tg.y - e.y, gz = tg.z - e.z, gl = len3(gx, gy, gz);
            if (gl > pr) { w.x0 = gx / gl; w.y0 = gy / gl; w.z0 = gz / gl; w.x1 = tg.x; w.y1 = tg.y; w.z1 = tg.z; } else w.h = 1;
          } else w.h = 1;
        }
        e.dx = w.x0 * sp; e.dy = w.y0 * sp; e.dz = w.z0 * sp; e.maxSpeed = sp; e.wakeT = 0.6;
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko' || w.struck.includes(pt.id) || len3(pt.x - e.x, pt.y - e.y, pt.z - e.z) > pr) continue;
          w.struck.push(pt.id);
          this.damageAbs(pt, Math.round(pt.maxHp * W.RUSH_DMG), e.id, 'physical');
          const side = (pt.x - e.x) * -w.z0 + (pt.z - e.z) * w.x0 >= 0 ? 1 : -1;
          pt.kbx = -w.z0 * side * W.BOUNCE_KB; pt.kby = 2; pt.kbz = w.x0 * side * W.BOUNCE_KB; pt.kbT = 0.4;
        }
        if (!w.struck.includes(-2) && len3(p.x - e.x, p.y - e.y, p.z - e.z) < pr) { w.struck.push(-2); this.whaleHitPlayer(e, W.RUSH_DMG / 0.9, 'rush'); }
        this.whaleTrample(e, pr, W.REEF_RAM_DMG, 'ram');
        const past = (e.x - w.x1) * w.x0 + (e.y - w.y1) * w.y0 + (e.z - w.z1) * w.z0;
        if (past > W.RUSH_PAST || w.t > W.RUSH_MAX) this.whaleMode(e, 'brawl');
        return;
      }
      case 'gulp': {
        const sp = charge * W.GULP_SPEED;
        e.dx = w.x0 * sp; e.dy = w.y0 * sp; e.dz = w.z0 * sp; e.maxSpeed = sp; e.wakeT = 0.5;
        const mx = e.x + w.x0 * size * 0.35, my = e.y + w.y0 * size * 0.35, mz = e.z + w.z0 * size * 0.35;
        for (let i = w.herdIds.length - 1; i >= 0; i--) {
          const f = this.byId.get(w.herdIds[i]);
          if (!f || !this.edibleBy(e, f)) { w.herdIds.splice(i, 1); continue; }
          if (w.fed < W.GULP_MAX && len3(f.x - mx, f.y - my, f.z - mz) < size * 0.45 + 1.2) { this.swallow(e, f, W.GULP_HEAL); w.fed++; w.herdIds.splice(i, 1); }
        }
        // anyone of the team in the lane takes the body and is thrown aside
        const pr = size * 0.55 + 1.1;
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko' || w.struck.includes(pt.id) || len3(pt.x - e.x, pt.y - e.y, pt.z - e.z) > pr) continue;
          w.struck.push(pt.id);
          this.damageAbs(pt, Math.round(pt.maxHp * W.GULP_BODY_DMG), e.id, 'physical');
          const side = (pt.x - e.x) * -w.z0 + (pt.z - e.z) * w.x0 >= 0 ? 1 : -1;
          pt.kbx = -w.z0 * side * W.BOUNCE_KB; pt.kby = 2; pt.kbz = w.x0 * side * W.BOUNCE_KB; pt.kbT = 0.4;
        }
        if (!w.struck.includes(-2) && len3(p.x - e.x, p.y - e.y, p.z - e.z) < pr) { w.struck.push(-2); this.whaleHitPlayer(e, W.GULP_BODY_DMG / 0.9, 'gulp'); }
        this.whaleTrample(e, pr, W.REEF_RAM_DMG, 'ram');
        const past = (e.x - w.x1) * w.x0 + (e.y - w.y1) * w.y0 + (e.z - w.z1) * w.z0;
        if (past > 6 || w.t > 2.5) {
          if (w.fed === 0) this.events.push({ type: 'bossHungry', entityId: e.id, speciesId: e.species.id });
          w.herdUntil = 0; w.herdIds.length = 0;
          this.whaleMode(e, 'brawl');
        }
        return;
      }
      default: break; // brawl
    }

    // ---- brawl: circle, fire, and never be pinned
    circle(1);
    // Bounce: out of a crowd, or out from under a beating
    if (this.time - w.markAt > W.CROWD_WINDOW) { w.hpMark = e.hp; w.markAt = this.time; }
    if (this.time >= w.bounceAt && this.time < w.bigAt) { // (a breach that is due goes first: that leap takes it out of the crowd as well, and keeps the beat)
      let crowd = 0, cx = 0, cz = 0;
      const cr = W.CROWD_R + size * 0.5;
      for (const pt of this.alive) {
        if (pt.role !== 'partner' || pt.state === 'ko') continue;
        if (len3(pt.x - e.x, pt.y - e.y, pt.z - e.z) < cr) { crowd++; cx += pt.x; cz += pt.z; }
      }
      const beaten = w.hpMark - e.hp >= e.maxHp * W.CROWD_DMG;
      if (crowd >= W.CROWD_N || beaten) {
        // away from the crowd (from its prey, if nobody is that close), kept inside its lair's leash
        let ax = crowd ? e.x - cx / crowd : -hx, az = crowd ? e.z - cz / crowd : -hz; let al = Math.hypot(ax, az);
        if (al < 0.5) { ax = Math.cos(e.phase * 7 + this.time); az = Math.sin(e.phase * 7 + this.time); al = 1; }
        ax /= al; az /= al;
        if (Math.hypot(e.x + ax * W.BOUNCE_DIST - e.home.x, e.z + az * W.BOUNCE_DIST - e.home.z) > 45) { ax = -ax; az = -az; }
        w.x0 = e.x; w.y0 = e.y; w.z0 = e.z;
        w.x1 = e.x + ax * W.BOUNCE_DIST; w.z1 = e.z + az * W.BOUNCE_DIST;
        w.y1 = Math.max(lowY(w.x1, w.z1), Math.min(top, e.y + 2));
        w.h = Math.min(W.BOUNCE_H, Math.max(0.5, top - Math.max(w.y0, w.y1))); w.dur = W.BOUNCE_FOR;
        // the launch throws everyone at its hide back
        const reach = size * 0.5 + W.BOUNCE_REACH; let thrown = 0;
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko') continue;
          const kx = pt.x - e.x, ky = pt.y - e.y, kz = pt.z - e.z, kd = len3(kx, ky, kz) || 1;
          if (kd > reach) continue;
          this.damageAbs(pt, Math.round(pt.maxHp * W.BOUNCE_DMG), e.id, 'physical');
          pt.kbx = kx / kd * W.BOUNCE_KB; pt.kby = ky / kd * W.BOUNCE_KB * 0.4; pt.kbz = kz / kd * W.BOUNCE_KB; pt.kbT = 0.5; thrown++;
        }
        if (len3(p.x - e.x, p.y - e.y, p.z - e.z) < reach) { this.whaleHitPlayer(e, W.BOUNCE_PLAYER_DMG, 'bounce'); thrown++; }
        w.struck.length = 0; this.whaleTrample(e, reach, W.REEF_BOUNCE_DMG, 'bounce');
        w.bounceAt = this.time + W.BOUNCE_EVERY; w.hpMark = e.hp; w.markAt = this.time; w.lastAtk = this.time;
        this.whaleMode(e, 'bounce');
        this.events.push({ type: 'bossBounce', entityId: e.id, x: e.x, y: e.y, z: e.z, size, thrown });
        return;
      }
    }
    // the big attacks: a breach every BREACH_EVERY s (wind-up to wind-up); every SOUND_NTH-th it goes down on that breath
    if (e.stunT <= 0 && (w.lungs || (this.time >= w.bigAt && d < 45))) {
      if (w.lungs) {
        // straight under off the crash (or with one more move as it goes: the ram comes inside CAST_EVERY of its last attack)
        if (this.time - w.lastAtk <= 0.5 || this.whaleCast(e, prey, d, true) || w.t > 1.5) {
          w.lungs = false; w.h = 0; w.struck.length = 0;
          e.shelterT = W.SOUND_FOR; // out of reach from this instant
          this.whaleMode(e, 'sound');
          this.events.push({ type: 'bossSound', entityId: e.id, phase: 'dive', x: e.x, y: e.y, z: e.z, size });
          return;
        }
      } else if (d >= 20) {
        // its breach is due but a gulp or a charge carried it out of its moves' reach: it charges back at the team, and breaches from there
        if (e.castAt <= this.time && this.time - w.lastAtk > 0.6) { rush(); return; }
      } else {
        w.chain = e.hp < e.maxHp * W.DOUBLE_HP ? 1 : 0; w.second = false;
        w.bigAt = this.time + W.BREACH_EVERY;
        this.whaleMode(e, 'windup');
        this.events.push({ type: 'bossBreach', entityId: e.id, phase: 'windup', x: e.x, z: e.z, size, second: false });
        return;
      }
    }
    // its moves: one at least every CAST_EVERY s — a cooldown is waived before it comes to that
    const sinceCast = this.time - w.lastCast, overdue = this.time - w.lastAtk > W.CAST_EVERY - W.CAST_SLACK;
    if (w.protectMult > 0 || sinceCast >= W.CAST_GAP) {
      // …and with the whole team out of its moves' reach (a gulp or a charge carried it off), the attack that is due is a charge back at them
      if (!this.whaleCast(e, prey, d, w.protectMult > 0 || overdue) && overdue && e.stunT <= 0 && e.castAt <= this.time) rush();
    }
  }

  /** The scripted arcs: the leap, the Bounce, the shadow on the sand and the ram from below. True while one owns the
   *  whale's position this frame. */
  private whaleScripted(e: Entity, dt: number): boolean {
    const w = e.whale!, W = FLOAT_WHALE, p = this.player;
    // too big to be held: a whirlpool cannot spin it, and a stun or a freeze is shrugged off inside STUN_CAP
    if (e.trap.t > 0) e.trap.t = 0;
    if (e.stunT > W.STUN_CAP) e.stunT = W.STUN_CAP;
    if (e.frozenT > W.STUN_CAP) e.frozenT = W.STUN_CAP;
    if (w.amnesia === 1 && this.time >= w.amnesiaUntil) { // (here, not in whaleTick: it must run out on time in the air and on the sand too)
      w.amnesia = 2; e.cs = { ...e.cs, spDef: w.spDef0 };
      this.events.push({ type: 'bossAmnesia', entityId: e.id, phase: 'end' });
    }
    if (w.mode !== 'air' && w.mode !== 'bounce' && w.mode !== 'sound' && w.mode !== 'rise') return false;
    if (w.snapIds.length) this.snapRelease(e); // (a Bounce out of a crowd mid-snap: the jaws shut early)
    const size = e.species.size, top = this.whaleTop(e);
    const px = e.x, py = e.y, pz = e.z;
    w.t += dt;
    if (w.mode === 'air' || w.mode === 'bounce') {
      const k = Math.min(1, w.t / w.dur);
      e.x = w.x0 + (w.x1 - w.x0) * k; e.z = w.z0 + (w.z1 - w.z0) * k;
      e.y = w.y0 + (w.y1 - w.y0) * k + 4 * w.h * k * (1 - k);
      if (k >= 1) { if (w.mode === 'air') this.whaleSplash(e); else this.whaleMode(e, 'brawl'); }
    } else if (w.mode === 'sound') {
      // an untargetable shadow sliding over the sand beneath its prey; the spot is locked RISE_WARN before it rises
      const prey = this.whalePrey(e); const focus: Vec3 = prey ?? p;
      const left = W.SOUND_FOR - w.t;
      if (left <= W.RISE_WARN && w.h === 0) {
        w.h = 1; w.x1 = focus.x; w.z1 = focus.z; w.y1 = Math.min(top, focus.y + size * 0.2);
        this.events.push({ type: 'bossSound', entityId: e.id, phase: 'warn', x: w.x1, y: focus.y, z: w.z1, size });
      }
      const tx = w.h ? w.x1 : focus.x, tz = w.h ? w.z1 : focus.z;
      const dx = tx - e.x, dz = tz - e.z, dh = Math.hypot(dx, dz);
      const step = Math.min(dh, W.SOUND_SPEED * dt);
      if (dh > 1e-3) { e.x += dx / dh * step; e.z += dz / dh * step; }
      const fy = floorY(e.x, e.z) + size * 0.45;
      e.y = Math.max(fy, e.y - W.RISE_SPEED * dt); // the plunge to the sand
      e.shelterT = Math.max(0.02, left); // nothing reaches it (the path Tatsugiri's shelter takes)
      if (left <= 0) {
        e.shelterT = 0; w.struck.length = 0; w.lastAtk = this.time;
        this.whaleMode(e, 'rise');
        this.events.push({ type: 'bossSound', entityId: e.id, phase: 'ram', x: e.x, y: w.y1, z: e.z, size });
      }
    } else {
      // the ram: straight up beneath the spot — its own Dive
      e.y = Math.min(w.y1, e.y + W.RISE_SPEED * dt); e.wakeT = 0.6;
      const pr = size * 0.55 + 1.1, reachY = size * 0.6;
      if (!w.struck.includes(-2) && Math.hypot(p.x - e.x, p.z - e.z) < pr && Math.abs(p.y - e.y) < reachY) { w.struck.push(-2); this.whaleHitPlayer(e, 1, 'ram'); }
      for (const pt of this.alive) {
        if (pt.role !== 'partner' || pt.state === 'ko' || w.struck.includes(pt.id)) continue;
        if (Math.hypot(pt.x - e.x, pt.z - e.z) < pr && Math.abs(pt.y - e.y) < reachY) {
          w.struck.push(pt.id);
          this.damageAbs(pt, Math.round(pt.maxHp * 0.4 * COMBAT.CHARGE_COMPANION_MULT * BOSS_ATK_MULT), e.id, 'physical');
        }
      }
      this.whaleTrample(e, pr, W.REEF_RAM_DMG, 'ram', reachY);
      if (e.y >= w.y1 - 1e-3) this.whaleMode(e, 'brawl');
    }
    if (dt > 0) { e.vx = (e.x - px) / dt; e.vy = (e.y - py) / dt; e.vz = (e.z - pz) / dt; }
    e.dx = e.vx; e.dy = e.vy; e.dz = e.vz;
    return true;
  }

  /** The crash: the body's own hit, the shock ring, the herd — and a breath. */
  private whaleSplash(e: Entity) {
    const w = e.whale!, W = FLOAT_WHALE, p = this.player, size = e.species.size;
    const shock = { bossId: e.id, x: e.x, z: e.z, t: 0, hit: new Set<number>() };
    // anything under the falling body takes the full charge hit, at any depth
    const pr = size * 0.55 + 1.1;
    if (Math.hypot(p.x - e.x, p.z - e.z) < pr) { shock.hit.add(-2); this.whaleHitPlayer(e, 1, 'breach'); }
    for (const pt of this.alive) {
      if (pt.role !== 'partner' || pt.state === 'ko' || Math.hypot(pt.x - e.x, pt.z - e.z) >= pr) continue;
      shock.hit.add(pt.id);
      this.damageAbs(pt, Math.round(pt.maxHp * 0.4 * COMBAT.CHARGE_COMPANION_MULT * BOSS_ATK_MULT), e.id, 'physical');
    }
    // …and of the reef, down to where the shock dies: crushed. Everything the splash can reach runs from it
    for (const f of this.alive) {
      const fd = Math.hypot(f.x - e.x, f.z - e.z);
      if (fd >= W.SHOCK_R || f.role === 'partner' || f.isBoss) continue;
      if (fd < pr && GAME.SURFACE_Y - f.y < W.SHOCK_SAFE_DEPTH && this.whaleVictim(e, f)) { shock.hit.add(f.id); this.whaleMaul(e, f, 1, 'crush'); continue; }
      if (this.fearful(f)) { this.fear.set(f.id, Math.max(this.fear.get(f.id) ?? 0, this.time + W.CRASH_FEAR_FOR)); f.nextThink = Math.min(f.nextThink, this.time); }
    }
    this.shocks.push(shock);
    const last = w.chain <= 0; // the crash that ends this breach (a double's second)
    w.lastAtk = this.time;
    if (last) { w.beat++; w.lungs = w.beat % W.SOUND_NTH === 0; } // it breathed as it leapt: every SOUND_NTH-th time it goes down on that breath
    this.events.push({ type: 'bossBreach', entityId: e.id, phase: 'splash', x: e.x, z: e.z, size, second: w.second });
    // The Herd: the splash drives the reef into a ball ahead of it (HERD_EVERY apart, and not on a sounding's breath)
    const hx = w.x1 - w.x0, hz = w.z1 - w.z0, hl = Math.hypot(hx, hz);
    const ax = hl > 0.5 ? hx / hl : Math.cos(e.phase * 5), az = hl > 0.5 ? hz / hl : Math.sin(e.phase * 5);
    const cands: { f: Entity; d: number }[] = [];
    const herding = last && !w.lungs && this.time >= w.herdAt;
    for (const f of this.alive) {
      if (!herding || !this.herdable(e, f)) continue;
      const d = Math.hypot(f.x - e.x, f.z - e.z);
      if (d < W.HERD_R) cands.push({ f, d });
    }
    cands.sort((a, b) => a.d - b.d);
    if (herding) { w.herdIds = cands.slice(0, W.HERD_MAX).map((c) => c.f.id); w.herdBroken = false; for (const id of w.herdIds) shock.hit.add(id); } // (the herd rides the splash into its ball: the ring passes it by)
    if (herding && w.herdIds.length) {
      w.herdAt = this.time + W.HERD_EVERY;
      w.herdX = e.x + ax * W.HERD_AHEAD; w.herdZ = e.z + az * W.HERD_AHEAD;
      w.herdY = Math.max(floorY(w.herdX, w.herdZ) + 3, -Math.max(8, Math.min(16, -this.player.y)));
      w.herdUntil = this.time + W.HERD_HOLD;
      this.events.push({ type: 'bossHerd', entityId: e.id, phase: 'gather', count: w.herdIds.length, x: w.herdX, y: w.herdY, z: w.herdZ });
    } else if (herding) w.herdUntil = 0;
    if (w.chain > 0) {
      // the double breach: straight into a second, short wind-up — no recovery between
      w.chain--;
      this.whaleMode(e, 'windup'); w.t = COMBAT.CHARGE_TELEGRAPH - W.DOUBLE_WINDUP; w.second = true;
      this.events.push({ type: 'bossBreach', entityId: e.id, phase: 'windup', x: e.x, z: e.z, size, second: true });
    } else {
      this.whaleMode(e, w.lungs ? 'brawl' : 'recover'); // the sounding starts from the brawl, at once
      if (!w.lungs) this.snapStart(e); // its jaws open as it lands (the bite it carries into its charge): the reef in reach is dragged into them
    }
  }

  /** What the splash can herd (and the whale swallow): Dondozo's food rule, and never its own kind or one in a hole. */
  private herdable(boss: Entity, f: Entity): boolean {
    return this.edibleBy(boss, f) && f.species.id !== 'wailmer' && !f.chestGuard && !f.lured && !underSand(f) && !isDiving(f) && f.trap.t <= 0;
  }

  /** The herd, every frame while it holds: each one is drawn to the ball; the trainer swimming into it, or a ball
   *  catching one of them, scatters it. */
  private herdTick(e: Entity, dt: number) {
    const w = e.whale!, W = FLOAT_WHALE;
    void dt;
    if (!w.herdIds.length) return;
    if (this.time >= w.herdUntil && w.mode !== 'gulp') { w.herdIds.length = 0; return; }
    if (w.herdBroken) return;
    const p = this.player;
    let broken = len3(p.x - w.herdX, p.y - w.herdY, p.z - w.herdZ) < W.HERD_BALL_R + W.HERD_BREAK_R;
    for (let i = w.herdIds.length - 1; i >= 0; i--) {
      const f = this.byId.get(w.herdIds[i]);
      if (f && (f.state === 'captureAttempt' || f.state === 'caught')) broken = true;
      if (!f || !this.herdable(e, f)) { w.herdIds.splice(i, 1); continue; }
      const dx = w.herdX - f.x, dy = w.herdY - f.y, dz = w.herdZ - f.z, d = len3(dx, dy, dz) || 1;
      if (d > W.HERD_BALL_R) { const pull = W.HERD_PULL * Math.min(1, d / 8) + 2; f.kbx = dx / d * pull; f.kby = dy / d * pull; f.kbz = dz / d * pull; f.kbT = 0.2; }
    }
    if (broken) this.herdBreak(e);
  }

  /** The team broke the ball: the herd scatters and the whale gets no meal. */
  private herdBreak(e: Entity) {
    const w = e.whale!;
    if (w.herdBroken || !w.herdIds.length) return;
    w.herdBroken = true;
    for (const id of w.herdIds) {
      const f = this.byId.get(id); if (!f) continue;
      const dx = f.x - w.herdX, dy = f.y - w.herdY, dz = f.z - w.herdZ, d = len3(dx, dy, dz) || 1;
      f.kbx = dx / d * 9; f.kby = dy / d * 4; f.kbz = dz / d * 9; f.kbT = 0.5;
    }
    this.events.push({ type: 'bossHerd', entityId: e.id, phase: 'broken', count: w.herdIds.length, x: w.herdX, y: w.herdY, z: w.herdZ });
    w.herdIds.length = 0;
  }

  /** A companion's move landed on a reef Pokémon: if a whale has it herded, the ball is broken. */
  private herdHurt(t: Entity) {
    if (!this.bossesActive) return;
    for (const b of this.alive) if (b.whale && b.whale.herdIds.length && !b.whale.herdBroken && b.whale.herdIds.includes(t.id)) this.herdBreak(b);
  }

  /** The shock rings: each spreads from its splash and strikes whoever it reaches, by how deep they are. */
  private tickShocks(dt: number) {
    const W = FLOAT_WHALE, p = this.player;
    const force = (y: number) => { const depth = GAME.SURFACE_Y - y; return depth <= W.SHOCK_FULL_DEPTH ? 1 : depth >= W.SHOCK_SAFE_DEPTH ? 0 : 1 - (depth - W.SHOCK_FULL_DEPTH) / (W.SHOCK_SAFE_DEPTH - W.SHOCK_FULL_DEPTH); };
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const s = this.shocks[i];
      s.t += dt;
      const r = Math.min(W.SHOCK_R, s.t * W.SHOCK_SPEED);
      const boss = this.byId.get(s.bossId);
      if (boss && boss.state !== 'ko' && boss.state !== 'caught') {
        if (!s.hit.has(-2) && Math.hypot(p.x - s.x, p.z - s.z) <= r) { s.hit.add(-2); const f = force(p.y); if (f > 0) this.whaleHitPlayer(boss, f, 'breach'); }
        for (const pt of this.alive) {
          if (pt.role !== 'partner' || pt.state === 'ko' || s.hit.has(pt.id) || Math.hypot(pt.x - s.x, pt.z - s.z) > r) continue;
          s.hit.add(pt.id);
          const f = force(pt.y);
          if (f <= 0) continue;
          this.damageAbs(pt, Math.round(pt.maxHp * W.SHOCK_DMG * f), boss.id, 'physical');
          if ((pt.state as EntityState) !== 'ko') pt.stunT = Math.max(pt.stunT, W.SHOCK_STUN * f); // "knocks out opponents with the shock"
        }
        // the reef takes the ring as well (the Terror of the Reef): hurt and stunned by how deep it is
        for (const f of this.alive) {
          if (f.role === 'partner' || s.hit.has(f.id) || Math.hypot(f.x - s.x, f.z - s.z) > r || !this.whaleVictim(boss, f)) continue;
          s.hit.add(f.id);
          const k = force(f.y);
          if (k <= 0) continue;
          if (!this.whaleMaul(boss, f, W.REEF_SHOCK_DMG * k, 'shock')) f.stunT = Math.max(f.stunT, W.SHOCK_STUN * k);
        }
      }
      if (s.t * W.SHOCK_SPEED >= W.SHOCK_R + 4) this.shocks.splice(i, 1);
    }
  }

  // ---- The Terror of the Reef (USER REQUEST 2026-12-24): the whale kills the reef, and the reef runs from it

  /** The Float Whale in its fight (set each frame it is; whaleFear lets the reef go once it stops), and who is running
   *  from it: entity id → the sim time its fright lasts until at least. */
  private terrorId = -1;
  private terrorAt = -1;
  fear = new Map<number, number>();

  /** What its body, its shock and its jaws can hurt: Dondozo's food rule, and never its own kind or one out of reach in
   *  a hole or a Dive. */
  private whaleVictim(boss: Entity, f: Entity): boolean {
    return this.edibleBy(boss, f) && f.species.id !== 'wailmer' && !underSand(f) && !isDiving(f);
  }

  /** Who runs from it: every reef wild that is free to — not its pod, a chest's guard, a lured or mission Pokémon, a
   *  ferry rider, a floe sitter, a leaper, or one in its hole or a funnel. */
  private fearful(e: Entity): boolean {
    if (e.isBoss || e.role === 'partner' || e.species.skyOnly || e.species.id === 'wailmer' || e.chestGuard || e.lured || !!e.objectiveId || e.id === this.immortalId) return false;
    const st = e.state;
    if (st === 'ko' || st === 'caught' || st === 'removed' || st === 'captureAttempt' || st === 'faint' || st === 'lured' || st === 'ferryRise' || st === 'ferry' || st === 'ferryVoyage' || st === 'ferryDisembark' || st === 'floeClimb' || st === 'floeRest' || st === 'leapRun' || st === 'leapAir') return false;
    return e.aboardT <= 0 && e.rideK <= 0 && e.trap.t <= 0 && !underSand(e) && !isDiving(e) && this.ctx.ferry !== e;
  }

  /** The reef runs: true while `e` is bolting from the fighting whale (its think is skipped). In at FEAR_R, out at
   *  FEAR_CLEAR once its fright has run down — so it does not hover at the edge. */
  private whaleFear(e: Entity): boolean {
    const W = FLOAT_WHALE;
    if (this.time - this.terrorAt > 0.25) { this.terrorAt = -1; this.fear.clear(); return false; } // the fight is over (or the whale is down): the reef comes back
    const b = this.byId.get(this.terrorId), w = b?.whale;
    if (!b || !w || e === b) return false;
    if (w.snapIds.length && w.snapIds.includes(e.id)) { e.dx = e.dy = e.dz = 0; return true; } // in the draught of its jaws: no swimming out of that
    if (!this.fearful(e) || (w.herdIds.length > 0 && !w.herdBroken && w.herdIds.includes(e.id))) return false;
    let ax = e.x - b.x, az = e.z - b.z; const ay = e.y - b.y, d = len3(ax, ay, az);
    let until = this.fear.get(e.id) ?? 0;
    if (d < W.FEAR_R) { until = Math.max(until, this.time + W.FEAR_MIN); this.fear.set(e.id, until); }
    else if (until === 0) return false;
    else if (this.time >= until && d >= W.FEAR_CLEAR) { this.fear.delete(e.id); return false; }
    // it breaks off whatever it was doing with the team — and nothing turns to face the Float Whale
    if (e.duelWith !== -1) { const pt = this.byId.get(e.duelWith); if (pt?.role === 'partner') this.endDuel(pt, 'fled'); e.duelWith = -1; }
    if (e.state === 'duel' || (e.state === 'retaliate' && e.retaliateTarget === b.id)) { e.state = e.groupId >= 0 ? 'scatter' : e.behavior === 'predator' ? 'patrol' : 'flee'; e.stateT = 0; }
    if (Math.hypot(ax, az) < 0.5) { ax = Math.cos(e.phase * 9); az = Math.sin(e.phase * 9); }
    const al = len3(ax, ay * 0.5, az) || 1, sp = e.species.burst * W.FEAR_PACE;
    e.dx = ax / al * sp; e.dy = ay * 0.5 / al * sp; e.dz = az / al * sp; e.maxSpeed = sp;
    return true;
  }

  /** Its body, its shock or its jaws on a reef Pokémon, for `frac` of its max HP. Never through damageAbs: nothing
   *  answers the Float Whale (no retaliation, no duel), and a hit on the herd by it breaks no ball. True if that was
   *  the end of it — a body flung from the whale, not a meal. */
  private whaleMaul(e: Entity, f: Entity, frac: number, how: 'bite' | 'crush' | 'ram' | 'shock' | 'bounce'): boolean {
    this.applyDamage(f, Math.max(1, Math.round(f.maxHp * frac)), 'predator', e.id, 'physical');
    let dx = f.x - e.x, dz = f.z - e.z; const dl = Math.hypot(dx, dz);
    if (dl > 0.3) { dx /= dl; dz /= dl; } else { dx = Math.cos(f.phase * 5); dz = Math.sin(f.phase * 5); }
    if ((f.state as EntityState) !== 'ko') {
      if (how !== 'shock') { f.kbx = dx * FLOAT_WHALE.BOUNCE_KB * 0.7; f.kby = 2; f.kbz = dz * FLOAT_WHALE.BOUNCE_KB * 0.7; f.kbT = 0.4; }
      if (this.fearful(f)) { this.fear.set(f.id, Math.max(this.fear.get(f.id) ?? 0, this.time + FLOAT_WHALE.FEAR_MIN)); f.nextThink = Math.min(f.nextThink, this.time); }
      return false;
    }
    if (how !== 'shock') { f.vx = dx * 7; f.vz = dz * 7; } // the body is flung from it
    e.whale!.kills++;
    // what its jaws take feeds it a little (REEF_BITE_HEAL): the reef that runs no longer wears the team down, and this
    // gives the fight that weight back (measured 2026-12-24) — a crushed or run-down one is only a body
    const healed = how === 'bite' ? Math.round(e.maxHp * FLOAT_WHALE.REEF_BITE_HEAL) : 0;
    if (healed > 0) { e.hp = Math.min(e.maxHp, e.hp + healed); e.hpBarT = GAME.HEALTH_BAR_TTL; }
    this.events.push({ type: 'bossMaul', entityId: e.id, victimId: f.id, speciesId: f.species.id, how, healed, x: f.x, y: f.y, z: f.z, size: f.species.size });
    return true;
  }

  /** Reef Pokémon in the way of its body (within `pr` of it; `reachY` set = a column, as the ram from below): `frac` of
   *  their max HP, once per charge (`struck`), thrown aside. The herd is spared: that is its meal. */
  private whaleTrample(e: Entity, pr: number, frac: number, how: 'ram' | 'bounce', reachY = -1) {
    const w = e.whale!;
    for (const f of this.alive) {
      if (f.role === 'partner' || f.isBoss) continue;
      if (reachY >= 0 ? Math.hypot(f.x - e.x, f.z - e.z) > pr || Math.abs(f.y - e.y) > reachY : len3(f.x - e.x, f.y - e.y, f.z - e.z) > pr) continue;
      if (w.struck.includes(f.id) || !this.whaleVictim(e, f) || (w.herdIds.length > 0 && w.herdIds.includes(f.id)) || (w.snapIds.length > 0 && w.snapIds.includes(f.id))) continue; // (…and one in the draught is for its jaws)
      w.struck.push(f.id);
      this.whaleMaul(e, f, frac, how);
    }
  }

  /** The Maw on the reef: in the brawl it catches the nearest reef Pokémon in the draught of its opening jaws, drags
   *  them in over SNAP_LEAD s and bites as they shut. A free attack — its prey is still the team. */
  private whaleSnap(e: Entity) {
    const w = e.whale!, W = FLOAT_WHALE, size = e.species.size;
    // its mouth: ahead of its centre, the way it is swimming
    const sp = len3(e.vx, e.vy, e.vz);
    const fx = sp > 0.3 ? e.vx / sp : Math.cos(e.phase * 3), fy = sp > 0.3 ? e.vy / sp : 0, fz = sp > 0.3 ? e.vz / sp : Math.sin(e.phase * 3);
    const mx = e.x + fx * size * 0.4, my = e.y + fy * size * 0.4, mz = e.z + fz * size * 0.4;
    if (w.snapIds.length) {
      const left = w.snapAt + W.SNAP_LEAD - this.time;
      for (let i = w.snapIds.length - 1; i >= 0; i--) {
        const f = this.byId.get(w.snapIds[i]);
        if (!f || !this.whaleVictim(e, f)) { w.snapIds.splice(i, 1); continue; } // a ball took it first, or it is gone: the jaws shut on water
        const dx = mx - f.x, dy = my - f.y, dz = mz - f.z, d = len3(dx, dy, dz) || 1;
        if (left <= 0) {
          if (d < size * 0.45 + 2.5) this.whaleMaul(e, f, 1, 'bite');
          else f.nextThink = this.time;
          continue;
        }
        // the draught: it arrives as the jaws shut, whatever it tries
        const v = Math.min(W.SNAP_PULL, d / Math.max(left, 0.12));
        f.kbx = dx / d * v; f.kby = dy / d * v; f.kbz = dz / d * v; f.kbT = 0.2; f.stunT = 0;
      }
      if (left <= 0) w.snapIds.length = 0;
      return;
    }
    // the next one: in the brawl or off the end of its charge, and shut before the breach's wind-up starts to glow (the
    // bite must be seen, and no jaws agape in the leap)
    if (this.time < w.snapNext || (w.mode !== 'brawl' && w.mode !== 'rush') || w.lungs || e.stunT > 0 || this.time + W.SNAP_LEAD > w.bigAt + 0.05) return;
    if (!this.snapStart(e)) w.snapNext = this.time + 0.25; // nothing in reach: it looks again in a moment
  }

  /** Its jaws start to open on the reef: the SNAP_MAX nearest reef Pokémon within SNAP_REACH of its mouth are in the
   *  draught from now. False if there is nothing to take. */
  private snapStart(e: Entity): boolean {
    const w = e.whale!, W = FLOAT_WHALE, size = e.species.size;
    const sp = len3(e.vx, e.vy, e.vz);
    const fx = sp > 0.3 ? e.vx / sp : Math.cos(e.phase * 3), fy = sp > 0.3 ? e.vy / sp : 0, fz = sp > 0.3 ? e.vz / sp : Math.sin(e.phase * 3);
    const mx = e.x + fx * size * 0.4, my = e.y + fy * size * 0.4, mz = e.z + fz * size * 0.4;
    const cands: { f: Entity; d: number }[] = [];
    for (const f of this.alive) {
      if (f.role === 'partner' || f.isBoss) continue;
      const d = len3(f.x - mx, f.y - my, f.z - mz);
      if (d < W.SNAP_REACH && this.herdable(e, f) && !w.herdIds.includes(f.id)) cands.push({ f, d });
    }
    if (!cands.length) return false;
    cands.sort((a, b) => a.d - b.d);
    w.snapIds.length = 0;
    for (const { f } of cands.slice(0, W.SNAP_MAX)) {
      if (f.duelWith !== -1) { const pt = this.byId.get(f.duelWith); if (pt?.role === 'partner') this.endDuel(pt, 'gone'); f.duelWith = -1; }
      if (f.state === 'duel') { f.state = f.groupId >= 0 ? 'scatter' : f.behavior === 'predator' ? 'patrol' : 'flee'; f.stateT = 0; }
      f.dx = f.dy = f.dz = 0; f.nextThink = this.time + W.SNAP_LEAD + 0.05; f.hpBarT = GAME.HEALTH_BAR_TTL;
      w.snapIds.push(f.id);
    }
    w.snapAt = this.time; w.snapNext = this.time + W.SNAP_EVERY;
    this.events.push({ type: 'bossSnap', entityId: e.id, count: w.snapIds.length, x: mx, y: my, z: mz });
    return true;
  }

  /** It left the water mid-snap (a Bounce out of a crowd): the jaws shut early — on whoever the draught had already
   *  brought to them; the rest swim free. */
  private snapRelease(e: Entity) {
    const w = e.whale!, size = e.species.size;
    for (const id of w.snapIds) {
      const f = this.byId.get(id);
      if (!f) continue;
      if (this.whaleVictim(e, f) && len3(f.x - e.x, f.y - e.y, f.z - e.z) < size * 0.5 + 3) this.whaleMaul(e, f, 1, 'bite');
      else f.nextThink = this.time;
    }
    w.snapIds.length = 0;
  }

  /** The Pod Answers: a Noble Roar, and Wailmer from the open water. */
  private whalePod(e: Entity) {
    const w = e.whale!, W = FLOAT_WHALE, p = this.player;
    w.pod = true;
    let roared = 0;
    for (const pt of this.alive) {
      if (pt.role !== 'partner' || pt.state === 'ko' || len3(pt.x - e.x, pt.y - e.y, pt.z - e.z) > W.ROAR_R) continue;
      pt.atkStage = W.ROAR_ATK; pt.atkStageUntil = this.time + W.ROAR_FOR; roared++; // Noble Roar lowers Attack and Sp. Atk
    }
    let n = 0;
    // a Wailmer already living in the reef answers too
    for (const f of this.alive) {
      if (n >= W.POD_MAX - W.POD_SIZE) break;
      if (f.species.id !== 'wailmer' || f.role === 'partner' || f.state === 'ko' || f.state === 'caught' || f.state === 'captureAttempt' || f.state === 'faint' || this.podOf.has(f.id)) continue;
      if (len3(f.x - e.x, f.y - e.y, f.z - e.z) > W.POD_JOIN_R) continue;
      this.podOf.set(f.id, e.id); f.nextThink = this.time; n++;
    }
    // …and the rest come in from the blue, on the far side from the trainer
    let ax = e.x - p.x, az = e.z - p.z; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    for (let i = 0; i < W.POD_SIZE; i++) {
      const a = (i - (W.POD_SIZE - 1) / 2) * 0.7, c = Math.cos(a), sn = Math.sin(a);
      let x = e.x + (ax * c - az * sn) * W.POD_FROM, z = e.z + (ax * sn + az * c) * W.POD_FROM;
      const rr = Math.hypot(x, z), lim = GAME.WORLD_RADIUS - 12; if (rr > lim) { x *= lim / rr; z *= lim / rr; }
      const y = Math.max(floorY(x, z) + 3, Math.min(-3, e.y));
      const m = this.spawn({ speciesId: 'wailmer', role: 'solo', groupIndex: -1, ambient: true, zone: zoneAtSafe(x, z), pos: { x, y, z } });
      m.kitOverride = fixedKitIds('wailmer', false); // the pod fights with its own two moves (Body Slam, Brine)
      this.podOf.set(m.id, e.id); n++;
    }
    this.events.push({ type: 'bossPod', entityId: e.id, count: n, roared });
  }

  /** A Wailmer of the pod: it holds between its Wailord and the team, bobbing like the ball it is, and slams any
   *  companion that comes within reach. False once its Wailord is gone — it calms down and swims off. */
  private podThink(m: Entity): boolean {
    const W = FLOAT_WHALE, p = this.player;
    const boss = this.byId.get(this.podOf.get(m.id)!);
    if (!boss || !this.bossesActive || boss.state === 'ko' || boss.state === 'caught' || boss.state === 'removed') { this.podOf.delete(m.id); m.state = 'wander'; m.stateT = 0; return false; }
    // the team's middle
    let cx = p.x, cy = p.y, cz = p.z, n = 1; let near: Entity | null = null, nd = W.POD_SLAM_R;
    for (const pt of this.alive) {
      if (pt.role !== 'partner' || pt.state === 'ko') continue;
      cx += pt.x; cy += pt.y; cz += pt.z; n++;
      const d = len3(pt.x - m.x, pt.y - m.y, pt.z - m.z);
      if (d < nd) { nd = d; near = pt; }
    }
    cx /= n; cy /= n; cz /= n;
    const sp = m.species.burst * W.POD_PACE;
    m.state = 'wander';
    if (near) {
      // it bounces into them
      const d = nd || 1;
      m.dx = (near.x - m.x) / d * sp; m.dy = (near.y - m.y) / d * sp; m.dz = (near.z - m.z) / d * sp; m.maxSpeed = sp;
      const slot = this.moves.pickMove(m, nd, false, true);
      if (slot !== -1) this.moves.cast(m, slot, { kind: 'entity', id: near.id });
      return true;
    }
    // its place in the screen: off the whale's hide toward the team, the pod spread across it
    let k = 0, total = 0;
    for (const [id, b] of this.podOf) { if (b !== boss.id) continue; if (id < m.id) k++; total++; }
    let dx = cx - boss.x, dz = cz - boss.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const out = boss.species.size * 0.5 + W.POD_SCREEN, lat = (k - (total - 1) / 2) * W.POD_SPREAD;
    const tx = boss.x + dx * out - dz * lat, tz = boss.z + dz * out + dx * lat;
    const ty = Math.max(floorY(tx, tz) + m.species.size, Math.min(-2, (boss.y + cy) * 0.5 + Math.sin(this.time * 3 + m.phase * 6) * 1.5));
    const d = len3(tx - m.x, ty - m.y, tz - m.z) || 1;
    const v = sp * Math.min(1, d / 3);
    m.dx = (tx - m.x) / d * v; m.dy = (ty - m.y) / d * v; m.dz = (tz - m.z) / d * v; m.maxSpeed = sp;
    return true;
  }

  /** The pod protects its own (Ultra Moon): a companion hurt a Wailmer of the pod — its Wailord's next move comes at
   *  once, aimed at the culprit, harder. One move; it does not stack. */
  private podHurt(m: Entity, culprit: Entity) {
    const boss = this.byId.get(this.podOf.get(m.id)!);
    const w = boss?.whale;
    if (!boss || !w || !this.bossesActive) return;
    const taken = m.hp <= 0 || m.state === 'caught'; // a KO by the team is a catch
    w.protectMult = Math.max(w.protectMult, taken ? FLOAT_WHALE.PROTECT_KO : FLOAT_WHALE.PROTECT_ATK);
    w.protectId = culprit.id;
    this.events.push({ type: 'bossProtect', entityId: boss.id, wailmerId: m.id, culpritId: culprit.id, taken });
  }

  /** Reef Pokémon KO'd on this dive (swallowed ones included) — Basculegion wears their souls. */
  fallen = 0;
  /** Basculegion's Upstream Surge while it is pushing: the lane's origin, direction and end time. */
  surge: { bossId: number; x: number; y: number; z: number; dx: number; dz: number; until: number } | null = null;

  /** Inside the surge lane: ahead of the boss within SURGE_LEN, within SURGE_WIDTH of its axis, near its depth. */
  inSurgeLane(x: number, y: number, z: number): boolean {
    const sg = this.surge; if (!sg) return false;
    const rx = x - sg.x, rz = z - sg.z;
    const along = rx * sg.dx + rz * sg.dz;
    if (along < 0 || along > LEGION.SURGE_LEN) return false;
    const lat = Math.abs(rx * sg.dz - rz * sg.dx);
    return lat <= LEGION.SURGE_WIDTH && Math.abs(y - sg.y) < 12;
  }

  /** Braced: a reef rock stands just upstream — between this point and the boss, within BRACE_REACH. */
  bracedAgainstSurge(x: number, y: number, z: number): boolean {
    const sg = this.surge; if (!sg) return false;
    for (const o of this.obstacles) {
      const ox = o.x - x, oz = o.z - z;
      const up = -(ox * sg.dx + oz * sg.dz);            // how far upstream (toward the boss) the rock sits
      if (up < 0 || up > o.r + LEGION.BRACE_REACH) continue;
      if (Math.abs(ox * sg.dz - oz * sg.dx) > o.r * 0.9 + 0.5) continue; // off to the side: no shelter
      if (Math.abs(o.y - y) > o.r + 2.5) continue;
      return true;
    }
    return false;
  }

  /** The surge's push on the trainer at this point (unit direction), or null if out of the lane or braced. */
  surgePushAt(x: number, y: number, z: number): { dx: number; dz: number } | null {
    const sg = this.surge;
    if (!sg || this.time > sg.until) return null;
    if (!this.inSurgeLane(x, y, z) || this.bracedAgainstSurge(x, y, z)) return null;
    return sg;
  }

  private readonly tmpMouth: Vec3 = { x: 0, y: 0, z: 0 };

  // ---------------------------------------------------------------------------------------------
  // Companions (partners) & duels
  // ---------------------------------------------------------------------------------------------

  /** Spawn a companion beside the player. `slot` is the active-formation slot (0 left, 1 right). */
  /** `kit`: the two moves this companion was caught with (kits.kitOfToken); absent (the sim, the dojo) it rolls on the dive seed. */
  addPartner(speciesId: string, slot: number, shiny = false, kit?: [string, string]): Entity {
    const p = this.player;
    const side = slot === 0 ? -1 : 1;
    const e = this.spawn({
      speciesId, role: 'partner', groupIndex: -1, ambient: true, zone: zoneAtSafe(p.x, p.z),
      pos: { x: p.x + side * 2.2, y: p.y + 0.2, z: p.z - 1.2 }, // a sky Pokémon dives in beside its trainer like any other
    });
    e.kitOverride = kit ?? (this.rollKits ? companionKitFor(speciesId, this.genSeed) : fixedKitIds(speciesId, true)); // its own kit for life, else a seed roll (harness)
    e.partnerSlot = slot;
    e.state = 'wander';
    if (shiny) { // a conquered shiny boss fights for you at its full terrifying strength
      e.isShiny = true;
      e.maxHp *= 2; e.hp = e.maxHp;
      e.cs = { ...e.cs, atk: e.cs.atk * 2, spAtk: e.cs.spAtk * 2 };
    }
    return e;
  }

  /** Recall / remove a companion (swap, level end). */
  removePartner(id: number) {
    const e = this.byId.get(id);
    if (!e || e.role !== 'partner') return;
    if (e.duelWith !== -1) this.endDuel(e, 'recalled');
    this.remove(e);
  }

  get partners(): Entity[] { return this.alive.filter((e) => e.role === 'partner'); }

  /** Lock a 1v1 duel between a partner and a wild Pokémon (cap enforced). */
  startDuel(partner: Entity, wild: Entity) {
    if (partner.duelWith !== -1 || wild.duelWith !== -1) return;
    if (wild.state === 'ko' || wild.state === 'caught' || wild.state === 'faint' || wild.state === 'captureAttempt') return;
    const active = this.alive.filter((e) => e.role === 'partner' && e.duelWith !== -1).length;
    if (active >= COMBAT.DUEL_MAX_CONCURRENT) return;
    partner.duelWith = wild.id; wild.duelWith = partner.id;
    partner.state = 'duel'; partner.stateT = 0;
    wild.state = 'duel'; wild.stateT = 0;
    partner.orderTarget = -1; partner.orderMove = -1;
    this.events.push({ type: 'duelStart', partnerId: partner.id, wildId: wild.id });
  }

  endDuel(partner: Entity, reason: 'faint' | 'partnerDown' | 'fled' | 'recalled' | 'separated' | 'gone') {
    const wild = this.byId.get(partner.duelWith) ?? this.externalCaster(partner.duelWith);
    this.events.push({ type: 'duelEnd', partnerId: partner.id, wildId: partner.duelWith, reason });
    partner.duelWith = -1;
    if (partner.state === 'duel') { partner.state = 'wander'; partner.stateT = 0; }
    if (wild) {
      wild.duelWith = -1;
      // a bird's stand-in is flown by the sky, not by the reef's states
      if (wild.state === 'duel') { if (wild.id <= -1000) { wild.state = 'wander'; } else { wild.state = 'flee'; wild.stateT = 0; wild.threatId = partner.id; wild.threatT = 0; } }
    }
  }

  /** A sky raider's stand-in while the bird is in the water (ids below -1000 are the sky's). */
  raiderUnderReef(e: Entity): boolean { return e.id <= -1000 && e.state !== 'removed' && e.y < GAME.SURFACE_Y; }

  /** The closest active companion within `r` of a point that is not already fighting or ordered. */
  private nearestFreePartner(x: number, y: number, z: number, r: number): Entity | null {
    let best: Entity | null = null, bd = r;
    for (const e of this.alive) {
      if (e.role !== 'partner' || e.duelWith !== -1 || e.orderTarget >= 0 || e.state === 'ko' || e.state === 'removed') continue;
      const d = len3(e.x - x, e.y - y, e.z - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /** Wild KO'd by a companion: automatically caught — joins the roster (and the mission, if a target). */
  private autoCapture(t: Entity, by: 'partner' | 'laser' = 'partner') {
    if (t.duelWith !== -1) { const partner = this.byId.get(t.duelWith); if (partner) this.endDuel(partner, 'faint'); }
    t.hp = 1;
    this.capture(t); // handles removal + predator respawn scheduling
    this.events.push({ type: 'autoCaught', entityId: t.id, speciesId: t.species.id, by });
  }

  /** Random safe spot for a downed player: mid-depth, in bounds, ≥ minDist from every predator. */
  randomSafePlayerSpot(minDist: number): Vec3 {
    let best: Vec3 = { x: 0, y: -14, z: 0 }, bestScore = -1;
    for (let i = 0; i < 24; i++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = Math.sqrt(this.rng.next()) * (GAME.PLAYER_BOUNDS_RADIUS - 20);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const fy = floorY(x, z);
      const y = Math.min(-6, Math.max(fy + 4, fy + (-(6) - fy) * (0.3 + this.rng.next() * 0.4)));
      let dPred = Infinity, dWild = Infinity;
      for (const e of this.alive) {
        if (e.role === 'partner' || e.state === 'ko' || e.state === 'caught' || e.state === 'removed') continue;
        const d = len3(e.x - x, e.y - y, e.z - z);
        if (e.behavior === 'predator') dPred = Math.min(dPred, d);
        dWild = Math.min(dWild, d); // the reef answers a trainer who surfaces next to it — keep clear of everyone
      }
      if (dPred >= minDist && dWild >= GAME.PLAYER_RESPAWN_CLEAR) return { x, y, z };
      const score = Math.min(dPred, dWild * (minDist / GAME.PLAYER_RESPAWN_CLEAR));
      if (score > bestScore) { bestScore = score; best = { x, y, z }; }
    }
    return best; // farthest-from-predators fallback
  }

  drainEvents(): EcoEvent[] { const ev = this.events.splice(0); return ev; }

  /** Whether any predator is actively hunting near the player (for audio tension). */
  huntingNear(radius = 40): Entity | null {
    for (const e of this.alive) {
      if (e.behavior !== 'predator') continue;
      if (e.state === 'approach' || e.state === 'circle' || e.state === 'rush') {
        if (len3(e.x - this.player.x, e.y - this.player.y, e.z - this.player.z) < radius) return e;
      }
    }
    return null;
  }
}
