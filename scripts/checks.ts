/**
 * Headless data checks: move-kit rules, stat sanity, damage formula ranges.
 * Run with `npm run check` (bundled by esbuild, executed in node — no browser needed).
 */
import { SPECIES_LIST, SPECIES } from '@/data/species';
/** A trial species (another sprite source) stands for the real one it redraws: the non-trial species of the same dex number. */
const canonId = (id: string) => (SPECIES[id]?.trial ? SPECIES_LIST.find((s) => !s.trial && s.dexId === SPECIES[id].dexId)?.id ?? id : id);
import { auditMoveKits, movesFor, companionMovesFor, MOVES } from '@/data/moves';
import { toCombatStats, normStat } from '@/pokeapi/hp';
import { computeDamage } from '@/engine/sim/combat';
import { COMBAT } from '@/data/combatConfig';

let failures = 0;
const fail = (msg: string) => { failures++; console.error('  ✗', msg); };
const ok = (msg: string) => console.log('  ✓', msg);

console.log('Move kit audit');
const errs = auditMoveKits();
if (errs.length) errs.forEach(fail); else ok(`all ${SPECIES_LIST.length} species have valid kits (≥1 damage, never 2 utility)`);
{
  const { isSupportive } = await import('@/data/moves');
  const supportive = SPECIES_LIST.filter((s) => companionMovesFor(s.id).some((m) => m.kind === 'utility')).map((s) => s.id);
  const valid = SPECIES_LIST.every((s) => {
    const kit = companionMovesFor(s.id);
    return kit.some((m) => m.kind === 'damage') && kit.every((m) => m.kind === 'damage' || isSupportive(m));
  });
  if (valid) ok(`companion kits valid; supportive utilities kept for: ${supportive.join(', ')}`); else fail('invalid companion kit');
}

{
  const { auditKitPools, kitPool, companionKitFor } = await import('@/data/kits');
  const kerrs = auditKitPools();
  if (kerrs.length) kerrs.forEach(fail);
  else {
    const sizes = SPECIES_LIST.filter((s) => !s.bossOnly && !s.skyOnly).map((s) => kitPool(s.id).length);
    const [a, b] = companionKitFor('gyarados', 42);
    ok(`rolled kits: every rollable species rolls valid wild + companion kits from pools of ${Math.min(...sizes)}–${Math.max(...sizes)} moves, deterministic per dive seed (Gyarados on seed 42: ${a} + ${b})`);
  }
}

console.log('Stat sanity');
{
  let bad = 0;
  for (const s of SPECIES_LIST) {
    const c = toCombatStats(s.fallbackStats);
    for (const [k, v] of Object.entries(c)) if (!(v >= 30 && v <= 200)) { fail(`${s.id}.${k} out of range: ${v}`); bad++; }
  }
  if (!bad) ok(`all ${SPECIES_LIST.length} species normalize into 30–200 (normStat(20)=${normStat(20)}, normStat(140)=${normStat(140)})`);
}

console.log('Range scaling');
{
  const { effectiveRange } = await import('@/engine/sim/moveSystem');
  const fake = (stage: 0 | 1 | 2) => ({ species: { stage, size: 1 } } as any);
  const r = [0, 1, 2].map((st) => effectiveRange(fake(st as 0 | 1 | 2), MOVES.waterPulse));
  if (r[0] < r[1] && r[1] < r[2]) ok(`projectile range scales by stage: Water Pulse ${r.map((x) => x.toFixed(1)).join(' → ')} m`); else fail(`range not scaling: ${r.join(',')}`);
  const melee = [0, 2].map((st) => effectiveRange(fake(st as 0 | 2), MOVES.crunch));
  if (melee[0] === melee[1]) ok(`contact moves keep natural reach (Crunch ${melee[0]} m at any stage)`); else fail('melee reach should not scale');
}

console.log('Damage formula');
{
  const rand = () => 0.5; // deterministic midpoint
  const stats = (id: string) => toCombatStats(SPECIES[id].fallbackStats);
  const cases: [string, string, string][] = [
    ['sharpedo', 'crunch', 'horsea'],
    ['horsea', 'bubble', 'carvanha'],
    ['kingdra', 'hydroPump', 'kyogre'],
    ['feebas', 'tackle', 'dondozo'],
    ['kyogre', 'originPulse', 'feebas'],
  ];
  for (const [a, mv, d] of cases) {
    const dmg = computeDamage(stats(a), stats(d), stats(d).maxHp, MOVES[mv], undefined, undefined, rand);
    const frac = dmg / stats(d).maxHp;
    const inRange = frac >= COMBAT.MIN_DAMAGE_FRAC - 1e-9 && frac <= COMBAT.MAX_DAMAGE_FRAC + 1e-9;
    (inRange ? ok : fail)(`${a} ${MOVES[mv].name} → ${d}: ${dmg} dmg (${Math.round(frac * 100)}% of ${stats(d).maxHp} HP)`);
  }
  // Full matrix stays inside clamps
  let n = 0;
  for (const a of SPECIES_LIST) for (const d of SPECIES_LIST) for (const m of movesFor(a.id)) {
    if (m.kind !== 'damage') continue;
    const dmg = computeDamage(toCombatStats(a.fallbackStats), toCombatStats(d.fallbackStats), toCombatStats(d.fallbackStats).maxHp, m, undefined, undefined, rand);
    const frac = dmg / toCombatStats(d.fallbackStats).maxHp;
    if (frac < COMBAT.MIN_DAMAGE_FRAC - 1e-9 || frac > COMBAT.MAX_DAMAGE_FRAC + 1e-9) { fail(`matrix out of clamp: ${a.id} ${m.id} vs ${d.id} = ${Math.round(frac * 100)}%`); }
    n++;
  }
  ok(`${n} attacker×move×defender combinations all inside the 4–55% clamp`);
}

