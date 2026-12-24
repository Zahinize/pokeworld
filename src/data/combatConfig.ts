/**
 * Combat tunables — every balance dial for moves, retaliation, player HP and bosses lives here.
 * (Replaces the old percentage DAMAGE_TABLE from damageRules.ts.)
 */
/**
 * Ranged moves fly as BOLTS (USER RULING 2026-12-11): a beam, jet or glob leaves the mouth as a finite shot that flies
 * straight and fast — it never steers after the mouth, so a trainer who changes direction during the wind-up or the flight
 * dodges it. The aim leads the target by its velocity at launch (a steady swimmer is hit; a jink is not). A shot that
 * misses flies OVERSHOOT m past where it was aimed and dies. LEN is the drawn length of the bolt by engine style (m);
 * the speeds live beside the styles in moveSystem's STYLE_SPEED (and a move's own projSpeed).
 */
export const BOLT = {
  OVERSHOOT: 5,
  /** Shaft length by style, metres. Doubled 2026-12-13 (USER FEEDBACK: "thick and short" → long, lean beams). */
  LEN: { beam: 10, jet: 7, bubbles: 6, darts: 5, default: 6 } as Record<string, number>,
  /** Shaft and head width as a share of the style's base width (0.7 = 30 % leaner, same ruling). */
  WIDTH: 0.7,
};

