/**
 * Move execution: cooldowns, charge-ups, pooled projectiles (straight, fast, target-led bolts — BOLT), melee strikes,
 * damage + status effect application. Owned by the Ecosystem; renderer reads `projectiles` directly.
 * Design: docs/moves-combat-design.md §3–7.
 */
import type { Entity, EcoEvent, Vec3 } from '../ai/types';
import { underSand, isDiving } from '../ai/types';
import type { MoveConfig } from '@/data/moves';
import { getMove, isSupportive, movesFor, type MoveConfig as MC } from '@/data/moves';
import { CAST_FLOURISH } from '@/data/personality';

/** Contact styles keep their natural reach; everything that travels scales with the caster's stage. */
const CONTACT_STYLES = new Set(['melee', 'dash', 'crash', 'swoop']);
/** Styles that resolve on the spot at the end of the wind-up (no projectile flies). */
const INSTANT_STYLES = new Set(['melee', 'dash', 'crash', 'swoop', 'burst', 'geyser', 'lightning']);

/** Range of a move as cast by `e`: projectiles/beams reach further for stage-1 and stage-2 casters. */
export function effectiveRange(e: Entity, move: MC): number {
  if (CONTACT_STYLES.has(move.style)) return move.range;
  return move.range * COMBAT.RANGE_STAGE_MULT[e.species.stage];
}

/** Effective kit for an entity (companions carry an all-damage override). */
export function kitOf(e: Entity): [MC, MC] {
  if (e.kitOverride) return [getMove(e.kitOverride[0]), getMove(e.kitOverride[1])];
  return movesFor(e.species.id);
}
import { COMBAT, BOLT, WHIRLPOOL, DIVE, WATER_SPOUT, WAVE_CRASH } from '@/data/combatConfig';
import { GAME } from '@/data/gameConfig';
import { SKY, skyCruiseSpeed } from '@/data/sky';
import { computeDamage, defenseOf, type DamageCategory } from './combat';
import type { CombatStats } from '@/pokeapi/hp';
import { len3 } from '../ai/steering';

export type MoveTarget = { kind: 'entity'; id: number } | { kind: 'player' } | { kind: 'sky'; id: number };

/** A sky bird as a move target: its visible body, stats and health (the sky system owns the rest). */
export interface SkyBodyRef { x: number; y: number; z: number; size: number; cs: CombatStats; maxHp: number }

export interface Projectile {
  active: boolean;
  moveId: string;
  style: string;
  color: string;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  casterId: number;
  target: MoveTarget;
  t: number;
  speed: number;
  /** Seconds the shot lives: the aimed distance plus BOLT.OVERSHOOT at its speed — a miss dies just past the mark. */
  life: number;
}

interface PendingCast { at: number; casterId: number; moveId: string; target: MoveTarget; slot: number }
/** A Water Spout (WATER_SPOUT) in the air: the column rose from the caster's back at (x, y0, z) to the surface `top` over `rise` s,
 *  and the rain comes down on the target over `fall` s — the strike lands when it does. `hpK` is the caster's HP share at the cast. */
/** A Wave Crash (WAVE_CRASH) in flight: the body was released at the target and the wave is running ahead of it; the hit
 *  lands when the wave arrives (t ≥ dur), on the target's live position — committed from the release. */
export interface Crash { casterId: number; moveId: string; target: MoveTarget; t: number; dur: number }
export interface Spout { casterId: number; moveId: string; target: MoveTarget; t: number; rise: number; fall: number; x: number; y0: number; z: number; top: number; hpK: number; hit: boolean }
export interface Charge { casterId: number; moveId: string; color: string; progress: number; tx?: number; ty?: number; tz?: number }
/** A wing-first dive in progress (Wing Attack): the caster flies at the target until it connects. */
interface Dive { casterId: number; moveId: string; target: MoveTarget; t: number; maxT: number }
/** A Dive in progress (DIVE): the caster is under the water's skin, crossing to its target for `under` seconds. */
interface Plunge { casterId: number; moveId: string; target: MoveTarget; t: number; under: number }
/** The dive lands on contact, or at this age regardless — a Wing Attack never whiffs once committed.
 *  Sky Pokémon dive at a modest boost over cruise, so their window stretches with the distance (≤ DIVE_MAX_SKY). */
const DIVE_MAX = 0.8;
const DIVE_MAX_SKY = 2.0;
/** Ram speed of a diving/jetting body (mirrors the Ecosystem's jet clamp). A bird keeps its own
 *  cruise speed plus SKY.SORTIE_SPEED_MULT — no doubling in pursuit of a target. */
const ramSpeed = (e: Entity) => (e.species.skyOnly ? skyCruiseSpeed(e.species.id, e.species.speed) * SKY.SORTIE_SPEED_MULT : Math.max(e.species.burst * 2.0, 11));

/** Renderer-facing move visuals: travelling waves for instant moves, and per-move impacts. */
export interface MoveVisual {
  active: boolean;
  kind: 'wave' | 'impact';
  moveId: string;
  style: string;
  color: string;
  x0: number; y0: number; z0: number;
  x1: number; y1: number; z1: number;
  t: number; dur: number;
  /** impacts: set true by the renderer once particles have been emitted. */
  consumed: boolean;
  /** Who cast it (−1 when the visual is not body-anchored): Wave Crash's wave is as wide as its caster. */
  casterId: number;
}
const VISUAL_CAP = 24;

