/**
 * Rolled move kits (USER REQUEST 2026-12-20): a species' two moves are no longer fixed for life. Every reef spawn —
 * wild, predator or companion — rolls its kit from the species' POOL: its own signature kit (SPECIES_MOVES) plus every
 * water / ice / flying move it can learn in canon (LEARNSETS, PokeAPI), the learnable ones capped by the stage's power
 * ceiling (COMBAT.KIT_ROLL.POWER_CAP: a Horsea may not roll Hydro Pump, a Kingdra may). Slot one is always a damage
 * move; companions never roll an offensive utility (the companion-kit rule). Wild kits ride the Ecosystem's own seeded
 * stream; a companion's kit is a pure function of the dive seed and the species, so the mission brief shows the very
 * kit the dive fields. Bosses keep their lore signatures and sky birds their SkyCombat kits.
 */
import { getMove, movesFor, companionMovesFor, isSupportive, type MoveConfig } from './moves';
import { LEARNSETS } from './learnsets';
import { getSpecies, SPECIES_LIST } from './species';

type SpeciesConfig = ReturnType<typeof getSpecies>;
import { COMBAT } from './combatConfig';
import { RNG } from '@/engine/rng';

export const KIT_SALT = 0x4b17;

/** Species whose kit the reef rolls: bosses keep their lore signatures, sky birds fight from SkyCombat's own kits. */
export function kitRollable(s: SpeciesConfig): boolean { return !s.bossOnly && !s.skyOnly; }

/** The stage's ceiling on a LEARNED damage move's power (the species' own kit is exempt). */
export function kitPowerCap(s: SpeciesConfig): number { return COMBAT.KIT_ROLL.POWER_CAP[Math.min(s.stage, COMBAT.KIT_ROLL.POWER_CAP.length - 1)]; }

/** Every move a spawn of this species may carry, one per name (tuned variants share a name with their base move). */
export function kitPool(speciesId: string, companion = false): MoveConfig[] {
  const s = getSpecies(speciesId);
  const cap = kitPowerCap(s);
  const out = new Map<string, MoveConfig>();
  for (const m of companion ? companionMovesFor(speciesId) : movesFor(speciesId)) out.set(m.name, m);
  for (const id of LEARNSETS[speciesId] ?? []) {
    const m = getMove(id);
    if (out.has(m.name)) continue;
    if (m.kind === 'damage' && m.power > cap) continue;
    if (companion && m.kind === 'utility' && !isSupportive(m)) continue;
    out.set(m.name, m);
  }
  return [...out.values()];
}

/** The species' fixed signature kit (wild or companion form) as ids — what a non-rollable species, or a harness with
 *  rolling off (Ecosystem.rollKits), carries. */
export function fixedKitIds(speciesId: string, companion = false): [string, string] {
  const k = companion ? companionMovesFor(speciesId) : movesFor(speciesId);
  return [k[0].id, k[1].id];
}

/** Roll a kit from the pool: slot one a damage move drawn in proportion to its power (USER TUNING 2026-12-20: a
 *  Gyarados reaches for Hydro Pump more often than for Brine), slot two any other move of the pool, uniformly. */
export function rollKit(speciesId: string, rng: RNG, companion = false): [string, string] {
  const s = getSpecies(speciesId);
  if (!kitRollable(s)) return fixedKitIds(speciesId, companion);
  const pool = kitPool(speciesId, companion);
  const dmg = pool.filter((m) => m.kind === 'damage');
  const total = dmg.reduce((acc, m) => acc + m.power, 0);
  let pick = rng.next() * total, a = dmg[dmg.length - 1];
  for (const m of dmg) { pick -= m.power; if (pick < 0) { a = m; break; } }
  const rest = pool.filter((m) => m !== a);
  const b = rest[Math.floor(rng.next() * rest.length)];
  return [a.id, b.id];
}