export const COMBAT = {
  /** Damage formula: power/100 × (AtkEff/DefEff) × BASE_DAMAGE, ±VARIANCE, clamped to [MIN,MAX]×maxHp. */
  BASE_DAMAGE: 55,
  VARIANCE: 0.1,
  MIN_DAMAGE_FRAC: 0.04,
  MAX_DAMAGE_FRAC: 0.55,
  /** ARMOUR WEAR (USER REQUEST 2026-12-21: "show how Def / Sp. Def gets depleted with HP in their health bar"). Every
   *  Pokémon's two defences wear down WITH the damage it takes: a hit of d on a Pokémon of max HP M chips the defence the
   *  move ran into (physical → Def, special → Sp. Def; a plain hit → both, half each) by d/M × PER_HP of its full value,
   *  never below FLOOR of it, and the worn defence multiplies the stat in the damage formula (sim/combat.ts defenseOf) —
   *  so pounding one side cracks that side and the fight accelerates. Left alone (no hit for HEALTH_BAR_TTL s) the armour
   *  re-hardens at REGEN_PER_SEC of the full value per second. Every health bar shows the two strips under the HP. */
  ARMOR: { PER_HP: 0.6, FLOOR: 0.6, REGEN_PER_SEC: 0.02 },

  /** Wild retaliation probabilities (see design §7). */
  RETALIATE_VS_PREDATOR_BASE: 0.35,
  RETALIATE_AGGRESSION_W: 0.5,
  RETALIATE_FEAR_W: 0.25,
  RETALIATE_VS_PLAYER_BASE: 0.25,
  /** Predator turns on the player after a ball hit / failed capture. */
  PREDATOR_VS_PLAYER_CHANCE: 0.5,
  /** Max retaliations per entity per window (anti-chaos). */
  RETALIATE_WINDOW: 10,
  RETALIATE_MAX_IN_WINDOW: 2,
  /** Fury — a reef Pokémon fighting a SKY raider: +50% Attack and HP for the fight (never vs the trainer). */
  FURY: { ATK_MULT: 1.5, HP_MULT: 1.5, DURATION: 12, FIGHT_DURATION: 6 },
  /** The trainer: every reef Pokémon, whatever its behaviour, answers a catch attempt or a close
   *  approach — no roll, no window cap; approach retaliation repeats every COOLDOWN seconds. */
  TRAINER_HOSTILITY: { PROXIMITY_R: 7, COOLDOWN: 6 },
  /** Reef pressure: wild KOs in the last WINDOW s, over REF, cut every respawn/reinforcement delay by
   *  up to MAX_CUT; solo wilds (no school, no objective) come back after SOLO_RESPAWN s × the cut. */
  KO_PRESSURE: { WINDOW: 60, REF: 4, MAX_CUT: 0.75, SOLO_RESPAWN: 90 },
  /** Predators hunt the TRAINER like prey, on every level: PLAYER_W is the trainer's prey weight (a
   *  favourite fish is 1.0) inside PLAYER_R. A SHINY predator (SHINY_PER_LEVEL packs get one) has
   *  SHINY_MULT× HP and Attack, never ignores prey, ignores the opening grace, hunts again after
   *  SHINY_COOLDOWN_MULT of the usual rest, weighs the trainer SHINY_PLAYER_MULT× more, and eats
   *  anything that is not its own pack (SHINY_ANY_W). */
  PREDATOR_HUNT: { PLAYER_W: 0.8, PLAYER_R: 40, SHINY_PER_LEVEL: 2, SHINY_MULT: 2, SHINY_COOLDOWN_MULT: 0.25, SHINY_PLAYER_MULT: 1.5, SHINY_ANY_W: 0.35,
    /** Seconds between any two predator casts at the trainer, across the whole reef — a pack still
     *  kills a trainer who stands there, but not in two seconds (same idea as the sky raiders' gap). */
    TRAINER_CAST_GAP: 4.0,
    /** The trainer's own opening grace (s) — shorter than the reef's — after which the hunt escalates:
     *  over ESCALATE_SECONDS the trainer's prey weight grows by ESCALATE_W and the chase range by
     *  ESCALATE_R, and a predator that has bitten keeps the hunt with chance PERSIST × escalation
     *  instead of retreating — it means to kill. LEVEL_NASTY scales all of it per level. */
    PLAYER_GRACE: 10, ESCALATE_SECONDS: 120, ESCALATE_W: 1.0, ESCALATE_R: 0.5, PERSIST: 0.7,
    /** Escalation starts here the moment the grace ends (not from zero) and ramps to 1. */
    ESCALATE_FLOOR: 0.5,
    LEVEL_NASTY: { 1: 1.0, 2: 1.1, 3: 1.2, 4: 1.3 } as Record<number, number>,
    /** The posse: this many predators are ALWAYS on the trainer's trail after the grace — idle roamers
     *  are conscripted from anywhere on the reef, then ones chasing fish are pulled off them — and a
     *  predator hunting the trainer never gives up for distance: it crosses the reef, and when it cannot
     *  bite yet it circles. The trainer kills them, catches them, or keeps moving; standing still is death. */
    HUNTERS_MIN: { 1: 2, 2: 3, 3: 3, 4: 4 } as Record<number, number>,
    /** Companion levels: the TEAM is the prey — predators weigh a companion exactly as they weigh the trainer,
     *  stay on it with the same persistence, and the posse grows by this many hunters per active companion,
     *  spread over trainer and companions (the least-hunted member gets the next conscript). */
    TEAM_EXTRA_PER_COMPANION: 1 },
  /** No single hit on the TRAINER takes more than this fraction of max HP, per level (the generic clamp is
   *  55 %, which every predator reaches — two hits killed). A shiny or legendary attacker keeps SHINY_MULT× more.
   *  Four hits to fall on Level 1, three on Level 4, with regen in between. */
  /** A guardian answering the trainer (a ball on its school, the trainer too close) fights for this long —
   *  several casts, not one — following up to GAME.GUARDIAN_LEASH past its school before it always turns back. */
  GUARDIAN_DEFEND_DURATION: 5,
  PLAYER_HIT_CAP: { FRAC: { 1: 0.30, 2: 0.33, 3: 0.36, 4: 0.40 } as Record<number, number>, DEFAULT: 0.36, SHINY_MULT: 1.25 },

  /** Player. */
  PLAYER_MAX_HP: 100,
  PLAYER_DEF_NORM: 100,
  /** USER RULING 2026-12-11: regen halved (was 2) — staying alive should take effort, for the trainer and the Pokémon alike. */
  PLAYER_REGEN_PER_SEC: 1,
  PLAYER_REGEN_GRACE: 6,
  /** Downed → recovery countdown → random safe respawn. */
  PLAYER_RECOVERY_SECONDS: 5,
  PLAYER_RESPAWN_HP_FRAC: 0.5,
  PLAYER_RESPAWN_SAFE_DIST: 30,
  PLAYER_RESPAWN_CALM: 3,
  /** Lifelines: hearts under the mission label. Every KO costs one; the fourth wipes the level's
   *  progress — the trainer starts that level from scratch (collection and other levels are safe). */
  PLAYER_LIVES: 4,
  /** The blue heart (treasure chest loot) can raise lifelines past the starting four, up to this. */
  PLAYER_LIVES_MAX: 6,

  /** Projectile/beam range multiplier by caster stage — evolved Pokémon strike from further away. */
  RANGE_STAGE_MULT: [1, 1.35, 1.7] as const,

  /** Duels. */
  DUEL_MAX_CONCURRENT: 4,
  /** A sky raider under the reef that strikes the trainer or a reef Pokémon is dueled by the nearest
   *  free companion within this many metres (L3/L4) — the raider is a bird out of its element. */
  RAID_DUEL_ASSIST_R: 16,
  DUEL_ORBIT_MIN: 3,
  DUEL_ORBIT_MAX: 5,
  DUEL_BREAK_DIST: 40,
  DUEL_FLEE_HP_FRAC: 0.25,
  DUEL_FLEE_CHANCE: 0.25,
  /** Fainted wilds: catchable window, catch multiplier, recovery HP. */
  FAINT_DURATION: 8,
  FAINT_CATCH_MULT: 3,
  FAINT_RECOVER_HP_FRAC: 0.2,

  /** Guardian strikes the trainer when a guarded group member is being caught. */
  GUARDIAN_DEFEND_CATCH_CHANCE: 1, // always: ball a guarded Pokémon and its guardian lunges (user ruling)

  /** Group revenge. */
  REVENGE_RADIUS: 20,
  REVENGE_MAX_CASTERS: 6,
  REVENGE_STAGGER: 0.2,

  /** FX / perf caps. */
  MAX_PROJECTILES: 12,
  MAX_FX: 96,
  MAX_DAMAGE_NUMBERS: 24,

  /** Companion party. */
  PARTY_SIZE: 6,
  ACTIVE_COMPANIONS: 2,
  /** SHINY reef wilds (USER REQUEST 2026-12-20): every reef Pokémon that is not a predator (they carry their own
   *  pack-lead shinies), a reef giant, a legendary, the Lapras ferry, a trial sprite, a chest guardian or a boss rolls
   *  shiny with CHANCE when it spawns — in the dive's first population (generator.ts, seeded) and as a reinforcement
   *  (Ecosystem). A shiny wild has HP_MULT× HP, ATK_MULT× Attack and Sp. Atk, DEF_MULT× Defense and Sp. Def, keeps
   *  CATCH_MULT of the catch odds (twice as hard to hold — catching.ts), is its own trophy and party pick
   *  (<id>__shiny). No nearby alert: the trainer spots a shiny by eye (USER RULING 2026-12-21). */
  REEF_SHINY: { CHANCE: 0.2, HP_MULT: 2, ATK_MULT: 1.5, DEF_MULT: 1.5, CATCH_MULT: 0.5 },   // USER TUNING 2026-12-20: one in five, the bite softened to 1.5× (a shiny school KO'd the trainer at 2×)
  /** At most this many SHINY Pokémon in a party, a shiny Boss Pokémon included — six shinies steamrolled L3/L4. */
  /** Rolled move kits (kits.ts, USER REQUEST 2026-12-20): a LEARNED damage move may not exceed the stage's power ceiling
   *  (stage 0 / 1 / 2) — the hand-tuned kits top out near 65 / 90 / 120, so a Horsea never rolls Hydro Pump. */
  KIT_ROLL: { POWER_CAP: [65, 90, 999] },
  PARTY_SHINY_MAX: 3,
  /** Companion levels (L3/L4): every wild predator spawns at these multiples of HP, Attack and swim speed, so it
   *  can run the trainer and the team down — they must fight it, not outswim it. Bosses have their own tuning.
   *  2026-11-18 playtest: 2× HP/Attack/speed killed the trainer and team too often — all three cut by 40 % to 1.2×. */
  ELITE_PREDATORS: { HP: 1.2, ATK: 1.2, SPEED: 1.2 },
  /** Companion levels (L3/L4): every wild predator AND every mission Pokémon is a hunter — SPEED× faster (on top of
   *  ELITE_PREDATORS for the predators), move cooldowns × COOLDOWN, and the moment it goes for the trainer or a
   *  companion it gets a CHASE_SECONDS burst at CHASE_SPEED× with a bubble stream boiling off it. */
  HUNTERS: { SPEED: 1.2, COOLDOWN: 0.5, CHASE_SPEED: 1.5, CHASE_SECONDS: 5 },
  /** Solo levels felt slow (USER RULING 2026-11-22): wild predators and curious explorers swim this much faster per
   *  level (cruise and burst alike, on top of a shiny lead's or an elite's own multipliers). Levels not listed = ×1. */
  WILD_PACE: { predator: { 1: 1.5, 2: 1.5 }, curious: { 1: 1.3, 2: 1.3 } } as Record<'predator' | 'curious', Record<number, number>>,
  /** Phones and tablets (USER RULING 2026-12-21): on L1/L2 the predators reached and killed the trainer before the small
   *  screen let them see which one was closing in — on a touch device a wild predator swims at this fraction of its pace
   *  (on top of WILD_PACE, so ×1.5 × 0.5 = ×0.75 of the species' base; cruise, burst and hunt alike). Desktop keeps ×1.
   *  Levels not listed = ×1. */
  WILD_PACE_TOUCH: { predator: { 1: 0.5, 2: 0.5 } } as Partial<Record<'predator' | 'curious', Record<number, number>>>,
  /** Bottom dwellers (USER RULING 2026-11-23) — the solo floor Pokémon (Krabby, Kingler, Shellder, Staryu, Omastar…):
   *  BURROW: at rest, with CHANCE per rest cycle, one digs a hole in the sand (BIG_CHANCE of them big; radius HOLE_R × size,
   *  small/big) and hides in it for HIDE s — unseen, out of every hash query, no ball or move reaches it. DIG is the dig-in
   *  and pop-out animation time.
   *  AMBUSH: a Poké Ball that FAILS on one makes it dig in on the spot and tunnel under the sand toward the trainer at
   *  STAT_MULT× speed with STAT_MULT× Attack for BOOST_SECONDS; within STRIKE_R of the trainer's footprint it erupts and
   *  strikes (the retaliation lunge, boosted). Past GIVE_UP_R or after MAX_SECONDS it surfaces empty-handed. The hole it
   *  dug stays HOLE_SECONDS on the sand (a resting dweller's hole fades BURROW.FADE s after it climbs out).
   *  LUNGE: vicious — every EVERY s (an interval in SECONDS; the ruling's "10-15ms" is read as seconds) a dweller lunges at
   *  the nearest wild or the trainer within RADIUS at burst × SPEED, casts once on reach and gives up after MAX_SECONDS.
   *  Only MISSION dwellers lunge at wilds; the ambient extras lunge at the trainer alone (USER RULING 2026-11-23).
   *  Lunges at the trainer share the predators' reef-wide cast gap, so a ring of Krabby cannot kill in two seconds. */
  BOTTOM: {
    BURROW: { CHANCE: 0.35, BIG_CHANCE: 0.4, HOLE_R: [0.9, 1.6] as readonly [number, number], HIDE: [5, 10] as readonly [number, number], DIG: 0.5, FADE: 1.5 },
    AMBUSH: { STAT_MULT: 1.5, BOOST_SECONDS: 10, STRIKE_R: 2.5, MAX_SECONDS: 8, GIVE_UP_R: 45,
      /** An ambush burrow stays open on the sand this long after the dweller leaves it (USER RULING 2026-11-23: ten
       *  minutes — the reef visibly remembers the attack; it is saved with the run and survives a resume). */
      HOLE_SECONDS: 600 },
    LUNGE: { RADIUS: 20, EVERY: [10, 15] as readonly [number, number], SPEED: 1.25, MAX_SECONDS: 6 },
  },
  /** Benched companions keep their wounds and heal this fraction of max HP per second on the bench
   *  (~70s from empty to full). Swapping is never a free full-heal; active healers still work. */
  BENCH_REGEN_FRAC_PER_SEC: 0.015,

  /** Extra render shrink for oversized companions (× the global 0.62 partner scale). */
  COMPANION_GIANT_SHRINK: { gyarados: 0.56, dondozo: 0.56, kyogre: 0.56, wailord: 0.56 } as Record<string, number>,

  /** Boss charge: telegraph → lunge → recovery. */
  CHARGE_TELEGRAPH: 1.0,
  CHARGE_RECOVERY: 4,
  /** Through the recovery a boss circles its mark at this fraction of its fighting pace (never standing still). */
  CHARGE_RECOVERY_PACE: 0.5,
  /** A charge's lunge ends CHARGE_LANDED_PAST m beyond whoever it hit, or CHARGE_OVERSHOOT m past its mark when it
   *  missed (2026-12-04): the boss recovers right there instead of carrying on for the full 1.3 s and crawling back
   *  from thirty metres out — the punish window opens beside you, and the boss is back in the fight sooner. */
  CHARGE_LANDED_PAST: 3, CHARGE_OVERSHOOT: 8,
  CHARGE_PLAYER_DAMAGE: [30, 40] as const,
  CHARGE_COMPANION_MULT: 1.5,
} as const;

