/**
 * Ice floes for the Reef Festival (FESTIVAL.FLOE): two large slabs of sea ice on the swell near where the ice crew
 * lives, for Spheal, Walrein, Seel, Dewgong and Piplup to haul out on and rest together (src/engine/ai/floeThink.ts),
 * where the sky flock raids them and blizzards pile thick ice. Placed once per level from the seed, pure and DOM-free
 * so the sim can test it.
 */
import { FESTIVAL } from '@/data/festival';
import { GAME } from '@/data/gameConfig';
import { RNG } from '../rng';

export interface Floe { x: number; z: number; r: number; yaw: number; phase: number }

/** The species that haul out on the floes (the ferry's Lapras keeps to its own calling). */
export const HAUL_OUT_SPECIES: ReadonlySet<string> = new Set(['spheal', 'sealeo', 'walrein', 'seel', 'dewgong', 'piplup', 'prinplup', 'empoleon']);

interface P3 { x: number; y: number; z: number }

export function placeFloes(gen: { spawns: { speciesId: string; pos: P3 }[]; playerStart: P3 }, rng: RNG): Floe[] {
  const F = FESTIVAL.FLOE;
  const homes = gen.spawns.filter((s) => HAUL_OUT_SPECIES.has(s.speciesId)).map((s) => s.pos);
  if (!homes.length) homes.push(gen.playerStart);
  const floes: Floe[] = [];
  const lim = GAME.WORLD_RADIUS - 15;
  for (let i = 0; i < F.COUNT; i++) {
    for (let tries = 0; tries < 40; tries++) {
      // each slab starts from its own stretch of the crew's homes (so the two serve different crews, not one),
      // moving on to the next home every few tries: two big slabs need room, and one crew may be bunched up
      const home = homes[(Math.floor(((i + 0.5) * homes.length) / F.COUNT) + Math.floor(tries / 4)) % homes.length];
      const a = rng.next() * Math.PI * 2, d = rng.range(F.OFFSET_M[0], F.OFFSET_M[1]);
      const x = home.x + Math.cos(a) * d, z = home.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > lim) continue;
      if (floes.some((f) => Math.hypot(f.x - x, f.z - z) < F.MIN_GAP_M)) continue;
      floes.push({ x, z, r: rng.range(F.RADIUS[0], F.RADIUS[1]), yaw: rng.next() * Math.PI * 2, phase: rng.next() * Math.PI * 2 });
      break;
    }
  }
  return floes;
}

/** The slab's underside and top (with `ice` 0..1 of stored blizzard ice on the deck). */
export const floeBottom = () => GAME.SURFACE_Y + FESTIVAL.FLOE.DECK - FESTIVAL.FLOE.THICK;
export const floeTop = (ice: number) => GAME.SURFACE_Y + FESTIVAL.FLOE.DECK + FESTIVAL.ICE.CAP_H * ice;

/**
 * A slab is solid: nothing passes through it. For a body of radius `pad` centred at (x, y, z) that overlaps a slab
 * (its elliptical footprint — FloeLayer scales the drum r × 0.85r and turns it by yaw — between the underside and the
 * top of its ice), returns where to put it: out the nearest side, or under the slab, whichever is the shorter shove.
 * Null when clear. Pure; the ecosystem (wilds, companions), the trainer and the sky's paddlers all use it.
 */
export function floeSolid(floes: Floe[], ice: number, x: number, y: number, z: number, pad: number): { x: number; y: number; z: number } | null {
  if (!floes.length) return null;
  const bottom = floeBottom() - pad, top = floeTop(ice) + pad;
  if (y <= bottom || y >= top) return null;
  for (const f of floes) {
    const dx = x - f.x, dz = z - f.z;
    const c = Math.cos(f.yaw), sn = Math.sin(f.yaw);
    const lx = dx * c - dz * sn, lz = dx * sn + dz * c; // into the slab's own frame
    const rx = f.r * 1.07 + pad, rz = f.r * 0.85 * 1.07 + pad; // the drum flares to 1.14 r at its underside: 1.07 r on average
    const q = (lx * lx) / (rx * rx) + (lz * lz) / (rz * rz);
    if (q >= 1) continue;
    const d = Math.hypot(dx, dz) || 0.01;
    const side = d * (1 / Math.sqrt(Math.max(q, 1e-4)) - 1) + 0.05; // radially to the rim
    const down = y - bottom + 0.05;
    if (side <= down) { const k = 1 + side / d; return { x: f.x + dx * k, y, z: f.z + dz * k }; }
    return { x, y: bottom, z };
  }
  return null;
}

/** Index of the nearest floe to (x, z), or -1 with none. */
export function nearestFloe(floes: Floe[], x: number, z: number): number {
  let best = -1, bd = Infinity;
  for (let i = 0; i < floes.length; i++) { const d = Math.hypot(floes[i].x - x, floes[i].z - z); if (d < bd) { bd = d; best = i; } }
  return best;
}