function hashStr(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** A companion's kit for this dive: the same for the brief that shows it and the Ecosystem that fields it. */
export function companionKitFor(speciesId: string, seed: number): [string, string] {
  return rollKit(speciesId, new RNG(((seed ^ KIT_SALT) ^ hashStr(speciesId)) >>> 0), true);
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const secs = (d: number) => `${+d.toFixed(1)} s`;

/** One line for a move tile: a damage move's power and cooldown, a utility's effect. */
export function describeMove(m: MoveConfig): string {
  const fx = m.effect;
  const fxText = fx ? ({
    slow: `slows ${pct(fx.magnitude)} for ${secs(fx.duration)}`,
    blind: `blinds for ${secs(fx.duration)}`,
    stun: `stuns for ${secs(fx.duration)}`,
    defDrop: `Def −${pct(fx.magnitude)} for ${secs(fx.duration)}`,
    atkDrop: `Atk −${pct(fx.magnitude)} for ${secs(fx.duration)}`,
    defUp: `Def +${pct(fx.magnitude)} for ${secs(fx.duration)}`,
    speedUp: `speed +${pct(fx.magnitude)} for ${secs(fx.duration)}`,
    heal: `heals ${pct(fx.magnitude)} HP`,
    conceal: `hides it for ${secs(fx.duration)}`,
    freeze: `freezes for ${secs(fx.duration)}`,
    push: 'shoves the foe back',
    trap: `traps for ${secs(fx.duration)}`,
  } as Record<string, string>)[fx.type] ?? '' : '';
  if (m.kind === 'damage') {
    const extra = fxText ? ` · ${fx?.chance && fx.chance < 1 ? `${pct(fx.chance)} chance: ` : ''}${fxText}` : '';
    return `${m.power} power · ${m.cooldown} s${extra}`;
  }
  return `${fxText || m.desc} · ${m.cooldown} s`;
}

const TAG: Record<string, string> = { slow: 'slows', blind: 'blinds', stun: 'stuns', defDrop: 'Def ↓', atkDrop: 'Atk ↓', defUp: 'Def ↑', speedUp: 'Spd ↑', heal: 'heals', conceal: 'hides', freeze: 'freezes', push: 'shoves', trap: 'traps' };
/** The one word that fits on a chip: a damage move's power, a utility's effect (the full line is describeMove). */
export function moveTag(m: MoveConfig): string {
  return m.kind === 'damage' ? String(m.power) : (m.effect && TAG[m.effect.type]) || 'support';
}

/** Kit-pool audit for the checks: every rollable species rolls valid wild and companion kits, deterministically. */
export function auditKitPools(): string[] {
  const errs: string[] = [];
  for (const s of SPECIES_LIST) {
    if (!LEARNSETS[s.id]) errs.push(`${s.id}: no learnset (run node scripts/genLearnsets.mjs)`);
    if (!kitRollable(s)) continue;
    const cap = kitPowerCap(s);
    for (const companion of [false, true]) {
      const pool = kitPool(s.id, companion);
      const own = new Set((companion ? companionMovesFor(s.id) : movesFor(s.id)).map((m) => m.id));
      if (pool.length < 2) errs.push(`${s.id}: ${companion ? 'companion' : 'wild'} pool has ${pool.length} move(s)`);
      if (!pool.some((m) => m.kind === 'damage')) errs.push(`${s.id}: ${companion ? 'companion' : 'wild'} pool has no damage move`);
      const rng = new RNG(0xbeef ^ hashStr(s.id));
      for (let i = 0; i < 120; i++) {
        const [a, b] = rollKit(s.id, rng, companion);
        const ma = getMove(a), mb = getMove(b);
        if (a === b || ma.name === mb.name) { errs.push(`${s.id}: rolled ${a} twice`); break; }
        if (ma.kind !== 'damage') { errs.push(`${s.id}: slot one rolled a utility (${a})`); break; }
        if (companion && [ma, mb].some((m) => m.kind === 'utility' && !isSupportive(m))) { errs.push(`${s.id}: companion rolled an offensive utility (${a}/${b})`); break; }
        if ([ma, mb].some((m) => !own.has(m.id) && m.kind === 'damage' && m.power > cap)) { errs.push(`${s.id}: rolled ${a}/${b} over the stage-${s.stage} cap ${cap}`); break; }
      }
    }
    if (companionKitFor(s.id, 1234567).join() !== companionKitFor(s.id, 1234567).join()) errs.push(`${s.id}: companion kit not deterministic`);
  }
  return errs;
}