/** Per-boss stat multipliers and charge cadence (level configs reference these by boss id). `def` scales Defense
 *  (what physical moves run into), `spDef` Special Defense (special moves) — see computeDamage. */
export interface BossTuning { hp: number; atk: number; def: number; spDef: number; chargeEvery: number; chargeSpeed: number }
/** Bosses fight at 2× HP/Attack — stage-2 frontlines (Kingdra/Gyarados/Basculegion) melt 1× rulers.
 *  Defense (USER RULING 2026-11-28): Kyogre is armoured on both sides (×1.5), a long fight that rewards the
 *  hardest hitters rather than another HP doubling; Dondozo is a physical wall (Defense ×1.3, Sp. Def ×1)
 *  so special attackers — Kingdra's Dragon Pulse, Lanturn's Thunder — are the answer to it. */
export const BOSS_TUNING: Record<string, BossTuning> = {
  dondozo: { hp: 2, atk: 2, def: 1.3, spDef: 1, chargeEvery: 20, chargeSpeed: 9 },
  tatsugiri: { hp: 2, atk: 2, def: 1, spDef: 1, chargeEvery: 26, chargeSpeed: 7 },
  basculegion: { hp: 2, atk: 2, def: 1, spDef: 1, chargeEvery: 18, chargeSpeed: 10 },
  wailord: { hp: 3.75, atk: 2, def: 1, spDef: 1, chargeEvery: 20, chargeSpeed: 8 }, // 25 → 20 (2026-12-04): the least charging boss; hp 2 → 3.5 (USER RULING 2026-12-23, FLOAT_WHALE: "difficult to kill" — more HP, its defences as soft as ever; tuned so a party that wins loses four or five on the way; 3.5 → 3.75 the same day on "Make it harder", with GULP_HEAL 4 → 6 % and AMNESIA_SPDEF 1.5 → 2)
  kyogre: { hp: 2, atk: 2, def: 1.5, spDef: 1.5, chargeEvery: 15, chargeSpeed: 11 },
};