console.log('Berries');
{
  const { existsSync } = await import('node:fs');
  const { BERRIES, BERRY_IDS, BERRY_SETS, BERRY_KEYS, BERRY_CODES, BERRY_RULES } = await import('@/data/berries');
  let bad = 0;
  for (const kind of ['solo', 'companion'] as const) {
    const set = BERRY_SETS[kind];
    if (set.length !== BERRY_KEYS.length || new Set(set).size !== set.length) { bad++; fail(`berry set ${kind} must hold ${BERRY_KEYS.length} distinct berries`); }
  }
  if (BERRY_KEYS.length !== BERRY_CODES.length) { bad++; fail('berry keys and key codes differ in length'); }
  for (const id of BERRY_IDS) {
    const b = BERRIES[id];
    const fx = b.effect;
    if ('threshold' in fx && !(fx.threshold > 0 && fx.threshold < 1)) { bad++; fail(`${id}: threshold ${fx.threshold} outside (0,1)`); }
    if ('duration' in fx && !(fx.duration > 0)) { bad++; fail(`${id}: duration must be positive`); }
    if (fx.type === 'wildSlow' && !(fx.mul > 0 && fx.mul < 1)) { bad++; fail(`${id}: slow multiplier ${fx.mul} outside (0,1)`); }
    if (fx.type === 'catchBoost' && !(fx.missMul > 0 && fx.missMul < 1)) { bad++; fail(`${id}: miss multiplier outside (0,1)`); }
    if (b.icon !== `/sprites/berries/${id}_berry.png`) { bad++; fail(`${id}: icon path off pattern (${b.icon})`); }
    if (!existsSync(`public${b.icon}`)) { bad++; fail(`${id}: missing icon public${b.icon}`); }
  }
  if (!(BERRY_RULES.SPAWN_MIN >= 1 && BERRY_RULES.SPAWN_MAX >= BERRY_RULES.SPAWN_MIN && BERRY_RULES.SPAWN_FIRST_AT < BERRY_RULES.SPAWN_WINDOW)) { bad++; fail('berry spawn rules inconsistent'); }
  if (!bad) ok(`${BERRY_IDS.length} berries: two sets of ${BERRY_KEYS.length}, sane thresholds/durations, every icon present`);
}

