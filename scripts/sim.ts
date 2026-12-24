/**
 * Headless ecosystem simulation with the combat system: balance + perf budget assertions.
 * Run with `npm run sim`.
 */
import { generateEcosystem } from '@/engine/ecosystem/generator';
import { Ecosystem } from '@/engine/world/Ecosystem';
import { getLevel } from '@/data/levels';
import { normalizeHp } from '@/pokeapi/hp';
import { SPECIES, getSpecies } from '@/data/species';
import { floorY } from '@/engine/world/terrain';
import { BerrySystem } from '@/engine/sim/berries';
import { BERRY_RULES } from '@/data/berries';
import { RNG } from '@/engine/rng';
import { boostCatch, rollCatch, rollCatchFor, catchProbability } from '@/engine/sim/catching';
import { computeDamage } from '@/engine/sim/combat';
import { offenseOf } from '@/engine/sim/moveSystem';
import { getMove } from '@/data/moves';
import { SKY } from '@/data/sky';
import { combatStatsOf as combatStatsOfSim } from '@/pokeapi/client';
import type { Entity } from '@/engine/ai/types';

const hp = (id: string) => normalizeHp(SPECIES[id].fallbackStats);
let failures = 0;
const fail = (m: string) => { failures++; console.error('  ✗', m); };
const ok = (m: string) => console.log('  ✓', m);

for (const levelId of [1, 2]) {
  const seeds = [1, 2, 3, 4, 5, 6];
  let hits = 0, kos = 0, casts = 0, retaliations = 0, predKos = 0, playerHits = 0, effects = 0;
  let msTotal = 0, steps = 0;
  for (const seed of seeds) {
    const gen = generateEcosystem(getLevel(levelId), seed);
    const eco = new Ecosystem(gen, hp);
    const p = { x: gen.playerStart.x, y: gen.playerStart.y, z: gen.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
    const t0 = performance.now();
    for (let i = 0; i < 300 * 60; i++) {
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'hit' && ev.by === 'predator') hits++;
        if (ev.type === 'cast') casts++;
        if (ev.type === 'playerHit') playerHits++;
        if (ev.type === 'effect') effects++;
        if (ev.type === 'ko') {
          kos++;
          const e = eco.byId.get(ev.entityId);
          if (e?.behavior === 'predator') predKos++;
        }
      }
      // count retaliate states cheaply every second
      if (i % 60 === 0) for (const e of eco.alive) if (e.state === 'retaliate') retaliations++;
    }
    msTotal += performance.now() - t0; steps += 300 * 60;
    const bad = eco.alive.filter((e) => !isFinite(e.x) || !isFinite(e.y) || !isFinite(e.z)).length;
    if (bad) fail(`level ${levelId} seed ${seed}: ${bad} NaN entities`);
  }
  const n = seeds.length;
  const msPerStep = msTotal / steps;
  console.log(`Level ${levelId}: casts/5min ${(casts / n).toFixed(1)} · move hits/5min ${(hits / n).toFixed(1)} · KOs ${(kos / n).toFixed(1)} (predators KO'd by wilds: ${(predKos / n).toFixed(1)}) · retaliation-seconds ${(retaliations / n).toFixed(0)} · effects ${(effects / n).toFixed(1)} · playerHits ${(playerHits / n).toFixed(1)} · ${msPerStep.toFixed(3)} ms/step`);
  if (hits / n < 10) fail(`level ${levelId}: predator pressure too low (${(hits / n).toFixed(1)} hits/5min)`);
  // the hostile reef (doubled predators, shiny leads, fury, raids) lands 100–150 hits/5min by design; the L1/L2 wild pace
  // (predators ×1.5, USER RULING 2026-11-22) lifted L1 to ~255 — the cap moved 220 → 300 with it, knowingly
  // 2026-11-23: the mission bottom dwellers lunge at a neighbour every 10–15 s (USER RULING; the 8–12 ambient extras only
  // ever lunge at the trainer) — L1 measures ~305 hits/5 min, L2 ~200; the cap moved 300 → 340
  if (hits / n > 340) fail(`level ${levelId}: predator pressure too high (${(hits / n).toFixed(1)} hits/5min)`);
  if (msPerStep > 0.25) fail(`level ${levelId}: perf budget exceeded (${msPerStep.toFixed(3)} ms/step > 0.25)`);
  if (casts / n < hits / n) fail(`level ${levelId}: fewer casts than hits?`);
  ok(`level ${levelId} within budgets`);
}

// ---- Slingshot preview must match the real ball EXACTLY; auto-sprint stays simple ----
{
  const { previewBallPath, computeThrowOrigin, THROW_LIFT } = await import('@/engine/sim/ballPreview');
  const { BallSystem } = await import('@/engine/sim/balls');
  const { PlayerController } = await import('@/engine/player/PlayerController');
  const { GAME } = await import('@/data/gameConfig');
  const ecoStub = { hash: { query() {} }, obstacles: [], byId: new Map() } as any;

  // preview vs real flight: identical integrator at the same dt
  const cases: [string, number, number, number, number, number, number, number][] = [
    ['air->water lob', 0, 0.3, 0, 0.4, 0.75, 0.2, 26],
    ['underwater dart', 0, -10, 0, 0.8, 0.1, 0.4, 26],
    ['soft short lob', 0, -4, 0, 0.6, 0.5, 0.2, 26 * 0.55],
    ['max power sky shot', 0, 0.2, 0, 0.1, 0.9, 0.1, 26 * 1.25],
  ];
  let worstSame = 0, worstCoarse = 0;
  for (const [, ox, oy, oz, dx, dy, dz, speed] of cases) {
    const balls = new BallSystem();
    const b = balls.throw('pokeball', ox, oy, oz, dx, dy + THROW_LIFT, dz, speed);
    // the preview returns a view into a REUSED buffer — copy before calling it again
    const fineRes = previewBallPath(ox, oy, oz, dx, dy, dz, speed, { steps: 90, dt: 1 / 60 });
    const fine = { pts: fineRes.pts.slice(0, fineRes.n * 3), n: fineRes.n };
    const coarse = previewBallPath(ox, oy, oz, dx, dy, dz, speed, { steps: 45, dt: 1 / 30 });
    for (let i = 0; i < 90; i++) {
      balls.update(1 / 60, ecoStub, null);
      if (b.state !== 'flying') break;
      if (i < fine.n) worstSame = Math.max(worstSame, Math.hypot(b.x - fine.pts[i * 3], b.y - fine.pts[i * 3 + 1], b.z - fine.pts[i * 3 + 2]));
      if (i % 2 === 1 && (i - 1) / 2 < coarse.n) {
        const j = (i - 1) / 2;
        worstCoarse = Math.max(worstCoarse, Math.hypot(b.x - coarse.pts[j * 3], b.y - coarse.pts[j * 3 + 1], b.z - coarse.pts[j * 3 + 2]));
      }
    }
  }
  if (worstSame < 1e-4) ok(`sling: preview is exact at matched dt (worst ${worstSame.toExponential(1)}m — float noise only)`);
  else fail(`sling: preview diverges at matched dt (${worstSame}m) — integrator mismatch`);
  if (worstCoarse < 0.3) ok(`sling: 30hz preview within ${worstCoarse.toFixed(2)}m of the real flight (ball radius 0.3)`);
  else fail(`sling: coarse preview off by ${worstCoarse.toFixed(2)}m (> 0.3) — more than step-size error`);

  // auto-sprint, one rule: cruise for the first 2s of movement, then sprint — nothing else
  // (no wild-Pokémon condition) ever touches the speed; stopping decays through water drag
  const pc = new PlayerController();
  pc.reset(0, -10, 0, 0);
  const inp = { forward: 1, strafe: 0, up: 0, sprint: false, lookDX: 0, lookDY: 0 };
  let early = 0, late = 0, jolt = 0, prevSpeed = 0;
  for (let i = 0; i < 60 * 6; i++) {
    pc.update(1 / 60, inp, []);
    if (i === 60 * 1.7) early = pc.speed;        // 1.7s in: still cruising
    if (i === 60 * 5) late = pc.speed;           // 5s in: fully auto-sprinting
    jolt = Math.max(jolt, Math.abs(pc.speed - prevSpeed));
    prevSpeed = pc.speed;
  }
  if (early < GAME.SWIM_SPEED + 0.4 && late > GAME.SWIM_SPRINT - 0.6) ok(`sprint: auto-ramps ${early.toFixed(1)} -> ${late.toFixed(1)} m/s after ${GAME.AUTO_SPRINT_AFTER}s of movement`);
  else fail(`sprint: ramp wrong (early ${early.toFixed(1)}, late ${late.toFixed(1)})`);
  if (jolt < 0.5) ok(`sprint: no speed jolts (max frame delta ${jolt.toFixed(3)} m/s)`);
  else fail(`sprint: jolt detected (${jolt.toFixed(2)} m/s in one frame)`);
  // stopping decays smoothly through water drag (the feel the design keeps)
  const still = { ...inp, forward: 0 };
  let stopJolt = 0;
  for (let i = 0; i < 60 * 2; i++) { pc.update(1 / 60, still, []); stopJolt = Math.max(stopJolt, Math.abs(pc.speed - prevSpeed)); prevSpeed = pc.speed; }
  if (pc.speed < 0.3 && stopJolt < 0.5) ok(`sprint: stopping drifts to rest (${pc.speed.toFixed(2)} m/s after 2s, max delta ${stopJolt.toFixed(2)})`);
  else fail(`sprint: stop feel broken (speed ${pc.speed.toFixed(2)}, jolt ${stopJolt.toFixed(2)})`);
  for (let i = 0; i < 60 * 4; i++) pc.update(1 / 60, inp, []); // back to sprint for the wiggle test

  // hysteresis: joystick re-grips (brief input dips) must never sag the speed mid-swim
  let low = Infinity;
  for (let i = 0; i < 60 * 2; i++) {
    const dip = (i % 12) < 3; // let go ~50ms of every 200ms, like a thumb re-centering
    pc.update(1 / 60, { ...inp, forward: dip ? 0.2 : 1 }, []);
    low = Math.min(low, pc.speed);
  }
  // (thrust dips still cost a little speed to water drag — that's physics; what hysteresis
  //  guarantees is the sprint never UNLATCHES, which would re-ramp from cruise 5.5)
  if (low > GAME.SWIM_SPEED + 1) ok(`sprint: joystick re-grips keep the sprint latched (lowest ${low.toFixed(1)} m/s, cruise is ${GAME.SWIM_SPEED})`);
  else fail(`sprint: speed sagged to ${low.toFixed(1)} during input wiggles — hysteresis broken`);

  // touch hand throw: launches low-right but converges EXACTLY onto the aim ray at THROW_FOCUS
  const { computeThrow } = await import('@/engine/sim/ballPreview');
  const pl = { x: 12, y: -8, z: -30, yaw: 0.7 };
  for (const [adx, ady, adz] of [[0, 0, -1], [0.5, 0.6, -0.62], [-0.7, 0.1, -0.7]] as const) {
    const L0 = Math.hypot(adx, ady, adz);
    const [nx, ny, nz] = [adx / L0, ady / L0, adz / L0];
    const t = computeThrow(pl, nx, ny, nz, true);
    const fx = pl.x + nx * GAME.THROW_FOCUS, fy = pl.y + ny * GAME.THROW_FOCUS, fz = pl.z + nz * GAME.THROW_FOCUS;
    const reach = Math.hypot(fx - t.origin[0], fy - t.origin[1], fz - t.origin[2]);
    const hx = t.origin[0] + t.dir[0] * reach, hy = t.origin[1] + t.dir[1] * reach, hz = t.origin[2] + t.dir[2] * reach;
    const miss = Math.hypot(hx - fx, hy - fy, hz - fz);
    if (miss > 1e-6) fail(`sling: touch throw misses the focus point by ${miss}m`);
    const d = computeThrow(pl, nx, ny, nz, false);
    const [cox, coy, coz] = computeThrowOrigin(pl, nx, ny, nz);
    if (Math.hypot(d.origin[0] - cox, d.origin[1] - coy, d.origin[2] - coz) > 0 || d.dir[0] !== nx || d.dir[1] !== ny || d.dir[2] !== nz) {
      fail('sling: desktop computeThrow is not byte-identical to the original origin/dir');
    }
  }
  ok(`sling: touch throws converge exactly on the aim ray at ${GAME.THROW_FOCUS}m; desktop path untouched`);

  // Angry-Birds dots: evenly spaced along the WHOLE flight, ending at the landing spot
  const { previewDots } = await import('@/engine/sim/ballPreview');
  const { floorY } = await import('@/engine/world/terrain');
  const dots = previewDots(0, -10, 0, 0.74, 0.1, 0.66, 26, {});
  let gapErr = 0;
  for (let i = 1; i < dots.n - 1; i++) {
    const g = Math.hypot(
      dots.pts[i * 3] - dots.pts[(i - 1) * 3],
      dots.pts[i * 3 + 1] - dots.pts[(i - 1) * 3 + 1],
      dots.pts[i * 3 + 2] - dots.pts[(i - 1) * 3 + 2],
    );
    gapErr = Math.max(gapErr, Math.abs(g - GAME.SLING_DOT_SPACING));
  }
  const li = (dots.n - 1) * 3;
  const landY = dots.pts[li + 1];
  const rested = landY <= floorY(dots.pts[li], dots.pts[li + 2]) + 0.35 || Math.abs(landY - 0.05) < 1e-6;
  if (dots.n > 15 && gapErr < 0.01 && rested) ok(`sling: ${dots.n} aiming dots, even ${GAME.SLING_DOT_SPACING}m apart (err ${gapErr.toFixed(3)}), last dot IS the landing`);
  else fail(`sling: dot chain wrong (n ${dots.n}, gap err ${gapErr.toFixed(3)}, rested ${rested})`);

  // screen-proportional mode: gaps grow with eye distance (dense out of the hand), all clamped
  const ad = previewDots(0.8, -10.4, -0.5, 0.74, 0.1, 0.66, 26, { eye: [0, -10, 0] });
  let firstGap = 0, maxGap = 0, outOfClamp = 0;
  for (let i = 1; i < ad.n - 1; i++) {
    const g = Math.hypot(ad.pts[i * 3] - ad.pts[(i - 1) * 3], ad.pts[i * 3 + 1] - ad.pts[(i - 1) * 3 + 1], ad.pts[i * 3 + 2] - ad.pts[(i - 1) * 3 + 2]);
    if (i === 1) firstGap = g;
    maxGap = Math.max(maxGap, g);
    if (g < GAME.SLING_DOT_GAP_MIN - 0.02 || g > GAME.SLING_DOT_GAP_MAX + 0.02) outOfClamp++;
  }
  if (firstGap < 0.45 && maxGap > 1.3 && outOfClamp === 0) ok(`sling: screen-even dots — ${firstGap.toFixed(2)}m gaps out of the hand growing to ${maxGap.toFixed(2)}m far out, all clamped`);
  else fail(`sling: adaptive spacing wrong (first ${firstGap.toFixed(2)}, max ${maxGap.toFixed(2)}, out-of-clamp ${outOfClamp})`);
}

// ---- Reef Festival: the dressed menu cast gathers around the opening shot and stays cheap ----
{
  const { buildHeroShot } = await import('@/engine/sim/demoPath');
  const { dressDemoCast } = await import('@/engine/sim/demoCast');
  const { DEMO_LEVEL, DEMO } = await import('@/data/demo');
  const { GAME } = await import('@/data/gameConfig');
  for (const seed of [5, 42, 909]) {
    const gen = generateEcosystem({ ...DEMO_LEVEL, ferry: true }, seed);
    const hero = buildHeroShot(gen);
    const added = dressDemoCast(gen, hero, new RNG(seed ^ 0xfe57));
    const near = (sp: { pos: { x: number; z: number } }) => Math.hypot(sp.pos.x - hero.sx, sp.pos.z - hero.sz);
    const lapras = gen.spawns.filter((sp) => sp.speciesId === 'lapras');
    const riders = gen.spawns.filter((sp) => { const s = SPECIES[sp.speciesId]; return s.amphibious && s.size <= GAME.FERRY_RIDER_MAX_SIZE && near(sp) < DEMO.FESTIVE.CAST_R + 6; });
    const outside = gen.spawns.filter((sp) => Math.hypot(sp.pos.x, sp.pos.z) > GAME.WORLD_RADIUS - 10 || sp.pos.y < floorY(sp.pos.x, sp.pos.z) + 0.5 || sp.pos.y > 0).length;
    const eco = new Ecosystem(gen, hp);
    const pstub = { x: hero.sx, y: 1.7, z: hero.sz, vx: 0, vy: 0, vz: 0, speed: 0.4, lureActive: false };
    const t0 = performance.now();
    for (let i = 0; i < 60 * 60; i++) eco.update(1 / 60, pstub, 1);
    const ms = (performance.now() - t0) / (60 * 60);
    const want = ['spheal', 'walrein', 'seel', 'piplup', 'chinchou'].every((id) => added.includes(id));
    if (lapras.length !== 1 || near(lapras[0]) > DEMO.FESTIVE.CAST_R + 1 || riders.length < 6 || !want || outside || ms > 0.4) {
      fail(`festival seed ${seed}: lapras ${lapras.length} at ${lapras[0] ? near(lapras[0]).toFixed(0) : '-'}m, riders ${riders.length}, cast ${added.join('/')}, out-of-bounds ${outside}, ${ms.toFixed(2)} ms/step`);
    } else {
      ok(`festival seed ${seed}: Lapras ${near(lapras[0]).toFixed(0)}m from the shot, ${riders.length} riders-to-be, ${added.length} species added, ${ms.toFixed(2)} ms/step`);
    }
  }
}

// ---- Reef Festival snow over a dive: an occasional flurry — a few per session, short, light enough to see through ----
{
  const { festivalSnow } = await import('@/engine/world/festivalSky');
  for (const phase of [0, 1.7, 4.2]) {
    // an hour of dive time at 1 Hz: how often it snows, how many flurries, how long they run, how far apart they start
    let on = 0, flurries = 0, cur = 0, longest = 0, shortest = 1e9, lastStart = -1e9, closest = 1e9, peakDay = 0, peakNight = 0;
    for (let t = 0; t < 3600; t++) {
      const d = festivalSnow(t, 0, phase), n = festivalSnow(t, 1, phase);
      peakDay = Math.max(peakDay, d); peakNight = Math.max(peakNight, n);
      if (d > 0.02) { on++; if (cur === 0) { flurries++; if (lastStart > -1e8) closest = Math.min(closest, t - lastStart); lastStart = t; } cur++; }
      else if (cur > 0) { longest = Math.max(longest, cur); shortest = Math.min(shortest, cur); cur = 0; }
    }
    const frac = on / 3600;
    const bad = frac > 0.17 || flurries < 7 || flurries > 12 || shortest < 35 || longest > 75 || closest < 90 || peakDay > 0.55 || peakNight < 0.65;
    (bad ? fail : ok)(`festival flurries phase ${phase}: ${flurries}/h, ${shortest}–${longest} s long, ${(frac * 100).toFixed(0)} % of the time, ${closest} s apart at the closest, peaks day ${peakDay.toFixed(2)} night ${peakNight.toFixed(2)}`);
  }
}
// ---- Reef Festival: the ice crew hauls out on two solid slabs; the sky flock raids the sitters, who answer with their moves ----
{
  const { SkyLife } = await import('@/engine/sky/SkyLife');
  const { SkyCombat } = await import('@/engine/sky/SkyCombat');
  const { lightingAt } = await import('@/engine/world/lighting');
  const { placeFloes, floeSolid, floeBottom, HAUL_OUT_SPECIES } = await import('@/engine/world/floes');
  const { floeSitY } = await import('@/engine/ai/floeThink');
  const { FESTIVAL } = await import('@/data/festival');
  const { buildHeroShot } = await import('@/engine/sim/demoPath');
  const { dressDemoCast } = await import('@/engine/sim/demoCast');
  const { DEMO_LEVEL } = await import('@/data/demo');
  const { GAME } = await import('@/data/gameConfig');
  const { combatStatsOf } = await import('@/pokeapi/client');
  const L = lightingAt(0.5);
  // the floes: placed near the crew, apart, in bounds; over a stepped festival reef the crew hauls out and sits on the deck
  const gen = generateEcosystem({ ...DEMO_LEVEL, ferry: true }, 42);
  dressDemoCast(gen, buildHeroShot(gen), new RNG(42 ^ 0xfe57));
  const floes = placeFloes(gen, new RNG(42 ^ 0xf10e));
  const crew = gen.spawns.filter((sp) => HAUL_OUT_SPECIES.has(sp.speciesId));
  const nearCrew = floes.every((f) => crew.some((sp) => Math.hypot(sp.pos.x - f.x, sp.pos.z - f.z) <= FESTIVAL.FLOE.OFFSET_M[1] + 0.01));
  const apart = floes.every((f, i) => floes.every((g, j) => i === j || Math.hypot(f.x - g.x, f.z - g.z) >= FESTIVAL.FLOE.MIN_GAP_M));
  const inBounds = floes.every((f) => Math.hypot(f.x, f.z) <= GAME.WORLD_RADIUS - 15);
  const large = floes.every((f) => f.r >= FESTIVAL.FLOE.RADIUS[0]);
  const pstub = { x: 0, y: -8, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  const exempt = (e: Entity) => e.state === 'floeRest' || e.state === 'floeClimb' || e.state === 'ferryRise' || e.state === 'ferry' || e.state === 'ferryVoyage' || e.state === 'ferryDisembark' || e.aboardT > 0 || e.species.skyOnly || e.leapWith >= 0 || e.state === 'leapAir' || e.state === 'breach'; // a leaping Mantine clears a slab's rim: that is the jump over it
  // a floe-less control run of the same reef: the floes must not add surfacers beyond what the reef already does (hops, leaps)
  const control = new Ecosystem(generateEcosystem({ ...DEMO_LEVEL, ferry: true }, 42), hp); control.peaceful = true;
  let ctrlAir = 0;
  for (let i = 0; i < 20 * 420; i++) { control.update(1 / 20, pstub, 0); for (const e of control.alive) if (e.y > GAME.SURFACE_Y - 0.3 && !exempt(e)) ctrlAir++; }
  const eco = new Ecosystem(gen, hp);
  eco.floes = floes; eco.peaceful = true;
  let rests = 0, seated = 0, badAir = 0, through = 0; const throughWho = new Set<string>();
  const wasResting = new Set<number>();
  for (let i = 0; i < 20 * 420; i++) {
    eco.update(1 / 20, pstub, 0);
    for (const e of eco.alive) {
      // solid slabs: after every tick nobody but a sitter, a ferry party or a leaper sits inside a slab's band
      if (!exempt(e) && floeSolid(floes, e.x, e.y, e.z, e.species.size * 0.35 - 0.1)) { through++; throughWho.add(`${e.species.id}:${e.state}${e.stunT > 0 ? ':stun' : ''}${e.trap.t > 0 ? ':trap' : ''}${e.isShiny ? ':shiny' : ''}${e.role}`); }
      if (e.state === 'floeRest') {
        if (!wasResting.has(e.id)) { wasResting.add(e.id); rests++; }
        const f = floes.find((f) => Math.hypot(f.x - e.x, f.z - e.z) <= f.r + 0.5);
        if (f && Math.abs(e.y - floeSitY(e)) < 0.3) seated++;
      } else if (wasResting.has(e.id)) wasResting.delete(e.id);
      if (e.y > GAME.SURFACE_Y - 0.3 && !exempt(e)) badAir++;
    }
  }
  // the trainer: a point inside a slab at the waterline is shoved out to open water or under the slab, never left inside
  const f0 = floes[0], fixed = floeSolid(floes, f0.x + 1, 0, f0.z, 0.6), fixedUnder = floeSolid(floes, f0.x + 0.2, 0.2, f0.z + 0.2, 0.6);
  const trainerOk = !!fixed && !floeSolid(floes, fixed.x, fixed.y, fixed.z, 0.6) && !!fixedUnder && fixedUnder.y <= floeBottom() - 0.6 + 1e-6;
  if (floes.length !== 2 || !large || !nearCrew || !apart || !inBounds || rests < 3 || seated < 20 * 30 || badAir > ctrlAir * 1.5 + 100 || through > 0 || !trainerOk) fail(`solid slabs: ${through} ticks (${[...throughWho].join(', ')}) of somebody inside a slab, trainer shove ok ${trainerOk}; ` + `floes: ${floes.length} placed (large ${large}, near crew ${nearCrew}, ${FESTIVAL.FLOE.MIN_GAP_M} m apart ${apart}, in bounds ${inBounds}), ${rests} haul-outs, ${seated} seated ticks, ${badAir} stray surfacer ticks vs ${ctrlAir} without floes, in 7 min`);
  else ok(`floes: two large solid slabs (r ${floes.map((f) => f.r.toFixed(1)).join(' / ')} m) near the crew, ${rests} haul-outs in 7 min, ${(seated / 20).toFixed(0)} s seated on a deck, surfacers ${badAir} vs ${ctrlAir} ticks without floes, nobody ever inside a slab, the trainer shoved round or under`);
  // sky raids on the ice: with a sitter on a slab, a diving flock member goes for it and harries it, striking every
  // STRIKE_GAP_S; once the sitter is gone every raider climbs out — nobody hangs over an empty deck
  const raidSky = new SkyLife(77); raidSky.peaceful = true;
  let sitter: { id: number; x: number; y: number; z: number }[] = [{ id: 5, x: 20, y: 0.9, z: 0 }];
  raidSky.floeSitters = () => sitter;
  let strikes = 0, harried = 0, firstStrike = -1;
  for (let i = 0; i < 60 * 240; i++) {
    raidSky.update(1 / 60, L, 0.5, 0, 0);
    if (raidSky.birds.some((b) => b.divePhase === 3)) harried++;
    for (const ev of raidSky.drainEvents()) if (ev.type === 'floeStrike') { strikes++; if (firstStrike < 0) firstStrike = i / 60; if (ev.entityId !== 5) fail(`floe raid struck entity ${ev.entityId}`); }
  }
  sitter = [];
  for (let i = 0; i < 60 * 10; i++) raidSky.update(1 / 60, L, 0.5, 0, 0);
  const stuck = raidSky.birds.filter((b) => b.divePhase === 3).length;
  if (strikes < 3 || harried < 60 * 3 || stuck > 0) fail(`floe raids: ${strikes} strikes in 4 min (first at ${firstStrike.toFixed(0)} s), ${(harried / 60).toFixed(1)} s of harrying, ${stuck} birds stuck over an empty deck`);
  else ok(`floe raids: ${strikes} strikes on the sitter in 4 min (first at ${firstStrike.toFixed(0)} s), ${(harried / 60).toFixed(0)} s of harrying, every raider climbed out once it left`);
  // the answer from the deck: a sitter pointed at a raider's stand-in (as handleFloeStrike does) casts its moves from its seat,
  // keeps its seat, and stops once the fight window closes
  const fightSky = new SkyLife(91); fightSky.peaceful = true;
  for (let i = 0; i < 60 * 8; i++) fightSky.update(1 / 60, L, 0.5, 0, 0);
  const fightEco = new Ecosystem(gen, hp); fightEco.floes = floes; fightEco.peaceful = true;
  const sc = new SkyCombat(fightSky, fightEco, combatStatsOf);
  fightEco.externalCaster = (id) => sc.shimById.get(id);
  const raider = fightSky.birds.find((b) => b.state === 'flying' && b.fade > 0.5)!;
  let casts = 0;
  const ctxAny = (fightEco as unknown as { ctx: { cast: (...a: unknown[]) => boolean } }).ctx;
  const origCast = ctxAny.cast; let castWatch = -1;
  ctxAny.cast = (...a: unknown[]) => { const r = origCast.apply(ctxAny, a); if (r && (a[0] as Entity).id === castWatch) casts++; return r; };
  let seated1: Entity | null = null, seatHeld = true, afterWindow = 0;
  for (let i = 0; i < 20 * 300 && !seated1; i++) { fightEco.update(1 / 20, pstub, 0); seated1 = fightEco.alive.find((e) => e.state === 'floeRest') ?? null; }
  if (!seated1) fail('deck fight: nobody hauled out in 5 min to stage the fight');
  else {
    // the raider hovers over the seated1; its stand-in is ordered (targetable) and mirrors it each tick
    raider.x = seated1.x; raider.z = seated1.z; raider.y = seated1.y + FESTIVAL.RAID.HOVER_M; raider.state = 'diving'; raider.divePhase = 3; raider.raidId = seated1.id; raider.raidT = 30;
    const shim = sc.orderShim(raider, FESTIVAL.RAID.FIGHT_S + 2);
    seated1.retaliateTarget = shim.id; seated1.t2 = seated1.stateT + FESTIVAL.RAID.FIGHT_S;
    castWatch = seated1.id;
    for (let i = 0; i < 20 * 12; i++) {
      raider.x = seated1.x; raider.z = seated1.z; raider.y = seated1.y + FESTIVAL.RAID.HOVER_M; raider.raidT = 30; raider.stateT = 0;
      sc.update(1 / 20, pstub, i / 20);
      fightEco.update(1 / 20, pstub, 0);
      if (seated1.state !== 'floeRest') seatHeld = false;
      if (i > 20 * (FESTIVAL.RAID.FIGHT_S + 2.5)) { const c = casts; fightEco.update(0, pstub, 0); afterWindow += casts - c; }
    }
    if (casts < 2 || casts > 6 || !seatHeld || afterWindow > 0 || seated1.retaliateTarget !== -1) fail(`deck fight: ${casts} casts at the raider's stand-in, seat held ${seatHeld}, ${afterWindow} casts after the window, target ${seated1.retaliateTarget}`);
    else ok(`deck fight: the ${seated1.species.id} cast ${casts} moves at the raider from its seat in ${FESTIVAL.RAID.FIGHT_S} s, kept its seat, and stood down once the window closed`);
  }
}

// ---- Attract mode: the menu's cinematic lap is smooth, grounded, and shows reef AND sky ----
{
  const { buildDemoPath, demoPose, buildArcLUT, arcT } = await import('@/engine/sim/demoPath');
  const { DEMO, DEMO_LEVEL } = await import('@/data/demo');
  const { floorY } = await import('@/engine/world/terrain');
  for (const seed of [11, 77, 1234]) {
    const gen = generateEcosystem(DEMO_LEVEL, seed);
    const path = buildDemoPath(gen);
    const lut = buildArcLUT(path);
    const loopS = Math.max(DEMO.MIN_LOOP_S, Math.min(DEMO.MAX_LOOP_S, lut[lut.length - 1] / DEMO.CRUISE));
    const N = 600;
    let minY = Infinity, maxY = -Infinity, maxSpeed = 0, clip = 0, bad = 0;
    let prev = { ...demoPose(path, arcT(lut, 0)) };
    const first = { ...prev };
    for (let i = 1; i <= N; i++) {
      const po = demoPose(path, arcT(lut, (i % N) / N));
      if (![po.x, po.y, po.z, po.yaw, po.pitch].every(Number.isFinite)) bad++;
      minY = Math.min(minY, po.y); maxY = Math.max(maxY, po.y);
      if (po.y < 0 && po.y < floorY(po.x, po.z) + 1.2) clip++;
      maxSpeed = Math.max(maxSpeed, Math.hypot(po.x - prev.x, po.y - prev.y, po.z - prev.z) / (loopS / N));
      prev = { ...po };
    }
    const seam = Math.hypot(prev.x - first.x, prev.y - first.y, prev.z - first.z);
    // arc-length pacing: never faster than cruise + the clamps' vertical adjustments
    if (bad || clip || seam > 0.5 || maxSpeed > DEMO.CRUISE * 1.5 || minY > -8 || maxY < 1) {
      fail(`demo seed ${seed}: path broken (NaN ${bad}, floor clips ${clip}, seam ${seam.toFixed(2)}m, vmax ${maxSpeed.toFixed(2)}, y ${minY.toFixed(1)}..${maxY.toFixed(1)})`);
    } else {
      ok(`demo seed ${seed}: ${loopS.toFixed(0)}s lap at <= ${maxSpeed.toFixed(1)} m/s, reef ${minY.toFixed(0)}m to surface ${maxY.toFixed(1)}m, closed loop`);
    }
  }
  // the showcase cast: a packed reef the camera can't look away from, still cheap per frame
  {
    const gen = generateEcosystem(DEMO_LEVEL, 42);
    const eco = new Ecosystem(gen, hp);
    const n0 = eco.alive.length;
    const preds = eco.alive.filter((e) => e.behavior === 'predator').length;
    const pstub = { x: gen.playerStart.x, y: gen.playerStart.y, z: gen.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0.4, lureActive: false };
    // run 3 demo minutes with the menu's hunt haste, counting completed hunts
    const haste = (DEMO.HUNT_HASTE - 1) / 60;
    let hunts = 0;
    const t0 = performance.now();
    for (let i = 0; i < 60 * 180; i++) {
      for (const e of eco.alive) if (e.huntCooldown > 3 && (e.behavior === 'predator' || e.species.secondary.includes('predator'))) e.huntCooldown -= haste;
      eco.update(1 / 60, pstub, 0);
      for (const ev of eco.drainEvents()) if (ev.type === 'huntEnd') hunts++;
    }
    const msPerStep = (performance.now() - t0) / (60 * 180);
    const alive = eco.alive.filter((e) => e.state !== 'ko' && e.state !== 'removed').length;
    if (n0 >= 80 && preds >= 6 && hunts >= 15 && alive >= 60 && msPerStep < 0.35) {
      ok(`demo cast: ${n0} Pokémon, ${preds} predators, ${hunts} hunts in 3 demo minutes, ${alive} still alive (reinforced), ${msPerStep.toFixed(3)} ms/step`);
    } else {
      fail(`demo cast wrong (${n0} entities, ${preds} predators, ${hunts} hunts, ${alive} alive, ${msPerStep.toFixed(3)} ms/step)`);
    }
  }
}

// ---- Auto ball selection: right tier for the target, Master Balls stay precious ----
{
  const { pickBall, idealBall } = await import('@/engine/sim/autoBall');
  const sp = (over: Record<string, unknown>) => ({ rarity: 'common', stage: 0, skyOnly: false, ...over }) as any;
  const skyLegend = sp({ skyOnly: true, rarity: 'legendary' });
  const rare = sp({ rarity: 'rare' });
  const stage1 = sp({ stage: 1 });
  const full = { pokeball: 8, greatball: 4, ultraball: 3, masterball: 2 };
  const cases: [string, any, Record<string, number>, string][] = [
    ['no target → pokeball', null, full, 'pokeball'],
    ['sky legendary → masterball', skyLegend, full, 'masterball'],
    ['sky legendary, masters gone → walks DOWN to ultra', skyLegend, { ...full, masterball: 0 }, 'ultraball'],
    ['rare → ultraball', rare, full, 'ultraball'],
    ['rare, ultras gone → SKIPS master, walks down to great', rare, { ...full, ultraball: 0 }, 'greatball'],
    ['stage1 → greatball', stage1, full, 'greatball'],
    ['common, pokeballs gone → walks UP to great', sp({}), { ...full, pokeball: 0 }, 'greatball'],
    ['only masters left → last resort master', sp({}), { pokeball: 0, greatball: 0, ultraball: 0, masterball: 1 }, 'masterball'],
  ];
  let bad = 0;
  for (const [label, species, inv, want] of cases) {
    const got = pickBall(species, inv as any);
    if (got !== want) { bad++; fail(`autoBall: ${label} — got ${got}, wanted ${want}`); }
  }
  if (idealBall(sp({ stage: 2 })) !== 'ultraball') { bad++; fail('autoBall: stage2 ideal should be ultraball'); }
  if (!bad) ok(`autoBall: all ${cases.length + 1} pick cases correct (legendary→master, stock-walk skips master, null→poke)`);
}

// ---- First-run tutorial: full walk, both sky fallbacks, water-catch emphasis ----
{
  const { createTutorial, advanceTutorial } = await import('@/engine/sim/tutorial');
  const { TUTORIAL } = await import('@/data/tutorial');
  const base = { moved: 0, wildNearDist: Infinity, playerY: -20, pitch: 0, skyBirdNear: false, threwWater: false, threwSky: false, caughtWater: 0, caughtSky: 0 };
  const run = (t: any, o: object, frames = 1) => { for (let i = 0; i < frames; i++) advanceTutorial(t, { ...base, ...o } as any, 1 / 30); };
  // happy path — the emphasis: TWO water catches before the sky is even mentioned
  const t = createTutorial();
  const got: string[] = [];
  run(t, { moved: 0.3 }, 40); got.push(t.step);                       // 12m swum
  run(t, { wildNearDist: 8 }); got.push(t.step);                      // wild spotted
  run(t, { threwWater: true }); got.push(t.step);                     // first throw
  run(t, { caughtWater: 1 }); got.push(t.step);                       // 1/2 — still catching
  run(t, { caughtWater: 1 }); got.push(t.step);                       // 2/2
  run(t, { playerY: -1 }); got.push(t.step);                          // surfaced
  run(t, { skyBirdNear: true, pitch: 0.4 }, 60); got.push(t.step);    // 2s of sky-watching
  run(t, { threwSky: true }); got.push(t.step);                       // the discovery throw
  const want = ['spotWater', 'throwWater', 'catchWater', 'catchWater', 'surface', 'spotSky', 'skyThrow', 'done'];
  if (got.join() === want.join()) ok(`tutorial: happy path walks all 8 transitions (${TUTORIAL.CATCH_COUNT} water catches required)`);
  else fail(`tutorial: happy path broke — ${got.join(' → ')}`);
  // fallbacks: an empty sky and an ignored optional throw both advance on their own
  const t2 = createTutorial(); t2.step = 'spotSky';
  run(t2, {}, Math.ceil((TUTORIAL.SKY_TIMEOUT + 1) * 30));
  const afterEmptySky = t2.step;
  run(t2, {}, Math.ceil((TUTORIAL.SKY_THROW_TIMEOUT + 1) * 30));
  if (afterEmptySky === 'skyThrow' && t2.step === 'done') ok(`tutorial: empty-sky (${TUTORIAL.SKY_TIMEOUT}s) and optional-throw (${TUTORIAL.SKY_THROW_TIMEOUT}s) fallbacks advance`);
  else fail(`tutorial: fallbacks broken (${afterEmptySky}, then ${t2.step})`);
  // overachiever: catches before/at the throw step count — never nag a player who already caught
  const t3 = createTutorial(); t3.step = 'throwWater';
  run(t3, { caughtWater: 2 });
  if (t3.step === 'surface') ok('tutorial: early catches skip straight past catchWater');
  else fail(`tutorial: early catches mishandled (${t3.step})`);
}

// ---- FEED: calm groups graze; threats cancel instantly; feeding fish are easier to catch ----
{
  const { GAME } = await import('@/data/gameConfig');
  const { catchProbability } = await import('@/engine/sim/catching');
  const gen = generateEcosystem(getLevel(1), 11);
  const eco = new Ecosystem(gen, hp);
  const p = { x: 200, y: -14, z: 200, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false }; // far away: calm reef
  // windows are counted PER GROUP: with ~120 wilds some group is nearly always grazing, so a global
  // "nobody → somebody feeding" edge saturates at 1 (it did when the ambient extras landed)
  let feedTicks = 0, feedWindows = 0;
  const feedOpen = new Map<number, boolean>();
  let speedSumFeed = 0, nFeed = 0, speedSumSwim = 0, nSwim = 0;
  let bandViolations = 0;
  let passiveRise = -999; // highest a passive group's anchor climbs during its feed windows
  let feederRise = -999;  // highest an actual FEEDING MEMBER gets (the thing the player sees)
  let chatter = 0;        // feeding cries emitted
  let schoolFloorMin = 999; // closest a feeding school member presses to the sand
  for (let i = 0; i < 240 * 60; i++) {
    eco.update(1 / 60, p, 0);
    for (const ev of eco.drainEvents()) if ((ev as any).type === 'feedChatter') chatter++;
    if (i % 30 !== 0) continue;
    for (const gr of eco.groups) {
      if (gr.feedUntil > eco.time && gr.kind !== 'school' && gr.kind !== 'ambientSchool') {
        passiveRise = Math.max(passiveRise, gr.anchor.y);
        for (const id of gr.memberIds) { const m = eco.byId.get(id); if (m?.state === 'feed') feederRise = Math.max(feederRise, m.y); }
      }
    }
    const feeding = eco.alive.some((e) => e.state === 'feed');
    if (feeding) feedTicks++;
    for (const gr of eco.groups) { const open = gr.feedUntil > eco.time; if (open && !feedOpen.get(gr.id)) feedWindows++; feedOpen.set(gr.id, open); }
    for (const e of eco.alive) {
      const sp2 = Math.hypot(e.vx, e.vy, e.vz);
      if (e.state === 'feed') {
        // crawl is judged AT THE TABLE; the descent is a deliberate 1.3x hustle
        const grp = eco.groups.find((gr) => gr.id === e.groupId);
        const atTable = grp ? Math.abs(e.y - grp.anchor.y) < 2.2 : false;
        if (e.behavior === 'schooling' && atTable) { speedSumFeed += sp2 / Math.max(0.1, e.species.speed); nFeed++; }
        if (e.y > -0.6) bandViolations++; // the integrate ceiling clamps feeders at -0.8; anything above it is a real escape
        if (e.behavior === 'schooling') schoolFloorMin = Math.min(schoolFloorMin, e.y - floorY(e.x, e.z));
      } else if (e.state === 'school' || e.state === 'drift') { speedSumSwim += sp2 / Math.max(0.1, e.species.speed); nSwim++; }
    }
  }
  if (feedWindows >= 8) ok(`feed: ${feedWindows} group grazing windows over 4 calm minutes (${feedTicks} sampled ticks)`);
  else fail(`feed: only ${feedWindows} windows in 4 minutes`);
  const avgFeed = speedSumFeed / Math.max(1, nFeed), avgSwim = speedSumSwim / Math.max(1, nSwim);
  // schools crawl while pecking; drifters deliberately stay lively (the happy surface swirl)
  if (avgFeed < avgSwim * 0.75) ok(`feed: pecking schools crawl at ${avgFeed.toFixed(2)}x vs swim ${avgSwim.toFixed(2)}x species speed`);
  else fail(`feed: pecking schools not slower (feed ${avgFeed.toFixed(2)} vs swim ${avgSwim.toFixed(2)})`);
  if (bandViolations === 0) ok('feed: grazing stays inside depth bands'); else fail(`feed: ${bandViolations} depth-band violations`);
  // the group must ARRIVE at the table: drifter anchors reach the actual waterline
  if (passiveRise > -2.0) ok(`feed: drifter anchors reach the waterline (peak ${passiveRise.toFixed(1)}m)`);
  else fail(`feed: drifter anchors never reached the surface (peak ${passiveRise.toFixed(1)}m)`);
  if (feederRise > -3.2) ok(`feed: feeding MEMBERS visibly sip at the surface (member peak ${feederRise.toFixed(1)}m)`);
  else fail(`feed: members lag below the surface (peak ${feederRise.toFixed(1)}m) — travel eats the window`);
  if (schoolFloorMin < 1.6) ok(`feed: schools press down onto the sand (closest ${schoolFloorMin.toFixed(2)}m off the floor)`);
  else fail(`feed: schools hover too high while grazing (${schoolFloorMin.toFixed(2)}m off the floor)`);
  if (chatter >= 6) ok(`feed: grazing chatter cries emitted (${chatter} over 4 minutes)`);
  else fail(`feed: too little grazing chatter (${chatter})`);

  // threat preemption: force a window, then alarm the group — every feeder must scatter on the next think
  const g = eco.groups.find((gr) => gr.memberIds.length >= 3 && gr.followId < 0)!;
  // banish real predators so nothing cancels the forced window before we alarm it ourselves
  for (const e2 of eco.alive) if (e2.behavior === 'predator') { e2.x = 120; e2.z = 120; e2.targetId = -1; }
  g.alarm = 0; g.threatId = -1; g.feedUntil = eco.time + 10; g.nextAnchorChange = eco.time + 10;
  let feedersBefore = 0;
  for (let i = 0; i < 180; i++) {
    eco.update(1 / 60, p, 0); eco.drainEvents();
    g.alarm = 0; g.feedUntil = Math.max(g.feedUntil, eco.time + 5); // hold the window open against stray alarms
    feedersBefore = Math.max(feedersBefore, g.memberIds.filter((id) => eco.byId.get(id)?.state === 'feed').length);
  }
  g.alarm = 1; g.threatId = -2; // player as stand-in threat
  for (let i = 0; i < 90; i++) { eco.update(1 / 60, p, 0); eco.drainEvents(); }
  const stillFeeding = g.memberIds.filter((id) => eco.byId.get(id)?.state === 'feed').length;
  const scattered = g.memberIds.filter((id) => eco.byId.get(id)?.state === 'scatter').length;
  if (feedersBefore > 0 && stillFeeding === 0 && g.feedUntil === 0) ok(`feed: alarm preempts grazing instantly (${feedersBefore} feeders -> ${scattered} scattered)`);
  else fail(`feed: preemption broken (before=${feedersBefore} still=${stillFeeding} feedUntil=${g.feedUntil})`);

  // catch bonus: exactly FEED_CATCH_MULT, inside the clamp
  const target = eco.byId.get(g.memberIds[0])!;
  target.state = 'school';
  const pSwimState = catchProbability(target, 'pokeball');
  target.state = 'feed';
  const pFeedState = catchProbability(target, 'pokeball');
  const expected = Math.min(GAME.CATCH_MAX, pSwimState * GAME.FEED_CATCH_MULT);
  if (Math.abs(pFeedState - expected) < 1e-9) ok(`feed: catch bonus exact (${(pSwimState * 100).toFixed(1)}% -> ${(pFeedState * 100).toFixed(1)}%)`);
  else fail(`feed: catch bonus wrong (${pFeedState} vs ${expected})`);
}

// ---- Guardian aggression + group revenge (synthetic scenario) ----
{
  const gen = generateEcosystem(getLevel(1), 42);
  const eco = new Ecosystem(gen, hp);
  const p = { x: 0, y: -200, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false }; // player far away
  let guardianCasts = 0, revenges = 0, predDamage = 0;
  const predIds = new Set(eco.alive.filter((e) => e.behavior === 'predator').map((e) => e.id));
  const step = (sec: number) => {
    for (let i = 0; i < sec * 60; i++) {
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'cast') { const c = eco.byId.get(ev.casterId); if (c?.role === 'guardian') guardianCasts++; }
        if (ev.type === 'revenge') revenges++;
        if (ev.type === 'hit' && predIds.has(ev.entityId)) predDamage += ev.damage;
        if (ev.type === 'respawn') { for (const e2 of eco.alive) if (e2.behavior === 'predator') predIds.add(e2.id); }
      }
    }
  };
  const g = eco.groups.find((x) => x.kind === 'school' && x.guardianId >= 0)!;
  const guardian = eco.byId.get(g.guardianId)!;
  // Park a living predator on the school and let it hunt repeatedly
  const harass = () => {
    const m = eco.byId.get(g.memberIds[0]);
    if (!m) return null;
    // a roaming predator that actually preys on this school — guardian-role predators (Jellicent & co.) mind their own flock
    const pred = eco.alive.find((e) => e.behavior === 'predator' && e.role !== 'guardian' && e.species.prey?.includes(m.species.id))
      ?? eco.alive.find((e) => e.behavior === 'predator' && e.role !== 'guardian');
    if (!pred) return null;
    predIds.add(pred.id);
    pred.x = m.x + 4; pred.y = m.y; pred.z = m.z; pred.home.x = m.x; pred.home.z = m.z;
    pred.huntCooldown = 0; pred.state = 'patrol'; pred.hp = pred.maxHp;
    // keep the school alive through repeated hunts — timid species (Wishiwashi…) die too fast to avenge otherwise
    for (const id of g.memberIds) { const mm = eco.byId.get(id); if (mm) mm.hp = mm.maxHp; }
    return pred;
  };
  eco.update(1 / 60, p, 0);
  harass(); step(20); harass(); step(20);
  if (guardianCasts > 0) ok(`guardian cast ${guardianCasts} moves defending its school`); else fail('guardian never cast while intercepting');
  // Remove the guardian → group avenges (a predator-typed guardian such as Poliwrath can fall to the harasser
  // and be replaced by a reinforcement in the meantime — capture whoever guards the school now)
  eco.capture(eco.byId.get(g.guardianId) ?? guardian); step(1);
  if (g.avenging) ok('group entered avenging state after losing its guardian'); else fail('group not avenging after guardian capture');
  predDamage = 0; revenges = 0;
  for (let round = 0; round < 10 && revenges === 0; round++) {
    const pred = harass();
    if (!pred) { step(30); continue; }
    // Force one clean strike on a member — the trigger under test is the school's coordinated revenge.
    // (Left to the AI, a big alarmed school suppresses a lone harasser before it ever lands a bite,
    // which is emergent group defense working — but not what this scenario measures.)
    const m = eco.byId.get(g.memberIds[0]);
    if (m) { pred.x = m.x + 1.2; pred.y = m.y; pred.z = m.z; pred.mcd = [0, 0]; pred.stunT = 0; (eco as any).moves.cast(pred, 0, { kind: 'entity', id: m.id }); }
    for (let k = 0; k < 3 && revenges === 0; k++) { step(5); pred.hp = pred.maxHp; pred.stunT = 0; }
  }
  if (revenges > 0) ok(`group revenge triggered ${revenges}×`); else fail('group revenge never triggered');
  if (predDamage > 0) ok(`avenging school dealt ${predDamage} damage to predators`); else fail('predators took no damage from the avenging school');
}

