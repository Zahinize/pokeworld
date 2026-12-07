import { LEVELS } from '@/data/levels';
import type { SaveData } from '@/persistence';

/** The next uncompleted playable level; once the world is finished, Level 1 again (and `worldDone` says so). */
export function nextLevelId(save: SaveData): { id: number; worldDone: boolean } {
  const next = LEVELS.find((l) => l.status === 'playable' && l.id <= save.progression.unlockedLevel && !save.progression.completedLevels.includes(l.id));
  return { id: next?.id ?? 1, worldDone: !next };
}
