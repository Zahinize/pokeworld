/**
 * How far a save has come, for choosing between two copies of one trainer's save (the cloud save, 2026-12-16).
 * Levels cleared dominate, catches break ties; neither ever decreases in play, so a copy that ranks lower is a
 * stale or fresh device, never "later progress" — the write time only decides between copies that rank level.
 * Pure and dependency-free: the API (`api/_lib/cloudSave.ts`) and the client (`src/net/sync.ts`) share it.
 */
export function saveProgress(raw: unknown): number {
  const r = raw as { progression?: { completedLevels?: unknown }; stats?: { totalCaught?: unknown } } | null | undefined;
  const levels = Array.isArray(r?.progression?.completedLevels) ? new Set(r!.progression!.completedLevels).size : 0;
  const caught = typeof r?.stats?.totalCaught === 'number' && r.stats.totalCaught > 0 ? Math.floor(r.stats.totalCaught) : 0;
  return Math.min(levels, 999) * 100_000 + Math.min(caught, 99_999);
}

/** Whether `inc` should replace `cur`: ahead in progress, or level with it and written later. */
export const saveSupersedes = (inc: { at: number; data: unknown }, cur: { at: number; data: unknown } | null): boolean => {
  if (!cur) return true;
  const a = saveProgress(inc.data), b = saveProgress(cur.data);
  return a > b || (a === b && inc.at > cur.at);
};