/**
 * Primal Reversion (USER DECISIONS 2026-12-04): on half of L4 dives (CHANCE, rolled when its wave rises) the boss Kyogre
 * takes back its true form mid-fight. Lore (Omega Ruby dex, Primordial Sea ability, ORAS Cave of Origin): drawing in
 * nature's energy it reverts to Primal Kyogre — 9.8 m to the base form's 4.5, stats 100/150/90/180/160/90 — and its
 * Primordial Sea sets heavy rain that boosts Water moves and makes Fire moves fail. Here: the first time it drops under
 * HP_TRIGGER it stops for REVERT_T s, shuddering and lit like Chinchou, and drains the nearest wild Pokémon (they faint,
 * their life streams into it: DRAIN_*), growing over the last GROW_T s to SCALE× (9.5 m, Wailord-class — the canon 2.2×
 * would swamp the trench). Then: primal stats through the same boss tuning, HP surged to HEAL_TO of the new pool, the
 * Primordial Sea (every Water move ×RAIN_WATER_MULT, Fire moves ×0, storm gloom, rain, swells, lightning) for the rest
 * of the fight, the current up to CURRENT, and VORTEX_N free whirlpools opened around the trainer (VORTEX_*). A form of
 * the same species: same collection token, dex entry and Origin Pulse carrier.
 */
export const PRIMAL = {
  CHANCE: 0.5, HP_TRIGGER: 0.5, REVERT_T: 3.5, GROW_T: 1.2, SCALE: 1.46, HEAL_TO: 0.65,
  /** PokeAPI pokemon/10077 (kyogre-primal) base stats; the base form is 100/100/90/150/140/90. The combat stats come
   *  from Kyogre's own by the raw ratios (Atk ×1.5, Sp. Atk ×1.2, Sp. Def ×1.14), because the 20–140 stat curve
   *  (pokeapi/hp.ts) already clips Kyogre's 150 Sp. Atk and 140 Sp. Def — put through the curve, the primal gains would
   *  vanish. Max HP is the curve's bulk of these stats, as for every species. */
  STATS: { hp: 100, atk: 150, def: 90, spAtk: 180, spDef: 160, speed: 90 },
  RAIN_WATER_MULT: 1.25, CURRENT: 2.8, SHAKE: 3,
  /** Rain streaks drawn above the surface per graphics tier (fixed pools at mount). */
  RAIN: { high: 600, medium: 300, low: 0 } as Record<string, number>,
  DRAIN_R: 28, DRAIN_MAX: 8, DRAIN_EVERY: 0.35,
  /** Free whirlpools on completion: how many, catch radius, life, placement ring around the trainer, re-catch grace. */
  VORTEX_N: [3, 5] as const, VORTEX_R: 3.5, VORTEX_DUR: 12, VORTEX_NEAR: 6, VORTEX_FAR: 14, VORTEX_MIN_D: 3, VORTEX_GRACE: 2,
};

/**
 * Whirlpool (USER RULING 2026-12-02): the hit traps the target in a spinning funnel of water for TURNS full spins of
 * TURN_SECONDS each — whirled round the funnel's centre (ORBIT_R_MULT × size), rolled over on itself once per spin,
 * lifted LIFT × size by the end — and drained once per spin for SPIN_DRAIN_MULT of the move's own damage (so a
 * 4-spin trap lands the hit three times over). The trainer is whirled too: the view turns through the same spins,
 * the swim is lost, and the drain runs through the level hit cap. Designed from the games' look: a tall twisting
 * sleeve of white-cyan ribbons.
 * Toned down (USER RULING 2026-12-03, "way too strong"): 3–5 spins → 2–4, spin drains halved, trainer drain 0.4 →
 * 0.25 of the hit, cooldown 9 → 12 s.
 */
export const WHIRLPOOL = {
  TURNS: [2, 4] as const, TURN_SECONDS: 0.9, ORBIT_R_MULT: 0.35, LIFT: 0.6,
  /** Each spin drains this share of the hit from a whirled Pokémon. */
  SPIN_DRAIN_MULT: 0.5,
  /** The trainer's per-spin drain is this share of the hit: at the full hit a five-spin funnel killed from full HP on its own. */
  PLAYER_DRAIN_MULT: 0.25,
};