console.log('Treasure chest');
{
  const { existsSync } = await import('node:fs');
  const { CHEST, CHEST_ICONS, LOOT, LOOT_ORDER, LOOT_KEYS, LOOT_CODES, laserShotsFor } = await import('@/data/chest');
  const { BERRY_CODES } = await import('@/data/berries');
  const { GAME } = await import('@/data/gameConfig');
  const { BALL_ORDER } = await import('@/data/balls');
  let bad = 0;
  if (LOOT_ORDER.length !== 4 || new Set(LOOT_ORDER).size !== 4 || LOOT_KEYS.length !== 4 || LOOT_CODES.length !== 4) { bad++; fail('loot bar must hold four distinct items with four keys'); }
  const taken = new Set<string>([...BERRY_CODES, 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'KeyE', 'KeyQ', 'KeyM', 'KeyC', 'KeyP', 'KeyB', 'KeyF', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyX', 'KeyZ', 'KeyV', 'Space', 'Tab']);
  for (const code of LOOT_CODES) if (taken.has(code)) { bad++; fail(`loot key ${code} is already bound`); }
  for (const id of LOOT_ORDER) {
    const L = LOOT[id];
    if (L.icon !== `/sprites/loot/${id}.png`) { bad++; fail(`${id}: icon path off pattern (${L.icon})`); }
    if (!existsSync(`public${L.icon}`)) { bad++; fail(`${id}: missing icon public${L.icon}`); }
  }
  for (const icon of Object.values(CHEST_ICONS)) if (!existsSync(`public${icon}`)) { bad++; fail(`missing chest icon public${icon}`); }
  const mag = BALL_ORDER.reduce((n, b) => n + CHEST.GUN.MAG[b], 0);
  if (mag !== 22) { bad++; fail(`launcher magazine holds ${mag} balls, spec says 22 (10/5/4/3)`); }
  if (CHEST.LASER.SHOTS_BY_STAGE.length !== 3 || laserShotsFor(0) !== 1 || laserShotsFor(1) !== 2 || laserShotsFor(2) !== 3) { bad++; fail('laser shots per stage must be 1/2/3'); }
  if (CHEST.AGGRO_R !== CHEST.GUARD_RADIUS + GAME.GUARDIAN_LEASH) { bad++; fail(`AGGRO_R ${CHEST.AGGRO_R} must equal GUARD_RADIUS + GUARDIAN_LEASH (${CHEST.GUARD_RADIUS + GAME.GUARDIAN_LEASH}) or the guardians ping-pong at the edge`); }
  if (CHEST.MIN_FROM_START < GAME.PLAYER_START_CLEAR + CHEST.GUARD_RADIUS + 1) { bad++; fail('the chest can sit inside the start clearing'); }
  if (COMBAT.PLAYER_LIVES_MAX < COMBAT.PLAYER_LIVES + CHEST.HEART_LIVES) { bad++; fail('a blue heart could never be used at full starting lives'); }
  if (!(COMBAT.PARTY_SHINY_MAX >= 1 && COMBAT.PARTY_SHINY_MAX < COMBAT.PARTY_SIZE)) { bad++; fail('the shiny cap must leave room for a plain Pokémon'); }
  if (!(COMBAT.ELITE_PREDATORS.HP >= 1 && COMBAT.ELITE_PREDATORS.ATK >= 1 && COMBAT.ELITE_PREDATORS.SPEED >= 1)) { bad++; fail('elite predators must not be weaker than plain ones'); }
  if (!(COMBAT.HUNTERS.SPEED >= 1 && COMBAT.HUNTERS.COOLDOWN > 0 && COMBAT.HUNTERS.COOLDOWN <= 1 && COMBAT.HUNTERS.CHASE_SPEED >= 1 && COMBAT.HUNTERS.CHASE_SECONDS > 0)) { bad++; fail('hunter rules inconsistent'); }
  for (const g of ['predator', 'curious'] as const) for (const [lvl, m] of Object.entries(COMBAT.WILD_PACE[g])) if (!(m >= 1 && m <= 2)) { bad++; fail(`wild pace ${g} L${lvl} out of range`); }
  const BD = COMBAT.BOTTOM;
  if (!(BD.BURROW.CHANCE > 0 && BD.BURROW.CHANCE <= 1 && BD.BURROW.HIDE[0] > BD.BURROW.DIG && BD.BURROW.HIDE[0] <= BD.BURROW.HIDE[1] && BD.BURROW.HOLE_R[0] > 0 && BD.BURROW.HOLE_R[0] < BD.BURROW.HOLE_R[1])) { bad++; fail('bottom burrow dials out of range'); }
  if (!(BD.AMBUSH.STAT_MULT >= 1 && BD.AMBUSH.STAT_MULT <= 2 && BD.AMBUSH.BOOST_SECONDS >= BD.AMBUSH.MAX_SECONDS && BD.AMBUSH.STRIKE_R > 0 && BD.AMBUSH.GIVE_UP_R > BD.AMBUSH.STRIKE_R)) { bad++; fail('bottom ambush dials inconsistent (the boost must outlast the tunnel)'); }
  if (!(BD.LUNGE.RADIUS > 0 && BD.LUNGE.EVERY[0] >= BD.LUNGE.MAX_SECONDS && BD.LUNGE.EVERY[0] <= BD.LUNGE.EVERY[1] && BD.LUNGE.SPEED >= 1)) { bad++; fail('bottom lunge dials inconsistent (lunges must not overlap)'); }
  if (!(CHEST.REEF_DROP.CHANCE > 0 && CHEST.REEF_DROP.CHANCE <= 1 && CHEST.REEF_DROP.FIRST_AT < CHEST.REEF_DROP.WINDOW)) { bad++; fail('reef drop dials out of range'); }
  if (!(CHEST.LOOT_PER_CHEST[0] >= 1 && CHEST.LOOT_PER_CHEST[0] <= CHEST.LOOT_PER_CHEST[1] && CHEST.LOOT_PER_CHEST[1] <= LOOT_ORDER.length)) { bad++; fail('loot per chest out of range'); }
  if (!(CHEST.TIMER_CUT > 0 && CHEST.TIMER_MIN > 0 && CHEST.TIMER_CUT < 60) || CHEST.TIMER_USES < 1) { bad++; fail('timer rules inconsistent'); }
  if (CHEST.GUARDIANS.length !== 2 || !CHEST.GUARDIANS.every((g) => SPECIES[g]?.stage === 2)) { bad++; fail('the chest needs two fully evolved guardians'); }
  if (!bad) ok(`chest: L${CHEST.LEVELS.join('/L')} · ${CHEST.GUARDIANS.join(' + ')} · ${LOOT_ORDER.length} loot items on ${LOOT_KEYS.join(' ')} · icons present · magazine ${mag} · laser 1/2/3`);
}

console.log('Sprites & trial species');
{
  const { existsSync } = await import('node:fs');
  const { getLevel } = await import('@/data/levels');
  const { generateEcosystem } = await import('@/engine/ecosystem/generator');
  let bad = 0;
  // every species' front sheet is vendored (a missing one draws the plain-ellipse fallback, silently)
  for (const s of SPECIES_LIST) if (!existsSync(`public${s.sprite}`)) { bad++; fail(`${s.id}: missing public${s.sprite}`); }
  // trial species (another sprite source on trial) appear only where a level's `always` list fields them
  const trials = SPECIES_LIST.filter((s) => s.trial).map((s) => s.id);
  for (const l of [1, 2, 3, 4]) {
    const always = getLevel(l).spawn.ambient.always ?? [];
    for (const id of always) if (!SPECIES[id]) { bad++; fail(`L${l}: always lists unknown species ${id}`); }
    for (let seed = 1; seed <= 6; seed++) {
      const ids = generateEcosystem(getLevel(l), seed * 7919).spawns.map((sp) => sp.speciesId);
      for (const id of always) if (!ids.includes(id)) { bad++; fail(`L${l} seed ${seed}: always-species ${id} not fielded`); }
      for (const id of trials) if (!always.includes(id) && ids.includes(id)) { bad++; fail(`L${l} seed ${seed}: trial species ${id} rolled from a pool`); }
    }
  }
  if (!bad) ok(`${SPECIES_LIST.length} front sheets present; ${trials.length} trial species (${trials.join(', ') || 'none'}) fielded only by a level's always list (L2: ${(getLevel(2).spawn.ambient.always ?? []).join(' + ')})`);
}

console.log('Shiny sprites');
{
  const { existsSync } = await import('node:fs');
  const { CHEST } = await import('@/data/chest');
  const { SKY } = await import('@/data/sky');
  const { getLevel } = await import('@/data/levels');
  // every species that can appear shiny in play — pack-lead predators, the chest guardians, the shiny flocks and
  // the forced-shiny boss waves — needs its shiny front AND back sheets, or the game (and the Collection) fall back
  const { reefShinyAble } = await import('@/data/species');
  const { COMBAT: CB } = await import('@/data/combatConfig');
  if (!(CB.REEF_SHINY.CHANCE >= 0.2 && CB.REEF_SHINY.CHANCE <= 0.3)) { fail(`REEF_SHINY.CHANCE ${CB.REEF_SHINY.CHANCE} — USER RULING 2026-12-20: 20–30 % of reef wilds spawn shiny`); } else ok(`reef wilds roll shiny at ${Math.round(CB.REEF_SHINY.CHANCE * 100)} % (20–30 %)`);
  const shinyAble = new Set<string>([
    ...SPECIES_LIST.filter((s) => s.primary === 'predator' && !s.bossOnly).map((s) => s.id),
    ...SPECIES_LIST.filter(reefShinyAble).map((s) => s.id), // every reef wild can roll shiny now (2026-12-20)
    ...CHEST.GUARDIANS,
    ...SKY.FLOCKS.filter((f) => f.shiny).map((f) => f.speciesId),
    ...[1, 2, 3, 4].flatMap((l) => (getLevel(l).bossPhases ?? []).filter((p) => p.shiny).flatMap((p) => p.bosses)),
  ]);
  let bad = 0;
  for (const id of shinyAble) {
    const dex = SPECIES[id]?.dexId;
    if (!dex) { bad++; fail(`${id}: unknown species`); continue; }
    for (const path of [`public/sprites/pokemon/shiny/${dex}.gif`, `public/sprites/pokemon/back/shiny/${dex}.gif`]) if (!existsSync(path)) { bad++; fail(`${id}: missing ${path}`); }
  }
  if (!bad) ok(`${shinyAble.size} shiny-capable species all have shiny front + back sheets`);
}

console.log('Primal Reversion (PRIMAL)');
{
  const { PRIMAL } = await import('@/data/combatConfig');
  const { existsSync } = await import('node:fs');
  const dex = SPECIES.kyogre.dexId;
  let bad = 0;
  for (const path of [`public/sprites/pokemon/primal/${dex}.gif`, `public/sprites/pokemon/primal/shiny/${dex}.gif`]) if (!existsSync(path)) { bad++; fail(`missing ${path}`); }
  if (!bad) ok('Primal Kyogre front + shiny sheets vendored');
  const total = Object.values(PRIMAL.STATS).reduce((a, b) => a + b, 0);
  if (total === 770 && PRIMAL.STATS.atk === 150 && PRIMAL.STATS.spAtk === 180 && PRIMAL.STATS.spDef === 160) ok('PRIMAL.STATS are PokeAPI 10077 (total 770)'); else fail(`PRIMAL.STATS total ${total}`);
  if (PRIMAL.CHANCE === 0.5 && PRIMAL.HP_TRIGGER === 0.5 && PRIMAL.HEAL_TO === 0.65) ok('PRIMAL: 50% of dives, at half HP, surge to 65%'); else fail('PRIMAL decisions drifted');
}

console.log('Water Spout');
{
  const { WATER_SPOUT: WS } = await import('@/data/combatConfig');
  const { SPECIES_MOVES } = await import('@/data/moves');
  const mv = MOVES.waterSpout;
  const carriers = Object.entries(SPECIES_MOVES).filter(([, kit]) => kit.includes('waterSpout')).map(([id]) => id);
  const dials = WS.BACK_MULT > 0 && WS.BACK_MULT < 0.6 && WS.RISE_SPEED > 10 && WS.FALL_SPEED > 10 && WS.RISE[0] > 0 && WS.RISE[0] <= WS.RISE[1] && WS.RISE[1] <= 1 && WS.FALL[0] > 0 && WS.FALL[0] <= WS.FALL[1] && WS.FALL[1] <= 1 && WS.LINGER > 0 && WS.LINGER < 1.5 && WS.RAIN_R_MULT > 0 && WS.RAIN_R_MULT < 2;
  if (mv && mv.kind === 'damage' && mv.category === 'special' && mv.style === 'spout' && mv.hpScaled === true && mv.power === 150 && (mv.chargeTime ?? 0) >= 0.4 && carriers.length === 1 && carriers[0] === 'wailord' && dials)
    ok(`water spout: Wailord's alone — a 'spout' of canon power ${mv.power} × HP share, rising at ${WS.RISE_SPEED} m/s and raining down at ${WS.FALL_SPEED} m/s`);
  else fail(`water spout: move ${!!mv}, style ${mv?.style}, hpScaled ${mv?.hpScaled}, power ${mv?.power}, carriers ${carriers.join(',')}, dials ${dials}`);
}

console.log('Origin Pulse');
{
  const { ORIGIN_PULSE: OP } = await import('@/data/combatConfig');
  const { SPECIES_MOVES } = await import('@/data/moves');
  const mv = MOVES.originPulse;
  const carriers = Object.entries(SPECIES_MOVES).filter(([, kit]) => kit.includes('originPulse')).map(([id]) => id);
  const dials = OP.ORBS >= 5 && OP.ORBS <= 9 && OP.GAP > 1 && OP.GAP < 4 && OP.SPREAD >= 0 && OP.SPREAD <= 2 && OP.ORB_MULT > 0.1 && OP.ORB_MULT < 0.35 && OP.CRESCENT_R_MULT > 0.2 && OP.CRESCENT_R_MULT < 0.8 && OP.ARC > 1 && OP.ARC < 3 && OP.BURST > 0.2 && OP.BURST < 1;
  if (mv && mv.kind === 'damage' && mv.category === 'special' && mv.style === 'barrage' && (mv.chargeTime ?? 0) >= 0.5 && carriers.length === 1 && carriers[0] === 'kyogre' && dials)
    ok(`origin pulse: Kyogre's alone — a 'barrage' of ${OP.ORBS} orbs charged over ${mv.chargeTime} s in a ${(OP.ARC * 180 / Math.PI).toFixed(0)}° crescent, fired ${OP.GAP} m apart`);
  else fail(`origin pulse: move ${!!mv}, style ${mv?.style}, charge ${mv?.chargeTime}, carriers ${carriers.join(',')}, dials ${dials}`);
}

console.log('Wave Crash');
{
  const { WAVE_CRASH: WC } = await import('@/data/combatConfig');
  const { SPECIES_MOVES } = await import('@/data/moves');
  const mv = MOVES.waveCrash;
  const carriers = Object.entries(SPECIES_MOVES).filter(([, kit]) => kit.includes('waveCrash')).map(([id]) => id).sort();
  const dials = WC.SURGE >= 10 && WC.SURGE <= 30 && WC.CREST_FOR > 0.2 && WC.CREST_FOR <= 1 && WC.HIT_AT > 0.3 && WC.HIT_AT <= 1 && WC.CREST_W_MULT >= 1 && WC.CREST_W_MULT <= 3 && WC.CREST_H_MULT > 0.3 && WC.CREST_H_MULT <= 2 && WC.SAND_REACH >= 0 && WC.SAND_REACH <= 6 && WC.COMMANDED_MULT > 1 && WC.COMMANDED_MULT <= 2 && WC.RECOIL_FLOOR_HP >= 1
    && WC.LEGION.W_MULT > 0.3 && WC.LEGION.W_MULT < WC.CREST_W_MULT && WC.LEGION.H_MULT > WC.CREST_H_MULT && WC.LEGION.H_MULT <= 3 && WC.LEGION.WAKE_ANGLE > 0.2 && WC.LEGION.WAKE_ANGLE < 1.2 && WC.LEGION.AFTERIMAGES >= 2 && WC.LEGION.AFTERIMAGES <= 8 && /^#[0-9a-f]{6}$/i.test(WC.LEGION.SOUL_COLOR); // Basculegion's surge: narrower and taller than Dondozo's wall
  if (mv && mv.kind === 'damage' && mv.category === 'physical' && mv.style === 'crash' && mv.power === 120 && Math.abs((mv.recoil ?? 0) - 1 / 3) < 1e-9 && (mv.chargeTime ?? 0) >= 0.3 && carriers.join(',') === 'basculegion,dondozo' && dials)
    ok(`wave crash: a 'crash' of canon power ${mv.power} with a third back in recoil, carried by Dondozo and Basculegion — the body surging at up to ${WC.SURGE} m/s behind a wave ${WC.CREST_W_MULT}× its size wide (Basculegion's surge ${WC.LEGION.W_MULT}× wide and ${WC.LEGION.H_MULT}× tall)`);
  else fail(`wave crash: move ${!!mv}, style ${mv?.style}, power ${mv?.power}, recoil ${mv?.recoil}, carriers ${carriers.join(',')}, dials ${dials}`);
}

console.log('Whirlpool');
{
  const { WHIRLPOOL: W } = await import('@/data/combatConfig');
  const { SPECIES_MOVES } = await import('@/data/moves');
  const mv = MOVES.whirlpool;
  // the six that carry it all learn Whirlpool in the games (PokeAPI learnsets, 82 of the 94 reef species do)
  const carriers = Object.entries(SPECIES_MOVES).filter(([, kit]) => kit.includes('whirlpool')).map(([id]) => id);
  const learners = new Set(['seadra', 'octillery', 'gorebyss', 'lumineon', 'tentacruel', 'starmie', 'kingdra', 'horsea', 'milotic', 'gyarados', 'whiscash', 'mantine', 'poliwrath', 'wailmer', 'dewgong', 'lanturn', 'huntail', 'blastoise']);
  const bad = carriers.filter((id) => !learners.has(canonId(id)));
  const dials = W.TURNS[0] >= 2 && W.TURNS[1] <= 4 && W.TURNS[0] <= W.TURNS[1] && W.TURN_SECONDS > 0.5 && W.TURN_SECONDS <= 1.5 && W.ORBIT_R_MULT > 0 && W.ORBIT_R_MULT < 1
    && W.SPIN_DRAIN_MULT > 0 && W.SPIN_DRAIN_MULT <= 0.5 && W.PLAYER_DRAIN_MULT > 0 && W.PLAYER_DRAIN_MULT <= 0.25 && mv.cooldown >= 12 && Math.abs(mv.effect!.duration - W.TURNS[1] * W.TURN_SECONDS) < 1e-6; // toned down 2026-12-03
  if (mv && mv.kind === 'damage' && mv.effect?.type === 'trap' && carriers.length >= 4 && bad.length === 0 && dials)
    ok(`whirlpool: damage + trap, ${W.TURNS[0]}–${W.TURNS[1]} spins of ${W.TURN_SECONDS} s draining ${W.SPIN_DRAIN_MULT} of the hit (trainer ${W.PLAYER_DRAIN_MULT}), ${mv.cooldown} s cooldown, carried by ${carriers.join(', ')} — all canon learners`);
  else fail(`whirlpool: move ${!!mv}, effect ${mv?.effect?.type}, carriers ${carriers.join(',')}, non-learners ${bad.join(',')}, dials ${dials}`);
}

console.log('Dive');
{
  const { DIVE: D } = await import('@/data/combatConfig');
  const { SPECIES_MOVES } = await import('@/data/moves');
  const { CAST_FLOURISH } = await import('@/data/personality');
  const mv = MOVES.dive;
  // whoever carries it learns Dive in the games (PokeAPI learnsets, 79 of the 94 reef species do)
  const carriers = Object.entries(SPECIES_MOVES).filter(([, kit]) => kit.includes('dive')).map(([id]) => id);
  const learners = new Set(['sharpedo', 'carvanha', 'gyarados', 'lapras', 'wailmer', 'wailord', 'huntail', 'gorebyss', 'kingdra', 'seadra', 'mantine', 'dewgong', 'walrein', 'lanturn', 'relicanth', 'kabutops', 'starmie', 'milotic', 'kyogre', 'dondozo', 'octillery', 'whiscash', 'feraligatr', 'blastoise', 'vaporeon', 'greninja', 'barraskewda', 'arrokuda', 'lumineon', 'finneon', 'luvdisc', 'araquanid', 'drednaw', 'crawdaunt', 'spheal', 'seel']);
  const bad = carriers.filter((id) => !learners.has(canonId(id)));
  const dials = D.DOWN > 0 && D.UP > 0 && D.SPEED >= 10 && D.UNDER_MAX > 0 && D.UNDER_MAX <= 1.5 && D.DEPTH > 0 && D.PLAYER_LIFT > 0;
  if (mv && mv.kind === 'damage' && mv.category === 'physical' && mv.style === 'plunge' && carriers.length >= 11 && bad.length === 0 && dials)
    ok(`dive: physical ${mv.power}, plunge ${D.DOWN} s → under at ${D.SPEED} m/s (≤ ${D.UNDER_MAX} s) → burst ${D.UP} s, carried by ${carriers.join(', ')} — canon learners`);
  else fail(`dive: move ${!!mv}, style ${mv?.style}, carriers ${carriers.join(',')}, non-learners ${bad.join(',')}, dials ${dials}`);
  // the twirl: Starmie's spin, now Staryu's for both moves and Poliwrath's for Hydro Pump alone (USER RULING 2026-12-02)
  const st = CAST_FLOURISH.staryu, pw = CAST_FLOURISH.poliwrath;
  if (st?.kind === 'twirl' && !st.moves && pw?.kind === 'twirl' && pw.moves?.join() === 'hydroPump' && SPECIES_MOVES.poliwrath.includes('hydroPump') && (pw.signatureWindup ?? 0) >= 0.6)
    ok(`twirl: Staryu spins for both moves, Poliwrath for Hydro Pump only (wind-up stretched to ${pw.signatureWindup} s)`);
  else fail(`twirl: staryu ${JSON.stringify(st)}, poliwrath ${JSON.stringify(pw)}`);
}

console.log('Save migration');
{
  const { migrateSave, createNewSave } = await import('@/persistence');
  // garbage in → a fresh save; the leaderboard fields all start at zero / empty
  const fresh = migrateSave({ version: 1, progression: 'nope', stats: null, currentRun: 'x', bossParties: 'junk', bossCatches: 'junk', career: 'junk', profile: 42 });
  const blank = createNewSave();
  const zeroed = JSON.stringify(fresh.progression.levels) === '{}' && fresh.stats.ballCatches === 0 && fresh.stats.flawlessClears === 0 && fresh.stats.treasures === 0 && fresh.stats.runsEnded === 0 && fresh.currentRun === null && JSON.stringify(fresh.bossParties) === '{}'
    && JSON.stringify(fresh.career) === '{"damageDealt":0,"kos":0,"partners":{},"moves":{}}' && JSON.stringify(fresh.profile) === '{"avatar":null,"frame":"driftwood"}'
    && Object.keys(fresh).sort().join() === Object.keys(blank).sort().join()
    && Object.keys(fresh.stats).sort().join() === Object.keys(blank.stats).sort().join();
  if (zeroed) ok('garbage save → defaults; stats keys match createNewSave'); else fail(`migrateSave defaults: ${JSON.stringify({ levels: fresh.progression.levels, stats: fresh.stats })}`);
  // a valid save round-trips; corrupt entries are clamped or dropped, never thrown on
  const lv = { flawless: 1, bestBalls: 12, bestHaul: 9 };
  const m = migrateSave({
    ...blank,
    progression: { unlockedLevel: 3, completedLevels: [1, 2], bestTimes: { '1': 120, '2': -5, 'x': 30 }, levels: { '1': lv, '2': { ...lv, bestHaul: -9, flawless: NaN, bogus: 1 }, 'abc': lv, '3': 'junk' } },
    stats: { ...blank.stats, ballsThrown: 60.4, ballCatches: -1, treasures: 'five', runsEnded: 3 },
    currentRun: { levelId: 1, seed: 7, startedAt: 1, objectives: [], caught: 0, total: 5, lives: 3, elapsed: 61.5, sittings: 3, run: { balls: 4, catches: 2, ballCatches: 2, livesLost: 1, treasures: 'x' } },
    bossParties: { kyogre: ['kingdra', 7, 'lapras'], wailord: ['lapras'], dondozo: ['x'] },
    bossCatches: { kyogre: [{ party: ['kingdra', 'bad token!'], at: 1000 }, { party: ['lapras'], at: 4000 }, 'junk', { party: [], at: 2000 }, { party: ['gyarados__shiny'], at: 3000 }, { party: ['wingull'], at: 500 }, { party: ['kyogre'], at: -5 }], wailord: [{ party: ['lapras'], at: 'x' }], dondozo: [] },
    career: { damageDealt: 5000.6, kos: -3, partners: { kingdra: { dealt: 3000, taken: 1200, kos: 25, dives: 3, bogus: 1 }, 'bad token!': { dealt: 1 }, lapras: 'junk' }, moves: { hydroPump: 120, 'bad move!': 2, surf: NaN } },
    profile: { avatar: { kind: 'pokemon', token: 'gyarados__shiny', emotion: 'Grumpy' }, frame: 'platinum' },
  });
  const l1 = m.progression.levels['1'], l2 = m.progression.levels['2'], run = m.currentRun?.run;
  const good = JSON.stringify(l1) === JSON.stringify(lv) && l2.bestHaul === 0 && l2.flawless === 0 && !('bogus' in l2) && Object.keys(m.progression.levels).sort().join() === '1,2'
    && JSON.stringify(m.progression.bestTimes) === '{"1":120}'
    && m.stats.ballsThrown === 60 && m.stats.ballCatches === 0 && m.stats.treasures === 0 && m.stats.runsEnded === 3
    && m.currentRun?.elapsed === 61.5 && m.currentRun.sittings === 3 && run?.balls === 4 && run.livesLost === 1 && run.treasures === 0
    && JSON.stringify(m.bossParties) === '{"kyogre":["kingdra","lapras"],"wailord":["lapras"]}'
    && JSON.stringify(m.bossCatches) === '{"kyogre":[{"party":["lapras"],"at":4000},{"party":["gyarados__shiny"],"at":3000},{"party":["kingdra"],"at":1000}],"wailord":[{"party":["lapras"],"at":0}]}'
    && m.career.damageDealt === 5001 && m.career.kos === 0 && Object.keys(m.career.partners).join() === 'kingdra' && JSON.stringify(m.career.partners.kingdra) === '{"dealt":3000,"taken":1200,"kos":25,"dives":3}' && JSON.stringify(m.career.moves) === '{"hydroPump":120}'
    && m.profile.frame === 'driftwood' && m.profile.avatar?.kind === 'pokemon' && m.profile.avatar.emotion === 'Normal'
    && migrateSave({ ...blank, profile: { avatar: { kind: 'trainer', id: 'brock' }, frame: 'kelp' } }).profile.avatar === null;
  // the species tally counts a shiny form with its species, never twice (the landing card once showed "110 / 103")
  {
    const s = migrateSave({ ...blank, collection: { gyarados: { caught: 2 }, gyarados__shiny: { caught: 1 }, lapras__shiny: { caught: 1 }, kingdra: { caught: 0 } } });
    const { deriveCounts } = await import('@/net/sync');
    const d = deriveCounts(s);
    if (d.distinctSpecies === 2 && d.shinyCaught === 2 && d.caught.join() === 'gyarados,gyarados__shiny,lapras__shiny') ok('distinct species: shiny forms fold into their species'); else fail(`deriveCounts: ${JSON.stringify(d)}`);
    // the cloud save: a device that never played as this trainer takes it; otherwise the copy further along wins
    // (levels cleared, then catches), and only level copies fall back to the later write — a fresh device's empty
    // save written today can never displace a journey (USER FEEDBACK 2026-12-16)
    const { shouldAdoptCloudSave: adopt } = await import('@/net/sync');
    const { saveProgress } = await import('@/persistence/progress');
    const mk = (levels: number[], caught: number, at: number) => ({ at, data: { progression: { completedLevels: levels }, stats: { totalCaught: caught } } });
    const journey = mk([1, 2, 3, 4], 90, 1_000), fresh = mk([], 0, 9_000), midway = mk([1, 2], 30, 500);
    const cases = [
      adopt('new', fresh, fresh), !adopt('new', fresh, null),
      adopt('loaded', fresh, journey), !adopt('loaded', journey, fresh), // the newer-but-empty copy loses both ways
      adopt('loaded', midway, journey), !adopt('loaded', journey, midway),
      adopt('loaded', mk([1], 5, 100), mk([1], 5, 200)), !adopt('loaded', mk([1], 5, 200), mk([1], 5, 100)), // level copies: the later write
      adopt('loaded', mk([1], 5, 900), mk([1], 6, 100)), // one more catch beats a later write
      saveProgress(journey.data) > saveProgress(mk([1, 2, 3], 99_999, 0).data), saveProgress(null) === 0,
    ];
    if (cases.every(Boolean)) ok('cloud save: a fresh device adopts; otherwise the copy further along wins, the later write only between level copies'); else fail(`shouldAdoptCloudSave: ${cases.join()}`);
  }
  if (good) ok('valid records round-trip; bad level keys, negative/NaN fields and junk best times are dropped or clamped'); else fail(`migrateSave round-trip: ${JSON.stringify({ levels: m.progression.levels, bestTimes: m.progression.bestTimes, stats: m.stats, run: m.currentRun })}`);
}

console.log('Google tag');
{
  const { readFileSync } = await import('node:fs');
  const html = readFileSync('index.html', 'utf8');
  const tags = html.match(/googletagmanager\.com\/gtm\.js\?id=GTM-[A-Z0-9]+/g) ?? [];
  const afterHead = /<head>\s*<!-- Google tag/.test(html);
  if (tags.length === 1 && afterHead && html.includes('<!-- /Google tag -->')) ok('index.html carries exactly one Google tag, first in <head>, with the dev-strip markers');
  else fail(`google tag: ${tags.length} tag(s), afterHead=${afterHead}`);
}

console.log('World paintings');
{
  const { existsSync, readFileSync } = await import('node:fs');
  const ids = ['kyogre', 'lapras', 'gyarados', 'celebi', 'sceptile', 'leafeon', 'groudon', 'charizard', 'typhlosion'];
  let bad = 0;
  for (const id of ids) {
    const p = `public/sprites/dream/${id}.svg`;
    if (!existsSync(p)) { bad++; fail(`missing ${p} (npm run art:worlds)`); continue; }
    if (!/<svg[\s>]/.test(readFileSync(p, 'utf8').slice(0, 400))) { bad++; fail(`${p} is not an SVG`); }
  }
  if (!bad) ok('the nine Dream World SVGs behind the world cards are vendored');
}

console.log('Frames & career');
{
  const { FRAMES_DEX_SIZE, TRAINER_IDS, PORTRAIT_EMOTIONS, FRAME_ORDER, unlockedFrames, titleFor, emptyFrameInputs } = await import('@/data/frames');
  const { DEX_SIZE } = await import('@/data/species');
  const { TRAINERS } = await import('@/data/trainers');
  const { PORTRAITS } = await import('@/data/portraitManifest');
  const { foldCareer } = await import('@/persistence/career');
  const { emptyCareer } = await import('@/persistence/schema');
  const emotions = [...new Set(Object.values(PORTRAITS).flatMap((p) => [...p.n, ...p.s]))].sort().join();
  if (FRAMES_DEX_SIZE === DEX_SIZE) ok(`FRAMES_DEX_SIZE matches DEX_SIZE (${DEX_SIZE})`); else fail(`FRAMES_DEX_SIZE ${FRAMES_DEX_SIZE} ≠ DEX_SIZE ${DEX_SIZE}`);
  if (TRAINER_IDS.join() === TRAINERS.map((t) => t.id).join()) ok('TRAINER_IDS matches TRAINERS'); else fail(`TRAINER_IDS ${TRAINER_IDS} vs ${TRAINERS.map((t) => t.id)}`);
  if ([...PORTRAIT_EMOTIONS].sort().join() === emotions) ok('PORTRAIT_EMOTIONS matches the vendored manifest'); else fail(`emotions: ${emotions}`);
  // the frames' names, unlock sentences, rarity and progress (REDESIGNED 2026-12-24)
  {
    const { FRAME_RULES, FRAME_RARITIES, frameUnlocked } = await import('@/data/frames');
    const { LEVELS } = await import('@/data/levels');
    const samples = [emptyFrameInputs(),
      { completedLevels: [1, 2], kyogreCaught: 0, wailordCaught: 0, flawless: 3, shinyCaught: 7, distinctSpecies: 62, caught: [] },
      { completedLevels: [1, 2, 3, 4], kyogreCaught: 2, wailordCaught: 1, flawless: 9, shinyCaught: 40, distinctSpecies: DEX_SIZE, caught: ['kyogre__shiny'] }];
    const bad: string[] = [];
    const labels = new Set<string>();
    for (const id of FRAME_ORDER) {
      const r = FRAME_RULES[id];
      if (!r.label || labels.has(r.label)) bad.push(`${id}: name missing or repeated`); labels.add(r.label);
      if (!r.hint.endsWith('.') || r.hint.length < 10) bad.push(`${id}: unlock sentence "${r.hint}"`);
      if (!(FRAME_RARITIES as readonly string[]).includes(r.rarity)) bad.push(`${id}: rarity ${r.rarity}`);
      for (const s of samples) {
        const p = r.progress(s), done = frameUnlocked(id, s);
        if (p.need < 1 || p.have < 0 || p.have > p.need || !p.unit) bad.push(`${id}: progress ${p.have}/${p.need} ${p.unit}`);
        if ((p.have >= p.need) !== done) bad.push(`${id}: bar ${p.have}/${p.need} but unlocked=${done}`);
        if ((p.left === '') !== done) bad.push(`${id}: "left" text "${p.left}" but unlocked=${done}`);
      }
      const m = /^Clear Level (\d) — (.+)\.$/.exec(r.hint);
      if (m && LEVELS.find((l) => l.id === Number(m[1]))?.subtitle !== m[2]) bad.push(`${id}: "${r.hint}" does not match the level's name`);
    }
    const part = FRAME_RULES.gilded.progress(samples[1]), dexp = FRAME_RULES.dexmaster.progress(samples[1]);
    if (part.have !== 7 || part.need !== 10 || part.left !== '3 more shinies to go' || dexp.left !== `${DEX_SIZE - 62} more species to go` || FRAME_RULES.flawless.progress({ ...samples[0], flawless: 4 }).left !== '1 more flawless dive to go') bad.push(`progress wording: ${part.left} / ${dexp.left}`);
    if (bad.length) bad.forEach(fail); else ok(`all ${FRAME_ORDER.length} frames have a name, a rarity, an unlock sentence and a progress count that agrees with the unlock`);
  }
  const none = unlockedFrames(emptyFrameInputs());
  const all = unlockedFrames({ completedLevels: [1, 2, 3, 4], kyogreCaught: 1, wailordCaught: 0, flawless: 5, shinyCaught: 10, distinctSpecies: DEX_SIZE, caught: ['kyogre__shiny'] });
  if (none.join() === 'driftwood' && titleFor(emptyFrameInputs()) === 'Reef Diver') ok('a fresh trainer has the starter frame (Magikarp Splash) and the Reef Diver title'); else fail(`fresh frames: ${none}`);
  if (all.length === FRAME_ORDER.length - 1 && !all.includes('leviathan') && titleFor({ completedLevels: [1, 2, 3, 4], kyogreCaught: 1, wailordCaught: 0, flawless: 5, shinyCaught: 10, distinctSpecies: DEX_SIZE, caught: ['kyogre__shiny'] }) === 'Primal Diver') ok('every frame but Leviathan unlocks on the full inputs; the title is the highest tier'); else fail(`full frames: ${all}`);
  const roster = [{ speciesId: 'kingdra', dealt: 100, taken: 5, kills: 2, assists: 0 }, { speciesId: 'lapras', dealt: 0, taken: 0, kills: 0, assists: 0 }];
  const c1 = foldCareer(emptyCareer(), roster, { hydroPump: 3 }), c2 = foldCareer(c1, roster, { hydroPump: 3 }), c3 = foldCareer(c2, [], {});
  const folded = JSON.stringify(c2.partners.kingdra) === '{"dealt":200,"taken":10,"kos":4,"dives":2}' && c2.partners.lapras.dives === 2 && c2.damageDealt === 200 && c2.kos === 4 && c2.moves.hydroPump === 6 && JSON.stringify(c3) === JSON.stringify(c2) && c1.partners.kingdra.dives === 1;
  if (folded) ok('foldCareer accumulates per token, totals and casts; an empty dive changes nothing'); else fail(`foldCareer: ${JSON.stringify(c2)}`);
}

// Render resolution (USER FEEDBACK 2026-12-24: the trainers' outlines went rough — the game had been left at 1×):
// whole sessions played through the rule, frame by frame.
{
  console.log('Adaptive resolution');
  const { dprState, stepDpr } = await import('@/render/adaptiveDpr');
  const STEPS = [1, 1.25, 1.5];
  /** Play `seconds` where a frame at resolution d takes frameTime(d, t); returns the resolutions seen each second. */
  const play = (s: ReturnType<typeof dprState>, seconds: number, frameTime: (d: number, t: number) => number, opts: { hidden?: boolean; hold?: boolean } = {}) => {
    const seen: number[] = []; let t = 0, next = 1;
    while (t < seconds) { const dt = frameTime(s.cur, t); stepDpr(s, dt, STEPS, opts); t += dt; if (t >= next) { seen.push(s.cur); next++; } }
    return seen;
  };
  // a browser capping the page at 30 fps (battery): fewer pixels buy nothing, so the full resolution comes back and stays
  { const s = dprState(1.5); const seen = play(s, 600, () => 1 / 30);
    const low = seen.filter((d) => d < 1.5).length, firstMinute = seen.slice(0, 60).filter((d) => d < 1.5).length;
    if (s.cur === 1.5 && firstMinute <= 7 && low <= 20 && Math.min(...seen) >= 1.25) ok(`a 30 fps cap: short trials at 1.25× only — ${firstMinute} s of the first minute, ${low} s of ten minutes — and full resolution otherwise`); else fail(`30 fps cap ends at ${s.cur}×, ${firstMinute} s / ${low} s below full, lowest ${Math.min(...seen)}`); }
  // a GPU whose frame time follows the pixel count: shedding pixels pays, so it settles lower and does not pump
  { const s = dprState(1.5); const seen = play(s, 240, (d) => 0.030 * (d * d) / 2.25);
    const moves = seen.filter((d, k) => k > 0 && d !== seen[k - 1]).length;
    if (s.cur < 1.5 && moves <= 8) ok(`a pixel-bound GPU settles at ${s.cur}× (${moves} changes in four minutes)`); else fail(`pixel-bound GPU: ends ${s.cur}×, ${moves} changes`); }
  // loading hitches (frames of 150 ms among smooth ones) never cost resolution
  { const s = dprState(1.5); let k = 0; const seen = play(s, 20, () => (k++ % 20 === 0 ? 0.15 : 1 / 60));
    if (seen.every((d) => d === 1.5)) ok('seconds with a hitch in them are not judged'); else fail(`hitches dropped the resolution to ${Math.min(...seen)}`); }
  // a hidden or throttled page (one frame a second) is not judged either
  { const s = dprState(1.5); const a = play(s, 30, () => 1), b = play(s, 30, () => 1 / 10, { hidden: true });
    if ([...a, ...b].every((d) => d === 1.5)) ok('a throttled or hidden page keeps its resolution'); else fail('a throttled page lost resolution'); }
  // a rough patch (25 fps for 20 s, pixel-bound), then smooth: back at full resolution within half a minute
  { const s = dprState(1.5); play(s, 20, (d) => 0.040 * (d * d) / 2.25); const lowest = s.cur; const seen = play(s, 30, () => 1 / 60); const back = seen.indexOf(1.5);
    if (lowest < 1.5 && back >= 0 && back < 30) ok(`after a rough patch (down to ${lowest}×) the full resolution is back ${back + 1} s into smooth running`); else fail(`recovery: lowest ${lowest}, back at ${back}`); }
  // a 60 Hz screen dropping two frames a second still recovers (the old rule wanted 58 fps and never did)
  { const s = dprState(1.5); s.cur = 1; let k = 0; const seen = play(s, 30, () => (k++ % 30 === 0 ? 2 / 60 : 1 / 60));
    if (s.cur === 1.5) ok(`58 fps is comfortable: 1× climbs back to 1.5× in ${seen.indexOf(1.5) + 1} s`); else fail(`58 fps stuck at ${s.cur}×`); }
  // the boat scenes hold the full resolution, and bring it back at once
  { const s = dprState(1.5); s.cur = 1; play(s, 1, () => 1 / 20, { hold: true });
    if (s.cur === 1.5) ok('the boat scenes hold full resolution'); else fail('hold did not restore the resolution'); }
}

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log('\nAll checks passed.');
