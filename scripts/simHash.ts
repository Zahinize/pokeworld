/**
 * The simulation's fingerprint (performance pass, 2026-12-24). An engine optimisation must not change a single
 * decision: this runs every level from fixed seeds with a scripted trainer (a moving one, a party, a boss fight) and
 * prints one hash per run over every entity's position, velocity, HP and state, the events emitted and the RNG's
 * next draw. Run it before and after an engine change — `npm run sim:hash` — and the lines must be identical.
 * It asserts nothing on its own (a deliberate gameplay change moves the hashes, and that is fine).
 */
import { generateEcosystem } from '@/engine/ecosystem/generator';
import { Ecosystem } from '@/engine/world/Ecosystem';
import { getLevel } from '@/data/levels';
import { normalizeHp } from '@/pokeapi/hp';
import { SPECIES } from '@/data/species';
import { floorY } from '@/engine/world/terrain';

const hp = (id: string) => normalizeHp(SPECIES[id].fallbackStats);
const f64 = new Float64Array(1), u8 = new Uint8Array(f64.buffer);
let h = 0;
const mix = (v: number) => { f64[0] = v; for (let i = 0; i < 8; i++) { h ^= u8[i]; h = Math.imul(h, 16777619) >>> 0; } };
const mixStr = (s: string) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };

for (const levelId of [1, 2, 3, 4]) {
  for (const seed of [11, 42]) {
    h = 2166136261;
    const level = getLevel(levelId), gen = generateEcosystem(level, seed), eco = new Ecosystem(gen, hp);
    const p = { x: gen.playerStart.x, y: gen.playerStart.y, z: gen.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, huntable: true, lureActive: false };
    if (level.companions) { eco.addPartner('gyarados', 0); eco.addPartner('kingdra', 1); }
    let events = 0;
    for (let i = 0; i < 90 * 60; i++) {
      const t = i / 60;
      // the trainer swims a slow figure through the reef, rising and diving, so near/far think rates all change
      const nx = gen.playerStart.x + Math.sin(t * 0.21) * 38, nz = gen.playerStart.z + Math.sin(t * 0.13 + 1) * 30;
      const ny = Math.max(floorY(nx, nz) + 2, gen.playerStart.y + Math.sin(t * 0.17) * 6);
      p.vx = (nx - p.x) * 60; p.vy = (ny - p.y) * 60; p.vz = (nz - p.z) * 60; p.speed = Math.hypot(p.vx, p.vy, p.vz);
      p.x = nx; p.y = ny; p.z = nz;
      if (i === 30 * 60 && level.bossPhases?.length) {
        const b = eco.spawnBoss(level.bossPhases[0].bosses[0], p.x + 14, p.z - 8, !!level.bossPhases[0].shiny);
        mix(b.id); eco.bossesActive = true;
      }
      eco.update(1 / 60, p, (Math.sin(t * 0.05) + 1) / 2);
      for (const ev of eco.drainEvents()) { events++; mixStr(ev.type); }
      if (i % 30 === 0) for (const e of eco.alive) { mix(e.id); mix(e.x); mix(e.y); mix(e.z); mix(e.vx); mix(e.vy); mix(e.vz); mix(e.hp); mixStr(e.state); }
    }
    mix((eco as unknown as { rng: { next(): number } }).rng.next());
    console.log(`L${levelId} seed ${seed}: ${h.toString(16).padStart(8, '0')}  (${eco.alive.length} alive, ${events} events)`);
  }
}
