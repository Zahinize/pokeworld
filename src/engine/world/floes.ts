/**
 * Ice floes for the Reef Festival (FESTIVAL.FLOE): a few slabs of sea ice on the swell near where the ice crew
 * lives, for Spheal, Walrein, Seel, Dewgong and Piplup to haul out on and rest (src/engine/ai/floeThink.ts).
 * Placed once per level from the seed, pure and DOM-free so the sim can test it.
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
    const home = homes[i % homes.length];
    for (let tries = 0; tries < 12; tries++) {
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

/** Index of the nearest floe to (x, z), or -1 with none. */
export function nearestFloe(floes: Floe[], x: number, z: number): number {
  let best = -1, bd = Infinity;
  for (let i = 0; i < floes.length; i++) { const d = Math.hypot(floes[i].x - x, floes[i].z - z); if (d < bd) { bd = d; best = i; } }
  return best;
}