// ---- Player damage + safe respawn (step 4) ----
{
  const gen = generateEcosystem(getLevel(1), 7);
  const eco = new Ecosystem(gen, hp);
  let playerDamage = 0;
  eco.onPlayerDamage = (amount) => { playerDamage += amount; };
  const pred = eco.alive.find((e) => e.behavior === 'predator')!;
  const p = { x: pred.x + 4, y: pred.y, z: pred.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  for (let tries = 0; tries < 30 && playerDamage === 0; tries++) {
    pred.mcd = [0, 0]; pred.stunT = 0;
    eco.maybeRetaliate(pred, -2);
    for (let i = 0; i < 4 * 60; i++) { eco.update(1 / 60, p, 0); }
    eco.drainEvents();
    p.x = pred.x + 4; p.y = pred.y; p.z = pred.z;
  }
  if (playerDamage > 0) ok(`predator retaliation damaged the player (${playerDamage} total)`); else fail('predator never damaged the player');
  const spot = eco.randomSafePlayerSpot(30);
  let dMin = Infinity;
  for (const e of eco.alive) if (e.behavior === 'predator') dMin = Math.min(dMin, Math.hypot(e.x - spot.x, e.y - spot.y, e.z - spot.z));
  const inBounds = Math.hypot(spot.x, spot.z) < 150 && spot.y < -4 && spot.y > -70;
  if (inBounds) ok(`safe respawn in bounds at depth ${(-spot.y).toFixed(0)}m, nearest predator ${dMin === Infinity ? '∞' : dMin.toFixed(0)}m`); else fail(`respawn out of bounds: ${JSON.stringify(spot)}`);
  if (dMin === Infinity || dMin >= 20) ok('respawn keeps distance from predators'); else fail(`respawn too close to a predator (${dMin.toFixed(1)}m)`);
}

// ---- Companions: duel lock-in, faint window, recovery (step 5) ----
{
  const gen = generateEcosystem(getLevel(1), 99);
  const eco = new Ecosystem(gen, hp);
  const p = { x: 0, y: -14, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  const events: string[] = [];
  let autoCaughtId = -1;
  const step = (sec: number) => { for (let i = 0; i < sec * 60; i++) { eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (['duelStart', 'duelEnd', 'faint', 'autoCaught', 'recovered', 'partnerDown'].includes(ev.type)) { events.push(ev.type); if (ev.type === 'autoCaught') autoCaughtId = ev.entityId; } } };
  eco.update(1 / 60, p, 0);
  const partner = eco.addPartner('sharpedo', 0);
  if (partner.kitOverride && partner.kitOverride.length === 2) ok(`partner spawned with kit ${partner.kitOverride.join('+')}`); else fail('partner has no kit override');
  step(2);
  const dFollow = Math.hypot(partner.x - p.x, partner.z - p.z);
  if (dFollow < 8) ok(`partner follows in formation (${dFollow.toFixed(1)}m from trainer)`); else fail(`partner not following (${dFollow.toFixed(1)}m away)`);
  // Command a cast at a wild → duel → faint → recover
  const wild = eco.alive.find((e) => e.species.stage === 0 && e.role !== 'partner' && e.behavior !== 'predator' && e.groupId >= 0)!;
  // isolate the 1v1 under test: the wild's school-mates defend it (and can pull the partner into stray duels)
  const stunBystanders = () => {
    const wg = eco.groups[wild.groupId];
    if (!wg) return;
    for (const id2 of [...wg.memberIds, wg.guardianId]) {
      if (id2 === wild.id || id2 < 0) continue;
      const o = eco.byId.get(id2);
      if (o) o.stunT = 4;
    }
  };
  stunBystanders();
  wild.x = p.x + 6; wild.y = p.y; wild.z = p.z - 6;
  partner.orderTarget = wild.id; partner.orderMove = 0; partner.nextThink = eco.time;
  let guard = 0;
  while (!events.includes('autoCaught') && guard++ < 90) {
    step(1);
    if (partner.duelWith === wild.id && wild.duelWith === partner.id && !events.includes('duelStart')) fail('duel linked without event');
    if (wild.duelWith === -1 && guard % 3 === 0 && (wild.state as string) !== 'caught' && (wild.state as string) !== 'removed') {
      // duel broke (fled, regrouped, whatever the species' temperament) — re-engage.
      // A stray school defender may have hit the partner and pulled it into its own duel: break that first.
      if (partner.duelWith !== -1 && partner.duelWith !== wild.id) (eco as any).endDuel(partner, 'separated');
      stunBystanders();
      wild.hp = wild.maxHp * 0.6; wild.x = partner.x + 5; wild.y = partner.y; wild.z = partner.z;
      partner.orderTarget = wild.id; partner.orderMove = 0; partner.nextThink = eco.time;
    }
  }
  if (events.includes('duelStart')) ok('duel locked in after the first hit'); else fail('duel never started');
  if (events.includes('autoCaught')) {
    ok(`companion KO auto-caught the wild after ${guard}s of dueling`);
    step(1);
    // follow the event's entity — the partner may legitimately have KO'd a different school member
    const ce = autoCaughtId >= 0 ? eco.byId.get(autoCaughtId) : undefined;
    if (!ce || (ce.state as string) === 'caught' || (ce.state as string) === 'removed') ok('auto-caught wild removed from the reef'); else fail(`auto-caught wild still around (state ${ce.state})`);
  } else fail(`wild never auto-caught (state ${wild.state}, hp ${Math.round(wild.hp)}/${wild.maxHp})`);
  // Guardian defends its group against catch attempts
  {
    const g2 = eco.groups.find((x) => (x.kind === 'school' || x.kind === 'passive') && x.guardianId >= 0 && x.memberIds.length > 0)!;
    const member = eco.byId.get(g2.memberIds[0])!;
    const guardian2 = eco.byId.get(g2.guardianId)!;
    let defended = false;
    for (let tries = 0; tries < 12 && !defended; tries++) {
      eco.beginCaptureAttempt(member);
      for (let i = 0; i < 30; i++) { eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (ev.type === 'guardianDefends') defended = true; }
      member.state = 'school'; // release for the next try
    }
    if (defended) ok(`guardian (${guardian2.species.id}) struck back at the trainer during a catch attempt`); else fail('guardian never defended a catch attempt');
  }
  // Partner can be KO'd → partnerDown event
  eco.damageAbs(partner, 9999, eco.alive.find((e) => e.behavior === 'predator')!.id);
  step(1);
  if (events.includes('partnerDown')) ok('partner KO emits partnerDown'); else fail('partnerDown never emitted');
}

// ---- Supportive companions: Alomomola heals a hurt teammate; Cloyster shells up ----
{
  const gen = generateEcosystem(getLevel(1), 12);
  const eco = new Ecosystem(gen, hp); eco.rollKits = false; // the scenario casts a NAMED move: the fixed signature kit
  const p = { x: 0, y: -14, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  eco.update(1 / 60, p, 0);
  const healer = eco.addPartner('alomomola', 0);
  const tank = eco.addPartner('cloyster', 1);
  const hurt = () => { tank.hp = tank.maxHp * 0.3; healer.hp = healer.maxHp * 0.9; };
  hurt();
  let healed = 0, defUps = 0;
  for (let i = 0; i < 20 * 60; i++) {
    eco.update(1 / 60, p, 0);
    for (const ev of eco.drainEvents()) {
      if (ev.type === 'heal' && ev.targetId === tank.id) healed += ev.amount;
      if (ev.type === 'effect' && ev.effect === 'defUp' && ev.targetId === tank.id) defUps++;
    }
    if (i === 10 * 60) hurt(); // second wave of damage
  }
  if (healed > 0) ok(`Alomomola healed its hurt teammate for ${healed} HP (Heal Pulse)`); else fail('healer never healed the teammate');
  if (defUps > 0) ok(`Cloyster shelled up ${defUps}× while hurt (Withdraw)`); else fail('tank never used Withdraw');
}

// ---- Levels 3–4: stage-catch phase + boss waves (step 6) ----
{
  const { createMission, applyCatch, applyBossDefeat, catchPhaseDone } = await import('@/engine/sim/mission');
  for (const levelId of [3, 4]) {
    const gen = generateEcosystem(getLevel(levelId), 5);
    const eco = new Ecosystem(gen, hp);
    let mission = createMission(levelId, 5, gen.objectives);
    const sc = mission.objectives.find((o) => o.kind === 'stageCatch')!;
    const bosses = mission.objectives.filter((o) => o.kind === 'boss');
    if (sc && bosses.length === (levelId === 3 ? 2 : 3)) ok(`L${levelId}: mission = catch ${sc.required} stage-${sc.minStage}+ Pokémon + defeat ${bosses.map((b) => b.speciesId).join(' & ')}`);
    else fail(`L${levelId}: bad mission shape (${mission.objectives.map((o) => o.id).join(',')})`);
    const p = { x: 0, y: -14, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
    const step = (sec: number, sink?: (ev: any) => void) => { for (let i = 0; i < sec * 60; i++) { eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) sink?.(ev); } };
    eco.update(1 / 60, p, 0);
    // Catch phase: enough eligible wilds must exist (incl. reinforcement)
    let caught = 0, guard = 0;
    while (!catchPhaseDone(mission) && guard++ < 40) {
      const t = eco.alive.find((e) => e.role !== 'partner' && !e.isBoss && e.species.stage >= (sc.minStage ?? 1) && e.state !== 'ko' && e.state !== 'caught' && e.state !== 'captureAttempt');
      if (t) { eco.capture(t); const out = applyCatch(mission, t); if (out.counted) { mission = out.mission; caught++; } }
      step(3);
    }
    if (catchPhaseDone(mission)) ok(`L${levelId}: catch phase completable (${caught} caught, ${guard} rounds)`); else fail(`L${levelId}: catch phase stuck at ${sc.caught}/${sc.required} after ${guard} rounds`);
    // Boss wave: spawn all bosses at their sites, party fights them
    const partner1 = eco.addPartner('kingdra', 0);
    const partner2 = eco.addPartner('gyarados', 1);
    const bossEnts = (getLevel(levelId).bossPhases ?? []).flatMap((ph) => ph.bosses.map((b) => eco.spawnBoss(b, p.x + 14, p.z - 8, !!ph.shiny)));
    // mirror the session: commander duos ride together
    const wave0 = getLevel(levelId).bossPhases![0];
    if (wave0.bosses.length > 1) for (let i = 1; i < wave0.bosses.length; i++) bossEnts[i].pairBossId = bossEnts[0].id;
    const tune = bossEnts.map((b) => `${b.species.id}:${b.maxHp}hp`).join(' ');
    ok(`L${levelId}: bosses spawned (${tune})`);
    // Bosses deflect Poké Balls — even a Master Ball
    {
      const { BallSystem } = await import('@/engine/sim/balls');
      const balls = new BallSystem();
      const b0 = bossEnts[0];
      balls.throw('masterball', b0.x - b0.species.size * 0.4, b0.y, b0.z, 1, 0, 0); // point-blank: tests the deflect rule, not aim
      let deflected = false, captured = false;
      for (let i = 0; i < 120; i++) {
        balls.update(1 / 60, eco); eco.update(1 / 60, p, 0); eco.drainEvents();
        for (const ev of balls.drainEvents()) { if (ev.type === 'bossDeflect') deflected = true; if (ev.type === 'hit' && ev.entity.isBoss) captured = true; }
      }
      if (deflected && !captured && b0.state !== 'captureAttempt') ok(`L${levelId}: boss deflected a Master Ball`); else fail(`L${levelId}: boss ball interaction wrong (deflected=${deflected}, captured=${captured}, state=${b0.state})`);
    }
    let charges = 0, playerHits = 0, defeated = 0, maxPairSep = 0;
    let rounds = 0;
    while (defeated < bossEnts.length && rounds++ < 240) {
      for (const partner of [partner1, partner2]) {
        if ((partner.state as string) === 'ko' || (partner.state as string) === 'removed') { partner.hp = partner.maxHp; partner.state = 'wander'; eco.alive.includes(partner) || eco.alive.push(partner); eco.byId.set(partner.id, partner); }
        const b = bossEnts.find((x) => x.state !== 'ko' && x.state !== 'removed');
        if (!b) break;
        partner.stunT = 0; // keep the test moving; cooldowns stay honest
        const d = Math.hypot(b.x - partner.x, b.y - partner.y, b.z - partner.z);
        if (d > 12) { partner.x = b.x + 6; partner.y = b.y; partner.z = b.z; }
        eco.moves.cast(partner, 0, { kind: 'entity', id: b.id });
      }
      step(1, (ev) => {
        if (ev.type === 'bossCharge') charges++;
        if (ev.type === 'playerHit') playerHits++;
        if (ev.type === 'bossDefeated') { defeated++; const out = applyBossDefeat(mission, ev.speciesId); if (out.counted) mission = out.mission; }
      });
      if (bossEnts.length > 1 && bossEnts[1].pairBossId >= 0) {
        const a = bossEnts[0], b = bossEnts[1];
        const bothAlive = ![a.state, b.state].some((x) => x === 'ko' || x === 'removed' || x === 'caught');
        // a charge lunge (the bait's ambush included) is a designed departure of 20 m or more that ends back at the commander's
        // side a second later — the "stays together" rule is about everything else, so those frames are not sampled
        if (bothAlive && a.state !== 'charging') maxPairSep = Math.max(maxPairSep, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      }
    }
    if (defeated === bossEnts.length) ok(`L${levelId}: all bosses defeated in ~${rounds}s (charges seen: ${charges})`); else fail(`L${levelId}: bosses not defeated (${defeated}/${bossEnts.length} after ${rounds}s) — ${bossEnts.map((b) => `${b.species.id} ${Math.round(b.hp)}/${b.maxHp} ${b.state}${b.souls ? ` souls ${b.souls}` : ''}`).join(' · ')} | partners ${[partner1, partner2].map((q) => `${q.species.id} ${q.state} hp ${Math.round(q.hp)} duel ${q.duelWith}`).join(', ')}`);
    if (charges > 0) ok(`L${levelId}: bosses charged ${charges}× (stay agile!)`); else fail(`L${levelId}: bosses never charged`);
    if (bossEnts.length > 1 && bossEnts[1].pairBossId >= 0) {
      if (maxPairSep > 0 && maxPairSep < 16) ok(`L${levelId}: commander duo stayed together (max separation ${maxPairSep.toFixed(1)}m)`); else fail(`L${levelId}: duo separated (${maxPairSep.toFixed(1)}m)`);
    }
    if (mission.complete) ok(`L${levelId}: mission complete after boss defeats (${mission.caught}/${mission.total})`); else fail(`L${levelId}: mission incomplete (${mission.caught}/${mission.total})`);
  }
}

// ---- Sky World: flocks, legendaries, air-regime balls, the legendary catch cap ----
{
  const { SkyLife } = await import('@/engine/sky/SkyLife');
  const { lightingAt } = await import('@/engine/world/lighting');
  const { BallSystem } = await import('@/engine/sim/balls');
  const { catchProbabilityFor } = await import('@/engine/sim/catching');
  const { SKY } = await import('@/data/sky');

  // catch math first — the product rule: sky legendaries are NEVER certain
  const pMaster = catchProbabilityFor(SPECIES.lugia, 1, 'masterball');
  const pPoke = catchProbabilityFor(SPECIES.lugia, 1, 'pokeball');
  const pWingull = catchProbabilityFor(SPECIES.wingull, 1, 'masterball');
  if (pMaster === SKY.LEGENDARY_CATCH_CAP) ok(`sky legendary Master Ball capped at ${pMaster} (expected ~${Math.round(1 / pMaster)} balls per catch)`);
  else fail(`sky legendary Master Ball p = ${pMaster}, want ${SKY.LEGENDARY_CATCH_CAP}`);
  if (pPoke > 0.06 && pPoke < 0.12) ok(`sky legendary Poke Ball p ≈ ${(pPoke * 100).toFixed(1)}%`);
  else fail(`sky legendary Poke Ball p = ${pPoke}, want ~0.09`);
  if (pWingull === 1) ok('regular sky bird keeps Master Ball certainty');
  else fail(`wingull Master Ball p = ${pWingull}, want 1`);

  // SkyLife day → dusk → dawn cycle
  const sky = new SkyLife(1234);
  const stepSky = (t: number, seconds: number) => {
    const L = lightingAt(t);
    for (let i = 0; i < seconds * 60; i++) sky.update(1 / 60, L, t, 0, 0);
  };
  const t0 = performance.now();
  stepSky(0.4, 120); // day
  const dayMs = (performance.now() - t0) / (120 * 60);
  const flying = sky.birds.filter((b) => b.state === 'flying').length;
  const swimming = sky.birds.filter((b) => b.state === 'swimming').length;
  const nan = sky.birds.filter((b) => !isFinite(b.x) || !isFinite(b.y) || !isFinite(b.z)).length;
  const outOfBounds = sky.birds.filter((b) => b.state !== 'gone' && (Math.hypot(b.x, b.z) > SKY.EXIT_DESPAWN_R + 5 || b.y < -1 || b.y > 130)).length;
  if (nan) fail(`sky: ${nan} NaN birds`); else ok('sky: no NaN birds after 2min of day');
  if (flying >= 9) ok(`sky: ${flying} birds circling by day, ${swimming} Ducklett paddling`); else fail(`sky: only ${flying} flying by day`);
  if (outOfBounds) fail(`sky: ${outOfBounds} birds out of bounds`); else ok('sky: all birds bounded');
  if (dayMs < 0.02) ok(`sky: ${dayMs.toFixed(4)} ms/step (< 0.02 budget)`); else fail(`sky: ${dayMs.toFixed(4)} ms/step exceeds 0.02`);
  // flockmates never share a spot — at the start, through the day and on the way out at dusk (USER 2026-12-08: the
  // landing's birds flew "stuck together": every member used to spawn at one point, and a reef that opens at night
  // sent them all to the horizon from there as one stack)
  const minSep = (sl: InstanceType<typeof SkyLife>) => {
    let min = Infinity;
    const fl = sl.birds.filter((b) => b.flockId >= 0 && b.state === 'flying' && !b.legendary);
    for (let i = 0; i < fl.length; i++) for (let j = i + 1; j < fl.length; j++) {
      if (fl[i].flockId !== fl[j].flockId) continue;
      min = Math.min(min, Math.hypot(fl[i].x - fl[j].x, fl[i].y - fl[j].y, fl[i].z - fl[j].z));
    }
    return min;
  };
  const sepDay = minSep(sky);
  if (sepDay > 1.8) ok(`sky: flockmates ${sepDay.toFixed(1)} m apart at the closest by day`); else fail(`sky: flockmates only ${sepDay.toFixed(2)} m apart by day`);
  {
    const nightOpen = new SkyLife(4321); // a reef that opens in the night (the festival's landing page)
    const Ln = lightingAt(0.95);
    let minExit = Infinity;
    for (let i = 0; i < 20 * 60; i++) { nightOpen.update(1 / 60, Ln, 0.95, 0, 0); if (i % 30 === 29) minExit = Math.min(minExit, minSep(nightOpen)); }
    if (minExit > 1.8) ok(`sky: a flock leaving a night-opened reef stays ${minExit.toFixed(1)} m apart at the closest`); else fail(`sky: a night-opened reef's flock leaves stacked (${minExit.toFixed(2)} m)`);
    const show = new SkyLife(4321); show.nightFlocks = true; // the landing's showcase keeps them on the wing
    let minShow = Infinity;
    for (let i = 0; i < 60 * 60; i++) { show.update(1 / 60, Ln, 0.95, 0, 0); if (i % 60 === 59) minShow = Math.min(minShow, minSep(show)); }
    const showFlying = show.birds.filter((b) => b.flockId >= 0 && (b.state === 'flying' || b.state === 'diving')).length;
    if (showFlying >= 30 && minShow > 1.8) ok(`sky: the showcase keeps ${showFlying} flock birds circling at night, ${minShow.toFixed(1)} m apart at the closest`);
    else fail(`sky: showcase night flocks — ${showFlying} on the wing, ${minShow.toFixed(2)} m closest`);
  }
  stepSky(0.95, 180); // deep night: everyone flies home
  const atNight = sky.birds.filter((b) => (b.state === 'flying' || b.state === 'swimming') && !b.legendary).length;
  if (atNight === 0) ok('sky: flocks and Ducklett all gone by night'); else fail(`sky: ${atNight} birds still out at night`);
  stepSky(0.4, 120); // dawn: they return
  const returned = sky.birds.filter((b) => b.state === 'flying').length;
  if (returned >= 9) ok(`sky: ${returned} birds returned at dawn`); else fail(`sky: only ${returned} birds returned at dawn`);

  // forced legendary: enter → catchable pass → vanish
  sky.forceNextLegendary = 'lugia';
  let entered = false, vanished = false, minPass = Infinity, passAlt = 0;
  {
    const L = lightingAt(0.4);
    for (let i = 0; i < 320 * 60 && !vanished; i++) { // roll (≤40s) + three slow passes (~200s), after whatever is already crossing
      sky.update(1 / 60, L, 0.4, 0, 0);
      for (const ev of sky.drainEvents()) {
        // a natural roll may already have a legendary crossing (bigger flocks draw the rng differently):
        // only the forced Lugia counts, whatever else is in the sky when it is forced
        if (ev.type === 'legendaryEnter' && ev.speciesId === 'lugia') entered = true;
        if (ev.type === 'legendaryVanish' && ev.speciesId === 'lugia') vanished = true;
      }
      if (sky.legendaryIdx >= 0 && sky.birds[sky.legendaryIdx].speciesId === 'lugia') {
        const b = sky.birds[sky.legendaryIdx];
        const d = Math.hypot(b.x, b.z);
        if (d < minPass) { minPass = d; passAlt = b.y; }
      }
    }
  }
  if (entered && vanished) ok(`sky: forced Lugia completed enter→vanish (closest pass ${minPass.toFixed(0)}m at alt ${passAlt.toFixed(0)}m)`);
  else fail(`sky: legendary lifecycle incomplete (entered=${entered} vanished=${vanished})`);
  if (minPass < SKY.LEGENDARY_PASS_OFFSET[1] + 12 && passAlt < SKY.LEGENDARY_ALT[1] + 8) ok('sky: legendary dipped into throwing range');
  else fail(`sky: pass unreachable (${minPass.toFixed(0)}m at alt ${passAlt.toFixed(0)}m)`);

  // air-regime ball: up, out of the water, arc, splash back — never an instant surface miss
  {
    const gen = generateEcosystem(getLevel(1), 7);
    const eco = new Ecosystem(gen, hp);
    const balls = new BallSystem();
    balls.throw('pokeball', 0, -0.5, 0, 0.25, 0.95, 0);
    let exited = false, reentered = false, missBeforeExit = false, maxY = -Infinity;
    for (let i = 0; i < 12 * 60 && balls.balls.length; i++) {
      balls.update(1 / 60, eco, null);
      maxY = Math.max(maxY, balls.balls[0]?.y ?? maxY);
      for (const ev of balls.drainEvents()) {
        if (ev.type === 'splash') { if (!ev.entering) exited = true; else reentered = true; }
        if (ev.type === 'miss' && !exited) missBeforeExit = true;
      }
    }
    if (exited && reentered && !missBeforeExit) ok(`sky: ball arced through air (apex ${maxY.toFixed(1)}m) and splashed back`);
    else fail(`sky: ball arc broken (exited=${exited} reentered=${reentered} missBeforeExit=${missBeforeExit} apex=${maxY.toFixed(1)})`);
    // a straight-up throw must reach the HIGHEST legendary body center, or throws "bounce off"
    const balls2 = new BallSystem();
    balls2.throw('pokeball', 0, 0.2, 0, 0, 1, 0);
    let apex = 0;
    for (let i = 0; i < 12 * 60 && balls2.balls.length; i++) { balls2.update(1 / 60, eco, null); apex = Math.max(apex, balls2.balls[0]?.y ?? 0); }
    let needed = 0;
    for (const id of ['articuno', 'lugia', 'hooh', 'yveltal']) {
      needed = Math.max(needed, SKY.LEGENDARY_ALT[1] + SPECIES[id].size * (SKY.LEGENDARY_RENDER_SCALE[id] ?? 8) * 0.45);
    }
    if (apex > needed + 2) ok(`sky: straight-up apex ${apex.toFixed(0)}m clears the highest legendary body center (${needed.toFixed(0)}m)`);
    else fail(`sky: apex ${apex.toFixed(0)}m cannot reach legendary center at ${needed.toFixed(0)}m — balls will bounce off`);
  }

  // full capture: Master Ball dropped onto a paddling Ducklett → skyHit → 3 shakes → skyCaught
  {
    const sky2 = new SkyLife(99);
    const L = lightingAt(0.4);
    for (let i = 0; i < 10 * 60; i++) sky2.update(1 / 60, L, 0.4, 0, 0); // let fades settle
    const bird = sky2.birds.find((b) => b.state === 'swimming' && b.speciesId === 'ducklett' && b.fade > 0.9);
    if (!bird) fail('sky: no ducklett to test capture on');
    else {
      const gen = generateEcosystem(getLevel(1), 8);
      const eco = new Ecosystem(gen, hp);
      const balls = new BallSystem();
      let hit = false, caught = false;
      for (let i = 0; i < 30 * 60 && !caught; i++) {
        if (!hit && balls.balls.length === 0) balls.throw('masterball', bird.x, bird.y + 2.5, bird.z, 0, -1, 0, 14);
        sky2.update(1 / 60, L, 0.4, 0, 0);
        balls.update(1 / 60, eco, sky2);
        for (const ev of balls.drainEvents()) {
          if (ev.type === 'skyHit') hit = true;
          if (ev.type === 'skyCaught') caught = true;
          if (ev.type === 'skyEscaped') fail('sky: Master Ball escaped a wingull?!');
        }
      }
      if (hit && caught) ok('sky: ball→bird capture pipeline (skyHit → shakes at the waterline → skyCaught)');
      else fail(`sky: capture pipeline broken (hit=${hit} caught=${caught})`);
      const b2 = sky2.birds.find((b) => b.id === bird.id)!;
      if (b2.state === 'caught' || b2.state === 'gone') ok('sky: caught bird retired from the pool');
      else fail(`sky: caught bird still ${b2.state}`);
    }
  }

  // legendary catch-fail escalation — EVERY sky legendary, at its native time of day:
  // escapes 1-2 resume a catchable pass, the 3rd failed ball triggers a rampage
  for (const [legId, t] of [['articuno', 0.4], ['lugia', 0.4], ['hooh', 0.72], ['yveltal', 0.95]] as [string, number][]) {
    const skyR = new SkyLife(21, (sid) => normalizeHp(SPECIES[sid].fallbackStats));
    const L = lightingAt(t);
    skyR.forceNextLegendary = legId;
    for (let i = 0; i < 60 * 45; i++) skyR.update(1 / 60, L, t, 0, 0); // roll + fly in
    const leg = skyR.birds[skyR.legendaryIdx];
    if (!leg || leg.speciesId !== legId) { fail(`sky: ${legId} never spawned for the rampage test`); continue; }
    // fails #1 and #2: the legendary must RESUME FLIGHT each time, not freeze in place
    let resumed = true, movedMin = Infinity;
    for (let k = 0; k < 2; k++) {
      skyR.beginCapture(leg.id);
      skyR.resolveCapture(leg.id, false);
      const x0 = leg.x, z0 = leg.z;
      for (let i = 0; i < 60 * 4; i++) skyR.update(1 / 60, L, t, 0, 0);
      const moved = Math.hypot(leg.x - x0, leg.z - z0);
      movedMin = Math.min(movedMin, moved);
      if (leg.state !== 'flying' || moved < 5) resumed = false;
    }
    if (resumed) ok(`sky: ${legId} resumes flight after fails 1-2 (min moved ${movedMin.toFixed(0)}m — no freezing)`);
    else fail(`sky: ${legId} stuck after a failed catch (state=${leg.state} moved=${movedMin.toFixed(1)}m)`);
    // fail #3 → rampage → blasts → spent → vanish
    skyR.beginCapture(leg.id); skyR.resolveCapture(leg.id, false);
    let sawRampage = false, blasts = 0, vanished2 = false;
    for (let i = 0; i < 60 * 240 && !vanished2; i++) {
      skyR.update(1 / 60, L, t, 0, 0);
      for (const ev of skyR.drainEvents()) {
        if (ev.type === 'legendaryRampage') sawRampage = true;
        if (ev.type === 'legendaryBlast') blasts++;
        if (ev.type === 'legendaryVanish') vanished2 = true;
      }
    }
    if (sawRampage && blasts >= 5 && vanished2) ok(`sky: ${legId} rampages on the 3rd fail (${blasts} blasts) then vanishes`);
    else fail(`sky: ${legId} escalation broken (rampage=${sawRampage} blasts=${blasts} vanished=${vanished2})`);
  }

  // heal on a rival deducts, heal on an ally mends
  {
    const gen2 = generateEcosystem(getLevel(1), 9);
    const eco2 = new Ecosystem(gen2, hp);
    const a = eco2.alive[0];
    const rival = eco2.alive.find((e) => e.groupId !== a.groupId || e.groupId < 0)!;
    const mate = eco2.alive.find((e) => e !== a && e.groupId >= 0 && e.groupId === a.groupId);
    a.kitOverride = ['healPulse', 'healPulse'];
    const p2 = { x: 500, y: -14, z: 500, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
    // rival: the Alomomola bug — heal pulse must DEDUCT 25%, never boost
    rival.hp = rival.maxHp;
    rival.x = a.x + 3; rival.y = a.y; rival.z = a.z; // in range
    a.mcd[0] = 0;
    eco2.moves.cast(a, 0, { kind: 'entity', id: rival.id });
    for (let i = 0; i < 60; i++) { eco2.update(1 / 60, p2, 0); eco2.drainEvents(); }
    const cut = Math.round(rival.maxHp * 0.25);
    if (rival.hp <= rival.maxHp - cut + 1 && rival.hp < rival.maxHp) ok(`heal pulse on a RIVAL deducts 25% (${rival.maxHp} -> ${rival.hp})`);
    else fail(`heal pulse on a rival did not deduct (hp=${rival.hp}/${rival.maxHp})`);
    // ally: still mends
    if (mate) {
      mate.hp = Math.max(1, Math.round(mate.maxHp * 0.4));
      mate.x = a.x + 3; mate.y = a.y; mate.z = a.z;
      a.mcd[0] = 0;
      const before = mate.hp;
      eco2.moves.cast(a, 0, { kind: 'entity', id: mate.id });
      for (let i = 0; i < 60; i++) { eco2.update(1 / 60, p2, 0); eco2.drainEvents(); }
      if (mate.hp > before) ok(`heal pulse on an ALLY mends (${before} -> ${mate.hp}/${mate.maxHp})`);
      else fail(`heal pulse stopped healing allies (${before} -> ${mate.hp})`);
    }
  }

  // companion surface combat: real HP from the injected source, damage → skyKo → retirement
  {
    const sky3 = new SkyLife(7, (sid) => normalizeHp(SPECIES[sid].fallbackStats));
    const L = lightingAt(0.4);
    for (let i = 0; i < 5 * 60; i++) sky3.update(1 / 60, L, 0.4, 0, 0);
    const bird = sky3.birds.find((b) => b.state === 'flying' && b.fade > 0.9)!;
    const expect = normalizeHp(SPECIES[bird.speciesId].fallbackStats);
    if (bird.maxHp === expect && bird.hp === expect) ok(`sky: birds carry real HP (${bird.speciesId} ${bird.maxHp})`);
    else fail(`sky: bird HP wrong (${bird.hp}/${bird.maxHp}, want ${expect})`);
    let koEvents = 0;
    while (bird.hp > 0) sky3.applyDamage(bird.id, 25);
    for (const ev of sky3.drainEvents()) if (ev.type === 'skyKo' && ev.birdId === bird.id) koEvents++;
    for (let i = 0; i < 90; i++) sky3.update(1 / 60, L, 0.4, 0, 0);
    if (koEvents === 1 && (bird.state === 'gone' || bird.state === 'caught')) ok('sky: companion KO fires skyKo once and retires the bird');
    else fail(`sky: KO path broken (events=${koEvents} state=${bird.state})`);
    // a bird mid-capture ignores companion damage (the ball owns the verdict)
    const b3 = sky3.birds.find((b) => b.state === 'flying' && b.fade > 0.9)!;
    b3.state = 'captured';
    const hpBefore = b3.hp;
    sky3.applyDamage(b3.id, 999);
    if (b3.hp === hpBefore) ok('sky: captured birds are immune to move damage'); else fail('sky: damage leaked into a capture attempt');
  }
}

// ---- Resume: a heart's berries carry over (no fresh batch), a raider is hittable under the swell, flyers dive ----
{
  // 1. berry snapshot round-trip: the drops still owed are exactly the ones a restored heart gets — nothing more
  const gen = generateEcosystem(getLevel(1), 31);
  const eco = new Ecosystem(gen, hp);
  const p = { x: gen.playerStart.x, y: gen.playerStart.y, z: gen.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  const world = { obstacles: eco.obstacles };
  const a = new BerrySystem('solo', new RNG(77)); a.startHeart();
  const owed = a.pending;
  for (let i = 0; i < 40 * 60; i++) a.update(1 / 60, p, world, []);
  a.inventory.oran = 2; // picked two along the way
  const landed = a.floor.length, left = a.pending;
  const snap = JSON.parse(JSON.stringify(a.snapshot()));
  const b = new BerrySystem('solo', new RNG(78)); b.restore(snap);
  let extra = 0;
  for (let i = 0; i < BERRY_RULES.SPAWN_WINDOW * 60; i++) { b.update(1 / 60, p, world, []); for (const ev of b.drainEvents()) if (ev.type === 'spawn') extra++; }
  if (b.inventory.oran === 2 && b.floor.length === landed + left && extra === left && landed + left === owed) ok(`resume: berry snapshot round-trips — bag kept, ${landed} on the sand, ${left} still owed and no more (${owed} per heart)`);
  else fail(`resume: berry snapshot broke — bag ${b.inventory.oran}, floor ${b.floor.length} (want ${landed + left}), extra drops ${extra} (want ${left})`);
  const fresh = new BerrySystem('solo', new RNG(79)); fresh.startHeart();
  if (fresh.pending >= BERRY_RULES.SPAWN_MIN && b.heartT >= 40) ok('resume: a new lifeline still rolls a fresh batch'); else fail('resume: fresh heart rolled nothing');

  // 2. a bird raiding down in the reef can be hit by a ball thrown under the water (and rolls at the raid odds)
  {
    const { SkyLife } = await import('@/engine/sky/SkyLife');
    const { lightingAt } = await import('@/engine/world/lighting');
    const { BallSystem } = await import('@/engine/sim/balls');
    const sky = new SkyLife(4242, (sid) => hp(sid));
    const L = lightingAt(0.4);
    for (let i = 0; i < 10 * 60; i++) sky.update(1 / 60, L, 0.4, 0, 0);
    const bird = sky.birds.find((x) => x.state === 'flying' && !x.legendary && !x.shiny);
    if (!bird) fail('resume: no flying bird to test the raid hit');
    else {
      bird.state = 'attacking'; bird.y = -9; bird.x = 10; bird.z = 10; bird.fade = 1;
      const cy = bird.y + bird.vis * 0.45;
      const balls = new BallSystem();
      balls.throw('pokeball', bird.x, cy, bird.z, 0, 0, 0, 0);
      balls.update(1 / 60, eco, sky);
      const evs = balls.drainEvents();
      const hit = evs.find((e) => e.type === 'skyHit');
      const pRaid = rollCatchFor(SPECIES[bird.speciesId], 'pokeball', () => 0.5, SKY.RAID.CATCH_MULT).p;
      const pGot = (balls.balls[0] as any)?._p ?? -1;
      if (hit && Math.abs(pGot - pRaid) < 1e-9) ok(`resume: a ${bird.speciesId} raiding ${-bird.y} m down takes the ball at the raid odds (p ${pRaid.toFixed(2)})`);
      else fail(`resume: underwater raider ${hit ? 'hit but rolled p=' + pGot.toFixed(2) + ' (want ' + pRaid.toFixed(2) + ')' : 'ignored the ball'}`);
    }
  }

  // 3. a sky companion dives with its trainer and hovers over the swell when the trainer surfaces
  {
    const gen3 = generateEcosystem(getLevel(3), 9);
    const eco3 = new Ecosystem(gen3, hp);
    const deep = { x: gen3.playerStart.x, y: -12, z: gen3.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
    const flyer = eco3.addPartner('swanna', 0);
    const floorAt = () => floorY(flyer.x, flyer.z);
    for (let i = 0; i < 8 * 60; i++) eco3.update(1 / 60, deep, 0);
    const yDive = flyer.y;
    const dived = yDive < -6 && yDive >= floorAt();
    const dUnder = Math.hypot(flyer.x - deep.x, flyer.z - deep.z);
    const up = { ...deep, y: -0.4 };
    for (let i = 0; i < 8 * 60; i++) eco3.update(1 / 60, up, 0);
    const hovering = flyer.y > 0.3 && flyer.y < 6;
    if (dived && dUnder < 8 && hovering) ok(`resume: a Swanna companion dives to ${yDive.toFixed(1)} m beside a trainer at −12 m (${dUnder.toFixed(1)} m off) and hovers ${flyer.y.toFixed(1)} m over the swell when the trainer surfaces`);
    else fail(`resume: sky companion — dived ${dived} (y after dive ${yDive.toFixed(1)}), ${dUnder.toFixed(1)} m off, hovering ${hovering} (y ${flyer.y.toFixed(1)})`);
  }
}

// ---- Companion levels: elite predators (2× HP/Attack/speed), bosses untouched by it, partners ride the swell ----
{
  const { COMBAT: CC, BOSS_TUNING: BT, BOSS_ATK_MULT } = await import('@/data/combatConfig');
  const gen3 = generateEcosystem(getLevel(3), 5);
  const eco3 = new Ecosystem(gen3, hp);
  const preds = eco3.alive.filter((e) => e.behavior === 'predator' && !e.isShiny);
  const shinyPreds = eco3.alive.filter((e) => e.behavior === 'predator' && e.isShiny);
  const others = eco3.alive.filter((e) => e.behavior !== 'predator');
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const okPred = preds.length > 0 && preds.every((e) => e.maxHp === Math.round(hp(e.species.id) * CC.ELITE_PREDATORS.HP) && near(e.spdBase, CC.ELITE_PREDATORS.SPEED * CC.HUNTERS.SPEED) && e.hunter && near(e.cdRate, 1 / CC.HUNTERS.COOLDOWN) && near(e.cs.atk, combatStatsOfSim(e.species.id).atk * CC.ELITE_PREDATORS.ATK));
  const okShiny = shinyPreds.every((e) => e.maxHp === Math.round(Math.round(hp(e.species.id) * CC.PREDATOR_HUNT.SHINY_MULT) * CC.ELITE_PREDATORS.HP));
  const minStage = gen3.objectives.find((o) => o.kind === 'stageCatch')?.minStage ?? 99;
  const isMission = (e: Entity) => !!e.objectiveId || e.species.stage >= minStage;
  const mission = others.filter(isMission), bystanders = others.filter((e) => !isMission(e));
  // a SHINY reef wild (REEF_SHINY, 2026-12-20) carries HP_MULT× HP on top, mission target or bystander
  const wildHp = (e: Entity) => Math.round(hp(e.species.id) * (e.isShiny ? CC.REEF_SHINY.HP_MULT : 1));
  const okMission = mission.length > 0 && mission.every((e) => e.hunter && near(e.spdBase, CC.HUNTERS.SPEED) && near(e.cdRate, 1 / CC.HUNTERS.COOLDOWN) && e.maxHp === wildHp(e));
  const okOthers = bystanders.every((e) => !e.hunter && e.spdBase === 1 && e.cdRate === 1 && e.maxHp === wildHp(e));
  if (okPred && okShiny && okMission && okOthers) ok(`L3: ${preds.length + shinyPreds.length} predators spawn elite (HP ×${CC.ELITE_PREDATORS.HP}, Atk ×${CC.ELITE_PREDATORS.ATK}, speed ×${CC.ELITE_PREDATORS.SPEED}) and, with ${mission.length} mission Pokémon, hunters (speed ×${CC.HUNTERS.SPEED}, cooldowns ×${CC.HUNTERS.COOLDOWN}); ${bystanders.length} bystanders untouched`);
  else fail(`L3: hunter/elite boost wrong (pred ${okPred}, shiny ${okShiny}, mission ${okMission}, others ${okOthers})`);
  const gen1 = generateEcosystem(getLevel(1), 5);
  const eco1 = new Ecosystem(gen1, hp);
  if (eco1.alive.every((e) => !e.hunter && e.cdRate === 1 && Math.abs(e.spdMul - (e.behavior === 'predator' ? CC.WILD_PACE.predator[1] : e.behavior === 'curious' ? CC.WILD_PACE.curious[1] : 1)) < 1e-9)) ok(`L1: no elite predators or hunters on a solo level; the reef's pace is predators ×${CC.WILD_PACE.predator[1]}, curious ×${CC.WILD_PACE.curious[1]}, everyone else ×1`); else fail('L1: elite/hunter boost leaked into a solo level, or the wild pace is off');
  const eco2 = new Ecosystem(generateEcosystem(getLevel(2), 5), hp);
  const paced = (eco: Ecosystem, g: 'predator' | 'curious', lvl: number) => eco.alive.filter((e) => e.behavior === g && e.role !== 'partner').every((e) => Math.abs(e.spdMul - (CC.WILD_PACE[g][lvl] ?? 1)) < 1e-9);
  if (paced(eco2, 'predator', 2) && paced(eco2, 'curious', 2) && eco3.alive.filter((e) => e.behavior === 'curious' && !e.hunter).every((e) => e.spdMul === 1)) ok(`L2: predators ×${CC.WILD_PACE.predator[2]}, curious ×${CC.WILD_PACE.curious[2]}; L3 curious keep ×1 (no pace dial there)`); else fail('L2/L3: wild pace wrong');
  // the chase burst: a mission Pokémon turned on the trainer surges for CHASE_SECONDS at CHASE_SPEED× with bubbles
  {
    const m0 = mission.find((e) => e.state !== 'ko');
    const pm = { x: m0!.x + 3, y: m0!.y, z: m0!.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
    eco3.update(1 / 60, pm, 0);
    m0!.state = 'retaliate'; m0!.stateT = 0; m0!.retaliateTarget = -2; m0!.nextThink = eco3.time;
    eco3.update(1 / 60, pm, 0);
    const b0 = m0!.boostT, mul0 = m0!.spdMul, wake0 = m0!.wakeT;
    for (let i = 0; i < 6 * 60; i++) eco3.update(1 / 60, pm, 0);
    if (b0 > CC.HUNTERS.CHASE_SECONDS - 0.1 && near(mul0, CC.HUNTERS.SPEED * CC.HUNTERS.CHASE_SPEED) && wake0 > 0 && m0!.boostT <= 0 && near(m0!.spdMul, m0!.spdBase)) ok(`L3: ${m0!.species.name} turned on the trainer — ${CC.HUNTERS.CHASE_SECONDS} s burst at ×${mul0.toFixed(2)} with a bubble stream, back to ×${m0!.spdMul.toFixed(2)} after`);
    else fail(`L3: chase burst wrong (boostT ${b0.toFixed(1)}, spdMul ${mul0.toFixed(2)}, wake ${wake0.toFixed(2)}, after ${m0!.boostT.toFixed(1)}/${m0!.spdMul.toFixed(2)})`);
  }
  // a boss keeps its own tuning (plus rage), never the elite multiplier on top
  const boss = eco3.spawnBoss('dondozo', gen3.playerStart.x + 10, gen3.playerStart.z, false);
  const wantHp = Math.round(hp('dondozo') * BT.dondozo.hp);
  const wantAtk = combatStatsOfSim('dondozo').atk * BT.dondozo.atk * BOSS_ATK_MULT;
  const wantDef = combatStatsOfSim('dondozo').def * BT.dondozo.def, wantSpDef = combatStatsOfSim('dondozo').spDef * BT.dondozo.spDef;
  if (boss.maxHp === wantHp && Math.abs(boss.cs.atk - wantAtk) < 1e-6 && Math.abs(boss.cs.def - wantDef) < 1e-6 && Math.abs(boss.cs.spDef - wantSpDef) < 1e-6 && boss.spdMul === 1) ok(`L3: Dondozo spawns at ${boss.maxHp} HP, Attack ×${(BT.dondozo.atk * BOSS_ATK_MULT).toFixed(2)} (tuning × rage), Defense ×${BT.dondozo.def} / Sp. Def ×${BT.dondozo.spDef}, no elite stacking`);
  else fail(`L3: boss tuning off — hp ${boss.maxHp} (want ${wantHp}), atk ${boss.cs.atk.toFixed(1)} (want ${wantAtk.toFixed(1)}), spdMul ${boss.spdMul}`);
  // an elite predator really covers ground twice as fast
  const p3 = { x: gen3.playerStart.x, y: gen3.playerStart.y, z: gen3.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  const pred = preds[0];
  pred.x = p3.x + 60; pred.y = p3.y; pred.z = p3.z; pred.vx = pred.vy = pred.vz = 0;
  let far = 0; for (let i = 0; i < 20 * 60; i++) { eco3.update(1 / 60, p3, 0); far = Math.max(far, Math.hypot(pred.vx, pred.vy, pred.vz)); }
  if (far > pred.species.burst * 1.1) ok(`L3: elite ${pred.species.name} peaked at ${far.toFixed(1)} m/s (burst ${pred.species.burst})`); else fail(`L3: elite ${pred.species.name} never exceeded ${far.toFixed(1)} m/s (burst ${pred.species.burst})`);
  // a water companion may ride the swell beside a surfaced trainer (no clamp pins it under, no drain) — on a calm
  // start clearing, so no elite pack muddies the HP reading
  const ecoCalm = new Ecosystem(gen1, hp);
  const up = { x: gen1.playerStart.x, y: -0.4, z: gen1.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  const kd = ecoCalm.addPartner('kingdra', 0);
  const hp0 = kd.hp;
  let struck = 0;
  for (let i = 0; i < 8 * 60; i++) { ecoCalm.update(1 / 60, up, 0); for (const ev of ecoCalm.drainEvents()) if (ev.type === 'hit' && ev.targetId === kd.id) struck++; }
  if (kd.y > -0.3 && (struck > 0 || kd.hp >= hp0 - 0.01)) ok(`L3: a Kingdra companion rides the swell at y ${kd.y.toFixed(2)} with the trainer up, HP intact (no open-air drain)`); else fail(`L3: surfaced companion y ${kd.y.toFixed(2)}, hp ${kd.hp.toFixed(1)} of ${hp0.toFixed(1)}, hits ${struck}`);
}

// ---- Berries: per-heart spawns, pickup, Nanab/Razz, held pinch berries ----
{
  const P = BERRY_RULES.PLACE;
  const gen = generateEcosystem(getLevel(1), 11);
  const eco = new Ecosystem(gen, hp);
  const p = { x: gen.playerStart.x, y: gen.playerStart.y, z: gen.playerStart.z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false };
  const world = { obstacles: eco.obstacles };
  // 1. twelve seeded hearts: 3–5 berries, all inside the window, on the sand, inside the reef, clear of rocks, not underfoot
  {
    let hearts = 0, berries = 0, bad: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const bs = new BerrySystem('solo', new RNG(seed));
      bs.startHeart();
      if (bs.pending < BERRY_RULES.SPAWN_MIN || bs.pending > BERRY_RULES.SPAWN_MAX) bad.push(`seed ${seed}: ${bs.pending} berries scheduled`);
      let t = 0;
      while (t < BERRY_RULES.SPAWN_WINDOW + 1) { bs.update(0.5, p, world, []); t += 0.5; }
      if (bs.pending) bad.push(`seed ${seed}: ${bs.pending} berries never landed inside ${BERRY_RULES.SPAWN_WINDOW}s`);
      for (const b of bs.floor) {
        berries++;
        const lift = b.y - floorY(b.x, b.z);
        if (Math.hypot(b.x, b.z) > P.MAX_WORLD_R + 0.01) bad.push(`seed ${seed}: berry outside the reef (${Math.hypot(b.x, b.z).toFixed(0)}m)`);
        if (lift < 0.3 || lift > 1) bad.push(`seed ${seed}: berry floating ${lift.toFixed(2)}m off the sand`);
        if (Math.hypot(b.x - p.x, b.z - p.z) < P.MIN_FROM_PLAYER - 0.01) bad.push(`seed ${seed}: berry underfoot`);
        for (const o of eco.obstacles) if (Math.hypot(b.x - o.x, b.z - o.z) < o.r) bad.push(`seed ${seed}: berry inside a ${o.kind}`);
      }
      hearts++;
    }
    if (bad.length === 0) ok(`berries: ${berries} berries over ${hearts} hearts all landed on open sand inside the reef within ${BERRY_RULES.SPAWN_WINDOW}s`);
    else fail(`berries: placement problems — ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? ` (+${bad.length - 3})` : ''}`);
    // the schedule is random per heart, not fixed: two hearts never share their timings
    const a = new BerrySystem('solo', new RNG(21)); a.startHeart();
    const b = new BerrySystem('solo', new RNG(22)); b.startHeart();
    const ta = (a as any).schedule.map((s: { at: number }) => s.at.toFixed(1)).join(','), tb = (b as any).schedule.map((s: { at: number }) => s.at.toFixed(1)).join(',');
    if (ta !== tb) ok('berries: spawn timings differ between hearts'); else fail('berries: two hearts rolled identical spawn timings');
  }
  // 2. pickup: swim onto a berry
  const bs = new BerrySystem('solo', new RNG(5));
  bs.startHeart();
  for (let i = 0; i < 260; i++) bs.update(0.5, p, world, []);
  bs.drainEvents();
  {
    const first = bs.floor[0];
    const n0 = bs.floor.length;
    const near = bs.nearest({ x: first.x + 10, y: first.y, z: first.z });
    if (near && near.id === first.id && Math.abs(near.distance - 10) < 0.01) ok('berries: pointer finds the berry inside 50 m'); else fail('berries: pointer missed a berry 10 m away');
    if (bs.nearest({ x: 400, y: first.y, z: 400 }) === null) ok('berries: pointer stays quiet beyond 50 m'); else fail('berries: pointer led to a berry over 50 m away');
    bs.update(1 / 60, { x: first.x, y: first.y + 1, z: first.z }, world, []);
    const picked = bs.drainEvents().filter((e) => e.type === 'pickup');
    if (picked.length === 1 && bs.inventory[first.id] === 1 && bs.floor.length === n0 - 1) ok(`berries: swimming onto a ${first.id} berry picks it up`); else fail(`berries: pickup failed (events ${picked.length}, bag ${bs.inventory[first.id]}, floor ${bs.floor.length}/${n0})`);
  }
  // 3. Nanab: the reef at half speed; a companion keeps its pace
  {
    const speedOf = (frames: number) => { let s = 0, n = 0; for (let i = 0; i < frames; i++) { eco.update(1 / 60, p, 0); if (i % 10 === 0) for (const e of eco.alive) if (e.role !== 'partner' && (e.state as string) !== 'rest') { s += Math.hypot(e.vx, e.vy, e.vz); n++; } } eco.drainEvents(); return s / Math.max(1, n); };
    // 10 s windows: the reef's state mix (lunges, scatters, knockbacks) shifts between windows, and the mean swims a
    // little over half because knockback and eruption shoves never scale — ~0.6 is the honest ratio, 0.66 the bar
    const base = speedOf(10 * 60);
    eco.wildSpeedMul = 0.5;
    const slowed = speedOf(10 * 60);
    eco.wildSpeedMul = 1;
    const after = speedOf(3 * 60);
    if (slowed <= base * 0.66) ok(`berries: Nanab slows the reef (mean ${base.toFixed(2)} → ${slowed.toFixed(2)} m/s)`); else fail(`berries: Nanab barely slowed the reef (${base.toFixed(2)} → ${slowed.toFixed(2)} m/s)`);
    if (after >= slowed * 1.3) ok('berries: the reef speeds back up when Nanab wears off'); else fail(`berries: reef stayed slow after Nanab (${slowed.toFixed(2)} → ${after.toFixed(2)})`);
    const partner = eco.addPartner('sharpedo', 0);
    eco.wildSpeedMul = 0.5;
    partner.x = p.x + 28; partner.y = p.y; partner.z = p.z; partner.vx = partner.vy = partner.vz = 0; partner.nextThink = eco.time;
    for (let i = 0; i < 45; i++) eco.update(1 / 60, p, 0);
    const ps = Math.hypot(partner.vx, partner.vy, partner.vz);
    eco.wildSpeedMul = 1;
    if (ps >= partner.species.burst * 0.9) ok(`berries: Nanab never slows a companion (${ps.toFixed(1)} m/s rushing back)`); else fail(`berries: Nanab slowed a companion (${ps.toFixed(1)} vs burst ${partner.species.burst})`);
    eco.removePartner(partner.id);
    eco.drainEvents();
  }
  // 4. Razz: halves the miss chance, never past a cap; the base formula is untouched
  {
    const b = boostCatch(0.4, 0.5, 0.96);
    if (Math.abs(b - 0.7) < 1e-9) ok('berries: Razz turns a 40% catch into 70% (miss chance halved)'); else fail(`berries: Razz math off (${b})`);
    if (boostCatch(1, 0.5, 0.96) === 1) ok('berries: a guaranteed Master Ball stays guaranteed under Razz'); else fail('berries: Razz dragged a Master Ball below 100%');
    const lugia = SPECIES.lugia;
    const r = rollCatchFor(lugia, 'masterball', () => 0.99, 1, 0.5);
    if (Math.abs(r.p - SKY.LEGENDARY_CATCH_CAP) < 1e-9) ok('berries: Razz cannot lift a sky legendary past its Master Ball cap'); else fail(`berries: sky legendary cap broken under Razz (${r.p})`);
    const wild = eco.alive.find((e) => e.role !== 'partner' && !e.isBoss)!;
    const p0 = catchProbability(wild, 'pokeball');
    const rr = rollCatch(wild, 'pokeball', () => 0.999, false, 0.5);
    if (Math.abs(rr.p - Math.min(0.96, 1 - (1 - p0) * 0.5)) < 1e-9 && catchProbability(wild, 'pokeball') === p0) ok('berries: reef catch rolls carry the Razz boost; catchProbability itself is unchanged'); else fail(`berries: reef Razz roll off (${p0} → ${rr.p})`);
  }
  // 5. the trainer's berries: Oran now, Sitrus/Figy held and fired at the threshold — even on the hit that would have KO'd
  {
    const t = new BerrySystem('solo', new RNG(3));
    t.startHeart();
    let trainerHp = 70;
    const ctx = { trainerHp: 0, trainerMaxHp: 100, setTrainerHp: (v: number) => { trainerHp = v; }, partners: [] as Entity[] };
    const use = (slot: number) => { ctx.trainerHp = trainerHp; return t.use(slot, ctx); };
    if (!use(2) && t.drainEvents().some((e) => e.type === 'blocked' && e.reason === 'empty')) ok('berries: an empty slot is a dud'); else fail('berries: ate a berry the trainer did not have');
    t.inventory.oran = 2; t.inventory.sitrus = 1; t.inventory.figy = 1;
    use(2);
    if (trainerHp === 100 && t.inventory.oran === 1) ok('berries: Oran heals 40 (capped at max HP)'); else fail(`berries: Oran gave ${trainerHp} HP`);
    trainerHp = 60;
    use(3);
    const armed = t.heldTrainer === 'sitrus' && t.inventory.sitrus === 0;
    const quiet = t.trainerPinch(55, 100) === 0 && t.heldTrainer === 'sitrus';
    const heal = t.trainerPinch(30, 100);
    if (armed && quiet && heal === 25 && t.heldTrainer === null) ok('berries: Sitrus arms, waits above 50%, then restores 25 HP under it'); else fail(`berries: Sitrus held path broken (armed ${armed}, quiet ${quiet}, heal ${heal})`);
    use(4);
    const saved = t.trainerPinch(0, 100);
    if (saved === 33) ok('berries: Figy fires on the hit that drops HP to 0 (+33)'); else fail(`berries: Figy did not save the trainer (${saved})`);
    // arming while already under the threshold eats it at once
    t.inventory.sitrus = 1; trainerHp = 20;
    use(3);
    if (trainerHp === 45 && t.heldTrainer === null) ok('berries: a held berry armed below its threshold fires immediately'); else fail(`berries: immediate pinch failed (hp ${trainerHp}, held ${t.heldTrainer})`);
    // swapping held berries refunds the old one
    t.inventory.sitrus = 1; t.inventory.figy = 1; trainerHp = 90;
    use(3); use(4);
    if (t.heldTrainer === 'figy' && t.inventory.sitrus === 1 && t.inventory.figy === 0) ok('berries: arming a second held berry refunds the first'); else fail(`berries: refund failed (held ${t.heldTrainer}, sitrus ${t.inventory.sitrus})`);
    t.endHeart([]);
    if (t.heldTrainer === null && t.inventory.sitrus === 0 && t.floor.length === 0 && t.pending === 0) ok('berries: a lost heart clears bag, held berries and the floor'); else fail('berries: endHeart left something behind');
    t.startHeart();
    if (t.pending >= 3) ok('berries: a new heart schedules a fresh batch'); else fail('berries: no batch after the respawn');
  }
  // 6. companions: one berry feeds both; pinch berries fire per Pokémon; Liechi/Salac buff and expire
  {
    const c = new BerrySystem('companion', new RNG(8));
    c.startHeart();
    const a = eco.addPartner('sharpedo', 0), b = eco.addPartner('alomomola', 1);
    eco.update(1 / 60, p, 0); eco.drainEvents();
    const partners = [a, b];
    const ctx = { trainerHp: 100, trainerMaxHp: 100, setTrainerHp: () => {}, partners };
    c.inventory.oran = 1; c.inventory.sitrus = 1; c.inventory.liechi = 1; c.inventory.salac = 1;
    const aHp0 = Math.round(a.maxHp * 0.25);
    const bHp0 = Math.round(b.maxHp * 0.3);
    a.hp = aHp0; b.hp = bHp0;
    c.use(0, ctx);
    // (USER RULING 2026-12-24: the companion set works in the companion's own percentages — Oran is half of ITS max HP, not the trainer's +40)
    const oranEv = c.drainEvents().filter((e) => e.type === 'apply' && e.id === 'oran');
    const aGot = a.hp - aHp0, aWant = Math.round(a.maxHp * 0.5), bGot = b.hp - bHp0, bWant = Math.round(b.maxHp * 0.5);
    // …and capped at max HP: a second one on a companion missing 10 HP gives it those 10
    c.inventory.oran = 1; b.hp = b.maxHp - 10; a.hp = aHp0 + aGot;
    c.use(0, ctx);
    const capEv = c.drainEvents().find((e) => e.type === 'apply' && e.id === 'oran' && e.targetId === b.id);
    if (aGot === aWant && bGot === bWant && bGot !== 40 && c.inventory.oran === 0 && oranEv.length === 2 && oranEv.every((e) => e.type === 'apply' && e.pct === 50) && b.hp === b.maxHp && capEv?.type === 'apply' && capEv.amount === 10)
      ok(`berries: one Oran gives each companion half of its OWN max HP back (Sharpedo +${aGot} of ${a.maxHp}, Alomomola +${bGot} of ${b.maxHp}), capped at its max`);
    else fail(`berries: team Oran off (Sharpedo +${aGot} want ${aWant}; Alomomola +${bGot} want ${bWant}; ${oranEv.length} events; cap ${b.hp}/${b.maxHp})`);
    a.hp = aHp0 + aGot;
    c.use(1, ctx);
    if (c.heldBy.get(a.id) === 'sitrus' && c.heldBy.get(b.id) === 'sitrus' && c.inventory.sitrus === 0) ok('berries: one Sitrus arms on both companions'); else fail('berries: team Sitrus did not arm both');
    c.drainEvents();
    a.hp = Math.round(a.maxHp * 0.4);
    c.update(1 / 60, p, world, partners);
    const fired = c.drainEvents().filter((e) => e.type === 'consume');
    if (fired.length === 1 && fired[0].targetId === a.id && a.hp === Math.round(a.maxHp * 0.4) + Math.round(a.maxHp * 0.25) && c.heldBy.get(b.id) === 'sitrus') ok('berries: the hurt companion eats its Sitrus; the healthy one keeps holding'); else fail(`berries: team pinch wrong (${fired.length} fired, a ${a.hp}/${a.maxHp})`);
    // Liechi: +100 % of its own Attack and Sp. Atk folded into damage, gone after the buff window
    const move = getMove('bite');
    const rand = () => 0.5;
    a.hp = a.maxHp; b.hp = b.maxHp;
    c.use(3, ctx);
    a.hp = Math.round(a.maxHp * 0.2);
    c.update(1 / 60, p, world, partners);
    const dBase = computeDamage(a.cs, b.cs, b.maxHp, move, undefined, undefined, rand);
    const dBuff = computeDamage(offenseOf(a), b.cs, b.maxHp, move, undefined, undefined, rand);
    const off = offenseOf(a), atk2 = off.atk, spAtk2 = off.spAtk;
    if (a.atkBonus === 1 && atk2 === a.cs.atk * 2 && spAtk2 === a.cs.spAtk * 2 && dBuff > dBase) ok(`berries: Liechi adds +100 % of the companion's own Attack and Sp. Atk (Sharpedo ${a.cs.atk} → ${atk2}, ${a.cs.spAtk} → ${spAtk2}; bite ${dBase} → ${dBuff})`); else fail(`berries: Liechi off (bonus ${a.atkBonus}, atk ${a.cs.atk} → ${atk2}, ${dBase} → ${dBuff})`);
    c.update(BERRY_RULES.PINCH_BUFF_SECONDS + 1, p, world, partners);
    if (a.atkBonus === 0 && c.drainEvents().some((e) => e.type === 'expire' && e.id === 'liechi')) ok(`berries: Liechi wears off after ${BERRY_RULES.PINCH_BUFF_SECONDS}s`); else fail('berries: Liechi never expired');
    // Salac: faster formation swimming, then back to normal
    a.hp = a.maxHp; b.hp = Math.round(b.maxHp * 0.2);
    c.use(4, ctx);
    const spd = b.berrySpd;
    if (spd === 1.5 && b.hp === Math.round(b.maxHp * 0.2)) ok(`berries: Salac lifts the companion's own speed by 50 % (×${spd.toFixed(2)}) without healing`); else fail(`berries: Salac off (×${spd})`);
    c.update(BERRY_RULES.PINCH_BUFF_SECONDS + 1, p, world, partners);
    if (b.berrySpd === 1) ok('berries: Salac wears off'); else fail('berries: Salac stuck on');
    // benching refunds a held berry; a KO loses it
    c.inventory.sitrus = 1; a.hp = a.maxHp; b.hp = b.maxHp;
    c.use(1, ctx);
    c.onPartnerGone(a, false);
    c.onPartnerGone(b, true);
    if (c.inventory.sitrus === 1 && c.heldBy.size === 0) ok('berries: benching refunds the held berry once; a KO drops it'); else fail(`berries: partner-gone handling off (bag ${c.inventory.sitrus}, held ${c.heldBy.size})`);
    eco.removePartner(a.id); eco.removePartner(b.id);
  }
}

// ---- Treasure chest: placement, guardians, swarm, opening, loot, launcher, laser, timer, hearts ----
{
  const { ChestSystem } = await import('@/engine/sim/chest');
  const { CHEST, LOOT_ORDER, laserFraction, laserShotsFor, restockFor, heartLives } = await import('@/data/chest');
  const { ZONES } = await import('@/engine/world/zones');
  const { COMBAT } = await import('@/data/combatConfig');
  const { GAME } = await import('@/data/gameConfig');
  const { BallSystem } = await import('@/engine/sim/balls');
  const { createMission, applyCatch } = await import('@/engine/sim/mission');
  const step = (eco: Ecosystem, p: any, secs: number, each?: () => void) => { for (let i = 0; i < Math.round(secs * 60); i++) { eco.update(1 / 60, p, 0); each?.(); } };
  const mkP = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false });

  // 1. placement over 12 seeds × L1/L2
  {
    const bad: string[] = [];
    let n = 0;
    for (const lid of [1, 2]) for (let seed = 1; seed <= 12; seed++) {
      const gen = generateEcosystem(getLevel(lid), seed);
      const c = gen.chest;
      if (!c) { bad.push(`L${lid} s${seed}: no chest`); continue; }
      n++;
      const ds = Math.hypot(c.x - gen.playerStart.x, c.z - gen.playerStart.z);
      if (ds < CHEST.MIN_FROM_START - 0.01) bad.push(`L${lid} s${seed}: chest ${ds.toFixed(1)}m from the start`);
      if (Math.hypot(c.x - ZONES.coral.cx, c.z - ZONES.coral.cz) > ZONES.coral.radius * 0.8 + 0.01) bad.push(`L${lid} s${seed}: chest outside the coral heart`);
      const lift = c.y - floorY(c.x, c.z); if (lift < 0.3 || lift > 1) bad.push(`L${lid} s${seed}: chest ${lift.toFixed(2)}m off the sand`);
      if (c.schoolGroupIdx.length !== 2) bad.push(`L${lid} s${seed}: ${c.schoolGroupIdx.length} groups around the chest`);
      for (const gi of c.schoolGroupIdx) { const g = gen.groups[gi]; const d = Math.hypot(g.anchor.x - c.x, g.anchor.z - c.z); if (d > CHEST.SCHOOL_RING[1] + 2) bad.push(`L${lid} s${seed}: group ${gi} ${d.toFixed(1)}m from the chest`); }
      const guards = gen.spawns.filter((s) => s.chestGuard);
      if (guards.length !== 2 || c.guardSpawnIdx.length !== 2) bad.push(`L${lid} s${seed}: ${guards.length} guardians`);
      for (const g of guards) {
        if (!g.shiny || g.role !== 'guardian') bad.push(`L${lid} s${seed}: ${g.speciesId} guardian not a shiny guardian`);
        const d = Math.hypot(g.pos.x - c.x, g.pos.z - c.z); if (d > CHEST.GUARD_RADIUS + 3) bad.push(`L${lid} s${seed}: ${g.speciesId} ${d.toFixed(1)}m from the chest`);
        if (Math.hypot(g.pos.x - gen.playerStart.x, g.pos.z - gen.playerStart.z) < GAME.PLAYER_START_CLEAR) bad.push(`L${lid} s${seed}: ${g.speciesId} inside the start clearing`);
      }
      if (new Set(guards.map((g) => g.speciesId)).size !== 2 || !guards.every((g) => CHEST.GUARDIANS.includes(g.speciesId))) bad.push(`L${lid} s${seed}: guardians are ${guards.map((g) => g.speciesId).join('+')}`);
      const chests = gen.obstacles.filter((o) => o.kind === 'chest');
      if (chests.length !== 1) bad.push(`L${lid} s${seed}: ${chests.length} chest obstacles`);
      for (const o of gen.obstacles) if (o.kind !== 'chest' && Math.hypot(o.x - c.x, o.z - c.z) < CHEST.OBSTACLE_CLEAR_R) bad.push(`L${lid} s${seed}: a ${o.kind} ${Math.hypot(o.x - c.x, o.z - c.z).toFixed(1)}m from the chest`);
      const packShinies = gen.spawns.filter((s) => s.shiny && !s.chestGuard && getSpecies(s.speciesId).primary === 'predator').length; // reef wilds roll their own shinies (REEF_SHINY)
      if (packShinies !== COMBAT.PREDATOR_HUNT.SHINY_PER_LEVEL) bad.push(`L${lid} s${seed}: ${packShinies} shiny pack leads`);
    }
    for (const lid of [3, 4]) { const gen = generateEcosystem(getLevel(lid), 5); if (gen.chest || gen.obstacles.some((o) => o.kind === 'chest') || gen.spawns.some((s) => s.chestGuard)) bad.push(`L${lid}: has a chest`); }
    if (bad.length === 0) ok(`chest: ${n} dives — the chest sits in the coral heart ≥ ${CHEST.MIN_FROM_START}m from the start, two schools and two shiny guardians around it, a clearing in the rocks; none in L3/L4`);
    else fail(`chest: placement problems — ${bad.slice(0, 4).join('; ')}${bad.length > 4 ? ` (+${bad.length - 4})` : ''}`);
  }

  // 2. the guardians answer a trainer inside AGGRO_R, continuously, and leash back; nothing at 30 m; dwell does nothing while they live
  {
    const gen = generateEcosystem(getLevel(1), 3);
    const eco = new Ecosystem(gen, hp);
    const c = eco.chest!;
    const guards = c.guardIds.map((id) => eco.byId.get(id)!);
    const near = mkP(c.x + 10, c.y + 1, c.z);
    let seenRetaliate = new Set<number>(), casts = 0, maxLeash = 0;
    step(eco, near, 6, () => {
      for (const ev of eco.drainEvents()) if (ev.type === 'cast' && c.guardIds.includes(ev.casterId)) casts++;
      for (const g of guards) { if (g.state === 'retaliate' && g.retaliateTarget === -2) seenRetaliate.add(g.id); maxLeash = Math.max(maxLeash, Math.hypot(g.x - c.x, g.z - c.z)); }
    });
    if (seenRetaliate.size === 2 && casts >= 1) ok(`chest: both guardians turn on a trainer 10 m from the chest (${casts} casts in 6 s, furthest ${maxLeash.toFixed(1)}m from the chest)`);
    else fail(`chest: guardians did not defend (retaliating ${seenRetaliate.size}/2, casts ${casts})`);
    if (maxLeash <= CHEST.AGGRO_R + 6) ok('chest: the guardians stay leashed to the chest'); else fail(`chest: a guardian strayed ${maxLeash.toFixed(1)}m from the chest`);
    // far away: nothing
    const eco2 = new Ecosystem(generateEcosystem(getLevel(1), 3), hp);
    const c2 = eco2.chest!;
    const far = mkP(c2.x + 30, c2.y + 1, c2.z);
    let farRetaliate = 0;
    step(eco2, far, 10, () => { for (const id of c2.guardIds) { const g = eco2.byId.get(id)!; if (g.state === 'retaliate' && g.retaliateTarget === -2) farRetaliate++; } });
    if (farRetaliate === 0) ok('chest: at 30 m the guardians leave the trainer alone'); else fail(`chest: guardians retaliated at 30 m (${farRetaliate} samples)`);
    // dwelling while a guardian lives: locked, no progress
    const cs = new ChestSystem({ x: c.x, y: c.y, z: c.z }, new RNG(7));
    const onTop = mkP(c.x, c.y + 1, c.z);
    for (let i = 0; i < 60 * 9; i++) cs.update(1 / 60, onTop, 2);
    if (cs.state === 'locked' && cs.dwell === 0) ok('chest: dwelling on a guarded chest does nothing'); else fail(`chest: guarded chest state ${cs.state}, dwell ${cs.dwell.toFixed(1)}`);
  }

  // 3. the laser finishes both guardians → caught (not KO), no respawn queued, the chest unlocks
  // 4. the swarm: guardians gone, every wild around the chest turns on a trainer who comes close
  {
    const gen = generateEcosystem(getLevel(1), 4);
    const eco = new Ecosystem(gen, hp);
    const c = eco.chest!;
    const p = mkP(c.x + 5, c.y + 1, c.z);
    eco.update(1 / 60, p, 0); eco.drainEvents();
    let autoLaser = 0, kos = 0;
    for (const id of c.guardIds) {
      const g = eco.byId.get(id)!;
      let shots = 0;
      while (g.state !== 'caught' && shots < 10) { eco.damage(g, laserFraction(g.species.stage, g.maxHp), 'laser', -2); shots++; }
      if (shots !== laserShotsFor(g.species.stage)) fail(`chest: ${g.species.name} (stage ${g.species.stage}) took ${shots} laser shots`);
    }
    for (const ev of eco.drainEvents()) { if (ev.type === 'autoCaught' && ev.by === 'laser') autoLaser++; if (ev.type === 'ko') kos++; }
    const pend = (eco as any).pendingRespawn as { speciesId: string }[];
    const guardRespawns = pend.filter((r) => CHEST.GUARDIANS.includes(r.speciesId)).length;
    if (autoLaser === 2 && kos === 0 && guardRespawns === 0 && eco.chestGuardiansAlive() === 0) ok('chest: the laser CATCHES both shiny guardians (no KO, no respawn) and the chest counts them gone');
    else fail(`chest: guardian finish wrong (autoCaught ${autoLaser}, ko ${kos}, respawns ${guardRespawns}, alive ${eco.chestGuardiansAlive()})`);
    const cs = new ChestSystem({ x: c.x, y: c.y, z: c.z }, new RNG(1));
    cs.update(1 / 60, p, eco.chestGuardiansAlive());
    if (cs.state === 'unlocked' && cs.drainEvents().some((e) => e.type === 'unlocked')) ok('chest: unlocks once both guardians are gone'); else fail(`chest: state after guardians gone ${cs.state}`);
    // swarm
    eco.chestMode = 'swarm';
    const swarmers = new Set<number>(); let swarmEvents = 0, biggest = 0; const hitters = new Set<number>(); const hitTimes: number[] = []; let t = 0;
    step(eco, p, 10, () => {
      t += 1 / 60;
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'chestSwarm') { swarmEvents++; biggest = Math.max(biggest, ev.count); }
        if (ev.type === 'playerHit') { hitters.add(ev.casterId); hitTimes.push(t); }
      }
      for (const e of eco.alive) if (e.state === 'retaliate' && e.retaliateTarget === -2 && !e.chestGuard) swarmers.add(e.id);
    });
    let burst = 0; for (let i = 0; i < hitTimes.length; i++) { let n = 0; for (let j = i; j < hitTimes.length && hitTimes[j] - hitTimes[i] <= 4; j++) n++; burst = Math.max(burst, n); }
    if (swarmEvents >= 1 && biggest >= 3 && swarmers.size >= 3) ok(`chest: the reef swarms a trainer at the unguarded chest (${swarmers.size} wilds turned, biggest ripple ${biggest}, ${swarmEvents} ripples in 10 s)`);
    else fail(`chest: swarm weak (ripples ${swarmEvents}, biggest ${biggest}, wilds ${swarmers.size})`);
    if (hitters.size >= 2 && burst >= 2) ok(`chest: ${hitters.size} different Pokémon landed hits, up to ${burst} inside 4 s (one shared ${CHEST.SWARM_CAST_GAP} s gap for the whole swarm)`);
    else fail(`chest: swarm hits (${hitters.size} hitters, ${burst} in any 4 s window)`);
    // looted → off: nobody turns
    eco.chestMode = 'off';
    for (const e of eco.alive) if (e.state === 'retaliate') { e.state = 'wander'; e.stateT = 0; }
    let after = 0; step(eco, p, 4, () => { for (const ev of eco.drainEvents()) if (ev.type === 'chestSwarm') after++; });
    if (after === 0) ok('chest: a looted chest is left alone'); else fail(`chest: ${after} swarm ripples after looting`);
  }

  // 5. dwell opening with decay · 6. Master Balls · 7. loot rolls
  {
    const pos = { x: 0, y: -20, z: 0 };
    const mk = () => { const cs = new ChestSystem({ ...pos }, new RNG(3)); cs.update(1 / 60, mkP(50, -20, 50), 0); cs.drainEvents(); return cs; };
    const run = (cs: InstanceType<typeof ChestSystem>, secs: number, inside: boolean) => { const p = inside ? mkP(0.5, -19, 0.5) : mkP(9, -19, 0); for (let i = 0; i < Math.round(secs * 60); i++) cs.update(1 / 60, p, 0); };
    const a = mk(); run(a, CHEST.DWELL_SECONDS + 0.05, true);
    const openingAt = a.state; run(a, CHEST.OPEN_ANIM + 0.05, false);
    if (openingAt === 'opening' && a.state === 'open') ok(`chest: ${CHEST.DWELL_SECONDS}s on top opens it (lid ${CHEST.OPEN_ANIM}s)`); else fail(`chest: dwell → ${openingAt} → ${a.state}`);
    const b = mk(); run(b, 5, true); run(b, 2, false); run(b, 2.9, true);
    const c = mk(); run(c, 5, true); run(c, 1, false); run(c, 3.6, true);
    if (b.state === 'unlocked' && c.state === 'opening') ok('chest: drifting off drains the dwell slowly (5+2off+2.9 stays shut, 5+1off+3.6 opens)'); else fail(`chest: decay — b ${b.state} (${b.dwell.toFixed(2)}), c ${c.state}`);
    // auto-collect
    run(a, 0.1, true);
    const looted = a.drainEvents().find((e) => e.type === 'looted') as any;
    if (a.state === 'looted' && looted && looted.loot.length >= CHEST.LOOT_PER_CHEST[0] && looted.loot.length <= CHEST.LOOT_PER_CHEST[1]) ok(`chest: reaching the open chest collects ${looted.loot.join(' + ')}`); else fail(`chest: collect — ${a.state}`);
    // master balls
    const m = mk();
    const locked = new ChestSystem({ ...pos }, new RNG(1)); locked.onChestHit('masterball');
    for (let i = 0; i < CHEST.MASTER_HITS - 1; i++) m.onChestHit('masterball');
    const fourState = m.state, fourHits = m.hits;
    m.onChestHit('greatball');
    const rejected = m.drainEvents().some((e) => e.type === 'rejected' && e.reason === 'notMaster');
    m.onChestHit('masterball');
    if (fourState === 'unlocked' && fourHits === CHEST.MASTER_HITS - 1 && rejected && m.state === 'opening' && locked.state === 'locked' && locked.drainEvents().some((e) => e.type === 'rejected' && e.reason === 'locked'))
      ok(`chest: ${CHEST.MASTER_HITS - 1} Master Balls leave it shut, the ${CHEST.MASTER_HITS}th opens it; other balls and a locked chest are rejected`);
    else fail(`chest: master balls — after 4: ${fourState}/${fourHits}, rejected ${rejected}, after 5: ${m.state}, locked ${locked.state}`);
    // a real ball rings the chest obstacle once
    const gen = generateEcosystem(getLevel(1), 2);
    const eco = new Ecosystem(gen, hp);
    const ch = eco.chest!;
    const balls = new BallSystem();
    const ox = ch.x - 5, oy = ch.y + 0.6, oz = ch.z;
    const dx = ch.x - ox, dy = ch.y - oy, dz = ch.z - oz, L = Math.hypot(dx, dy, dz);
    balls.throw('masterball', ox, oy, oz, dx / L, dy / L, dz / L, GAME.THROW_SPEED);
    balls.throw('pokeball', ox, oy + 6, oz, 0, 1, 0, GAME.THROW_SPEED); // straight up: never touches it
    let rings = 0; for (let i = 0; i < 60 * 3; i++) { balls.update(1 / 60, eco as any, null as any); for (const ev of balls.drainEvents()) if (ev.type === 'chestHit' && ev.ballType === 'masterball') rings++; }
    if (rings === 1) ok('chest: a ball thrown at the chest rings it exactly once; one thrown elsewhere never does'); else fail(`chest: ${rings} chestHit events`);
    // loot rolls
    const seen = new Map<string, number>(); let badRoll = 0;
    const roller = new ChestSystem({ ...pos }, new RNG(99));
    const counts = new Map<number, number>();
    for (let i = 0; i < 200; i++) { const l = roller.rollLoot(); if (l.length < CHEST.LOOT_PER_CHEST[0] || l.length > CHEST.LOOT_PER_CHEST[1] || new Set(l).size !== l.length) badRoll++; counts.set(l.length, (counts.get(l.length) ?? 0) + 1); for (const id of l) seen.set(id, (seen.get(id) ?? 0) + 1); }
    const sizesSeen = [2, 3, 4].every((n) => (counts.get(n) ?? 0) > 20);
    if (badRoll === 0 && sizesSeen && LOOT_ORDER.every((id) => (seen.get(id) ?? 0) > 20)) ok(`chest: 200 rolls → ${CHEST.LOOT_PER_CHEST[0]}–${CHEST.LOOT_PER_CHEST[1]} distinct items (sizes ${[2, 3, 4].map((n) => `${n}:${counts.get(n)}`).join(' ')}; ${LOOT_ORDER.map((id) => `${id} ${seen.get(id)}`).join(', ')})`); else fail(`chest: loot rolls (bad ${badRoll}, sizes ${JSON.stringify([...counts])}, ${JSON.stringify([...seen])})`);
  }

  // 7b. the stray reef drop: one dive in five, lands like a berry inside the window, picked up into the bag, resumable
  {
    const pos = { x: 0, y: -20, z: 0 };
    let dives = 0, withDrop = 0, inWindow = 0;
    const ids = new Map<string, number>();
    for (let seed = 1; seed <= 600; seed++) {
      const cs = new ChestSystem({ ...pos }, new RNG(seed * 7919));
      cs.rollReefDrop(); dives++;
      if (cs.drop) { withDrop++; ids.set(cs.drop.id, (ids.get(cs.drop.id) ?? 0) + 1); if (cs.drop.in >= CHEST.REEF_DROP.FIRST_AT && cs.drop.in <= CHEST.REEF_DROP.WINDOW) inWindow++; }
    }
    const rate = withDrop / dives;
    if (rate > 0.15 && rate < 0.25 && inWindow === withDrop && LOOT_ORDER.every((id) => (ids.get(id) ?? 0) > 10)) ok(`reef drop: ${(rate * 100).toFixed(1)}% of ${dives} dives owe one item, all due ${CHEST.REEF_DROP.FIRST_AT}–${CHEST.REEF_DROP.WINDOW} s in (${LOOT_ORDER.map((id) => `${id} ${ids.get(id)}`).join(', ')})`);
    else fail(`reef drop: rate ${(rate * 100).toFixed(1)}%, in window ${inWindow}/${withDrop}, ${JSON.stringify([...ids])}`);
    // land it, point at it, pick it up
    const cs = new ChestSystem({ ...pos }, new RNG(11));
    cs.drop = { id: 'blueHeart', in: 1, floor: null };
    const far = mkP(60, -20, 60);
    for (let i = 0; i < 70; i++) cs.update(1 / 60, far, 2, { obstacles: [] });
    const landed = cs.drainEvents().find((e) => e.type === 'drop') as any;
    const f = cs.drop?.floor;
    const dist = f ? Math.hypot(f.x - far.x, f.z - far.z) : -1;
    const snap = cs.dropSnapshot();
    if (landed && f && dist >= BERRY_RULES.PLACE.MIN_FROM_PLAYER - 0.01 && dist <= BERRY_RULES.PLACE.MAX_FROM_PLAYER + 0.01 && snap?.floor) ok(`reef drop: lands ${dist.toFixed(1)} m from the trainer after its timer (snapshot keeps the spot)`);
    else fail(`reef drop: landing (${JSON.stringify(landed)}, dist ${dist.toFixed(1)}, snap ${JSON.stringify(snap)})`);
    const nearP = { x: f!.x + 6, y: f!.y, z: f!.z + 8 }; // 10 m off: inside the 50 m pointer range (the landing spot above is not)
    const hud = cs.hudSnapshot(nearP, 2), hudFar = cs.hudSnapshot({ x: f!.x + 60, y: f!.y, z: f!.z }, 2);
    if (hud?.drop && hud.drop.id === 'blueHeart' && Math.abs(hud.drop.distance - 10) < 0.01 && hudFar?.drop === null) ok(`reef drop: the HUD points at it inside ${BERRY_RULES.POINTER_RANGE} m, not beyond`); else fail(`reef drop: hud ${JSON.stringify(hud?.drop)} / far ${JSON.stringify(hudFar?.drop)}`);
    // a resume restores it where it lay; the trainer swims onto it
    const cs2 = new ChestSystem({ ...pos }, new RNG(12));
    cs2.restoreDrop(snap);
    const on = mkP(f!.x, f!.y, f!.z);
    cs2.update(1 / 60, on, 2, { obstacles: [] });
    const picked = cs2.drainEvents().find((e) => e.type === 'dropPickup') as any;
    if (picked?.id === 'blueHeart' && cs2.loot.blueHeart === 1 && cs2.drop === null && cs2.dropSnapshot() === null) ok('reef drop: restored from the snapshot and picked up into the bag (+1 Blue Heart, drop gone)');
    else fail(`reef drop: pickup (${JSON.stringify(picked)}, bag ${JSON.stringify(cs2.loot)}, drop ${JSON.stringify(cs2.drop)})`);
    // an owed drop resumes with its timer
    const cs3 = new ChestSystem({ ...pos }, new RNG(13));
    cs3.restoreDrop({ id: 'timer', in: 30, floor: null });
    for (let i = 0; i < 60 * 29; i++) cs3.update(1 / 60, far, 2, { obstacles: [] });
    const early = cs3.drop?.floor;
    for (let i = 0; i < 60 * 2; i++) cs3.update(1 / 60, far, 2, { obstacles: [] });
    if (!early && cs3.drop?.floor) ok('reef drop: an owed drop resumes its countdown (lands at 30 s, not before)'); else fail(`reef drop: countdown (early ${!!early}, after ${!!cs3.drop?.floor})`);
  }

  // 8. the ball launcher: 2× speed carries ≈ 2× as far; 2× hit radius
  {
    const ecoStub = { hash: { query() {} }, obstacles: [], byId: new Map() } as any;
    const reach = (speed: number) => { const bs = new BallSystem(); const b = bs.throw('pokeball', 0, -6, 0, 0.94, 0.34, 0, speed); for (let i = 0; i < 60 * 12 && b.state === 'flying'; i++) bs.update(1 / 60, ecoStub, null as any); return Math.hypot(b.x, b.z); };
    const r1 = reach(GAME.THROW_SPEED), r2 = reach(GAME.THROW_SPEED * CHEST.GUN.SPEED_MUL);
    if (r2 >= r1 * 1.8) ok(`launcher: ${r1.toFixed(0)}m by hand → ${r2.toFixed(0)}m from the launcher (×${(r2 / r1).toFixed(2)})`); else fail(`launcher: range only ×${(r2 / r1).toFixed(2)} (${r1.toFixed(1)} → ${r2.toFixed(1)})`);
    const gen = generateEcosystem(getLevel(1), 6);
    const eco = new Ecosystem(gen, hp);
    const tgt = eco.alive.find((e) => e.role === 'member' && e.species.stage === 0)!;
    tgt.x = 100; tgt.y = -8; tgt.z = 100; tgt.vx = tgt.vy = tgt.vz = 0;
    eco.update(1 / 60, mkP(0, -8, 0), 0); eco.drainEvents();
    const tryPass = (lateral: number, hitMul: number) => {
      const bs = new BallSystem();
      const b = bs.throw('pokeball', tgt.x - 3, tgt.y, tgt.z + lateral, 1, 0, 0, 20, hitMul);
      for (let i = 0; i < 60 && b.state === 'flying'; i++) bs.update(1 / 60, eco as any, null as any);
      return bs.drainEvents().some((ev) => ev.type === 'hit');
    };
    const inner = tgt.species.size * 0.48 + GAME.BALL_HIT_RADIUS * CHEST.GUN.HIT_MUL;
    const hitWide = tryPass(inner - 0.1, CHEST.GUN.HIT_MUL), missWide = tryPass(inner + 0.15, CHEST.GUN.HIT_MUL), handMiss = tryPass(inner - 0.1, 1);
    if (hitWide && !missWide && !handMiss) ok(`launcher: hit radius doubles (a ${(inner - 0.1).toFixed(2)}m near-miss by hand connects from the launcher)`); else fail(`launcher: hit radius (wide hit ${hitWide}, wide miss ${missWide}, hand ${handMiss})`);
  }

  // 9. the catch laser: stage 0/1/2 fall in 1/2/3 shots, caught not KO'd, mission credit
  {
    const gen = generateEcosystem(getLevel(1), 8);
    const eco = new Ecosystem(gen, hp);
    const mission = createMission(1, 8, gen.objectives);
    eco.update(1 / 60, mkP(0, -8, 0), 0); eco.drainEvents();
    const bad: string[] = [];
    for (const stage of [0, 1, 2]) {
      const e = eco.alive.find((x) => x.species.stage === stage && !x.isBoss && x.state !== 'caught' && x.role !== 'guardian' && x.species.id !== 'lapras');
      if (!e) { bad.push(`no stage-${stage} wild`); continue; }
      let shots = 0;
      while (e.state !== 'caught' && shots < 10) { eco.damage(e, laserFraction(stage, e.maxHp), 'laser', -2); shots++; }
      const evs = eco.drainEvents();
      if (shots !== laserShotsFor(stage) || e.state !== 'caught') bad.push(`stage ${stage} ${e.species.name}: ${shots} shots → ${e.state}`);
      if (!evs.some((ev) => ev.type === 'autoCaught' && ev.by === 'laser') || evs.some((ev) => ev.type === 'ko')) bad.push(`stage ${stage}: events ${evs.map((ev) => ev.type).join(',')}`);
    }
    const member = eco.alive.find((x) => x.objectiveId?.startsWith('school') && x.role === 'member' && x.state !== 'caught')!;
    while (member.state !== 'caught') eco.damage(member, laserFraction(member.species.stage, member.maxHp), 'laser', -2);
    const out = applyCatch(mission, member);
    if (!out.counted) bad.push('a lasered school member did not count for its objective');
    if (bad.length === 0) ok('laser: stage 0/1/2 Pokémon are caught in 1/2/3 shots (autoCaught, never KO) and mission targets still count'); else fail(`laser: ${bad.join('; ')}`);
  }

  // 10. timer · 11. blue heart
  {
    const t60 = restockFor(60, true), t75 = restockFor(75, true), plain = restockFor(60, false), floor = restockFor(25, true);
    if (t60 === 60 - CHEST.TIMER_CUT && t75 === 75 - CHEST.TIMER_CUT && plain === 60 && floor === CHEST.TIMER_MIN) ok(`timer: a charge takes ${CHEST.TIMER_CUT} s off a restock (60→${t60}, 75→${t75}; never under ${CHEST.TIMER_MIN} s); unspent restocks are untouched`); else fail(`timer: ${t60}/${t75}/${plain}/${floor}`);
    // charges spend themselves on restock starts, stack across timers, and J cuts a running restock
    const cs = new ChestSystem({ x: 0, y: -20, z: 0 }, new RNG(1));
    cs.loot.timer = CHEST.TIMER_USES;
    (cs as any).pending = ['timer']; (cs as any).collect(); // a second timer found later
    const stacked = cs.loot.timer;
    const spent: boolean[] = []; for (let i = 0; i < 5; i++) spent.push(cs.takeTimerCharge());
    const okAuto = stacked === CHEST.TIMER_USES * 2 && spent.join() === 'true,true,true,true,false' && cs.loot.timer === null && cs.restockBoosted === false;
    if (okAuto) ok(`timer: two timers = ${stacked} charges, spent one per restock start, then gone`); else fail(`timer: stacked ${stacked}, spent ${spent.join()}, left ${cs.loot.timer}`);
    const cj = new ChestSystem({ x: 0, y: -20, z: 0 }, new RNG(1)); cj.loot.timer = 2;
    let cutTo = -1; const ctx = (left: number | null) => ({ lives: 4, maxLives: 6, setLives: () => {}, restockLeft: left, cutRestock: (l: number) => { cutTo = l; } });
    const idle = cj.use(2, ctx(null)); const idleLeft = cj.loot.timer;
    const cut = cj.use(2, ctx(50)); const cutLeft = cj.loot.timer;
    const again = cj.use(2, ctx(20)); // this restock is already shortened: just a status
    const tevs = cj.drainEvents().filter((e) => e.type === "use") as any[];
    if (idle && idleLeft === 2 && cut && cutTo === 50 - CHEST.TIMER_CUT && cutLeft === 1 && again && cj.loot.timer === 1 && tevs.map((e) => !!e.cut).join() === "false,true,false")
      ok(`timer: J with no restock running just reports; J during a restock cuts ${CHEST.TIMER_CUT} s off it once and spends a charge`);
    else fail(`timer: J — idle ${idle}/${idleLeft}, cut ${cut}→${cutTo}/${cutLeft}, again ${again}/${cj.loot.timer}, events ${tevs.map((e) => e.cut).join()}`);
    // the persisted bag round-trips
    const src = new ChestSystem({ x: 0, y: -20, z: 0 }, new RNG(1)); src.loot = { ballGun: { pokeball: 3, greatball: 0, ultraball: 1, masterball: 0 }, laserGun: 7, timer: 3, blueHeart: 1 };
    const dst = new ChestSystem({ x: 0, y: -20, z: 0 }, new RNG(2)); dst.weapon = 'laserGun'; dst.setLoot(src.lootSnapshot());
    if (JSON.stringify(dst.loot) === JSON.stringify(src.loot) && dst.loot.ballGun !== src.loot.ballGun && dst.weapon === 'laserGun') ok('loot: the bag round-trips through the save snapshot (deep copy) and keeps a still-loaded weapon'); else fail('loot: snapshot round-trip');
    const MAX = COMBAT.PLAYER_LIVES_MAX;
    if (heartLives(4, MAX) === 6 && heartLives(5, MAX) === 6 && heartLives(2, MAX) === 4) ok(`heart: +${CHEST.HEART_LIVES} lifelines, capped at ${MAX}`); else fail('heart: maths');
    const h = new ChestSystem({ x: 0, y: -20, z: 0 }, new RNG(1)); h.loot.blueHeart = 1;
    let lives = MAX; const hctx = () => ({ lives, maxLives: MAX, setLives: (n: number) => { lives = n; }, restockLeft: null, cutRestock: () => {} });
    const full = h.use(3, hctx());
    lives = 3; const used = h.use(3, hctx());
    const empty = h.use(3, hctx());
    const evs = h.drainEvents();
    if (!full && used && lives === 5 && !empty && h.loot.blueHeart === null && evs.some((e) => e.type === 'blocked' && e.reason === 'maxLives') && evs.some((e) => e.type === 'blocked' && e.reason === 'empty'))
      ok('heart: refused at the cap (kept), 3 → 5 lives when eaten, then the slot is empty'); else fail(`heart: full ${full} used ${used} lives ${lives} empty ${empty}`);
    // weapons toggle and run dry
    const w = new ChestSystem({ x: 0, y: -20, z: 0 }, new RNG(1));
    const none = w.toggleWeapon('ballGun');
    w.loot.ballGun = { pokeball: 1, greatball: 0, ultraball: 0, masterball: 0 }; w.loot.laserGun = 1;
    const on = w.toggleWeapon('ballGun'); const wasGun = w.weapon; const off = w.toggleWeapon('ballGun'); const wasHands = w.weapon;
    w.toggleWeapon('laserGun'); const swapped = w.weapon; w.toggleWeapon('ballGun'); const fired = w.consumeGunBall('pokeball'); const dry = w.weapon;
    if (!none && on && wasGun === 'ballGun' && off && wasHands === 'hands' && swapped === 'laserGun' && fired && dry === 'hands' && w.loot.ballGun === null) ok('weapons: G/H toggle, pressing again returns to hands, an empty launcher drops back to hands');
    else fail(`weapons: none ${none} on ${on}/${wasGun} off ${off}/${wasHands} swapped ${swapped} fired ${fired} dry ${dry}`);
  }
}


// ---- Bottom dwellers (USER RULING 2026-11-23): burrow and hide, ambush after a failed ball, vicious lunges ----
{
  const { COMBAT: CB } = await import('@/data/combatConfig');
  const { underSand, HOLE_OPEN } = await import('@/engine/ai/types');
  const B = CB.BOTTOM;
  const mkP = (x: number, y: number, z: number, huntable = true) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable });
  const solos = (eco: Ecosystem) => eco.alive.filter((e) => e.behavior === 'bottom' && e.role === 'solo' && !e.isBoss);
  const inHash = (eco: Ecosystem, e: Entity) => { let found = false; eco.hash.query(e.x, e.y, e.z, 3, (o) => { if (o === e) found = true; }); return found; };
  // 1. the ambush: a ball fails on a solo dweller 14 m from the trainer → it digs in (hidden, out of the hash, boosted),
  //    tunnels under the sand at the trainer, erupts inside STRIKE_R and lands a boosted hit
  {
    const gen = generateEcosystem(getLevel(1), 7); const eco = new Ecosystem(gen, hp);
    const d = solos(eco).sort((a, b) => a.species.burst - b.species.burst)[0]; // the slowest crawler makes the hardest case
    const px = d.x + 14, pz = d.z; const p = mkP(px, floorY(px, pz) + 1.5, pz);
    for (let i = 0; i < 60; i++) eco.update(1 / 60, p, 0);
    eco.drainEvents();
    eco.beginCaptureAttempt(d); eco.breakOut(d);
    const evs0 = eco.drainEvents();
    const dug = evs0.some((ev) => ev.type === 'burrow' && ev.phase === 'ambush' && ev.entityId === d.id);
    eco.update(1 / 60, p, 0);
    const hole = eco.holes.find((h) => h.by === d.id);
    const hidden = d.state === 'ambush' && underSand(d) && !inHash(eco, d) && !!hole && hole.ambush && hole.r > 0;
    const boosted = d.atkStage >= B.AMBUSH.STAT_MULT && Math.abs(d.spdMul - B.AMBUSH.STAT_MULT) < 1e-9;
    if (dug && hidden && boosted) ok(`bottom: a failed ball on ${d.species.name} → it digs in (hole r ${hole!.r.toFixed(2)} m), vanishes from the hash, Attack ×${d.atkStage} and speed ×${d.spdMul}`);
    else fail(`bottom: ambush start (dug ${dug}, state ${d.state}, hidden ${hidden}, atk ${d.atkStage}, spd ${d.spdMul})`);
    let eruptAt = -1, eruptDist = Infinity, hitAt = -1, hitAtk = 0, belowFloor = true, trail = 0, maxV = 0;
    const t0 = eco.time;
    for (let i = 0; i < 60 * 14 && hitAt < 0; i++) {
      eco.update(1 / 60, p, 0);
      if (d.state === 'ambush') { if (d.y > floorY(d.x, d.z)) belowFloor = false; maxV = Math.max(maxV, Math.hypot(d.vx, d.vz)); }
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'burrow' && ev.entityId === d.id && ev.phase === 'trail') trail++;
        if (ev.type === 'burrow' && ev.entityId === d.id && ev.phase === 'erupt') { eruptAt = eco.time - t0; eruptDist = Math.hypot(ev.x - px, ev.z - pz); }
        if (ev.type === 'playerHit' && ev.casterId === d.id) { hitAt = eco.time - t0; hitAtk = d.atkStage; }
      }
    }
    const reach = B.AMBUSH.STRIKE_R + d.species.size * 0.5 + 0.6;
    if (eruptAt > 0 && eruptAt <= B.AMBUSH.MAX_SECONDS && eruptDist <= reach && belowFloor && trail >= 4) ok(`bottom: it tunnelled under the sand (${trail} sand puffs, ${maxV.toFixed(1)} m/s vs burst ${d.species.burst}) and erupted ${eruptDist.toFixed(1)} m from the trainer after ${eruptAt.toFixed(1)} s`);
    else fail(`bottom: tunnel/erupt (erupt ${eruptAt.toFixed(1)} s at ${eruptDist.toFixed(1)} m, below floor ${belowFloor}, trail ${trail})`);
    if (hitAt > 0 && hitAt - eruptAt <= 6 && hitAtk >= B.AMBUSH.STAT_MULT) ok(`bottom: the ambush strike landed ${(hitAt - eruptAt).toFixed(1)} s after it erupted, with Attack ×${hitAtk}`);
    else fail(`bottom: ambush strike (hit at ${hitAt.toFixed(1)}, erupt at ${eruptAt.toFixed(1)}, atk ${hitAtk})`);
    // the boost wears off
    for (let i = 0; i < 60 * (B.AMBUSH.BOOST_SECONDS + 1); i++) eco.update(1 / 60, p, 0);
    eco.drainEvents();
    if (d.atkStage === 1 && Math.abs(d.spdMul - 1) < 1e-9 && !underSand(d)) ok(`bottom: the ambush boost is gone ${B.AMBUSH.BOOST_SECONDS} s on`); else fail(`bottom: boost lingered (atk ${d.atkStage}, spd ${d.spdMul}, ${d.state})`);
  }
  // 2. no ambush on the peaceful homepage reef, and none past GIVE_UP_R (it surfaces and crawls home)
  {
    const gen = generateEcosystem(getLevel(1), 7); const eco = new Ecosystem(gen, hp); eco.peaceful = true;
    const d = solos(eco)[0]; const p = mkP(d.x + 10, d.y + 1, d.z);
    eco.update(1 / 60, p, 0); eco.beginCaptureAttempt(d); eco.breakOut(d);
    const quiet = d.state !== 'ambush';
    const eco2 = new Ecosystem(generateEcosystem(getLevel(1), 7), hp);
    const d2 = solos(eco2)[0]; const near = mkP(d2.x + 10, d2.y + 1, d2.z);
    eco2.update(1 / 60, near, 0); eco2.beginCaptureAttempt(d2); eco2.breakOut(d2);
    const far = mkP(d2.x + B.AMBUSH.GIVE_UP_R + 20, d2.y + 1, d2.z); // the trainer swims off
    let surfaced = false; for (let i = 0; i < 60 && !surfaced; i++) { eco2.update(1 / 60, far, 0); surfaced = eco2.drainEvents().some((ev) => ev.type === 'burrow' && ev.phase === 'emerge' && ev.entityId === d2.id); }
    if (quiet && surfaced && d2.state === 'retreat') ok('bottom: no ambush on the peaceful reef; a trainer who swims off past the give-up range gets an empty-handed emerge'); else fail(`bottom: peaceful ${quiet}, give-up ${surfaced}/${d2.state}`);
  }
  // 3. five minutes of reef: dwellers dig in and hide for HIDE s (small and big holes), unseen by the hash meanwhile;
  //    they lunge at wilds within RADIUS no more often than EVERY s each, and some lunges land
  {
    const gen = generateEcosystem(getLevel(1), 5); const eco = new Ecosystem(gen, hp);
    const p = mkP(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z, false); // out of the game: the reef among itself
    const digAt = new Map<number, number>(); const hides: number[] = []; const radii = new Set<string>();
    const lungeAt = new Map<number, number[]>(); let lungeFar = 0, lungeHits = 0, hiddenInHash = 0, hiddenChecks = 0;
    const bottomIds = new Set(solos(eco).map((e) => e.id));
    const ambientIds = new Set(solos(eco).filter((e) => e.ambient).map((e) => e.id)); let ambientAtWild = 0;
    for (let i = 0; i < 60 * 300; i++) {
      eco.update(1 / 60, p, 0);
      if (i % 30 === 0) for (const e of eco.alive) if (e.state === 'burrow' && e.stateT > 0) { hiddenChecks++; if (inHash(eco, e)) hiddenInHash++; } // stateT 0 = it dug in THIS frame, after the frame's hash was built
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'burrow' && ev.phase === 'dig') { digAt.set(ev.entityId, eco.time); radii.add((eco.holes.find((h) => h.by === ev.entityId && h.t >= HOLE_OPEN)!.r / ev.size).toFixed(2)); }
        if (ev.type === 'burrow' && ev.phase === 'emerge' && digAt.has(ev.entityId)) { hides.push(eco.time - digAt.get(ev.entityId)!); digAt.delete(ev.entityId); }
        if (ev.type === 'huntStart' && ev.lunge && bottomIds.has(ev.predatorId) && ev.targetId >= 0) {
          if (ambientIds.has(ev.predatorId)) ambientAtWild++;
          const a = eco.byId.get(ev.predatorId)!, t = eco.byId.get(ev.targetId);
          if (t && Math.hypot(t.x - a.x, t.y - a.y, t.z - a.z) > B.LUNGE.RADIUS + 0.5) lungeFar++;
          const arr = lungeAt.get(ev.predatorId) ?? []; arr.push(eco.time); lungeAt.set(ev.predatorId, arr);
        }
        if (ev.type === 'moveHit' && bottomIds.has(ev.casterId)) lungeHits++;
      }
    }
    const lunges = [...lungeAt.values()].reduce((n, a) => n + a.length, 0);
    let tooSoon = 0; for (const a of lungeAt.values()) for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] < B.LUNGE.EVERY[0] - 0.05) tooSoon++;
    const inRange = hides.every((h) => h >= B.BURROW.HIDE[0] - 0.05 && h <= B.BURROW.HIDE[1] + 0.8); // a far dweller (lod 2) thinks every ~0.7 s: its emerge can run that late
    if (hides.length >= 3 && inRange && radii.size === 2 && hiddenInHash === 0 && hiddenChecks > 0) ok(`bottom: ${hides.length} hides of ${Math.min(...hides).toFixed(1)}–${Math.max(...hides).toFixed(1)} s in holes of ${[...radii].sort().join(' and ')} × size; ${hiddenChecks} hidden checks, never in the hash`);
    else fail(`bottom: burrow (hides ${hides.length}, in range ${inRange}, radii ${[...radii].join(',')}, hidden-in-hash ${hiddenInHash}/${hiddenChecks})`);
    if (lunges >= 10 && lungeFar === 0 && tooSoon === 0 && lungeHits >= 3 && ambientAtWild === 0 && ambientIds.size >= 8) ok(`bottom: ${lunges} vicious lunges at wilds in 5 min by the ${bottomIds.size - ambientIds.size} mission dwellers, all inside ${B.LUNGE.RADIUS} m, none under ${B.LUNGE.EVERY[0]} s apart per dweller, ${lungeHits} landed; the ${ambientIds.size} ambient dwellers never lunged at a wild`);
    else fail(`bottom: lunges ${lunges}, too far ${lungeFar}, too soon ${tooSoon}, landed ${lungeHits}, ambient-at-wild ${ambientAtWild} (${ambientIds.size} ambient)`);
  }
  // 3b. an ambush burrow outlives its digger by HOLE_SECONDS and survives a snapshot; a rest hole closes in FADE s
  {
    const gen = generateEcosystem(getLevel(1), 7); const eco = new Ecosystem(gen, hp);
    const d = solos(eco)[0]; const p = mkP(d.x + 8, floorY(d.x + 8, d.z) + 1.5, d.z);
    eco.update(1 / 60, p, 0); eco.beginCaptureAttempt(d); eco.breakOut(d);
    const far = mkP(d.x + B.AMBUSH.GIVE_UP_R + 20, d.y + 1, d.z);
    for (let i = 0; i < 60 * 2; i++) eco.update(1 / 60, far, 0); // it gives up and climbs out
    eco.drainEvents();
    const h = eco.holes.find((x) => x.ambush);
    const openFor = h ? h.t : -1;
    const snap = eco.holeSnapshot();
    const eco2 = new Ecosystem(generateEcosystem(getLevel(1), 7), hp); eco2.restoreHoles(JSON.parse(JSON.stringify(snap)));
    const back = eco2.holes[0];
    for (let i = 0; i < 60 * 30; i++) eco2.update(1 / 60, far, 0); // half a minute later it is still there
    const amb = eco2.holes.filter((x) => x.ambush); // the other dwellers dig rest holes of their own meanwhile
    const still = amb.length === 1 && amb[0].t > B.AMBUSH.HOLE_SECONDS - 40 && amb[0].t < B.AMBUSH.HOLE_SECONDS - 25;
    if (h && !underSand(d) && openFor > B.AMBUSH.HOLE_SECONDS - 3 && openFor <= B.AMBUSH.HOLE_SECONDS && snap.length === 1 && back && back.ambush && Math.abs(back.x - h.x) < 0.01 && still)
      ok(`bottom: the ambush burrow stays ${B.AMBUSH.HOLE_SECONDS} s after the digger leaves (${openFor.toFixed(0)} s left), survives the run snapshot and keeps counting down on resume (${amb[0].t.toFixed(0)} s left after 30 s)`);
    else fail(`bottom: persistent hole (hole ${!!h}, left ${openFor.toFixed(0)}, snap ${snap.length}, back ${!!back}, still ${still})`);
    // a rest hole closes FADE s after the dweller climbs out and is never saved while occupied
    const e2 = solos(eco2).find((x) => x.state === 'rest' && !eco2.holes.some((h) => h.by === x.id))!;
    const mine = eco2.digHole(e2, 'dig'); e2.state = 'burrow'; e2.stateT = 0; e2.t1 = 1; e2.nextThink = eco2.time;
    const occupiedSaved = eco2.holeSnapshot().some((x) => x.by === e2.id); // THIS hole: other dwellers may have rest holes closing by now (2026-12-21: the armour wear shifted the half-minute's fights)
    let closingT = -1; // out after 1 s (its think cadence is slow this far from the trainer): catch the hole as it starts closing
    for (let i = 0; i < 60 * 6 && closingT < 0; i++) { eco2.update(1 / 60, far, 0); if (mine.t < HOLE_OPEN) closingT = mine.t; }
    for (let i = 0; i < 60 * 2; i++) eco2.update(1 / 60, far, 0);
    if (!occupiedSaved && closingT > 0 && closingT <= B.BURROW.FADE && !eco2.holes.includes(mine) && eco2.holes.some((x) => x.ambush))
      ok(`bottom: a rest hole is not saved while occupied and closes ${B.BURROW.FADE} s after the dweller climbs out; the ambush hole stays`);
    else fail(`bottom: rest hole (saved ${occupiedSaved}, closing ${closingT.toFixed(2)}, left ${eco2.holes.length})`);
    eco2.drainEvents();
  }
  // 3c. L1/L2 field 8–12 extra bottom dwellers per dive, none of them mission targets
  {
    const counts: number[] = []; let targets = 0, species = new Set<string>();
    for (const lvl of [1, 2]) for (let seed = 1; seed <= 12; seed++) {
      const gen = generateEcosystem(getLevel(lvl), seed);
      const extra = gen.spawns.filter((sp) => sp.role === 'solo' && sp.ambient && !sp.objectiveId && SPECIES[sp.speciesId].primary === 'bottom' && !SPECIES[sp.speciesId].bossOnly);
      const missionBottoms = gen.spawns.filter((sp) => sp.objectiveId === 'bottom').length;
      counts.push(extra.length); void missionBottoms;
      for (const sp of extra) { species.add(sp.speciesId); if (sp.objectiveId) targets++; }
    }
    const lo = Math.min(...counts), hi = Math.max(...counts);
    const ex1 = getLevel(1).spawn.ambient.extras!.bottom as readonly [number, number];
    // the ambient solo bottoms also include the level's own non-mission dwellers (mission.bottom = 0 levels) — L1/L2 have mission bottoms, so these are the extras alone
    if (lo >= ex1[0] && hi <= ex1[1] && lo < hi && targets === 0 && species.size >= 8) ok(`bottom: L1/L2 field ${lo}–${hi} extra dwellers per dive (${species.size} species seen over 24 dives), none a mission target`);
    else fail(`bottom: extras ${lo}–${hi}, targets ${targets}, species ${species.size}`);
  }
  // 4. the trainer is a lunge target too: 10 m from a dweller after the grace, it comes for them and casts
  {
    const gen = generateEcosystem(getLevel(1), 5); const eco = new Ecosystem(gen, hp);
    const d = solos(eco)[1]; const p = mkP(d.x + 10, d.y + 2, d.z);
    let lunged = false, hit = false;
    for (let i = 0; i < 60 * 40 && !hit; i++) {
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'huntStart' && ev.predatorId === d.id && ev.targetId === -2) lunged = true;
        if (ev.type === 'playerHit' && ev.casterId === d.id) hit = true;
      }
    }
    if (lunged && hit) ok(`bottom: ${d.species.name} lunged at a trainer 10 m away and landed a hit (in ${(eco.time).toFixed(0)} s)`); else fail(`bottom: trainer lunge (lunged ${lunged}, hit ${hit}, state ${d.state})`);
  }
}


