/**
 * Seeded, randomized level ecosystem generation.
 * Mission structure stays fixed per level; species composition, positions and groupings change per seed.
 */
import { COMBAT } from '@/data/combatConfig';
import { RNG } from '../rng';
import { SPECIES, SPECIES_LIST, getSpecies, reefShinyAble } from '@/data/species';
import type { SpeciesConfig, ZoneId, Rarity, BehaviorGroup } from '@/data/types';
import type { LevelConfig } from '@/data/levels';
import { ZONES, ZONE_LIST } from '../world/zones';
import { floorY } from '../world/terrain';
import type { Obstacle } from '../world/terrain';
import { GAME } from '@/data/gameConfig';
import type { EntityRole, GroupKind, Vec3 } from '../ai/types';
import { CHEST, levelHasChest } from '@/data/chest';

export interface SpawnSpec {
  speciesId: string;
  role: EntityRole;
  groupIndex: number;
  objectiveId?: string;
  ambient: boolean;
  zone: ZoneId;
  pos: Vec3;
  /** A shiny predator: 2× HP and Attack, meaner and hungrier (COMBAT.PREDATOR_HUNT) — or a SHINY reef wild (COMBAT.REEF_SHINY). */
  shiny?: boolean;
  /** One of the treasure chest's two shiny guardians (src/data/chest.ts). */
  chestGuard?: boolean;
  /** A level boss (spawned by Ecosystem.spawnBoss): tuned by BOSS_TUNING, never by the elite-predator boost. */
  boss?: boolean;
}

export interface GroupSpec {
  kind: GroupKind;
  speciesId: string;
  guardianSpeciesId?: string;
  zone: ZoneId;
  anchor: Vec3;
  radius: number;
  objectiveId?: string;
  /** Index into spawns of the solo entity this group follows (companions). */
  followsSpawn?: number;
}

export type ObjectiveKind = 'school' | 'passive' | 'curious' | 'bottom' | 'defensive' | 'stageCatch' | 'boss';

export interface MissionObjective {
  id: string;
  kind: ObjectiveKind;
  label: string;
  groupIndex?: number;
  speciesId?: string;
  guardianSpeciesId?: string;
  required: number;
  caught: number;
  guardianRequired: boolean;
  guardianCaught: boolean;
  /** Species that can satisfy pool objectives (curious/bottom/defensive/stageCatch). */
  candidateSpecies: string[];
  /** stageCatch: minimum stage that counts. */
  minStage?: number;
}

export interface GeneratedEcosystem {
  seed: number;
  levelId: number;
  groups: GroupSpec[];
  spawns: SpawnSpec[];
  obstacles: Obstacle[];
  objectives: MissionObjective[];
  hasLegendary: boolean;
  /** Companion level: wild predators spawn at COMBAT.ELITE_PREDATORS multiples (HP, Attack, speed). */
  elitePredators: boolean;
  playerStart: Vec3;
  /** The treasure chest (L1/L2): where it rests, its two guardian spawns and the groups anchored around it. */
  chest?: { x: number; y: number; z: number; guardSpawnIdx: number[]; schoolGroupIdx: number[] };
  /** Readable composition summary for debugging / mission brief flavour. */
  summary: { schools: string[]; passives: string[]; curious: string[]; predators: string[]; bottom: string[]; defensive: string[]; ambient: string[] };
}

const RARITY_W: Record<Rarity, number> = { common: 1, uncommon: 0.6, rare: 0.25, legendary: 0 };

/** Species eligible for normal (non-boss) spawning. */
/** Salt for the shiny roll's own RNG stream (generator + Ecosystem reinforcements): the world's layout stays seed-identical. */
export const REEF_SHINY_SALT = 0x5a1e7;
const SPAWNABLE = SPECIES_LIST.filter((s) => !s.bossOnly && !s.skyOnly && !s.trial);

function hasGuardian(s: SpeciesConfig) { return !!s.guardedBy && s.guardedBy.length > 0; }

function pickZone(rng: RNG, s: SpeciesConfig, prefer?: ZoneId): ZoneId {
  if (prefer && s.habitat.includes(prefer)) return prefer;
  return rng.pick(s.habitat);
}

function posInZone(rng: RNG, zone: ZoneId, s: SpeciesConfig, spread = 0.65): Vec3 {
  const z = ZONES[zone];
  const a = rng.next() * Math.PI * 2;
  const r = Math.sqrt(rng.next()) * z.radius * spread;
  const x = z.cx + Math.cos(a) * r;
  const zz = z.cz + Math.sin(a) * r;
  const fy = floorY(x, zz);
  const [dMin, dMax] = s.depth;
  let y = -rng.range(dMin, dMax);
  y = Math.max(y, fy + s.size * 0.8 + 1.0);
  y = Math.min(y, -Math.max(1.5, s.size * 0.6));
  return { x, y, z: zz };
}