/**
 * Dive (USER RULING 2026-12-02, designed from the Unite reference: two swirling blue pools, one where the user vanishes and
 * one it bursts out of): the caster plunges into a pool that opens under it (DOWN s, fading as it sinks), travels unseen and
 * untouchable — no ball, move or laser reaches it, predators lose it — straight at its target at SPEED m/s (never longer than
 * UNDER_MAX s), then a second pool opens beneath the target and the caster erupts through it over UP s, striking as it
 * breaks out. The trainer can be dived too: the burst from below lifts them PLAYER_LIFT m/s. A target that is gone or
 * unreachable by the time the dive arrives makes the caster surface where it is, empty-handed.
 */
export const DIVE = {
  DOWN: 0.3, SPEED: 22, UNDER_MAX: 0.9, UP: 0.35,
  /** The exit pool opens this far (× caster size) under the target; the caster climbs from there to just above it. */
  DEPTH: 1.1,
  PLAYER_LIFT: 5,
};

/**
 * Origin Pulse (USER RULING 2026-12-03, Kyogre's signature, built from the games' look: a barrage of huge glowing
 * water orbs): over the move's chargeTime ORBS spheres of ORB_MULT × size radius wink into being one after another
 * in a crescent of CRESCENT_R_MULT × size bowed toward the target (ARC radians wide), then fire down one line —
 * the lead orb is the hit, and every orb behind it leaves its slot once the lead has pulled GAP metres ahead,
 * fanning SPREAD metres to either side. When the lead lands, the rest arrive on its heels and each bursts on the
 * target in turn: one hit of damage, ORBS splashes of light. Drawn by MoveFx (style 'barrage', shader originOrb).
 */
export const ORIGIN_PULSE = {
  ORBS: 7, GAP: 3.2, SPREAD: 1.0, ORB_MULT: 0.19, CRESCENT_R_MULT: 0.5, ARC: 2.4,
  /** Each orb's burst on the target lasts this long. */
  BURST: 0.42,
};

/**
 * Water Spout (USER RULING 2026-12-03, Wailord's signature, built from canon: the games' animation and the Hoenn-era anime
 * show a towering geyser erupting from Wailord's back and coming down on the foe; its Pokédex entries have it breathing
 * through nostrils it raises above the sea; and the move's own rule is that its power follows the user's HP — 150 at full,
 * fading as it is worn down). On release a column erupts from the blowhole (BACK_MULT × size above the body) and climbs to
 * the surface at RISE_SPEED m/s (RISE seconds, clamped), breaks the swell into spreading rings over the target, and comes
 * back down as a cone of rain at FALL_SPEED m/s (FALL seconds, clamped) centred on the target's LIVE position — the strike
 * lands when the rain does, wherever the target swam to. The column holds through the fall and collapses over LINGER s.
 * The column's width and the rain's density follow the same HP share as the damage.
 */
export const WATER_SPOUT = {
  BACK_MULT: 0.32, RISE_SPEED: 40, RISE: [0.25, 0.5] as const, FALL_SPEED: 30, FALL: [0.3, 0.6] as const, LINGER: 0.45,
  /** Rain cone radius on the target: this × the target's size, plus a metre. */
  RAIN_R_MULT: 0.9,
};

/** Wave Crash — Dondozo's signature (Basculegion carries it too), built from canon: Scarlet/Violet's move text has the
 *  user shroud itself in water and slam into the target with its whole body, taking heavy recoil (a third of the
 *  damage dealt — `MoveConfig.recoil`), and Dondozo's Pokédex has it fight under Tatsugiri's command (the Commander
 *  ability: its stats rise while Tatsugiri sits in its mouth). SURGE: the whole-body lunge at release (m/s, capped).
 *  CREST_FOR: how long the breaking wave the body drives ahead of itself lives; the hit lands HIT_AT of the way through
 *  it, when the wave reaches the target (the body is committed from the release, like a wing dive past its limit).
 *  CREST_W_MULT / CREST_H_MULT: the wave wall's width and height × the caster's drawn size. SAND_REACH: within this
 *  of the floor the ram churns up sand. COMMANDED_MULT: the Attack multiplier on Wave Crash while Dondozo's Tatsugiri
 *  shelters in its mouth. RECOIL_FLOOR_HP: recoil never takes the user below this — no self-KO.
 *  LEGION: Basculegion's own look of the same move — the UPSTREAM SURGE (Wave Crash debuted in Legends: Arceus as its
 *  move; its Pokédex clads it in the souls of comrades that fell on the journey upstream, and a Basculin only becomes
 *  one after surviving heavy recoil, so the recoil this move costs IS the journey). W_MULT / H_MULT: a narrow, tall
 *  bow wave instead of Dondozo's wide wall; WAKE_ANGLE: the V-wake's half-angle (rad); AFTERIMAGES: the soul
 *  after-images trailing the run; SOUL_COLOR: the wisps' violet (the water itself stays light blue). */
export const WAVE_CRASH = {
  SURGE: 18, CREST_FOR: 0.5, HIT_AT: 0.7, CREST_W_MULT: 2.2, CREST_H_MULT: 1.1, SAND_REACH: 3, COMMANDED_MULT: 1.5, RECOIL_FLOOR_HP: 1,
  LEGION: { W_MULT: 0.9, H_MULT: 1.6, WAKE_ANGLE: 0.6, AFTERIMAGES: 4, SOUL_COLOR: '#b8a8ff' },
};

/** Swagger: every boss moves this much faster while the fight is on — brawl, saddle ride and charge lunge
 *  alike (never while dormant in its lair). The charge telegraph is unchanged, so the warning stays fair. */
