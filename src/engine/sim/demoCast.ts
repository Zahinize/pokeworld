/**
 * The Reef Festival's cast (menu reef only, src/data/season.ts): the Pokémon the landing page's opening shot
 * should find "in action". The generator seeds a showcase reef with no idea where the camera will look, so
 * this pass redresses it around the hero-shot anchor before the Ecosystem is built:
 *  - the Lapras ferry (DEMO_LEVEL gains `ferry: true` for the season) and its entourage move beside the
 *    anchor, so its first crossing — riders hopping aboard, then sailing off — happens in frame;
 *  - an ice crew gathers there: Spheal with their Walrein, Seel, two Piplup (all amphibious and small enough
 *    to ride the ferry, all in Santa hats — HatLayer) and a Chinchou school on the floor below, whose
 *    bioluminescence reads as fairy lights at night.
 * Pure: mutates `gen` and returns the species it added, so startDemo can preload their sheets.
 */
import type { GeneratedEcosystem, GroupSpec, SpawnSpec } from '../ecosystem/generator';
import type { HeroShot } from './demoPath';
import type { RNG } from '../rng';
import { floorY } from '../world/terrain';
import { zoneAt } from '../world/zones';
import { getSpecies } from '@/data/species';
import { GAME } from '@/data/gameConfig';
import { DEMO } from '@/data/demo';

/** Keep a spawn inside the reef and off the floor. */
function settle(p: { x: number; y: number; z: number }, size: number) {
  const rr = Math.hypot(p.x, p.z), lim = GAME.WORLD_RADIUS - 12;
  if (rr > lim) { p.x *= lim / rr; p.z *= lim / rr; }
  p.y = Math.max(p.y, floorY(p.x, p.z) + size + 1.0);
  p.y = Math.min(p.y, -size * 0.6 - 0.3);
}

export function dressDemoCast(gen: GeneratedEcosystem, hero: HeroShot, rng: RNG): string[] {
  const added = new Set<string>();
  const R = DEMO.FESTIVE.CAST_R;
  // the camera circles the subject at angle phi0 (heroPose), 12–14 m out: the cast gathers on the far side of the
  // subject and around it, where the opening shot looks, never under the lens
  const ring = (r0: number, r1: number, spread = 1.4) => { const a = hero.phi0 + Math.PI + rng.range(-spread, spread), r = rng.range(r0, r1); return { x: hero.sx + Math.cos(a) * r, z: hero.sz + Math.sin(a) * r }; };

  // ---- the ferry comes to the show ----
  const lapIdx = gen.spawns.findIndex((sp) => sp.speciesId === 'lapras');
  if (lapIdx >= 0) {
    const lp = gen.spawns[lapIdx].pos;
    const lx = lp.x, lz = lp.z;
    const to = ring(R * 0.55, R * 0.85, 0.8);
    const dx = to.x - lx, dz = to.z - lz;
    for (const sp of gen.spawns) {
      if (sp !== gen.spawns[lapIdx] && Math.hypot(sp.pos.x - lx, sp.pos.z - lz) > 8) continue; // the entourage rides along
      sp.pos.x += dx; sp.pos.z += dz;
      settle(sp.pos, getSpecies(sp.speciesId).size);
    }
  }

  // ---- the ice crew ----
  const group = (kind: GroupSpec['kind'], speciesId: string, count: number, depth: [number, number], guardianId?: string) => {
    const s = getSpecies(speciesId);
    const c = ring(3, R * 0.8);
    const anchor = { x: c.x, y: -rng.range(depth[0], depth[1]), z: c.z };
    settle(anchor, s.size);
    const zone = zoneAt(anchor.x, anchor.z).id;
    const gi = gen.groups.length;
    const radius = 2.5 + Math.sqrt(count) * 1.2;
    gen.groups.push({ kind, speciesId, guardianSpeciesId: guardianId, zone, anchor, radius });
    for (let i = 0; i < count; i++) {
      const a = rng.next() * Math.PI * 2, r = rng.next() * radius;
      const pos = { x: anchor.x + Math.cos(a) * r, y: anchor.y + rng.range(-1.2, 1.2), z: anchor.z + Math.sin(a) * r };
      settle(pos, s.size);
      gen.spawns.push({ speciesId, role: 'member', groupIndex: gi, ambient: true, zone, pos });
    }
    added.add(speciesId);
    if (guardianId) {
      const g = getSpecies(guardianId);
      const pos = { x: anchor.x + radius + 2, y: anchor.y + 0.5, z: anchor.z };
      settle(pos, g.size);
      gen.spawns.push({ speciesId: guardianId, role: 'guardian', groupIndex: gi, ambient: true, zone, pos });
      added.add(guardianId);
    }
  };
  const solo = (speciesId: string, depth: [number, number]) => {
    const s = getSpecies(speciesId);
    const c = ring(2, R * 0.6);
    const pos = { x: c.x, y: -rng.range(depth[0], depth[1]), z: c.z };
    settle(pos, s.size);
    const sp: SpawnSpec = { speciesId, role: 'solo', groupIndex: -1, ambient: true, zone: zoneAt(pos.x, pos.z).id, pos };
    gen.spawns.push(sp);
    added.add(speciesId);
  };
  group('passive', 'spheal', 5, [2, 5], 'walrein');
  group('passive', 'seel', 4, [2, 5]);
  solo('piplup', [1.5, 4]); solo('piplup', [1.5, 4]);
  // the fairy lights: Chinchou on the floor under the anchor (their depth band is deep water; here they glow in the shallows)
  const floor = floorY(hero.sx, hero.sz);
  group('ambientSchool', 'chinchou', 8, [Math.max(3, -floor - 3.5), Math.max(4, -floor - 1.5)]);
  return [...added];
}
