/**
 * Team strength for the mission brief (L3/L4): how the picked lineup measures against the level's bosses, which
 * axis it is short on (Attack vs HP/Defense) and which caught Pokémon would lift it (USER REQUEST 2026-12-13).
 *
 * Both axes follow computeDamage's shape (damage ∝ atk/def, capped by HP): a member's OFFENCE against a boss is the
 * better of its Attack over the boss's Defense and its Sp. Atk over the boss's Sp. Def, summed over the lineup and
 * divided by the boss's HP (a time-to-kill proxy); its BULK is HP × mean defence over the boss's attack (hits it can
 * absorb). The two actives count in full, the bench at BENCH_W (they only fight after a swap). Each axis is held to
 * the level's hardest boss and expressed relative to REFERENCE_PARTY — the Kingdra + Gyarados pair the sim clears
 * L3 and L4 with — so 1.0 is "average": a pair of stage-2 companions. Pure functions; no React.
 */
import { SPECIES, baseSpeciesId, isShinyToken, tokenLabel } from '@/data/species';
import { BOSS_TUNING, BOSS_SHINY_MULT, BOSS_ATK_MULT, COMBAT } from '@/data/combatConfig';
import { combatStatsOf } from '@/pokeapi/client';
import { getLevel } from '@/data/levels';

export interface MemberStats { hp: number; atk: number; spAtk: number; def: number; spDef: number }

/** A companion's battle stats: shiny reef companions fight at 2× HP/Attack, boss trophies at their tuned values. */
export function memberStats(token: string): MemberStats {
  const base = baseSpeciesId(token);
  const st = combatStatsOf(base);
  const t = SPECIES[base]?.bossOnly ? BOSS_TUNING[base] : undefined;
  const mult = isShinyToken(token) ? (t ? BOSS_SHINY_MULT : 2) : 1;
  return {
    hp: Math.round(st.maxHp * (t?.hp ?? 1) * mult),
    atk: Math.round(st.atk * (t?.atk ?? 1) * mult),
    spAtk: Math.round(st.spAtk * (t?.atk ?? 1) * mult),
    def: Math.round(st.def * (t?.def ?? 1)),
    spDef: Math.round(st.spDef * (t?.spDef ?? 1)),
  };
}

export type Wall = 'physical' | 'special' | 'both' | 'none';
export interface BossProfile { id: string; name: string; shiny: boolean; hp: number; atk: number; def: number; spDef: number; wall: Wall }

/** The level's bosses as the lineup will meet them: tuned HP/Attack, rage, a shiny wave's extra multiplier. */
export function bossProfiles(levelId: number): BossProfile[] {
  const level = getLevel(levelId);
  return (level.bossPhases ?? []).flatMap((ph) => ph.bosses.map((id): BossProfile => {
    const st = combatStatsOf(id);
    const t = BOSS_TUNING[id] ?? { hp: 1, atk: 1, def: 1, spDef: 1 };
    const m = ph.shiny ? BOSS_SHINY_MULT : 1;
    const def = st.def * t.def, spDef = st.spDef * t.spDef;
    const wall: Wall = t.def > 1 && t.spDef > 1 ? 'both' : t.def >= 1.2 ? 'physical' : t.spDef >= 1.2 ? 'special'
      : def >= spDef * 1.25 ? 'physical' : spDef >= def * 1.25 ? 'special' : 'none';
    return { id, name: SPECIES[id]?.name ?? id, shiny: !!ph.shiny, hp: st.maxHp * t.hp * m, atk: Math.max(st.atk, st.spAtk) * t.atk * m * BOSS_ATK_MULT, def, spDef, wall };
  }));
}

/** Bench weight: reserves fight only after a swap. */
export const BENCH_W = 0.35;
/** The pair the sim beats L3 and L4 with — the "average" mark (1.0) on both axes. */
export const REFERENCE_PARTY = ['kingdra', 'gyarados'];
/** Band edges on the reference-relative score; the bar is full at FULL. */
export const BANDS = { weak: 0.85, strong: 1.5, full: 2 } as const;