export const BOSS_FIGHT_SPEED_MULT = 1.5;
/** Swagger, part two: bosses ATTACK this much faster too — move cooldowns tick at this rate and every charge
 *  gap (the opening one, the ordered, dumb and soul-bought ones alike) is divided by it. The charge telegraph
 *  and the recovery stagger are untouched: the warning stays fair and the punish window stays open. */
export const BOSS_ATTACK_RATE_MULT = 3;      // 1.5 swagger × 1.5 rage = 2.25 (2026-11-18); 3 (USER RULING 2026-12-11): more agile bosses, harder fights — casts every 1.7–2.3 s, Kyogre charging every ~5 s
/** Rage: every wild boss hits this much harder on top of BOSS_TUNING — its moves and its charge alike. Companion
 *  boss trophies (a caught Dondozo fighting for you) are untouched. */
export const BOSS_ATK_MULT = 1.5;

/** Milotic calms anger (Pokédex): a predator within this many metres of one will not start a hunt on reef
 *  prey, and one already chasing a fish breaks off. The trainer's posse is unaffected — the hunt for
 *  them is the game's pressure and never pauses. */
export const MILOTIC_CALM_R = 16;

/** The Level 3 commander duo (Pokédex lore): Tatsugiri commands, Dondozo obeys.
 *  ORDER: while Tatsugiri lives, every Dondozo charge is called by it — charges come at ORDER_CHARGE_MULT of
 *  the usual gap. Without its commander Dondozo is slow and dumb: charge gaps × DUMB_CHARGE_MULT, lunges aimed
 *  up to DUMB_AIM_ERR rad off, brawl speed × DUMB_SPEED_MULT, and every DUMB_WANDER_EVERY s it loses the plot
 *  for DUMB_WANDER_FOR s. SHELTER: under SHELTER_HP Tatsugiri hides in Dondozo's mouth — untargetable and unseen
 *  — until Dondozo is staggered by a charge recovery, then it is exposed for EXPOSE_FOR s. BAIT: every
 *  BAIT_EVERY s (first after BAIT_FIRST) Tatsugiri drifts BAIT_DIST m out and floats limp showing BAIT_FAKE_HP;
 *  a trainer or companion within BAIT_TRIGGER_R springs Dondozo's ambush charge with a telegraph cut to
 *  AMBUSH_TELEGRAPH_MULT. GULP: under GULP_HP, every GULP_EVERY s Dondozo inhales for GULP_FOR s — reef fish
 *  within GULP_PULL_R are dragged toward its mouth, up to GULP_MAX are swallowed for GULP_HEAL of max HP each;
 *  nothing edible within GULP_RADIUS leaves it hungry (retry after HUNGRY_RETRY). */
export const COMMANDER = {
  ORDER_CHARGE_MULT: 0.5, DUMB_CHARGE_MULT: 1.6, DUMB_AIM_ERR: 0.45, DUMB_SPEED_MULT: 0.75, DUMB_WANDER_EVERY: 9, DUMB_WANDER_FOR: 3,
  SHELTER_HP: 0.4, EXPOSE_FOR: 6,
  BAIT_FIRST: 14, BAIT_EVERY: 35, BAIT_FOR: 9, BAIT_DIST: 10, BAIT_TRIGGER_R: 6, BAIT_FAKE_HP: 0.12, AMBUSH_TELEGRAPH_MULT: 0.5, LURK_BEHIND: 8,
  GULP_HP: 0.5, GULP_EVERY: 25, GULP_FOR: 4, GULP_RADIUS: 30, GULP_PULL_R: 12, GULP_PULL_SPEED: 9, GULP_MAX: 4, GULP_HEAL: 0.06, HUNGRY_RETRY: 12,
};

/** Basculegion, Level 4's first boss (Pokédex lore: it clads itself in the souls of fallen comrades).
 *  SOULS: every reef Pokémon KO'd in the level before the fight feeds it — SOULS_PER_KO wisps each, between
 *  SOULS_MIN and SOULS_MAX. Each wisp is +SOUL_HP of max HP when the fight opens, and is spent after a charge
 *  for an extra Wave Crash: the move itself, thrown as it comes out of that charge's recovery (cooldown waived).
 *  LAST RESPECTS: a companion downed in the fight is absorbed — its next attack (move or charge) hits
 *  RESPECT_ATK harder per soul absorbed (up to RESPECT_MAX), within RESPECT_WINDOW s, and the first
 *  RESPECT_MAX companions absorbed in a fight each add a wisp (capped: it must not feed itself forever).
 *  UPSTREAM SURGE: from SURGE_FIRST, every SURGE_EVERY s, it drives a current down a lane SURGE_LEN long and
 *  SURGE_WIDTH to each side for SURGE_PUSH_FOR s — trainer (SURGE_PUSH m/s²) and companions (SURGE_PARTNER_PUSH
 *  m/s) are swept back unless a reef rock stands within BRACE_REACH between them and the boss — then it rushes
 *  down the lane with no further telegraph. */
export const LEGION = {
  SOULS_PER_KO: 0.5, SOULS_MIN: 2, SOULS_MAX: 8, SOUL_HP: 0.04,
  RESPECT_ATK: 0.5, RESPECT_MAX: 3, RESPECT_WINDOW: 30,
  SURGE_FIRST: 10, SURGE_EVERY: 22, SURGE_PUSH_FOR: 3, SURGE_LEN: 45, SURGE_WIDTH: 9, SURGE_PUSH: 16, SURGE_PARTNER_PUSH: 9, BRACE_REACH: 4.5,
};

