/**
 * The partner career: lifetime battle tallies per fielded token, folded in from each dive's battle report at dive
 * end (clear or wipe). Pure so scripts/checks.ts can exercise it without the store.
 */
import type { Career } from './schema';

export interface BattleReportRow { speciesId: string; dealt: number; taken: number; kills: number; assists: number }

/** Fold one finished dive into the career: every fielded token gains a dive, its tallies, and the moves it cast. */
export function foldCareer(prev: Career, roster: BattleReportRow[], casts: Record<string, number>): Career {
  const partners = { ...prev.partners };
  let damageDealt = prev.damageDealt, kos = prev.kos;
  for (const r of roster) {
    const p = partners[r.speciesId] ?? { dealt: 0, taken: 0, kos: 0, dives: 0 };
    partners[r.speciesId] = { dealt: p.dealt + r.dealt, taken: p.taken + r.taken, kos: p.kos + r.kills, dives: p.dives + 1 };
    damageDealt += r.dealt; kos += r.kills;
  }
  const moves = { ...prev.moves };
  for (const [m, n] of Object.entries(casts)) if (n > 0) moves[m] = (moves[m] ?? 0) + n;
  return { damageDealt, kos, partners, moves };
}