// ===================================================================================== Whirlpool
console.log('\nWater Spout (WATER_SPOUT)');
{
  const { WATER_SPOUT: WS } = await import('@/data/combatConfig');
  const { GAME } = await import('@/data/gameConfig');
  const { companionMovesFor, movesFor } = await import('@/data/moves');
  const { underSand } = await import('@/engine/ai/types');
  const P = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable: true });
  // a. a Wailord companion spouts at a wild: the column rises from its back to the surface, the strike lands when the rain does
  //    (rise + fall after the release) on the target's LIVE position — the prey swims 4 m during the fall and is still hit —
  //    and canon power: at a fifth of its HP the same spout hurts far less
  {
    const slot = companionMovesFor('wailord').findIndex((m) => m.id === 'waterSpout') as 0 | 1;
    let wl!: Entity, prey!: Entity;
    // a fresh reef per cast: the first spout's victim fights back, and a Wailord at a fifth of its HP would not survive the duel
    const spoutOnce = (hpShare: number) => {
      const gen = generateEcosystem(getLevel(4), 25); const eco = new Ecosystem(gen, hp);
      const wl0 = eco.addPartner('wailord', 0);
      const p = P(wl0.x + 3, wl0.y, wl0.z);
      prey = [...eco.alive].filter((e) => e.role !== 'partner' && !e.isBoss && e.state !== 'ko' && !underSand(e)).sort((a, b) => b.maxHp - a.maxHp)[0];
      for (let i = 0; i < 30; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
      wl = eco.byId.get(wl0.id)!;
      prey.x = wl.x + 8; prey.y = wl.y; prey.z = wl.z; prey.vx = prey.vy = prey.vz = 0; prey.hp = prey.maxHp;
      wl.hp = Math.round(wl.maxHp * hpShare); wl.mcd[slot] = 0;
      const cast = eco.moves.cast(wl, slot, { kind: 'entity', id: prey.id });
      let spout: (typeof eco.moves.spouts)[number] | undefined, released = -1, hits = 0, dmg = 0, tHit = -1, moved = false;
      for (let i = 0; i < 60 * 3; i++) {
        eco.update(1 / 60, p, 0);
        const sp = eco.moves.spouts.find((q) => q.casterId === wl.id);
        if (sp && !spout) { spout = { ...sp }; released = i; }
        if (sp && !moved && sp.t > sp.rise) { prey.x += 4; moved = true; } // swims off under the falling rain
        for (const ev of eco.drainEvents()) if (ev.type === 'moveHit' && ev.casterId === wl.id && ev.targetId === prey.id && ev.moveId === 'waterSpout') { hits++; dmg += ev.damage; if (tHit < 0) tHit = (i - released) / 60; }
      }
      return { cast, spout, hits, dmg, tHit, moved };
    };
    const full = spoutOnce(1), worn = spoutOnce(0.2);
    const sp = full.spout;
    const geometry = !!sp && sp.top === GAME.SURFACE_Y && sp.y0 > wl.y && sp.rise >= WS.RISE[0] && sp.rise <= WS.RISE[1] && sp.fall >= WS.FALL[0] && sp.fall <= WS.FALL[1];
    const timing = !!sp && Math.abs(full.tHit - (sp.rise + sp.fall)) < 3 / 60;
    if (full.cast && worn.cast && geometry && timing && full.hits === 1 && worn.hits === 1 && full.moved && worn.dmg < full.dmg * 0.6)
      ok(`water spout: the column rose ${(sp!.top - sp!.y0).toFixed(1)} m from Wailord's back to the surface in ${sp!.rise.toFixed(2)} s, the rain came down ${sp!.fall.toFixed(2)} s later on a ${prey.species.name} that had swum 4 m (one hit, ${full.dmg} HP) — and at a fifth of its HP the same spout did ${worn.dmg}`);
    else fail(`water spout wild: cast ${full.cast}/${worn.cast}, spout ${JSON.stringify(sp)}, geometry ${geometry}, timing ${timing} (tHit ${full.tHit}), hits ${full.hits}/${worn.hits}, dmg ${full.dmg}/${worn.dmg}, moved ${full.moved}`);
  }
  // b. the trainer is rained on too: a wild Wailord spouts at the player and exactly one hit lands, when the rain arrives
  {
    const gen = generateEcosystem(getLevel(4), 26); const eco = new Ecosystem(gen, hp);
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const wl = eco.spawn({ speciesId: 'wailord', role: 'solo', groupIndex: -1, ambient: true, zone: eco.alive[0].zone, pos: { x: p.x + 9, y: p.y, z: p.z } });
    for (let i = 0; i < 60 * 3; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
    const slot = movesFor('wailord').findIndex((m) => m.id === 'waterSpout') as 0 | 1;
    for (let i = 0; i < 60 * 3 && (eco.moves.charges().some((c) => c.casterId === wl.id) || eco.moves.spouts.some((q) => q.casterId === wl.id)); i++) eco.update(1 / 60, p, 0); // let a cast of its own finish first
    eco.drainEvents();
    wl.mcd[slot] = 0;
    const cast = eco.moves.cast(wl, slot, { kind: 'player' });
    let hit = 0, early = 0;
    const countHits = () => { for (const ev of eco.drainEvents()) if (ev.type === 'playerHit' && ev.casterId === wl.id && ev.moveId === 'waterSpout') { hit++; const sp = eco.moves.spouts.find((q) => q.casterId === wl.id); if (!sp || sp.t < sp.rise + sp.fall - 1e-6) early++; } };
    countHits();
    for (let i = 0; i < 60 * 3; i++) { eco.update(1 / 60, p, 0); countHits(); }
    if (cast && hit === 1 && early === 0) ok('water spout: a wild Wailord spouted at the trainer — one hit, and only once the rain had come down');
    else fail(`water spout trainer: cast ${cast}, hit ${hit}, early ${early}`);
  }
}

console.log('\nOrigin Pulse (ORIGIN_PULSE)');
{
  const { ORIGIN_PULSE: OP } = await import('@/data/combatConfig');
  const { companionMovesFor, movesFor } = await import('@/data/moves');
  const { underSand } = await import('@/engine/ai/types');
  const P = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable: true });
  // a. a Kyogre companion fires the barrage at a wild: the wind-up tells the renderer where it is aimed, the shot flies as
  //    one 'barrage' projectile at the barrage speed, and exactly one hit lands (the trailing orbs are light, not damage)
  {
    const gen = generateEcosystem(getLevel(4), 23); const eco = new Ecosystem(gen, hp);
    const ky0 = eco.addPartner('kyogre', 0);
    const p = P(ky0.x + 3, ky0.y, ky0.z); // the trainer stands by the companion: a far trainer pulls it (and the shot) 80 m away within the first second
    const slot = companionMovesFor('kyogre').findIndex((m) => m.id === 'originPulse') as 0 | 1;
    const prey = [...eco.alive].filter((e) => e.role !== 'partner' && !e.isBoss && e.state !== 'ko' && !underSand(e)).sort((a, b) => b.maxHp - a.maxHp)[0];
    for (let i = 0; i < 30; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
    const ky = eco.byId.get(ky0.id)!;
    prey.x = ky.x + 9; prey.y = ky.y; prey.z = ky.z; prey.vx = prey.vy = prey.vz = 0; prey.hp = prey.maxHp;
    ky.mcd[slot] = 0;
    const cast = eco.moves.cast(ky, slot, { kind: 'entity', id: prey.id });
    let aimed = false, aimErr = Infinity, styles = new Set<string>(), speed = 0, hits = 0, dmg = 0, tHit = -1;
    for (let i = 0; i < 60 * 2; i++) {
      for (const ch of eco.moves.charges()) if (ch.casterId === ky.id && ch.moveId === 'originPulse' && ch.tx !== undefined) { aimed = true; aimErr = Math.min(aimErr, Math.hypot(ch.tx - prey.x, (ch.ty ?? 0) - prey.y, (ch.tz ?? 0) - prey.z)); }
      for (const pr of eco.moves.projectiles) if (pr.active && pr.casterId === ky.id) { styles.add(pr.style); speed = pr.speed; }
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) if (ev.type === 'moveHit' && ev.casterId === ky.id && ev.targetId === prey.id && ev.moveId === 'originPulse') { hits++; dmg += ev.damage; if (tHit < 0) tHit = i / 60; }
    }
    const dials = OP.ORBS >= 5 && OP.ORBS <= 9 && OP.GAP > 1 && OP.GAP < 4 && OP.SPREAD >= 0 && OP.SPREAD <= 2 && OP.ORB_MULT > 0.1 && OP.ORB_MULT < 0.35 && OP.ARC > 1 && OP.ARC < 3 && OP.BURST > 0.2 && OP.BURST < 1;
    if (cast && aimed && aimErr < 1 && styles.size === 1 && styles.has('barrage') && speed === 30 && hits === 1 && dmg > 0 && tHit < 1.2 && dials)
      ok(`origin pulse: Kyogre's crescent was aimed ${aimErr.toFixed(2)} m off ${prey.species.name} through the wind-up, the barrage flew at ${speed} m/s and landed once for ${dmg} HP at ${tHit.toFixed(2)} s`);
    else fail(`origin pulse wild: cast ${cast}, aimed ${aimed} (${aimErr.toFixed(2)} m), styles ${[...styles].join('/')}, speed ${speed}, hits ${hits}, dmg ${dmg}, tHit ${tHit}, dials ${dials}`);
  }
  // b. the trainer is a target too: a wild Kyogre fires it at the player and exactly one hit lands
  {
    const gen = generateEcosystem(getLevel(4), 24); const eco = new Ecosystem(gen, hp);
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const ky = eco.spawn({ speciesId: 'kyogre', role: 'solo', groupIndex: -1, ambient: true, zone: eco.alive[0].zone, pos: { x: p.x + 8, y: p.y, z: p.z } });
    for (let i = 0; i < 60 * 3; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
    const slot = movesFor('kyogre').findIndex((m) => m.id === 'originPulse') as 0 | 1;
    ky.mcd[slot] = 0;
    const cast = eco.moves.cast(ky, slot, { kind: 'player' });
    let hit = 0;
    const countHits = () => { for (const ev of eco.drainEvents()) if (ev.type === 'playerHit' && ev.casterId === ky.id && ev.moveId === 'originPulse') hit++; };
    countHits();
    for (let i = 0; i < 60 * 2; i++) { eco.update(1 / 60, p, 0); countHits(); }
    if (cast && hit === 1) ok('origin pulse: a wild Kyogre fired the barrage at the trainer — one hit landed');
    else fail(`origin pulse trainer: cast ${cast}, hit ${hit}`);
  }
}