export interface CombatHost {
  time: number;
  byId: Map<number, Entity>;
  events: EcoEvent[];
  player: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number };
  /** Apply absolute damage to an entity (handles KO). */
  damageAbs(target: Entity, amount: number, sourceId: number, category?: DamageCategory): void;
  /** Apply damage to the player (HP handled by the session). */
  damagePlayer(amount: number, casterId: number, moveId: string): void;
  /** A Whirlpool closed on the trainer: `dmg` is the per-spin drain (the hit itself already went through damagePlayer). */
  trapPlayer?(casterId: number, moveId: string, dmg: number): void;
  /** A Dive burst out beneath the trainer (the hit itself already went through damagePlayer): lift them, shake the view. */
  divePlayer?(casterId: number, moveId: string): void;
  /** The festival's slabs are solid for a Dive too: the highest y a body may burst to at (x, z), or null in open water
   *  (2026-12-20: a Drednaw diving at prey hauled out on a floe rose straight through the ice). */
  floeCeiling?(x: number, z: number): number | null;
  /** The weather's rule on a move's damage (Primal Kyogre's Primordial Sea: Water ×1.25, Fire ×0); 1 when absent. */
  weatherMult?(move: MoveConfig): number;
  rng(): number;
  /** Casters that are not reef entities (sky birds fight through stand-in entities). */
  externalCaster?(id: number): Entity | undefined;
  /** Sky birds as targets. */
  skyBody?(id: number): SkyBodyRef | null;
  damageSky?(id: number, amount: number, casterId: number, moveId: string): void;
  /** A hit on an external caster's stand-in (a bird raiding the reef can be hit back). */
  damageExternal?(target: Entity, amount: number, casterId: number, moveId: string): void;
}

const PROJECTILE_SPEED = 18;
/** Canonical pacing: beams snap across the reef, streams surge, lobbed globs arc slower. Quickened across the board on
 *  2026-12-11 (USER RULING): every shot is a dispatched bolt that must be dodged in the wind-up, not out-swum in flight. */
const STYLE_SPEED: Record<string, number> = { beam: 56, jet: 40, darts: 40, bubbles: 22, ring: 26, crescent: 32, ink: 20, motes: 20, wind: 26, barrage: 30 };
const MELEE_WINDUP = 0.35;
/** Default wind-up before a move leaves the caster — long enough that the rear-back
 *  anticipation reads as a deliberate, forceful throw (moves may override via chargeTime). */
const CAST_WINDUP = 0.4;

/** Player stats stand-in for damage computation (defenses only). */
export const PLAYER_STATS: CombatStats = { maxHp: COMBAT.PLAYER_MAX_HP, atk: 100, def: COMBAT.PLAYER_DEF_NORM, spAtk: 100, spDef: COMBAT.PLAYER_DEF_NORM, speed: 100 };

export function stagesOf(e: Entity) {
  return { atk: e.atkStage, def: e.defStage };
}

/** A caster's offensive stats with a Liechi Berry's boost folded in — `atkBonus` is a share of its OWN Attack and
 *  Sp. Atk (1 = doubled; USER RULING 2026-12-24: companion berries work in the companion's percentages). `cs` itself
 *  stays untouched. */
const offenseScratch: CombatStats = { maxHp: 0, atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0 };
export function offenseOf(e: Entity): CombatStats {
  if (!e.atkBonus) return e.cs;
  const o = offenseScratch;
  o.maxHp = e.cs.maxHp; o.def = e.cs.def; o.spDef = e.cs.spDef; o.speed = e.cs.speed;
  o.atk = e.cs.atk * (1 + e.atkBonus); o.spAtk = e.cs.spAtk * (1 + e.atkBonus);
  return o;
}

export class MoveSystem {
  projectiles: Projectile[] = [];
  visuals: MoveVisual[] = [];
  private visCursor = 0;

  /** Claim a pooled visual slot (round-robin; renderer treats inactive/expired as free). */
  pushVisual(kind: 'wave' | 'impact', move: MoveConfig, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, dur: number, casterId = -1) {
    const v = this.visuals[this.visCursor]; this.visCursor = (this.visCursor + 1) % VISUAL_CAP;
    v.active = true; v.kind = kind; v.moveId = move.id; v.style = move.style; v.color = move.color;
    v.x0 = x0; v.y0 = y0; v.z0 = z0; v.x1 = x1; v.y1 = y1; v.z1 = z1; v.t = 0; v.dur = dur; v.consumed = false; v.casterId = casterId;
  }
  private pending: PendingCast[] = [];
  private dives: Dive[] = [];
  private plunges: Plunge[] = [];
  /** Live Water Spouts, for the renderer (column, surface rings, rain). */
  spouts: Spout[] = [];
  crashes: Crash[] = [];
  private host: CombatHost;

  setTime(t: number) { this.host.time = t; }

  private casterOf(id: number): Entity | undefined { return this.host.byId.get(id) ?? this.host.externalCaster?.(id); }
  private targetSize(t: MoveTarget): number {
    if (t.kind === 'player') return 1;
    if (t.kind === 'sky') return this.host.skyBody?.(t.id)?.size ?? 1;
    return (this.host.byId.get(t.id) ?? this.host.externalCaster?.(t.id))?.species.size ?? 1;
  }
  private skyPos: Vec3 = { x: 0, y: 0, z: 0 };

  /** The move `casterId` is winding up right now, if any (the renderer's per-move cast flourishes). */
  castingMove(casterId: number): string | null {
    for (const p of this.pending) if (p.casterId === casterId) return p.moveId;
    return null;
  }

