/**
 * Move database: every species has exactly two moves — at least one damage, never two utility.
 * Companions always fight with two damage moves (COMPANION_MOVES supplies the replacement where the
 * wild kit carries a utility). See docs/moves-combat-design.md §3–4 for the design.
 */
import { SPECIES_LIST } from './species';

export type MoveStyle =
  | 'bubbles' | 'jet' | 'beam' | 'darts' | 'ink' | 'ring' | 'crescent'
  | 'dash' | 'crash' | 'melee' | 'burst' | 'motes' | 'geyser' | 'lightning'
  // sky moves: a wing-first dive strike, and a travelling whirl of wind
  | 'swoop' | 'wind'
  // Dive: the caster vanishes into a pool and bursts up beneath the target (the dials live in DIVE)
  | 'plunge'
  // Origin Pulse: a crescent of huge water orbs fired one after another down one line (the dials live in ORIGIN_PULSE)
  | 'barrage'
  // Water Spout: a column from the caster's back to the surface, raining down on the target (the dials live in WATER_SPOUT)
  | 'spout';

export type MoveEffectType = 'slow' | 'blind' | 'stun' | 'defDrop' | 'atkDrop' | 'defUp' | 'speedUp' | 'heal' | 'conceal' | 'freeze' | 'push'
  /** Whirlpool: held spinning in a funnel for WHIRLPOOL.TURNS spins, drained once per spin (magnitude/duration unused — the dials live in WHIRLPOOL). */
  | 'trap';

export interface MoveEffect {
  type: MoveEffectType;
  /** Fraction: stat change (0.3 = 30%), heal fraction of max HP, or unused for stun/blind. */
  magnitude: number;
  duration: number;
  /** Secondary-effect probability on damage moves (utilities always apply). */
  chance?: number;
}

export type MoveType = 'normal' | 'fighting' | 'flying' | 'poison' | 'ground' | 'rock' | 'bug' | 'ghost' | 'steel' | 'fire' | 'water' | 'grass' | 'electric' | 'psychic' | 'ice' | 'dragon' | 'dark' | 'fairy';

/** The classic franchise type palette — tints the move buttons and badges. */
export const TYPE_COLORS: Record<MoveType, string> = {
  normal: '#A8A77A', fighting: '#C22E28', flying: '#A98FF3', poison: '#A33EA1', ground: '#E2BF65',
  rock: '#B6A136', bug: '#A6B91A', ghost: '#735797', steel: '#B7B7CE', fire: '#EE8130',
  water: '#6390F0', grass: '#7AC74C', electric: '#F7D02C', psychic: '#F95587', ice: '#96D9D6',
  dragon: '#6F35FC', dark: '#705746', fairy: '#D685AD',
};

export interface MoveConfig {
  id: string;
  /** The move's canon elemental type (PokeAPI) — drives its badge icon and button tint. */
  type: MoveType;
  name: string;
  /** One-line flavor text shown in the Collection. */
  desc: string;
  kind: 'damage' | 'utility';
  category: 'physical' | 'special';
  power: number;
  cooldown: number;
  range: number;
  style: MoveStyle;
  /** Canon Water Spout / Eruption: the power listed is at full HP and scales with the user's HP share. */
  hpScaled?: boolean;
  /** Canon recoil (Wave Crash, Double-Edge): the user takes this fraction of the damage it dealt. */
  recoil?: number;
  /** Damage multiplier against a target above the waterline (Gust's canon double power on flyers). */
  airborneMult?: number;
  /** Projectile speed override (m/s) — e.g. Hydro Pump extends as a near-instant lance. */
  projSpeed?: number;
  color: string;
  chargeTime?: number;
  effect?: MoveEffect;
  selfTarget?: boolean;
}

const M = (m: MoveConfig) => m;