console.log('\nWave Crash (WAVE_CRASH)');
{
  const { WAVE_CRASH: WC } = await import('@/data/combatConfig');
  const { companionMovesFor, movesFor, MOVES } = await import('@/data/moves');
  const { underSand } = await import('@/engine/ai/types');
  const P = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable: true });
  const mv = MOVES.waveCrash;
  // a. a Dondozo companion wave-crashes a wild: one hit, the breaking wave driven ahead of the body (a 'crash' wave visual
  //    keyed to the caster), the whole-body surge, and canon recoil — a third of the damage dealt comes back on Dondozo.
  //    Cast again with a Tatsugiri sheltering in its mouth (canon Commander) and the same crash hits harder.
  {
    const slot = companionMovesFor('dondozo').findIndex((m) => m.id === 'waveCrash') as 0 | 1;
    const crashOnce = (commanded: boolean) => {
      const gen = generateEcosystem(getLevel(3), 31); const eco = new Ecosystem(gen, hp);
      const dz0 = eco.addPartner('dondozo', 0);
      const p = P(dz0.x + 3, dz0.y, dz0.z); // the trainer stands by the companion (a far trainer pulls it away within the first second)
      const prey = [...eco.alive].filter((e) => e.role !== 'partner' && !e.isBoss && e.state !== 'ko' && !underSand(e)).sort((a, b) => b.maxHp - a.maxHp)[0];
      for (let i = 0; i < 30; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
      const dz = eco.byId.get(dz0.id)!;
      prey.x = dz.x + 5; prey.y = dz.y; prey.z = dz.z; prey.vx = prey.vy = prey.vz = 0; prey.hp = prey.maxHp;
      prey.mcd[0] = prey.mcd[1] = 99; // no casts of its own: a Gyarados that Dives under the arriving wave is unreachable, by design
      if (commanded) {
        const tat = eco.spawn({ speciesId: 'tatsugiri', role: 'solo', groupIndex: -1, ambient: true, zone: dz.zone, pos: { x: dz.x, y: dz.y, z: dz.z } });
        tat.pairBossId = dz.id; tat.shelterT = 1; // in Dondozo's mouth
      }
      dz.mcd[slot] = 0;
      const hp0 = dz.hp;
      const cast = eco.moves.cast(dz, slot, { kind: 'entity', id: prey.id });
      let hits = 0, dmg = 0, recoil = -1, hpAtRecoil = -1, wave = false, surge = 0, released = -1, tHit = -1;
      for (let i = 0; i < 60 * 2 && hits === 0; i++) { // stop on the hit frame, before the prey can answer
        eco.update(1 / 60, p, 0);
        if (released < 0 && eco.moves.visuals.some((v) => v.active && v.kind === 'wave' && v.style === 'crash' && v.casterId === dz.id)) released = i;
        surge = Math.max(surge, Math.hypot(dz.vx, dz.vy, dz.vz));
        for (const ev of eco.drainEvents()) {
          if (ev.type === 'moveHit' && ev.casterId === dz.id && ev.targetId === prey.id && ev.moveId === 'waveCrash') { hits++; dmg += ev.damage; }
          if (ev.type === 'moveRecoil' && ev.entityId === dz.id && ev.moveId === 'waveCrash') { recoil = ev.damage; hpAtRecoil = dz.hp; }
        }
        if (hits) { wave = eco.moves.visuals.some((v) => v.active && v.kind === 'wave' && v.style === 'crash' && v.casterId === dz.id); tHit = released >= 0 ? (i - released) / 60 : -1; }
      }
      return { cast, hits, dmg, recoil, hpDrop: hp0 - hpAtRecoil, wave, surge, prey, tHit };
    };
    const plain = crashOnce(false), led = crashOnce(true);
    const recoilRight = plain.recoil === Math.max(1, Math.round(plain.dmg * (mv.recoil ?? 0))) && plain.hpDrop === plain.recoil;
    const timing = Math.abs(plain.tHit - WC.CREST_FOR * WC.HIT_AT) < 3 / 60; // the hit lands when the wave arrives, not at the release
    if (plain.cast && led.cast && plain.hits === 1 && led.hits === 1 && recoilRight && plain.wave && plain.surge > 8 && timing && led.dmg > plain.dmg * 1.2)
      ok(`wave crash: Dondozo drove its wave into a ${plain.prey.species.name} at ${plain.surge.toFixed(0)} m/s, the hit landing ${plain.tHit.toFixed(2)} s after the release for ${plain.dmg} HP with ${plain.recoil} back in recoil — with Tatsugiri in its mouth the same crash did ${led.dmg}`);
    else fail(`wave crash wild: cast ${plain.cast}/${led.cast}, hits ${plain.hits}/${led.hits}, dmg ${plain.dmg}/${led.dmg}, recoil ${plain.recoil} (hp drop ${plain.hpDrop}), wave ${plain.wave}, surge ${plain.surge.toFixed(1)}, tHit ${plain.tHit}`);
  }
  // c. Basculegion carries the same move: a Basculegion companion's crash lands once with its 'crash' wave keyed to it
  //    (its own look reads that key), takes the canon recoil, and the hit arrives with the wave, not at the release
  {
    const gen = generateEcosystem(getLevel(4), 33); const eco = new Ecosystem(gen, hp); eco.rollKits = false; // the scenario casts a NAMED move: the fixed signature kit
    const bg0 = eco.addPartner('basculegion', 0);
    const p = P(bg0.x + 3, bg0.y, bg0.z);
    const prey = [...eco.alive].filter((e) => e.role !== 'partner' && !e.isBoss && e.state !== 'ko' && !underSand(e)).sort((a, b) => b.maxHp - a.maxHp)[0];
    for (let i = 0; i < 30; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
    const bg = eco.byId.get(bg0.id)!;
    prey.x = bg.x + 5; prey.y = bg.y; prey.z = bg.z; prey.vx = prey.vy = prey.vz = 0; prey.hp = prey.maxHp; prey.mcd[0] = prey.mcd[1] = 99;
    const slot = companionMovesFor('basculegion').findIndex((m) => m.id === 'waveCrash') as 0 | 1;
    bg.mcd[slot] = 0;
    const cast = eco.moves.cast(bg, slot, { kind: 'entity', id: prey.id });
    let hits = 0, dmg = 0, recoil = 0, released = -1, tHit = -1, keyed = false;
    for (let i = 0; i < 60 * 2 && hits === 0; i++) {
      eco.update(1 / 60, p, 0);
      const wv = eco.moves.visuals.find((v) => v.active && v.kind === 'wave' && v.style === 'crash');
      if (wv && released < 0) { released = i; keyed = wv.casterId === bg.id; }
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'moveHit' && ev.casterId === bg.id && ev.targetId === prey.id && ev.moveId === 'waveCrash') { hits++; dmg += ev.damage; tHit = released >= 0 ? (i - released) / 60 : -1; }
        if (ev.type === 'moveRecoil' && ev.entityId === bg.id) recoil += ev.damage;
      }
    }
    if (cast && slot >= 0 && hits === 1 && keyed && recoil === Math.max(1, Math.round(dmg * (mv.recoil ?? 0))) && Math.abs(tHit - WC.CREST_FOR * WC.HIT_AT) < 3 / 60)
      ok(`wave crash: Basculegion's surge (its own look, keyed to it) hit a ${prey.species.name} ${tHit.toFixed(2)} s after the release for ${dmg} HP, ${recoil} of it back in recoil`);
    else fail(`wave crash basculegion: cast ${cast}, slot ${slot}, hits ${hits}, keyed ${keyed}, dmg ${dmg}, recoil ${recoil}, tHit ${tHit}`);
  }
  // b. the trainer is rammed too: a wild Dondozo wave-crashes the player — one hit, recoil taken — and at 1 HP the recoil
  //    stops at the floor instead of knocking it out (RECOIL_FLOOR_HP)
  {
    const gen = generateEcosystem(getLevel(3), 32); const eco = new Ecosystem(gen, hp);
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const dz = eco.spawn({ speciesId: 'dondozo', role: 'solo', groupIndex: -1, ambient: true, zone: eco.alive[0].zone, pos: { x: p.x + 6, y: p.y, z: p.z } });
    for (let i = 0; i < 60 * 3; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
    const slot = movesFor('dondozo').findIndex((m) => m.id === 'waveCrash') as 0 | 1;
    const castAt = (hpNow: number) => {
      for (let i = 0; i < 60 * 3 && eco.moves.charges().some((c) => c.casterId === dz.id); i++) eco.update(1 / 60, p, 0); // let a cast of its own finish first
      eco.drainEvents();
      dz.x = p.x + 6; dz.y = p.y; dz.z = p.z; dz.vx = dz.vy = dz.vz = 0; dz.hp = hpNow; dz.mcd[slot] = 0;
      const cast = eco.moves.cast(dz, slot, { kind: 'player' });
      let hit = 0, recoil = 0;
      for (let i = 0; i < 60 * 2 && hit === 0; i++) { eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) { if (ev.type === 'playerHit' && ev.casterId === dz.id && ev.moveId === 'waveCrash') hit++; if (ev.type === 'moveRecoil' && ev.entityId === dz.id) recoil += ev.damage; } }
      return { cast, hit, recoil, hp: dz.hp, state: dz.state };
    };
    const full = castAt(dz.maxHp), floor = castAt(1);
    // (a wild regenerates a little HP between the set-up and the hit, so the floor case may lose that sliver and no more)
    if (full.cast && full.hit === 1 && full.recoil >= 1 && full.hp <= dz.maxHp - full.recoil + 1 && floor.cast && floor.hit === 1 && floor.recoil < full.recoil * 0.5 && floor.hp >= WC.RECOIL_FLOOR_HP && floor.state !== 'ko')
      ok(`wave crash: a wild Dondozo rammed the trainer — one hit, ${full.recoil} HP of recoil — and at 1 HP the recoil stopped at the floor: no move knocks out its own user`);
    else fail(`wave crash trainer: ${JSON.stringify({ full, floor })}`);
  }
}