function farFrom(rng: RNG, tries: number, make: () => Vec3, others: Vec3[], minD: number): Vec3 {
  let best = make();
  let bestScore = -1;
  for (let i = 0; i < tries; i++) {
    const p = i === 0 ? best : make();
    let score = Infinity;
    for (const o of others) score = Math.min(score, Math.hypot(p.x - o.x, p.z - o.z));
    if (score >= minD) return p;
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}

function pickDistinct(rng: RNG, pool: SpeciesConfig[], n: number, used: Set<string>, weight: (s: SpeciesConfig) => number): SpeciesConfig[] {
  const out: SpeciesConfig[] = [];
  let avail = pool.filter((s) => !used.has(s.id));
  for (let i = 0; i < n; i++) {
    if (avail.length === 0) avail = pool.slice(); // allow repeats if we ran out
    const s = rng.weighted(avail, weight);
    out.push(s);
    avail = avail.filter((x) => x.id !== s.id);
  }
  return out;
}

export function generateEcosystem(level: LevelConfig, seed: number): GeneratedEcosystem {
  const rng = new RNG(seed);
  const groups: GroupSpec[] = [];
  const spawns: SpawnSpec[] = [];
  const objectives: MissionObjective[] = [];
  const anchors: Vec3[] = [];
  const used = new Set<string>();
  const summary: GeneratedEcosystem['summary'] = { schools: [], passives: [], curious: [], predators: [], bottom: [], defensive: [], ambient: [] };

  const startZone = ZONES[level.playerStart.zone];
  const playerStart: Vec3 = {
    x: startZone.cx + rng.range(-6, 6),
    y: -level.playerStart.depth,
    z: startZone.cz + rng.range(-6, 6),
  };
  anchors.push(playerStart);

  // ---- The treasure chest (L1/L2): the coral centre, jittered, never within MIN_FROM_START of the trainer ----
  let chest: GeneratedEcosystem['chest'];
  if (levelHasChest(level)) {
    const cz0 = ZONES.coral;
    const ja = rng.next() * Math.PI * 2, jr = Math.sqrt(rng.next()) * CHEST.CENTRE_JITTER;
    let cx = cz0.cx + Math.cos(ja) * jr, cz = cz0.cz + Math.sin(ja) * jr;
    const dx = cx - playerStart.x, dz = cz - playerStart.z, d = Math.hypot(dx, dz);
    if (d < CHEST.MIN_FROM_START) {
      const a = d > 0.5 ? Math.atan2(dz, dx) : rng.next() * Math.PI * 2, want = CHEST.MIN_FROM_START + rng.next() * 4;
      cx = playerStart.x + Math.cos(a) * want; cz = playerStart.z + Math.sin(a) * want;
    }
    const rr = Math.hypot(cx - cz0.cx, cz - cz0.cz), lim = cz0.radius * 0.8;
    if (rr > lim) { cx = cz0.cx + (cx - cz0.cx) * lim / rr; cz = cz0.cz + (cz - cz0.cz) * lim / rr; }
    chest = { x: cx, y: floorY(cx, cz) + 0.55, z: cz, guardSpawnIdx: [], schoolGroupIdx: [] };
    anchors.push({ x: cx, y: chest.y, z: cz }); // other groups keep their 28 m from it
  }
  // groups anchored around the chest sit on the far side from the trainer's start, ± 55°
  const chestBase = chest ? Math.atan2(chest.z - playerStart.z, chest.x - playerStart.x) : 0;
  const chestAngles = [chestBase - 55 * Math.PI / 180, chestBase + 55 * Math.PI / 180];

  // entourage: followers that always spawn with a species — Kingler's Krabby court, the Remoraid
  // that ride under Mantine's wings — whether that species spawns solo or as a group's guardian
  const attachEntourage = (s: SpeciesConfig, idx: number) => {
    if (!s.entourage) return;
    const cs = getSpecies(s.entourage.speciesId);
    const { pos, zone } = spawns[idx];
    const gi = groups.length;
    groups.push({ kind: 'companions', speciesId: cs.id, zone, anchor: { ...pos }, radius: 3, followsSpawn: idx });
    const n = rng.int(s.entourage.count[0], s.entourage.count[1]);
    for (let i = 0; i < n; i++) spawns.push({ speciesId: cs.id, role: 'companion', groupIndex: gi, ambient: true, zone, pos: { x: pos.x + rng.range(-2.5, 2.5), y: pos.y + rng.range(-0.8, 0.8), z: pos.z + rng.range(-2.5, 2.5) } });
    summary.ambient.push(`${cs.name} ×${n} (with ${s.name})`);
  };

  const addGroup = (kind: GroupKind, member: SpeciesConfig, guardian: SpeciesConfig | undefined, count: number, objectiveId: string | undefined, ambient: boolean, nearPlayer: boolean, nearChest?: { at: Vec3; angle: number }) => {
    const zone = nearChest ? 'coral' : pickZone(rng, member, nearPlayer ? level.playerStart.zone : undefined);
    const anchor = nearChest
      ? (() => {
          // a ring around the chest: the school is the chest's company, whatever farFrom would prefer
          const p = posInZone(rng, zone, member, 0.5);
          const r = rng.range(CHEST.SCHOOL_RING[0], CHEST.SCHOOL_RING[1]);
          p.x = nearChest.at.x + Math.cos(nearChest.angle) * r; p.z = nearChest.at.z + Math.sin(nearChest.angle) * r;
          p.y = Math.max(p.y, floorY(p.x, p.z) + member.size * 0.8 + 1.0);
          return p;
        })()
      : nearPlayer
      ? farFrom(rng, 12, () => {
          const p = posInZone(rng, zone, member, 0.5);
          // pull toward the player start so the first target is close — but just beyond the clear ring,
          // never on top of the trainer (the reef answers anyone within PROXIMITY_R)
          p.x = playerStart.x + (p.x - playerStart.x) * 0.35 + rng.range(-4, 4);
          p.z = playerStart.z + (p.z - playerStart.z) * 0.35 + rng.range(-4, 4);
          const dx = p.x - playerStart.x, dz = p.z - playerStart.z, d = Math.hypot(dx, dz) || 1;
          const want = GAME.PLAYER_START_CLEAR + 2.5 + Math.sqrt(count) * 1.2 + 2;
          if (d < want) { p.x = playerStart.x + (dx / d) * want; p.z = playerStart.z + (dz / d) * want; }
          return p;
        }, [playerStart], GAME.PLAYER_START_CLEAR + 2.5 + Math.sqrt(count) * 1.2)
      : farFrom(rng, 16, () => posInZone(rng, zone, member), anchors, 28);
    anchors.push(anchor);
    const gi = groups.length;
    const radius = 2.5 + Math.sqrt(count) * 1.2;
    groups.push({ kind, speciesId: member.id, guardianSpeciesId: guardian?.id, zone, anchor, radius, objectiveId });
    for (let i = 0; i < count; i++) {
      const a = rng.next() * Math.PI * 2, r = rng.next() * radius;
      spawns.push({
        speciesId: member.id, role: 'member', groupIndex: gi, objectiveId, ambient, zone,
        pos: { x: anchor.x + Math.cos(a) * r, y: anchor.y + rng.range(-1.2, 1.2), z: anchor.z + Math.sin(a) * r },
      });
    }
    if (guardian) {
      spawns.push({
        speciesId: guardian.id, role: 'guardian', groupIndex: gi, objectiveId, ambient, zone,
        pos: { x: anchor.x + radius + 2, y: anchor.y + 0.5, z: anchor.z },
      });
      used.add(guardian.id);
      attachEntourage(guardian, spawns.length - 1);
    }
    used.add(member.id);
    return gi;
  };

  // ---- Mission schooling groups (with guardians) ----
  const schoolPool = SPAWNABLE.filter((s) => s.primary === 'schooling' && hasGuardian(s));
  const schoolSpecies = pickDistinct(rng, schoolPool, level.spawn.schools, used, (s) => RARITY_W[s.rarity]);
  schoolSpecies.forEach((member, i) => {
    const guardians = member.guardedBy!.map((g) => getSpecies(g));
    // canonical guardian most of the time; alt guardian (e.g., Kingdra) rarely
    const guardian = guardians.length > 1 && rng.chance(0.2) ? guardians[1] : guardians[0];
    const count = rng.int(member.groupSize[0], member.groupSize[1]);
    const m = level.mission.schoolGroups[i];
    const objectiveId = m ? `school-${i}` : undefined;
    const near = chest && i >= 1 && chest.schoolGroupIdx.length < 2 ? { at: chest, angle: chestAngles[chest.schoolGroupIdx.length] } : undefined;
    const gi = addGroup('school', member, guardian, count, objectiveId, !m, i === 0, near);
    if (near) chest!.schoolGroupIdx.push(gi);
    if (m) objectives.push({ id: objectiveId!, kind: 'school', label: 'Schooling Fish', groupIndex: gi, speciesId: member.id, guardianSpeciesId: guardian.id, required: m.members, caught: 0, guardianRequired: m.guardian, guardianCaught: false, candidateSpecies: [member.id] });
    summary.schools.push(`${member.name} + ${guardian.name}`);
  });

  // ---- The chest guardians: a SHINY Blastoise and a SHINY Feraligatr, each its own memberless group anchored
  // on the chest (orbit + leash from guardianThink; the chest aggro itself lives in Ecosystem.chestAggro).
  // No entourage: Feraligatr's Totodile court would muddle "catch both guardians".
  if (chest) {
    CHEST.GUARDIANS.forEach((id, k) => {
      const s = getSpecies(id);
      const gi = groups.length;
      groups.push({ kind: 'chestGuard', speciesId: id, guardianSpeciesId: id, zone: 'coral', anchor: { x: chest!.x, y: chest!.y + 2, z: chest!.z }, radius: CHEST.GUARD_RADIUS });
      const a = chestBase + Math.PI / 2 + k * Math.PI, r = CHEST.GUARD_RADIUS + 1;
      const x = chest!.x + Math.cos(a) * r, z = chest!.z + Math.sin(a) * r;
      spawns.push({ speciesId: id, role: 'guardian', groupIndex: gi, ambient: true, zone: 'coral', pos: { x, y: Math.max(chest!.y + 1.5, floorY(x, z) + s.size * 0.8 + 1), z }, shiny: true, chestGuard: true });
      chest!.guardSpawnIdx.push(spawns.length - 1);
      used.add(id);
    });
    summary.predators.push('Chest guardians · SHINY Blastoise + SHINY Feraligatr');
  }

  // ---- Mission passive groups (with guardians) ----
  const passivePool = SPAWNABLE.filter((s) => s.primary === 'passive' && hasGuardian(s));
  const passiveSpecies = pickDistinct(rng, passivePool, level.spawn.passiveGroups, used, (s) => RARITY_W[s.rarity]);
  passiveSpecies.forEach((member, i) => {
    const guardian = getSpecies(member.guardedBy![0]);
    const count = rng.int(member.groupSize[0], member.groupSize[1]);
    const m = level.mission.passiveGroups[i];
    const objectiveId = m ? `passive-${i}` : undefined;
    const gi = addGroup('passive', member, guardian, count, objectiveId, !m, false);
    if (m) objectives.push({ id: objectiveId!, kind: 'passive', label: 'Passive Drifters', groupIndex: gi, speciesId: member.id, guardianSpeciesId: guardian.id, required: m.members, caught: 0, guardianRequired: m.guardian, guardianCaught: false, candidateSpecies: [member.id] });
    summary.passives.push(`${member.name} + ${guardian.name}`);
  });

  const addSolo = (s: SpeciesConfig, role: EntityRole, objectiveId: string | undefined, ambient: boolean, zoneOverride?: ZoneId): number => {
    const zone = zoneOverride ?? pickZone(rng, s);
    const pos = farFrom(rng, 10, () => posInZone(rng, zone, s, 0.75), anchors, 18);
    anchors.push(pos);
    spawns.push({ speciesId: s.id, role, groupIndex: -1, objectiveId, ambient, zone, pos });
    const idx = spawns.length - 1;
    attachEntourage(s, idx);
    return idx;
  };

  // ---- Curious explorers ----
  const curiousPool = SPAWNABLE.filter((s) => s.primary === 'curious' && !used.has(s.id));
  const curious = pickDistinct(rng, curiousPool, level.spawn.curious, used, (s) => RARITY_W[s.rarity]);
  if (level.mission.curious > 0) objectives.push({ id: 'curious', kind: 'curious', label: 'Curious Explorer', required: level.mission.curious, caught: 0, guardianRequired: false, guardianCaught: false, candidateSpecies: curious.map((c) => c.id) });
  curious.forEach((s) => {
    used.add(s.id);
    const idx = addSolo(s, 'solo', level.mission.curious > 0 ? 'curious' : undefined, level.mission.curious === 0);
    summary.curious.push(s.name);
    // Lapras companions
    if (s.id === 'lapras' && rng.chance(0.65)) {
      const comp = rng.pick(['phione', 'mantyke', 'finizen', 'horsea'].filter((c) => !used.has(c)) || ['phione']);
      if (comp) {
        const cs = getSpecies(comp);
        const gi = groups.length;
        const base = spawns[idx].pos;
        groups.push({ kind: 'companions', speciesId: comp, zone: spawns[idx].zone, anchor: { ...base }, radius: 3, followsSpawn: idx });
        const n = rng.int(1, 2);
        for (let i = 0; i < n; i++) spawns.push({ speciesId: comp, role: 'companion', groupIndex: gi, ambient: true, zone: spawns[idx].zone, pos: { x: base.x + rng.range(-3, 3), y: base.y + rng.range(-1, 1), z: base.z + rng.range(-3, 3) } });
        summary.ambient.push(`${cs.name} ×${n} (with Lapras)`);
      }
    }
  });

  // ---- The ferry: exactly ONE wild Lapras on ferry levels, none anywhere else ----
  // Never less on a ferry level (a roster without one has no ferry at all) and never more (a
  // rare roll that repeats when the curious pool runs dry). A surplus or off-level Lapras is
  // turned into another explorer in place — spawn indices are referenced by groups, so nothing
  // is ever removed.
  {
    let lapras = 0;
    const allowed = level.ferry ? 1 : 0;
    for (const sp of spawns) if (sp.speciesId === 'lapras') { lapras++; if (lapras > allowed) sp.speciesId = 'dewgong'; }
    if (lapras === 0 && allowed > 0) { const s = getSpecies('lapras'); addSolo(s, 'solo', undefined, true); used.add(s.id); summary.curious.push(s.name); }
  }

  // ---- Predators ----
  const predPool = SPAWNABLE.filter((s) => s.primary === 'predator');
  const preds: SpeciesConfig[] = [];
  let gyaradosCount = 0;
  for (let i = 0; i < level.spawn.predators; i++) {
    // Gyarados is the signature threat of the reef — weighted up so most dives meet one (never more than one).
    const s = rng.weighted(predPool, (p) => (p.id === 'gyarados' ? (gyaradosCount > 0 ? 0 : 1.1) : RARITY_W[p.rarity] * (preds.some((q) => q.id === p.id) ? 0.3 : 1)));
    if (s.id === 'gyarados') gyaradosCount++;
    preds.push(s);
  }
  // Predators roam in small packs (Carvanha 2–3, Sharpedo/Barraskewda 1–2, the big ones alone) sharing a territory.
  const PACK: Record<string, [number, number]> = { carvanha: [2, 3], sharpedo: [1, 2], barraskewda: [1, 2], veluza: [1, 2], gyarados: [1, 1], basculegion: [1, 2] };
  const packLeads: number[] = [];
  preds.forEach((s) => {
    const [lo, hi] = PACK[s.id] ?? [1, 1];
    const n = rng.int(lo, hi);
    const idx = addSolo(s, 'solo', undefined, true);
    packLeads.push(idx);
    if (n > 1) {
      const base = spawns[idx].pos;
      const gi = groups.length;
      groups.push({ kind: 'pack', speciesId: s.id, zone: spawns[idx].zone, anchor: { ...base }, radius: 4 });
      spawns[idx].groupIndex = gi;
      for (let i = 1; i < n; i++) spawns.push({ speciesId: s.id, role: 'solo', groupIndex: gi, ambient: true, zone: spawns[idx].zone, pos: { x: base.x + rng.range(-5, 5), y: base.y + rng.range(-1.5, 1.5), z: base.z + rng.range(-5, 5) } });
    }
    summary.predators.push(n > 1 ? `${s.name} ×${n}` : s.name);
  });
  // two packs get a SHINY lead: twice the HP and Attack, and it hunts anything — the trainer first
  for (let k = 0; k < Math.min(COMBAT.PREDATOR_HUNT.SHINY_PER_LEVEL, packLeads.length); k++) {
    const pick = rng.int(k, packLeads.length - 1);
    [packLeads[k], packLeads[pick]] = [packLeads[pick], packLeads[k]];
    spawns[packLeads[k]].shiny = true;
  }

  // ---- Bottom dwellers ----
  const bottomPool = SPAWNABLE.filter((s) => s.primary === 'bottom' && !used.has(s.id));
  const bottoms = pickDistinct(rng, bottomPool, level.spawn.bottom, used, (s) => RARITY_W[s.rarity]);
  if (level.mission.bottom > 0) objectives.push({ id: 'bottom', kind: 'bottom', label: 'Bottom Dweller', required: level.mission.bottom, caught: 0, guardianRequired: false, guardianCaught: false, candidateSpecies: bottoms.map((b) => b.id) });
  bottoms.forEach((s) => { used.add(s.id); addSolo(s, 'solo', level.mission.bottom > 0 ? 'bottom' : undefined, level.mission.bottom === 0); summary.bottom.push(s.name); });

  // ---- Defensive fish ----
  const defPool = SPAWNABLE.filter((s) => s.primary === 'defensive' && !used.has(s.id));
  const defs = pickDistinct(rng, defPool, level.spawn.defensive, used, (s) => RARITY_W[s.rarity]);
  if (level.mission.defensive > 0) objectives.push({ id: 'defensive', kind: 'defensive', label: 'Defensive Fish', required: level.mission.defensive, caught: 0, guardianRequired: false, guardianCaught: false, candidateSpecies: Array.from(new Set(defs.map((d) => d.id))) });
  defs.forEach((s) => { used.add(s.id); addSolo(s, 'solo', level.mission.defensive > 0 ? 'defensive' : undefined, level.mission.defensive === 0); summary.defensive.push(s.name); });

  // ---- Ambient life ----
  const ambSchoolPool = SPAWNABLE.filter((s) => s.primary === 'schooling' && !hasGuardian(s) && !used.has(s.id));
  for (let i = 0; i < level.spawn.ambient.schools && ambSchoolPool.length; i++) {
    const s = rng.weighted(ambSchoolPool, (x) => RARITY_W[x.rarity]);
    const near = chest && chest.schoolGroupIdx.length < 2 ? { at: chest, angle: chestAngles[chest.schoolGroupIdx.length] } : undefined;
    const gi = addGroup('ambientSchool', s, undefined, rng.int(s.groupSize[0], s.groupSize[1]), undefined, true, false, near);
    if (near) chest!.schoolGroupIdx.push(gi);
    summary.ambient.push(`${s.name} school`);
  }
  const driftPool = SPAWNABLE.filter((s) => s.primary === 'passive' && !hasGuardian(s) && !s.guards && !used.has(s.id));
  for (let i = 0; i < level.spawn.ambient.drifters && driftPool.length; i++) {
    const s = rng.weighted(driftPool, (x) => RARITY_W[x.rarity]);
    const n = rng.int(s.groupSize[0], s.groupSize[1]);
    if (n > 1) addGroup('drifters', s, undefined, n, undefined, true, false);
    else addSolo(s, 'solo', undefined, true);
    summary.ambient.push(n > 1 ? `${s.name} ×${n}` : s.name);
  }
  const giantPool: [string, number][] = [['wailmer', 5], ['mantine', 3], ['milotic', 3]]; // Wailord is boss-only now
  for (let i = 0; i < level.spawn.ambient.giants; i++) {
    const id = rng.weighted(giantPool, (g) => (used.has(g[0]) ? g[1] * 0.2 : g[1]))[0];
    const s = getSpecies(id);
    used.add(id);
    addSolo(s, 'solo', undefined, true);
    summary.ambient.push(s.name);
  }
  // ---- Ambient extras: more wild Pokémon per level so the reef feels full (user request). Drawn from
  // species the level is not already fielding (repeats only when a pool runs dry, e.g. the four defensive
  // fish); never mission targets, never shiny, no packs. Entourages still ride along (Kabuto, Shellder…).
  const ex = level.spawn.ambient.extras;
  if (ex) {
    const fresh = (pool: SpeciesConfig[]) => { const f = pool.filter((s) => !used.has(s.id)); return f.length ? f : pool; };
    if (ex.schools > 0) {
      const s = rng.weighted(fresh(SPAWNABLE.filter((x) => x.primary === 'schooling' && !hasGuardian(x))), (x) => RARITY_W[x.rarity]);
      addGroup('ambientSchool', s, undefined, ex.schools, undefined, true, false);
      summary.ambient.push(`${s.name} school ×${ex.schools} (extra)`);
    }
    if (ex.drifters > 0) {
      const s = rng.weighted(fresh(SPAWNABLE.filter((x) => x.primary === 'passive' && !hasGuardian(x) && !x.guards)), (x) => RARITY_W[x.rarity]);
      if (ex.drifters > 1) addGroup('drifters', s, undefined, ex.drifters, undefined, true, false);
      else { used.add(s.id); addSolo(s, 'solo', undefined, true); }
      summary.ambient.push(`${s.name} ×${ex.drifters} (extra)`);
    }
    for (const p of preds) used.add(p.id);
    const extraSolos = (primary: BehaviorGroup, n: number) => {
      // Lapras is the ferry: exactly one on ferry levels, none elsewhere — never an extra
      const picks = pickDistinct(rng, SPAWNABLE.filter((x) => x.primary === primary && x.id !== 'lapras'), n, used, (x) => RARITY_W[x.rarity]);
      for (const s of picks) { used.add(s.id); addSolo(s, 'solo', undefined, true); summary.ambient.push(`${s.name} (extra ${primary})`); }
    };
    extraSolos('curious', ex.curious);
    extraSolos('predator', ex.predators);
    extraSolos('bottom', Array.isArray(ex.bottom) ? rng.int(ex.bottom[0], ex.bottom[1]) : (ex.bottom as number)); // L1/L2: 8–12, rolled per dive
    extraSolos('defensive', ex.defensive);
  }
  // ---- Always fielded: one ambient solo per named species, in the start zone when its habitat allows, so a trial
  // sprite swims where the trainer surfaces beside the real thing (never a mission target, never shiny) ----
  for (const id of level.spawn.ambient.always ?? []) {
    const s = getSpecies(id);
    addSolo(s, 'solo', undefined, true, s.habitat.includes(level.playerStart.zone) ? level.playerStart.zone : undefined);
    summary.ambient.push(`${s.name} (always)`);
  }
  // Legendary/boss species (Kyogre, Wailord, Dondozo, Tatsugiri) never spawn as ordinary Pokémon —
  // meeting them is reserved for boss fights. Scarcity keeps them special.
  const hasLegendary = false;
  void level.spawn.ambient.legendaryChance;

  // ---- Obstacles (rocks, coral heads, cave) ----
  const obstacles: Obstacle[] = [];
  const rockRng = new RNG(seed ^ 0xabcdef);
  for (const zone of ZONE_LIST) {
    const n = Math.round(zone.palette.rock * 34 + 6);
    for (let i = 0; i < n; i++) {
      const a = rockRng.next() * Math.PI * 2;
      const r = Math.sqrt(rockRng.next()) * zone.radius * 0.9;
      const x = zone.cx + Math.cos(a) * r, z = zone.cz + Math.sin(a) * r;
      const rad = rockRng.range(1.4, zone.palette.rock > 0.7 ? 5.5 : 3.5);
      if (chest && Math.hypot(x - chest.x, z - chest.z) < CHEST.OBSTACLE_CLEAR_R + rad) continue; // the chest's clearing
      obstacles.push({ x, y: floorY(x, z) + rad * 0.45, z, r: rad, kind: 'rock' });
    }
    if (zone.palette.coral > 0.5) {
      for (let i = 0; i < 10; i++) {
        const a = rockRng.next() * Math.PI * 2, r = Math.sqrt(rockRng.next()) * zone.radius * 0.8;
        const x = zone.cx + Math.cos(a) * r, z = zone.cz + Math.sin(a) * r;
        const rad = rockRng.range(1.2, 2.6);
        if (chest && Math.hypot(x - chest.x, z - chest.z) < CHEST.OBSTACLE_CLEAR_R + rad) continue;
        obstacles.push({ x, y: floorY(x, z) + rad * 0.5, z, r: rad, kind: 'coral' });
      }
    }
  }
  // the chest itself is an obstacle sphere: Pokémon and the trainer are pushed off it, balls bounce off it (balls.ts emits chestHit)
  if (chest) obstacles.push({ x: chest.x, y: chest.y, z: chest.z, r: CHEST.RADIUS, kind: 'chest' });
  // Cave in the dark reef: a ring of boulders with a roof, leaving a gap to swim in
  {
    const dz = ZONES.darkReef;
    const cx = dz.cx + 6, cz = dz.cz - 4;
    const ring = 9;
    for (let i = 0; i < 8; i++) {
      if (i === 2) continue; // entrance
      const a = (i / 8) * Math.PI * 2;
      const x = cx + Math.cos(a) * ring, z = cz + Math.sin(a) * ring;
      obstacles.push({ x, y: floorY(x, z) + 3, z, r: 4.6, kind: 'cave' });
      obstacles.push({ x: x * 0.5 + cx * 0.5, y: floorY(x, z) + 9.5, z: z * 0.5 + cz * 0.5, r: 4.2, kind: 'cave' });
    }
  }

  // ---- Stage-based catch phase + boss waves (levels 3–4) ----
  if (level.mission.stageCatch) {
    const sc = level.mission.stageCatch;
    const required = rng.int(sc.min, sc.max);
    const eligible = Array.from(new Set(spawns.map((sp) => sp.speciesId))).filter((id) => SPECIES[id].stage >= sc.minStage && !SPECIES[id].bossOnly && !SPECIES[id].skyOnly);
    // Guarantee a healthy pool: the reinforcement system tops these up if predators thin them out
    objectives.push({ id: 'stageCatch', kind: 'stageCatch', label: `Catch Stage ${sc.minStage}+ Pokémon`, required, caught: 0, guardianRequired: false, guardianCaught: false, candidateSpecies: eligible.length ? eligible : SPECIES_LIST.filter((x) => x.stage >= sc.minStage && !x.bossOnly && !x.skyOnly).map((x) => x.id), minStage: sc.minStage });
  }
  for (const phase of level.bossPhases ?? []) {
    for (const b of phase.bosses) {
      const name = phase.shiny ? `SHINY ${getSpecies(b).name}` : getSpecies(b).name;
      objectives.push({ id: `boss-${b}`, kind: 'boss', label: `Defeat ${name}`, speciesId: b, required: 1, caught: 0, guardianRequired: false, guardianCaught: false, candidateSpecies: [b] });
    }
  }

  // The Lapras ferry calls within seconds of the dive and comes to the trainer — so a Lapras that
  // rolled a berth on the far side of the reef is moved (with its little entourage) to within
  // FERRY_SPAWN_NEAR_START of the start point, keeping its depth and floor clearance.
  const lapIdx = spawns.findIndex((sp) => sp.speciesId === 'lapras');
  if (lapIdx >= 0) {
    const lp = spawns[lapIdx].pos;
    const lx = lp.x, lz = lp.z; // snapshot: `lp` is the live position and moves mid-loop
    const far = Math.hypot(lx - playerStart.x, lz - playerStart.z);
    if (far > GAME.FERRY_SPAWN_NEAR_START) {
      const a = rng.next() * Math.PI * 2, r = GAME.FERRY_SPAWN_NEAR_START * (0.55 + rng.next() * 0.4);
      let nx = playerStart.x + Math.cos(a) * r, nz = playerStart.z + Math.sin(a) * r;
      const rr = Math.hypot(nx, nz), lim = GAME.WORLD_RADIUS - 12;
      if (rr > lim) { nx *= lim / rr; nz *= lim / rr; }
      const dx = nx - lx, dz = nz - lz;
      for (const sp of spawns) {
        if (sp !== spawns[lapIdx] && Math.hypot(sp.pos.x - lx, sp.pos.z - lz) > 8) continue; // the entourage rides along (measured from the OLD berth)
        sp.pos.x += dx; sp.pos.z += dz;
        sp.pos.y = Math.max(sp.pos.y, floorY(sp.pos.x, sp.pos.z) + getSpecies(sp.speciesId).size + 1.5);
      }
    }
  }

  // ---- SHINY reef wilds (USER REQUEST 2026-12-20): every eligible wild — school member, drifter, curious, bottom
  // dweller, defensive fish, guardian or extra — rolls COMBAT.REEF_SHINY.CHANCE on the dive's seed; a special catch
  // (its own stream off the seed, so the roll never moves a rock, a school or the chest — the layout is what it was)
  const shinyRng = new RNG(seed ^ REEF_SHINY_SALT);
  for (const sp of spawns) if (!sp.shiny && !sp.boss && !sp.chestGuard && reefShinyAble(getSpecies(sp.speciesId)) && shinyRng.next() < COMBAT.REEF_SHINY.CHANCE) sp.shiny = true;

  clearPlayerStart(rng, spawns, groups, playerStart);

  return { seed, levelId: level.id, groups, spawns, obstacles, objectives, hasLegendary, elitePredators: !!level.companions, playerStart, chest, summary };
}

/**
 * Nobody within GAME.PLAYER_START_CLEAR of the trainer's start. Groups move as a whole (their anchor is
 * pushed straight out until every member clears the ring, so a school stays a school), solos are pushed out
 * radially, and an entourage follows the spawn it is attached to. Depth is re-floored after the move.
 */
function clearPlayerStart(rng: RNG, spawns: SpawnSpec[], groups: GroupSpec[], start: Vec3) {
  const CLEAR = GAME.PLAYER_START_CLEAR;
  const lim = GAME.WORLD_RADIUS - 12;
  const clampWorld = (p: { x: number; z: number }) => { const r = Math.hypot(p.x, p.z); if (r > lim) { p.x *= lim / r; p.z *= lim / r; } };
  const refloor = (sp: SpawnSpec) => { sp.pos.y = Math.max(sp.pos.y, floorY(sp.pos.x, sp.pos.z) + getSpecies(sp.speciesId).size * 0.6 + 1.0); };
  const moved = new Map<number, { dx: number; dz: number }>(); // spawn index → shift (for entourages)
  // 1. groups: push the anchor out until the nearest member clears the ring
  groups.forEach((g, gi) => {
    if (g.followsSpawn !== undefined) return; // an entourage follows its leader (step 3)
    if (g.kind === 'chestGuard') return;      // the chest is placed clear of the start by construction
    const members = spawns.map((sp, i) => [sp, i] as const).filter(([sp]) => sp.groupIndex === gi);
    if (!members.length) return;
    let nearest = Infinity;
    for (const [sp] of members) nearest = Math.min(nearest, Math.hypot(sp.pos.x - start.x, sp.pos.z - start.z));
    if (nearest >= CLEAR) return;
    const ax = g.anchor.x - start.x, az = g.anchor.z - start.z;
    const ad = Math.hypot(ax, az);
    const dirA = ad > 0.5 ? Math.atan2(az, ax) : rng.next() * Math.PI * 2;
    const need = CLEAR - nearest + 1.5; // how much further out the whole group must go
    const nx = start.x + Math.cos(dirA) * (ad + need), nz = start.z + Math.sin(dirA) * (ad + need);
    const target = { x: nx, z: nz }; clampWorld(target);
    const dx = target.x - g.anchor.x, dz = target.z - g.anchor.z;
    g.anchor.x += dx; g.anchor.z += dz;
    for (const [sp, i] of members) { sp.pos.x += dx; sp.pos.z += dz; refloor(sp); moved.set(i, { dx, dz }); }
  });
  // 2. solos: straight out to the ring
  spawns.forEach((sp, i) => {
    if (sp.groupIndex >= 0) return;
    const dx0 = sp.pos.x - start.x, dz0 = sp.pos.z - start.z, d = Math.hypot(dx0, dz0);
    if (d >= CLEAR) return;
    const a = d > 0.5 ? Math.atan2(dz0, dx0) : rng.next() * Math.PI * 2;
    const want = CLEAR + 1.5 + rng.next() * 3;
    const target = { x: start.x + Math.cos(a) * want, z: start.z + Math.sin(a) * want }; clampWorld(target);
    moved.set(i, { dx: target.x - sp.pos.x, dz: target.z - sp.pos.z });
    sp.pos.x = target.x; sp.pos.z = target.z; refloor(sp);
  });
  // 3. entourages ride along with the spawn they follow
  groups.forEach((g, gi) => {
    if (g.followsSpawn === undefined) return;
    const m = moved.get(g.followsSpawn);
    if (!m) return;
    g.anchor.x += m.dx; g.anchor.z += m.dz;
    for (const sp of spawns) if (sp.groupIndex === gi) { sp.pos.x += m.dx; sp.pos.z += m.dz; refloor(sp); }
  });
  // 4. stragglers: a courtier spread around a leader that sits just past the ring — nudged out on its own
  for (const sp of spawns) {
    const dx0 = sp.pos.x - start.x, dz0 = sp.pos.z - start.z, d = Math.hypot(dx0, dz0);
    if (d >= CLEAR) continue;
    const a = d > 0.5 ? Math.atan2(dz0, dx0) : rng.next() * Math.PI * 2;
    const want = CLEAR + 0.5 + rng.next() * 1.5;
    const target = { x: start.x + Math.cos(a) * want, z: start.z + Math.sin(a) * want }; clampWorld(target);
    sp.pos.x = target.x; sp.pos.z = target.z; refloor(sp);
  }
}

/** Primary behavior a spawned entity should run (guardians use the guardian system). */
export function behaviorForSpawn(speciesId: string, role: EntityRole): BehaviorGroup {
  return SPECIES[speciesId].primary;
}
