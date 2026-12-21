/**
 * Pure combat math: the damage formula from docs/moves-combat-design.md §3.
 * The move execution system (projectiles, cooldowns, effects) builds on this in the ecosystem.
 */
import type { MoveConfig } from '@/data/moves';
import type { CombatStats } from '@/pokeapi/hp';
import { COMBAT } from '@/data/combatConfig';

/** Which defence a hit ran into (COMBAT.ARMOR): a move's category, or 'both' for damage that is neither. */
export type DamageCategory = 'physical' | 'special' | 'both';
/** Anything with the two worn defences (an Entity). */
export interface Armored { maxHp: number; cs: CombatStats; armor: { def: number; spDef: number } }

/** Wear the armour of `t` for a hit of `amount` (COMBAT.ARMOR: d/M × PER_HP off the side the hit ran into, floored). */
export function wearArmor(t: Armored, amount: number, category: DamageCategory) {
  if (amount <= 0 || t.maxHp <= 0) return;
  const A = COMBAT.ARMOR;
  const k = (amount / t.maxHp) * A.PER_HP;
  if (category === 'physical') t.armor.def = Math.max(A.FLOOR, t.armor.def - k);
  else if (category === 'special') t.armor.spDef = Math.max(A.FLOOR, t.armor.spDef - k);
  else { t.armor.def = Math.max(A.FLOOR, t.armor.def - k * 0.5); t.armor.spDef = Math.max(A.FLOOR, t.armor.spDef - k * 0.5); }
}

/** The defender's stats with its worn armour folded in: what a hit actually runs into. */
export const defenseOf = (t: Armored): CombatStats => ({ ...t.cs, def: t.cs.def * t.armor.def, spDef: t.cs.spDef * t.armor.spDef });

/** How much of the depletable armour is left, for the bars: 1 intact, 0 at the floor. */
export const armorShown = (a: number) => Math.max(0, Math.min(1, (a - COMBAT.ARMOR.FLOOR) / (1 - COMBAT.ARMOR.FLOOR)));

export interface StageMods { atk: number; def: number }
export const NEUTRAL_STAGES: StageMods = { atk: 1, def: 1 };

/**
 * damage = power/100 × (AtkEff/DefEff) × BASE_DAMAGE, ±VARIANCE, clamped to [MIN,MAX] × defenderMaxHp.
 * `rand` is injectable for deterministic tests.
 */
export function computeDamage(
  attacker: CombatStats,
  defender: CombatStats,
  defenderMaxHp: number,
  move: MoveConfig,
  attackerStages: StageMods = NEUTRAL_STAGES,
  defenderStages: StageMods = NEUTRAL_STAGES,
  rand: () => number = Math.random,
): number {
  if (move.kind !== 'damage' || move.power <= 0) return 0;
  const atkEff = (move.category === 'physical' ? attacker.atk : attacker.spAtk) * attackerStages.atk;
  const defEff = Math.max(1, (move.category === 'physical' ? defender.def : defender.spDef) * defenderStages.def);
  const raw = (move.power / 100) * (atkEff / defEff) * COMBAT.BASE_DAMAGE;
  const varied = raw * (1 - COMBAT.VARIANCE + rand() * COMBAT.VARIANCE * 2);
  const lo = Math.max(1, Math.ceil(defenderMaxHp * COMBAT.MIN_DAMAGE_FRAC));
  const hi = Math.max(lo, Math.floor(defenderMaxHp * COMBAT.MAX_DAMAGE_FRAC));
  return Math.min(hi, Math.max(lo, Math.round(varied)));
}