console.log('\nWhirlpool (WHIRLPOOL)');
{
  const { WHIRLPOOL: W } = await import('@/data/combatConfig');
  const { companionMovesFor, movesFor } = await import('@/data/moves');
  const { underSand } = await import('@/engine/ai/types');
  const P = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable: true });
  // a. a Starmie companion whirls a wild: trapped for 2–4 spins, one lap of the funnel per spin, rolled over, drained for half the hit once per spin
  {
    const gen = generateEcosystem(getLevel(3), 21); const eco = new Ecosystem(gen, hp); eco.rollKits = false; // the scenario casts a NAMED move: the fixed signature kit
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const star = eco.addPartner('starmie', 0);
    const slot = companionMovesFor('starmie').findIndex((m) => m.id === 'whirlpool') as 0 | 1;
    // a sturdy wild (the biggest HP on the reef that is not a boss or the team), so five drains leave it standing
    const prey = [...eco.alive].filter((e) => e.role !== 'partner' && !e.isBoss && e.state !== 'ko' && !underSand(e)).sort((a, b) => b.maxHp - a.maxHp)[0];
    prey.x = star.x + 4; prey.y = star.y; prey.z = star.z; prey.vx = prey.vy = prey.vz = 0; prey.hp = prey.maxHp;
    const hp0 = prey.hp;
    eco.update(1 / 60, p, 0); eco.drainEvents();
    star.mcd[slot] = 0; // fresh out of the ball its moves may still be cooling
    const cast = eco.moves.cast(star, slot, { kind: 'entity', id: prey.id });
    let trapped = false, hits = 0, turns = 0, dur = 0, maxR = 0, minR = Infinity, stunned = false, spinsSeen = 0, lastAng = 0, drains: number[] = [];
    for (let i = 0; i < 60 * 8 && !(trapped && prey.trap.t <= 0); i++) {
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) if (ev.type === 'moveHit' && ev.casterId === star.id && ev.targetId === prey.id && ev.moveId === 'whirlpool') { hits++; drains.push(ev.damage); }
      if (prey.trap.t > 0) {
        if (!trapped) { trapped = true; turns = prey.trap.turns; dur = prey.trap.dur; }
        if (prey.stunT > 0) stunned = true;
        if (prey.trap.t < prey.trap.dur - 1 / 60) { const r = Math.hypot(prey.x - prey.trap.cx, prey.z - prey.trap.cz); maxR = Math.max(maxR, r); minR = Math.min(minR, r); } // from the first whirled frame on
        const ang = Math.atan2(prey.z - prey.trap.cz, prey.x - prey.trap.cx); if (ang < lastAng - Math.PI) spinsSeen++; lastAng = ang; // each wrap past −π is a lap
      }
    }
    const want = prey.species.size * W.ORBIT_R_MULT;
    const drained = hp0 - prey.hp;
    const spinDrains = drains.slice(1); // the opening hit rolls its own variance; every spin repeats one drain
    const everyDrainEqual = spinDrains.length > 0 && spinDrains.every((d) => d === spinDrains[0]);
    const spinDrainsHalved = spinDrains.length > 0 && spinDrains[0] <= Math.ceil(drains[0] * W.SPIN_DRAIN_MULT) + 1; // each spin drains SPIN_DRAIN_MULT of a hit (the hit rolls its own variance; +1 for rounding)
    const sumDrains = drains.reduce((a, b) => a + b, 0);
    if (cast && trapped && turns >= W.TURNS[0] && turns <= W.TURNS[1] && Math.abs(dur - turns * W.TURN_SECONDS) < 1e-6 && stunned && hits === turns + 1 && everyDrainEqual && spinDrainsHalved && Math.abs(maxR - want) < want * 0.25 && Math.abs(minR - want) < want * 0.25 && spinsSeen >= turns - 1 && drained >= sumDrains * 0.8)
      ok(`whirlpool: ${prey.species.name} was whirled ${turns} turns (${dur.toFixed(1)} s) round a ${want.toFixed(2)} m funnel, stunned throughout, drained ${drains[0]} HP on the hit and ${spinDrains[0]} on every spin (${drained.toFixed(0)} of ${hp0} HP in all)`);
    else fail(`whirlpool wild: cast ${cast}, trapped ${trapped}, turns ${turns}, dur ${dur}, stunned ${stunned}, hits ${hits}, drains ${drains.join('/')}, orbit ${minR.toFixed(2)}–${maxR.toFixed(2)} (want ${want.toFixed(2)}), spins ${spinsSeen}, drained ${drained}`);
  }
  // b. the trainer is whirled too: a wild Seadra casts it at the player and the session hook fires with the per-spin drain
  {
    const gen = generateEcosystem(getLevel(1), 22); const eco = new Ecosystem(gen, hp); eco.rollKits = false; // the scenario casts a NAMED move: the fixed signature kit
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const seadra = eco.spawn({ speciesId: 'seadra', role: 'solo', groupIndex: -1, ambient: true, zone: eco.alive[0].zone, pos: { x: p.x + 5, y: p.y, z: p.z } });
    let trapDmg = -1, hit = 0;
    for (let i = 0; i < 60 * 3; i++) eco.update(1 / 60, p, 0); eco.drainEvents(); // past the throw's grace, cooldowns ticking
    eco.onPlayerTrap = (_c, moveId, dmg) => { if (moveId === 'whirlpool') trapDmg = dmg; }; // armed only now: the Seadra may have had a go on its own during the warm-up
    const slot = movesFor('seadra').findIndex((m) => m.id === 'whirlpool') as 0 | 1;
    seadra.mcd[slot] = 0;
    const cast = eco.moves.cast(seadra, slot, { kind: 'player' });
    const countHits = () => { for (const ev of eco.drainEvents()) if (ev.type === 'playerHit' && ev.casterId === seadra.id && ev.moveId === 'whirlpool') hit++; };
    countHits(); // an instant cast may land inside cast() itself
    for (let i = 0; i < 60 * 3 && trapDmg < 0; i++) { eco.update(1 / 60, p, 0); countHits(); }
    countHits();
    if (cast && hit === 1 && trapDmg > 0) ok(`whirlpool: Seadra's funnel closed on the trainer — the hit landed and the session was told to whirl them (${trapDmg} HP per spin)`);
    else fail(`whirlpool trainer: cast ${cast}, hit ${hit}, trapDmg ${trapDmg}`);
  }
}