const offenceVs = (m: MemberStats, b: BossProfile) => Math.max(m.atk / b.def, m.spAtk / b.spDef);
const bulkVs = (m: MemberStats, b: BossProfile) => m.hp * ((m.def + m.spDef) / 2) / b.atk;

function teamAxes(members: MemberStats[], bosses: BossProfile[]): { off: number; bulk: number } {
  let off = Infinity, bulk = Infinity;
  for (const b of bosses) {
    let o = 0, k = 0;
    members.forEach((m, i) => { const w = i < 2 ? 1 : BENCH_W; o += w * offenceVs(m, b); k += w * bulkVs(m, b); });
    off = Math.min(off, o / b.hp); bulk = Math.min(bulk, k);
  }
  return { off, bulk };
}

export type Band = 'weak' | 'average' | 'strong';
export interface TeamRating {
  /** Offence and bulk relative to the reference pair (1 = average). */
  off: number; bulk: number;
  /** Blended score (the weaker axis weighs most) and its 0–1 bar fill. */
  score: number; fill: number; band: Band;
  /** The axis holding the score back. */
  weakAxis: 'off' | 'bulk';
  bosses: BossProfile[];
  levelId: number;
}

export function rateTeam(party: string[], levelId: number): TeamRating | null {
  const bosses = bossProfiles(levelId);
  if (!bosses.length) return null;
  const ref = teamAxes(REFERENCE_PARTY.map(memberStats), bosses);
  const t = party.length ? teamAxes(party.map(memberStats), bosses) : { off: 0, bulk: 0 };
  const off = t.off / ref.off, bulk = t.bulk / ref.bulk;
  const score = Math.min(off, bulk) * 0.7 + ((off + bulk) / 2) * 0.3;
  const band: Band = score < BANDS.weak ? 'weak' : score < BANDS.strong ? 'average' : 'strong';
  return { off, bulk, score, fill: Math.max(0, Math.min(1, score / BANDS.full)), band, weakAxis: off <= bulk ? 'off' : 'bulk', bosses, levelId };
}

export const BAND_LABEL: Record<Band, string> = { weak: 'Weak', average: 'Average', strong: 'Strong' };

const statValue = (m: MemberStats, key: 'hp' | 'atk' | 'def' | 'spDef') => (key === 'atk' ? Math.max(m.atk, m.spAtk) : m[key]);
/** ONE stat held to the reference pair's mean (1 = average, a stage-2 companion) and banded with the team bar's edges, so
 *  the lineup's HP / Atk / Def bars share the Team Strength colours — red weak, gold average, green strong — and read
 *  the same way (USER FEEDBACK 2026-12-20). The fill is the ratio over BANDS.full, like the team bar. */
export function statBand(token: string, key: 'hp' | 'atk' | 'def' | 'spDef'): { value: number; ratio: number; fill: number; band: Band } {
  const value = statValue(memberStats(token), key);
  const ref = REFERENCE_PARTY.reduce((a, id) => a + statValue(memberStats(id), key), 0) / REFERENCE_PARTY.length;
  const ratio = value / ref;
  return { value, ratio, fill: Math.max(0.05, Math.min(1, ratio / BANDS.full)), band: ratio < BANDS.weak ? 'weak' : ratio < BANDS.strong ? 'average' : 'strong' };
}

export interface TeamAdvice {
  /** What the bosses demand, e.g. "Dondozo is a physical wall — Special Attack gets through". */
  demands: string;
  /** Set when two bench members would score clearly better as the actives: "drag X and Y into the first two slots". */
  reorder: string | null;
  /** What the lineup is short on and who would fix it. */
  plan: string;
  /** Tokens worth adding, best first (from `pool`, respecting the shiny cap and the one-boss rule). */
  picks: string[];
}

function demandOf(b: BossProfile): string {
  switch (b.wall) {
    case 'physical': return `${b.name} is a physical wall — Special Attack gets through`;
    case 'special': return `${b.name} shrugs off special moves — physical Attack gets through`;
    case 'both': return `${b.name} is armoured on both sides — only the hardest hitters bite`;
    default: return b.shiny ? `Shiny ${b.name} hits three times as hard — bring HP and Defense` : `${b.name} is a long fight — Attack and staying power both count`;
  }
}