/**
 * Wailord, Level 4's second wave — the Float Whale (USER RULING 2026-12-23: "agile and more attacking… it looks like a
 * sitting duck", "attacks its moves every 3 s", "quick and difficult to kill"). Built from its Pokédex and learnset:
 *
 * THE FLOAT WHALE (species data: 14.5 m long and only 398 kg; Wailmer "bounces like a ball"; it learns Bounce). In the
 * fight it swims at PACE × a boss's usual cruise and closes at BURST × its burst, turning with AGILITY (a reef giant
 * turns at 0.22), and never parks: it CIRCLES its prey at ORBIT_R, casting on the move. CAST_EVERY: it never goes
 * longer than this without an attack (a move, a breach's splash, a ram, a Bounce, a gulp charge) — past CAST_EVERY −
 * CAST_SLACK a cooldown is waived; CAST_GAP is the least time between two casts, so the two moves alternate instead of
 * leaving together; when its prey is out of reach the cast goes to whoever of the team is in reach. Too big to be held:
 * a Whirlpool cannot spin it and a stun or freeze on it is cut to STUN_CAP s. "When chasing prey" (Sapphire): its prey is the most WOUNDED companion within CHASE_R. BOUNCE: with
 * CROWD_N companions within CROWD_R of its hide, or CROWD_DMG of its max HP lost inside CROWD_WINDOW s, it springs
 * BOUNCE_DIST m up and away over BOUNCE_FOR s (apex BOUNCE_H); the launch throws everyone within BOUNCE_REACH of its
 * hide back at BOUNCE_KB m/s for BOUNCE_DMG of a companion's max HP (the trainer: BOUNCE_PLAYER_DMG of a charge hit).
 * At most once every BOUNCE_EVERY s.
 *
 * BREACHING SHOCK (Black 2 / White 2, X, Sword: "it can sometimes knock out opponents with the shock created by
 * breaching and crashing its big body onto the water"). Its charge: the usual telegraph, a run for the surface, a leap
 * BREACH_HEIGHT m clear over AIR_FOR s (launched BREACH_SPAN m short of the spot above its prey), and the crash. The
 * shock is a ring spreading at SHOCK_SPEED to SHOCK_R: full force within SHOCK_FULL_DEPTH m of the surface, nothing
 * below SHOCK_SAFE_DEPTH. At full force the trainer takes a charge hit, a companion SHOCK_DMG of its max HP and
 * SHOCK_STUN s of stun; a reef wild REEF_SHOCK_DMG and the same stun (see THE TERROR OF THE REEF). Anything of the
 * team under the falling body takes the full charge hit at any depth. BREACH_RECOVERY: its softened recovery (other bosses: COMBAT.CHARGE_RECOVERY).
 * Under DOUBLE_HP it breaches twice, the second after DOUBLE_WINDUP s and no recovery.
 *
 * THE BEAT (USER RULING 2026-12-23, after seeing it: "I loved the sea surface breach… keep it every 6 seconds so it
 * does it constantly. Also, increase its charge towards the companion team more."). A breach's wind-up starts every
 * BREACH_EVERY s (start to start; it never alternates with anything now), and what follows each crash is a CHARGE AT THE
 * TEAM: RUSH_AFTER s after the crash it drives straight through its prey at RUSH_SPEED × its charge speed (homing on a
 * companion until it reaches it, a straight line at the trainer so they can swim out of it), on for RUSH_PAST m past it
 * or RUSH_MAX s; every companion in its lane takes RUSH_DMG of its max HP and is thrown aside. Every SOUND_NTH-th crash
 * is followed by the sounding instead (its charge from below), and a hungry whale with a herd in front of it gulps instead.
 *
 * ONE BREATH (Emerald: "it breathes through nostrils that it raises above the sea"; Diamond / Pearl: "it can dive to a
 * depth of almost 10,000 feet on only one breath"). The breach IS its breath; every SOUND_NTH-th breach it goes straight down on that breath, a
 * SOUNDING: SOUND_FOR s as an untargetable shadow sliding over the sand at SOUND_SPEED beneath its prey, the spot
 * locked RISE_WARN s before it comes straight up at RISE_SPEED — its own Dive — for a charge hit on whoever is still
 * within the column.
 *
 * THE HERD AND THE ONE GULP (Sapphire: "it herds them by leaping out of the water and making a humongous splash";
 * FireRed / LeafGreen: "it herds prey in a pack then swallows the massive school in one gulp"). A breach — one every HERD_EVERY s at most, so the
 * meal stays as rare as it was when breaches were ~20 s apart — drives the
 * edible reef wilds within HERD_R of the splash (HERD_MAX at most) into a ball HERD_AHEAD m ahead of it, HERD_BALL_R
 * across, held HERD_HOLD s. Under GULP_HP it follows its recovery with a charge through the ball at GULP_SPEED ×
 * its charge speed: up to GULP_MAX swallowed for GULP_HEAL of max HP each; a companion in the lane takes GULP_BODY_DMG
 * of its max HP and is thrown aside. Hit a herded Pokémon, land a ball in the ball, or swim within HERD_BREAK_R of it
 * and the herd scatters — no meal.
 *
 * THE POD ANSWERS (Sapphire: "leaping out of the sea with others in its pod"; Ultra Moon: "when a small Wailmer is
 * attacked by Sharpedo or Dhelmise, its whole pod protects it"). Once, under POD_HP: a Noble Roar (companions within
 * ROAR_R hit at ROAR_ATK for ROAR_FOR s) and POD_SIZE Wailmer arrive from POD_FROM m out (reef Wailmer within POD_JOIN_R
 * join, POD_MAX in all). They hold POD_SCREEN m off its hide toward the team, POD_SPREAD apart, at POD_PACE × their
 * burst, and slam any companion within POD_SLAM_R. Hurt one with a companion and Wailord's next move is waived its
 * cooldown, aimed at the culprit and thrown at PROTECT_ATK (PROTECT_KO if the Wailmer was taken) — one move, no stacking.
 *
 * THE TERROR OF THE REEF (USER REQUEST 2026-12-24: "make it attack and kill the fellow wild reef pokemon. Other pokemon
 * will also try to run away from Wailord during the battle"). While it fights, the reef is its prey too:
 * · CRUSHED — a reef wild under the falling body (down to SHOCK_SAFE_DEPTH) is knocked out by the crash; the shock ring
 *   does REEF_SHOCK_DMG of max HP at full force (the same depth falloff) and stuns as it stuns a companion.
 * · RUN DOWN — a wild in the lane of its charge at the team, of a gulp charge (the herd excepted: that is its meal) or in
 *   the column of its ram from below takes REEF_RAM_DMG of its max HP; one at its hide when it Bounces, REEF_BOUNCE_DMG.
 * · THE MAW — its jaws turn on the reef as it lands from every breach that a charge follows (the bite it carries into
 *   that charge), and again in the brawl or off the end of the charge, SNAP_EVERY s apart at least and only if they
 *   will have shut before the next wind-up starts to glow: the SNAP_MAX nearest wilds within SNAP_REACH m of its mouth
 *   (further than the reef runs: FEAR_CLEAR) are caught in the draught, dragged in over SNAP_LEAD s (the jaw clip's
 *   glare, gape and hold — the renderer starts the clip on this cue) and bitten as the jaws shut: knocked out. A Bounce
 *   mid-snap shuts them early, on whoever has already arrived. A free attack: its prey is still the team, and the
 *   CAST_EVERY rule and the 6-second beat run on untouched. All of these leave bodies (their own knock-out animation,
 *   flung from it); a BITTEN one also feeds it REEF_BITE_HEAL of its max HP — measured 2026-12-24 in the Level 4 fight
 *   with the hunting predators on: a reef that runs wears the team down half as much (Wailord was left at 18 % of its
 *   HP on average instead of 35 %), and at 3 % a bite the same six fights came out as before (25 %, one win in six).
 * · NOTHING ANSWERS IT — its hits on the reef raise no retaliation, no duel and no family defence.
 * And the reef RUNS: a wild within FEAR_R m of it bolts straight away from it at FEAR_PACE × its burst — breaking off a
 * hunt or a duel with a companion — until it is FEAR_CLEAR m clear (FEAR_MIN s at least); every crash sends everything
 * within SHOCK_R of the splash running for CRASH_FEAR_FOR s. Not the pod, a chest's guard, a lured or mission Pokémon,
 * one in its hole, the herd in its ball, or one in the draught of its jaws. A wild out of its reach hunts and fights the
 * team as before (USER RULING 2026-12-04 stands away from the whale).
 *
 * HARD TO KILL ("the biggest of all Pokémon"; base HP 170). BOSS_TUNING.wailord.hp carries the bulk. AMNESIA (level-up
 * learnset): the first time it drops under AMNESIA_HP its Sp. Def armour refills and its Sp. Def is × AMNESIA_SPDEF for
 * AMNESIA_FOR s.
 */