// ===================================================================================== Dive
console.log('\nDive (DIVE)');
{
  const { DIVE: D } = await import('@/data/combatConfig');
  const { companionMovesFor, movesFor } = await import('@/data/moves');
  const { underSand, isDiving } = await import('@/engine/ai/types');
  const P = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable: true });
  // a. a Sharpedo companion dives a wild: plunges, crosses unseen (out of the hash, unhittable), bursts out beneath it with ONE hit
  {
    const gen = generateEcosystem(getLevel(3), 23); const eco = new Ecosystem(gen, hp); eco.rollKits = false; // the scenario casts a NAMED move: the fixed signature kit
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const shark = eco.addPartner('sharpedo', 0);
    const slot = companionMovesFor('sharpedo').findIndex((m) => m.id === 'dive') as 0 | 1;
    const prey = [...eco.alive].filter((e) => e.role !== 'partner' && !e.isBoss && e.behavior !== 'bottom' && e.state !== 'ko' && !underSand(e)).sort((a, b) => b.maxHp - a.maxHp)[0];
    prey.x = shark.x + 8; prey.y = shark.y; prey.z = shark.z; prey.vx = prey.vy = prey.vz = 0; prey.hp = prey.maxHp;
    eco.update(1 / 60, p, 0); eco.drainEvents();
    shark.mcd[slot] = 0;
    const cast = eco.moves.cast(shark, slot, { kind: 'entity', id: prey.id });
    const phases: number[] = []; let hits = 0, dmg = 0, hidden = 0, seenInHash = 0, hitGap = -1, hitBelow = false, start = -1, end = -1, t = 0, under = -1, entryMoved = 0;
    for (let i = 0; i < 60 * 5 && !(start >= 0 && !isDiving(shark)); i++) {
      eco.update(1 / 60, p, 0); t += 1 / 60;
      const ph = shark.dive.phase;
      if (ph && phases[phases.length - 1] !== ph) phases.push(ph);
      if (isDiving(shark) && start < 0) start = t;
      if (ph === 1) entryMoved = Math.max(entryMoved, Math.hypot(shark.x - shark.dive.x0, shark.z - shark.dive.z0)); // the plunge goes straight down through the entry pool
      if (ph === 2) {
        hidden++;
        let found = false; eco.hash.query(shark.x, shark.y, shark.z, 3, (e) => { if (e.id === shark.id) found = true; }); if (found) seenInHash++;
        under = shark.dive.dur - D.DOWN - D.UP;
      }
      for (const ev of eco.drainEvents()) if (ev.type === 'moveHit' && ev.casterId === shark.id && ev.targetId === prey.id && ev.moveId === 'dive') {
        hits++; dmg = ev.damage; hitGap = Math.hypot(shark.x - prey.x, shark.z - prey.z); hitBelow = shark.y < prey.y;
      }
      if (start >= 0 && !isDiving(shark)) end = t;
    }
    const dur = end - start, want = D.DOWN + under + D.UP;
    const afterGap = Math.hypot(shark.x - prey.x, shark.z - prey.z);
    if (cast && phases.join() === '1,2,3' && hits === 1 && dmg > 0 && hidden > 0 && seenInHash === 0 && hitGap < 1.5 && hitBelow && under > 0 && under <= D.UNDER_MAX && Math.abs(dur - want) < 0.1 && entryMoved < 0.01 && afterGap < 3)
      ok(`dive: Sharpedo plunged where it stood, crossed ${under.toFixed(2)} s unseen (${hidden} frames out of the hash), burst out ${hitGap.toFixed(2)} m under ${prey.species.name} for ${dmg} HP once, and was back in its own mind after ${dur.toFixed(2)} s`);
    else fail(`dive wild: cast ${cast}, phases ${phases.join()}, hits ${hits}, dmg ${dmg}, hidden ${hidden}, inHash ${seenInHash}, hitGap ${hitGap.toFixed(2)}, below ${hitBelow}, under ${under}, dur ${dur.toFixed(2)} (want ${want.toFixed(2)}), entryMoved ${entryMoved}, afterGap ${afterGap.toFixed(2)}`);
  }
  // b. the trainer can be dived: a wild Sharpedo bursts out beneath them — one hit, and the session is told to lift them
  {
    const gen = generateEcosystem(getLevel(1), 24); const eco = new Ecosystem(gen, hp); eco.rollKits = false; // the scenario casts a NAMED move: the fixed signature kit
    const p = P(gen.playerStart.x, gen.playerStart.y, gen.playerStart.z);
    const shark = eco.spawn({ speciesId: 'sharpedo', role: 'solo', groupIndex: -1, ambient: true, zone: eco.alive[0].zone, pos: { x: p.x + 6, y: p.y, z: p.z } });
    let lifted = 0, hit = 0;
    for (let i = 0; i < 60 * 3; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
    eco.onPlayerDive = (_c, moveId) => { if (moveId === 'dive') lifted++; };
    const slot = movesFor('sharpedo').findIndex((m) => m.id === 'dive') as 0 | 1;
    shark.mcd[slot] = 0;
    const cast = eco.moves.cast(shark, slot, { kind: 'player' });
    const countHits = () => { for (const ev of eco.drainEvents()) if (ev.type === 'playerHit' && ev.casterId === shark.id && ev.moveId === 'dive') hit++; };
    for (let i = 0; i < 60 * 3 && lifted === 0; i++) { eco.update(1 / 60, p, 0); countHits(); }
    for (let i = 0; i < 30; i++) { eco.update(1 / 60, p, 0); countHits(); } // and nothing more lands from that one dive
    if (cast && hit === 1 && lifted === 1) ok(`dive: Sharpedo burst out beneath the trainer — one hit, and the session was told to lift them`);
    else fail(`dive trainer: cast ${cast}, hit ${hit}, lifted ${lifted}`);
  }
}

console.log('\nBoss pacing (USER RULING 2026-12-04: the lunge ends where it lands, bosses close in for contact moves)');
{
  // two minutes against a stationary trainer: every boss attacks (a cast or a charge) at least every 4 s on average,
  // and both of its moves see use — before the pacing pass Dondozo managed 11 casts and Basculegion 8
  const fights: [number, string[], boolean, boolean?][] = [[3, ['dondozo', 'tatsugiri'], false], [4, ['basculegion'], true], [4, ['wailord'], false], [4, ['kyogre'], false], [4, ['kyogre'], false, true]];
  for (const [levelId, ids, shiny, primal] of fights) {
    const gen = generateEcosystem(getLevel(levelId), 11);
    const eco = new Ecosystem(gen, hp);
    const spawned = ids.map((id, i) => eco.spawnBoss(id, 20 + i * 6, (i % 2) * 4, shiny, { primal: !!primal }));
    for (let i = 1; i < spawned.length; i++) spawned[i].pairBossId = spawned[0].id;
    eco.bossesActive = true;
    const lead = spawned[0];
    if (primal) { lead.hp = Math.floor(lead.maxHp * 0.49); for (let i = 0; i < 5 * 60; i++) { eco.update(1 / 60, { x: 0, y: lead.y, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, huntable: true, lureActive: false }, 0); } eco.drainEvents(); if (lead.primal?.state !== 'primal') fail('pacing: the primal Kyogre never reverted'); }
    const p = { x: 0, y: lead.y, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, huntable: true, lureActive: false };
    const casts = new Map<string, number>(); let charges = 0;
    // never a statue (USER REPORT 2026-12-23): the longest the boss sits still outside a telegraph or its own surge's
    // brace, and — the fight's opening — what it has done by 30 s
    const { COMBAT: CFG } = await import('@/data/combatConfig');
    let still = 0, longestStill = 0, early = 0, earlyCharges = 0, firstCast = -1;
    for (let i = 0; i < 120 * 60; i++) {
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'cast' && ev.casterId === lead.id) { casts.set(ev.moveId, (casts.get(ev.moveId) ?? 0) + 1); if (i < 30 * 60) early++; if (firstCast < 0) firstCast = i / 60; }
        if (ev.type === 'bossCharge' && ev.entityId === lead.id) { charges++; if (i < 30 * 60) earlyCharges++; }
      }
      const winding = (lead.state === 'charging' && lead.stateT < CFG.CHARGE_TELEGRAPH + 0.1) || lead.surgeT > 0 || lead.castAt > 0 || lead.gulpT > 0 || lead.primal?.state === 'reverting';
      if (!winding && Math.hypot(lead.vx, lead.vy, lead.vz) < 0.3) { still++; longestStill = Math.max(longestStill, still); } else still = 0;
    }
    if (longestStill / 60 <= 1.2 && early >= 4 && earlyCharges <= 4 && firstCast >= 0 && firstCast < 12) ok(`${primal ? 'Primal ' : ''}${lead.species.name} never stalls: longest ${(longestStill / 60).toFixed(1)} s still outside a wind-up; by 30 s ${early} moves cast (the first at ${firstCast.toFixed(1)} s) and ${earlyCharges} charges`);
    else fail(`${primal ? 'Primal ' : ''}${lead.species.name} stalls: still ${(longestStill / 60).toFixed(1)} s, by 30 s ${early} casts and ${earlyCharges} charges, first cast at ${firstCast.toFixed(1)} s`);
    const total = [...casts.values()].reduce((a, b) => a + b, 0) + charges;
    const both = [...casts.values()].filter((n) => n >= 5).length >= 2;
    const detail = `${[...casts].map(([m, n]) => `${m} ${n}`).join(', ')}, charges ${charges}`;
    const who = `${primal ? 'Primal ' : ''}${lead.species.name}`;
    if (total >= 30 && both) ok(`${who}: ${total} attacks in 120 s (${detail})`);
    else fail(`${who} pacing: ${total} attacks in 120 s, both moves used: ${both} (${detail})`);
  }
}