  /** Live wind-ups for the renderer (charge glow / build-up at the caster), with where the cast is aimed when known. */
  charges(): Charge[] {
    const out: Charge[] = [];
    for (const p of this.pending) {
      const m = getMove(p.moveId);
      const total = m.chargeTime ?? 0.2;
      const tp = this.targetPos(p.target);
      out.push({ casterId: p.casterId, moveId: p.moveId, color: m.color, progress: Math.min(1, Math.max(0, 1 - (p.at - this.host.time) / total)), tx: tp?.x, ty: tp?.y, tz: tp?.z });
    }
    return out;
  }

  constructor(host: CombatHost) {
    this.host = host;
    for (let i = 0; i < COMBAT.MAX_PROJECTILES; i++) {
      this.projectiles.push({ active: false, moveId: '', style: 'jet', color: '#fff', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, casterId: -1, target: { kind: 'player' }, t: 0, speed: PROJECTILE_SPEED, life: 0 });
    for (let i = 0; i < VISUAL_CAP; i++)
      this.visuals.push({ active: false, kind: 'impact', moveId: '', style: '', color: '#fff', x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, t: 0, dur: 0, consumed: false, casterId: -1 });
    }
  }

  /** The effective move kit for an entity (index 0/1). */
  moveOf(e: Entity, slot: 0 | 1): MoveConfig { return kitOf(e)[slot]; }

  /** Whether the entity can cast `slot` right now (cooldown + not stunned). */
  ready(e: Entity, slot: 0 | 1): boolean { return e.mcd[slot] <= 0 && e.stunT <= 0 && !isDiving(e); }

  /**
   * Pick the best ready move against a target at `dist`: damage preferred; utilities used to open
   * or when defending. Returns the slot or -1.
   */
  pickMove(e: Entity, dist: number, preferUtility = false, damageOnly = false): -1 | 0 | 1 {
    const kit = kitOf(e);
    const usable = ([0, 1] as const).filter((i) => this.ready(e, i) && !isSupportive(kit[i]) && dist <= effectiveRange(e, kit[i]) + e.species.size * 0.5 + 0.5 && (!damageOnly || kit[i].kind === 'damage'));
    if (!usable.length) return -1;
    const util = usable.find((i) => kit[i].kind === 'utility');
    const dmg = usable.find((i) => kit[i].kind === 'damage');
    if (preferUtility && util !== undefined) return util;
    return dmg !== undefined ? dmg : usable[0];
  }

  /** Begin a cast (handles charge time). Returns false if not ready / out of range. */
  cast(e: Entity, slot: 0 | 1, target: MoveTarget): boolean {
    if (!this.ready(e, slot)) return false;
    const move = this.moveOf(e, slot);
    e.mcd[slot] = move.cooldown;
    this.host.events.push({ type: 'cast', casterId: e.id, moveId: move.id, style: move.style });
    let windup = move.chargeTime ?? (CONTACT_STYLES.has(move.style) ? MELEE_WINDUP : CAST_WINDUP);
    // species flourish: big signature casts stretch so the choreography reads (Gyarados's double revolve)
    const fl = CAST_FLOURISH[e.species.id];
    if (fl?.signatureWindup && move.kind === 'damage' && move.power >= 100 && (!fl.moves || fl.moves.includes(move.id))) windup = Math.max(windup, fl.signatureWindup);
    const at = this.host.time + windup;
    // anticipation window for the renderer: the sprite rears back until `at`, then whips forward
    e.castFrom = this.host.time; e.castAt = at;
    this.pending.push({ at, casterId: e.id, moveId: move.id, target, slot });
    return true;
  }

