/**
 * Persistence layer. The rest of the game talks to these functions only — never to localStorage directly.
 * Event-driven: callers save at meaningful moments (trainer select, capture, level complete, …).
 */
import { GAME } from '@/data/gameConfig';
import { createNewSave, type SaveData } from './schema';
import { migrateSave } from './migrate';
import { localStorageAdapter, type StorageAdapter } from './storage';

export * from './schema';

let adapter: StorageAdapter = localStorageAdapter;
export function setStorageAdapter(a: StorageAdapter) { adapter = a; }

/**
 * Whose save the key points at (USER RULING 2026-12-08: one save per trainer on a device). A guest plays under the
 * bare key; an account plays under its own key, so a trainer who signs up or logs in on a device that already
 * has progress starts from their own save, not the device's. Switching owner never touches the other saves.
 */
let owner: string | null = null;
export function setSaveOwner(username: string | null) { owner = username ? username.toLowerCase() : null; }
export const saveOwner = () => owner;
const saveKey = () => (owner ? `${GAME.SAVE_KEY}:${owner}` : GAME.SAVE_KEY);

export interface LoadResult { save: SaveData; status: 'new' | 'loaded' | 'recovered' }

/** When the save under the current key was last written (ms epoch; 0 = never): the cloud save's last-writer-wins clock. */
let savedAt = 0;
export const lastSavedAt = () => savedAt;

export function loadGame(): LoadResult {
  const raw = adapter.read(saveKey());
  savedAt = 0;
  if (!raw) return { save: createNewSave(), status: 'new' };
  try {
    const parsed = JSON.parse(raw);
    const save = migrateSave(parsed);
    const status = parsed?.version === save.version ? 'loaded' : 'recovered';
    savedAt = typeof parsed?.updatedAt === 'number' && parsed.updatedAt > 0 ? parsed.updatedAt : 1;
    return { save, status };
  } catch {
    // Corrupt JSON: try a partial recovery of the trainer at least, then start clean.
    return { save: createNewSave(), status: 'recovered' };
  }
}

export function saveGame(save: SaveData): void {
  savedAt = Date.now();
  const data = { ...save, updatedAt: savedAt };
  adapter.write(saveKey(), JSON.stringify(data));
}

export function resetGame(): SaveData {
  adapter.remove(saveKey());
  savedAt = 0;
  return createNewSave();
}

export { migrateSave };