/** The actives weigh most: the pair of party members that scores best in slots 1–2, if it beats the current pair by REORDER_GAIN. */
export const REORDER_GAIN = 1.15;
export function bestActives(party: string[], rating: TeamRating): { order: string[]; score: number } | null {
  if (party.length < 3) return null;
  let best: { order: string[]; score: number } | null = null;
  for (let i = 0; i < party.length; i++) for (let j = 0; j < party.length; j++) {
    if (i === j) continue;
    const order = [party[i], party[j], ...party.filter((_, k) => k !== i && k !== j)];
    const r = rateTeam(order, rating.levelId);
    if (r && (!best || r.score > best.score)) best = { order, score: r.score };
  }
  return best && best.score > rating.score * REORDER_GAIN ? best : null;
}

/**
 * Advice for the lineup: the bosses' demands, then the weaker axis and up to two picks from `pool` (caught tokens
 * not yet in the party) that raise it most against the hardest boss — and, first, a reorder when the strongest sit
 * on the bench.
 */
export function adviseTeam(party: string[], pool: string[], rating: TeamRating): TeamAdvice {
  const demands = rating.bosses.map(demandOf).join('; ') + '.';
  const members = party.map(memberStats);
  const shinies = party.filter(isShinyToken).length;
  const hasBoss = party.some((t) => !!SPECIES[baseSpeciesId(t)]?.bossOnly);
  const gainOf = (t: string) => {
    const m = memberStats(t);
    // the pick's contribution on the weak axis against the boss that sets that axis
    return Math.min(...rating.bosses.map((b) => rating.weakAxis === 'off' ? offenceVs(m, b) / b.hp : bulkVs(m, b)));
  };
  const picks = pool
    .filter((t) => !party.includes(t))
    .filter((t) => !(isShinyToken(t) && shinies >= COMBAT.PARTY_SHINY_MAX))
    .filter((t) => !(hasBoss && SPECIES[baseSpeciesId(t)]?.bossOnly))
    .sort((a, b) => gainOf(b) - gainOf(a))
    .slice(0, 2);
  const statTag = (t: string) => { const m = memberStats(t); return rating.weakAxis === 'off' ? `${Math.max(m.atk, m.spAtk)} Atk` : `${m.hp} HP · ${m.def} Def`; };
  const weakest = members.length >= COMBAT.PARTY_SIZE
    ? party[members.map((m, i) => ({ i, v: rating.weakAxis === 'off' ? Math.max(m.atk, m.spAtk) : m.hp * (m.def + m.spDef) })).sort((a, b) => a.v - b.v)[0].i]
    : null;
  let plan: string;
  const axis = rating.weakAxis === 'off' ? 'Attack' : 'HP and Defense';
  if (!party.length) plan = 'Pick a lineup to see how it measures up.';
  else if (rating.fill >= 1) plan = 'A balanced lineup for this reef — it has the Attack and the bulk.';
  else {
    const lead = rating.band === 'weak'
      ? `Your lineup ${rating.weakAxis === 'off' ? 'hits too softly to wear them down' : 'folds under their hits'} — add ${axis}`
      : rating.band === 'average' ? `A fair match — more ${axis} would make it safe`
      : `Strong already; more ${axis} would fill the bar`;
    const who = picks.length
      ? `: ${picks.map((t) => `${tokenLabel(t)} (${statTag(t)})`).join(' or ')}${weakest ? ` in place of ${tokenLabel(weakest)}` : ''}.`
      : ' — catch more Pokémon on earlier levels to deepen the bench.';
    plan = lead + who;
  }
  const better = bestActives(party, rating);
  const reorder = better ? `Your strongest, ${tokenLabel(better.order[0])} and ${tokenLabel(better.order[1])}, sit on the bench — drag them into the first two slots.` : null;
  return { demands, reorder, plan, picks };
}