  update(dt: number) {
    const h = this.host;
    for (const v of this.visuals) { if (v.active) { v.t += dt; if (v.t > v.dur + 0.6) v.active = false; } }
    // Resolve pending casts
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (h.time < p.at) continue;
      this.pending.splice(i, 1);
      const caster = this.casterOf(p.casterId);
      if (!caster || caster.state === 'ko' || caster.state === 'removed' || caster.state === 'caught') continue;
      const move = getMove(p.moveId);
      if (move.selfTarget) {
        this.pushVisual('impact', move, caster.x, caster.y, caster.z, caster.x, caster.y, caster.z, 0.5);
        this.applyEffectTo(caster, caster, move); continue;
      }
      const tp = this.targetPos(p.target);
      if (!tp) continue;
      const d = len3(tp.x - caster.x, tp.y - caster.y, tp.z - caster.z);
      if (move.style === 'swoop') {
        // Wing Attack: the wings blaze and the bird CHARGES — the strike lands on contact (below)
        if (d <= effectiveRange(caster, move) * 1.5 + caster.species.size) {
          const maxT = caster.species.skyOnly ? Math.min(DIVE_MAX_SKY, Math.max(DIVE_MAX, d / ramSpeed(caster) + 0.25)) : DIVE_MAX;
          caster.wingT = maxT + 0.25;
          this.dives.push({ casterId: caster.id, moveId: move.id, target: p.target, t: 0, maxT });
        }
        continue;
      }
      if (move.style === 'plunge') {
        // Dive: the caster goes under on the spot and crosses to its target unseen — the strike lands as it bursts out (below)
        if (d <= effectiveRange(caster, move) * 1.5 + caster.species.size) this.startPlunge(caster, p.target, move, d);
        continue;
      }
      if (move.style === 'spout') {
        // Water Spout: the column erupts from the caster's back, and the strike lands when the rain comes down on the target (below)
        if (d <= effectiveRange(caster, move) * 1.5 + caster.species.size) this.startSpout(caster, p.target, move);
        continue;
      }
      if (INSTANT_STYLES.has(move.style)) {
        // instant strike if still in reach (generous 1.5×; dashes carry the caster forward visually via AI)
        if (d <= effectiveRange(caster, move) * 1.5 + caster.species.size) {
          if (CONTACT_STYLES.has(move.style) && d > 0.3) {
            // the attacker LUNGES: a surge of velocity carries it onto (and through) the target
            const surge = move.style === 'melee' ? Math.min(11, d * 2.8 + 4) : move.style === 'crash' ? Math.min(WAVE_CRASH.SURGE, d * 3.5 + 10) : Math.min(16, d * 3.5 + 8);
            caster.vx += ((tp.x - caster.x) / d) * surge;
            caster.vy += ((tp.y - caster.y) / d) * surge;
            caster.vz += ((tp.z - caster.z) / d) * surge;
          }
          if (move.style === 'dash') {
            // Aqua Jet family: the caster BECOMES the jet — a water comet wraps it through the ram (Wave Crash draws its own
            // water shroud and breaking wave from the 'crash' visual instead)
            caster.jetT = 0.5; caster.jetColor = move.color;
          }
          // canonical travel visuals: bursts sweep a wave at the target, geysers erupt beneath it, lightning drops from above
          if (move.style === 'burst') this.pushVisual('wave', move, caster.x, caster.y, caster.z, tp.x, tp.y, tp.z, 0.45);
          else if (move.style === 'crash') this.pushVisual('wave', move, caster.x, caster.y, caster.z, tp.x, tp.y, tp.z, WAVE_CRASH.CREST_FOR, caster.id); // the breaking wave the body drives ahead of itself (WAVE_CRASH)
          else if (move.style === 'geyser') this.pushVisual('wave', move, tp.x, tp.y - 2.5, tp.z, tp.x, tp.y, tp.z, 0.7);
          else if (move.style === 'lightning') this.pushVisual('wave', move, tp.x, tp.y + 11, tp.z, tp.x, tp.y, tp.z, 0.5);
          // Wave Crash: the body is committed from the release, but the strike lands when the breaking wave it drives
          // ahead of itself reaches the target (updateCrashes) — the impact shows where and when the wave breaks
          if (move.style === 'crash') this.crashes.push({ casterId: caster.id, moveId: move.id, target: p.target, t: 0, dur: WAVE_CRASH.CREST_FOR * WAVE_CRASH.HIT_AT });
          else this.applyHit(caster, p.target, move);
        }
      } else {
        this.launch(caster, p.target, move);
      }
    }
    // Wing dives: the caster flies straight at its target at ram speed, wings blazing, and the
    // strike lands the moment the bodies meet (a flyer over a submerged target skims the swell
    // and connects when it is overhead). Past DIVE_MAX the hit lands regardless — committed.
    for (let i = this.dives.length - 1; i >= 0; i--) {
      const dv = this.dives[i];
      const caster = this.casterOf(dv.casterId);
      const tp = this.targetPos(dv.target);
      if (!caster || !tp || caster.state === 'ko' || caster.state === 'removed' || caster.state === 'caught' || caster.stunT > 0) {
        if (caster) caster.wingT = Math.min(caster.wingT, 0.2);
        this.dives.splice(i, 1); continue;
      }
      dv.t += dt;
      const move = getMove(dv.moveId);
      const dx = tp.x - caster.x, dy = tp.y - caster.y, dz = tp.z - caster.z;
      const d = len3(dx, dy, dz) || 1e-4;
      const ram = ramSpeed(caster);
      caster.vx = (dx / d) * ram; caster.vy = (dy / d) * ram; caster.vz = (dz / d) * ram;
      caster.dx = caster.vx; caster.dy = caster.vy; caster.dz = caster.vz;
      caster.maxSpeed = ram;
      const tSize = this.targetSize(dv.target);
      const reach = caster.species.size * 0.5 + tSize * 0.5 + 0.9;
      // a flyer cannot follow a target under the water: overhead counts as contact
      const gap = caster.species.skyOnly && tp.y < GAME.SURFACE_Y ? Math.hypot(dx, dz) : d;
      if (gap <= reach || dv.t >= dv.maxT) {
        this.applyHit(caster, dv.target, move);
        // strike and pull back up out of it — a bird peels up at its (capped) ram speed, never faster
        if (caster.species.skyOnly) {
          caster.vy = Math.abs(caster.vy) * 0.3 + ram * 0.6;
          const vl = len3(caster.vx, caster.vy, caster.vz) || 1;
          caster.vx *= ram / vl; caster.vy *= ram / vl; caster.vz *= ram / vl;
          caster.dx = caster.vx; caster.dz = caster.vz;
        } else caster.vy += 2;
        caster.dy = caster.vy;
        caster.wingT = Math.min(caster.wingT, 0.22);
        this.dives.splice(i, 1);
      }
    }
    this.updatePlunges(dt);
    this.updateSpouts(dt);
    this.updateCrashes(dt);
    // Fly projectiles
    for (const pr of this.projectiles) {
      if (!pr.active) continue;
      pr.t += dt;
      const tp = this.targetPos(pr.target);
      if (!tp || pr.t > pr.life) { pr.active = false; continue; }
      // a bolt flies dead straight (BOLT): the aim was settled at the mouth, the flight never steers
      const x0 = pr.x, y0 = pr.y, z0 = pr.z;
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
      // hit test against the intended target along the whole step (a 56 m/s bolt crosses ~1 m a frame — a point test would skip a body)
      // tiny species (Wishiwashi, Wiglett…) keep a floor so projectiles can actually connect
      const hitR = (pr.target.kind === 'player' ? 0.9 : Math.max(0.9, this.targetSize(pr.target)) * 0.45) + 0.35;
      const sx = pr.x - x0, sy = pr.y - y0, sz = pr.z - z0;
      const sl2 = sx * sx + sy * sy + sz * sz;
      const u = sl2 > 1e-8 ? Math.max(0, Math.min(1, ((tp.x - x0) * sx + (tp.y - y0) * sy + (tp.z - z0) * sz) / sl2)) : 0;
      const cx = x0 + sx * u, cy = y0 + sy * u, cz = z0 + sz * u;
      if (len3(tp.x - cx, tp.y - cy, tp.z - cz) < hitR) {
        const caster = this.casterOf(pr.casterId);
        pr.active = false;
        pr.x = cx; pr.y = cy; pr.z = cz;
        const mv = getMove(pr.moveId);
        this.pushVisual('impact', mv, pr.x, pr.y, pr.z, pr.x, pr.y, pr.z, 0.5);
        // the gust lands: the whirl wraps the target and unwinds around it
        if (mv.style === 'wind') this.pushVisual('wave', mv, pr.x, pr.y, pr.z, tp.x, tp.y, tp.z, 0.5);
        if (caster) this.applyHit(caster, pr.target, mv);
      }
    }
  }

  /** Dive (DIVE), the plunge: the entry pool opens where the caster is and the dive's clock starts — DOWN s sinking through it,
   *  `under` s crossing (the distance at SPEED, never past UNDER_MAX), UP s bursting out beneath the target. */
  private startSpout(caster: Entity, target: MoveTarget, move: MoveConfig) {
    const W = WATER_SPOUT;
    const tp = this.targetPos(target);
    const y0 = caster.y + caster.species.size * caster.scaleMul * W.BACK_MULT;
    const top = GAME.SURFACE_Y;
    const rise = Math.min(W.RISE[1], Math.max(W.RISE[0], (top - y0) / W.RISE_SPEED));
    const fall = Math.min(W.FALL[1], Math.max(W.FALL[0], (top - (tp?.y ?? y0)) / W.FALL_SPEED));
    this.pushVisual('impact', move, caster.x, y0, caster.z, caster.x, y0, caster.z, 0.5); // the eruption at the blowhole
    this.spouts.push({ casterId: caster.id, moveId: move.id, target, t: 0, rise, fall, x: caster.x, y0, z: caster.z, top, hpK: caster.hp / Math.max(1, caster.maxHp), hit: false });
  }

  /** Wave Crash (WAVE_CRASH) in flight: the hit lands when the wave arrives, on the target's live position. A caster
   *  knocked out, caught or removed in the meantime lands nothing. */
  private updateCrashes(dt: number) {
    for (let i = this.crashes.length - 1; i >= 0; i--) {
      const cr = this.crashes[i];
      cr.t += dt;
      if (cr.t < cr.dur) continue;
      this.crashes.splice(i, 1);
      const caster = this.casterOf(cr.casterId);
      if (caster && caster.state !== 'ko' && caster.state !== 'removed' && caster.state !== 'caught' && this.targetPos(cr.target)) this.applyHit(caster, cr.target, getMove(cr.moveId));
    }
  }

  /** Water Spout (WATER_SPOUT) in the air: the strike lands when the rain reaches the target — on its live position, so a
   *  swimming target is still met (as the old instant geyser always was). The record lingers for the column's collapse. */
  private updateSpouts(dt: number) {
    for (let i = this.spouts.length - 1; i >= 0; i--) {
      const sp = this.spouts[i];
      sp.t += dt;
      if (!sp.hit && sp.t >= sp.rise + sp.fall) {
        sp.hit = true;
        const caster = this.casterOf(sp.casterId);
        const tp = this.targetPos(sp.target);
        const move = getMove(sp.moveId);
        if (caster && caster.state !== 'ko' && caster.state !== 'removed' && caster.state !== 'caught' && tp) {
          this.pushVisual('impact', move, tp.x, tp.y, tp.z, tp.x, tp.y, tp.z, 0.5);
          this.applyHit(caster, sp.target, move);
        }
      }
      if (sp.t > sp.rise + sp.fall + WATER_SPOUT.LINGER) this.spouts.splice(i, 1);
    }
  }

  private startPlunge(caster: Entity, target: MoveTarget, move: MoveConfig, dist: number) {
    const under = Math.min(DIVE.UNDER_MAX, Math.max(0.15, dist / DIVE.SPEED));
    const dv = caster.dive;
    dv.dur = dv.t = DIVE.DOWN + under + DIVE.UP; dv.phase = 1;
    dv.x0 = caster.x; dv.y0 = caster.y; dv.z0 = caster.z; dv.x1 = dv.y1 = dv.z1 = 0;
    caster.vx = caster.vy = caster.vz = 0;
    this.pushVisual('impact', move, caster.x, caster.y, caster.z, caster.x, caster.y, caster.z, 0.4); // the water closes over it
    this.plunges.push({ casterId: caster.id, moveId: move.id, target, t: 0, under });
  }

  /** Dive (DIVE) in flight: the caster's position is ours for the whole dive (the Ecosystem skips its think and integrate).
   *  Plunge → under (sliding toward a point beneath the target's LIVE position, so a swimming target is still met) →
   *  burst: the exit pool opens under the target, the strike lands, and the caster climbs out through it. A target that is
   *  gone or unreachable when the dive arrives makes the caster surface where it is, empty-handed. */
  private updatePlunges(dt: number) {
    const h = this.host;
    for (let i = this.plunges.length - 1; i >= 0; i--) {
      const pl = this.plunges[i];
      const caster = this.casterOf(pl.casterId);
      if (!caster || caster.state === 'ko' || caster.state === 'removed' || caster.state === 'caught') {
        if (caster) { caster.dive.t = 0; caster.dive.phase = 0; }
        this.plunges.splice(i, 1); continue;
      }
      pl.t += dt;
      const dv = caster.dive, move = getMove(pl.moveId);
      const size = caster.species.size * caster.scaleMul;
      const depth = size * DIVE.DEPTH;
      dv.t = Math.max(0, dv.dur - pl.t);
      if (pl.t < DIVE.DOWN) {
        // plunging: straight down through the entry pool
        dv.phase = 1;
        caster.x = dv.x0; caster.z = dv.z0; caster.y = dv.y0 - (pl.t / DIVE.DOWN) * depth;
      } else if (pl.t < DIVE.DOWN + pl.under) {
        // under: unseen, sliding toward a point beneath wherever the target is now
        dv.phase = 2;
        const tp = this.targetPos(pl.target);
        if (tp) {
          const k = (pl.t - DIVE.DOWN) / pl.under, fromY = dv.y0 - depth, toY = tp.y - this.targetSize(pl.target) * 0.5 - depth;
          caster.x = dv.x0 + (tp.x - dv.x0) * k; caster.z = dv.z0 + (tp.z - dv.z0) * k; caster.y = fromY + (toY - fromY) * k;
        }
      } else {
        if (dv.phase !== 3) {
          // the burst: the exit pool opens beneath the target and the strike lands as the caster breaks through it
          dv.phase = 3;
          const tp = this.targetPos(pl.target);
          if (tp) {
            dv.x1 = tp.x; dv.z1 = tp.z; dv.y1 = tp.y - this.targetSize(pl.target) * 0.5 - size * 0.3;
            this.pushVisual('impact', move, tp.x, tp.y, tp.z, tp.x, tp.y, tp.z, 0.5);
            this.applyHit(caster, pl.target, move);
            if (pl.target.kind === 'player') h.divePlayer?.(caster.id, move.id);
          } else { dv.x1 = caster.x; dv.z1 = caster.z; dv.y1 = caster.y + depth * 0.5; } // nothing there any more: surface here
        }
        const k = Math.min(1, (pl.t - DIVE.DOWN - pl.under) / DIVE.UP);
        caster.x = dv.x1; caster.z = dv.z1; caster.y = dv.y1 - depth * (1 - k) + size * 0.9 * k;
        const ceil = h.floeCeiling?.(dv.x1, dv.z1); if (ceil != null) caster.y = Math.min(caster.y, ceil - size * 0.35); // under a slab it bursts to the ice, never through it
        if (k >= 1) {
          // out: it keeps a little of the climb and its own mind again
          dv.t = 0; dv.phase = 0;
          caster.vx = caster.vz = 0; caster.vy = 2.5; caster.dy = 2.5;
          caster.nextThink = h.time;
          this.plunges.splice(i, 1);
        }
      }
    }
  }

  targetPos(t: MoveTarget): Vec3 | null {
    if (t.kind === 'player') return this.host.player as Vec3;
    if (t.kind === 'sky') {
      const b = this.host.skyBody?.(t.id);
      if (!b) return null;
      this.skyPos.x = b.x; this.skyPos.y = b.y; this.skyPos.z = b.z;
      return this.skyPos;
    }
    const e = this.host.byId.get(t.id) ?? this.host.externalCaster?.(t.id);
    if (!e || e.state === 'ko' || e.state === 'removed' || e.state === 'caught' || e.state === 'faint' || e.shelterT > 0 || underSand(e) || isDiving(e)) return null; // fainted = catchable, not hittable; sheltered, under the sand or mid-Dive = unreachable
    return e;
  }

  /** The target's velocity (m/s) for the bolt's lead; still for anything that does not report one. */
  private targetVel(t: MoveTarget, out: Vec3): Vec3 {
    out.x = out.y = out.z = 0;
    if (t.kind === 'player') { const p = this.host.player; out.x = p.vx ?? 0; out.y = p.vy ?? 0; out.z = p.vz ?? 0; }
    else if (t.kind === 'entity') { const e = this.host.byId.get(t.id) ?? this.host.externalCaster?.(t.id); if (e) { out.x = e.vx; out.y = e.vy; out.z = e.vz; } }
    return out;
  }
  private velScratch: Vec3 = { x: 0, y: 0, z: 0 };

  /** BOLT: the shot leaves the mouth aimed where the target WILL be (its position led by its velocity over the flight) and
   *  then flies straight at full speed — no steering, so a jink after the aim is settled makes it miss. */
  private launch(caster: Entity, target: MoveTarget, move: MoveConfig) {
    const pr = this.projectiles.find((p) => !p.active);
    if (!pr) return; // pool exhausted — skip quietly (perf cap)
    const tp = this.targetPos(target);
    if (!tp) return;
    const speed = move.projSpeed ?? STYLE_SPEED[move.style] ?? PROJECTILE_SPEED;
    // lead the aim: two passes of "where will it be when the bolt gets there"
    const v = this.targetVel(target, this.velScratch);
    let ax = tp.x, ay = tp.y, az = tp.z;
    for (let i = 0; i < 2; i++) {
      const tt = len3(ax - caster.x, ay - caster.y, az - caster.z) / speed;
      ax = tp.x + v.x * tt; ay = tp.y + v.y * tt; az = tp.z + v.z * tt;
    }
    const dx = ax - caster.x, dy = ay - caster.y, dz = az - caster.z;
    const d = len3(dx, dy, dz) || 1e-4;
    pr.active = true; pr.moveId = move.id; pr.style = move.style; pr.color = move.color;
    // leave the body along the firing line — but never spawn PAST a close target (a legendary's 23 m
    // body would put the shot behind the bird, flying dead away from it)
    const off = Math.min(caster.species.size * 0.5, d * 0.5);
    pr.x = caster.x + (dx / d) * off;
    pr.y = caster.y + (dy / d) * off;
    pr.z = caster.z + (dz / d) * off;
    pr.speed = speed;
    pr.vx = (dx / d) * speed; pr.vy = (dy / d) * speed; pr.vz = (dz / d) * speed;
    pr.life = Math.min(2.5, (d - off + BOLT.OVERSHOOT) / speed);
    pr.casterId = caster.id; pr.target = target; pr.t = 0;
  }

  private applyHit(caster: Entity, target: MoveTarget, move: MoveConfig) {
    // canon Water Spout: the listed power is at full HP and falls with the user's HP share
    if (move.hpScaled) move = { ...move, power: Math.max(1, Math.round(move.power * caster.hp / Math.max(1, caster.maxHp))) };
    // canon Commander: while its Tatsugiri sits in its mouth, Dondozo's Wave Crash hits WAVE_CRASH.COMMANDED_MULT harder
    const base = stagesOf(caster);
    const cStages = move.id === 'waveCrash' && this.commanded(caster) ? { atk: base.atk * WAVE_CRASH.COMMANDED_MULT, def: base.def } : base;
    if (INSTANT_STYLES.has(move.style)) {
      const tp = this.targetPos(target);
      if (tp) this.pushVisual('impact', move, tp.x, tp.y, tp.z, tp.x, tp.y, tp.z, 0.5);
    }
    const h = this.host;
    const wm = h.weatherMult?.(move) ?? 1; // the Primordial Sea (PRIMAL): Water up, Fire out
    if (target.kind === 'player') {
      if (move.kind === 'damage') {
        const dmg = Math.round(computeDamage(offenseOf(caster), PLAYER_STATS, COMBAT.PLAYER_MAX_HP, move, cStages, { atk: 1, def: 1 }, h.rng) * wm);
        if (dmg <= 0) return; // fizzled in the rain
        h.damagePlayer(dmg, caster.id, move.id);
        this.recoil(caster, move, dmg);
        if (move.effect?.type === 'trap') h.trapPlayer?.(caster.id, move.id, dmg); // Whirlpool: the trainer is whirled too
      }
      return;
    }
    if (target.kind === 'sky') {
      // a bird of the open sky: damage lands through the sky system (no status effects up there)
      const b = h.skyBody?.(target.id);
      if (!b || move.kind !== 'damage') return;
      const dmg = Math.round(computeDamage(offenseOf(caster), b.cs, b.maxHp, move, cStages, { atk: 1, def: 1 }, h.rng) * wm);
      if (dmg <= 0) return;
      h.damageSky?.(target.id, dmg, caster.id, move.id);
      this.recoil(caster, move, dmg);
      return;
    }
    const t = h.byId.get(target.id);
    if (!t) {
      // a sky stand-in raiding the reef: the wound lands on the bird through the host
      const ext = h.externalCaster?.(target.id);
      if (!ext || !h.damageExternal) return;
      if (move.kind === 'damage') {
        const dmg = Math.round(computeDamage(offenseOf(caster), defenseOf(ext), ext.maxHp, move, cStages, stagesOf(ext), h.rng) * wm);
        h.events.push({ type: 'moveHit', casterId: caster.id, targetId: ext.id, moveId: move.id, damage: dmg });
        if (dmg > 0) h.damageExternal(ext, dmg, caster.id, move.id);
        this.recoil(caster, move, dmg);
        if (move.effect && (move.effect.chance === undefined || h.rng() < move.effect.chance)) this.applyEffectTo(caster, ext, move);
      } else this.applyEffectTo(caster, ext, move);
      return;
    }
    if (t.state === 'ko' || t.state === 'removed' || t.state === 'caught' || underSand(t) || isDiving(t)) return; // dug in under the sand or mid-Dive: nothing reaches it (an older cast arriving late included)
    if (move.kind === 'damage') {
      let dmg = Math.round(computeDamage(offenseOf(caster), defenseOf(t), t.maxHp, move, cStages, stagesOf(t), h.rng) * wm); // into the WORN defence (COMBAT.ARMOR)
      if (move.airborneMult && t.y > GAME.SURFACE_Y) dmg = Math.round(dmg * move.airborneMult); // Gust vs a flyer
      h.events.push({ type: 'moveHit', casterId: caster.id, targetId: t.id, moveId: move.id, damage: dmg }); // a 0 shows the fizzle
      if (dmg > 0) h.damageAbs(t, dmg, caster.id, move.category);
      this.recoil(caster, move, dmg);
      if (move.effect && (move.effect.chance === undefined || h.rng() < move.effect.chance)) this.applyEffectTo(caster, t, move);
    } else {
      this.applyEffectTo(caster, t, move);
    }
  }

  /** Canon Commander (Dondozo + Tatsugiri): true while a Tatsugiri paired to this Dondozo is sheltering in its mouth. */
  private commanded(caster: Entity): boolean {
    if (caster.species.id !== 'dondozo') return false;
    for (const e of this.host.byId.values()) if (e.pairBossId === caster.id && e.shelterT > 0 && e.state !== 'ko' && e.state !== 'removed' && e.state !== 'caught') return true;
    return false;
  }

  /** Canon recoil (`MoveConfig.recoil`, Wave Crash's third): the caster takes a share of the damage it just dealt —
   *  never below WAVE_CRASH.RECOIL_FLOOR_HP, so a move can wound its user but never KO it. */
  private recoil(caster: Entity, move: MoveConfig, dealt: number) {
    if (!move.recoil || dealt <= 0) return;
    const floor = Math.min(caster.hp, WAVE_CRASH.RECOIL_FLOOR_HP);
    const taken = Math.max(0, Math.min(Math.max(1, Math.round(dealt * move.recoil)), caster.hp - floor));
    if (taken <= 0) return;
    caster.hp -= taken;
    this.host.events.push({ type: 'moveRecoil', entityId: caster.id, moveId: move.id, damage: taken });
  }

  private applyEffectTo(caster: Entity, target: Entity, move: MoveConfig) {
    const fx = move.effect;
    if (!fx) return;
    const h = this.host;
    switch (fx.type) {
      case 'slow': target.slowT = Math.max(target.slowT, fx.duration); break;
      case 'blind': target.blindT = Math.max(target.blindT, fx.duration); break;
      case 'stun': target.stunT = Math.max(target.stunT, fx.duration); break;
      case 'defDrop': target.defStage = 1 - fx.magnitude; target.defStageUntil = h.time + fx.duration; break;
      case 'atkDrop': target.atkStage = 1 - fx.magnitude; target.atkStageUntil = h.time + fx.duration; break;
      case 'defUp': target.defStage = 1 + fx.magnitude; target.defStageUntil = h.time + fx.duration; break;
      case 'speedUp': target.slowT = 0; target.speedMul = Math.min(1.6, target.speedMul * (1 + fx.magnitude * 0.5)); break;
      case 'heal': {
        // healing energy only mends ALLIES — forced into a rival it disrupts, draining that
        // same fraction of their health (so Heal Pulse aimed at a boss hurts, never helps)
        const ally = caster.id === target.id
          || (caster.role === 'partner' && target.role === 'partner')
          || (caster.groupId >= 0 && caster.groupId === target.groupId);
        if (!ally) {
          const dmg = Math.round(target.maxHp * fx.magnitude);
          h.events.push({ type: 'moveHit', casterId: caster.id, targetId: target.id, moveId: move.id, damage: dmg });
          h.damageAbs(target, dmg, caster.id, 'special'); // forced healing energy is a special hit
          break;
        }
        if (fx.duration <= 0.6) {
          const amt = Math.round(target.maxHp * fx.magnitude);
          target.hp = Math.min(target.maxHp, target.hp + amt);
          h.events.push({ type: 'heal', targetId: target.id, amount: amt });
        } else {
          target.hotRate = (target.maxHp * fx.magnitude) / fx.duration;
          target.hotT = fx.duration;
          // the water veil wraps the body for as long as the regen runs (Aqua Ring)
          target.veilT = target.veilDur = fx.duration;
        }
        break;
      }
      case 'conceal': target.concealT = target.concealDur = fx.duration; break;
      // blown back: a shove away from the caster, outside the cruise clamp — heavier bodies budge less
      case 'push': {
        const dx = target.x - caster.x, dy = target.y - caster.y, dz = target.z - caster.z;
        const d = len3(dx, dy, dz) || 1e-4;
        const pow = fx.magnitude / (0.6 + target.species.size * 0.35);
        target.kbx = (dx / d) * pow; target.kby = (dy / d) * pow * 0.3; target.kbz = (dz / d) * pow;
        target.kbT = Math.max(target.kbT, fx.duration);
        break;
      }
      // frozen solid: a hard stun wearing a casing of ice (the renderer draws the block)
      case 'freeze': target.stunT = Math.max(target.stunT, fx.duration); target.frozenT = Math.max(target.frozenT, fx.duration); break;
      // Whirlpool: held spinning in the funnel for TURNS spins, drained for SPIN_DRAIN_MULT of the move's damage on each (Ecosystem.tickTrap)
      case 'trap': {
        const W = WHIRLPOOL;
        const turns = W.TURNS[0] + Math.floor(h.rng() * (W.TURNS[1] - W.TURNS[0] + 1));
        const dur = turns * W.TURN_SECONDS;
        // half of a FRESH hit (intact armour): the opening hit has just worn the target's Sp. Def, and the spins repeat half the hit, not more
        const drain = Math.max(1, Math.round(computeDamage(offenseOf(caster), target.cs, target.maxHp, move, stagesOf(caster), stagesOf(target), h.rng) * (h.weatherMult?.(move) ?? 1) * W.SPIN_DRAIN_MULT));
        target.trap = { t: dur, dur, turns, next: W.TURN_SECONDS, dmg: drain, by: caster.id, cx: target.x, cy: target.y, cz: target.z };
        target.stunT = Math.max(target.stunT, dur);
        break;
      }
    }
    if (fx.type !== 'heal') h.events.push({ type: 'effect', targetId: target.id, effect: fx.type, magnitude: fx.magnitude });
  }
}