console.log('\nWailord — the Float Whale (FLOAT_WHALE, USER RULING 2026-12-23: quick, always attacking, hard to kill)');
{
  const { FLOAT_WHALE: W, BOSS_FIGHT_SPEED_MULT: BFS, BOSS_ATK_MULT: RAGE, COMBAT: CFG } = await import('@/data/combatConfig');
  const { kitOf, effectiveRange } = await import('@/engine/sim/moveSystem');
  const site = { x: 40, z: -70 };
  const P = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, lureActive: false, huntable: true });
  /** A Wailord at the open reef with the fight on; the trainer `dist` m south of it at depth `py`. */
  const fight = (seed: number, py = -14, dist = 16) => {
    const gen = generateEcosystem(getLevel(4), seed), eco = new Ecosystem(gen, hp);
    const p = P(site.x, py, site.z + dist);
    eco.update(1 / 60, p, 0);
    const b = eco.spawnBoss('wailord', site.x, site.z, false); eco.bossesActive = true; eco.drainEvents();
    return { eco, p, b, w: b.whale! };
  };
  /** What counts as an attack for the CAST_EVERY rule: a move, a breach's crash, a ram, a Bounce, a gulp charge, a charge at the team. */
  const isAttack = (ev: { type: string; casterId?: number; entityId?: number; phase?: string }, id: number) =>
    (ev.type === 'cast' && ev.casterId === id) || (ev.entityId === id && (ev.type === 'bossBounce' || ev.type === 'bossGulpRun' || ev.type === 'bossRush' || (ev.type === 'bossBreach' && ev.phase === 'splash') || (ev.type === 'bossSound' && ev.phase === 'ram')));

  // a. the kit and the pace: two special moves that both reach from where it circles; it out-swims Kyogre's cruise
  {
    const { b } = fight(11);
    const kit = kitOf(b), reach = kit.map((m) => effectiveRange(b, m) + b.species.size * 0.5 + 0.5);
    const cruise = b.species.speed * 1.5 * BFS * W.PACE, kyogre = getSpecies('kyogre').speed * 1.5 * BFS;
    if (kit[0].id === 'waterSpout' && kit[1].id === 'hydroPump' && kit.every((m) => m.kind === 'damage' && m.category === 'special') && kit[1].range > getMove('bodySlamBoss').range * 3 && reach.every((r) => r >= W.ORBIT_R + 4) && cruise > kyogre && b.maxHp >= hp('wailord') * 3)
      ok(`kit Water Spout + Hydro Pump (both special, reaching ${reach.map((r) => r.toFixed(0)).join(' / ')} m against an orbit of ${W.ORBIT_R} m); fight pace ${cruise.toFixed(2)} against Kyogre's ${kyogre.toFixed(2)}; ${b.maxHp} HP`);
    else fail(`whale kit/pace: ${kit.map((m) => m.id)}, reach ${reach}, cruise ${cruise} vs ${kyogre}, HP ${b.maxHp}`);
  }

  // b. alone with a stationary trainer for two minutes: never longer than CAST_EVERY without an attack; a breach every
  //    BREACH_EVERY s (USER RULING 2026-12-23: "keep it every 6 seconds so it does it constantly"), each followed by a
  //    charge at its prey (R) or, every SOUND_NTH-th, the sounding (S); it keeps moving, and it circles rather than parks
  {
    const { eco, p, b, w } = fight(11);
    let last = eco.time, worst = 0, attacks = 0, travelled = 0, px = b.x, pz = b.z; const bigs: string[] = []; const casts = new Map<string, number>(); const crashes: number[] = [];
    let angle = 0, pa = Math.atan2(b.z - p.z, b.x - p.x);
    for (let i = 0; i < 120 * 60; i++) {
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) {
        if (isAttack(ev, b.id)) { attacks++; worst = Math.max(worst, eco.time - last); last = eco.time; }
        if (ev.type === 'cast' && ev.casterId === b.id) casts.set(ev.moveId, (casts.get(ev.moveId) ?? 0) + 1);
        if (ev.type === 'bossBreach' && ev.phase === 'splash' && !ev.second) { bigs.push('B'); crashes.push(eco.time); }
        if (ev.type === 'bossSound' && ev.phase === 'ram') bigs.push('S');
        if (ev.type === 'bossRush' && ev.entityId === b.id) bigs.push('R');
      }
      travelled += Math.hypot(b.x - px, b.z - pz); px = b.x; pz = b.z;
      const a = Math.atan2(b.z - p.z, b.x - p.x); let da = a - pa; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; angle += Math.abs(da); pa = a;
    }
    worst = Math.max(worst, eco.time - last);
    const seq = bigs.join(''), unit = 'BR'.repeat(W.SOUND_NTH - 1) + 'BS';
    const alt = crashes.length >= 17 && unit.repeat(40).startsWith(seq.slice(0, seq.lastIndexOf('B'))); // (the last breach's follow-up may be past the two minutes)
    const gaps = crashes.slice(1).map((t, i) => t - crashes[i]), mean = gaps.reduce((a, g) => a + g, 0) / gaps.length, longest = Math.max(...gaps), shortest = Math.min(...gaps);
    const beat = Math.abs(mean - W.BREACH_EVERY) < 0.5 && longest < W.BREACH_EVERY + 1.5 && shortest > W.BREACH_EVERY - 1.5;
    const both = (casts.get('waterSpout') ?? 0) >= 10 && (casts.get('hydroPump') ?? 0) >= 10;
    if (worst <= W.CAST_EVERY + 0.02 && alt && beat && both && travelled / 120 > 3 && angle > Math.PI * 4 && w.mode !== undefined)
      ok(`alone with the trainer: ${attacks} attacks in 120 s, never more than ${worst.toFixed(2)} s apart (rule ${W.CAST_EVERY} s); ${crashes.length} breaches, one every ${mean.toFixed(1)} s (${shortest.toFixed(1)}–${longest.toFixed(1)} s; rule ${W.BREACH_EVERY} s), each followed by a charge or a sounding: ${seq}; it swam ${(travelled / 120).toFixed(1)} m/s and went ${(angle / (2 * Math.PI)).toFixed(1)} times round`);
    else fail(`whale rhythm: worst gap ${worst.toFixed(2)} s, ${crashes.length} breaches every ${mean.toFixed(2)} s (${shortest.toFixed(2)}–${longest.toFixed(2)}), bigs ${seq}, casts ${[...casts].map(([m, n]) => `${m} ${n}`)}, ${(travelled / 120).toFixed(1)} m/s, ${(angle / (2 * Math.PI)).toFixed(1)} laps`);
  }

  // c. against a party of six fielded as the game fields it (two at a time, a reserve 2.5 s after a KO, the focus
  //    re-ordered every 0.6 s) and a trainer on the move: the CAST_EVERY rule still holds, and the fight is a fight
  {
    const PARTY = ['kingdra', 'gyarados', 'lanturn', 'starmie', 'blastoise', 'feraligatr'];
    let worstAll = 0; const lines: string[] = []; let lostAll = 0, timeAll = 0, wins = 0, reefAll = 0, answerAll = 0; const seeds = [11, 42, 7, 3, 19];
    for (const seed of seeds) {
      const { eco, p, b } = fight(seed, -16, 16);
      const bench = [...PARTY]; const active: (Entity | null)[] = [null, null]; const sendAt = [-1, -1];
      const send = (slot: number) => { const id = bench.shift(); active[slot] = id ? eco.addPartner(id, slot) : null; };
      send(0); send(1);
      let last = eco.time, worst = 0, lost = 0, t = 0, focusAcc = 0, end = 'timeout';
      for (let i = 0; i < 180 * 60; i++) {
        t = i / 60;
        const a = t * 0.18, nx = site.x + Math.sin(a) * 16, nz = site.z + Math.cos(a) * 16, ny = Math.max(floorY(nx, nz) + 3, -16 + Math.sin(t * 0.3) * 3);
        p.vx = (nx - p.x) * 60; p.vy = (ny - p.y) * 60; p.vz = (nz - p.z) * 60; p.speed = Math.hypot(p.vx, p.vy, p.vz); p.x = nx; p.y = ny; p.z = nz;
        for (let sl = 0; sl < 2; sl++) {
          const e = active[sl];
          if (e && (e.state === 'ko' || e.state === 'removed')) { lost++; eco.removePartner(e.id); active[sl] = null; sendAt[sl] = t + 2.5; }
          if (!active[sl] && sendAt[sl] >= 0 && t >= sendAt[sl]) { sendAt[sl] = -1; send(sl); }
        }
        focusAcc += 1 / 60;
        if (focusAcc >= 0.6) {
          focusAcc = 0;
          for (const e of active) {
            if (!e || e.duelWith !== -1 || e.orderTarget !== -1 || b.shelterT > 0) continue;
            const kit = kitOf(e), slot = ([0, 1] as const).find((k) => eco.moves.ready(e, k) && kit[k].kind === 'damage');
            if (slot !== undefined) { e.orderTarget = b.id; e.orderMove = slot; e.nextThink = eco.time; }
          }
        }
        eco.update(1 / 60, p, 0);
        for (const ev of eco.drainEvents()) if (isAttack(ev, b.id)) { worst = Math.max(worst, eco.time - last); last = eco.time; }
        if (b.state === 'ko' || b.state === 'removed') { end = 'Wailord down'; wins++; break; }
        if (!active[0] && !active[1] && !bench.length) { end = 'party wiped'; break; }
      }
      worstAll = Math.max(worstAll, worst); lostAll += lost; timeAll += t; reefAll += b.whale!.kills;
      answerAll += eco.alive.filter((f) => f.role !== 'partner' && ((f.state === 'retaliate' && f.retaliateTarget === b.id) || f.duelWith === b.id)).length;
      lines.push(`seed ${seed}: ${end} at ${t.toFixed(0)} s, ${lost} companions lost, Wailord at ${Math.round(Math.max(0, b.hp) / b.maxHp * 100)} %`);
    }
    // before the lore (measured 2026-12-23, same party and timing): Wailord down in 2–3 s with no companion lost
    // (the Terror of the Reef, 2026-12-24: the reef it kills on the way costs the team nothing of the above — and nothing answers it)
    if (worstAll <= W.CAST_EVERY + 0.02 && timeAll / seeds.length >= 12 && lostAll / seeds.length >= 2 && reefAll >= seeds.length && answerAll === 0)
      ok(`against a party of six: never more than ${worstAll.toFixed(2)} s without an attack; fights last ${(timeAll / seeds.length).toFixed(0)} s on average and cost ${(lostAll / seeds.length).toFixed(1)} companions (Wailord down in ${wins} of ${seeds.length}); it knocked out ${reefAll} of the reef on the way and no wild turned on it — ${lines.join(' · ')}`);
    else fail(`whale vs party: worst gap ${worstAll.toFixed(2)} s, mean ${(timeAll / seeds.length).toFixed(0)} s, ${(lostAll / seeds.length).toFixed(1)} lost, reef ${reefAll}, answering ${answerAll} — ${lines.join(' · ')}`);
  }

  // d. "when chasing prey": with two companions in reach, its prey is the wounded one
  {
    const { eco, p, b, w } = fight(11);
    const a = eco.addPartner('kingdra', 0), c = eco.addPartner('gyarados', 1);
    c.hp = Math.round(c.maxHp * 0.6);
    eco.update(1 / 60, p, 0);
    const first = w.focusId;
    a.hp = Math.round(a.maxHp * 0.3); c.hp = c.maxHp;
    eco.update(1 / 60, p, 0);
    if (first === c.id && w.focusId === a.id) ok('its prey is the most wounded companion in reach, and it changes prey as that changes');
    else fail(`whale prey: first ${first} (want ${c.id}), then ${w.focusId} (want ${a.id})`);
    void b;
  }

  // e. Bounce: two companions at its hide and it springs away within a moment, throwing them back
  {
    const { eco, p, b, w } = fight(11, -20, 30);
    const a = eco.addPartner('kingdra', 0), c = eco.addPartner('gyarados', 1);
    a.x = b.x + 6; a.y = b.y; a.z = b.z; c.x = b.x - 6; c.y = b.y; c.z = b.z;
    const x0 = b.x, z0 = b.z, ha = a.hp, hc = c.hp; let bounced = -1, thrown = 0;
    for (let i = 0; i < 90 && bounced < 0; i++) { eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (ev.type === 'bossBounce') { bounced = i / 60; thrown = ev.thrown; } }
    for (let i = 0; i < 60; i++) eco.update(1 / 60, p, 0);
    const went = Math.hypot(b.x - x0, b.z - z0);
    if (bounced >= 0 && bounced < 0.5 && thrown === 2 && went > W.BOUNCE_DIST * 0.6 && a.hp < ha && c.hp < hc && w.bounceAt > eco.time)
      ok(`crowded by two companions it Bounced ${bounced.toFixed(2)} s later, ${went.toFixed(0)} m clear, and threw both back (ready again in ${(w.bounceAt - eco.time).toFixed(1)} s)`);
    else fail(`whale bounce: at ${bounced}, thrown ${thrown}, went ${went.toFixed(1)} m, hp ${a.hp}/${ha} ${c.hp}/${hc}`);
  }

  // f. Breaching Shock: the ring does a companion SHOCK_DMG and stuns it near the surface, strikes the trainer there —
  //    and does nothing at all below SHOCK_SAFE_DEPTH
  {
    const run = (py: number) => {
      const { eco, p, b } = fight(11, py, 14);
      eco.bossesActive = false; // the whale holds: only the ring is at work
      const a = eco.addPartner('kingdra', 0);
      for (let i = 0; i < 30; i++) eco.update(1 / 60, p, 0); eco.drainEvents();
      a.y = py; const h0 = a.hp;
      eco.shocks.push({ bossId: b.id, x: p.x + 10, z: p.z, t: 0, hit: new Set<number>() });
      let trainer = 0, stun = 0;
      for (let i = 0; i < 120; i++) { a.y = py; eco.update(1 / 60, p, 0); stun = Math.max(stun, a.stunT); for (const ev of eco.drainEvents()) if (ev.type === 'playerHit' && ev.moveId === 'breach') trainer += ev.damage; }
      return { lost: h0 - a.hp, frac: (h0 - a.hp) / a.maxHp, stun, trainer, left: eco.shocks.length };
    };
    const hi = run(-4), lo = run(-(W.SHOCK_SAFE_DEPTH + 3));
    if (Math.abs(hi.frac - W.SHOCK_DMG) < 0.03 && hi.stun > W.SHOCK_STUN - 0.2 && hi.trainer > 0 && lo.lost <= 0 && lo.stun === 0 && lo.trainer === 0 && hi.left === 0)
      ok(`the shock at ${4} m deep: a companion lost ${Math.round(hi.frac * 100)} % and was stunned ${hi.stun.toFixed(1)} s, the trainer took ${hi.trainer}; at ${W.SHOCK_SAFE_DEPTH + 3} m deep: nothing`);
    else fail(`whale shock: shallow ${JSON.stringify(hi)}, deep ${JSON.stringify(lo)}`);
  }

  // g. the breach herds the reef, and under GULP_HP the gulp charge swallows the herd for its heal — unless the team
  //    breaks the ball first
  {
    const run = (breakIt: boolean) => {
      const { eco, p, b, w } = fight(11, -20, 26);
      for (let i = 0; i < 8; i++) eco.spawn({ speciesId: 'horsea', role: 'solo', groupIndex: -1, ambient: true, zone: b.zone, pos: { x: b.x + 6 + i, y: -10, z: b.z + 8 - i } });
      b.hp = Math.round(b.maxHp * 0.55); w.pod = true; // (the pod is another check's business)
      w.bigAt = eco.time; w.lungs = false; w.bounceAt = eco.time + 99;
      const partner = breakIt ? eco.addPartner('kingdra', 0) : null;
      let herded = 0, broken = 0, runs = 0, eaten = 0, healed = 0, hungry = 0, splashAt = -1;
      for (let i = 0; i < 14 * 60; i++) {
        w.bounceAt = eco.time + 99; if (b.hp > b.maxHp * 0.58) b.hp = Math.round(b.maxHp * 0.55);
        eco.update(1 / 60, p, 0);
        for (const ev of eco.drainEvents()) {
          if (ev.type === 'bossHerd' && ev.phase === 'gather' && splashAt < 0) { herded = ev.count; splashAt = i; if (partner) { const f = eco.byId.get(w.herdIds[0]); if (f) eco.damageAbs(f, 1, partner.id, 'special'); } }
          if (ev.type === 'bossHerd' && ev.phase === 'broken') broken++;
          if (ev.type === 'bossGulpRun') runs++;
          if (ev.type === 'bossGulp' && ev.entityId === b.id) { eaten++; healed += ev.healed; }
          if (ev.type === 'bossHungry') hungry++;
        }
        if (splashAt >= 0 && i > splashAt + 7 * 60) break;
      }
      return { herded, broken, runs, eaten, healed, hungry, per: Math.round(b.maxHp * W.GULP_HEAL) };
    };
    const fed = run(false), starved = run(true);
    if (fed.herded >= 4 && fed.runs === 1 && fed.eaten >= 2 && fed.eaten <= W.GULP_MAX && fed.healed === fed.eaten * fed.per && starved.herded >= 4 && starved.broken === 1 && starved.runs === 0 && starved.eaten === 0)
      ok(`the splash herded ${fed.herded}; the gulp charge swallowed ${fed.eaten} for +${fed.healed} HP (${Math.round(W.GULP_HEAL * 100)} % each, ${W.GULP_MAX} at most); with one herded Pokémon struck by a companion the ball broke and it got nothing`);
    else fail(`whale herd/gulp: fed ${JSON.stringify(fed)}, starved ${JSON.stringify(starved)}`);
  }

  // h. the sounding: an untargetable shadow on the sand, then the ram — it strikes a trainer who stays on the spot and
  //    misses one who swims out of the column after the warning
  {
    const run = (dodge: boolean) => {
      const { eco, p, b, w } = fight(11, -12, 14);
      w.lungs = true; w.bigAt = eco.time; w.bounceAt = eco.time + 99;
      let hidden = 0, targetable = 0, hit = 0, warned = false, minY = 0, rammed = false;
      for (let i = 0; i < 8 * 60 && !(rammed && w.mode === 'brawl'); i++) {
        eco.update(1 / 60, p, 0);
        if (w.mode === 'sound') { hidden++; if (eco.moves.targetPos({ kind: 'entity', id: b.id })) targetable++; minY = Math.min(minY, b.y - floorY(b.x, b.z)); }
        for (const ev of eco.drainEvents()) {
          if (ev.type === 'bossSound' && ev.phase === 'warn') { warned = true; if (dodge) p.x += 14; }
          if (ev.type === 'bossSound' && ev.phase === 'ram') rammed = true;
          if (ev.type === 'playerHit' && ev.moveId === 'ram') hit++;
        }
      }
      return { hidden: hidden / 60, targetable, hit, warned, rammed, lungs: w.lungs };
    };
    const stay = run(false), away = run(true);
    if (Math.abs(stay.hidden - W.SOUND_FOR) < 0.1 && stay.targetable === 0 && stay.warned && stay.rammed && stay.hit === 1 && away.hit === 0 && away.rammed && !stay.lungs)
      ok(`sounding: ${stay.hidden.toFixed(1)} s as an untargetable shadow, the spot locked ${W.RISE_WARN} s ahead; the ram struck a trainer who stayed (once) and missed one who swam aside`);
    else fail(`whale sounding: stay ${JSON.stringify(stay)}, away ${JSON.stringify(away)}`);
  }

  // i. the pod answers once at POD_HP; hurting a Wailmer buys exactly one harder move aimed at the culprit; a Wailmer
  //    that is simply caught buys nothing; the pod never locks a duel
  {
    const { eco, p, b, w } = fight(11, -16, 18);
    const a = eco.addPartner('kingdra', 0), c = eco.addPartner('gyarados', 1);
    eco.update(1 / 60, p, 0); eco.drainEvents();
    w.bigAt = eco.time + 999; w.bounceAt = eco.time + 999;
    b.hp = Math.round(b.maxHp * (W.POD_HP - 0.02));
    let pods = 0, count = 0, roared = 0;
    for (let i = 0; i < 30; i++) { eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (ev.type === 'bossPod') { pods++; count = ev.count; roared = ev.roared; } }
    const softened = a.atkStage === W.ROAR_ATK || c.atkStage === W.ROAR_ATK;
    const wailmer = [...eco.podOf.keys()].map((id) => eco.byId.get(id)!).filter(Boolean);
    // hurt one, twice, before the whale's next move: one protect, not two stacked
    let protects = 0, castsAfter = 0, firstStage = 0, firstTarget = -9, secondStage = 0;
    b.mcd[0] = b.mcd[1] = 9; w.lastCast = eco.time; w.lastAtk = eco.time; // hold its fire for the moment
    eco.damageAbs(wailmer[0], 3, a.id, 'special'); eco.damageAbs(wailmer[0], 3, a.id, 'special');
    const duel = a.duelWith !== -1 || wailmer[0].duelWith !== -1;
    const mult = w.protectMult, culprit = w.protectId;
    for (const ev of eco.drainEvents()) if (ev.type === 'bossProtect') protects++;
    for (let i = 0; i < 6 * 60 && castsAfter < 2; i++) {
      w.bigAt = eco.time + 999; w.bounceAt = eco.time + 999;
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) if (ev.type === 'cast' && ev.casterId === b.id) { castsAfter++; if (castsAfter === 1) { firstStage = b.atkStage; firstTarget = w.focusId; } else secondStage = b.atkStage; }
      if (castsAfter === 1 && b.atkStage !== 1 && eco.time > b.atkStageUntil) b.atkStage = 1;
    }
    // a catch is not an attack
    let afterCatch = 0;
    if (wailmer[1]) { eco.capture(wailmer[1]); for (let i = 0; i < 40; i++) eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (ev.type === 'bossProtect') afterCatch++; }
    // and it happens once: back above and below the line again
    b.hp = b.maxHp; eco.update(1 / 60, p, 0); b.hp = Math.round(b.maxHp * 0.3); for (let i = 0; i < 30; i++) { w.bigAt = eco.time + 999; eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (ev.type === 'bossPod') pods++; }
    if (pods === 1 && count >= W.POD_SIZE && count <= W.POD_MAX && softened && roared >= 1 && protects === 2 && mult === W.PROTECT_ATK && culprit === a.id && !duel && firstStage === W.PROTECT_ATK && firstTarget === a.id && secondStage !== W.PROTECT_ATK && afterCatch === 0)
      ok(`the pod answered once at ${Math.round(W.POD_HP * 100)} % HP: ${count} Wailmer and a Noble Roar on ${roared} companions (×${W.ROAR_ATK}); two blows on a Wailmer bought ONE move at ×${W.PROTECT_ATK}, aimed at the culprit; a caught Wailmer bought none; no duel was locked`);
    else fail(`whale pod: pods ${pods}, count ${count}, softened ${softened}, roared ${roared}, protects ${protects}, mult ${mult}, culprit ${culprit} (want ${a.id}), duel ${duel}, first ×${firstStage} at ${firstTarget}, second ×${secondStage}, afterCatch ${afterCatch}`);
  }

  // j. Amnesia: once, under AMNESIA_HP — Sp. Def × AMNESIA_SPDEF and its Sp. Def armour refilled, for AMNESIA_FOR s
  {
    const { eco, p, b, w } = fight(11, -16, 30);
    w.pod = true;
    const sp0 = b.cs.spDef; b.armor.spDef = 0.7;
    b.hp = Math.round(b.maxHp * (W.AMNESIA_HP - 0.02));
    let starts = 0;
    eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) if (ev.type === 'bossAmnesia' && ev.phase === 'start') starts++;
    const up = b.cs.spDef / sp0, armour = b.armor.spDef;
    let ended = -1; const t0 = eco.time;
    for (let i = 0; i < (W.AMNESIA_FOR + 2) * 60; i++) { b.hp = Math.max(b.hp, Math.round(b.maxHp * 0.3)); eco.update(1 / 60, p, 0); for (const ev of eco.drainEvents()) { if (ev.type === 'bossAmnesia' && ev.phase === 'start') starts++; if (ev.type === 'bossAmnesia' && ev.phase === 'end') ended = eco.time - t0; } }
    if (starts === 1 && Math.abs(up - W.AMNESIA_SPDEF) < 1e-6 && armour === 1 && Math.abs(ended - W.AMNESIA_FOR) < 0.1 && Math.abs(b.cs.spDef - sp0) < 1e-6 && w.amnesia === 2)
      ok(`Amnesia under ${Math.round(W.AMNESIA_HP * 100)} % HP, once: Sp. Def ×${up.toFixed(2)} with the armour refilled, back to normal after ${ended.toFixed(1)} s`);
    else fail(`whale amnesia: starts ${starts}, ×${up}, armour ${armour}, ended ${ended}, spDef ${b.cs.spDef} vs ${sp0}, state ${w.amnesia}`);
  }

  // l. the charge at the team (USER RULING 2026-12-23: "increase its charge towards the companion team more"): after a
  //    crash it runs its prey down — a companion takes RUSH_DMG and is thrown aside; with no team it is a straight line
  //    at the trainer, which strikes one who stays and misses one who swims out of it
  {
    const run = (mode: 'companion' | 'stay' | 'aside') => {
      const { eco, p, b, w } = fight(11, -12, 14);
      w.bigAt = eco.time; w.herdAt = eco.time + 999;
      const a = mode === 'companion' ? eco.addPartner('kingdra', 0) : null;
      let rushes = 0, target = -9, after = -1, hit = 0, lost = 0, thrown = false, struck = false, crash = -1;
      for (let i = 0; i < 12 * 60 && !(rushes === 1 && w.mode !== 'rush'); i++) {
        w.bounceAt = eco.time + 99;
        if (a && !struck) a.hp = a.maxHp; // (the crash and its shock are other checks' business)
        const h0 = a ? a.hp : 0;
        eco.update(1 / 60, p, 0);
        if (a && !struck && w.mode === 'rush' && w.struck.includes(a.id)) { struck = true; lost = h0 - a.hp; thrown = a.kbT > 0; }
        for (const ev of eco.drainEvents()) {
          if (ev.type === 'bossBreach' && ev.phase === 'splash') crash = eco.time;
          if (ev.type === 'bossRush' && ev.entityId === b.id) {
            rushes++; target = ev.targetId; after = eco.time - crash;
            if (mode === 'aside') { const lx = p.x - ev.x, lz = p.z - ev.z, ll = Math.hypot(lx, lz) || 1; p.x += -lz / ll * 14; p.z += lx / ll * 14; }
          }
          if (ev.type === 'playerHit' && ev.moveId === 'rush') hit++;
        }
      }
      return { rushes, target, wantTarget: a ? a.id : -2, after, hit, lost, want: a ? Math.round(a.maxHp * W.RUSH_DMG) : 0, thrown, struck };
    };
    const team = run('companion'), stay = run('stay'), aside = run('aside');
    if (team.rushes === 1 && team.target === team.wantTarget && Math.abs(team.after - W.RUSH_AFTER) < 0.1 && team.struck && team.lost >= team.want && team.thrown
      && stay.rushes === 1 && stay.target === -2 && stay.hit === 1 && aside.rushes === 1 && aside.hit === 0)
      ok(`the charge at the team: ${team.after.toFixed(1)} s after the crash it ran its prey down — the companion lost ${team.lost} HP (${Math.round(W.RUSH_DMG * 100)} % is ${team.want}) and was thrown aside; alone with the trainer it charged them in a straight line, striking one who stayed (once) and missing one who swam out of it`);
    else fail(`whale charge: team ${JSON.stringify(team)}, stay ${JSON.stringify(stay)}, aside ${JSON.stringify(aside)}`);
  }

  // k. too big to be held: a Whirlpool does not spin it and a long stun is cut to STUN_CAP
  {
    const { eco, p, b } = fight(11);
    b.stunT = 3; b.trap = { ...b.trap, t: 3, dur: 3 };
    eco.update(1 / 60, p, 0);
    if (b.stunT <= W.STUN_CAP && b.trap.t === 0) ok(`a 3 s stun on it is cut to ${W.STUN_CAP} s and a Whirlpool cannot hold it`);
    else fail(`whale hold: stun ${b.stunT}, trap ${b.trap.t}`);
  }
  // m. THE TERROR OF THE REEF (USER REQUEST 2026-12-24) — the reef runs: wilds beside the fighting whale bolt away from
  //    it; beside a whale that is not fighting nothing runs; and once it is down the reef is let go
  {
    const run = (on: boolean) => {
      const { eco, p, b, w } = fight(11, -16, 16);
      eco.update(1 / 60, p, 0);
      eco.bossesActive = on;
      const mine = [0, 1, 2, 3, 4, 5].map((i) => { const a = i / 6 * Math.PI * 2; return eco.spawn({ speciesId: i % 2 ? 'horsea' : 'carvanha', role: 'solo', groupIndex: -1, ambient: true, zone: b.zone, pos: { x: b.x + Math.cos(a) * 9, y: b.y + (i % 3 - 1) * 2, z: b.z + Math.sin(a) * 9 } }); });
      const dist = (f: Entity) => Math.hypot(f.x - b.x, f.y - b.y, f.z - b.z), d0 = mine.map(dist);
      let scared = 0, away = 0;
      for (let i = 0; i < 3 * 60; i++) {
        w.bigAt = eco.time + 99; w.bounceAt = eco.time + 99; w.snapNext = eco.time + 99; // (only its presence is at work here)
        eco.update(1 / 60, p, 0);
        if (i === 60) { scared = mine.filter((f) => eco.fear.has(f.id)).length; away = mine.filter((f) => (f.x - b.x) * f.vx + (f.y - b.y) * f.vy + (f.z - b.z) * f.vz > 0 && Math.hypot(f.vx, f.vy, f.vz) > f.species.burst * 0.8).length; }
      }
      const gained = mine.map((f, i) => dist(f) - d0[i]);
      const all = eco.fear.size;
      eco.knockOut(b);
      for (let i = 0; i < 60; i++) eco.update(1 / 60, p, 0);
      return { scared, away, gained: Math.min(...gained), far: mine.filter((f) => dist(f) > W.FEAR_R).length, all, after: eco.fear.size };
    };
    const on = run(true), off = run(false);
    if (on.scared === 6 && on.away === 6 && on.gained > 4 && on.far >= 5 && on.after === 0 && off.scared === 0 && off.all === 0)
      ok(`the reef runs: six wilds 9 m from the fighting whale all bolted straight away from it at their burst (the slowest had gained ${on.gained.toFixed(0)} m in 3 s, ${on.far} of 6 beyond its ${W.FEAR_R} m; ${on.all} of the reef running in all) — beside a whale that is not fighting none ran, and once it was down the reef was let go`);
    else fail(`whale fear: fighting ${JSON.stringify(on)}, dormant ${JSON.stringify(off)}`);
  }

  // n. the Maw: its jaws open on the three nearest wilds, the draught brings them in, and SNAP_LEAD s later all three
  //    are bitten — knocked out by Wailord (bodies, not swallowed), each feeding it REEF_BITE_HEAL, and nothing fights back
  {
    const { eco, p, b, w } = fight(11, -16, 16);
    eco.update(1 / 60, p, 0);
    b.hp = Math.round(b.maxHp * 0.7); const hp0 = b.hp;
    const mine = [0, 1, 2].map((i) => eco.spawn({ speciesId: 'magikarp', role: 'solo', groupIndex: -1, ambient: true, zone: b.zone, pos: { x: b.x + 6 + i * 2, y: b.y + i - 1, z: b.z + 4 - i * 4 } }));
    const ids = new Set(mine.map((f) => f.id));
    let snapAt = -1, count = 0, kos = 0, gulps = 0; const bites: number[] = [];
    for (let i = 0; i < 3 * 60; i++) {
      w.bigAt = eco.time + 99; w.bounceAt = eco.time + 99; if (snapAt < 0) w.snapNext = eco.time;
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) {
        if (ev.type === 'bossSnap' && snapAt < 0) { snapAt = eco.time; count = ev.count; }
        if (ev.type === 'bossMaul' && ev.how === 'bite' && ids.has(ev.victimId)) bites.push(eco.time - snapAt);
        if (ev.type === 'ko' && ids.has(ev.entityId) && ev.bySpeciesId === 'wailord') kos++;
        if (ev.type === 'bossGulp') gulps++;
      }
      if (bites.length === 3) break;
    }
    const answering = eco.alive.filter((f) => f.role !== 'partner' && ((f.state === 'retaliate' && f.retaliateTarget === b.id) || f.duelWith === b.id)).length;
    const fed = (b.hp - hp0) / b.maxHp;
    if (count === 3 && bites.length === 3 && bites.every((t) => Math.abs(t - W.SNAP_LEAD) < 0.05) && kos === 3 && w.kills >= 3 && gulps === 0 && Math.abs(fed - 3 * W.REEF_BITE_HEAL) < 0.01 && answering === 0)
      ok(`the Maw: its jaws opened on the three Magikarp nearest its mouth, the draught brought them in, and ${bites[0].toFixed(2)} s later all three were bitten — knocked out by Wailord (bodies, not swallowed), +${Math.round(fed * 100)} % HP for the three, and nothing turned on it`);
    else fail(`whale maw: caught ${count}, bites ${JSON.stringify(bites)}, kos ${kos}, kills ${w.kills}, gulps ${gulps}, hp ${hp0} → ${Math.round(b.hp)}, answering ${answering}`);
  }

  // o. crushed, shocked and run down: a wild under the crash is knocked out (not one below SHOCK_SAFE_DEPTH), one the
  //    ring reaches near the surface loses REEF_SHOCK_DMG and is stunned; a wild in the lane of its charge takes
  //    REEF_RAM_DMG, one beside the lane nothing
  {
    const hold = (f: Entity, x: number, y: number, z: number) => { f.x = x; f.y = y; f.z = z; f.vx = f.vy = f.vz = 0; f.stunT = 5; };
    const wild = (eco: Ecosystem, b: Entity) => eco.spawn({ speciesId: 'magikarp', role: 'solo', groupIndex: -1, ambient: true, zone: b.zone, pos: { x: b.x, y: b.y, z: b.z } });
    // the crash, by its own leap (the last moment of the arc), going down on that breath so that no bite follows
    const { eco, p, b, w } = fight(11, -30, 40);
    eco.update(1 / 60, p, 0);
    const lx = b.x + 5, lz = b.z, top = -Math.max(0.8, b.species.size * 0.45);
    const under = wild(eco, b), deep = wild(eco, b), ringed = wild(eco, b);
    hold(under, lx + 2, -6, lz); hold(deep, lx - 2, -(W.SHOCK_SAFE_DEPTH + 4), lz); hold(ringed, lx + 15, -4, lz); ringed.stunT = 0;
    w.mode = 'air'; w.t = 0; w.dur = 0.2; w.x0 = b.x; w.y0 = top; w.z0 = b.z; w.x1 = lx; w.y1 = top; w.z1 = lz; w.h = 2; w.chain = 0; w.beat = W.SOUND_NTH - 1;
    const hDeep = deep.hp, hRing = ringed.hp; let crush = 0, stun = -1;
    for (let i = 0; i < 90; i++) {
      if (under.state !== 'ko') hold(under, lx + 2, -6, lz); hold(deep, lx - 2, -(W.SHOCK_SAFE_DEPTH + 4), lz);
      if (ringed.hp >= hRing - 1) { hold(ringed, lx + 15, -4, lz); ringed.stunT = 0; } // (kept in place, unstunned, until the ring arrives: the stun it is left with is the ring's own)
      eco.update(1 / 60, p, 0);
      for (const ev of eco.drainEvents()) if (ev.type === 'bossMaul' && ev.how === 'crush' && ev.victimId === under.id) crush++;
      if (ringed.hp < hRing - 1 && stun < 0) stun = ringed.stunT;
    }
    const ringFrac = (hRing - ringed.hp) / ringed.maxHp;
    // the charge, set off by hand down the +x axis
    const c = fight(11, -30, 40); c.eco.update(1 / 60, c.p, 0);
    const inLane = wild(c.eco, c.b), beside = wild(c.eco, c.b);
    const cy = c.b.y, cx = c.b.x, cz = c.b.z, pr = c.b.species.size * 0.55 + 1.1;
    c.w.mode = 'rush'; c.w.t = 0; c.w.h = 1; c.w.x0 = 1; c.w.y0 = 0; c.w.z0 = 0; c.w.x1 = cx + 14; c.w.y1 = cy; c.w.z1 = cz; c.w.struck.length = 0; c.w.rushId = -2;
    const hBeside = beside.hp, hLane = inLane.hp; let ram = 0;
    for (let i = 0; i < 80 && c.w.mode === 'rush'; i++) {
      c.w.bounceAt = c.eco.time + 99;
      if (inLane.state !== 'ko') hold(inLane, cx + 10, cy, cz + 2); hold(beside, cx + 10, cy, cz + pr + 4);
      c.eco.update(1 / 60, c.p, 0);
      for (const ev of c.eco.drainEvents()) if (ev.type === 'bossMaul' && ev.how === 'ram' && ev.victimId === inLane.id) ram++;
    }
    const laneFrac = (hLane - Math.max(0, inLane.hp)) / inLane.maxHp;
    if (crush === 1 && under.state === 'ko' && deep.hp >= hDeep - 1 && Math.abs(ringFrac - W.REEF_SHOCK_DMG) < 0.04 && stun > W.SHOCK_STUN - 0.2 && stun <= W.SHOCK_STUN + 0.01 && laneFrac >= Math.min(1, W.REEF_RAM_DMG) - 0.01 && (W.REEF_RAM_DMG < 1 || (ram === 1 && inLane.state === 'ko')) && beside.hp >= hBeside - 1)
      ok(`crushed, shocked and run down: the Magikarp under its crash was knocked out (the one ${W.SHOCK_SAFE_DEPTH + 4} m down was not touched); the ring took ${Math.round(ringFrac * 100)} % from one at 4 m deep and stunned it ${stun.toFixed(1)} s; its charge took ${Math.round(laneFrac * 100)} % from the one in its lane and nothing from the one ${Math.round(pr + 4)} m to the side`);
    else fail(`whale on the reef: crush ${crush} (${under.state}), deep ${hDeep} → ${Math.round(deep.hp)}, ring ${ringFrac.toFixed(2)} stun ${stun.toFixed(2)}, lane ${laneFrac.toFixed(2)} ram ${ram} (${inLane.state}), beside ${hBeside} → ${Math.round(beside.hp)}`);
  }
  void RAGE; void CFG;
}