export const FLOAT_WHALE = {
  PACE: 1.7, BURST: 2.2, AGILITY: 1.3, ORBIT_R: 10, CAST_EVERY: 3, CAST_SLACK: 0.9, CAST_GAP: 2.0, CHASE_R: 25, STUN_CAP: 0.4,
  CROWD_N: 2, CROWD_R: 9, CROWD_DMG: 0.08, CROWD_WINDOW: 3,
  BOUNCE_DIST: 15, BOUNCE_FOR: 0.8, BOUNCE_H: 4, BOUNCE_REACH: 5, BOUNCE_KB: 14, BOUNCE_DMG: 0.12, BOUNCE_PLAYER_DMG: 0.4, BOUNCE_EVERY: 8,
  BREACH_EVERY: 6, SOUND_NTH: 3, RUSH_AFTER: 0.7, RUSH_SPEED: 1, RUSH_MAX: 1.3, RUSH_PAST: 6, RUSH_DMG: 0.3,
  BREACH_HEIGHT: [6, 9] as const, BREACH_SPAN: 10, RUN_MAX: 1.6, AIR_FOR: 1.4,
  SHOCK_SPEED: 22, SHOCK_R: 30, SHOCK_FULL_DEPTH: 8, SHOCK_SAFE_DEPTH: 18, SHOCK_DMG: 0.25, SHOCK_STUN: 1.5,
  BREACH_RECOVERY: 2, DOUBLE_HP: 0.5, DOUBLE_WINDUP: 0.45,
  SOUND_FOR: 2, SOUND_SPEED: 18, RISE_WARN: 1, RISE_SPEED: 30,
  HERD_EVERY: 18, HERD_R: 30, HERD_MAX: 10, HERD_AHEAD: 10, HERD_BALL_R: 3, HERD_HOLD: 5, HERD_PULL: 12, HERD_BREAK_R: 4,
  GULP_HP: 0.6, GULP_SPEED: 0.6, GULP_MAX: 5, GULP_HEAL: 0.06, GULP_BODY_DMG: 0.3,
  POD_HP: 0.5, POD_SIZE: 2, POD_MAX: 3, POD_FROM: 34, POD_JOIN_R: 80, POD_SCREEN: 5, POD_SPREAD: 5, POD_PACE: 2.2, POD_SLAM_R: 7,
  ROAR_R: 25, ROAR_ATK: 0.8, ROAR_FOR: 10, PROTECT_ATK: 1.3, PROTECT_KO: 1.5,
  AMNESIA_HP: 0.4, AMNESIA_SPDEF: 2, AMNESIA_FOR: 20,
  FEAR_R: 18, FEAR_CLEAR: 28, FEAR_MIN: 2, FEAR_PACE: 1.1, CRASH_FEAR_FOR: 2.5,
  REEF_RAM_DMG: 1, REEF_SHOCK_DMG: 0.4, REEF_BOUNCE_DMG: 0.3, REEF_BITE_HEAL: 0.03,
  SNAP_EVERY: 1.4, SNAP_FIRST: 1, SNAP_REACH: 28, SNAP_MAX: 3, SNAP_LEAD: 1.25, SNAP_PULL: 45,
};

/** Shiny bosses multiply HP/Attack again on top of BOSS_TUNING: 2× base → 3× total. */
export const BOSS_SHINY_MULT = 1.5;
