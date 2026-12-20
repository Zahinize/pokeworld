import type { SpeciesConfig } from './types';

/** Animated Showdown sprites, vendored into public/sprites/pokemon so the game never depends on a remote host. */
const SPRITE = (dex: number) => `/sprites/pokemon/${dex}.gif`;

/**
 * Canonical Sea World roster.
 * Behavior groups follow the Pokémon Role Matrix in the design brief (source of truth).
 */
export const SPECIES: Record<string, SpeciesConfig> = {
  tentacool: {
    id: 'tentacool', name: 'Tentacool', dexId: 72, sprite: SPRITE(72), stage: 0,
    primary: 'passive', secondary: ['schooling'], guardedBy: ['tentacruel'],
    size: 1.0, speed: 0.9, burst: 2.6, depth: [8, 26], habitat: ['coral', 'openReef'],
    groupSize: [5, 12], curiosity: 0.2, fear: 0.6, aggression: 0.05, activity: 'both',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 40, atk: 40, def: 35, spAtk: 50, spDef: 100, speed: 70 },
    blurb: 'Drifts in loose swarms, pulsing with the current. Tentacruel is never far.',
  },
  tentacruel: {
    id: 'tentacruel', name: 'Tentacruel', dexId: 73, sprite: SPRITE(73), stage: 1,
    primary: 'passive', secondary: ['guardian'], guards: ['tentacool'],
    size: 2.0, speed: 1.4, burst: 3.4, depth: [8, 28], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.2, aggression: 0.3, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 80, atk: 70, def: 65, spAtk: 80, spDef: 120, speed: 100 },
    blurb: 'Patrols around its Tentacool swarm and drifts through it, watching for predators.',
  },
  dewgong: {
    id: 'dewgong', name: 'Dewgong', dexId: 87, sprite: SPRITE(87), stage: 1,
    primary: 'curious', secondary: ['guardian'], guards: ['seel'],
    size: 2.2, speed: 1.8, burst: 4.0, depth: [4, 30], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.8, fear: 0.2, aggression: 0.05, activity: 'both',
    rarity: 'uncommon', catchBase: 0.75, fallbackStats: { hp: 90, atk: 70, def: 80, spAtk: 70, spDef: 95, speed: 70 },
    blurb: 'Glides in wide arcs around its dozing Seel — and swings by to have a look at a visiting trainer.',
  },
  cloyster: {
    id: 'cloyster', name: 'Cloyster', dexId: 91, sprite: SPRITE(91), stage: 1,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'shellder', count: [2, 3] },
    size: 1.6, speed: 0.4, burst: 1.2, depth: [20, 60], habitat: ['rockyFloor', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0.3, aggression: 0.2, activity: 'both',
    rarity: 'uncommon', catchBase: 0.6, fallbackStats: { hp: 50, atk: 95, def: 180, spAtk: 85, spDef: 45, speed: 70 },
    blurb: 'Sits wedged among the rocks, shell half-open, a cluster of Shellder tucked in around it.',
  },
  horsea: {
    id: 'horsea', name: 'Horsea', dexId: 116, sprite: SPRITE(116), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['seadra', 'kingdra'],
    size: 0.9, speed: 1.6, burst: 4.2, depth: [6, 24], habitat: ['coral'],
    groupSize: [4, 10], curiosity: 0.3, fear: 0.8, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 30, atk: 40, def: 70, spAtk: 70, spDef: 25, speed: 60 },
    blurb: 'Energetic schools dart and circle through the coral, bobbing up and down.',
  },
  seadra: {
    id: 'seadra', name: 'Seadra', dexId: 117, sprite: SPRITE(117), stage: 1,
    primary: 'curious', secondary: ['guardian'], guards: ['horsea'],
    size: 1.5, speed: 2.0, burst: 4.6, depth: [6, 26], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.6, fear: 0.2, aggression: 0.4, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 55, atk: 65, def: 95, spAtk: 95, spDef: 45, speed: 85 },
    blurb: 'Guardian of the Horsea school. Puts itself between the young and any danger.',
  },
  goldeen: {
    id: 'goldeen', name: 'Goldeen', dexId: 118, sprite: SPRITE(118), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['seaking'],
    size: 1.0, speed: 1.5, burst: 3.8, depth: [6, 22], habitat: ['coral', 'openReef'],
    groupSize: [4, 10], curiosity: 0.3, fear: 0.7, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 45, atk: 67, def: 60, spAtk: 35, spDef: 50, speed: 63 },
    blurb: 'Elegant schools that fan their fins as they turn together.',
  },
  seaking: {
    id: 'seaking', name: 'Seaking', dexId: 119, sprite: SPRITE(119), stage: 1,
    primary: 'defensive', secondary: ['guardian'], guards: ['goldeen'],
    size: 1.6, speed: 1.7, burst: 4.6, depth: [6, 24], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.5, aggression: 0.2, activity: 'both',
    rarity: 'uncommon', catchBase: 0.75, fallbackStats: { hp: 80, atk: 92, def: 65, spAtk: 65, spDef: 80, speed: 68 },
    blurb: 'Wary and quick to bolt, but loyal to its Goldeen school.',
  },
  gyarados: {
    id: 'gyarados', name: 'Gyarados', dexId: 130, sprite: SPRITE(130), stage: 2,
    primary: 'predator', secondary: ['guardian'], guards: ['magikarp'],
    prey: ['goldeen', 'remoraid', 'finneon', 'tentacool', 'seadra', 'seaking', 'feebas'],
    size: 5.5, speed: 2.2, burst: 6.5, depth: [8, 40], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.8, activity: 'both',
    rarity: 'rare', catchBase: 0.35, fallbackStats: { hp: 95, atk: 125, def: 79, spAtk: 60, spDef: 100, speed: 81 },
    blurb: 'A thunderhead in the open water. Schools scatter the moment it turns their way.',
  },
  lapras: {
    id: 'lapras', name: 'Lapras', dexId: 131, sprite: SPRITE(131), stage: 1,
    primary: 'curious', secondary: ['giant'],
    size: 3.2, speed: 1.4, burst: 3.0, depth: [4, 30], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.9, fear: 0.1, aggression: 0, activity: 'both',
    rarity: 'rare', catchBase: 0.55, fallbackStats: { hp: 130, atk: 85, def: 80, spAtk: 85, spDef: 95, speed: 60 },
    blurb: 'Gentle and inquisitive. Smaller Pokémon like to swim in its wake.',
  },
  chinchou: {
    id: 'chinchou', name: 'Chinchou', dexId: 170, sprite: SPRITE(170), stage: 0,
    primary: 'passive', secondary: ['bioluminescent'], guardedBy: ['lanturn'],
    size: 0.9, speed: 0.8, burst: 2.4, depth: [20, 60], habitat: ['darkReef', 'deepWater'],
    groupSize: [5, 10], curiosity: 0.4, fear: 0.6, aggression: 0, activity: 'night',
    rarity: 'common', catchBase: 1.2, bioluminescent: true,
    fallbackStats: { hp: 75, atk: 38, def: 38, spAtk: 56, spDef: 56, speed: 67 },
    blurb: 'Its twin lures glow in the dark reef. A school of them lights the cave walls.',
  },
  lanturn: {
    id: 'lanturn', name: 'Lanturn', dexId: 171, sprite: SPRITE(171), stage: 1,
    primary: 'passive', secondary: ['bioluminescent', 'guardian'], guards: ['chinchou'],
    size: 1.8, speed: 1.1, burst: 3.0, depth: [20, 60], habitat: ['darkReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.4, fear: 0.2, aggression: 0.2, activity: 'night',
    rarity: 'uncommon', catchBase: 0.7, bioluminescent: true,
    fallbackStats: { hp: 125, atk: 58, def: 58, spAtk: 76, spDef: 76, speed: 67 },
    blurb: 'The Deep-Sea Star. Shepherds the Chinchou swarm through the dark.',
  },
  qwilfish: {
    id: 'qwilfish', name: 'Qwilfish', dexId: 211, sprite: SPRITE(211), stage: 0,
    primary: 'defensive', secondary: [],
    size: 1.0, speed: 1.0, burst: 3.6, depth: [8, 30], habitat: ['openReef', 'rockyFloor'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.7, aggression: 0.2, activity: 'both',
    rarity: 'uncommon', catchBase: 1.0, fallbackStats: { hp: 65, atk: 95, def: 85, spAtk: 55, spDef: 55, speed: 85 },
    blurb: 'Puffs up when threatened, then bolts for cover.',
  },
  remoraid: {
    id: 'remoraid', name: 'Remoraid', dexId: 223, sprite: SPRITE(223), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['octillery'],
    size: 0.8, speed: 1.7, burst: 4.4, depth: [8, 30], habitat: ['openReef', 'rockyFloor'],
    groupSize: [5, 11], curiosity: 0.3, fear: 0.8, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 35, atk: 65, def: 35, spAtk: 65, spDef: 35, speed: 65 },
    blurb: 'Tight, fast schools that shimmer as they turn. Octillery keeps watch nearby.',
  },
  octillery: {
    id: 'octillery', name: 'Octillery', dexId: 224, sprite: SPRITE(224), stage: 1,
    primary: 'bottom', secondary: ['guardian'], guards: ['remoraid'],
    size: 1.5, speed: 1.2, burst: 3.2, depth: [10, 34], habitat: ['openReef', 'rockyFloor'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.3, aggression: 0.4, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 75, atk: 105, def: 75, spAtk: 105, spDef: 75, speed: 45 },
    blurb: 'Anchors itself near the rocks below its Remoraid school and rises when they are threatened.',
  },
  mantine: {
    id: 'mantine', name: 'Mantine', dexId: 226, sprite: SPRITE(226), stage: 1,
    primary: 'giant', secondary: ['guardian'], guards: ['mantyke'],
    // lore: Remoraid latch onto the underside of its wings and hitch a ride (see memberThink)
    entourage: { speciesId: 'remoraid', count: [2, 3] },
    size: 3.2, speed: 1.3, burst: 2.6, depth: [6, 30], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.4, fear: 0.1, aggression: 0.1, activity: 'both',
    rarity: 'uncommon', catchBase: 0.6, fallbackStats: { hp: 85, atk: 40, def: 70, spAtk: 80, spDef: 140, speed: 70 },
    blurb: 'Soars on long, slow wingbeats. Mantyke trail behind it like kites.',
  },
  kingdra: {
    id: 'kingdra', name: 'Kingdra', dexId: 230, sprite: SPRITE(230), stage: 2,
    primary: 'curious', secondary: ['guardian'], guards: ['horsea', 'seadra'],
    size: 2.0, speed: 2.0, burst: 4.8, depth: [10, 40], habitat: ['coral', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.6, fear: 0.1, aggression: 0.4, activity: 'both',
    rarity: 'rare', catchBase: 0.45, fallbackStats: { hp: 75, atk: 95, def: 95, spAtk: 95, spDef: 95, speed: 85 },
    blurb: 'Rarely seen. When it guards a Horsea school, nothing gets close.',
  },
  surskit: {
    id: 'surskit', name: 'Surskit', dexId: 283, sprite: SPRITE(283), stage: 0, amphibious: true,
    primary: 'schooling', secondary: [],
    size: 0.7, speed: 1.6, burst: 4.0, depth: [2, 10], habitat: ['coral'],
    groupSize: [4, 9], curiosity: 0.3, fear: 0.8, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 40, atk: 30, def: 32, spAtk: 50, spDef: 52, speed: 65 },
    blurb: 'Skims just below the surface in nervous little groups.',
  },
  carvanha: {
    id: 'carvanha', name: 'Carvanha', dexId: 318, sprite: SPRITE(318), stage: 0,
    primary: 'predator', secondary: [],
    prey: ['horsea', 'tympole', 'surskit', 'feebas', 'remoraid', 'finneon', 'arrokuda', 'luvdisc', 'chinchou', 'magikarp', 'wishiwashi'],
    size: 1.0, speed: 2.0, burst: 5.6, depth: [6, 30], habitat: ['openReef', 'coral'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.1, aggression: 0.7, activity: 'both',
    rarity: 'common', catchBase: 1.0, fallbackStats: { hp: 45, atk: 90, def: 20, spAtk: 65, spDef: 20, speed: 65 },
    blurb: 'Small, savage and fast. Harasses the edges of schools.',
  },
  sharpedo: {
    id: 'sharpedo', name: 'Sharpedo', dexId: 319, sprite: SPRITE(319), stage: 1,
    primary: 'predator', secondary: [],
    prey: ['horsea', 'remoraid', 'finneon', 'arrokuda', 'goldeen', 'tentacool', 'magikarp', 'wishiwashi', 'spheal'],
    size: 2.2, speed: 2.6, burst: 8.0, depth: [8, 36], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.85, activity: 'both',
    rarity: 'uncommon', catchBase: 0.55, fallbackStats: { hp: 70, atk: 120, def: 40, spAtk: 95, spDef: 40, speed: 95 },
    blurb: 'Circles its prey before the rush. The reef goes quiet when it passes.',
  },
  wailmer: {
    id: 'wailmer', name: 'Wailmer', dexId: 320, sprite: SPRITE(320), stage: 0,
    primary: 'giant', secondary: [],
    size: 3.0, speed: 1.0, burst: 2.0, depth: [6, 40], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 2], curiosity: 0.3, fear: 0.1, aggression: 0, activity: 'both',
    rarity: 'uncommon', catchBase: 0.8, fallbackStats: { hp: 130, atk: 70, def: 35, spAtk: 70, spDef: 35, speed: 60 },
    blurb: 'A slow balloon of a whale. Its calls carry across the whole reef.',
  },
  wailord: {
    id: 'wailord', name: 'Wailord', dexId: 321, sprite: SPRITE(321), stage: 1,
    primary: 'giant', secondary: [], bossOnly: true,
    size: 9.0, speed: 1.2, burst: 2.2, depth: [10, 50], habitat: ['deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0, activity: 'both',
    rarity: 'rare', catchBase: 0.4, fallbackStats: { hp: 170, atk: 90, def: 45, spAtk: 90, spDef: 45, speed: 60 },
    blurb: 'The Float Whale. When it passes overhead the light dims.',
  },
  feebas: {
    id: 'feebas', name: 'Feebas', dexId: 349, sprite: SPRITE(349), stage: 0,
    primary: 'schooling', secondary: [],
    size: 0.8, speed: 1.2, burst: 3.4, depth: [10, 34], habitat: ['rockyFloor', 'openReef'],
    groupSize: [4, 8], curiosity: 0.2, fear: 0.8, aggression: 0, activity: 'both',
    rarity: 'uncommon', catchBase: 1.2, fallbackStats: { hp: 20, atk: 15, def: 20, spAtk: 10, spDef: 55, speed: 80 },
    blurb: 'Ragged, shy schools that hug the rocks. Easily overlooked.',
  },
  huntail: {
    id: 'huntail', name: 'Huntail', dexId: 367, sprite: SPRITE(367), stage: 1,
    primary: 'bottom', secondary: ['predator'], entourage: { speciesId: 'clamperl', count: [1, 2] },
    prey: ['chinchou', 'feebas', 'tympole', 'luvdisc', 'remoraid', 'wishiwashi'],
    size: 1.7, speed: 1.0, burst: 5.0, depth: [25, 60], habitat: ['deepWater', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.1, aggression: 0.5, activity: 'night',
    rarity: 'uncommon', catchBase: 0.65, fallbackStats: { hp: 55, atk: 104, def: 105, spAtk: 94, spDef: 75, speed: 52 },
    blurb: 'Lies in the deep sand beside its Clamperl with its tail lure twitching, then strikes.',
  },
  gorebyss: {
    id: 'gorebyss', name: 'Gorebyss', dexId: 368, sprite: SPRITE(368), stage: 1,
    primary: 'passive', secondary: [],
    size: 1.7, speed: 1.0, burst: 3.0, depth: [20, 55], habitat: ['deepWater', 'darkReef'],
    groupSize: [1, 2], curiosity: 0.4, fear: 0.4, aggression: 0.1, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 55, atk: 84, def: 105, spAtk: 114, spDef: 75, speed: 52 },
    blurb: 'Drifts serenely through the deep, pink against the dark.',
  },
  luvdisc: {
    id: 'luvdisc', name: 'Luvdisc', dexId: 370, sprite: SPRITE(370), stage: 0,
    primary: 'passive', secondary: ['pair'],
    size: 0.7, speed: 1.0, burst: 3.0, depth: [4, 18], habitat: ['coral'],
    groupSize: [2, 2], curiosity: 0.5, fear: 0.6, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 43, atk: 30, def: 55, spAtk: 40, spDef: 65, speed: 97 },
    blurb: 'Always in pairs, circling one another among the coral.',
  },
  kyogre: {
    id: 'kyogre', name: 'Kyogre', dexId: 382, sprite: SPRITE(382), stage: 2,
    primary: 'giant', secondary: ['legendary'], bossOnly: true,
    size: 6.5, speed: 1.8, burst: 4.0, depth: [20, 55], habitat: ['deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.1, activity: 'both',
    rarity: 'legendary', catchBase: 0.12, fallbackStats: { hp: 100, atk: 100, def: 90, spAtk: 150, spDef: 140, speed: 90 },
    blurb: 'The sea itself. A sighting is a once-in-a-lifetime event.',
  },
  finneon: {
    id: 'finneon', name: 'Finneon', dexId: 456, sprite: SPRITE(456), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['lumineon'],
    size: 0.8, speed: 1.5, burst: 4.0, depth: [6, 26], habitat: ['coral', 'openReef'],
    groupSize: [5, 10], curiosity: 0.3, fear: 0.7, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 49, atk: 49, def: 56, spAtk: 49, spDef: 61, speed: 66 },
    blurb: 'Butterfly-finned schools that glow faintly after dusk.',
  },
  lumineon: {
    id: 'lumineon', name: 'Lumineon', dexId: 457, sprite: SPRITE(457), stage: 1,
    primary: 'curious', secondary: ['guardian'], guards: ['finneon'],
    size: 1.6, speed: 1.6, burst: 4.0, depth: [6, 30], habitat: ['coral', 'openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.6, fear: 0.2, aggression: 0.2, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 69, atk: 69, def: 76, spAtk: 69, spDef: 86, speed: 91 },
    blurb: 'Watches over Finneon and is not shy about inspecting trainers.',
  },
  mantyke: {
    id: 'mantyke', name: 'Mantyke', dexId: 458, sprite: SPRITE(458), stage: 0,
    primary: 'passive', secondary: ['follower'], guardedBy: ['mantine'],
    size: 1.1, speed: 1.0, burst: 2.6, depth: [6, 28], habitat: ['openReef', 'deepWater'],
    groupSize: [4, 8], curiosity: 0.5, fear: 0.5, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 45, atk: 20, def: 50, spAtk: 60, spDef: 120, speed: 50 },
    blurb: 'Follows Mantine in a loose, wobbling procession.',
  },
  phione: {
    id: 'phione', name: 'Phione', dexId: 489, sprite: SPRITE(489), stage: 0,
    primary: 'passive', secondary: [],
    size: 0.8, speed: 0.8, burst: 2.4, depth: [4, 30], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 3], curiosity: 0.5, fear: 0.4, aggression: 0, activity: 'both',
    rarity: 'rare', catchBase: 0.6, fallbackStats: { hp: 80, atk: 80, def: 80, spAtk: 80, spDef: 80, speed: 80 },
    blurb: 'Rides the currents with its inflated head-sac. A rare drifter.',
  },
  tympole: {
    id: 'tympole', name: 'Tympole', dexId: 535, sprite: SPRITE(535), stage: 0, amphibious: true,
    primary: 'schooling', secondary: [],
    size: 0.7, speed: 1.4, burst: 3.6, depth: [8, 24], habitat: ['coral', 'rockyFloor'],
    groupSize: [5, 10], curiosity: 0.3, fear: 0.8, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 50, atk: 50, def: 40, spAtk: 50, spDef: 40, speed: 64 },
    blurb: 'Round little tadpoles that wriggle along in noisy schools.',
  },
  alomomola: {
    id: 'alomomola', name: 'Alomomola', dexId: 594, sprite: SPRITE(594), stage: 0,
    primary: 'passive', secondary: ['support', 'guardian'], guards: ['wishiwashi'],
    size: 1.8, speed: 0.9, burst: 2.4, depth: [6, 30], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.5, fear: 0.3, aggression: 0, activity: 'both',
    rarity: 'uncommon', catchBase: 0.8, fallbackStats: { hp: 165, atk: 75, def: 80, spAtk: 40, spDef: 45, speed: 65 },
    blurb: 'Drifts toward injured Pokémon and keeps them company while they recover.',
  },
  arrokuda: {
    id: 'arrokuda', name: 'Arrokuda', dexId: 846, sprite: SPRITE(846), stage: 0,
    primary: 'schooling', secondary: [],
    size: 0.9, speed: 2.2, burst: 5.2, depth: [6, 26], habitat: ['openReef'],
    groupSize: [5, 10], curiosity: 0.2, fear: 0.7, aggression: 0.1, activity: 'both',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 41, atk: 63, def: 40, spAtk: 40, spDef: 30, speed: 66 },
    blurb: 'Arrow-straight schools that cut through open water.',
  },
  barraskewda: {
    id: 'barraskewda', name: 'Barraskewda', dexId: 847, sprite: SPRITE(847), stage: 1,
    primary: 'predator', secondary: [],
    prey: ['arrokuda', 'remoraid', 'finneon', 'goldeen', 'horsea', 'surskit', 'wishiwashi'],
    size: 2.0, speed: 3.0, burst: 9.0, depth: [6, 30], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.8, activity: 'day',
    rarity: 'uncommon', catchBase: 0.55, fallbackStats: { hp: 61, atk: 123, def: 60, spAtk: 60, spDef: 50, speed: 136 },
    blurb: 'The fastest thing in the water. Strikes in a straight line and is gone.',
  },
  arctovish: {
    id: 'arctovish', name: 'Arctovish', dexId: 883, sprite: SPRITE(883), stage: 1,
    primary: 'bottom', secondary: [],
    size: 2.0, speed: 0.7, burst: 2.0, depth: [25, 60], habitat: ['rockyFloor', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.2, aggression: 0.2, activity: 'both',
    rarity: 'rare', catchBase: 0.5, fallbackStats: { hp: 90, atk: 90, def: 100, spAtk: 80, spDef: 90, speed: 55 },
    blurb: 'An ancient, upside-down oddity resting on the cold sea floor.',
  },
  finizen: {
    id: 'finizen', name: 'Finizen', dexId: 963, sprite: SPRITE(963), stage: 0,
    primary: 'schooling', secondary: ['playful'],
    size: 1.2, speed: 2.0, burst: 4.6, depth: [4, 20], habitat: ['openReef', 'coral'],
    groupSize: [3, 6], curiosity: 0.7, fear: 0.4, aggression: 0, activity: 'day',
    rarity: 'uncommon', catchBase: 1.0, fallbackStats: { hp: 70, atk: 45, def: 40, spAtk: 45, spDef: 40, speed: 75 },
    blurb: 'Playful pods that leap and spiral around one another — and around trainers.',
  },
  veluza: {
    id: 'veluza', name: 'Veluza', dexId: 976, sprite: SPRITE(976), stage: 1,
    primary: 'predator', secondary: [],
    prey: ['goldeen', 'remoraid', 'feebas', 'tympole', 'finizen', 'finneon', 'magikarp'],
    size: 2.4, speed: 2.2, burst: 7.0, depth: [10, 40], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.7, activity: 'both',
    rarity: 'uncommon', catchBase: 0.55, fallbackStats: { hp: 90, atk: 102, def: 73, spAtk: 78, spDef: 65, speed: 70 },
    blurb: 'A pale blade of a fish. Patrols the mid-water and sheds its flesh to strike.',
  },
  dondozo: {
    id: 'dondozo', name: 'Dondozo', dexId: 977, sprite: SPRITE(977), stage: 2,
    primary: 'bottom', secondary: ['giant'], bossOnly: true,
    size: 5.0, speed: 0.6, burst: 1.6, depth: [25, 60], habitat: ['deepWater', 'rockyFloor'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.2, activity: 'both',
    rarity: 'rare', catchBase: 0.35, fallbackStats: { hp: 150, atk: 100, def: 115, spAtk: 65, spDef: 65, speed: 35 },
    blurb: 'A mountain of a catfish dozing on the sea floor. It rarely moves. It never hurries.',
  },
  tatsugiri: {
    id: 'tatsugiri', name: 'Tatsugiri', dexId: 978, sprite: SPRITE(978), stage: 2,
    primary: 'curious', secondary: ['legendary'], bossOnly: true,
    size: 1.0, speed: 1.6, burst: 4.2, depth: [20, 50], habitat: ['darkReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.4, fear: 0.1, aggression: 0.6, activity: 'both',
    rarity: 'legendary', catchBase: 0.3, fallbackStats: { hp: 68, atk: 50, def: 60, spAtk: 120, spDef: 95, speed: 82 },
    blurb: 'The Mimicry Pokémon. Commands Dondozo from beside its head — never seen apart.',
  },

  // ---------- Content drop 2: 17 new reef residents ----------
  krabby: {
    id: 'krabby', name: 'Krabby', dexId: 98, sprite: SPRITE(98), stage: 0, amphibious: true,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'krabby', count: [1, 2] },
    size: 0.6, speed: 0.7, burst: 2.6, depth: [6, 25], habitat: ['coral', 'rockyFloor'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.6, aggression: 0.1, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 30, atk: 105, def: 90, spAtk: 25, spDef: 25, speed: 50 },
    blurb: 'Scuttles sideways over the sand, waving its pincers at anything that comes close.',
  },
  kingler: {
    id: 'kingler', name: 'Kingler', dexId: 99, sprite: SPRITE(99), stage: 2, amphibious: true,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'krabby', count: [2, 3] },
    size: 1.4, speed: 0.8, burst: 3.0, depth: [10, 35], habitat: ['rockyFloor', 'coral'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.2, aggression: 0.35, activity: 'both',
    rarity: 'uncommon', catchBase: 0.65, fallbackStats: { hp: 55, atk: 130, def: 115, spAtk: 50, spDef: 50, speed: 75 },
    blurb: 'The king of the rocks. A court of Krabby scuttles everywhere it goes.',
  },
  starmie: {
    id: 'starmie', name: 'Starmie', dexId: 121, sprite: SPRITE(121), stage: 2,
    primary: 'curious', secondary: [],
    size: 1.2, speed: 2.4, burst: 5.2, depth: [8, 30], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.8, fear: 0.2, aggression: 0.1, activity: 'both',
    rarity: 'uncommon', catchBase: 0.65, fallbackStats: { hp: 60, atk: 75, def: 85, spAtk: 100, spDef: 85, speed: 115 },
    blurb: 'Spins through the water with its core flickering, drawn to anything unusual.',
  },
  magikarp: {
    id: 'magikarp', name: 'Magikarp', dexId: 129, sprite: SPRITE(129), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['gyarados'],
    size: 0.9, speed: 1.2, burst: 3.4, depth: [4, 20], habitat: ['coral', 'openReef'],
    groupSize: [5, 12], curiosity: 0.2, fear: 0.8, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.4, fallbackStats: { hp: 20, atk: 10, def: 55, spAtk: 15, spDef: 20, speed: 80 },
    blurb: 'Splashes along in hapless schools — but the reef knows what watches over them.',
  },
  kabutops: {
    id: 'kabutops', name: 'Kabutops', dexId: 141, sprite: SPRITE(141), stage: 2,
    primary: 'predator', secondary: [],
    prey: ['magikarp', 'wishiwashi', 'goldeen', 'remoraid'],
    size: 1.7, speed: 2.4, burst: 6.0, depth: [15, 45], habitat: ['rockyFloor', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0.75, activity: 'both',
    rarity: 'rare', catchBase: 0.4, fallbackStats: { hp: 60, atk: 115, def: 105, spAtk: 65, spDef: 70, speed: 80 },
    blurb: 'An ancient hunter folded back into the reef. Its scythes slice water without a sound.',
  },
  totodile: {
    id: 'totodile', name: 'Totodile', dexId: 158, sprite: SPRITE(158), stage: 0, amphibious: true,
    primary: 'curious', secondary: [],
    size: 0.8, speed: 1.6, burst: 4.2, depth: [3, 14], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.9, fear: 0.2, aggression: 0.25, activity: 'day',
    rarity: 'uncommon', catchBase: 0.9, fallbackStats: { hp: 50, atk: 65, def: 64, spAtk: 44, spDef: 48, speed: 43 },
    blurb: 'Playful and fearless — it will swim right up and test its jaws on anything.',
  },
  corsola: {
    id: 'corsola', name: 'Corsola', dexId: 222, sprite: SPRITE(222), stage: 0,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'corsola', count: [2, 3] },
    size: 0.8, speed: 0.5, burst: 1.8, depth: [5, 18], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.4, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 65, atk: 55, def: 95, spAtk: 65, spDef: 95, speed: 35 },
    blurb: 'Grows in clusters on the reef floor, branch to branch with its kin.',
  },
  lotad: {
    id: 'lotad', name: 'Lotad', dexId: 270, sprite: SPRITE(270), stage: 0, amphibious: true,
    primary: 'passive', secondary: [], guardedBy: ['ludicolo'],
    size: 0.6, speed: 0.7, burst: 2.2, depth: [3, 10], habitat: ['coral'],
    groupSize: [3, 6], curiosity: 0.3, fear: 0.5, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 40, atk: 30, def: 30, spAtk: 40, spDef: 50, speed: 30 },
    blurb: 'Drifts near the sunlit surface like a raft of leaves, with Ludicolo dancing along above.',
  },
  whiscash: {
    id: 'whiscash', name: 'Whiscash', dexId: 340, sprite: SPRITE(340), stage: 2,
    primary: 'predator', secondary: [], entourage: { speciesId: 'barboach', count: [2, 3] },
    prey: ['tympole', 'feebas', 'surskit'],
    size: 1.5, speed: 1.3, burst: 4.4, depth: [15, 40], habitat: ['rockyFloor', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.6, activity: 'both',
    rarity: 'uncommon', catchBase: 0.6, fallbackStats: { hp: 110, atk: 78, def: 73, spAtk: 76, spDef: 71, speed: 60 },
    blurb: 'Claims a whole stretch of floor as its pond. Barboach wriggle in the mud beneath it; anything drifting above is prey.',
  },
  spheal: {
    id: 'spheal', name: 'Spheal', dexId: 363, sprite: SPRITE(363), stage: 0, amphibious: true,
    primary: 'passive', secondary: [], guardedBy: ['walrein'],
    size: 0.9, speed: 0.9, burst: 2.8, depth: [4, 18], habitat: ['openReef'],
    groupSize: [3, 6], curiosity: 0.5, fear: 0.5, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 70, atk: 40, def: 50, spAtk: 55, spDef: 50, speed: 25 },
    blurb: 'Rolls more than it swims, bobbing along in giggling herds under the bull\u2019s eye.',
  },
  walrein: {
    id: 'walrein', name: 'Walrein', dexId: 365, sprite: SPRITE(365), stage: 2,
    primary: 'predator', secondary: ['guardian'], guards: ['spheal'],
    prey: ['wishiwashi', 'finneon', 'arrokuda'],
    size: 1.9, speed: 1.5, burst: 4.8, depth: [6, 26], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.65, activity: 'both',
    rarity: 'rare', catchBase: 0.45, fallbackStats: { hp: 110, atk: 80, def: 90, spAtk: 95, spDef: 90, speed: 65 },
    blurb: 'The herd bull. Its tusks shatter ice \u2014 and the nerve of anything nearing its Spheal.',
  },
  frillish: {
    id: 'frillish', name: 'Frillish', dexId: 592, sprite: SPRITE(592), stage: 0,
    primary: 'passive', secondary: [], guardedBy: ['jellicent'],
    size: 1.2, speed: 0.8, burst: 2.6, depth: [12, 40], habitat: ['deepWater', 'darkReef'],
    groupSize: [3, 6], curiosity: 0.25, fear: 0.4, aggression: 0.05, activity: 'night',
    rarity: 'uncommon', catchBase: 0.9, fallbackStats: { hp: 55, atk: 40, def: 50, spAtk: 65, spDef: 85, speed: 40 },
    blurb: 'Pale veils that wake with the dark, drifting in silent processions after dusk.',
  },
  jellicent: {
    id: 'jellicent', name: 'Jellicent', dexId: 593, sprite: SPRITE(593), stage: 2,
    primary: 'predator', secondary: ['guardian'], guards: ['frillish'],
    prey: ['luvdisc', 'finneon', 'chinchou'],
    size: 2.2, speed: 1.0, burst: 3.4, depth: [15, 50], habitat: ['deepWater', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.55, activity: 'night',
    rarity: 'rare', catchBase: 0.45, fallbackStats: { hp: 100, atk: 60, def: 70, spAtk: 85, spDef: 105, speed: 60 },
    blurb: 'A crowned shadow gliding behind its Frillish procession. Ships tell stories about it.',
  },
  wishiwashi: {
    id: 'wishiwashi', name: 'Wishiwashi', dexId: 746, sprite: SPRITE(746), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['alomomola'],
    size: 0.5, speed: 1.4, burst: 4.0, depth: [8, 30], habitat: ['openReef', 'deepWater'],
    groupSize: [6, 14], curiosity: 0.15, fear: 0.9, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.4, fallbackStats: { hp: 45, atk: 20, def: 20, spAtk: 25, spDef: 25, speed: 40 },
    blurb: 'Alone it is nearly nothing \u2014 so it is never alone. The nurse of the reef keeps watch.',
  },
  bruxish: {
    id: 'bruxish', name: 'Bruxish', dexId: 779, sprite: SPRITE(779), stage: 1,
    primary: 'predator', secondary: [],
    prey: ['luvdisc', 'corsola', 'krabby'],
    size: 1.0, speed: 1.9, burst: 5.0, depth: [5, 20], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.7, activity: 'day',
    rarity: 'uncommon', catchBase: 0.65, fallbackStats: { hp: 68, atk: 105, def: 70, spAtk: 70, spDef: 70, speed: 92 },
    blurb: 'Grinds its teeth loud enough to hear \u2014 the last sound a napping Corsola cluster wants.',
  },
  basculegion: {
    id: 'basculegion', name: 'Basculegion', dexId: 902, sprite: SPRITE(902), stage: 2,
    primary: 'predator', secondary: [],
    prey: ['arrokuda', 'magikarp', 'goldeen'],
    size: 2.2, speed: 2.2, burst: 6.2, depth: [12, 45], habitat: ['deepWater', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0.8, activity: 'both',
    rarity: 'rare', catchBase: 0.4, fallbackStats: { hp: 120, atk: 112, def: 65, spAtk: 80, spDef: 75, speed: 78 },
    blurb: 'Charges with the weight of every soul that could not finish the journey upstream.',
  },
  wiglett: {
    id: 'wiglett', name: 'Wiglett', dexId: 960, sprite: SPRITE(960), stage: 0,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'wiglett', count: [3, 4] },
    size: 0.5, speed: 0.9, burst: 3.6, depth: [8, 28], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.9, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 10, atk: 55, def: 25, spAtk: 35, spDef: 25, speed: 95 },
    blurb: 'A colony of pale periscopes poking from the sand, all vanishing the instant one flinches.',
  },


  // ---------- Roster expansion: 37 new reef residents (families spawn together — see docs) ----------
  // Schooling
  poliwag: {
    id: 'poliwag', name: 'Poliwag', dexId: 60, sprite: SPRITE(60), stage: 0,
    primary: 'schooling', secondary: [], guardedBy: ['poliwrath'],
    size: 0.7, speed: 1.4, burst: 3.8, depth: [3, 14], habitat: ['coral'],
    groupSize: [4, 9], curiosity: 0.4, fear: 0.7, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 40, atk: 50, def: 40, spAtk: 40, spDef: 40, speed: 90 },
    blurb: 'Tadpoles whose thin skin shows the spiral of their insides. Far better swimmers than walkers, they keep to the water.',
  },
  poliwrath: {
    id: 'poliwrath', name: 'Poliwrath', dexId: 62, sprite: SPRITE(62), stage: 2,
    primary: 'predator', secondary: ['guardian'], guards: ['poliwag'],
    prey: ['magikarp', 'feebas', 'tympole', 'goldeen'],
    size: 1.4, speed: 1.9, burst: 5.0, depth: [4, 22], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0, aggression: 0.55, activity: 'both',
    rarity: 'uncommon', catchBase: 0.6, fallbackStats: { hp: 90, atk: 95, def: 95, spAtk: 70, spDef: 90, speed: 70 },
    blurb: 'A swimmer that can cross whole oceans without tiring. It stands over its Poliwag and knocks down anything that threatens them.',
  },
  basculin: {
    id: 'basculin', name: 'Basculin', dexId: 550, sprite: SPRITE(550), stage: 0,
    primary: 'schooling', secondary: [],
    size: 1.0, speed: 1.9, burst: 5.0, depth: [6, 24], habitat: ['openReef', 'rockyFloor'],
    groupSize: [4, 8], curiosity: 0.3, fear: 0.4, aggression: 0.5, activity: 'both',
    rarity: 'common', catchBase: 1.1, fallbackStats: { hp: 70, atk: 92, def: 65, spAtk: 80, spDef: 55, speed: 98 },
    blurb: 'Violent and quick to pick a fight. A school of them rules its stretch of water — and bites back when bothered.',
  },
  squirtle: {
    id: 'squirtle', name: 'Squirtle', dexId: 7, sprite: SPRITE(7), stage: 0, amphibious: true,
    primary: 'schooling', secondary: [], guardedBy: ['wartortle', 'blastoise'],
    size: 0.6, speed: 1.3, burst: 3.6, depth: [3, 14], habitat: ['coral'],
    groupSize: [3, 6], curiosity: 0.5, fear: 0.6, aggression: 0.05, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 44, atk: 48, def: 65, spAtk: 50, spDef: 64, speed: 43 },
    blurb: 'Little turtles paddling in a tidy line. Frightened, they pull into their shells and spray water from a safe distance.',
  },
  wartortle: {
    id: 'wartortle', name: 'Wartortle', dexId: 8, sprite: SPRITE(8), stage: 1, amphibious: true,
    primary: 'curious', secondary: ['guardian'], guards: ['squirtle'],
    size: 1.1, speed: 1.5, burst: 3.8, depth: [3, 18], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.6, fear: 0.2, aggression: 0.35, activity: 'both',
    rarity: 'uncommon', catchBase: 0.75, fallbackStats: { hp: 59, atk: 63, def: 80, spAtk: 65, spDef: 80, speed: 58 },
    blurb: 'Its furry tail steers it through fast water. Keeps the Squirtle line together and hides its battle scars under its shell.',
  },
  blastoise: {
    id: 'blastoise', name: 'Blastoise', dexId: 9, sprite: SPRITE(9), stage: 2, amphibious: true,
    primary: 'curious', secondary: ['guardian'], guards: ['squirtle', 'wartortle'],
    size: 1.8, speed: 1.3, burst: 3.4, depth: [4, 26], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.5, fear: 0.05, aggression: 0.45, activity: 'both',
    rarity: 'rare', catchBase: 0.45, fallbackStats: { hp: 79, atk: 83, def: 100, spAtk: 85, spDef: 105, speed: 78 },
    blurb: 'The cannons on its shell fire jets that punch through steel. It makes itself deliberately heavy to withstand the recoil.',
  },
  // Passive drifters
  seel: {
    id: 'seel', name: 'Seel', dexId: 86, sprite: SPRITE(86), stage: 0, amphibious: true,
    primary: 'passive', secondary: [], guardedBy: ['dewgong'],
    size: 1.0, speed: 1.0, burst: 2.8, depth: [3, 16], habitat: ['openReef'],
    groupSize: [3, 6], curiosity: 0.5, fear: 0.5, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 65, atk: 45, def: 55, spAtk: 45, spDef: 70, speed: 45 },
    blurb: 'Loves frigid water. Dozes in the shallows by day in a lazy raft, with Dewgong gliding watchfully around them.',
  },
  lombre: {
    id: 'lombre', name: 'Lombre', dexId: 271, sprite: SPRITE(271), stage: 1, amphibious: true,
    primary: 'passive', secondary: [],
    size: 1.0, speed: 0.9, burst: 2.6, depth: [2, 10], habitat: ['coral'],
    groupSize: [1, 2], curiosity: 0.6, fear: 0.3, aggression: 0.1, activity: 'night',
    rarity: 'uncommon', catchBase: 1.0, fallbackStats: { hp: 60, atk: 50, def: 50, spAtk: 60, spDef: 70, speed: 50 },
    blurb: 'Nocturnal and mischievous — it tugs fishing lines from below and dances along behind Ludicolo after dark.',
  },
  ludicolo: {
    id: 'ludicolo', name: 'Ludicolo', dexId: 272, sprite: SPRITE(272), stage: 2, amphibious: true,
    primary: 'passive', secondary: ['guardian'], guards: ['lotad', 'lombre'],
    entourage: { speciesId: 'lombre', count: [1, 2] },
    size: 1.5, speed: 1.1, burst: 3.0, depth: [2, 12], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.5, fear: 0.1, aggression: 0.3, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 80, atk: 70, def: 70, spAtk: 90, spDef: 100, speed: 70 },
    blurb: 'Festive music sets it dancing. Where the Lotad raft drifts, Ludicolo dances above it with Lombre in tow.',
  },
  skrelp: {
    id: 'skrelp', name: 'Skrelp', dexId: 690, sprite: SPRITE(690), stage: 0,
    primary: 'passive', secondary: [], guardedBy: ['dragalge'],
    size: 0.7, speed: 0.7, burst: 2.4, depth: [8, 30], habitat: ['rockyFloor', 'coral'],
    groupSize: [3, 6], curiosity: 0.3, fear: 0.5, aggression: 0.05, activity: 'both',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 50, atk: 60, def: 60, spAtk: 60, spDef: 60, speed: 30 },
    blurb: 'Camouflaged as rotten kelp, it drifts with the weeds and sprays poison at anything that mistakes it for food.',
  },
  dragalge: {
    id: 'dragalge', name: 'Dragalge', dexId: 691, sprite: SPRITE(691), stage: 1,
    primary: 'passive', secondary: ['guardian'], guards: ['skrelp'],
    size: 1.6, speed: 1.0, burst: 3.0, depth: [8, 32], habitat: ['rockyFloor', 'coral'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.1, aggression: 0.45, activity: 'both',
    rarity: 'uncommon', catchBase: 0.65, fallbackStats: { hp: 65, atk: 75, def: 90, spAtk: 97, spDef: 123, speed: 44 },
    blurb: 'Its poison can eat through the hull of a ship. Anything that drifts into its Skrelp bed is driven off.',
  },
  dewpider: {
    id: 'dewpider', name: 'Dewpider', dexId: 751, sprite: SPRITE(751), stage: 0,
    primary: 'passive', secondary: [], guardedBy: ['araquanid'],
    size: 0.5, speed: 0.8, burst: 2.4, depth: [2, 10], habitat: ['coral'],
    groupSize: [3, 6], curiosity: 0.4, fear: 0.6, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 38, atk: 40, def: 52, spAtk: 40, spDef: 72, speed: 27 },
    blurb: 'Wears a bubble of water on its head so it can breathe above the waves. Bobs along behind Araquanid in a little troop.',
  },
  araquanid: {
    id: 'araquanid', name: 'Araquanid', dexId: 752, sprite: SPRITE(752), stage: 1,
    primary: 'passive', secondary: ['guardian'], guards: ['dewpider'],
    size: 1.6, speed: 1.1, burst: 3.2, depth: [2, 14], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.4, fear: 0.1, aggression: 0.4, activity: 'both',
    rarity: 'uncommon', catchBase: 0.7, fallbackStats: { hp: 68, atk: 70, def: 92, spAtk: 50, spDef: 132, speed: 42 },
    blurb: 'Despite its looks it cares for the small and weak, shoving them into its water bubble to keep them safe.',
  },
  // Curious explorers
  slowking: {
    id: 'slowking', name: 'Slowking', dexId: 199, sprite: SPRITE(199), stage: 1,
    primary: 'curious', secondary: [],
    size: 1.7, speed: 1.0, burst: 2.6, depth: [4, 22], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.7, fear: 0.1, aggression: 0.1, activity: 'both',
    rarity: 'rare', catchBase: 0.55, fallbackStats: { hp: 95, atk: 75, def: 80, spAtk: 100, spDef: 110, speed: 30 },
    blurb: 'The Shellder’s bite unlocked a wisdom it spends its days pondering. It drifts over to study a visiting trainer.',
  },
  psyduck: {
    id: 'psyduck', name: 'Psyduck', dexId: 54, sprite: SPRITE(54), stage: 0, amphibious: true,
    primary: 'curious', secondary: [],
    size: 0.8, speed: 1.2, burst: 3.4, depth: [2, 12], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.8, fear: 0.3, aggression: 0.05, activity: 'day',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 50, atk: 52, def: 48, spAtk: 65, spDef: 50, speed: 55 },
    blurb: 'Forever holding its aching head. It paddles over to look at anything new, then seems to forget why it came.',
  },
  vaporeon: {
    id: 'vaporeon', name: 'Vaporeon', dexId: 134, sprite: SPRITE(134), stage: 1,
    primary: 'curious', secondary: [],
    size: 1.0, speed: 1.9, burst: 4.6, depth: [3, 20], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.8, fear: 0.2, aggression: 0.1, activity: 'both',
    rarity: 'rare', catchBase: 0.5, fallbackStats: { hp: 130, atk: 65, def: 60, spAtk: 110, spDef: 95, speed: 65 },
    blurb: 'Its cells resemble water molecules, so it melts into the sea and vanishes from sight — then reappears beside you.',
  },
  piplup: {
    id: 'piplup', name: 'Piplup', dexId: 393, sprite: SPRITE(393), stage: 0, amphibious: true,
    primary: 'curious', secondary: [],
    size: 0.6, speed: 1.4, burst: 3.6, depth: [2, 12], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.7, fear: 0.3, aggression: 0.15, activity: 'day',
    rarity: 'uncommon', catchBase: 1.0, fallbackStats: { hp: 53, atk: 51, def: 53, spAtk: 61, spDef: 56, speed: 40 },
    blurb: 'Too proud to accept help from a trainer, yet it swims straight up to size one up. A skilled diver for its size.',
  },
  manaphy: {
    id: 'manaphy', name: 'Manaphy', dexId: 490, sprite: SPRITE(490), stage: 0,
    primary: 'curious', secondary: ['legendary'], entourage: { speciesId: 'phione', count: [1, 2] },
    size: 0.7, speed: 1.6, burst: 4.0, depth: [4, 30], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.7, fear: 0.2, aggression: 0, activity: 'both',
    rarity: 'rare', catchBase: 0.3, fallbackStats: { hp: 100, atk: 100, def: 100, spAtk: 100, spDef: 100, speed: 100 },
    blurb: 'Born on a cold seafloor and drawn across the ocean by its nature. Phione trail it wherever the current carries it.',
  },
  // Territorial predators
  clawitzer: {
    id: 'clawitzer', name: 'Clawitzer', dexId: 693, sprite: SPRITE(693), stage: 1,
    primary: 'predator', secondary: [],
    prey: ['remoraid', 'finneon', 'horsea', 'skrelp', 'arrokuda', 'wishiwashi'],
    size: 1.3, speed: 1.5, burst: 6.0, depth: [8, 30], habitat: ['rockyFloor', 'openReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.6, activity: 'both',
    rarity: 'uncommon', catchBase: 0.6, fallbackStats: { hp: 71, atk: 73, def: 88, spAtk: 120, spDef: 89, speed: 59 },
    blurb: 'Expels water from its huge claw to shoot forward at 60 knots. The same claw blasts prey from a distance.',
  },
  feraligatr: {
    id: 'feraligatr', name: 'Feraligatr', dexId: 160, sprite: SPRITE(160), stage: 2, amphibious: true,
    primary: 'predator', secondary: [], entourage: { speciesId: 'totodile', count: [1, 2] },
    prey: ['magikarp', 'goldeen', 'poliwag', 'squirtle', 'tympole', 'lotad'],
    size: 2.3, speed: 1.7, burst: 5.6, depth: [3, 22], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.75, activity: 'both',
    rarity: 'rare', catchBase: 0.4, fallbackStats: { hp: 85, atk: 105, def: 100, spAtk: 79, spDef: 83, speed: 78 },
    blurb: 'Opens its huge jaws and crushes with thick fangs; its hind legs kick up a charge nothing outswims. Its Totodile learn by watching.',
  },
  crawdaunt: {
    id: 'crawdaunt', name: 'Crawdaunt', dexId: 342, sprite: SPRITE(342), stage: 1, amphibious: true,
    primary: 'predator', secondary: [],
    prey: ['corsola', 'krabby', 'clamperl', 'shellder', 'luvdisc', 'barboach'],
    size: 1.1, speed: 1.3, burst: 4.6, depth: [6, 28], habitat: ['rockyFloor', 'coral'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0, aggression: 0.75, activity: 'both',
    rarity: 'uncommon', catchBase: 0.6, fallbackStats: { hp: 63, atk: 120, def: 85, spAtk: 90, spDef: 55, speed: 55 },
    blurb: 'A rowdy ruffian that drives everything else out of its pool. Any water it moves into is soon deserted.',
  },
  greninja: {
    id: 'greninja', name: 'Greninja', dexId: 658, sprite: SPRITE(658), stage: 2, amphibious: true,
    primary: 'predator', secondary: [],
    prey: ['magikarp', 'basculin', 'arrokuda', 'finneon', 'goldeen', 'remoraid'],
    size: 1.5, speed: 2.4, burst: 7.5, depth: [3, 24], habitat: ['coral', 'openReef', 'rockyFloor'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0, aggression: 0.65, activity: 'both',
    rarity: 'rare', catchBase: 0.45, fallbackStats: { hp: 72, atk: 95, def: 67, spAtk: 103, spDef: 71, speed: 122 },
    blurb: 'Moves with the speed and silence of a ninja, compressing water into throwing stars. You will not see it coming.',
  },
  drednaw: {
    id: 'drednaw', name: 'Drednaw', dexId: 834, sprite: SPRITE(834), stage: 1, amphibious: true,
    primary: 'predator', secondary: [],
    prey: ['corsola', 'krabby', 'shellder', 'clamperl', 'omanyte', 'kabuto', 'magikarp'],
    size: 1.4, speed: 1.1, burst: 4.8, depth: [5, 26], habitat: ['rockyFloor', 'coral'],
    groupSize: [1, 1], curiosity: 0.15, fear: 0, aggression: 0.7, activity: 'both',
    rarity: 'uncommon', catchBase: 0.55, fallbackStats: { hp: 90, atk: 115, def: 90, spAtk: 48, spDef: 68, speed: 74 },
    blurb: 'Its jaws bite through rock and iron. It waits with its neck tucked in, then lunges farther than anyone expects.',
  },
  dracovish: {
    id: 'dracovish', name: 'Dracovish', dexId: 882, sprite: SPRITE(882), stage: 1,
    primary: 'predator', secondary: [],
    prey: ['arrokuda', 'finneon', 'goldeen', 'remoraid', 'wishiwashi', 'magikarp'],
    size: 2.2, speed: 1.6, burst: 6.4, depth: [8, 36], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.15, fear: 0, aggression: 0.7, activity: 'both',
    rarity: 'rare', catchBase: 0.4, fallbackStats: { hp: 90, atk: 90, def: 100, spAtk: 70, spDef: 80, speed: 75 },
    blurb: 'Powerful legs carry it past 60 km/h, but it cannot breathe out of water — so it hunts down here, head-first and relentless.',
  },
  // Bottom dwellers
  shellder: {
    id: 'shellder', name: 'Shellder', dexId: 90, sprite: SPRITE(90), stage: 0,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'shellder', count: [1, 2] },
    size: 0.5, speed: 0.5, burst: 1.8, depth: [8, 28], habitat: ['rockyFloor', 'coral'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0.4, aggression: 0.1, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 30, atk: 65, def: 100, spAtk: 45, spDef: 25, speed: 40 },
    blurb: 'Clamps its shell shut when threatened. Swims backward by snapping it open and closed, tongue lolling.',
  },
  staryu: {
    id: 'staryu', name: 'Staryu', dexId: 120, sprite: SPRITE(120), stage: 0,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'staryu', count: [1, 2] },
    size: 0.8, speed: 0.9, burst: 3.0, depth: [6, 24], habitat: ['coral', 'openReef'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.3, aggression: 0.05, activity: 'night',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 30, atk: 45, def: 55, spAtk: 70, spDef: 55, speed: 85 },
    blurb: 'Its red core blinks in time with the stars after dark. Lost limbs grow back, so little frightens it.',
  },
  omanyte: {
    id: 'omanyte', name: 'Omanyte', dexId: 138, sprite: SPRITE(138), stage: 0,
    primary: 'bottom', secondary: [],
    size: 0.5, speed: 0.5, burst: 1.8, depth: [12, 36], habitat: ['rockyFloor', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.5, aggression: 0.05, activity: 'both',
    rarity: 'uncommon', catchBase: 1.1, fallbackStats: { hp: 35, atk: 40, def: 100, spAtk: 90, spDef: 55, speed: 35 },
    blurb: 'An ancient shellfish paddling with ten tentacles. It pulls into its spiral shell when something bigger passes.',
  },
  omastar: {
    id: 'omastar', name: 'Omastar', dexId: 139, sprite: SPRITE(139), stage: 1,
    primary: 'bottom', secondary: ['predator'], entourage: { speciesId: 'omanyte', count: [1, 2] },
    prey: ['shellder', 'clamperl', 'krabby', 'corsola'],
    size: 1.0, speed: 0.6, burst: 3.4, depth: [14, 40], habitat: ['rockyFloor', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.1, aggression: 0.45, activity: 'both',
    rarity: 'rare', catchBase: 0.5, fallbackStats: { hp: 70, atk: 60, def: 125, spAtk: 115, spDef: 70, speed: 55 },
    blurb: 'Its sharp beak bores through shells. The heavy spiral slows it, so it guards its Omanyte and waits for prey to crawl past.',
  },
  kabuto: {
    id: 'kabuto', name: 'Kabuto', dexId: 140, sprite: SPRITE(140), stage: 0,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'kabuto', count: [1, 2] },
    size: 0.5, speed: 0.7, burst: 3.0, depth: [12, 36], habitat: ['rockyFloor', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0.4, aggression: 0.1, activity: 'night',
    rarity: 'uncommon', catchBase: 1.1, fallbackStats: { hp: 30, atk: 80, def: 90, spAtk: 55, spDef: 45, speed: 55 },
    blurb: 'Unchanged for 300 million years. Small clutches hide under their hard shells on the seabed and stir at night.',
  },
  barboach: {
    id: 'barboach', name: 'Barboach', dexId: 339, sprite: SPRITE(339), stage: 0,
    primary: 'bottom', secondary: [], entourage: { speciesId: 'barboach', count: [1, 2] },
    size: 0.5, speed: 0.8, burst: 3.0, depth: [10, 36], habitat: ['rockyFloor', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.5, aggression: 0, activity: 'both',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 50, atk: 48, def: 43, spAtk: 46, spDef: 41, speed: 60 },
    blurb: 'Coated in a slimy film nothing can grip. It buries itself in the mud, whiskers twitching, when danger comes near.',
  },
  clamperl: {
    id: 'clamperl', name: 'Clamperl', dexId: 366, sprite: SPRITE(366), stage: 0,
    primary: 'bottom', secondary: [],
    size: 0.5, speed: 0.4, burst: 1.6, depth: [12, 40], habitat: ['rockyFloor', 'deepWater', 'darkReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0.4, aggression: 0.05, activity: 'both',
    rarity: 'uncommon', catchBase: 1.1, fallbackStats: { hp: 35, atk: 64, def: 85, spAtk: 74, spDef: 55, speed: 32 },
    blurb: 'Grows a single pearl inside its shell, then clamps shut on anything that reaches for it.',
  },
  relicanth: {
    id: 'relicanth', name: 'Relicanth', dexId: 369, sprite: SPRITE(369), stage: 0,
    primary: 'bottom', secondary: [],
    size: 1.0, speed: 0.6, burst: 2.6, depth: [45, 62], habitat: ['deepWater'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0.2, aggression: 0.1, activity: 'both',
    rarity: 'rare', catchBase: 0.45, fallbackStats: { hp: 100, atk: 90, def: 130, spAtk: 45, spDef: 65, speed: 55 },
    blurb: 'Unchanged for a hundred million years. Its rock-hard scales shrug off the pressure of the deepest water, where it feeds in the dark.',
  },
  mareanie: {
    id: 'mareanie', name: 'Mareanie', dexId: 747, sprite: SPRITE(747), stage: 0,
    primary: 'bottom', secondary: ['predator'], prey: ['corsola'],
    size: 0.6, speed: 0.6, burst: 2.6, depth: [5, 20], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.2, fear: 0.2, aggression: 0.5, activity: 'both',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 50, atk: 53, def: 62, spAtk: 43, spDef: 52, speed: 45 },
    blurb: 'Creeps over the seabed on its tentacles, hunting Corsola. It gnaws the branches off and leaves the rest.',
  },
  toxapex: {
    id: 'toxapex', name: 'Toxapex', dexId: 748, sprite: SPRITE(748), stage: 1,
    primary: 'bottom', secondary: ['predator'], prey: ['corsola'], entourage: { speciesId: 'mareanie', count: [1, 2] },
    size: 0.9, speed: 0.5, burst: 2.8, depth: [5, 22], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0.6, activity: 'both',
    rarity: 'uncommon', catchBase: 0.55, fallbackStats: { hp: 50, atk: 63, def: 152, spAtk: 53, spDef: 142, speed: 35 },
    blurb: 'Walks the seabed on twelve legs with Mareanie in tow. A Corsola cluster in its path is eaten branch by branch.',
  },
  // Defensive fish
  wimpod: {
    id: 'wimpod', name: 'Wimpod', dexId: 767, sprite: SPRITE(767), stage: 0,
    primary: 'defensive', secondary: [],
    size: 0.6, speed: 1.3, burst: 5.2, depth: [4, 20], habitat: ['coral', 'rockyFloor'],
    groupSize: [1, 1], curiosity: 0.3, fear: 0.9, aggression: 0, activity: 'both',
    rarity: 'uncommon', catchBase: 1.1, fallbackStats: { hp: 25, atk: 35, def: 40, spAtk: 20, spDef: 30, speed: 80 },
    blurb: 'A cowardly scavenger that bolts at the first sign of trouble, leaving a trail of bubbles behind it.',
  },
  sobble: {
    id: 'sobble', name: 'Sobble', dexId: 816, sprite: SPRITE(816), stage: 0, amphibious: true,
    primary: 'defensive', secondary: [],
    size: 0.5, speed: 1.3, burst: 4.6, depth: [2, 12], habitat: ['coral'],
    groupSize: [1, 1], curiosity: 0.4, fear: 0.85, aggression: 0, activity: 'both',
    rarity: 'uncommon', catchBase: 1.0, fallbackStats: { hp: 50, atk: 40, def: 40, spAtk: 70, spDef: 40, speed: 70 },
    blurb: 'When it gets wet its skin turns the colour of the water, so a frightened Sobble simply seems to vanish.',
  },
  // Gentle giants
  milotic: {
    id: 'milotic', name: 'Milotic', dexId: 350, sprite: SPRITE(350), stage: 1,
    primary: 'giant', secondary: [],
    size: 4.5, speed: 1.3, burst: 2.8, depth: [6, 36], habitat: ['openReef', 'deepWater'],
    groupSize: [1, 1], curiosity: 0.4, fear: 0.05, aggression: 0, activity: 'both',
    rarity: 'rare', catchBase: 0.4, fallbackStats: { hp: 95, atk: 60, def: 79, spAtk: 100, spDef: 125, speed: 81 },
    blurb: 'The most beautiful Pokémon of all. Where it swims the fighting stops — angry hearts calm at the sight of it.',
  },

  // ---------- Above the waves: sky Pokémon (catchable trophies, never reef companions) ----------
  wingull: {
    id: 'wingull', name: 'Wingull', dexId: 278, sprite: SPRITE(278), stage: 0,
    primary: 'sky', secondary: [], skyOnly: true, habitatLabel: 'Above the Waves',
    size: 0.6, speed: 7, burst: 9, depth: [0, 0], habitat: ['openReef'],
    groupSize: [4, 6], curiosity: 0.4, fear: 0.5, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.2, fallbackStats: { hp: 40, atk: 30, def: 30, spAtk: 55, spDef: 30, speed: 85 },
    blurb: 'Rides the sea breeze in chattering flocks, wingtips skimming the spray.',
  },
  pelipper: {
    id: 'pelipper', name: 'Pelipper', dexId: 279, sprite: SPRITE(279), stage: 1,
    primary: 'sky', secondary: [], skyOnly: true, habitatLabel: 'Above the Waves',
    size: 1.2, speed: 5.5, burst: 8, depth: [0, 0], habitat: ['openReef'],
    groupSize: [2, 3], curiosity: 0.4, fear: 0.3, aggression: 0, activity: 'day',
    rarity: 'uncommon', catchBase: 0.8, fallbackStats: { hp: 60, atk: 50, def: 100, spAtk: 95, spDef: 70, speed: 65 },
    blurb: 'The reef\u2019s mail carrier. Scoops the waves mid-flight and hardly ever lands.',
  },
  ducklett: {
    id: 'ducklett', name: 'Ducklett', dexId: 580, sprite: SPRITE(580), stage: 0,
    primary: 'sky', secondary: [], skyOnly: true, habitatLabel: 'On the Waves',
    size: 0.5, speed: 1.2, burst: 3, depth: [0, 0], habitat: ['openReef'],
    groupSize: [3, 5], curiosity: 0.6, fear: 0.5, aggression: 0, activity: 'day',
    rarity: 'common', catchBase: 1.3, fallbackStats: { hp: 62, atk: 44, def: 50, spAtk: 44, spDef: 50, speed: 55 },
    blurb: 'A little paddling flotilla, bobbing over the reef without a care below.',
  },
  swanna: {
    id: 'swanna', name: 'Swanna', dexId: 581, sprite: SPRITE(581), stage: 1,
    primary: 'sky', secondary: [], skyOnly: true, habitatLabel: 'Above the Waves',
    size: 1.3, speed: 6, burst: 9, depth: [0, 0], habitat: ['openReef'],
    groupSize: [3, 4], curiosity: 0.3, fear: 0.4, aggression: 0, activity: 'day',
    rarity: 'uncommon', catchBase: 0.8, fallbackStats: { hp: 75, atk: 87, def: 63, spAtk: 87, spDef: 63, speed: 98 },
    blurb: 'Elegant formations trace slow arcs over the water at dawn and dusk.',
  },
  cramorant: {
    id: 'cramorant', name: 'Cramorant', dexId: 845, sprite: SPRITE(845), stage: 0,
    primary: 'sky', secondary: [], skyOnly: true, habitatLabel: 'On the Waves',
    size: 0.8, speed: 1.3, burst: 5, depth: [0, 0], habitat: ['openReef'],
    groupSize: [1, 2], curiosity: 0.4, fear: 0.3, aggression: 0.2, activity: 'day',
    rarity: 'uncommon', catchBase: 0.9, fallbackStats: { hp: 70, atk: 85, def: 55, spAtk: 85, spDef: 95, speed: 85 },
    blurb: 'Floats on the swell, then dives after Arrokuda — and surfaces with one still wriggling in its beak.',
  },
  articuno: {
    id: 'articuno', name: 'Articuno', dexId: 144, sprite: SPRITE(144), stage: 2,
    primary: 'sky', secondary: ['legendary'], skyOnly: true, habitatLabel: 'Far Above the Waves',
    size: 1.7, speed: 12, burst: 14, depth: [0, 0], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0, activity: 'day',
    rarity: 'legendary', catchBase: 0.436, fallbackStats: { hp: 90, atk: 85, def: 100, spAtk: 95, spDef: 125, speed: 85 },
    blurb: 'A shimmer of frost crossing the noon sky. Blink and the legend is gone.',
  },
  lugia: {
    id: 'lugia', name: 'Lugia', dexId: 249, sprite: SPRITE(249), stage: 2,
    primary: 'sky', secondary: ['legendary'], skyOnly: true, habitatLabel: 'Far Above the Waves',
    size: 5.2, speed: 12, burst: 14, depth: [0, 0], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0, activity: 'day',
    rarity: 'legendary', catchBase: 0.436, fallbackStats: { hp: 106, atk: 90, def: 130, spAtk: 90, spDef: 154, speed: 110 },
    blurb: 'The guardian of the seas, glimpsed in gold-dusted silence far overhead.',
  },
  hooh: {
    id: 'hooh', name: 'Ho-Oh', dexId: 250, sprite: SPRITE(250), stage: 2,
    primary: 'sky', secondary: ['legendary'], skyOnly: true, habitatLabel: 'Far Above the Waves',
    size: 3.8, speed: 12, burst: 14, depth: [0, 0], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0, activity: 'day',
    rarity: 'legendary', catchBase: 0.436, fallbackStats: { hp: 106, atk: 130, def: 90, spAtk: 110, spDef: 154, speed: 90 },
    blurb: 'Flies into the sunset trailing embers of gold. Those who see it are blessed.',
  },
  yveltal: {
    id: 'yveltal', name: 'Yveltal', dexId: 717, sprite: SPRITE(717), stage: 2,
    primary: 'sky', secondary: ['legendary'], skyOnly: true, habitatLabel: 'Far Above the Waves',
    size: 5.8, speed: 12, burst: 14, depth: [0, 0], habitat: ['openReef'],
    groupSize: [1, 1], curiosity: 0.1, fear: 0, aggression: 0, activity: 'night',
    rarity: 'legendary', catchBase: 0.436, fallbackStats: { hp: 126, atk: 131, def: 95, spAtk: 131, spDef: 98, speed: 99 },
    blurb: 'A wing-shaped shadow against the stars, wrapped in violet murk.',
  },
};

/**
 * Realistic swim speeds: every species' hand-tuned cruise/burst is scaled by its PokeAPI
 * Speed stat — mult = 1 + 0.5 × (stat / 136) — so the whole reef swims quicker (nobody
 * slows down; Spheal +9%) while the genuinely fast feel fast (Barraskewda +50%).
 * 136 is the roster's top Speed stat (Barraskewda).
 */
const SWIM_STAT_TOP = 136;
for (const s of Object.values(SPECIES)) {
  const m = 1 + 0.5 * Math.min(1, s.fallbackStats.speed / SWIM_STAT_TOP);
  s.speed = Math.round(s.speed * m * 100) / 100;
  s.burst = Math.round(s.burst * m * 100) / 100;
}

export const SPECIES_LIST: SpeciesConfig[] = Object.values(SPECIES);
/** Can a wild of this species roll SHINY on the reef (COMBAT.REEF_SHINY, 2026-12-20)? Predators carry their own pack-lead
 *  shinies; reef giants, legendaries, the Lapras ferry, trial sprites, sky and boss-only species never roll. */
export function reefShinyAble(s: SpeciesConfig): boolean {
  return !s.skyOnly && !s.bossOnly && !s.trial && s.primary !== 'predator' && s.primary !== 'giant' && s.primary !== 'sky' && s.rarity !== 'legendary' && s.id !== 'lapras';
}
/** The Pokédex: every species but the trials (SpeciesConfig.trial) — the roster the landing, the trainer chip and the leaderboard count. */
export const DEX_SIZE = SPECIES_LIST.filter((s) => !s.trial).length;

/**
 * Shiny variants live beside their species everywhere (collection, party) as `<id>__shiny` tokens.
 */
export const SHINY_SUFFIX = '__shiny';
/** A PARTY token names one caught INDIVIDUAL: the species token plus `#k` for its kit — the k-th distinct kit caught
 *  for that species token (CollectionEntry.kits), `#0` omitted — so two Gyarados with different moves are two picks
 *  (USER RULING 2026-12-20: a Pokémon keeps the moves it spawned with for life). Collection keys stay species tokens. */
const KIT_RE = /#(\d+)$/;
export function speciesTokenOf(token: string): string { return token.replace(KIT_RE, ''); }
export function kitIndexOf(token: string): number { const m = KIT_RE.exec(token); return m ? Number(m[1]) : 0; }
export function withKit(speciesToken: string, k: number): string { return k > 0 ? `${speciesToken}#${k}` : speciesToken; }
export function isShinyToken(token: string): boolean { return speciesTokenOf(token).endsWith(SHINY_SUFFIX); }
export function baseSpeciesId(token: string): string { const t = speciesTokenOf(token); return t.endsWith(SHINY_SUFFIX) ? t.slice(0, -SHINY_SUFFIX.length) : t; }
export function makeToken(speciesId: string, shiny: boolean): string { return shiny ? speciesId + SHINY_SUFFIX : speciesId; }
export function tokenLabel(token: string): string {
  const sp = SPECIES[baseSpeciesId(token)];
  return sp ? (isShinyToken(token) ? `Shiny ${sp.name}` : sp.name) : token;
}

export function getSpecies(id: string): SpeciesConfig {
  const s = SPECIES[id];
  if (!s) throw new Error(`Unknown species: ${id}`);
  return s;
}

/** Species in a behavior group (primary). */
export function speciesByGroup(group: SpeciesConfig['primary']): SpeciesConfig[] {
  return SPECIES_LIST.filter((s) => s.primary === group);
}

/** Returns the canonical guardian species id for a group member species, if any. */
export function guardianFor(speciesId: string): string | undefined {
  return SPECIES[speciesId]?.guardedBy?.[0];
}