console.log('\nPrimal Reversion (USER DECISIONS 2026-12-04: half of L4 dives, at half HP, drains the reef, surges to 65%, the Primordial Sea, whirlpools)');
{
  const { PRIMAL, BOSS_TUNING, BOSS_ATK_MULT, WHIRLPOOL } = await import('@/data/combatConfig');
  const { toCombatStats } = await import('@/pokeapi/hp');
  const gen = generateEcosystem(getLevel(4), 11);
  const eco = new Ecosystem(gen, hp);
  const partner = eco.addPartner('hooh', 0);
  const k = eco.spawnBoss('kyogre', 20, 0, false, { primal: true });
  eco.bossesActive = true;
  // the reef around the fight: wilds within DRAIN_R of Kyogre are what it will drain
  const p = { x: 0, y: k.y, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, huntable: true, lureActive: false, trapped: false };
  partner.x = 4; partner.y = k.y; partner.z = 0;
  let traps = 0; eco.onPlayerTrap = () => { traps++; };
  const step = (n: number, evs?: ReturnType<typeof eco.drainEvents>) => { for (let i = 0; i < n; i++) { eco.update(1 / 60, p, 0); if (evs) evs.push(...eco.drainEvents()); } };
  step(60); eco.drainEvents();
  const wildsNear = eco.alive.filter((w) => !w.isBoss && w.role !== 'partner' && Math.hypot(w.x - k.x, w.y - k.y, w.z - k.z) < PRIMAL.DRAIN_R).length;
  const atk0 = k.cs.spAtk, max0 = k.maxHp;
  // the trigger: the first tick under half HP begins the reversion, and it attacks nothing while it reverts
  k.hp = Math.floor(k.maxHp * 0.49);
  const evs: ReturnType<typeof eco.drainEvents> = [];
  step(1, evs);
  const began = evs.some((ev) => ev.type === 'bossPrimal' && ev.phase === 'begin');
  if (began && k.primal?.state === 'reverting') ok('under half HP the fated Kyogre begins its reversion within a tick'); else fail(`reversion did not begin: ${JSON.stringify(k.primal)}`);
  step(Math.round(PRIMAL.REVERT_T * 60) - 1, evs);
  const castsDuring = evs.filter((ev) => ev.type === 'cast' && ev.casterId === k.id).length;
  const drains = evs.filter((ev) => ev.type === 'bossPrimal' && ev.phase === 'drain');
  const koIds = new Set(evs.filter((ev) => ev.type === 'ko' && ev.bySpeciesId === 'kyogre').map((ev) => (ev as { entityId: number }).entityId));
  const allFainted = drains.every((d) => d.type === 'bossPrimal' && koIds.has(d.victimId!));
  const partnerDrained = drains.some((d) => d.type === 'bossPrimal' && d.victimId === partner.id) || partner.state === 'ko';
  if (castsDuring === 0) ok('it casts nothing through the telegraph'); else fail(`cast ${castsDuring} times while reverting`);
  if (drains.length >= 1 && drains.length <= PRIMAL.DRAIN_MAX && allFainted && !partnerDrained) ok(`drained ${drains.length} of the ${wildsNear} wilds in reach (each fainted, the companion untouched)`);
  else fail(`drains ${drains.length}, all fainted ${allFainted}, wilds near ${wildsNear}, partner drained ${partnerDrained}`);
  step(2, evs);
  const done = evs.some((ev) => ev.type === 'bossPrimal' && ev.phase === 'done');
  const t = BOSS_TUNING.kyogre, prim = toCombatStats(PRIMAL.STATS);
  const wantAtk = combatStatsOfSim('kyogre').spAtk * (PRIMAL.STATS.spAtk / SPECIES.kyogre.fallbackStats.spAtk) * t.atk * BOSS_ATK_MULT, wantMax = Math.round(prim.maxHp * t.hp);
  if (done && k.primal?.state === 'primal') ok('the true form after REVERT_T'); else fail(`not primal after the telegraph: ${JSON.stringify(k.primal)}`);
  if (Math.abs(k.scaleMul - PRIMAL.SCALE) < 1e-6) ok(`drawn ${PRIMAL.SCALE}× (${(k.species.size * PRIMAL.SCALE).toFixed(1)} m)`); else fail(`scaleMul ${k.scaleMul}`);
  if (Math.abs(k.cs.spAtk - wantAtk) < 1e-6 && k.maxHp === wantMax && k.cs.spAtk > atk0 && k.maxHp > max0) ok(`primal stats through the boss tuning: Sp. Atk ${Math.round(atk0)} → ${Math.round(k.cs.spAtk)}, max HP ${max0} → ${k.maxHp}`);
  else fail(`stats: spAtk ${k.cs.spAtk} (want ${wantAtk}), maxHp ${k.maxHp} (want ${wantMax})`);
  if (k.hp >= Math.round(k.maxHp * PRIMAL.HEAL_TO) && k.hp <= Math.round(k.maxHp * 0.75)) ok(`HP surged to ${Math.round(100 * k.hp / k.maxHp)}% of the primal pool (${k.hp}/${k.maxHp}, from ${Math.round(100 * 0.49 * max0 / max0)}% of ${max0})`); else fail(`hp ${k.hp}/${k.maxHp} (was ${Math.floor(max0 * 0.49)}/${max0})`);
  if (eco.primordialSea) ok('the Primordial Sea is up'); else fail('no Primordial Sea');
  // the whirlpools: 3–5, on the ring, none on top of the trainer, all gone after VORTEX_DUR
  const vs = eco.vortices.map((v) => ({ ...v }));
  const dists = vs.map((v) => Math.hypot(v.x - p.x, v.z - p.z));
  if (vs.length >= PRIMAL.VORTEX_N[0] && vs.length <= PRIMAL.VORTEX_N[1] && dists.every((d) => d >= PRIMAL.VORTEX_NEAR - 0.01 && d <= PRIMAL.VORTEX_FAR + 0.01 && d >= PRIMAL.VORTEX_MIN_D)) ok(`${vs.length} whirlpools opened ${dists.map((d) => d.toFixed(1)).join(', ')} m from the trainer`);
  else fail(`vortices ${vs.length}: ${dists.map((d) => d.toFixed(1)).join(', ')}`);
  // the Primordial Sea's rule: Water ×1.25, Fire ×0
  const op = getMove('originPulse'), sf = getMove('sacredFire');
  if (eco.weatherMult(op) === PRIMAL.RAIN_WATER_MULT && eco.weatherMult(sf) === 0 && eco.weatherMult(getMove('thunder')) === 1) ok('Water ×1.25, Fire ×0, the rest as cast'); else fail('weatherMult');
  // the trainer swims into a whirlpool: caught once, then left alone for the grace after release
  step(60); // past the opening breath
  const v0 = eco.vortices[0];
  p.x = v0.x; p.y = v0.y; p.z = v0.z;
  step(1); const t1 = traps; p.trapped = true; step(60); p.trapped = false; step(1); const t2 = traps; step(Math.round(PRIMAL.VORTEX_GRACE * 60) - 2); const t3 = traps; step(10); const t4 = traps;
  if (t1 === 1 && t2 === 1 && t3 === 1 && t4 === 2) ok(`the trainer is caught once, released, left alone for ${PRIMAL.VORTEX_GRACE} s, then caught again`); else fail(`trainer traps: ${t1} ${t2} ${t3} ${t4}`);
  // a wild inside one is whirled about its centre
  p.x = 100; p.z = 100;
  const w = eco.alive.find((e) => !e.isBoss && e.role !== 'partner' && e.state !== 'ko' && e.trap.t <= 0)!;
  const v1 = eco.vortices[eco.vortices.length - 1];
  w.x = v1.x; w.y = v1.y; w.z = v1.z; w.stunT = 0;
  step(1);
  if (w.trap.t > 0 && w.trap.cx === v1.x && w.trap.by === k.id && w.trap.dmg >= 1) ok(`a wild inside a whirlpool is whirled (${w.trap.turns} spins, ${w.trap.dmg}/spin from Kyogre)`); else fail(`wild trap ${JSON.stringify(w.trap)}`);
  step(Math.round(PRIMAL.VORTEX_DUR * 60));
  if (eco.vortices.length === 0) ok(`the whirlpools close after ${PRIMAL.VORTEX_DUR} s`); else fail(`${eco.vortices.length} vortices left`);
  void WHIRLPOOL;
  // the un-fated Kyogre never reverts
  const eco2 = new Ecosystem(generateEcosystem(getLevel(4), 12), hp);
  const k2 = eco2.spawnBoss('kyogre', 20, 0, false, { primal: false });
  eco2.bossesActive = true; k2.hp = Math.floor(k2.maxHp * 0.1);
  const p2 = { x: 0, y: k2.y, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, huntable: true, lureActive: false };
  for (let i = 0; i < 120 * 60 && k2.state !== 'ko'; i++) { eco2.update(1 / 60, p2, 0); }
  if (k2.primal?.state === 'none' && !eco2.primordialSea && k2.scaleMul === 1) ok('an un-fated Kyogre at 10% HP never reverts'); else fail(`un-fated: ${JSON.stringify(k2.primal)}`);
}

// phones and tablets: L1/L2 wild predators at half pace (COMBAT.WILD_PACE_TOUCH, USER RULING 2026-12-21); desktop, bosses,
// partners and the curious explorers unchanged; L3/L4 unchanged
{
  console.log('\ntouch pace');
  for (const levelId of [1, 2, 3]) {
    const gen = generateEcosystem(getLevel(levelId), 7);
    const desk = new Ecosystem(gen, hp), phone = new Ecosystem(gen, hp, { touch: true });
    const ratio = (f: (e: Entity) => boolean) => {
      const a = desk.alive.filter(f), b = phone.alive.filter(f);
      if (a.length !== b.length || a.length === 0) return NaN;
      return b.reduce((s, e) => s + e.spdBase, 0) / a.reduce((s, e) => s + e.spdBase, 0);
    };
    const pred = ratio((e) => e.behavior === 'predator' && e.role !== 'partner' && !e.isBoss);
    const cur = ratio((e) => e.behavior === 'curious');
    const want = levelId <= 2 ? 0.5 : 1;
    if (Math.abs(pred - want) < 1e-6) ok(`L${levelId}: touch predators swim at ×${want} of the desktop pace`); else fail(`L${levelId} touch predator pace ×${pred.toFixed(3)} (want ${want})`);
    if (Number.isNaN(cur) || Math.abs(cur - 1) < 1e-6) ok(`L${levelId}: curious explorers unchanged on touch`); else fail(`L${levelId} touch curious pace ×${cur.toFixed(3)}`);
  }
}

// third-person view (2026-12-21): the chase camera never sits in sand or rock and eases back out; a throw from the
// trainer's hand still passes through what the crosshair is on; the swim pose never snaps
{
  console.log('\nthird-person view');
  const { chaseCamera } = await import('@/engine/player/chaseCamera');
  const { computeThrow, aimThrowThird, previewBallPath, THROW_LIFT } = await import('@/engine/sim/ballPreview');
  const { swimPose, newPose } = await import('@/engine/player/trainerAnim');
  const { GAME } = await import('@/data/gameConfig');
  const T = GAME.THIRD;
  const gen = generateEcosystem(getLevel(1), 5), rng = new RNG(99);
  let buried = 0, inRock = 0, n = 0;
  const out = { x: 0, y: 0, z: 0, dist: 0 };
  for (let i = 0; i < 4000; i++) {
    // half the poses hug the sand or a rock, where the camera has to give way
    const o = gen.obstacles[Math.floor(rng.next() * gen.obstacles.length)];
    const near = i % 2 === 0 && o;
    const x = near ? o.x + rng.range(-1, 1) * (o.r + 2) : rng.range(-60, 60), z = near ? o.z + rng.range(-1, 1) * (o.r + 2) : rng.range(-60, 60);
    const y = Math.max(floorY(x, z) + 1.2, near ? o.y + rng.range(-1, 1) * (o.r + 2) : floorY(x, z) + 1.2 + rng.range(0, 6));
    chaseCamera(out, { x, y, z, yaw: rng.range(-Math.PI, Math.PI), pitch: rng.range(-1.3, 1.3) }, gen.obstacles, T.DIST, 1 / 60); n++;
    if (out.y < floorY(out.x, out.z) + T.PAD - 1e-6) buried++;
    if (out.dist > T.MIN_DIST + 1e-6 && gen.obstacles.some((ob) => Math.hypot(out.x - ob.x, out.y - ob.y, out.z - ob.z) < ob.r)) inRock++;
  }
  if (buried === 0 && inRock === 0) ok(`the chase camera stays out of sand and rock over ${n} poses`); else fail(`chase camera: ${buried} under the sand, ${inRock} inside a rock of ${n}`);
  { // open water: from right behind the trainer it eases out to the full distance, never past it
    const p = { x: 0, y: -6, z: 0, yaw: 0.4, pitch: -0.1 }; let d: number = T.MIN_DIST, steps = 0, mono = true;
    while (d < T.DIST - 1e-3 && steps < 600) { chaseCamera(out, p, [], d, 1 / 60); if (out.dist < d - 1e-9) mono = false; d = out.dist; steps++; }
    if (mono && d <= T.DIST + 1e-9 && steps / 60 < (T.DIST - T.MIN_DIST) / T.EASE_OUT + 0.2) ok(`it eases out to ${T.DIST} m in ${(steps / 60).toFixed(2)} s`); else fail(`ease-out: d ${d}, ${steps} steps, monotonic ${mono}`);
  }
  { // a throw from the hand flies through the point the crosshair is on
    const p = { x: 3, y: -8, z: -2, yaw: 0.7, pitch: -0.2 };
    chaseCamera(out, p, [], T.DIST, 1 / 60);
    const cp = Math.cos(p.pitch), f: [number, number, number] = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
    // the ball drops in flight in either view, so the yardstick is the first-person throw at the same range
    const missOf = (o: [number, number, number], d: [number, number, number], ax: number, ay: number, az: number, mul = 1) => {
      const { pts, n: m } = previewBallPath(o[0], o[1], o[2], d[0], d[1] + THROW_LIFT, d[2], GAME.THROW_SPEED * mul, { steps: 120, dt: 1 / 60, obstacles: [] });
      let miss = Infinity;
      for (let k = 0; k < m; k++) miss = Math.min(miss, Math.hypot(pts[k * 3] - ax, pts[k * 3 + 1] - ay, pts[k * 3 + 2] - az));
      return miss;
    };
    let worst = -Infinity; const rows: string[] = [];
    for (const range of [4, 12, 25]) {
      const third = aimThrowThird(p, out, f[0], f[1], f[2], T.DIST + range, GAME.THROW_SPEED * T.THROW_SPEED);
      const m3 = missOf(third.origin, third.dir, out.x + f[0] * (T.DIST + range), out.y + f[1] * (T.DIST + range), out.z + f[2] * (T.DIST + range), T.THROW_SPEED);
      const first = computeThrow(p, f[0], f[1], f[2], false);
      const m1 = missOf(first.origin, first.dir, p.x + f[0] * range, p.y + f[1] * range, p.z + f[2] * range);
      worst = Math.max(worst, m3 - m1); rows.push(`${range} m: ${m3.toFixed(2)} vs ${m1.toFixed(2)}`);
    }
    if (worst < 0 && rows.length === 3) ok(`a throw from the hand passes through the crosshair's point, nearer than a first-person throw (${rows.join(', ')})`); else fail(`third-person throw is ${worst.toFixed(2)} m worse than first-person (${rows.join(', ')})`);
  }
  { // the swim pose is continuous in speed, and where the throw blends back into the stroke
    const a = newPose(), b = newPose(), body = { tilt: 0, roll: 0, pushBack: 0, pushSide: 0, sink: 0, turn: 0 };
    const base = { t: 3.3, kick: 1.9, strafe: 0.2, rise: 0.1, yawRate: 0.4, throwT: 9, hurtT: 9, orderT: 9, out: 0 };
    let jump = 0, tiltJump = 0, lastTilt = swimPose(a, { ...base, speed: 0 }, body).tilt;
    for (let sp = 0.01; sp <= 1.8; sp += 0.01) {
      const tl = swimPose(b, { ...base, speed: sp }, body).tilt;
      for (let k = 0; k < a.rot.length; k++) jump = Math.max(jump, Math.abs(a.rot[k] - b.rot[k]));
      tiltJump = Math.max(tiltJump, Math.abs(tl - lastTilt)); lastTilt = tl; a.rot.set(b.rot);
    }
    let blend = 0;
    for (const key of ['throwT', 'orderT', 'hurtT'] as const) for (let u = 0.0; u < 1.0; u += 0.004) {
      swimPose(a, { ...base, speed: 0.8, [key]: u }, body); swimPose(b, { ...base, speed: 0.8, [key]: u + 0.004 }, body);
      for (let k = 0; k < a.rot.length; k++) blend = Math.max(blend, Math.abs(a.rot[k] - b.rot[k]));
    }
    // per 1 % of cruise speed: the arms' reach at a sprint is the steepest honest change (2.6 rad over 0.6 of cruise)
    if (jump < 0.09 && tiltJump < 0.03 && blend < 0.2) ok(`the swim pose never snaps (speed step ${jump.toFixed(3)} rad, tilt ${tiltJump.toFixed(3)}, gesture blend ${blend.toFixed(3)})`); else fail(`swim pose snaps: speed ${jump.toFixed(3)}, tilt ${tiltJump.toFixed(3)}, blend ${blend.toFixed(3)}`);
  }
}

// the arrival scene (2026-12-21): one continuous piece of motion from the boat's run-in to the dive's first frame,
// ending exactly where the dive begins; every trainer has three lines and speaks the middle one themselves
{
  console.log('\narrival scene');
  const { ARRIVAL, ARRIVAL_LINES, arrivalAt, newArrivalFrame } = await import('@/engine/cinematic/arrival');
  const { TRAINERS } = await import('@/data/trainers');
  const ids = TRAINERS.map((t) => t.id);
  const linesOk = ids.every((id) => { const L = ARRIVAL_LINES[id]; return !!L && L.length === 3 && L.every(([who, text]) => ids.includes(who) && text.length > 0 && text.length <= 40) && L[1][0] === id && L[0][0] !== id && L[2][0] !== id; });
  if (linesOk) ok(`every trainer has three short lines: a friend, the diver, the other friend`); else fail('arrival lines: a trainer is missing lines, or a line is too long or spoken by the wrong one');
  let worstBoat = 0, worstDiver = 0, worstCrew = 0, lineBack = false, endMiss = 0, camMiss = 0;
  for (const [k, diver] of ids.entries()) {
    const setup = { ps: { x: 12 + k * 7, y: -14, z: -9 + k * 5 }, yaw0: 0.8 + k * 1.9, diver, crew: ids.filter((x) => x !== diver).slice(0, 2) as [string, string], end: { x: 9 + k * 7, y: -13.2, z: -6 + k * 5 } };
    const f = newArrivalFrame(); let last = { bx: 0, bz: 0, dx: 0, dy: 0, dz: 0, cx: [0, 0], cz: [0, 0], line: -1 }, first = true;
    for (let t = 0; t <= ARRIVAL.DURATION + 1e-9; t += 1 / 60) {
      arrivalAt(f, t, setup);
      // standing, the diver's point is their feet; free, their chest: compare chest to chest
      const chestY = f.diver.free ? f.diver.y : f.diver.y + 1.1;
      if (!first) {
        worstBoat = Math.max(worstBoat, Math.hypot(f.boat.x - last.bx, f.boat.z - last.bz) - (f.boat.speed + 3) / 60);
        worstDiver = Math.max(worstDiver, Math.hypot(f.diver.x - last.dx, chestY - last.dy, f.diver.z - last.dz) - (f.boat.speed + 3) / 60);
        for (let i = 0; i < 2; i++) worstCrew = Math.max(worstCrew, Math.hypot(f.crew[i].x - last.cx[i], f.crew[i].z - last.cz[i]) - (f.boat.speed + 3) / 60);
        if (f.line >= 0 && f.line < last.line) lineBack = true;
      }
      last = { bx: f.boat.x, bz: f.boat.z, dx: f.diver.x, dy: chestY, dz: f.diver.z, cx: [f.crew[0].x, f.crew[1].x], cz: [f.crew[0].z, f.crew[1].z], line: Math.max(last.line, f.line) }; first = false;
    }
    arrivalAt(f, ARRIVAL.DURATION, setup);
    endMiss = Math.max(endMiss, Math.hypot(f.diver.x - setup.ps.x, f.diver.y - setup.ps.y, f.diver.z - setup.ps.z));
    camMiss = Math.max(camMiss, Math.hypot(f.cam.x - setup.end.x, f.cam.y - setup.end.y, f.cam.z - setup.end.z));
  }
  if (worstBoat < 0.05 && worstCrew < 0.05) ok('the boat and the two aboard move without a jump'); else fail(`arrival: boat step ${worstBoat.toFixed(3)} m, crew ${worstCrew.toFixed(3)} m over their speed`);
  if (worstDiver < 0.45) ok(`the diver's path is continuous from the deck to the dive (worst step ${worstDiver.toFixed(2)} m over the boat's speed)`); else fail(`arrival: the diver jumps ${worstDiver.toFixed(2)} m in one frame`);
  if (!lineBack && endMiss < 1e-6 && camMiss < 1e-6) ok(`the scene ends on the dive's start and its camera after ${ARRIVAL.DURATION} s`); else fail(`arrival end: diver ${endMiss.toFixed(4)} m, camera ${camMiss.toFixed(4)} m off, lines back ${lineBack}`);
}

// the finale (2026-12-22): the Sea World complete — a thumbs-up, the swim up, the boat, four lines, the island ahead.
// Inside each shot nothing jumps (the cuts are the only breaks), the boat ends up running at the island, and the
// arrival's three riders are aboard in both scenes
{
  console.log('\nfinale scene');
  const { FINALE, FINALE_LINES, finaleAt, finaleBoatAt } = await import('@/engine/cinematic/finale');
  const { ARRIVAL, RIDERS, arrivalAt, newArrivalFrame } = await import('@/engine/cinematic/arrival');
  const { TRAINERS } = await import('@/data/trainers');
  const { SPECIES } = await import('@/data/species');
  const ids = TRAINERS.map((t) => t.id);
  const linesOk = ids.every((id) => { const L = FINALE_LINES[id]; return !!L && L.length === 6 && L.every(([who, text]) => ids.includes(who) && text.length > 0 && text.length <= 40)
    && L[0][0] !== id && L[1][0] !== id && L[0][0] !== L[1][0] && /Sea World|conquered/.test(L[0][1] + L[1][1])
    && L[3][0] === id && L[5][0] === id && L[2][0] !== id && L[4][0] !== id && L[2][0] !== L[4][0] && /Sea World/.test(L[3][1]) && /Forest World/.test(L[5][1]); });
  if (linesOk) ok('every trainer has six short lines: both friends congratulate them, then a friend asks, the trainer claims the Sea World, the other friend asks what is next, the trainer names the Forest World'); else fail('finale lines: a trainer is missing lines, a line is too long, spoken by the wrong one, or does not name the worlds');
  const ridersOk = RIDERS.length === 3 && RIDERS.every((r) => !!SPECIES[r.species]) && RIDERS.filter((r) => r.shiny).map((r) => r.species).sort().join() === 'starmie,totodile' && RIDERS.some((r) => r.species === 'psyduck' && !r.shiny);
  if (ridersOk) ok('three Pokémon ride the boat: a shiny Starmie, a shiny Totodile and a Psyduck'); else fail('boat riders: expected shiny Starmie, shiny Totodile and Psyduck');
  const cuts = [FINALE.ASCENT_SHOT, FINALE.SURFACE_SHOT];
  let worstBoat = 0, worstHero = 0, worstRider = 0, worstCam = 0, lineBack = false, bearing = 9, gain = Infinity, fadeEnd = 0, aboard = 9, fiveBad = '';
  for (const [k, hero] of ids.entries()) {
    const sx = 12 + k * 9, sz = -20 + k * 6;
    const setup = { ps: { x: sx, y: -16 - k * 4, z: sz }, yaw0: 0.4 + k * 2.1, hero, crew: ids.filter((x) => x !== hero).slice(0, 2) as [string, string], sx, sz, island: { x: -200 + k * 60, z: 224 - k * 40 } };
    const f = newArrivalFrame(); let last: { bx: number; bz: number; hx: number; hy: number; hz: number; rx: number; rz: number; cx: number; cy: number; cz: number; line: number; t: number } | null = null;
    const shots = [FINALE.ASCENT_SHOT, FINALE.SURFACE_SHOT, FINALE.CLIMB_SHOT, FINALE.DECK_SHOT, FINALE.DEPART_SHOT];
    for (let t = 0; t <= FINALE.DURATION + 1e-9; t += 1 / 60) {
      finaleAt(f, t, setup);
      const d = f.diver, hy = d.free ? d.y : d.y + 1.1;
      if (last) {
        const allow = (f.boat.speed + 3.5) / 60;
        worstBoat = Math.max(worstBoat, Math.hypot(f.boat.x - last.bx, f.boat.z - last.bz) - allow);
        worstRider = Math.max(worstRider, Math.hypot(f.riders[0].x - last.rx, f.riders[0].z - last.rz) - allow);
        // the trainer: continuous except across the two cuts that move them (reef → near the surface → afloat)
        if (!cuts.some((c) => last!.t < c && t >= c)) worstHero = Math.max(worstHero, Math.hypot(d.x - last.hx, hy - last.hy, d.z - last.hz) - allow);
        // the camera: continuous inside every shot
        if (!shots.some((c) => last!.t < c && t >= c)) worstCam = Math.max(worstCam, Math.hypot(f.cam.x - last.cx, f.cam.y - last.cy, f.cam.z - last.cz) - (f.boat.speed + 4) / 60);
        if (f.line >= 0 && f.line < last.line) lineBack = true;
      }
      last = { bx: f.boat.x, bz: f.boat.z, hx: d.x, hy, hz: d.z, rx: f.riders[0].x, rz: f.riders[0].z, cx: f.cam.x, cy: f.cam.y, cz: f.cam.z, line: Math.max(last?.line ?? -1, f.line), t };
    }
    // on deck through the talk: the trainer stands within the cockpit
    // the handshakes: mid-grip, the trainer and that friend both have a hand out, facing one another within reach
    for (let i = 0; i < 2; i++) {
      finaleAt(f, FINALE.SHAKE[i] + FINALE.GRIP / 2, setup);
      const c = f.crew[i], gap = Math.hypot(c.x - f.diver.x, c.z - f.diver.z);
      const facing = Math.cos(Math.atan2(-(c.x - f.diver.x), -(c.z - f.diver.z)) - f.diver.yaw), back = Math.cos(Math.atan2(-(f.diver.x - c.x), -(f.diver.z - c.z)) - c.yaw);
      if (f.diver.shake < 0.95 || c.shake < 0.95 || gap < 0.9 || gap > 1.45 || facing < 0.9 || back < 0.9) fiveBad = `handshake ${i}: hands ${f.diver.shake.toFixed(2)}/${c.shake.toFixed(2)}, gap ${gap.toFixed(2)} m, facing ${facing.toFixed(2)}/${back.toFixed(2)}`;
    }
    // leaving: one friend faces astern (toward the camera) and waves to the very end
    finaleAt(f, FINALE.FADE, setup);
    if (f.crew[0].wave < 0.95 || Math.cos(f.crew[0].yaw - f.boat.yaw) > -0.95 || Math.cos(f.crew[1].yaw - f.boat.yaw) < 0.95) fiveBad ||= `goodbye: wave ${f.crew[0].wave.toFixed(2)}, facing ${Math.cos(f.crew[0].yaw - f.boat.yaw).toFixed(2)}, helm ${Math.cos(f.crew[1].yaw - f.boat.yaw).toFixed(2)}`;
    finaleAt(f, FINALE.LINES[1], setup);
    aboard = Math.min(aboard, f.diver.free ? -1 : 1.4 - Math.hypot(f.diver.x - f.boat.x, f.diver.z - f.boat.z));
    // at the end the boat is running at the island and has closed on it
    const b0 = finaleBoatAt({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 }, FINALE.AWAY, setup), d0 = Math.hypot(setup.island.x - b0.x, setup.island.z - b0.z);
    finaleAt(f, FINALE.DURATION, setup);
    const want = Math.atan2(-(setup.island.x - f.boat.x), -(setup.island.z - f.boat.z));
    bearing = Math.min(bearing, Math.cos(want - f.boat.yaw));
    gain = Math.min(gain, d0 - Math.hypot(setup.island.x - f.boat.x, setup.island.z - f.boat.z));
    fadeEnd = Math.max(fadeEnd, 1 - f.fade);
  }
  if (worstBoat < 0.05 && worstRider < 0.3) ok('the boat and its riders move without a jump, in and away'); else fail(`finale: boat step ${worstBoat.toFixed(3)} m, rider ${worstRider.toFixed(3)} m over the boat's speed`);
  if (worstHero < 0.45) ok(`the trainer's path is continuous inside every shot — up to the surface, to the hull, over the side (worst step ${worstHero.toFixed(2)} m)`); else fail(`finale: the trainer jumps ${worstHero.toFixed(2)} m in one frame`);
  if (worstCam < 0.35) ok('the camera never jumps inside a shot'); else fail(`finale: the camera jumps ${worstCam.toFixed(2)} m inside a shot`);
  if (!fiveBad) ok('aboard, each friend shakes the trainer\'s hand face to face within reach; leaving, one friend faces astern and waves to the end while the other steers'); else fail(`finale: ${fiveBad}`);
  if (!lineBack && aboard > 0) ok('the six lines run in order with the trainer standing aboard'); else fail(`finale: lines back ${lineBack}, trainer aboard margin ${aboard.toFixed(2)}`);
  if (bearing > 0.995 && gain > 40 && fadeEnd < 0.02) ok(`it ends with the boat running at the island (${gain.toFixed(0)} m closer) and the picture dark, after ${FINALE.DURATION} s`); else fail(`finale end: bearing cos ${bearing.toFixed(3)}, closed ${gain.toFixed(1)} m, fade short by ${fadeEnd.toFixed(2)}`);
  // no Lapras ferry in the finale (USER FEEDBACK 2026-12-22): on the last level's reef a ferry under way is called
  // off when the scene starts, and none rises for as long as it plays
  { const { Ecosystem } = await import('@/engine/world/Ecosystem');
    const { generateEcosystem } = await import('@/engine/ecosystem/generator');
    const { getLevel } = await import('@/data/levels');
    const eco = new Ecosystem(generateEcosystem(getLevel(4), 11), hp);
    const ps = { x: 0, y: -12, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, huntable: false, lureActive: false };
    const ferrying = (e: { state: string }) => e.state === 'ferryRise' || e.state === 'ferry' || e.state === 'ferryVoyage' || e.state === 'ferryDisembark';
    const lap = eco.alive.find((e) => e.species.id === 'lapras');
    let was = false, after = 0, called = 0;
    if (lap) { lap.t2 = 0; for (let i = 0; i < 20 * 40 && !(was = eco.ferryActive); i++) eco.update(1 / 20, ps, 0); }
    eco.drainEvents(); eco.cancelFerry();   // (what the ferry already said on its way up is not the finale's)
    for (let i = 0; i < 20 * (FINALE.DURATION + 20); i++) { eco.update(1 / 20, ps, 0); for (const ev of eco.drainEvents()) if (ev.type === 'ferry' || ev.type === 'ferrySail' || ev.type === 'ferryCall') called++; if (eco.ferryActive || eco.alive.some(ferrying)) after++; }
    if (lap && was && after === 0 && called === 0) ok('a Lapras ferry under way is called off when the finale starts, and none rises, calls or sails while it plays'); else fail(`finale ferry: lapras ${!!lap}, was up ${was}, ferry ticks after ${after}, ferry events ${called}`); }
  // every line of both scenes has its recorded clip (USER REQUEST 2026-12-22: the conversation is heard)
  { const { existsSync, statSync } = await import('node:fs');
    const { ARRIVAL_LINES, voiceClip } = await import('@/data/trainerLines');
    const missing: string[] = [];
    for (const [scene, table] of [['arrival', ARRIVAL_LINES], ['finale', FINALE_LINES]] as const)
      for (const id of ids) table[id].forEach((_, n) => { const f = `public${voiceClip(scene, id, n)}`; if (!existsSync(f) || statSync(f).size < 4000) missing.push(f); });
    if (!missing.length) ok('every line of the arrival and the finale has its recorded voice clip (27)'); else fail(`voice clips missing: ${missing.join(', ')}`); }
  // the arrival carries the same three riders, on the boat throughout
  { const f = newArrivalFrame(); let far = 0;
    const setup = { ps: { x: 12, y: -14, z: -9 }, yaw0: 0.8, diver: ids[0], crew: ids.slice(1, 3) as [string, string], end: { x: 9, y: -13.2, z: -6 } };
    for (let t = 0; t <= ARRIVAL.DURATION; t += 0.25) { arrivalAt(f, t, setup); for (const r of f.riders) far = Math.max(far, Math.hypot(r.x - f.boat.x, r.z - f.boat.z)); }
    if (far < 3.4) ok('the three riders stay aboard through the arrival'); else fail(`arrival riders: one is ${far.toFixed(1)} m from the boat`); }
}

if (failures) { console.error(`\n${failures} sim check(s) FAILED`); process.exit(1); }
console.log('\nSim checks passed.');