export const MOVES: Record<string, MoveConfig> = {
  // ---- damage ----
  poisonSting: M({ id: 'poisonSting', type: 'poison', name: 'Poison Sting', desc: 'Fires a quick venomous barb at the target.', kind: 'damage', category: 'physical', power: 40, cooldown: 3, range: 9, style: 'darts', color: '#c084fc' }),
  poisonJab: M({ id: 'poisonJab', type: 'poison', name: 'Poison Jab', desc: 'A close strike with a toxin-soaked limb.', kind: 'damage', category: 'physical', power: 80, cooldown: 5, range: 2.5, style: 'melee', color: '#a855f7' }),
  auroraBeam: M({ id: 'auroraBeam', type: 'ice', name: 'Aurora Beam', desc: 'A rainbow-lit beam of freezing energy.', kind: 'damage', category: 'special', power: 65, cooldown: 5, range: 12, style: 'beam', color: '#ffe08a' }),
  // Canon: Ice Shard is a PRIORITY move — one chunk of instant-frozen ice hurled so fast it
  // always strikes first. The fastest projectile in the game, by design.
  iceShard: M({ id: 'iceShard', type: 'ice', name: 'Ice Shard', desc: 'Hurls a chunk of instant-frozen ice — it always strikes first.', kind: 'damage', category: 'physical', power: 40, cooldown: 3, range: 10, style: 'darts', projSpeed: 42, color: '#bae6fd' }),
  // Canon: Icicle Spear strikes 2-5 times — a fan of sharpened icicles in quick succession.
  icicleSpear: M({ id: 'icicleSpear', type: 'ice', name: 'Icicle Spear', desc: 'A fan of sharpened icicles launched in quick succession.', kind: 'damage', category: 'physical', power: 55, cooldown: 3, range: 10, style: 'darts', projSpeed: 30, color: '#93c5fd' }),
  bubble: M({ id: 'bubble', type: 'water', name: 'Bubble', desc: 'A spray of bubbles that pops against the foe.', kind: 'damage', category: 'special', power: 40, cooldown: 3, range: 10, style: 'bubbles', color: '#7dd3fc' }),
  // Whirlpool: a sweep of water that closes into a spinning funnel round the foe — 3–5 spins, a drain on every one (WHIRLPOOL)
  // Dive (DIVE): plunges into a swirling pool, crosses unseen and untouchable, and erupts beneath the target from below
  dive: M({ id: 'dive', type: 'water', name: 'Dive', desc: 'Vanishes into a swirling pool, then bursts up from beneath the target in a crown of spray.', kind: 'damage', category: 'physical', power: 80, cooldown: 8, range: 11, style: 'plunge', color: '#8fd4ff' }),
  whirlpool: M({ id: 'whirlpool', type: 'water', name: 'Whirlpool', desc: 'Traps the foe in a spinning funnel of water that whirls it round and round, draining it with every turn.', kind: 'damage', category: 'special', power: 30, cooldown: 12, range: 9, style: 'burst', color: '#9fe8ff', effect: { type: 'trap', magnitude: 1, duration: 3.6 } }),
  waterPulse: M({ id: 'waterPulse', type: 'water', name: 'Water Pulse', desc: 'A pulsing ring of water that ripples outward.', kind: 'damage', category: 'special', power: 60, cooldown: 5, range: 11, style: 'ring', color: '#38bdf8' }),
  twister: M({ id: 'twister', type: 'dragon', name: 'Twister', desc: 'Whips up a small vortex to tear at the target.', kind: 'damage', category: 'special', power: 55, cooldown: 3, range: 9, style: 'ring', color: '#5eead4' }),
  hornAttack: M({ id: 'hornAttack', type: 'normal', name: 'Horn Attack', desc: 'A piercing jab with a sharpened horn.', kind: 'damage', category: 'physical', power: 65, cooldown: 5, range: 2.5, style: 'melee', color: '#fbcfe8' }),
  hornAttackFast: M({ id: 'hornAttackFast', type: 'normal', name: 'Horn Attack', desc: 'A blindingly fast jab with a sharpened horn.', kind: 'damage', category: 'physical', power: 65, cooldown: 3, range: 2.5, style: 'melee', color: '#fbcfe8' }),
  waterfall: M({ id: 'waterfall', type: 'water', name: 'Waterfall', desc: 'Charges with the force of a falling torrent.', kind: 'damage', category: 'physical', power: 80, cooldown: 5, range: 8, style: 'dash', color: '#60a5fa' }),
  bite: M({ id: 'bite', type: 'dark', name: 'Bite', desc: 'Snaps at the foe with sharp fangs.', kind: 'damage', category: 'physical', power: 60, cooldown: 3, range: 2.5, style: 'melee', color: '#f8fafc' }),
  hydroPump: M({ id: 'hydroPump', type: 'water', name: 'Hydro Pump', desc: 'Blasts a huge volume of water under crushing pressure.', kind: 'damage', category: 'special', power: 110, cooldown: 7, range: 14, style: 'jet', color: '#3b82f6', chargeTime: 0.4, projSpeed: 60 }),
  // Canon: Ice Beam carries a 10% chance to FREEZE the target solid (Icicle Spear and
  // Ice Shard do not — one is a multi-hit, the other is pure priority speed).
  // A beam circle builds at the mouth for 1.2s, swelling from small to big — then the beam snaps out
  iceBeam: M({ id: 'iceBeam', type: 'ice', name: 'Ice Beam', desc: 'A concentrated beam of ice-cold energy that may freeze the foe solid.', kind: 'damage', category: 'special', power: 90, cooldown: 7, range: 13, style: 'beam', chargeTime: 1.2, color: '#cffafe', effect: { type: 'freeze', chance: 0.1, magnitude: 1, duration: 1.5 } }),
  surf: M({ id: 'surf', type: 'water', name: 'Surf', desc: 'Summons a swelling wave that crashes over the foe.', kind: 'damage', category: 'special', power: 90, cooldown: 5, range: 10, style: 'burst', color: '#38bdf8' }),
  spark: M({ id: 'spark', type: 'electric', name: 'Spark', desc: 'Rams the target while crackling with electricity.', kind: 'damage', category: 'physical', power: 65, cooldown: 5, range: 2.5, style: 'melee', color: '#fde047' }),
  discharge: M({ id: 'discharge', type: 'electric', name: 'Discharge', desc: 'Releases a burst of electricity in every direction.', kind: 'damage', category: 'special', power: 80, cooldown: 7, range: 8, style: 'burst', color: '#facc15' }),
  bubbleBeam: M({ id: 'bubbleBeam', type: 'water', name: 'Bubble Beam', desc: 'A forceful stream of bursting bubbles.', kind: 'damage', category: 'special', power: 65, cooldown: 5, range: 11, style: 'bubbles', color: '#93c5fd' }),
  pinMissile: M({ id: 'pinMissile', type: 'bug', name: 'Pin Missile', desc: 'Fires a barrage of nine sharp pins like missiles.', kind: 'damage', category: 'physical', power: 50, cooldown: 3, range: 10, style: 'darts', projSpeed: 32, color: '#93c5fd' }),
  waterGun: M({ id: 'waterGun', type: 'water', name: 'Water Gun', desc: 'Squirts a quick jet of water.', kind: 'damage', category: 'special', power: 40, cooldown: 3, range: 11, style: 'jet', projSpeed: 50, color: '#7dd3fc' }),
  octazooka: M({ id: 'octazooka', type: 'water', name: 'Octazooka', desc: 'Sprays ink that can leave the target blinded.', kind: 'damage', category: 'special', power: 65, cooldown: 5, range: 11, style: 'ink', color: '#475569', effect: { type: 'blind', magnitude: 1, duration: 2, chance: 0.3 } }),
  // Canon: "attacks with a blade of air that slices even the sky. May also make the target flinch."
  // Per the anime reference: a volley of spinning blue-white discs of compressed air (Unfezant),
  // bursting into a sparkling sphere on the foe (Togekiss). The flinch is a short stun.
  airSlash: M({ id: 'airSlash', type: 'flying', name: 'Air Slash', desc: 'Attacks with spinning blades of air that slice even the sky. May also make the foe flinch.', kind: 'damage', category: 'special', power: 75, cooldown: 5, range: 11, style: 'crescent', projSpeed: 27, color: '#bae6fd', effect: { type: 'stun', chance: 0.3, magnitude: 1, duration: 0.8 } }),
  dragonPulse: M({ id: 'dragonPulse', type: 'dragon', name: 'Dragon Pulse', desc: 'A shockwave of draconic energy from the mouth.', kind: 'damage', category: 'special', power: 85, cooldown: 5, range: 12, style: 'ring', color: '#2dd4bf' }),
  signalBeam: M({ id: 'signalBeam', type: 'bug', name: 'Signal Beam', desc: 'A strange, sinister beam of shimmering light.', kind: 'damage', category: 'special', power: 60, cooldown: 5, range: 10, style: 'beam', color: '#f0abfc' }),
  // The aqua cannon BUILDS around the body for a full second — then the Pokémon fires
  aquaJet: M({ id: 'aquaJet', type: 'water', name: 'Aqua Jet', desc: 'Water builds around the body, then fires it at the foe like a cannon.', kind: 'damage', category: 'physical', power: 40, cooldown: 3, range: 9, style: 'dash', chargeTime: 1, color: '#7dd3fc' }),
  crunch: M({ id: 'crunch', type: 'dark', name: 'Crunch', desc: 'Crunches down with the full force of its jaws.', kind: 'damage', category: 'physical', power: 80, cooldown: 5, range: 2.5, style: 'melee', color: '#cbd5e1' }),
  bodySlam: M({ id: 'bodySlam', type: 'normal', name: 'Body Slam', desc: 'Drops its full weight on the foe, sometimes stunning it.', kind: 'damage', category: 'physical', power: 85, cooldown: 7, range: 3, style: 'melee', color: '#bfdbfe', effect: { type: 'stun', magnitude: 1, duration: 1, chance: 0.2 } }),
  bodySlamBoss: M({ id: 'bodySlamBoss', type: 'normal', name: 'Body Slam', desc: 'Drops its colossal weight on the foe, sometimes stunning it.', kind: 'damage', category: 'physical', power: 85, cooldown: 5, range: 3.5, style: 'melee', color: '#bfdbfe', effect: { type: 'stun', magnitude: 1, duration: 1.5, chance: 0.2 } }),
  brine: M({ id: 'brine', type: 'water', name: 'Brine', desc: 'A surge of stinging salt water.', kind: 'damage', category: 'special', power: 65, cooldown: 5, range: 10, style: 'jet', color: '#67e8f9' }),
  waterSpout: M({ id: 'waterSpout', type: 'water', name: 'Water Spout', desc: 'A towering geyser bursts from its back and rains down on the foe. The lower its HP, the weaker the spout.', kind: 'damage', category: 'special', power: 150, hpScaled: true, cooldown: 7, range: 12, style: 'spout', color: '#38bdf8', chargeTime: 0.5 }),
  tackle: M({ id: 'tackle', type: 'normal', name: 'Tackle', desc: 'A full-body charge at the target.', kind: 'damage', category: 'physical', power: 40, cooldown: 3, range: 2.5, style: 'melee', color: '#e2e8f0' }),
  flail: M({ id: 'flail', type: 'normal', name: 'Flail', desc: 'Thrashes about wildly to strike the foe.', kind: 'damage', category: 'physical', power: 55, cooldown: 5, range: 2.5, style: 'melee', color: '#fecaca' }),
  psychic: M({ id: 'psychic', type: 'psychic', name: 'Psychic', desc: 'Crushes the target with telekinetic force.', kind: 'damage', category: 'special', power: 90, cooldown: 7, range: 12, style: 'burst', color: '#f0abfc' }),
  drainingKiss: M({ id: 'drainingKiss', type: 'fairy', name: 'Draining Kiss', desc: 'A kiss that saps strength from the foe.', kind: 'damage', category: 'special', power: 50, cooldown: 3, range: 8, style: 'motes', color: '#f9a8d4' }),
  originPulse: M({ id: 'originPulse', type: 'water', name: 'Origin Pulse', desc: 'Countless orbs of water that glow a deep and brilliant blue, loosed in a barrage.', kind: 'damage', category: 'special', power: 110, cooldown: 5, range: 14, style: 'barrage', color: '#60a5fa', chargeTime: 0.6 }),
  thunder: M({ id: 'thunder', type: 'electric', name: 'Thunder', desc: 'Calls a massive lightning strike that can stun.', kind: 'damage', category: 'special', power: 110, cooldown: 7, range: 13, style: 'lightning', color: '#fde047', effect: { type: 'stun', magnitude: 1, duration: 1.5, chance: 0.2 } }),
  silverWind: M({ id: 'silverWind', type: 'bug', name: 'Silver Wind', desc: 'A gust of powdery scales carried on the current.', kind: 'damage', category: 'special', power: 60, cooldown: 5, range: 11, style: 'motes', color: '#e2e8f0' }),
  // Canon: "the foe is struck with large, imposing wings spread wide." Per the anime reference
  // (Taillow, Charizard): the wings blaze pure white and the bird DIVES, striking wing-first.
  wingAttack: M({ id: 'wingAttack', type: 'flying', name: 'Wing Attack', desc: 'Dives at the foe and strikes with large, imposing wings spread wide.', kind: 'damage', category: 'physical', power: 60, cooldown: 3, range: 9, style: 'swoop', color: '#f0f9ff' }),
  round: M({ id: 'round', type: 'normal', name: 'Round', desc: 'A song fired as a wave of sound.', kind: 'damage', category: 'special', power: 60, cooldown: 5, range: 10, style: 'ring', color: '#fca5a5' }),
  mudShot: M({ id: 'mudShot', type: 'ground', name: 'Mud Shot', desc: 'Hurls a jet of sticky mud at the target.', kind: 'damage', category: 'special', power: 55, cooldown: 3, range: 9, style: 'jet', color: '#a16207' }),
  wakeUpSlap: M({ id: 'wakeUpSlap', type: 'fighting', name: 'Wake-Up Slap', desc: 'A sharp slap that snaps the foe to attention.', kind: 'damage', category: 'physical', power: 70, cooldown: 5, range: 2.5, style: 'melee', color: '#fda4af' }),
  furyAttack: M({ id: 'furyAttack', type: 'normal', name: 'Fury Attack', desc: 'Jabs the target repeatedly with a sharp beak.', kind: 'damage', category: 'physical', power: 45, cooldown: 3, range: 2.5, style: 'melee', color: '#e2e8f0' }),
  liquidation: M({ id: 'liquidation', type: 'water', name: 'Liquidation', desc: 'Slams into the foe inside a shell of rushing water.', kind: 'damage', category: 'physical', power: 85, cooldown: 5, range: 10, style: 'dash', color: '#38bdf8' }),
  fishiousRend: M({ id: 'fishiousRend', type: 'water', name: 'Fishious Rend', desc: 'Rends the foe with vicious gill-first speed.', kind: 'damage', category: 'physical', power: 85, cooldown: 5, range: 2.5, style: 'melee', color: '#7dd3fc' }),
  freezeDry: M({ id: 'freezeDry', type: 'ice', name: 'Freeze-Dry', desc: 'Flash-freezes the moisture around the target; may freeze it solid.', kind: 'damage', category: 'special', power: 70, cooldown: 5, range: 10, style: 'beam', color: '#e0f2fe', effect: { type: 'freeze', chance: 0.1, magnitude: 1, duration: 1.2 } }),
  aquaCutter: M({ id: 'aquaCutter', type: 'water', name: 'Aqua Cutter', desc: 'Slices with a pressurized blade of water.', kind: 'damage', category: 'physical', power: 70, cooldown: 5, range: 11, style: 'crescent', color: '#a5f3fc' }),
  drillRun: M({ id: 'drillRun', type: 'ground', name: 'Drill Run', desc: 'Spins like a drill and crashes into the target.', kind: 'damage', category: 'physical', power: 80, cooldown: 7, range: 10, style: 'dash', color: '#d6d3d1' }),
  // Dondozo's signature (shared with Basculegion), per Scarlet/Violet: shrouded in water, the whole body slams home behind a breaking wave — power 120 and a third of the damage dealt back as recoil, as in the games
  waveCrash: M({ id: 'waveCrash', type: 'water', name: 'Wave Crash', desc: 'Shrouds itself in water and slams into the foe with its whole body. The user is hurt by the crash too.', kind: 'damage', category: 'physical', power: 120, recoil: 1 / 3, cooldown: 7, range: 8, style: 'crash', color: '#38bdf8', chargeTime: 0.45 }),
  heavySlam: M({ id: 'heavySlam', type: 'steel', name: 'Heavy Slam', desc: 'Drops its enormous bulk on the target, sometimes stunning it.', kind: 'damage', category: 'physical', power: 85, cooldown: 5, range: 3.5, style: 'melee', color: '#94a3b8', effect: { type: 'stun', magnitude: 1, duration: 1.5, chance: 0.2 } }),
  // Canon: "attacks with a wave of muddy water" — a breaking brown WAVE, not a projectile
  muddyWater: M({ id: 'muddyWater', type: 'water', name: 'Muddy Water', desc: 'A churning wave of muddy water crashes over the target.', kind: 'damage', category: 'special', power: 90, cooldown: 7, range: 11, style: 'burst', color: '#92764e', effect: { type: 'blind', magnitude: 1, duration: 2, chance: 0.2 } }),
  crabhammer: M({ id: 'crabhammer', type: 'water', name: 'Crabhammer', desc: 'Slams down a massive pincer like a war hammer.', kind: 'damage', category: 'physical', power: 90, cooldown: 5, range: 2.5, style: 'melee', color: '#fb923c' }),
  // Sky-Pokémon kits (they never battle in the reef; numbers clone already-validated profiles)
  // Canon: "a gust of wind is whipped up by wings and launched at the foe" — double power on an
  // airborne target. Per the reference (Pidgeotto, Let's Go): white wind streams off the beating
  // wings, whirls across, and wraps the foe in ragged strands that blow it back.
  gust: M({ id: 'gust', type: 'flying', name: 'Gust', desc: 'Whips up a gust of wind with its wings and launches it at the foe, blowing it back. Hits flyers twice as hard.', kind: 'damage', category: 'special', power: 40, cooldown: 3, range: 10, style: 'wind', airborneMult: 2, color: '#f8fafc', effect: { type: 'push', magnitude: 9, duration: 0.35 } }),
  aeroblast: M({ id: 'aeroblast', type: 'flying', name: 'Aeroblast', desc: 'A vortex of compressed air fired like a cannon.', kind: 'damage', category: 'special', power: 110, cooldown: 7, range: 14, style: 'beam', color: '#bfefff', chargeTime: 0.4 }),
  sacredFire: M({ id: 'sacredFire', type: 'fire', name: 'Sacred Fire', desc: 'Mystical golden flames that purify what they touch.', kind: 'damage', category: 'special', power: 65, cooldown: 5, range: 12, style: 'beam', color: '#ffb27a' }),
  oblivionWing: M({ id: 'oblivionWing', type: 'flying', name: 'Oblivion Wing', desc: 'A crimson beam that drinks the life it strikes.', kind: 'damage', category: 'special', power: 90, cooldown: 7, range: 13, style: 'beam', color: '#c026d3' }),
  // ---- utility ----
  supersonic: M({ id: 'supersonic', type: 'normal', name: 'Supersonic', desc: 'Weird sound waves that stun the target.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 8, style: 'ring', color: '#fca5a5', effect: { type: 'stun', magnitude: 1, duration: 1.5 } }),
  supersonicSlow: M({ id: 'supersonicSlow', type: 'normal', name: 'Supersonic', desc: 'Weird sound waves that stun the target.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 8, style: 'ring', color: '#fca5a5', effect: { type: 'stun', magnitude: 1, duration: 1.5 } }),
  wrap: M({ id: 'wrap', type: 'normal', name: 'Wrap', desc: 'Coils around the foe to slow its movement.', kind: 'utility', category: 'physical', power: 0, cooldown: 5, range: 4, style: 'motes', color: '#c4b5fd', effect: { type: 'slow', magnitude: 0.4, duration: 4 } }),
  // Canon: smokescreen clouds the FOE's vision — here the drama is the escape: the caster
  // vanishes into its own black cloud and re-emerges only as the smoke thins away.
  smokescreen: M({ id: 'smokescreen', type: 'normal', name: 'Smokescreen', desc: 'Vanishes into a burst of black smoke, reappearing as it thins.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 8, style: 'ink', color: '#1e293b', selfTarget: true, effect: { type: 'conceal', magnitude: 1, duration: 2.6 } }),
  withdraw: M({ id: 'withdraw', type: 'water', name: 'Withdraw', desc: 'Tucks into its shell to raise Defense.', kind: 'utility', category: 'physical', power: 0, cooldown: 7, range: 0, style: 'motes', color: '#a5b4fc', selfTarget: true, effect: { type: 'defUp', magnitude: 0.5, duration: 6 } }),
  // PokeAPI effect text: "restores 1/16 of the user's max HP each turn" — a turn here is a
  // second, and the veil holds for 3: 3/16 of max HP restored while the water wraps the body.
  aquaRing: M({ id: 'aquaRing', type: 'water', name: 'Aqua Ring', desc: 'A veil of water that restores 1/16 max HP each second.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 0, style: 'ring', color: '#5eead4', selfTarget: true, effect: { type: 'heal', magnitude: 3 / 16, duration: 3 } }),
  sing: M({ id: 'sing', type: 'normal', name: 'Sing', desc: 'A soothing lullaby that stuns the listener.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 8, style: 'motes', color: '#fbcfe8', effect: { type: 'stun', magnitude: 1, duration: 2.5 } }),
  flash: M({ id: 'flash', type: 'normal', name: 'Flash', desc: 'A blinding burst of light.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 8, style: 'burst', color: '#fef9c3', effect: { type: 'blind', magnitude: 1, duration: 3 } }),
  harden: M({ id: 'harden', type: 'normal', name: 'Harden', desc: 'Stiffens its body to raise Defense.', kind: 'utility', category: 'physical', power: 0, cooldown: 7, range: 0, style: 'motes', color: '#cbd5e1', selfTarget: true, effect: { type: 'defUp', magnitude: 0.5, duration: 6 } }),
  agility: M({ id: 'agility', type: 'psychic', name: 'Agility', desc: 'Lightens its body to move far faster.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 0, style: 'motes', color: '#bae6fd', selfTarget: true, effect: { type: 'speedUp', magnitude: 0.4, duration: 5 } }),
  sweetScent: M({ id: 'sweetScent', type: 'normal', name: 'Sweet Scent', desc: 'A sweet aroma that saps the will to fight.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 7, style: 'motes', color: '#f9a8d4', effect: { type: 'atkDrop', magnitude: 0.3, duration: 5 } }),
  // Canon: Screech SHARPLY lowers Defense (two stages) — the harshest stat drop in the kit,
  // and the visual is pure sound: jagged shock-rings ripping through the water.
  screech: M({ id: 'screech', type: 'normal', name: 'Screech', desc: 'An ear-splitting screech so harsh it sharply lowers Defense.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 8, style: 'ring', projSpeed: 26, color: '#fda4af', effect: { type: 'defDrop', magnitude: 0.45, duration: 6 } }),
  scaryFace: M({ id: 'scaryFace', type: 'normal', name: 'Scary Face', desc: 'A frightening glare that slows the target.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 8, style: 'motes', color: '#f87171', effect: { type: 'slow', magnitude: 0.4, duration: 4 } }),
  amnesia: M({ id: 'amnesia', type: 'psychic', name: 'Amnesia', desc: 'Empties its mind to shrug off damage.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 0, style: 'motes', color: '#ddd6fe', selfTarget: true, effect: { type: 'defUp', magnitude: 0.5, duration: 6 } }),
  charm: M({ id: 'charm', type: 'fairy', name: 'Charm', desc: 'A charming gaze that weakens the target.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 8, style: 'motes', color: '#f9a8d4', effect: { type: 'atkDrop', magnitude: 0.3, duration: 5 } }),
  captivate: M({ id: 'captivate', type: 'normal', name: 'Captivate', desc: 'An alluring display that weakens the target.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 8, style: 'motes', color: '#fbcfe8', effect: { type: 'atkDrop', magnitude: 0.3, duration: 5 } }),
  acidArmor: M({ id: 'acidArmor', type: 'poison', name: 'Acid Armor', desc: 'Liquefies its body to raise Defense.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 0, style: 'motes', color: '#c4b5fd', selfTarget: true, effect: { type: 'defUp', magnitude: 0.5, duration: 6 } }),
  healPulse: M({ id: 'healPulse', type: 'psychic', name: 'Heal Pulse', desc: 'A wave of healing energy for a hurt ally.', kind: 'utility', category: 'special', power: 0, cooldown: 7, range: 10, style: 'ring', color: '#f9a8d4', effect: { type: 'heal', magnitude: 0.25, duration: 0.5 } }),
  icyWind: M({ id: 'icyWind', type: 'ice', name: 'Icy Wind', desc: 'A chilling gust that slows the target.', kind: 'utility', category: 'special', power: 0, cooldown: 5, range: 9, style: 'motes', color: '#e0f2fe', effect: { type: 'slow', magnitude: 0.4, duration: 4 } }),
};

/** Wild kits: exactly two moves per species (≥1 damage, never 2 utility). */
export const SPECIES_MOVES: Record<string, [string, string]> = {
  tentacool: ['poisonSting', 'supersonic'],
  tentacruel: ['poisonJab', 'whirlpool'], // its tentacles wrap you in the funnel (Whirlpool, 2026-12-02)
  dewgong: ['auroraBeam', 'iceShard'],
  cloyster: ['icicleSpear', 'withdraw'],
  horsea: ['bubble', 'smokescreen'],
  seadra: ['whirlpool', 'twister'], // the spinner: Pokédex says it stirs whirlpools (2026-12-02)
  goldeen: ['hornAttack', 'supersonicSlow'],
  seaking: ['waterfall', 'aquaRing'],
  gyarados: ['dive', 'hydroPump'], // the reef's most dramatic diver (Dive in place of Bite, USER RULING 2026-12-02); Hydro Pump stays for the bosses
  lapras: ['iceBeam', 'dive'], // the classic HM Dive carrier — in place of Sing, so the ferry fights with two damage moves (2026-12-02)
  chinchou: ['spark', 'flash'],
  lanturn: ['discharge', 'flash'],
  qwilfish: ['pinMissile', 'harden'],
  remoraid: ['waterGun', 'auroraBeam'],
  octillery: ['octazooka', 'smokescreen'], // Smokescreen stays: vanishing from predators is who Octillery is (USER RULING 2026-12-02)
  mantine: ['bubbleBeam', 'agility'],
  kingdra: ['dragonPulse', 'whirlpool'], // Pokédex: its yawns stir whirlpools — Whirlpool in place of Hydro Pump, Dragon Pulse stays for the bosses (2026-12-02)
  surskit: ['bubble', 'sweetScent'],
  carvanha: ['bite', 'dive'], // learns the ambush before it evolves — in place of Screech (2026-12-02)
  sharpedo: ['crunch', 'dive'], // the ambush from below (Dive, 2026-12-02): Aqua Jet lives on with the barracuda line
  wailmer: ['bodySlam', 'brine'],
  wailord: ['waterSpout', 'hydroPump'], // Hydro Pump in place of Body Slam (USER RULING 2026-12-23: "a Sp. Atk move so its range is farther" — its own level-up move, 14 m against Body Slam's 3.5); `bodySlamBoss` stays defined for kits already saved
  feebas: ['tackle', 'flail'],
  huntail: ['crunch', 'dive'], // the deep-sea ambusher — in place of Scary Face (2026-12-02)
  gorebyss: ['whirlpool', 'amnesia'], // Whirlpool in place of Water Pulse (2026-12-02)
  luvdisc: ['waterPulse', 'charm'],
  kyogre: ['originPulse', 'thunder'],
  finneon: ['waterGun', 'captivate'],
  lumineon: ['whirlpool', 'aquaRing'], // the school's guardian traps what comes for its fish (2026-12-02)
  mantyke: ['bubbleBeam', 'agility'],
  phione: ['bubbleBeam', 'acidArmor'],
  tympole: ['round', 'supersonicSlow'],
  alomomola: ['aquaJet', 'healPulse'],
  arrokuda: ['aquaJet', 'furyAttack'],
  barraskewda: ['liquidation', 'aquaJet'],
  arctovish: ['fishiousRend', 'icyWind'],
  finizen: ['waterPulse', 'charm'],
  veluza: ['aquaCutter', 'drillRun'],
  dondozo: ['waveCrash', 'heavySlam'],
  tatsugiri: ['muddyWater', 'dragonPulse'],
  // content drop 2
  krabby: ['bubble', 'harden'],
  kingler: ['crabhammer', 'bubbleBeam'],
  starmie: ['psychic', 'whirlpool'], // the spinning star (2026-12-02)
  magikarp: ['tackle', 'flail'],
  kabutops: ['aquaCutter', 'dive'], // the fossil hunter strikes from below — in place of Liquidation (2026-12-02)
  totodile: ['bite', 'aquaJet'],
  corsola: ['bubbleBeam', 'aquaRing'],
  lotad: ['bubble', 'sweetScent'],
  whiscash: ['mudShot', 'muddyWater'],
  spheal: ['iceShard', 'brine'],
  walrein: ['iceBeam', 'dive'], // the heavy diver — in place of Body Slam (2026-12-02)
  frillish: ['waterPulse', 'drainingKiss'],
  jellicent: ['brine', 'drainingKiss'],
  wishiwashi: ['waterGun', 'aquaRing'],
  bruxish: ['crunch', 'psychic'],
  basculegion: ['waveCrash', 'crunch'],
  wiglett: ['waterGun', 'mudShot'],
  // roster expansion — every kit drawn from moves already in the database (canon learnsets)
  poliwag: ['bubble', 'bubbleBeam'],
  poliwrath: ['bodySlam', 'hydroPump'],
  basculin: ['crunch', 'aquaJet'],
  squirtle: ['waterGun', 'withdraw'],
  wartortle: ['waterPulse', 'bite'],
  blastoise: ['hydroPump', 'withdraw'],
  seel: ['iceShard', 'icyWind'],
  lombre: ['bubbleBeam', 'flash'],
  ludicolo: ['surf', 'iceBeam'],
  skrelp: ['waterGun', 'smokescreen'],
  dragalge: ['poisonJab', 'dragonPulse'],
  dewpider: ['bubble', 'aquaRing'],
  araquanid: ['dive', 'crunch'], // Pokédex: a diving-bell spider — in place of Liquidation (2026-12-02)
  slowking: ['psychic', 'amnesia'],
  psyduck: ['waterGun', 'screech'],
  vaporeon: ['hydroPump', 'auroraBeam'],
  piplup: ['bubbleBeam', 'charm'],
  manaphy: ['waterPulse', 'aquaRing'],
  clawitzer: ['waterPulse', 'dragonPulse'],
  feraligatr: ['crunch', 'dive'], // the crocodile ambush from under the surface — in place of Waterfall (2026-12-02)
  crawdaunt: ['crabhammer', 'crunch'],
  greninja: ['waterPulse', 'smokescreen'],
  drednaw: ['liquidation', 'dive'], // the snapping turtle lies in wait and lunges up — in place of Body Slam (2026-12-02)
  dracovish: ['fishiousRend', 'crunch'],
  shellder: ['iceShard', 'withdraw'],
  staryu: ['bubbleBeam', 'harden'],
  omanyte: ['mudShot', 'withdraw'],
  omastar: ['hydroPump', 'brine'],
  kabuto: ['aquaJet', 'harden'],
  barboach: ['waterGun', 'amnesia'],
  clamperl: ['waterGun', 'brine'],
  relicanth: ['dive', 'harden'], // deep-sea, strong Attack that Hydro Pump wasted — Dive in its place (2026-12-02)
  mareanie: ['poisonSting', 'bite'],
  toxapex: ['poisonJab', 'liquidation'],
  wimpod: ['aquaJet', 'harden'],
  sobble: ['waterGun', 'waterPulse'],
  milotic: ['surf', 'aquaRing'],
  // sky Pokémon (collection-only; kits exist for the audits and the Collection cards)
  wingull: ['gust', 'wingAttack'],
  pelipper: ['airSlash', 'gust'],
  ducklett: ['wingAttack', 'bubble'],
  swanna: ['airSlash', 'wingAttack'],
  articuno: ['iceBeam', 'gust'],
  lugia: ['aeroblast', 'airSlash'],
  hooh: ['sacredFire', 'wingAttack'],
  yveltal: ['oblivionWing', 'wingAttack'],
  cramorant: ['airSlash', 'waterGun'],
};

/** Companion replacements: species whose wild kit carries a utility swap it for this damage move. */
export const COMPANION_REPLACEMENTS: Record<string, string> = {
  tentacool: 'waterPulse',
  cloyster: 'auroraBeam',
  horsea: 'waterPulse',
  goldeen: 'waterfall',
  seaking: 'hornAttackFast',
  chinchou: 'bubbleBeam',
  lanturn: 'bubbleBeam',
  qwilfish: 'poisonSting',
  mantine: 'airSlash',
  octillery: 'waterGun',
  surskit: 'signalBeam',
  gorebyss: 'psychic',
  luvdisc: 'drainingKiss',
  finneon: 'silverWind',
  lumineon: 'waterPulse',
  mantyke: 'wingAttack',
  phione: 'waterPulse',
  tympole: 'mudShot',
  lotad: 'bubbleBeam',
  alomomola: 'wakeUpSlap',
  arctovish: 'freezeDry',
  finizen: 'aquaJet',
  seel: 'auroraBeam',
  lombre: 'hydroPump',
  skrelp: 'dragonPulse',
  psyduck: 'waterPulse',
  piplup: 'brine',
  greninja: 'hydroPump',
};

export function getMove(id: string): MoveConfig {
  const m = MOVES[id];
  if (!m) throw new Error(`Unknown move: ${id}`);
  return m;
}

/** Wild kit for a species. */
export function movesFor(speciesId: string): [MoveConfig, MoveConfig] {
  const kit = SPECIES_MOVES[speciesId];
  if (!kit) throw new Error(`No moves for species: ${speciesId}`);
  return [getMove(kit[0]), getMove(kit[1])];
}

/** Supportive utilities (self/ally heal or defense boost) stay in companion kits. */
export function isSupportive(m: MoveConfig): boolean {
  return m.kind === 'utility' && !!m.effect && (m.effect.type === 'heal' || m.effect.type === 'defUp');
}

/**
 * Companion kit: ≥1 damage move; supportive utilities (Withdraw, Aqua Ring, Heal Pulse…) are kept
 * so tanks and healers play their role — offensive utilities are swapped for damage.
 */
export function companionMovesFor(speciesId: string): [MoveConfig, MoveConfig] {
  const [a, b] = movesFor(speciesId);
  const rep = COMPANION_REPLACEMENTS[speciesId];
  const swap = (m: MoveConfig) => (m.kind === 'utility' && !isSupportive(m) ? getMove(rep) : m);
  return [swap(a), swap(b)];
}

/** Kit-rule audit — returns human-readable violations (empty = valid). Used by the sim harness. */
export function auditMoveKits(): string[] {
  const errs: string[] = [];
  for (const s of SPECIES_LIST) {
    const kit = SPECIES_MOVES[s.id];
    if (!kit) { errs.push(`${s.id}: no move kit`); continue; }
    if (kit.length !== 2) errs.push(`${s.id}: kit must have exactly 2 moves`);
    const moves = kit.map((id) => MOVES[id]);
    if (moves.some((m) => !m)) { errs.push(`${s.id}: unknown move in kit ${kit.join(',')}`); continue; }
    const damage = moves.filter((m) => m.kind === 'damage').length;
    if (damage < 1) errs.push(`${s.id}: needs at least one damage move`);
    if (damage === 0) errs.push(`${s.id}: two utility moves are not allowed`);
    const hasOffensiveUtility = moves.some((m) => m.kind === 'utility' && !isSupportive(m));
    if (hasOffensiveUtility && !COMPANION_REPLACEMENTS[s.id]) errs.push(`${s.id}: offensive-utility kit needs a companion replacement`);
    const comp = companionMovesFor(s.id);
    if (!comp.some((m) => m.kind === 'damage')) errs.push(`${s.id}: companion kit needs at least one damage move`);
    if (comp.some((m) => m.kind === 'utility' && !isSupportive(m))) errs.push(`${s.id}: companion kit may only carry heal/defense utilities`);
  }
  for (const id of Object.keys(SPECIES_MOVES)) if (!SPECIES_LIST.some((s) => s.id === id)) errs.push(`kit for unknown species: ${id}`);
  return errs;
}
